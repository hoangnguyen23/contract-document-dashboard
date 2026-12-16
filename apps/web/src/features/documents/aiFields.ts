import type { AiResult, AiSuggestion, DocumentMetadata, FieldKind } from '@/types/archive';

/** Where a detail's value came from: an AI suggestion nobody has checked yet, or a person. */
export type DetailState = 'ai' | 'confirmed' | 'edited';

export const COMMON_KEYS = ['documentNumber', 'issuedOn', 'expiresOn'] as const;
export type CommonKey = (typeof COMMON_KEYS)[number];

/**
 * What the AI said about one of the form's own fields. filled: the field was empty and now holds the AI value.
 * agree: the field already held the same value. conflict: it holds something else (from the rules or the person).
 */
export interface CommonHint {
  kind: 'filled' | 'agree' | 'conflict';
  suggestion: AiSuggestion;
  /** The value in the field when the AI answered, for a conflict. */
  current?: string;
}

export interface Details {
  values: Record<string, string>;
  states: Record<string, DetailState>;
}

export const emptyDetails: Details = { values: {}, states: {} };

/** How a stored value is typed into an input: money with dot groups, dates as ISO for a date input. */
export function inputValue(kind: FieldKind, value: string): string {
  if (kind === 'MONEY' && /^\d+$/.test(value)) return Number(value).toLocaleString('de-DE');
  return value;
}

/** How a stored value reads on screen. */
export function displayValue(kind: FieldKind, value: string): string {
  if (kind === 'MONEY' && /^\d+$/.test(value)) return Number(value).toLocaleString('de-DE') + ' đồng';
  if (kind === 'DATE' && /^\d{4}-\d{2}-\d{2}$/.test(value)) return value.split('-').reverse().join('/');
  return value;
}

/**
 * Applies the AI's suggestions without overwriting anything a person typed. The form's own fields are filled only
 * when empty; a different value already there is reported as a conflict so both can be shown. Details go in as
 * unconfirmed suggestions, except where a person already entered something.
 */
export function applyAi(meta: DocumentMetadata, details: Details, result: AiResult):
  { meta: DocumentMetadata; details: Details; hints: Partial<Record<CommonKey, CommonHint>> } {
  const next = { ...meta };
  const hints: Partial<Record<CommonKey, CommonHint>> = {};
  const values = { ...details.values };
  const states = { ...details.states };
  for (const s of result.fields) {
    if ((COMMON_KEYS as readonly string[]).includes(s.key)) {
      const key = s.key as CommonKey;
      const current = next[key];
      if (!current) { next[key] = s.value; hints[key] = { kind: 'filled', suggestion: s }; }
      else if (current === s.value) hints[key] = { kind: 'agree', suggestion: s };
      else hints[key] = { kind: 'conflict', suggestion: s, current };
      continue;
    }
    if (states[s.key] === 'confirmed' || states[s.key] === 'edited') continue;
    values[s.key] = inputValue(s.kind, s.value);
    states[s.key] = 'ai';
  }
  return { meta: next, details: { values, states }, hints };
}

/** The details that are saved: only those a person confirmed or typed. */
export function confirmedDetails(details: Details): Record<string, string> {
  return Object.fromEntries(Object.entries(details.values)
    .filter(([key, value]) => value.trim() && details.states[key] !== 'ai'));
}

export const unconfirmedCount = (details: Details) =>
  Object.entries(details.states).filter(([key, state]) => state === 'ai' && details.values[key]?.trim()).length;

export const levelLabels: Record<AiSuggestion['level'], string> = { HIGH: 'cao', MEDIUM: 'trung bình', LOW: 'thấp' };
export const levelVariant = { HIGH: 'emerald', MEDIUM: 'amber', LOW: 'rose' } as const;
