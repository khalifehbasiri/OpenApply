import { useEffect, useRef, useState } from 'react';
import { loadBody, type DocumentMeta } from '../core/documents/documents';
import { fromB64 } from '../core/vault/crypto';
import { download } from './components';

export const isPdf = (d: DocumentMeta) => d.mime === 'application/pdf' || /\.pdf$/i.test(d.name);

/** A stored document in a modal: PDFs in the browser's own viewer, other files as their extracted text. The file never leaves this page. */
export function DocumentViewer({ doc, onClose }: { doc: DocumentMeta; onClose: () => void }) {
  const dialog = useRef<HTMLDialogElement>(null);
  const [view, setView] = useState<{ blob?: Blob; url?: string; text: string } | null>(null);

  useEffect(() => {
    dialog.current?.showModal();
    let url: string | undefined;
    let live = true;
    loadBody(doc.id).then((body) => {
      if (!live) return;
      if (!body) return setView({ text: 'This file is no longer in your vault.' });
      const blob = new Blob([fromB64(body.data)], { type: isPdf(doc) ? 'application/pdf' : doc.mime });
      if (isPdf(doc)) url = URL.createObjectURL(blob);
      setView({ blob, url, text: body.text || 'No text could be extracted from this file.' });
    });
    return () => {
      live = false;
      if (url) URL.revokeObjectURL(url);
    };
  }, [doc]);

  return (
    <dialog className="dialog viewer" ref={dialog} onClose={onClose} aria-labelledby="viewer-title">
      <div className="viewer-head">
        <h2 id="viewer-title" className="grow">
          {doc.name}
        </h2>
        {view?.blob && (
          <button className="btn sm" onClick={() => download(doc.name, view.blob!)}>
            Download
          </button>
        )}
        <button className="btn sm" onClick={() => dialog.current?.close()} autoFocus>
          Close
        </button>
      </div>
      {!view ? (
        <p className="viewer-text muted">Opening…</p>
      ) : view.url ? (
        <iframe className="viewer-frame" src={view.url} title={doc.name} />
      ) : (
        <pre className="viewer-text mono small">{view.text}</pre>
      )}
    </dialog>
  );
}
