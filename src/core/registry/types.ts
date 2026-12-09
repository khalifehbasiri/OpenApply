import type { Profile, Value } from '../profile/types';

export type FieldType =
  | 'text'
  | 'longtext'
  | 'email'
  | 'phone'
  | 'url'
  | 'month'
  | 'date'
  | 'number'
  | 'boolean'
  | 'enum' // suggestions, custom answers allowed
  | 'multi' // fixed options, several allowed
  | 'tristate' // YES | NO | UNKNOWN
  | 'country' // ISO 3166-1 alpha-2
  | 'currency' // ISO 4217
  | 'timezone' // IANA
  | 'list' // free list of strings
  | 'bullets' // ordered bullet points, one string each (a job's description)
  | 'file'; // an uploaded document, resolved from the document library

export type Sensitivity = 'professional' | 'personal' | 'contact' | 'sensitive';

export interface FieldPolicy {
  /** May be written into web forms at all. */
  autofill: boolean;
  /** Must be ticked by the user in the review list before it is filled. */
  confirm: boolean;
  /** Included in Prompt Builder context by default. */
  prompt: boolean;
  /** May be changed by profile synchronization proposals. */
  sync: boolean;
}

export type NavGroup = 'profile' | 'eligibility' | 'intelligence' | 'settings';

export interface SectionDef {
  id: string;
  label: string;
  group: NavGroup;
  /** Dashboard page this section renders on (defaults to its id). */
  page?: string;
  list?: boolean;
  sensitivity: Sensitivity;
  description?: string;
  /** Keys whose values name a record in lists, e.g. ['title', 'company']. */
  titleKeys?: string[];
  /** Words near a form field that suggest this section (disambiguates "start date"). */
  context?: string[];
}

export interface FieldDef {
  /** "section.key". Also the profile path. */
  id: string;
  section: string;
  key: string;
  label: string;
  type: FieldType;
  help?: string;
  options?: string[];
  aliases?: string[];
  autocomplete?: string[];
  sensitivity: Sensitivity;
  policy?: Partial<FieldPolicy>;
  /** Answers depend on the job (salary, sponsorship): edits are saved per application. */
  contextual?: boolean;
  /** Not stored: always computed from other fields. */
  computed?: boolean;
  /** Computes the value (computed fields) or a fallback when the stored value is empty. */
  derive?: (p: Profile, index: number) => Value;
  /** Counts toward profile completion. */
  core?: boolean;
  /** A second-choice field, tried when this answer is not among a form's options (forms word race and ethnicity differently). */
  fallback?: string;
}
