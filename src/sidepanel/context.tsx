import { createContext, useContext } from 'react';
import type { JobContext } from '../core/autofill/resolve';
import type { Application, SavedAnswer } from '../core/applications';
import type { DocumentMeta } from '../core/documents/documents';
import type { KB } from '../core/learning/kb';
import type { Profile } from '../core/profile/types';
import type { Settings } from '../core/settings';
import type { Proposal } from '../core/sync/proposals';
import type { JobPosting } from '../content/types';

interface Rec<T> {
  data: T;
  save: (v: T) => Promise<void>;
}

export interface PanelData {
  tab?: chrome.tabs.Tab;
  host: string;
  job: JobPosting | null;
  jobContext: JobContext;
  jobCountry: string;
  setJobCountry: (c: string) => void;
  settings: Settings;
  profile: Rec<Profile>;
  kb: Rec<KB>;
  docs: DocumentMeta[];
  answers: Rec<SavedAnswer[]>;
  applications: Rec<Application[]>;
  proposals: Rec<Proposal[]>;
  /** Open-ended questions found by the last scan: [row key, frameId, question]. */
  questions: { key: string; frameId: number; text: string; maxLength?: number }[];
  setQuestions: (q: PanelData['questions']) => void;
}

export const PanelCtx = createContext<PanelData | null>(null);
export const usePanel = () => useContext(PanelCtx)!;
