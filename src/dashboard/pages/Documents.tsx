import { useRef, useState } from 'react';
import { DOC_KINDS, deleteDocument, importDocument, loadBody, updateDocument, type DocumentMeta } from '../../core/documents/documents';
import { extractText } from '../../core/documents/extract';
import { fromB64 } from '../../core/vault/crypto';
import { EmptyState, TagInput, cx, download, useConfirm, useToast } from '../../ui/components';
import { DocumentViewer } from '../../ui/DocumentViewer';
import { useRecord } from '../../ui/hooks';

const ACCEPT = '.pdf,.docx,.txt,.md,application/pdf,text/plain';
const size = (n: number) => (n > 1024 * 1024 ? `${(n / 1024 / 1024).toFixed(1)} MB` : `${Math.ceil(n / 1024)} KB`);

/** Called for a resume: automatically after import or replace (auto = true), or on "Compare with profile". */
export type OnImported = (meta: DocumentMeta, text: string, auto?: boolean) => void;

export function Documents({ onImported }: { onImported?: OnImported }) {
  const { data: docs } = useRecord<DocumentMeta[]>('documents', []);
  const toast = useToast();
  const confirm = useConfirm();
  const [over, setOver] = useState(false);
  const [busy, setBusy] = useState(false);
  const [preview, setPreview] = useState<{ id: string; text: string } | null>(null);
  const fileInput = useRef<HTMLInputElement>(null);
  const replaceInput = useRef<HTMLInputElement>(null);
  const [replacing, setReplacing] = useState<string | null>(null);
  const [viewing, setViewing] = useState<DocumentMeta | null>(null);

  const importFiles = async (files: FileList | File[], replaceId?: string) => {
    setBusy(true);
    for (const file of files) {
      try {
        const { meta, body } = await importDocument(file, replaceId);
        toast(body.text ? `Imported ${file.name}` : `Imported ${file.name} (no text could be extracted)`);
        if (meta.kind === 'resume' && body.text) onImported?.(meta, body.text, true);
      } catch (e) {
        toast(String((e as Error).message), true);
      }
    }
    setBusy(false);
  };

  // Reads the original file again, so resumes imported before an extraction improvement benefit too.
  const compare = async (d: DocumentMeta) => {
    const body = await loadBody(d.id);
    if (!body) return;
    const text = await extractText(new File([fromB64(body.data)], d.name, { type: d.mime })).catch(() => '');
    onImported?.(d, text || body.text);
  };

  const showText = async (d: DocumentMeta) => {
    if (preview?.id === d.id) return setPreview(null);
    setPreview({ id: d.id, text: (await loadBody(d.id))?.text || 'No text could be extracted from this file.' });
  };

  const save = async (d: DocumentMeta) => {
    const body = await loadBody(d.id);
    if (body) download(d.name, new Blob([fromB64(body.data)], { type: d.mime }));
  };

  const remove = async (d: DocumentMeta) => {
    if (await confirm({ title: `Delete ${d.name}?`, body: 'The file and its extracted text are removed from your vault. This cannot be undone.', confirm: 'Delete', danger: true })) {
      await deleteDocument(d.id);
      toast('Document deleted');
    }
  };

  return (
    <div className="stack lg">
      {viewing && <DocumentViewer doc={viewing} onClose={() => setViewing(null)} />}
      <div
        className={cx('dropzone', over && 'over')}
        role="button"
        tabIndex={0}
        onClick={() => fileInput.current?.click()}
        onKeyDown={(e) => (e.key === 'Enter' || e.key === ' ') && fileInput.current?.click()}
        onDragOver={(e) => (e.preventDefault(), setOver(true))}
        onDragLeave={() => setOver(false)}
        onDrop={(e) => {
          e.preventDefault();
          setOver(false);
          importFiles(e.dataTransfer.files);
        }}
      >
        <strong>{busy ? 'Importing…' : 'Drop resumes, cover letters or transcripts here'}</strong>
        <div className="small">PDF, DOCX or text, up to 15 MB. Files and extracted text are encrypted in your vault.</div>
        <input ref={fileInput} type="file" accept={ACCEPT} multiple hidden onChange={(e) => e.target.files && importFiles(e.target.files)} />
      </div>
      <input ref={replaceInput} type="file" accept={ACCEPT} hidden onChange={(e) => e.target.files?.[0] && replacing && importFiles([e.target.files[0]], replacing)} />

      {docs.length === 0 ? (
        <EmptyState title="No documents yet">Import a resume to fill upload fields and to compare it with your profile.</EmptyState>
      ) : (
        <div className="stack">
          {docs.map((d) => (
            <section className="card" key={d.id}>
              <div className="card-head">
                <input className="input grow" aria-label="Document name" defaultValue={d.name} onBlur={(e) => e.target.value.trim() && e.target.value !== d.name && updateDocument(d.id, { name: e.target.value.trim() })} />
                <select className="input" style={{ width: 170 }} aria-label="Document type" value={d.kind} onChange={(e) => updateDocument(d.id, { kind: e.target.value as DocumentMeta['kind'], isDefault: false })}>
                  {DOC_KINDS.map(([k, l]) => (
                    <option key={k} value={k}>
                      {l}
                    </option>
                  ))}
                </select>
                {d.isDefault ? (
                  <span className="badge success">Default</span>
                ) : (
                  <button className="btn sm" onClick={() => updateDocument(d.id, { isDefault: true })}>
                    Make default
                  </button>
                )}
              </div>
              <div className="card-body stack">
                <div className="row wrap small muted">
                  <span>{size(d.size)}</span>·<span>Version {d.version}</span>·<span>Imported {new Date(d.importedAt).toLocaleDateString()}</span>·<span>Modified {new Date(d.modifiedAt).toLocaleDateString()}</span>
                </div>
                <div className="grid">
                  <div className="field">
                    <span className="label">Tags</span>
                    <TagInput value={d.tags} onChange={(tags) => updateDocument(d.id, { tags })} placeholder="e.g. backend, tailored" />
                  </div>
                  <div className="field">
                    <span className="label">Role categories</span>
                    <TagInput value={d.roles} onChange={(roles) => updateDocument(d.id, { roles })} placeholder="e.g. AI engineering" />
                  </div>
                </div>
                <div className="row wrap">
                  <button className="btn sm" onClick={() => setViewing(d)}>
                    View
                  </button>
                  <button className="btn sm" onClick={() => showText(d)}>
                    {preview?.id === d.id ? 'Hide text' : 'Preview text'}
                  </button>
                  <button className="btn sm" onClick={() => save(d)}>
                    Download
                  </button>
                  <button className="btn sm" onClick={() => (setReplacing(d.id), replaceInput.current?.click())}>
                    Replace
                  </button>
                  {d.kind === 'resume' && onImported && (
                    <button className="btn sm" onClick={() => compare(d)}>
                      Compare with profile
                    </button>
                  )}
                  <span className="grow" />
                  <button className="btn danger sm" onClick={() => remove(d)}>
                    Delete
                  </button>
                </div>
                {preview?.id === d.id && <pre className="callout small mono" style={{ whiteSpace: 'pre-wrap', maxHeight: 360, overflow: 'auto', margin: 0 }}>{preview.text}</pre>}
              </div>
            </section>
          ))}
        </div>
      )}
    </div>
  );
}
