import { useState } from 'react';

export function usePages() {
  const [history, setHistory] = useState<string[]>([]);
  const cursor = history.at(-1);
  return {
    cursor,
    page: history.length + 1,
    first: () => setHistory([]),
    back: () => setHistory((prev) => prev.slice(0, -1)),
    next: (token: string) => setHistory((prev) => (prev.at(-1) === token ? prev : [...prev, token])),
  };
}
