import { VoiceSupportedLanguage } from '@/types';

export const VOICE_LANGUAGES: { code: VoiceSupportedLanguage; label: string; name: string }[] = [
  { code: 'hi', label: 'हिन्दी', name: 'Hindi' },
  { code: 'en', label: 'English', name: 'English' },
  { code: 'or', label: 'ଓଡ଼ିଆ', name: 'Odia' },
  { code: 'bn', label: 'বাংলা', name: 'Bengali' },
  { code: 'te', label: 'తెలుగు', name: 'Telugu' },
  { code: 'ta', label: 'தமிழ்', name: 'Tamil' },
];

export function getVoiceLanguage(code: VoiceSupportedLanguage) {
  return VOICE_LANGUAGES.find((language) => language.code === code) ?? VOICE_LANGUAGES[0];
}

/** "Tamil (தமிழ்)", or just "English". */
export function formatVoiceLanguage(code: VoiceSupportedLanguage): string {
  const { name, label } = getVoiceLanguage(code);
  return name === label ? name : `${name} (${label})`;
}
