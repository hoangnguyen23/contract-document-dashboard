import { describe, expect, it } from 'vitest';
import { monthLabel, ticks } from './MonthBars';

describe('MonthBars helpers', () => {
  it('picks round gridlines that reach the maximum', () => {
    expect(ticks(7)).toEqual([0, 2, 4, 6, 8]);
    expect(ticks(100)).toEqual([0, 50, 100]);
    expect(ticks(1)).toEqual([0, 1]);
    expect(ticks(0)).toEqual([0]);
  });

  it('labels months and shows the year on January and on the first bar', () => {
    expect(monthLabel('2026-03-01', true)).toEqual({ short: 'T3', year: '2026' });
    expect(monthLabel('2026-04-01', false)).toEqual({ short: 'T4', year: '' });
    expect(monthLabel('2027-01-01', false)).toEqual({ short: 'T1', year: '2027' });
  });
});
