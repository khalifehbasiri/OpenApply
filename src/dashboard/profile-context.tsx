import { createContext, useCallback, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import { emptyProfile, upgradeProfile, validateProfile } from '../core/profile/model';
import type { Profile } from '../core/profile/types';
import { useRecord } from '../ui/hooks';

interface ProfileCtx {
  saved: Profile;
  draft: Profile;
  setDraft: (update: (p: Profile) => Profile) => void;
  dirty: boolean;
  errors: Record<string, string>;
  save: () => Promise<boolean>;
  discard: () => void;
  /** Save a change immediately (used by flows that are already confirmed, like accepting a proposal). */
  commit: (p: Profile) => Promise<void>;
  loading: boolean;
}

const Ctx = createContext<ProfileCtx | null>(null);
let leaving = false;
/** The user already confirmed discarding; skip the browser's leave-page prompt. */
export const allowLeave = () => {
  leaving = true;
};
export const useProfile = () => useContext(Ctx)!;

/** One shared draft for every profile page, so "unsaved changes" means the same thing everywhere. */
export function ProfileProvider({ children }: { children: ReactNode }) {
  const { data: saved, save: persist, loading } = useRecord<Profile>('profile', emptyProfile(), upgradeProfile);
  const [draft, setDraftState] = useState<Profile>(saved);
  const savedJson = useMemo(() => JSON.stringify(saved), [saved]);
  const dirty = useMemo(() => JSON.stringify(draft) !== savedJson, [draft, savedJson]);

  // Follow external changes (side panel, proposals) unless the user is mid-edit.
  const [lastSaved, setLastSaved] = useState(savedJson);
  useEffect(() => {
    if (savedJson === lastSaved) return;
    setLastSaved(savedJson);
    setDraftState((d) => (JSON.stringify(d) === lastSaved ? saved : d));
  }, [savedJson, lastSaved, saved]);

  useEffect(() => {
    if (!dirty) return;
    const warn = (e: BeforeUnloadEvent) => !leaving && e.preventDefault();
    addEventListener('beforeunload', warn);
    return () => removeEventListener('beforeunload', warn);
  }, [dirty]);

  const errors = useMemo(() => validateProfile(draft), [draft]);
  const setDraft = useCallback((update: (p: Profile) => Profile) => setDraftState((d) => update(d)), []);
  const save = useCallback(async () => {
    if (Object.keys(errors).length) return false;
    await persist(draft);
    return true;
  }, [errors, draft, persist]);
  const commit = useCallback(async (p: Profile) => {
    setDraftState(p);
    await persist(p);
  }, [persist]);
  const discard = useCallback(() => setDraftState(saved), [saved]);

  return <Ctx.Provider value={{ saved, draft, setDraft, dirty, errors, save, discard, commit, loading }}>{children}</Ctx.Provider>;
}
