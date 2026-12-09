import { describe, expect, it } from 'vitest';
import { docxXmlToText, unzipEntry } from './extract';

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
