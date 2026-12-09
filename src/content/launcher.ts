// The floating OpenApply button. Registered on every http(s) page while the "Show the OpenApply
// button" setting is on; it only reads the page to decide whether it is a job posting or an
// application form, and never sees profile data. On a job page it tells the service worker once per
// address, which reads the posting so the application pages after it know the job. Clicking it asks
// the service worker to dock the panel in the page, or close it if open.
import { looksLikeJobPage } from './detect';

const CSS = `
:host { all: initial; position: fixed; right: 0; top: 32%; z-index: 2147483646; font: 600 12px system-ui, sans-serif; }
.tab { display: grid; place-items: center; width: 50px; height: 46px; padding: 0 0 0 4px; border: 0; border-radius: 23px 0 0 23px; cursor: pointer;
  background: linear-gradient(135deg, #3a7350, #234a31); box-shadow: 0 6px 22px rgba(15, 40, 25, 0.3); transform: translateX(8px); transition: transform 0.15s; }
.tab:hover, .tab:focus-visible { transform: translateX(0); outline: none; }
.tab:focus-visible { box-shadow: 0 0 0 3px #fff, 0 0 0 5px #2d5a3d; }
.mark { display: grid; place-items: center; width: 28px; height: 28px; border-radius: 8px; background: rgba(255, 255, 255, 0.18); color: #fff; font-size: 15px; font-weight: 800; }
.hide { position: absolute; top: -9px; left: -7px; width: 18px; height: 18px; border-radius: 50%; border: 0; padding: 0; cursor: pointer;
  background: #fff; color: #555; font-size: 12px; line-height: 18px; box-shadow: 0 1px 4px rgba(0, 0, 0, 0.3); opacity: 0; transition: opacity 0.15s; }
:host(:hover) .hide, .hide:focus-visible { opacity: 1; }
.hint { position: absolute; right: 58px; top: 2px; width: 220px; padding: 8px 10px; border-radius: 8px; background: #2a1a14; color: #fff6ea; font-weight: 500; line-height: 1.35; box-shadow: 0 6px 22px rgba(0, 0, 0, 0.3); }
.hint[hidden] { display: none; }`;

const host = document.createElement('openapply-launcher');
const root = host.attachShadow({ mode: 'closed' });
root.innerHTML = `<style>${CSS}</style>
<button class="tab" type="button" title="Open OpenApply" aria-label="Open OpenApply"><span class="mark" aria-hidden="true">O</span></button>
<button class="hide" type="button" title="Hide on this page" aria-label="Hide the OpenApply button on this page">×</button>
<div class="hint" role="status" hidden>Click the OpenApply icon in the browser toolbar to open the panel.</div>`;
const [tab, hide] = root.querySelectorAll('button');
const hint = root.querySelector<HTMLElement>('.hint')!;

let dismissed = false;
const alive = () => !!globalThis.chrome?.runtime?.id; // false once the extension is reloaded or removed

const showHint = () => {
  hint.hidden = false;
  setTimeout(() => (hint.hidden = true), 5000);
};

tab.addEventListener('click', (e) => {
  if (!e.isTrusted) return; // a page script cannot press it for the user
  if (!alive()) return host.remove();
  chrome.runtime.sendMessage({ type: 'openapply:togglePanel' }).then((r?: { ok: boolean }) => !r?.ok && showHint(), showHint);
});
hide.addEventListener('click', () => {
  dismissed = true;
  host.remove();
});

let reported = '';
function update() {
  const job = alive() && looksLikeJobPage();
  // After load, so postings in iframes (iCIMS) are there to read.
  if (job && document.readyState === 'complete' && reported !== location.href) {
    reported = location.href;
    chrome.runtime.sendMessage({ type: 'openapply:jobPage' }).catch(() => {});
  }
  const show = !dismissed && job;
  if (show && !host.isConnected) document.documentElement.append(host);
  if (!show && host.isConnected) host.remove();
}

// Single-page job boards change content without reloading: re-check at most once a second.
let pending: number | undefined;
new MutationObserver(() => {
  pending ??= window.setTimeout(() => {
    pending = undefined;
    update();
  }, 1000);
}).observe(document.documentElement, { childList: true, subtree: true });
addEventListener('load', update);
update();
