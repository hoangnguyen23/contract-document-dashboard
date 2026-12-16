import { describe, expect, it } from 'vitest';
import type { ChainEntry } from '@/types/insights';
import { canonical, sha256, tamper, verifyChain } from './chain';

const SEP = '\u001f';
async function build(n: number): Promise<ChainEntry[]> {
  const out: ChainEntry[] = [];
  let prev = '';
  for (let i = 1; i <= n; i++) {
    const e: ChainEntry = { chainNo: i, id: 100 + i, atUtc: `2026-12-0${i}T08:00:00.000000`, at: '', userId: 'u', username: 'demo', branchId: 'b', branchCode: 'B01',
      action: 'DOCUMENT_UPLOADED', targetType: 'DOCUMENT', targetId: 't' + i, detail: 'Tài liệu ' + i, ipAddress: '127.0.0.1', prevHash: prev, hash: '', valid: true };
    e.hash = await sha256(canonical(e, SEP));
    prev = e.hash;
    out.unshift(e);
  }
  return out;
}

describe('audit chain in the browser', () => {
  it('accepts an untouched chain', async () => {
    const checked = await verifyChain(await build(4), SEP);
    expect(checked.every((c) => c.selfOk && c.linkOk)).toBe(true);
  });

  it('shows a quiet edit as a broken entry', async () => {
    const entries = await build(4);
    const checked = await tamper(entries, SEP, 102, 'Tài liệu 2 (đã sửa)');
    const byId = new Map(checked.map((c) => [c.entry.id, c]));
    expect(byId.get(102)!.selfOk).toBe(false);
    expect(byId.get(101)!.selfOk).toBe(true);
    expect(byId.get(103)!.selfOk && byId.get(103)!.linkOk).toBe(true);
  });

  it('catches a forger who also recomputes the hash, at the next link', async () => {
    const checked = await tamper(await build(4), SEP, 102, 'Tài liệu 2 (đã sửa)', true);
    const byId = new Map(checked.map((c) => [c.entry.id, c]));
    expect(byId.get(102)!.selfOk).toBe(true);
    expect(byId.get(103)!.linkOk).toBe(false);
  });
});
