import { describe, expect, it } from 'vitest';
import { byDay } from './HistoryPanel';
import type { HistoryEvent } from '@/types/archive';

const event = (id: number, at: string): HistoryEvent =>
  ({ id, at, username: 'a', displayName: 'A', branchCode: 'B01', action: 'DOCUMENT_VIEWED', detail: null, ipAddress: null });

describe('byDay', () => {
  it('groups by the Vietnamese calendar day, keeping the order', () => {
    // 18:30 UTC on the 14th is already the 15th in Vietnam.
    const days = byDay([event(3, '2026-12-14T18:30:00Z'), event(2, '2026-12-14T09:00:00Z'), event(1, '2026-12-14T01:00:00Z')]);
    expect(days.map(([day, list]) => [day, list.map((e) => e.id)])).toEqual([['15/12/2026', [3]], ['14/12/2026', [2, 1]]]);
  });
});
