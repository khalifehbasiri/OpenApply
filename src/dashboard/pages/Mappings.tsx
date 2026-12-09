import { emptyKB, type KB } from '../../core/learning/kb';
import { exportTraining, removeMapping } from '../../core/learning/learn';
import { records } from '../../core/profile/model';
import { getField } from '../../core/registry/fields';
import { EmptyState, Switch, download, useConfirm, useToast } from '../../ui/components';
import { useRecord, useSettings } from '../../ui/hooks';
import { useProfile } from '../profile-context';
import { SectionPage } from './SectionPage';

export function Mappings() {
  const { data: kb, save } = useRecord<KB>('kb', emptyKB());
  const { saved } = useProfile();
  const { settings, update } = useSettings();
  const confirm = useConfirm();
  const toast = useToast();

  const target = (t: string) => (t === 'ignore' ? 'Always skip' : t === 'openEnded' ? 'Open-ended question' : t.startsWith('custom:') ? `Custom: ${records(saved, 'custom').find((c) => `custom:${c.id}` === t)?.label ?? 'deleted field'}` : (getField(t)?.label ?? t));

  const exportKnowledge = () => {
    download(`openapply-training-${new Date().toISOString().slice(0, 10)}.json`, JSON.stringify(exportTraining(kb, saved), null, 2));
    toast('Exported field structure only: labels, field ids and formats. No profile values.');
  };

  return (
    <div className="stack lg">
      <section className="card card-body stack sm">
        <h2>Training Mode</h2>
        <Switch checked={settings.trainingMode} onChange={(v) => update({ trainingMode: v })} label="Show mapping controls for every field" help="In the side panel, change how any field is recognized and choose whether the fix applies to this site or everywhere." />
        <div className="row wrap">
          <button className="btn sm" onClick={exportKnowledge} disabled={!kb.examples.length && !kb.formats.length}>
            Export sanitized training data
          </button>
          <span className="small muted">{kb.examples.length} labeled examples. Values, names and contact details are never included.</span>
        </div>
      </section>

      <section className="card card-body stack sm">
        <div className="row between">
          <h2>Learned mappings</h2>
          {kb.mappings.length > 0 && (
            <button className="btn ghost sm" onClick={async () => (await confirm({ title: 'Forget all learned mappings?', body: 'Autofill goes back to built-in recognition everywhere.', confirm: 'Forget all', danger: true })) && save({ ...kb, mappings: [] })}>
              Forget all
            </button>
          )}
        </div>
        {kb.mappings.length === 0 ? (
          <EmptyState title="Nothing learned yet">When you map a field in the side panel, the choice is remembered here.</EmptyState>
        ) : (
          <table className="table">
            <thead>
              <tr>
                <th>Form label</th>
                <th>Fills</th>
                <th>Where</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {kb.mappings.map((m) => (
                <tr key={`${m.signature}|${m.host ?? ''}`}>
                  <td>{m.label || <span className="faint">(unlabeled)</span>}</td>
                  <td>{target(m.target)}</td>
                  <td>{m.host ?? 'Everywhere'}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn ghost sm" onClick={() => save(removeMapping(kb, m.signature, m.host))} aria-label={`Forget mapping for ${m.label}`}>
                      Forget
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </section>

      {kb.formats.length > 0 && (
        <section className="card card-body stack sm">
          <h2>Site formats</h2>
          <table className="table">
            <thead>
              <tr>
                <th>Site</th>
                <th>Field</th>
                <th>Format</th>
                <th />
              </tr>
            </thead>
            <tbody>
              {kb.formats.map((f) => (
                <tr key={`${f.host}|${f.fieldId}`}>
                  <td>{f.host}</td>
                  <td>{getField(f.fieldId)?.label ?? f.fieldId}</td>
                  <td className="mono">{f.pattern}</td>
                  <td style={{ textAlign: 'right' }}>
                    <button className="btn ghost sm" onClick={() => save({ ...kb, formats: kb.formats.filter((x) => x !== f) })}>
                      Forget
                    </button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>
      )}

      <SectionPage page="mappings" />
    </div>
  );
}
