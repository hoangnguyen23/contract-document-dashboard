import { describe, expect, it } from 'vitest';
import { applyAi, confirmedDetails, displayValue, emptyDetails, unconfirmedCount } from './aiFields';
import { emptyMetadata } from './DocumentFields';
import type { AiResult, AiSuggestion } from '@/types/archive';

const s = (key: string, value: string, extra: Partial<AiSuggestion> = {}): AiSuggestion => ({
  key, label: key, kind: 'TEXT', value, display: value, confidence: 80, level: 'HIGH', start: 0, end: 1, source: value,
  rule: null, ruleDisplay: null, agreesWithRule: null, notes: [], origin: 'AI', ai: null, aiDisplay: null, ...extra,
});
const result = (...fields: AiSuggestion[]): AiResult => ({ available: true, model: 'gemini-3.5-flash-lite', millis: 3000, message: null, fields, rejected: [] });

describe('applyAi', () => {
  it('fills empty fields, keeps the rules\' values and reports a different one as a conflict', () => {
    const meta = { ...emptyMetadata, documentNumber: '12/2026/HĐ', issuedOn: '2026-03-05' };
    const out = applyAi(meta, emptyDetails, result(
      s('documentNumber', '12/2026/HĐ'), s('issuedOn', '2026-03-06', { kind: 'DATE', rule: '2026-03-05' }), s('expiresOn', '2027-03-05', { kind: 'DATE' }),
      s('amount', '3000000000', { kind: 'MONEY' })));
    expect(out.meta).toMatchObject({ documentNumber: '12/2026/HĐ', issuedOn: '2026-03-05', expiresOn: '2027-03-05' });
    expect(out.hints.documentNumber?.kind).toBe('agree');
    expect(out.hints.issuedOn).toMatchObject({ kind: 'conflict', current: '2026-03-05' });
    expect(out.hints.expiresOn?.kind).toBe('filled');
    // Details arrive as suggestions, shown as typed (dot groups), not yet saved.
    expect(out.details.values.amount).toBe('3.000.000.000');
    expect(out.details.states.amount).toBe('ai');
    expect(confirmedDetails(out.details)).toEqual({});
    expect(unconfirmedCount(out.details)).toBe(1);
  });

  it('never replaces a detail a person confirmed or typed', () => {
    const details = { values: { borrower: 'Công ty A', amount: '5' }, states: { borrower: 'edited' as const, amount: 'confirmed' as const } };
    const out = applyAi(emptyMetadata, details, result(s('borrower', 'Công ty B'), s('amount', '9', { kind: 'MONEY' }), s('term', '12 tháng')));
    expect(out.details.values).toEqual({ borrower: 'Công ty A', amount: '5', term: '12 tháng' });
    expect(confirmedDetails(out.details)).toEqual({ borrower: 'Công ty A', amount: '5' });
  });
});

describe('displayValue', () => {
  it('formats money and dates', () => {
    expect(displayValue('MONEY', '12000000000')).toBe('12.000.000.000 đồng');
    expect(displayValue('DATE', '2027-03-05')).toBe('05/03/2027');
    expect(displayValue('TEXT', 'Nguyễn Văn An')).toBe('Nguyễn Văn An');
  });
});
