// Non-personal preferences, stored unencrypted so they are readable before unlock.
// Nothing here can enable submission or credential disclosure: those code paths do not exist.
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  autoLockMinutes: number;
  detectJobs: boolean;
  suggestProfileUpdates: boolean;
  resumeSync: boolean;
  learnFromCorrections: boolean;
  trainingMode: boolean;
  scrollToFields: boolean;
  confidenceThreshold: number; // 0..1, below this a match is shown but not pre-selected
  preserveExistingValues: boolean;
  useSelfIdentification: boolean; // explicit opt-in for sensitive self-ID autofill
  confirmResumeUpload: boolean;
  promptIncludeAdditional: boolean;
  defaultResumeId: string | null;
  preferredCurrency: string;
  language: string;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoLockMinutes: 15,
  detectJobs: true,
  suggestProfileUpdates: true,
  resumeSync: true,
  learnFromCorrections: true,
  trainingMode: false,
  scrollToFields: true,
  confidenceThreshold: 0.6,
  preserveExistingValues: true,
  useSelfIdentification: false,
  confirmResumeUpload: true,
  promptIncludeAdditional: false,
  defaultResumeId: null,
  preferredCurrency: 'USD',
  language: 'en',
};

export async function getSettings(): Promise<Settings> {
  const { settings } = await chrome.storage.local.get('settings');
  return { ...DEFAULT_SETTINGS, ...(settings as Partial<Settings> | undefined) };
}

export async function saveSettings(patch: Partial<Settings>) {
  const next = { ...(await getSettings()), ...patch };
  next.autoLockMinutes = Math.min(240, Math.max(1, Math.round(next.autoLockMinutes)));
  next.confidenceThreshold = Math.min(1, Math.max(0, next.confidenceThreshold));
  await chrome.storage.local.set({ settings: next });
  return next;
}
