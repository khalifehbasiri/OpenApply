# Architecture

OpenApply is a Chrome (Manifest V3) extension. Everything runs on the user's machine. There is no server, no account, no telemetry and no AI model inside the extension.

## Non-negotiable constraints

- No centralized backend. No mandatory accounts. No telemetry.
- No local or cloud AI models. Open-ended answers go through a *bring-your-own-AI* Prompt Builder: OpenApply builds the prompt, the user pastes it into the AI of their choice, then pastes the answer back.
- Encrypted local storage for every personal value.
- Deterministic autofill, reviewed by the user.
- Human-in-the-loop learning: nothing is learned or changed in the profile without the user approving it.
- The user always presses Submit. OpenApply never submits a form, accepts terms, or creates an account.

## Interfaces

| Interface | Where | Purpose |
| --- | --- | --- |
| Panel (`sidepanel.html`) | Docked on the right of the job page in a token-guarded iframe; Chrome's side panel where pages cannot be drawn on | Job card (salary, eligibility, sponsorship signals, tracking), one-click **Autofill**, a result summary, and rows that open the editor. Two sub-views: **Review fields** (every field with its mapping and confidence, unknown-field resolution, Training Mode, "learn from my edits") and **Answer questions** (Prompt Builder, Answer Importer) |
| Profile editor (`editor.html`) | A modal over the job page, opened from the panel (a popup window where pages cannot be drawn on) | "Your autofill information": profile sections, documents and profile updates with one save bar |
| Dashboard (`dashboard.html`) | Its own tab (extension page) | Overview, profile, documents, skills, Experience Bank, saved answers, learned mappings, applications, profile updates, settings, backup |
| Floating button (`launcher.js`) | Right edge of job postings and application forms | Appears by itself when a page looks like a job posting; a click docks the panel in the page or closes it. Registered only while its setting is on |
| Background worker | Service worker | Docks the panel in the page on toolbar or floating-button click (Chrome's side panel as fallback), issues its one-time frame token, registers the floating button, runs the auto-lock alarm |
| Content script (`content.js`) | Injected on demand into the job page | Scans form fields, reads job-posting metadata, writes approved values |

The side panel and the dashboard import the same `src/core` modules and read the same encrypted records. There is one profile database.

## Module map

```
src/
  core/
    registry/     Canonical Field Registry: every profile field, its aliases, type, validation and privacy policy
    vault/        WebCrypto encryption, passphrase, session key, auto-lock, typed record store
    profile/      Profile types, empty profile, path get/set, derived values, validation, completion
    recognition/  Field Recognition Engine: scanned field -> canonical field + confidence
    autofill/     Value resolution and formatting: canonical field -> value for one specific form control
    learning/     Personal Knowledge Base, edit classification, sanitized training export
    sync/         Profile update proposals, resume parsing, apply/revert history
    prompt/       Privacy-aware context selection, prompt builder, answer importer
    job/          Job-posting extraction and eligibility assessment
  content/        Page-side scanner, filler, job extractor (bundled as one IIFE)
  ui/             Shared design system (CSS tokens + React components)
  dashboard/      Dashboard app
  sidepanel/      Side panel app
  background/     Service worker
```

## The Canonical Field Registry

`src/core/registry` is the centre of the system. Each field is defined once, with:

- id (also its profile path, e.g. `personal.legalFirstName`, `education.school`)
- label, help text, section, data type, enum options
- recognition aliases and HTML `autocomplete` tokens
- validation (derived from the data type)
- sensitivity class, which supplies the default policy: autofill allowed, confirmation required, included in prompts, allowed in profile sync
- per-field overrides of that policy, derived-value functions, context dependence

Consumers:

```
                    Canonical Field Registry
   ┌──────────┬───────────┬──────────┬──────────┬───────────┬───────────┐
Dashboard  Validation  Recognition  Autofill  Training   Prompt      Sync /
forms                               resolver  Mode       privacy     export
                                                         filter      sanitizer
```

Adding a field to the registry makes it appear in the dashboard, become recognizable on forms, selectable in Training Mode, and governed by the right privacy policy, with no other code change.

## Autofill data flow

1. The side panel injects `content.js` into every frame of the active tab (`chrome.scripting`, on demand).
2. The page-side scanner returns field *descriptors*: label text, name/id, type, autocomplete, options, required flag, current value. It does not receive any profile data.
3. The side panel (a trusted extension page with the unlocked vault) runs recognition against the registry plus the user's Personal Knowledge Base.
4. The autofill resolver produces a fill plan. One click on **Autofill** writes only rows that resolved as *ready* (confidence above the threshold, no confirmation policy). Everything else (salary, uploads, ambiguous jurisdictions, unknown fields) waits in **Review fields** until the user selects it. Sensitive fields need explicit opt-in. Password fields are never touched.
5. The page-side filler writes those values, firing the events frameworks such as React listen for.
6. The user reviews the page and submits it themselves.

This keeps the profile out of the web page: a site only ever receives the values written into its own fields.

## Learning flow

After a scan, the user can fill or edit the page and press **Learn from my inputs**. The panel rescans and classifies each field the user changed or filled, including dropdown choices and fields that appeared after the scan. Values the profile already holds are skipped, and a page value is turned back into the stored form ("No" to NO, "Canada" to CA). Yes/no and decline answers are never used as a hint for which field a question is. Each suggestion shows the answer, one sentence on what OpenApply concluded, and buttons that name their result; nothing is saved until the user clicks:

| Observation | Kind | Button |
| --- | --- | --- |
| Question OpenApply does not know | New answer | Remember "X" for this question (saved answer) |
| Filled from a profile field, but the answer does not fit it ("No" in a date) | Wrong field | Remember "X" for this question |
| Unknown question whose answer equals a profile value | Missing mapping | Always fill this from "Field" (mapping everywhere) |
| Filled from one field, answer equals another field's value | Mapping correction | Fill it from "Field" on this site (site mapping) |
| Same value, different format | Formatting | Write it like this on this site (format rule) |
| Self-identification question | Self-ID | Save "X" to your profile (filled only after opting in) |
| Profile value empty, or different | Missing value / update | Save or update the profile (the click is the review) |
| Context-dependent field (salary, sponsorship) | Application answer | Keep it with this job only, or remember it for this question |

"Remember all" saves every new answer, wrong-field answer and self-identification answer in one click. A saved answer for an exact question is used before any guess: it fills text boxes, native and searchable dropdowns, and radios (long answers and consent checkboxes wait for confirmation).

Recognition ignores a one-word alias inside a longer sentence when the word is short ("first" in "First Nations", "to" in "I agree to the terms") or the sentence is a question of more than six words.

## Storage separation

| Store | Contents | Encrypted | Location |
| --- | --- | --- | --- |
| Global Knowledge Base | Field ids, aliases, rules, question classes. **No personal values.** | No (ships with the code) | `src/core/registry` |
| Secure Profile Vault | Profile, Experience Bank, sensitive optional data | Yes | `chrome.storage.local` `rec.profile` |
| Documents | Files and extracted text | Yes, one record per document | `rec.doc.<id>` |
| Personal Knowledge Base | User mappings, format rules, learned aliases | Yes | `rec.kb` |
| Profile update history | Proposals, previous values, provenance | Yes | `rec.proposals` |
| Application data | Saved jobs, applications, scoped answers | Yes | `rec.applications`, `rec.answers` |
| Settings | Theme, thresholds, auto-lock minutes | No (nothing personal) | `settings` |
| Session key | Raw AES key while unlocked | In memory only | `chrome.storage.session` |
| Editor token | One-time token for opening the editor over a page | In memory only | `chrome.storage.session` `editor.token` |
| Recent posting | The last structured job posting a tab showed (public text), for the application pages after it | In memory only, dropped when the tab closes | `chrome.storage.session` `job.<tabId>` |

Global knowledge is never written at runtime. The Training Mode export produces sanitized candidate aliases for a developer to review and add to the registry by pull request.

## Decisions

**React, plain CSS tokens, no Tailwind or shadcn/ui.** The dashboard is form-heavy and largely generated from the registry, so it needs a small set of components (field, record card, tag editor, dialog, toast). A ~400-line token-based stylesheet gives light/dark themes and a shared look across both pages with no build plugin and no copied component code to maintain. Revisit if the component count grows past what one stylesheet can hold.

**On-demand injection instead of a persistent content script.** The scanner and filler run on a page only when the side panel asks. The one always-on script is the optional floating button: a 3 KB script that reads page structure (JSON-LD `JobPosting`, the host and path, a file upload next to an email field) to decide whether to show itself. It holds no profile data, ignores synthetic clicks, and is unregistered entirely when the setting is off. Once a page has loaded and looks like a job page, it tells the service worker (once per address), which reads the posting from every frame (iCIMS keeps it in an iframe) and keeps a structured `JobPosting` for that tab. On an application form without one, the panel uses the posting from the same tab, or from the tab that opened it. `host_permissions: <all_urls>` is still required because applications span arbitrary ATS domains and multiple pages, where `activeTab` would lapse.

**Compact panel, editor as an in-page modal.** The panel shares the screen with the application form, so it holds only what is needed while applying. "Your autofill information" opens over the job page: the content script adds a dimmed backdrop and a cross-origin iframe of `editor.html`, so the page can neither read nor script the editor. This needs `editor.html` and `assets/*` to be web-accessible, which is guarded three ways:

- `use_dynamic_url`: resources are only reachable at a per-session random URL, so sites cannot probe whether OpenApply is installed.
- One-time token: the panel stores a random token in `chrome.storage.session` (unreadable by pages and content scripts) and puts it in the editor URL. A framed editor renders only with the current token and consumes it, so a page that saw the URL cannot frame the editor again to trick clicks.
- Fallback: on pages extensions cannot touch (browser pages, the Web Store, PDFs), or if the editor does not report ready within a few seconds, it opens as a centered popup window instead.

The dashboard itself (`dashboard.html`) is not web-accessible.

**Key in `chrome.storage.session`.** MV3 service workers are short-lived, so the derived AES key is kept in session storage (memory only, cleared on browser exit, not readable by content scripts) so the dashboard and panel stay unlocked together until auto-lock. See the threat model.

**No custom password manager.** Passwords stay with the browser's password manager. OpenApply fills the registration email and other non-password fields only. A website-bound credential vault is deferred until a separate security review.

**Native platform features first.** `<dialog>` for confirmations, `<datalist>` for searchable dropdowns, `Intl.DisplayNames` for country names, `Intl.supportedValuesOf` for currencies and time zones, WebCrypto for encryption. `pdfjs-dist` is the one runtime dependency beyond React, for local PDF text extraction.
