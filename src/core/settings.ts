// Non-personal preferences, stored unencrypted so they are readable before unlock.
// Nothing here can enable submission or credential disclosure: those code paths do not exist.
export interface Settings {
  theme: 'system' | 'light' | 'dark';
  autoLockMinutes: number;
  detectJobs: boolean;
  showLauncher: boolean; // floating button on job pages that opens the side panel
  suggestProfileUpdates: boolean;
  resumeSync: boolean;
  learnFromCorrections: boolean;
  trainingMode: boolean;
  confidenceThreshold: number; // 0..1, below this a match is shown but not pre-selected
  /** Off: Autofill replaces what a field already holds. (Was preserveExistingValues, on; renamed so the old default does not carry over.) */
  keepPageValues: boolean;
  useSelfIdentification: boolean; // explicit opt-in for sensitive self-ID autofill
  askBeforeResume: boolean;
  promptIncludeAdditional: boolean;
  defaultResumeId: string | null;
  language: string;
}

export const DEFAULT_SETTINGS: Settings = {
  theme: 'system',
  autoLockMinutes: 15,
  detectJobs: true,
  showLauncher: true,
  suggestProfileUpdates: true,
  resumeSync: true,
  learnFromCorrections: true,
  trainingMode: false,
  confidenceThreshold: 0.6,
  keepPageValues: false,
  useSelfIdentification: false,
  askBeforeResume: false,
  promptIncludeAdditional: false,
  defaultResumeId: null,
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
