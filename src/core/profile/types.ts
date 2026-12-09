// The profile is registry-driven: section and field names come from src/core/registry/fields.ts.
export type Value = string | number | boolean | string[] | null | undefined;
export type Tristate = 'YES' | 'NO' | 'UNKNOWN';

export interface Rec {
  id: string;
  [key: string]: Value;
}

export type ProvenanceSource = 'manual' | 'resume' | 'application' | 'derived' | 'backup';

export interface Provenance {
  source: ProvenanceSource;
  addedAt: string;
  updatedAt: string;
  confirmedAt?: string;
  documentId?: string;
  /** Record fields to check after a resume import (guessed or not found); cleared when edited or confirmed. */
  review?: string[];
}

export interface Profile {
  version: 1;
  /** Object sections: data.personal.legalFirstName */
  data: Record<string, Record<string, Value>>;
  /** List sections: lists.education[0].school */
  lists: Record<string, Rec[]>;
  /** Keyed by field id, or "section:recordId" for list records. */
  provenance: Record<string, Provenance>;
  updatedAt: string;
}
