// Messages exchanged between the side panel and the page. Scans carry structure, never profile data.
export type FieldKind =
  | 'text'
  | 'textarea'
  | 'email'
  | 'tel'
  | 'url'
  | 'number'
  | 'date'
  | 'month'
  | 'select'
  | 'multiselect'
  | 'radio'
  | 'checkbox'
  | 'checkboxGroup'
  | 'file'
  | 'password';

export interface ScannedOption {
  value: string;
  label: string;
}

export interface ScannedField {
  /** Stable key for this page load (data-openapply-key on the element). */
  key: string;
  frameId?: number;
  kind: FieldKind;
  label: string;
  name: string;
  placeholder: string;
  autocomplete: string;
  /** Nearby legend or heading text, e.g. "Education". */
  context: string;
  options: ScannedOption[];
  required: boolean;
  value: string | string[];
  /** Most characters the box takes: its maxlength, or a "max 500 characters" / "0/500" hint beside it. */
  maxLength?: number;
}

export interface FillInstruction {
  key: string;
  value: string | string[] | boolean;
  /** Answers to try in a searchable dropdown when the list has no option for the first. */
  alternatives?: string[];
  file?: { name: string; type: string; data: string };
}

export interface FillResult {
  key: string;
  ok: boolean;
  reason?: string;
  /** What the field shows now, when that differs from what was asked (the option a searchable list picked). */
  value?: string;
}

export interface JobPosting {
  url: string;
  host: string;
  source: 'json-ld' | 'page';
  title?: string;
  company?: string;
  location?: string;
  countries: string[];
  remote?: boolean;
  employmentType?: string;
  salary?: { currency?: string; min?: number; max?: number; unit?: string; text?: string };
  datePosted?: string;
  description: string;
  /** JSON-LD, a known applicant tracking system, an application form or a jobs URL. */
  likelyJob: boolean;
}
