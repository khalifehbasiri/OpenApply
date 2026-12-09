# Acceptance criteria

Each scenario lists what must hold and where it is checked. "Test" points at an automated test in `src`; "Manual" is a step in the developer checklist at the bottom.

## 1. Profile management
Adding several education and work records, skills, links and preferences in the dashboard persists them encrypted across reloads.
- Test: `vault/vault.test.ts` (encrypted round trip, nothing in plain text in storage)
- Manual: add records, reload the dashboard, unlock, confirm values.

## 2. Resume update
Importing a resume with new skills and links proposes additions and never deletes existing data.
- Test: `sync/sync.test.ts` ("never proposes deletions", "proposes new skills only")

Every job and degree on the resume becomes a record with separate fields and one bullet per description line; two titles at one employer stay two jobs, and a job already saved only gets its missing details.
- Test: `sync/resume-sections.test.ts`, `documents/extract.test.ts` ("PDF line layout")

The first import saves what fills empty fields and empty sections without asking; a later resume's new jobs, skills and different values wait for review. Guessed or missing fields are flagged until edited or confirmed.
- Test: `sync/resume-sections.test.ts` ("first import and review flags")

## 3. Unknown field learning
An unfamiliar label ("Forename") can be mapped to a canonical field, and the mapping works on the next compatible form.
- Test: `recognition/recognition.test.ts` ("uses personal mappings on later forms")

## 4. Sensitive field detection
Voluntary demographic questions are recognized as sensitive but not filled without the opt-in and confirmation.
- Test: `autofill/autofill.test.ts` ("sensitive fields need opt-in")

## 5. Country-specific sponsorship
Different answers for Canada and the United States resolve by the jurisdiction in the question or job posting; ambiguity asks the user.
- Test: `autofill/autofill.test.ts` ("work authorization by country", "ambiguous jurisdiction is not filled")

## 6. Skills multiselect
With dozens of skills, a multiselect gets exact matches and approved aliases, no duplicates, no substitutions (Java ≠ JavaScript).
- Test: `autofill/autofill.test.ts` ("skills multiselect"); `sync/sync.test.ts` (skill extraction boundaries)
- Known gap: custom JavaScript comboboxes (roadmap 17).

## 7. Profile correction
An edit is classified as formatting, profile change, application-specific answer or mapping correction.
- Test: `learning/learning.test.ts` ("classifies edits")

## 8. Registration form
Account creation forms get the registration email and name; password fields are never filled.
- Test: `content/content.test.ts` ("never fills passwords"); `recognition/recognition.test.ts`

## 9. Prompt generation
Several open-ended questions produce one prompt with the job description, resume text, relevant Experience Bank records, approved context and the questions; sensitive data is absent.
- Test: `prompt/prompt.test.ts`

## 10. Production knowledge export
The training export contains mappings and labels only, never profile values or credentials.
- Test: `learning/learning.test.ts` ("export contains no profile values")

## 11. Searchable dropdowns and uploads
Searchable dropdowns get an option picked from their list, not typed text: a place matches by city first, a search that finds nothing retries with the city alone, and a second choice is tried when the list has none of the first. A box that never shows a list keeps the typed answer. Upload labels ignore hidden status text, and the default resume attaches without asking unless that setting is on.
- Test: `content/content.test.ts` ("searchable dropdowns", "labels"), `autofill/autofill.test.ts` ("second choices and the resume")

## Developer checklist (manual)

The whole flow can be rehearsed without loading the extension: `npm run dev`, then open `/dev/sidepanel.html` (panel beside a fixture job form) and `/dev/dashboard.html`.

1. `npm install && npm run build`, load `dist/` as an unpacked extension.
2. Create a vault, fill the profile, reload, unlock.
3. Open a Greenhouse or Lever posting: the floating OpenApply button appears on the right edge. Click it to dock the panel in the page, then press **Autofill**: confident fields are filled, the rest are counted as "to review".
4. Open **Review fields**, select the remaining fields you want, fill them.
5. Change a value on the page, press **Learn from my inputs**, accept a proposal under **Profile updates**, then revert it.
6. Map an unknown field in Training Mode, reload the page, autofill again: it is recognized.
7. Build a prompt for an open-ended question under **Answer questions**, paste an answer back, fill it.
8. Open **Your autofill information**: the editor opens as a modal over the page. Clicking the backdrop or pressing Escape closes it, and asks first if there are unsaved changes. On a `chrome://` page it opens as a window instead.
9. Lock the vault: the panel, editor and dashboard all lock.
