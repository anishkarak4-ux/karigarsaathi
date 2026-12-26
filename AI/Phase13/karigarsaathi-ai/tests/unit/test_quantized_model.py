"""Checks that the bundled INT8 model is really quantized and still finds the same subject."""

from pathlib import Path

import numpy as np
import onnxruntime as ort
import pytest
from PIL import Image, ImageDraw

from app.adapters.background_removal import RembgBackgroundRemovalAdapter

MODELS_DIR = Path(__file__).resolve().parents[2] / "models"
ORIGINAL = MODELS_DIR / "u2netp.onnx"
QUANTIZED = MODELS_DIR / "u2netp_int8.onnx"


def predict_foreground(model: Path, tensor: np.ndarray) -> np.ndarray:
    session = ort.InferenceSession(str(model), providers=["CPUExecutionProvider"])
    mask = session.run(None, {session.get_inputs()[0].name: tensor})[0][0, 0]
    return (mask - mask.min()) / (mask.max() - mask.min()) > 0.5


@pytest.fixture
def pot_tensor() -> np.ndarray:
    """A clay-coloured pot on a pale background, prepared like the service does."""
    image = Image.new("RGB", (320, 320), (236, 228, 214))
    draw = ImageDraw.Draw(image)
    draw.ellipse((90, 110, 230, 270), fill=(156, 84, 48))
    draw.rectangle((130, 80, 190, 130), fill=(140, 72, 40))
    pixels = np.asarray(image, dtype=np.float32) / 255.0
    normalized = (pixels - np.array([0.485, 0.456, 0.406])) / np.array([0.229, 0.224, 0.225])
    return np.expand_dims(normalized.transpose((2, 0, 1)), 0).astype(np.float32)


def test_model_contains_quantized_layers_and_is_smaller():
    assert QUANTIZED.read_bytes().count(b"QuantizeLinear") > 50
    assert QUANTIZED.stat().st_size < 0.6 * ORIGINAL.stat().st_size


def test_mask_agrees_with_the_original_model(pot_tensor):
    expected = predict_foreground(ORIGINAL, pot_tensor)
    actual = predict_foreground(QUANTIZED, pot_tensor)
    assert expected.any()
    overlap = np.logical_and(expected, actual).sum() / np.logical_or(expected, actual).sum()
    assert overlap > 0.9


def test_service_uses_the_quantized_model_by_default(monkeypatch):
    monkeypatch.delenv("REMBG_MODEL", raising=False)
    adapter = RembgBackgroundRemovalAdapter(enable_ml=True)
    assert adapter.model_name == "u2netp_int8"
    adapter._get_session()
    assert adapter.is_model_ready
