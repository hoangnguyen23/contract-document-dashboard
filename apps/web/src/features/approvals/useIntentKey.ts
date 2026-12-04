import { useRef } from 'react';
import { generateIdempotencyKey } from '@/lib/apiUtils';

// Keep the key of an unchanged request after transport failure. Never refresh If-Match on retry.
export function useIntentKey() {
  const current = useRef<{ body: string; key: string } | null>(null);
  return {
    keyFor(...payload: unknown[]) {
      const body = JSON.stringify(payload);
      if (current.current?.body !== body) current.current = { body, key: generateIdempotencyKey() };
      return current.current.key;
    },
    clear() {
      current.current = null;
    },
  };
}
