import { describe, it, expect, beforeAll, beforeEach, vi } from 'vitest';
import { render, screen, waitFor } from '@testing-library/react';
import { MemoryRouter, Route, Routes } from 'react-router-dom';
import { webcrypto } from 'node:crypto';
import { PublicCraftPassportPage } from '@/features/craft-passport/PublicCraftPassportPage';
import { passportManager } from '@/services/passport/passportManager';
import {
  buildPassportUrl,
  canonicalize,
  checkPassportIntegrity,
  getFingerprint,
  sealPassportData,
} from '@/services/passport/passportIntegrity';
import { PublicCraftPassport, SanitizedPassportData } from '@/types';

const SLUG = 'indigo-jamdani-saree-f18665bedbaf';

async function createPassport(): Promise<PublicCraftPassport> {
  const content = {
    passportId: 'pass_01',
    slug: SLUG,
    publicData: {
      title: 'Indigo Jamdani Saree',
      titleHindi: 'नील जामदानी साड़ी',
      photos: ['https://example.com/saree.jpg'],
      materials: ['Silk', 'Indigo'],
      price: 14500,
    } as SanitizedPassportData,
  };
  return {
    ...content,
    publicData: await sealPassportData(content),
    productId: 'prod_01',
    ownerId: 'artisan_01',
    status: 'active',
    snapshotVersion: 1,
    activatedAt: '2026-08-27T10:00:00.000Z',
    updatedAt: '2026-08-27T10:00:00.000Z',
  };
}

const edit = (passport: PublicCraftPassport, changes: Partial<SanitizedPassportData>): PublicCraftPassport => ({
  ...passport,
  publicData: { ...passport.publicData, ...changes },
});

beforeAll(() => {
  // jsdom has no SubtleCrypto, which browsers provide on HTTPS and localhost
  if (!globalThis.crypto?.subtle) vi.stubGlobal('crypto', webcrypto);
});

describe('passport integrity', () => {
  let passport: PublicCraftPassport;
  let fingerprint: string;

  beforeEach(async () => {
    passport = await createPassport();
    fingerprint = getFingerprint(passport.publicData.verificationHash)!;
  });

  it('gives the same text for equal data in any key order and skips undefined values', () => {
    expect(canonicalize({ b: [1, { d: 2, c: 3 }], a: undefined })).toBe(canonicalize({ b: [1, { c: 3, d: 2 }] }));
  });

  it('puts a 128-bit fingerprint in the link', () => {
    const url = buildPassportUrl('https://example.org', SLUG, passport.publicData.verificationHash);
    expect(url).toMatch(new RegExp(`^https://example\\.org/passport/${SLUG}\\?fp=[0-9a-f]{32}$`));
    expect(buildPassportUrl('https://example.org', SLUG, 'KS-VERIFIED-496E6469676F')).toBe(
      `https://example.org/passport/${SLUG}`
    );
  });

  it('accepts an unchanged passport', async () => {
    expect(await checkPassportIntegrity(passport, fingerprint)).toBe('matches-qr');
    expect(await checkPassportIntegrity(passport, null)).toBe('consistent');
  });

  it.each<[string, Partial<SanitizedPassportData>]>([
    ['title', { title: 'Machine-made Saree' }],
    ['price', { price: 145 }],
    ['photos', { photos: ['https://example.com/other.jpg'] }],
    ['an added field', { artisanName: 'Someone Else' }],
    ['a removed field', { materials: undefined }],
  ])('detects a change to %s', async (_name, changes) => {
    expect(await checkPassportIntegrity(edit(passport, changes), fingerprint)).toBe('altered');
    expect(await checkPassportIntegrity(edit(passport, changes), null)).toBe('altered');
  });

  it('detects an edit even when the stored hash was recalculated or removed', async () => {
    const edited = edit(passport, { price: 145 });
    const resealed = { ...edited, publicData: await sealPassportData(edited) };
    expect(await checkPassportIntegrity(resealed, fingerprint)).toBe('altered');
    expect(await checkPassportIntegrity(edit(edited, { verificationHash: undefined }), fingerprint)).toBe('altered');
  });

  it('detects details copied from another passport', async () => {
    expect(await checkPassportIntegrity({ ...passport, slug: 'other-craft-000000000000' }, fingerprint)).toBe('altered');
  });

  it('does not vouch for passports published before the check existed', async () => {
    const old = edit(passport, { verificationHash: 'KS-VERIFIED-496E6469676F' });
    expect(await checkPassportIntegrity(old, null)).toBe('unavailable');
  });

  describe('public page', () => {
    const openPage = (shown: PublicCraftPassport, query: string) => {
      vi.spyOn(passportManager, 'getPublicPassport').mockResolvedValue(shown);
      render(
        <MemoryRouter initialEntries={[`/passport/${SLUG}${query}`]}>
          <Routes>
            <Route path="/passport/:publicSlug" element={<PublicCraftPassportPage />} />
          </Routes>
        </MemoryRouter>
      );
    };

    it('confirms a scanned passport that has not changed', async () => {
      openPage(passport, `?fp=${fingerprint}`);
      await waitFor(() => expect(screen.getByTestId('passport-integrity')).toHaveAttribute('data-status', 'matches-qr'));
    });

    it('warns when a scanned passport was edited', async () => {
      openPage(edit(passport, { price: 145 }), `?fp=${fingerprint}`);
      expect(await screen.findByRole('alert')).toHaveTextContent('These details have changed');
    });
  });
});
