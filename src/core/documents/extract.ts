// Local, deterministic text extraction. No AI, no network.

/** Read one entry from a ZIP archive (DOCX is a ZIP). Supports stored and deflated entries. */
export async function unzipEntry(buf: ArrayBuffer, name: string): Promise<string | null> {
  const v = new DataView(buf);
  let eocd = buf.byteLength - 22;
  while (eocd >= 0 && v.getUint32(eocd, true) !== 0x06054b50) eocd--;
  if (eocd < 0) return null;
  const count = v.getUint16(eocd + 10, true);
  let p = v.getUint32(eocd + 16, true);
  const dec = new TextDecoder();
  for (let i = 0; i < count && p + 46 <= buf.byteLength; i++) {
    if (v.getUint32(p, true) !== 0x02014b50) return null;
    const method = v.getUint16(p + 10, true);
    const size = v.getUint32(p + 20, true);
    const [nlen, elen, clen] = [v.getUint16(p + 28, true), v.getUint16(p + 30, true), v.getUint16(p + 32, true)];
    const offset = v.getUint32(p + 42, true);
    if (dec.decode(new Uint8Array(buf, p + 46, nlen)) === name) {
      const start = offset + 30 + v.getUint16(offset + 26, true) + v.getUint16(offset + 28, true);
      const data = new Uint8Array(buf, start, size);
      if (method === 0) return dec.decode(data);
      if (method !== 8) return null;
      return new Response(new Blob([data]).stream().pipeThrough(new DecompressionStream('deflate-raw'))).text();
    }
    p += 46 + nlen + elen + clen;
  }
  return null;
}

const ENTITIES: Record<string, string> = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'" };

export const docxXmlToText = (xml: string) =>
  xml
    .replace(/<w:tab\/>/g, '\t')
    .replace(/<w:br\/>|<\/w:p>/g, '\n')
    .replace(/<[^>]+>/g, '')
    .replace(/&(amp|lt|gt|quot|apos);/g, (_, e) => ENTITIES[e])
    .replace(/&#(\d+);/g, (_, n) => String.fromCharCode(Number(n)))
    .replace(/\n{3,}/g, '\n\n')
    .trim();

async function pdfText(buf: ArrayBuffer): Promise<string> {
  const pdfjs = await import('pdfjs-dist');
  pdfjs.GlobalWorkerOptions.workerSrc = (await import('pdfjs-dist/build/pdf.worker.min.mjs?url')).default;
  const doc = await pdfjs.getDocument({ data: new Uint8Array(buf) }).promise;
  const pages: string[] = [];
  for (let i = 1; i <= doc.numPages; i++) {
    const content = await (await doc.getPage(i)).getTextContent();
    pages.push(pdfLines(content.items.filter((it) => 'str' in it)));
  }
  return pages.join('\n').trim();
}

export interface PdfItem {
  str: string;
  transform: number[]; // [a, b, c, d, x, y]
  width: number;
  hasEOL?: boolean;
}

/**
 * Rebuild lines from positioned PDF text. Words are joined by their real gaps (so small-caps
 * headings stay whole) and a wide gap becomes a tab, which keeps right-aligned dates and
 * locations apart from the title or company on the same line.
 */
export function pdfLines(items: PdfItem[]): string {
  let out = '';
  let end: number | undefined; // where the last text on this line ended
  let y = 0;
  let space = false;
  const newline = () => {
    out += '\n';
    end = undefined;
    space = false;
  };
  for (const it of items) {
    const [a, b, , , x, iy] = it.transform;
    const size = Math.hypot(a, b) || 10;
    if (end !== undefined && (Math.abs(iy - y) > size / 2 || x - end < -size)) newline();
    if (!it.str.trim()) {
      space = true; // pdf.js marks gaps with whitespace items; the next item's position says how wide
    } else {
      if (end !== undefined) {
        const gap = x - end;
        out += gap > size * 2 ? '\t' : space || gap > size * 0.15 ? ' ' : '';
      }
      out += it.str;
      end = x + it.width;
      y = iy;
      space = false;
    }
    if (it.hasEOL && end !== undefined) newline();
  }
  return out.replace(/ +/g, ' ').replace(/ ?\t ?/g, '\t').replace(/[ \t]+\n/g, '\n').trim();
}

/** Text from PDF, DOCX or plain-text files. Returns '' for formats we cannot read. */
export async function extractText(file: File): Promise<string> {
  const name = file.name.toLowerCase();
  if (file.type === 'application/pdf' || name.endsWith('.pdf')) return pdfText(await file.arrayBuffer());
  if (name.endsWith('.docx')) {
    const xml = await unzipEntry(await file.arrayBuffer(), 'word/document.xml');
    return xml ? docxXmlToText(xml) : '';
  }
  if (file.type.startsWith('text/') || /\.(txt|md|markdown|rtf)$/.test(name)) return (await file.text()).trim();
  return '';
}
