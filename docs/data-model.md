# Data model

Types live in `src/core/profile/types.ts` and field definitions in `src/core/registry/fields.ts`. This page summarizes them.

## Profile

The profile is one object, grouped by section. Object sections hold single values; list sections hold repeatable records with a stable `id`.

| Section | Shape | Notes |
| --- | --- | --- |
| `personal` | object | Legal and preferred names kept separate, prefix, suffix, pronouns. Full name and initials are derived, never stored. International names are not split automatically. |
| `contact` | object | Primary/alternative email and phone, phone type, calling code and phone country (separate from residence). |
| `address` | object | Two lines, unit, country, region, city, county/district, postal code, time zone. |
| `links` | object + list | LinkedIn, GitHub, GitLab, portfolio, website, plus arbitrary `{label, url}` links. |
| `education` | list | Degree type and field of study stored separately; month dates; GPA and scale; status. |
| `work` | list | Summary, and the description as a list of bullet points; responsibilities, accomplishments, technologies, verified metrics; month dates; current flag. |
| `skills` | list | Canonical name, aliases, category, user-confirmed proficiency and years (null until confirmed), related records. |
| `certifications`, `languages`, `projects`, `stories`, `references` | lists | Projects and STAR stories form the Experience Bank used by the Prompt Builder. References are third-party data and are never put in prompts. |
| `workAuth` | list, one per country | Citizenship, permanent residence, authorization, sponsorship *now* and *in future* as `YES/NO/UNKNOWN`, basis, expiry, restrictions, last confirmed. Never a government ID number. |
| `preferences` | object | Titles, industries, seniority, employment types, countries, cities, relocation, arrangement, travel, hours, commute, time zone, clearance. |
| `compensation` | object + list | Default expectation (min/max/exact, currency, period, base/total, negotiable) plus context-specific entries by country, role or employment type. Current salary is a separate field. |
| `availability` | object | Earliest/preferred start, notice period in weeks (resolved at fill time), availability by employment type. |
| `selfId` | object | All optional. Every question offers decline options. Includes the Canadian Employment Equity questions (`indigenous`, `visibleMinority`). Race and ethnicity each have a second choice (`raceAlt`, `ethnicityAlt`), tried when a form has none of the first; second choices are never matched to a form field on their own. Autofill requires a separate opt-in. Never in prompts or exports. |
| `additional` | object | "Anything else we should know?", career goals, application instructions, writing tone and length, custom prompt instructions. |
| `registration` | object | Preferred registration email and name. No passwords. |
| `custom` | list | User-defined local fields created in Training Mode. |
| `provenance` | map | Per path: source (manual, resume, application, derived, backup), dates added/updated/confirmed, document id. |

## Field definition

```ts
interface FieldDef {
  id: string;              // profile path; list sections use "section.key"
  label: string;
  section: SectionId;
  type: 'text' | 'longtext' | 'email' | 'phone' | 'url' | 'month' | 'date' | 'number' | 'boolean'
      | 'enum' | 'multi' | 'tristate' | 'country' | 'currency' | 'timezone' | 'list';
  options?: string[];
  aliases?: string[];      // recognition phrases (global KB)
  autocomplete?: string[]; // HTML autocomplete tokens
  sensitivity: 'professional' | 'personal' | 'contact' | 'sensitive';
  policy?: Partial<FieldPolicy>;  // overrides of the sensitivity defaults
  contextual?: boolean;    // salary, sponsorship...: answers may be application-scoped
  derive?: (p: Profile) => string | undefined;
}

interface FieldPolicy { autofill: boolean; confirm: boolean; prompt: boolean; sync: boolean }
```

Default policies by sensitivity:

| Sensitivity | Autofill | Confirm | Prompt | Sync |
| --- | --- | --- | --- | --- |
| professional | yes | no | yes | yes |
| personal | yes | no | no | yes |
| contact | yes | no | no | yes |
| sensitive | opt-in | yes | **never** | **no** |

## Personal Knowledge Base

```ts
interface Mapping   { signature: string; host?: string; fieldId: string; label: string; createdAt: string }
interface FormatRule { host: string; fieldId: string; pattern: string }   // e.g. "(###) ###-####"
interface TrainingExample { label: string; name: string; type: string; fieldId: string; host: string }
```

A signature is the normalized label + name + control type. Training examples are sanitized: any substring equal to a profile value, plus anything shaped like an email, phone number or URL, is removed before storing.

## Profile update proposal

```ts
interface Proposal {
  id: string;
  path: string;             // e.g. "skills", "contact.primaryPhone", "links.portfolio"
  kind: 'add' | 'modify' | 'conflict';
  previous?: unknown;
  proposed: unknown;
  source: { type: 'resume' | 'application' | 'manual'; documentId?: string; url?: string };
  scope: 'global' | 'application';
  detectedAt: string;
  status: 'pending' | 'accepted' | 'rejected' | 'applied' | 'reverted';
  review?: string[];        // fields of a new record to check (guessed or missing)
  auto?: boolean;           // fills something empty: saved on import without asking
}
```

Accepting applies the change and keeps `previous`, so an applied proposal can be reverted. An applied record proposal copies `review` into that record's provenance, which the editor shows as red fields until the user edits or confirms them.

## Applications and saved answers

```ts
interface Application {
  id: string; company: string; title: string; url: string; location?: string; salary?: string;
  status: 'saved' | 'applied' | 'interviewing' | 'offer' | 'rejected' | 'withdrawn';
  savedAt: string; appliedAt?: string; resumeId?: string; description?: string;
  answers: { question: string; answer: string; fieldId?: string }[];
  notes?: string;
}

interface SavedAnswer {
  id: string; question: string; answer: string; intent?: string;
  scope: { type: 'general' | 'company' | 'role'; company?: string; role?: string };
  createdAt: string;
}
```

## Documents

```ts
interface DocumentMeta { id: string; name: string; kind: 'resume' | 'cover_letter' | 'transcript' | 'certification' | 'other';
  mime: string; size: number; importedAt: string; modifiedAt: string; version: number; tags: string[];
  roles: string[]; isDefault: boolean }
interface DocumentBody { data: string /* base64 */; text: string /* extracted */ }
```

Metadata and bodies are separate encrypted records so listing documents never decrypts every file.
