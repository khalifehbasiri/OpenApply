# Roadmap

The developer alpha should be usable on real applications as early as possible. The dashboard is built incrementally on the same registry and vault.

| # | Phase | Status |
| --- | --- | --- |
| 1 | Architecture planning and documents | Done |
| 2 | Browser extension scaffold | Done |
| 3 | Secure local vault | Done: passphrase, AES-GCM records, session key, idle auto-lock, passphrase change, encrypted backup and restore |
| 4 | Canonical Field Registry | Done: ~200 fields with aliases, types, validation and privacy policies |
| 5 | Dashboard design system | Done: light and dark themes, shared by panel and dashboard |
| 6 | Basic profile management | Done: registry-driven pages, one draft and save bar, settings search |
| 7 | Skills and repeatable records | Done: skill dictionary with aliases, dedupe and merge; reorderable records |
| 8 | Form Scanner | Done: inputs, selects, radio and checkbox groups, file inputs, all frames |
| 9 | Field Recognition Engine | Done: deterministic scoring, personal mappings first |
| 10 | Developer Training Mode | Done: map any field per site or everywhere, sanitized export |
| 11 | Basic autofill | Done: one-click fill of confident fields, review list for the rest |
| 12 | Real-world developer testing | **Next**: Greenhouse, Lever, Ashby, Workday, iCIMS, SmartRecruiters |
| 13 | Profile synchronization and change proposals | Done: proposals from resumes and form edits, bulk review, revert history |
| 14 | Resume management and parsing | Partial: PDF, DOCX and text extraction; contact, links and skills are proposed. Employment and education history are not parsed yet |
| 15 | Expanded Experience Bank | Done (basic): projects and stories ranked into prompts |
| 16 | Prompt Builder and Answer Importer | Done |
| 17 | Advanced component automation | Planned: custom JavaScript comboboxes (react-select, Workday widgets), date pickers, typeahead locations |
| 18 | Multi-page workflows | Planned: autofill works page by page today; no step tracking across pages |
| 19 | Job intelligence and eligibility | Done: JSON-LD and page fallback, salary, sponsorship and clearance signals, per-country eligibility |
| 20 | Production hardening | Planned: icons and store listing, end-to-end tests on saved ATS pages, accessibility audit, Firefox |
| 21 | Application tracking and more | Done (basic): saved and applied jobs, status, notes, answers per application |

## Deferred on purpose

- Credential vault: passwords stay with the browser password manager until a separate security review.
- Any AI inside the extension.
- Sync between devices (would need a server or a user-chosen file location).
- In-page overlays: the profile editor stays an extension window (see the threat model, T12).
