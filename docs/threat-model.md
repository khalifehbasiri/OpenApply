# Threat model

## Assets

1. Profile data: identity, contact, address, employment, education, Experience Bank.
2. Sensitive optional data: self-identification, disability, veteran status, immigration and work authorization.
3. Documents: resumes, transcripts, cover letters and their extracted text.
4. Third-party data: references' contact details.
5. Application history and saved answers.
6. The vault passphrase and the derived key.

## Trust boundaries

| Component | Trust | Can see |
| --- | --- | --- |
| Dashboard, editor, panel (extension pages, including when framed in a page) | Trusted | Decrypted data while unlocked |
| Background worker | Trusted | No decrypted data; only clears the session key |
| Content script (isolated world in the job page) | Semi-trusted: it runs next to hostile code | Form structure; values in the approved fill plan |
| Web page scripts | Untrusted | Whatever is written into the page's own fields |
| External AI chat (user-chosen) | Untrusted | Only the prompt the user reviews and copies |

## Threats and mitigations

| # | Threat | Mitigation |
| --- | --- | --- |
| T1 | Disk theft or malware reading browser storage | AES-256-GCM per record; key from PBKDF2-SHA-256 (600,000 iterations, 16-byte random salt); fresh 12-byte IV per write. A verifier record detects a wrong passphrase. |
| T2 | Key exposure while unlocked | Key lives only in `chrome.storage.session` (memory, trusted contexts only, cleared at browser exit). Auto-lock alarm clears it after the configured idle time; manual Lock button. |
| T3 | A malicious page harvesting the profile | The profile never enters the page. Scanning returns structure only; the fill plan carries only the approved values for that page's fields. Hidden and off-screen inputs are skipped. Password fields are never filled. |
| T4 | Silent disclosure of sensitive answers | Sensitive fields require the global "Use self-identification answers" opt-in *and* per-field confirmation in the review list. They are never inferred. |
| T5 | Sensitive data sent to an AI provider | Prompt context is built from an allow-list derived from registry policies. Sensitive, contact, address, reference and credential data are excluded and cannot be toggled in. The full prompt is shown before copying. |
| T6 | Personal data leaking into the shared knowledge base | Global KB is read-only code. Training export only contains sanitized labels/names/types and field ids; profile values, emails, phones and URLs are stripped and the export is tested for leaks. |
| T7 | Unwanted actions on the user's behalf | No code path submits forms, clicks buttons, accepts terms or creates accounts. No setting can enable it. |
| T8 | Profile corruption from a tailored resume or a one-off answer | Sync only *proposes*, except that a resume may fill fields that are still empty (listed in history, revertible); missing items never delete; context-dependent answers are saved per application; every applied change records the previous value and can be reverted. |
| T9 | Forgotten passphrase | No recovery by design (no server). Users are warned at setup; encrypted backups can be restored with the same passphrase. |
| T10 | Supply chain | Two runtime dependencies (React, pdfjs-dist), locked in `package-lock.json`. No remote code; extension CSP blocks it. |
| T11 | XSS in extension pages from imported data | React escapes all rendered text; no `dangerouslySetInnerHTML`. Job descriptions are converted to plain text before display. |
| T12 | A site detecting the extension, or framing the panel or editor to trick clicks (clickjacking) | Only `editor.html`, `sidepanel.html` and their assets are web-accessible, behind `use_dynamic_url` (a per-session random URL). A framed page renders only with a one-time token issued by the extension through `chrome.storage.session`, which pages and content scripts cannot read; anything else renders nothing. Both are cross-origin iframes, so the page cannot read them. A page can still restyle or cover the frame the user opened on it; Chrome's side panel (toolbar right-click menu) avoids the page entirely. Tested in `ui/editor-link.test.ts`. |

## Known gaps

- `host_permissions: <all_urls>` is broad. It is required for cross-domain, multi-page applications. The scanner and filler are injected only when the user acts in the side panel; the floating button runs on http(s) pages while its setting is on, reads only page structure, and can be switched off in Settings (which unregisters it).
- The content script shares the page's DOM, so a hostile page can read any value once it is written into its fields. That is inherent to autofill and is why values are only written on user approval.
- While the overlay is open, its dynamic URL is visible in the page's DOM, so that page can tell OpenApply is installed for the rest of the browser session. It still cannot frame a working editor (the token is spent).
- Session-key storage trades some exposure for usability (see T2). A stricter "unlock per page" mode is a possible setting.
- No credential vault. If one is ever added it needs its own review: origin binding, separate key, exclusion from every export.
