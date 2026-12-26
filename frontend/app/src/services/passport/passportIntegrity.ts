/**
 * Tamper evidence for public Craft Passports.
 *
 * When a passport is published, all of its public details are hashed with SHA-256. The full
 * hash is stored with the passport, and the start of it (the fingerprint) goes into the QR code.
 *
 * Someone who can edit the online record could also recalculate the stored hash, but not change
 * a QR code that is already printed. Scanning that code shows whether the record still matches.
 *
 * Photos are covered by their URLs, not by their pixels.
 */

import { PublicCraftPassport, SanitizedPassportData } from '@/types';

export const FINGERPRINT_PARAM = 'fp';
const HASH_PREFIX = 'sha256-v1:';
const HASH_PATTERN = /^sha256-v1:[0-9a-f]{64}$/;
const FINGERPRINT_LENGTH = 32; // 128 bits, short enough to keep the QR code easy to scan

export type PassportIntegrityStatus =
  | 'matches-qr' // the record matches the fingerprint in the scanned QR code
  | 'consistent' // the record matches its own stored hash, but no QR fingerprint was given
  | 'altered' // the record no longer matches
  | 'unavailable'; // an older passport, published before this check existed

type PassportContent = Pick<PublicCraftPassport, 'passportId' | 'slug' | 'publicData'>;

/** JSON with sorted keys and no undefined values, so equal data always gives equal text. */
export function canonicalize(value: unknown): string {
  if (Array.isArray(value)) {
    return `[${value.map((item) => canonicalize(item ?? null)).join(',')}]`;
  }
  if (value !== null && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>)
      .filter(([, item]) => item !== undefined)
      .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
      .map(([key, item]) => `${JSON.stringify(key)}:${canonicalize(item)}`);
    return `{${entries.join(',')}}`;
  }
  return JSON.stringify(value);
}

export async function computePassportHash({ passportId, slug, publicData }: PassportContent): Promise<string> {
  const { verificationHash: _ignored, ...details } = publicData;
  const bytes = new TextEncoder().encode(canonicalize({ passportId, slug, details }));
  const digest = new Uint8Array(await crypto.subtle.digest('SHA-256', bytes));
  return HASH_PREFIX + Array.from(digest, (byte) => byte.toString(16).padStart(2, '0')).join('');
}

/** Returns the public details with their hash added. Call this last, just before publishing. */
export async function sealPassportData(content: PassportContent): Promise<SanitizedPassportData> {
  return { ...content.publicData, verificationHash: await computePassportHash(content) };
}

export function getFingerprint(verificationHash: string | undefined): string | null {
  if (!verificationHash || !HASH_PATTERN.test(verificationHash)) return null;
  return verificationHash.slice(HASH_PREFIX.length, HASH_PREFIX.length + FINGERPRINT_LENGTH);
}

/** Public link for a passport. Includes the fingerprint when the passport has one. */
export function buildPassportUrl(baseUrl: string, slug: string, verificationHash?: string): string {
  const fingerprint = getFingerprint(verificationHash);
  const url = `${baseUrl}/passport/${slug}`;
  return fingerprint ? `${url}?${FINGERPRINT_PARAM}=${fingerprint}` : url;
}

export async function checkPassportIntegrity(
  passport: PassportContent,
  qrFingerprint: string | null
): Promise<PassportIntegrityStatus> {
  const storedHash = passport.publicData.verificationHash;
  // A fingerprint in the link means this passport was sealed, so a missing hash is itself a change
  if (qrFingerprint === null && getFingerprint(storedHash) === null) return 'unavailable';

  const actualHash = await computePassportHash(passport);
  if (qrFingerprint !== null) {
    return getFingerprint(actualHash) === qrFingerprint.toLowerCase() ? 'matches-qr' : 'altered';
  }
  return storedHash === actualHash ? 'consistent' : 'altered';
}
