import { useRef, useState, type FormEvent } from 'react';
import type { Settings as S } from '../../core/settings';
import { changePassphrase, destroyVault, exportBackup, restoreBackup, type Backup } from '../../core/vault/vault';
import { Switch, download, useConfirm, useToast } from '../../ui/components';
import { useSettings } from '../../ui/hooks';

const MIN_LENGTH = 10;

function Passphrase() {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', again: '' });
  const [error, setError] = useState('');
  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (f.next.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters.`);
    if (f.next !== f.again) return setError('The new passphrases do not match.');
    if (!(await changePassphrase(f.current, f.next))) return setError('Current passphrase is wrong.');
    setF({ current: '', next: '', again: '' });
    toast('Passphrase changed. Every record was re-encrypted.');
  };
  return (
    <form className="stack sm" onSubmit={submit}>
      <h3>Change passphrase</h3>
      <div className="grid">
        {(['current', 'next', 'again'] as const).map((k) => (
          <div className="field" key={k}>
            <label htmlFor={`pp-${k}`}>{k === 'current' ? 'Current passphrase' : k === 'next' ? 'New passphrase' : 'Repeat new passphrase'}</label>
            <input id={`pp-${k}`} className="input" type="password" autoComplete={k === 'current' ? 'current-password' : 'new-password'} value={f[k]} onChange={(e) => setF({ ...f, [k]: e.target.value })} />
          </div>
        ))}
      </div>
      {error && (
        <div className="callout danger small" role="alert">
          {error}
        </div>
      )}
      <div>
        <button className="btn" disabled={!f.current || !f.next}>
          Change passphrase
        </button>
      </div>
      <p className="small muted">There is no recovery. If you forget it, the only way back is a backup and the passphrase that was current when you made it.</p>
    </form>
  );
}

function Backups() {
  const toast = useToast();
  const confirm = useConfirm();
  const file = useRef<HTMLInputElement>(null);
  const [pending, setPending] = useState<Backup | null>(null);
  const [pass, setPass] = useState('');
  const [error, setError] = useState('');

  const backup = async () => {
    download(`openapply-backup-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(await exportBackup()));
    toast('Backup downloaded. It stays encrypted with your passphrase.');
  };
  const pick = async (f?: File) => {
    setError('');
    if (!f) return;
    try {
      setPending(JSON.parse(await f.text()));
    } catch {
      setError('That file is not valid JSON.');
    }
  };
  const restore = async (e: FormEvent) => {
    e.preventDefault();
    if (!pending || !(await confirm({ title: 'Replace everything with this backup?', body: 'Your current profile, documents, answers and history are replaced. This cannot be undone.', confirm: 'Restore', danger: true }))) return;
    try {
      if (!(await restoreBackup(pending, pass))) return setError('That passphrase does not open this backup.');
      toast('Backup restored');
      setPending(null);
      setPass('');
    } catch (err) {
      setError(String((err as Error).message));
    }
  };

  return (
    <div className="stack sm">
      <h3>Backup and restore</h3>
      <p className="small muted">A backup is your encrypted vault in one file. Keep it somewhere safe; it opens only with the passphrase you had when you made it.</p>
      <div className="row wrap">
        <button className="btn" onClick={backup}>
          Download backup
        </button>
        <button className="btn" onClick={() => file.current?.click()}>
          Restore from backup…
        </button>
        <input ref={file} type="file" accept="application/json,.json" hidden onChange={(e) => pick(e.target.files?.[0])} />
      </div>
      {pending && (
        <form className="row wrap" onSubmit={restore}>
          <input className="input grow" type="password" placeholder="Passphrase used for that backup" aria-label="Backup passphrase" value={pass} onChange={(e) => setPass(e.target.value)} />
          <button className="btn danger" disabled={!pass}>
            Restore
          </button>
          <button type="button" className="btn ghost" onClick={() => setPending(null)}>
            Cancel
          </button>
        </form>
      )}
      {error && (
        <div className="callout danger small" role="alert">
          {error}
        </div>
      )}
    </div>
  );
}

export function Settings() {
  const { settings: s, update } = useSettings();
  const confirm = useConfirm();
  const [typed, setTyped] = useState('');
  const toggle = (key: keyof S, label: string, help?: string) => <Switch checked={s[key] as boolean} onChange={(v) => update({ [key]: v })} label={label} help={help} />;

  const optInSelfId = async (v: boolean) => {
    if (v && !(await confirm({ title: 'Autofill self-identification answers?', body: 'Gender, race, veteran and disability answers will be offered on voluntary self-identification forms. They still need your confirmation each time and are never used in prompts or exports.', confirm: 'Turn on' }))) return;
    update({ useSelfIdentification: v });
  };

  return (
    <div className="stack lg">
      <section className="card card-body stack">
        <h2>Autofill</h2>
        {toggle('showLauncher', 'Show the OpenApply button on job postings', 'A small button on the edge of job postings and application forms that opens the side panel. It only reads the page to spot job postings and never sees your profile.')}
        {toggle('detectJobs', 'Detect job postings', 'Reads the posting when you open one, to show salary, eligibility and the job country, and keeps it for that tab so the application pages after it know the job.')}
        {toggle('keepPageValues', 'Keep values already on the page', 'Off: Autofill replaces what a field holds with your saved value. On: it skips fields that already have something in them.')}
        {toggle('askBeforeResume', 'Ask before attaching your resume')}
        <div className="field">
          <label htmlFor="threshold">Pre-select matches above {Math.round(s.confidenceThreshold * 100)}% confidence</label>
          <input id="threshold" type="range" min={0.45} max={0.95} step={0.05} value={s.confidenceThreshold} onChange={(e) => update({ confidenceThreshold: Number(e.target.value) })} />
          <span className="small muted">Lower fills more fields in one click; higher asks you about more of them.</span>
        </div>
      </section>

      <section className="card card-body stack">
        <h2>Learning and sync</h2>
        {toggle('learnFromCorrections', 'Learn from my corrections', 'After you edit filled fields, OpenApply suggests mappings, formats and saved answers. Nothing is learned without your click.')}
        {toggle('suggestProfileUpdates', 'Suggest profile updates', 'Differences between your profile and a form or resume become proposals you review.')}
        {toggle('resumeSync', 'Compare new resumes with my profile', 'Runs when you upload a resume. Proposals only; your profile is never changed silently.')}
      </section>

      <section className="card card-body stack">
        <h2>Privacy and security</h2>
        <Switch checked={s.useSelfIdentification} onChange={optInSelfId} label="Autofill voluntary self-identification" help="Off by default. Sensitive answers are never inferred, never in prompts and never in training exports." />
        {toggle('promptIncludeAdditional', 'Include "Additional information" in prompts by default')}
        <div className="field" style={{ maxWidth: 280 }}>
          <label htmlFor="autolock">Lock the vault after</label>
          <select id="autolock" className="input" value={s.autoLockMinutes} onChange={(e) => update({ autoLockMinutes: Number(e.target.value) })}>
            {[5, 15, 30, 60, 240].map((m) => (
              <option key={m} value={m}>
                {m < 60 ? `${m} minutes` : `${m / 60} hour${m > 60 ? 's' : ''}`} without activity
              </option>
            ))}
          </select>
        </div>
        <Passphrase />
      </section>

      <section className="card card-body stack">
        <h2>Appearance</h2>
        <div className="field" style={{ maxWidth: 280 }}>
          <label htmlFor="theme">Theme</label>
          <select id="theme" className="input" value={s.theme} onChange={(e) => update({ theme: e.target.value as S['theme'] })}>
            <option value="system">Match system</option>
            <option value="light">Light</option>
            <option value="dark">Dark</option>
          </select>
        </div>
      </section>

      <section className="card card-body stack">
        <Backups />
      </section>

      <section className="card card-body stack sm danger-zone">
        <h2>Delete all data</h2>
        <p className="small muted">Deletes your vault: profile, documents, answers, applications and everything learned. Settings stay. Download a backup first if you might want it back.</p>
        <div className="row wrap">
          <input className="input" style={{ maxWidth: 220 }} placeholder='Type "DELETE"' aria-label='Type "DELETE" to confirm' value={typed} onChange={(e) => setTyped(e.target.value)} />
          <button className="btn danger" disabled={typed !== 'DELETE'} onClick={async () => (await confirm({ title: 'Delete everything?', body: 'This cannot be undone.', confirm: 'Delete all data', danger: true })) && destroyVault()}>
            Delete all data
          </button>
        </div>
      </section>
    </div>
  );
}
