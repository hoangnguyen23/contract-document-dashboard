import type { ChainEntry } from '@/types/insights';

/** The exact text the server hashes for one entry: its fields joined by the separator. */
export function canonical(e: ChainEntry, separator: string): string {
  return [e.chainNo, e.id, e.atUtc, e.userId, e.username, e.branchId, e.action, e.targetType, e.targetId, e.detail, e.ipAddress, e.prevHash]
    .map(String).join(separator);
}

export async function sha256(text: string): Promise<string> {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(text));
  return [...new Uint8Array(digest)].map((b) => b.toString(16).padStart(2, '0')).join('');
}

export interface Checked { entry: ChainEntry; computed: string; selfOk: boolean; linkOk: boolean }

/**
 * Recomputes every hash in the browser. Entries come newest first: each one's prevHash must equal the stored hash
 * of the entry below it, and its own stored hash must equal what its fields hash to.
 */
export async function verifyChain(entries: ChainEntry[], separator: string): Promise<Checked[]> {
  const out: Checked[] = [];
  for (let i = 0; i < entries.length; i++) {
    const e = entries[i];
    const computed = await sha256(canonical(e, separator));
    const older = entries[i + 1];
    out.push({ entry: e, computed, selfOk: computed === e.hash, linkOk: !older || e.prevHash === older.hash });
  }
  return out;
}

/**
 * What a quiet edit does. Without `rehash` the edited entry no longer matches its own hash; with it (a forger who
 * also recomputes the hash) the entry looks fine but the newer entry's link to it breaks.
 */
export async function tamper(entries: ChainEntry[], separator: string, id: number, detail: string, rehash = false): Promise<Checked[]> {
  const edited = await Promise.all(entries.map(async (e) => {
    if (e.id !== id) return e;
    const changed = { ...e, detail };
    return rehash ? { ...changed, hash: await sha256(canonical(changed, separator)) } : changed;
  }));
  return verifyChain(edited, separator);
}
