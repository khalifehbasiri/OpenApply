import { useState, type FormEvent } from 'react';
import { createVault, unlock } from '../core/vault/vault';
import { Brand } from './components';

const MIN_LENGTH = 10;

/** Vault setup (dashboard) or unlock (both pages). */
export function LockScreen({ exists, allowCreate, onOpenDashboard }: { exists: boolean; allowCreate: boolean; onOpenDashboard?: () => void }) {
  const [pass, setPass] = useState('');
  const [confirm, setConfirm] = useState('');
  const [error, setError] = useState('');
  const [busy, setBusy] = useState(false);
  const creating = !exists;

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    setError('');
    if (creating) {
      if (pass.length < MIN_LENGTH) return setError(`Use at least ${MIN_LENGTH} characters. A short sentence works well.`);
      if (pass !== confirm) return setError('The passphrases do not match.');
    }
    setBusy(true);
    try {
      if (creating) await createVault(pass);
      else if (!(await unlock(pass))) setError('That passphrase did not unlock the vault.');
    } catch (err) {
      setError(String((err as Error).message));
    }
    setBusy(false);
  };

  if (creating && !allowCreate)
    return (
      <div className="lock-screen">
        <div className="card lock-card">
          <div className="card-body stack">
            <Brand />
            <h2>Set up OpenApply</h2>
            <p className="muted">Create your encrypted profile vault in the dashboard first.</p>
            <button className="btn primary" onClick={onOpenDashboard}>
              Open dashboard
            </button>
          </div>
        </div>
      </div>
    );

  return (
    <div className="lock-screen">
      <form className="card lock-card" onSubmit={submit}>
        <div className="card-body stack">
          <Brand />
          <div className="stack sm">
            <h2>{creating ? 'Create your private vault' : 'Unlock your vault'}</h2>
            <p className="muted small">
              {creating
                ? 'Your profile is encrypted on this device with a passphrase only you know. There is no account and no server.'
                : 'Your data is encrypted on this device.'}
            </p>
          </div>
          <div className="field">
            <label htmlFor="pass">Passphrase</label>
            <input id="pass" className="input" type="password" autoFocus autoComplete={creating ? 'new-password' : 'current-password'} value={pass} onChange={(e) => setPass(e.target.value)} />
          </div>
          {creating && (
            <>
              <div className="field">
                <label htmlFor="confirm">Confirm passphrase</label>
                <input id="confirm" className="input" type="password" autoComplete="new-password" value={confirm} onChange={(e) => setConfirm(e.target.value)} />
              </div>
              <div className="callout warning small">If you forget this passphrase your data cannot be recovered. Keep an encrypted backup from Settings.</div>
            </>
          )}
          {error && (
            <div className="callout danger small" role="alert">
              {error}
            </div>
          )}
          <button className="btn primary" disabled={busy || !pass}>
            {busy ? 'Working…' : creating ? 'Create vault' : 'Unlock'}
          </button>
        </div>
      </form>
    </div>
  );
}
