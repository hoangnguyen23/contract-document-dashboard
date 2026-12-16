import { describe, expect, it } from 'vitest';
import { partsFromCuts } from './splitParts';

describe('cutting a scanned stack', () => {
  it('turns the pages where papers start into page ranges', () => {
    expect(partsFromCuts(new Set([1, 3, 6]), 7)).toEqual([{ fromPage: 1, toPage: 2 }, { fromPage: 3, toPage: 5 }, { fromPage: 6, toPage: 7 }]);
  });
  it('ignores cuts outside the file and always starts at page 1', () => {
    expect(partsFromCuts(new Set([0, 9]), 4)).toEqual([{ fromPage: 1, toPage: 4 }]);
  });
});
