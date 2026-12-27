import { describe, it, expect } from 'vitest';
import { VOICE_LANGUAGES, formatVoiceLanguage, getVoiceLanguage } from '@/features/voice-details/voiceLanguages';

describe('voice languages', () => {
  it('offers five Indian languages and English', () => {
    expect(VOICE_LANGUAGES.map((language) => language.code).sort()).toEqual(['bn', 'en', 'hi', 'or', 'ta', 'te']);
  });

  it('names each language in English and its own script', () => {
    expect(getVoiceLanguage('ta').name).toBe('Tamil');
    expect(formatVoiceLanguage('te')).toBe('Telugu (తెలుగు)');
    expect(formatVoiceLanguage('en')).toBe('English');
  });
});
