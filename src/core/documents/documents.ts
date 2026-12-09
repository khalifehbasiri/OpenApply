import { newId, now } from '../profile/model';
import { toB64 } from '../vault/crypto';
import * as vault from '../vault/vault';
import { extractText } from './extract';

export type DocumentKind = 'resume' | 'cover_letter' | 'transcript' | 'certification' | 'other';

export const DOC_KINDS: [DocumentKind, string][] = [
  ['resume', 'Resume'],
  ['cover_letter', 'Cover letter'],
  ['transcript', 'Transcript'],
  ['certification', 'Certification'],
  ['other', 'Supporting document'],
];

export interface DocumentMeta {
  id: string;
  name: string;
  kind: DocumentKind;
  mime: string;
  size: number;
  importedAt: string;
  modifiedAt: string;
  version: number;
  tags: string[];
  roles: string[];
  isDefault: boolean;
}

export interface DocumentBody {
  data: string; // base64
  text: string; // extracted, encrypted at rest like everything else
}

export const MAX_DOC_BYTES = 15 * 1024 * 1024;

// Metadata list and bodies are separate records, so listing never decrypts every file.
export const listDocuments = () => vault.read<DocumentMeta[]>('documents', []);
export const loadBody = (id: string) => vault.read<DocumentBody | null>(`doc.${id}`, null);

export const guessKind = (name: string): DocumentKind =>
  /cover/i.test(name) ? 'cover_letter' : /transcript/i.test(name) ? 'transcript' : /cert/i.test(name) ? 'certification' : 'resume';

export async function readFile(file: File): Promise<DocumentBody> {
  if (file.size > MAX_DOC_BYTES) throw new Error(`${file.name} is larger than 15 MB.`);
  const [bytes, text] = await Promise.all([file.arrayBuffer(), extractText(file).catch(() => '')]);
  return { data: toB64(new Uint8Array(bytes)), text };
}

/** Import a new document, or replace an existing one as a new version. */
export async function importDocument(file: File, replaceId?: string): Promise<{ meta: DocumentMeta; body: DocumentBody }> {
  const body = await readFile(file);
  const docs = await listDocuments();
  const prev = docs.find((d) => d.id === replaceId);
  const kind = prev?.kind ?? guessKind(file.name);
  const meta: DocumentMeta = prev
    ? { ...prev, name: file.name, mime: file.type || 'application/octet-stream', size: file.size, modifiedAt: now(), version: prev.version + 1 }
    : { id: newId('doc'), name: file.name, kind, mime: file.type || 'application/octet-stream', size: file.size, importedAt: now(), modifiedAt: now(), version: 1, tags: [], roles: [], isDefault: !docs.some((d) => d.kind === kind && d.isDefault) };
  await vault.write(`doc.${meta.id}`, body);
  await vault.write('documents', prev ? docs.map((d) => (d.id === meta.id ? meta : d)) : [...docs, meta]);
  return { meta, body };
}

export async function updateDocument(id: string, patch: Partial<DocumentMeta>) {
  let docs = await listDocuments();
  const target = docs.find((d) => d.id === id);
  if (!target) return;
  if (patch.isDefault) docs = docs.map((d) => (d.kind === (patch.kind ?? target.kind) ? { ...d, isDefault: false } : d));
  await vault.write('documents', docs.map((d) => (d.id === id ? { ...d, ...patch, modifiedAt: now() } : d)));
}

export async function deleteDocument(id: string) {
  await vault.write('documents', (await listDocuments()).filter((d) => d.id !== id));
  await vault.remove(`doc.${id}`);
}

/** The default document of a kind (explicit setting first), or the most recent one. */
export function pickDocument(docs: DocumentMeta[], kind: DocumentKind, preferredId?: string | null): DocumentMeta | undefined {
  const ofKind = docs.filter((d) => d.kind === kind);
  return ofKind.find((d) => d.id === preferredId) ?? ofKind.find((d) => d.isDefault) ?? ofKind.sort((a, b) => b.modifiedAt.localeCompare(a.modifiedAt))[0];
}
