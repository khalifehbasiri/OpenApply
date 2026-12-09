import { describe, expect, it } from 'vitest';
import { docxXmlToText, pdfLines, unzipEntry } from './extract';

/** Build a minimal ZIP with one entry, stored (0) or deflated (8). */
async function zip(name: string, content: string, deflate: boolean): Promise<ArrayBuffer> {
  const enc = new TextEncoder();
  const nameBytes = enc.encode(name);
  const raw = enc.encode(content);
  const data = deflate ? new Uint8Array(await new Response(new Blob([raw]).stream().pipeThrough(new CompressionStream('deflate-raw'))).arrayBuffer()) : raw;
  const local = new DataView(new ArrayBuffer(30));
  local.setUint32(0, 0x04034b50, true);
  local.setUint16(8, deflate ? 8 : 0, true);
  local.setUint32(18, data.length, true);
  local.setUint32(22, raw.length, true);
  local.setUint16(26, nameBytes.length, true);
  const central = new DataView(new ArrayBuffer(46));
  central.setUint32(0, 0x02014b50, true);
  central.setUint16(10, deflate ? 8 : 0, true);
  central.setUint32(20, data.length, true);
  central.setUint32(24, raw.length, true);
  central.setUint16(28, nameBytes.length, true);
  central.setUint32(42, 0, true);
  const cdOffset = 30 + nameBytes.length + data.length;
  const end = new DataView(new ArrayBuffer(22));
  end.setUint32(0, 0x06054b50, true);
  end.setUint16(8, 1, true);
  end.setUint16(10, 1, true);
  end.setUint32(12, 46 + nameBytes.length, true);
  end.setUint32(16, cdOffset, true);
  return new Blob([local, nameBytes, data, central, nameBytes, end]).arrayBuffer();
}

describe('document extraction', () => {
  it('reads stored and deflated zip entries', async () => {
    expect(await unzipEntry(await zip('word/document.xml', '<x>hello</x>', false), 'word/document.xml')).toBe('<x>hello</x>');
    expect(await unzipEntry(await zip('word/document.xml', '<x>hello deflate</x>', true), 'word/document.xml')).toBe('<x>hello deflate</x>');
    expect(await unzipEntry(await zip('other.xml', 'x', false), 'word/document.xml')).toBeNull();
  });

  it('turns DOCX XML into text with paragraphs', () => {
    const xml = '<w:body><w:p><w:r><w:t>Ada Lovelace</w:t></w:r></w:p><w:p><w:r><w:t>Skills: Python &amp; R</w:t><w:tab/><w:t>SQL</w:t></w:r></w:p></w:body>';
    expect(docxXmlToText(xml)).toBe('Ada Lovelace\nSkills: Python & R\tSQL');
  });
});

describe('PDF line layout', () => {
  // pdf.js text items: [scale, 0, 0, scale, x, y]; whitespace items mark gaps.
  const at = (str: string, x: number, y: number, width: number, hasEOL = false, size = 10) => ({ str, transform: [size, 0, 0, size, x, y], width, hasEOL });

  it('keeps right-aligned columns apart with a tab and joins words by their real gaps', () => {
    const text = pdfLines([
      at('W', 40, 700, 9, false, 12),
      at('ORK', 49, 700, 22),
      at(' ', 71, 700, 3),
      at('E', 74, 700, 8, false, 12),
      at('XPERIENCE', 82, 700, 60, true),
      at('Northwind', 40, 680, 50),
      at(' ', 90, 680, 400),
      at('Remote', 500, 680, 35, true),
      at('Platform Engineer (internship)', 40, 668, 150),
      at('Sep. 2023 – Aug. 2024', 450, 668, 100),
      at('–', 45, 656, 5),
      at('Built the thing', 55, 656, 80, true),
    ]);
    expect(text.split('\n')).toEqual(['WORK EXPERIENCE', 'Northwind\tRemote', 'Platform Engineer (internship)\tSep. 2023 – Aug. 2024', '– Built the thing']);
  });
});
