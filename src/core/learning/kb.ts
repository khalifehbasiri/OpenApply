import type { ScannedField } from '../../content/types';
import { humanize, normalize } from '../recognition/text';

/** A field id, "custom:<recordId>", "ignore" or "openEnded". */
export type Target = string;

export interface Mapping {
  signature: string;
  /** Set for site-only mappings; absent means "everywhere". */
  host?: string;
  target: Target;
  /** Normalized label, reused as a learned alias. */
  label: string;
  createdAt: string;
}

export interface FormatRule {
  host: string;
  fieldId: string;
  /** Digits replaced by "#", e.g. "(###) ###-####". */
  pattern: string;
  createdAt: string;
}

/** Sanitized: structure only, never values. Safe to export for global knowledge review. */
export interface TrainingExample {
  host: string;
  label: string;
  name: string;
  kind: string;
  context: string;
  target: Target;
  createdAt: string;
}

export interface KB {
  version: 1;
  mappings: Mapping[];
  formats: FormatRule[];
  examples: TrainingExample[];
}

export const emptyKB = (): KB => ({ version: 1, mappings: [], formats: [], examples: [] });

export const signatureOf = (f: Pick<ScannedField, 'label' | 'name' | 'kind'>) => [normalize(f.label), humanize(f.name), f.kind].join('|');
