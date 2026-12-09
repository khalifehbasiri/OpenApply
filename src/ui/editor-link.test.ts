import { beforeEach, describe, expect, it } from 'vitest';
import { installFakeChrome } from '../test/fake-chrome';
import { editorUrl, frameAllowed, frameUrl } from './editor-link';

beforeEach(() => {
  installFakeChrome();
  Object.assign(chrome, { runtime: { getURL: (p: string) => `chrome-extension://guid/${p}` } });
});

const search = (url: string) => new URL(url).search;

describe('editor framing guard', () => {
  it('lets the panel-issued token open the framed editor exactly once', async () => {
    const url = await editorUrl('#/work');
    expect(url).toMatch(/^chrome-extension:\/\/guid\/editor\.html\?t=[\w-]+#\/work$/);
    expect(await frameAllowed(search(url), true)).toBe(true);
    expect(await frameAllowed(search(url), true)).toBe(false);
  });

  it('refuses a framed editor without the current token', async () => {
    const old = await editorUrl();
    await editorUrl(); // a newer open replaces the token
    expect(await frameAllowed(search(old), true)).toBe(false);
    expect(await frameAllowed('', true)).toBe(false);
    expect(await frameAllowed('?t=guess', true)).toBe(false);
  });

  it('guards the panel docked in a page the same way', async () => {
    const url = await frameUrl('sidepanel.html');
    expect(url).toMatch(/^chrome-extension:\/\/guid\/sidepanel\.html\?t=[\w-]+$/);
    expect(await frameAllowed(search(url), true)).toBe(true);
    expect(await frameAllowed(search(url), true)).toBe(false); // a site cannot reuse it
  });

  it('needs no token at the top level (popup window fallback)', async () => {
    expect(await frameAllowed('', false)).toBe(true);
  });
});
