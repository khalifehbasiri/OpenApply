# OpenApply

A private, local-first browser extension that fills in job applications for you.

- **No backend, no accounts, no telemetry.** Nothing you enter leaves your browser.
- **Encrypted vault.** Your profile, resumes and history are encrypted with a passphrase only you know.
- **Deterministic autofill.** No AI inside. Fields are recognized by rules you can inspect and correct.
- **You stay in control.** One click fills the fields OpenApply is sure about. Everything else waits for your review, and you always press Submit yourself.

## What it does

**Floating button.** On job postings and application forms, a small OpenApply button appears on the right edge of the page. Click it to open the panel. You can hide it on a page, or turn it off in Settings. While it is on, opening a posting is enough for OpenApply to know the job: the title, company and description carry over to the application pages after it (also when Apply opens a new tab), where the panel and the Prompt Builder use them.

**Panel, docked in the page.** The floating button or the toolbar icon opens it along the right edge of the job page; × closes it. It is an extension page in a sealed frame, so the site can neither read nor script it. On pages extensions cannot draw on (browser pages, the Web Store, PDFs) it opens in Chrome's side panel instead, which is also on the toolbar icon's right-click menu. It stays compact so the form keeps most of the screen:

- A job card: company, title, location, salary, sponsorship signals and whether you can work in the job's country, based on your own per-country work authorization.
- **Autofill** scans the form (opening collapsed sections that hold fields, as on SAP SuccessFactors) and fills confident fields: names, contact details, links, address, work authorization for the right country, availability and saved answers. Your default resume is attached too (turn on **Ask before attaching your resume** in Settings to confirm it each time). Fields that already hold something are overwritten with your saved values; turn on **Keep values already on the page** to skip them instead.
- Searchable dropdowns, like Greenhouse's Location, Country and yes/no questions, only accept an option picked from their list. Autofill types the answer, waits for the list and clicks the option that fits; for a place the city must match ("Ottawa, ON, Canada" picks "Ottawa, Ontario, Canada", not "Ottawa South"). If the full place finds nothing it searches for the city alone.
- Race and ethnicity have a second choice, tried when a form's list has none of your first, since forms word these options differently.
- A summary shows what still needs you. **Review fields** lists every field with its mapping and confidence, so you can confirm salary or a cover letter upload, map an unknown field, or correct a mapping for one site or everywhere (Training Mode).
- **Learn from my inputs** shows what you typed or picked on the page, says in one sentence what OpenApply made of it, and offers buttons that name their result, such as **Remember "No" for this question** or **Save "Man" to your profile**. **Remember all** saves every answer to a question OpenApply did not know, and those answers fill the same question next time, in dropdowns too. It covers fields you filled yourself and questions that appeared after the scan.
- **Answer questions** builds a prompt for open-ended questions to paste into the AI you already use. It contains the job description, your chosen resume and relevant projects and stories. Contact details, identity, self-identification and references are never included. You can paste the reply back and fill it.
- **Your autofill information** opens your profile as a modal over the page: sections on the left, the form on the right, one Save button. Close it with ✕, Escape or a click outside. Long lists (country, currency, time zone and the other choices) are searchable: type a few letters, then pick with a click, Enter or Tab.

**Dashboard.**

- Your profile: personal, contact, education, work, skills, certifications, languages, Experience Bank, references, work authorization per country, salary expectations, availability and optional self-identification.
- Resumes and documents, with text extracted locally from PDF and DOCX files. **View** opens a document in a small viewer (PDFs in the browser's own viewer, other files as their text), from the Documents page, an upload row in Review fields, or the resume chosen for a prompt.
- Profile updates: changes found in a new resume or in your form edits, shown side by side. Accept or reject each one; accepted changes can be reverted.
- Your first resume fills the profile without asking: anything that goes into an empty field, and every job, degree and skill when that section is still empty. Later resumes that differ from your profile wait for review. Everything saved this way is listed in the history and can be reverted.
- Resume import reads your name, contact details, links, skills, every job (employer, title, employment type, place, dates, bullets) and every degree (school, degree, field, minor, GPA, coursework, dates). Two titles at the same employer become two jobs. A job's company, title, place, dates and each bullet are separate fields, as application forms ask for them. **Compare with profile** re-reads a resume you imported earlier.
- Imported fields worth a second look are marked in red: a month assumed from a year-only date, a title and employer told apart by layout alone, or a key field the resume does not have. Edit the field or press **Looks right** to clear it; the editor and panel count what is left.
- Applications, saved answers, learned mappings with a sanitized training export, settings, encrypted backup and restore.

## Install (developer build)

Requires Node 22+ and Chrome 130+.

```sh
npm install
npm run build
```

Then open `chrome://extensions`, turn on **Developer mode**, choose **Load unpacked** and select the `dist/` folder. Click the OpenApply toolbar button on a web page to open the panel. The dashboard opens on first install, where you create your vault.

## Development

```sh
npm run dev        # Vite dev server on http://localhost:5173
npm test           # unit tests (Vitest, jsdom)
npm run typecheck
npm run check      # typecheck + tests + production build
```

The extension pages can be worked on without reloading the extension. A small shim fakes the `chrome.*` APIs over `localStorage`:

- `http://localhost:5173/dev/sidepanel.html`: the side panel beside a fixture job form (`dev/form.html`) that acts as the active tab, so scan, fill and learn all work.
- `http://localhost:5173/dev/dashboard.html`: the dashboard. `http://localhost:5173/dev/editor.html` is the profile editor on its own; in the side panel page it opens over the fixture form.

## Project layout

```
src/
  core/        registry, vault, profile, recognition, autofill, learning, sync, prompt, job (no UI)
  content/     page-side scanner, filler and job extractor, injected on demand
  sidepanel/   side panel app
  dashboard/   dashboard and editor window
  ui/          shared styles and components
  background/  service worker (panel behaviour, auto-lock)
docs/          architecture, data model, threat model, roadmap, acceptance criteria
```

Start with [docs/architecture.md](docs/architecture.md). Privacy and security decisions are in [docs/threat-model.md](docs/threat-model.md), and what is done or still planned is in [docs/roadmap.md](docs/roadmap.md).

## Privacy in one paragraph

Your data is stored in `chrome.storage.local`, encrypted with AES-256-GCM using a key derived from your passphrase (PBKDF2-SHA-256, 600,000 iterations). While unlocked, the key is held in session memory and cleared after the idle time you choose. Web pages only see the values written into their own fields. The floating button checks each page for a job posting (it can be turned off). On a posting, OpenApply reads the public job details and keeps them in memory for that tab until you close it, so the application pages that follow know the job. Everything else runs only when you open the panel, and filling only when you press Autofill. Password fields are never touched. There is no server and no analytics, and no way to recover a forgotten passphrase. Keep an encrypted backup.

## Limitations

- Searchable dropdowns are filled when they follow the ARIA combobox pattern (react-select and most others). Workday's own widgets are not filled yet.
- Resume parsing follows section headings, dates and layout. Two-column resumes and unusual layouts can be misread, so check the fields marked in red after an import.
- The extension requests access to all sites because applications span many applicant tracking systems.

## License

[MIT](LICENSE)
