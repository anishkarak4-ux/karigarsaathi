"""Partly quantize the u2netp background-removal model to INT8 and compare it with the original.

Post-training static quantization, calibrated on real product photos. The comparison uses
different photos from the ones used for calibration.

    pip install onnx sympy
    python scripts/quantize_model.py --photos path/to/product/photos

Writes models/u2netp_int8.onnx and prints size, speed and mask agreement.
"""

import argparse
import statistics
import tempfile
import time
from pathlib import Path

import numpy as np
import onnx
import onnxruntime as ort
from onnx import version_converter
from onnxruntime.quantization import CalibrationDataReader, CalibrationMethod, QuantFormat, QuantType, quantize_static
from onnxruntime.quantization.shape_inference import quant_pre_process
from PIL import Image

MODELS_DIR = Path(__file__).resolve().parents[1] / "models"
PHOTO_SUFFIXES = {".jpg", ".jpeg", ".png", ".webp"}
MEAN = np.array([0.485, 0.456, 0.406], dtype=np.float32)
STD = np.array([0.229, 0.224, 0.225], dtype=np.float32)

# Quantizing every layer gave poor masks. Keeping the first and last layers in full precision fixes
# that, because they handle the raw image and the final mask edges.
FULL_PRECISION_FIRST = 14
FULL_PRECISION_LAST = 29


def preprocess(path: Path) -> np.ndarray:
    """Same steps as RembgBackgroundRemovalAdapter."""
    image = Image.open(path).convert("RGB").resize((320, 320), Image.Resampling.LANCZOS)
    pixels = (np.asarray(image, dtype=np.float32) / 255.0 - MEAN) / STD
    return np.expand_dims(pixels.transpose((2, 0, 1)), 0)


class PhotoReader(CalibrationDataReader):
    def __init__(self, input_name: str, photos: list[Path]) -> None:
        self._inputs = iter([{input_name: preprocess(photo)} for photo in photos])

    def get_next(self) -> dict[str, np.ndarray] | None:
        return next(self._inputs, None)


def create_session(model: Path) -> ort.InferenceSession:
    """Same low-memory settings as the service."""
    options = ort.SessionOptions()
    options.enable_cpu_mem_arena = False
    options.inter_op_num_threads = 1
    options.intra_op_num_threads = 1
    return ort.InferenceSession(str(model), options, providers=["CPUExecutionProvider"])


def predict_mask(session: ort.InferenceSession, tensor: np.ndarray) -> np.ndarray:
    mask = session.run(None, {session.get_inputs()[0].name: tensor})[0][0, 0]
    low, high = float(mask.min()), float(mask.max())
    return (mask - low) / (high - low) if high > low else mask


def compare(original: Path, quantized: Path, photos: list[Path]) -> None:
    sessions = {"FP32": create_session(original), "INT8": create_session(quantized)}
    masks: dict[str, list[np.ndarray]] = {}
    for (name, session), path in zip(sessions.items(), (original, quantized), strict=True):
        tensors = [preprocess(photo) for photo in photos]
        predict_mask(session, tensors[0])  # warm up
        timings = []
        masks[name] = []
        for tensor in tensors:
            for _ in range(3):
                started = time.perf_counter()
                mask = predict_mask(session, tensor)
                timings.append((time.perf_counter() - started) * 1000)
            masks[name].append(mask)
        print(f"{name}: {path.stat().st_size / 1e6:.2f} MB, median {statistics.median(timings):.0f} ms")

    print(f"\n{'photo':<48} {'IoU':>6} {'mean difference':>16}")
    ious = []
    for photo, a, b in zip(photos, masks["FP32"], masks["INT8"], strict=True):
        union = np.logical_or(a > 0.5, b > 0.5).sum()
        iou = float(np.logical_and(a > 0.5, b > 0.5).sum() / union) if union else 1.0
        ious.append(iou)
        print(f"{photo.name[:48]:<48} {iou:>6.3f} {float(np.abs(a - b).mean()):>16.4f}")
    print(f"\nMask agreement on {len(photos)} held-out photos: mean IoU {statistics.mean(ious):.3f}, lowest {min(ious):.3f}")


def main() -> None:
    parser = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    parser.add_argument("--photos", type=Path, required=True, help="Folder of product photos (at least 6)")
    parser.add_argument("--input", type=Path, default=MODELS_DIR / "u2netp.onnx")
    parser.add_argument("--output", type=Path, default=MODELS_DIR / "u2netp_int8.onnx")
    args = parser.parse_args()

    photos = sorted(p for p in args.photos.iterdir() if p.suffix.lower() in PHOTO_SUFFIXES)
    if len(photos) < 6:
        parser.error(f"Found {len(photos)} photos in {args.photos}, need at least 6")
    held_out = photos[::3]
    calibration = [photo for photo in photos if photo not in held_out]

    with tempfile.TemporaryDirectory() as folder:
        # Per-channel quantization needs opset 13, and the original model uses 11
        upgraded = Path(folder) / "upgraded.onnx"
        onnx.save(version_converter.convert_version(onnx.load(str(args.input)), 13), str(upgraded))
        prepared = Path(folder) / "prepared.onnx"
        quant_pre_process(str(upgraded), str(prepared))
        layers = [node.name for node in onnx.load(str(prepared)).graph.node if node.op_type == "Conv"]
        quantize_static(
            str(prepared),
            str(args.output),
            PhotoReader(create_session(args.input).get_inputs()[0].name, calibration),
            quant_format=QuantFormat.QDQ,
            activation_type=QuantType.QUInt8,
            weight_type=QuantType.QInt8,
            per_channel=True,
            reduce_range=True,  # avoids overflow on CPUs without VNNI
            op_types_to_quantize=["Conv"],
            nodes_to_exclude=layers[:FULL_PRECISION_FIRST] + layers[-FULL_PRECISION_LAST:],
            calibrate_method=CalibrationMethod.MinMax,
        )
    compare(args.input, args.output, held_out)


if __name__ == "__main__":
    main()
