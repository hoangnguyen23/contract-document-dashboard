import React, { createContext, useCallback, useContext, useEffect, useMemo, useRef, useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { useAuth } from '@/context/AuthContext';
import { useToast } from '@/context/ToastContext';
import { insightApi } from '@/lib/insightApi';
import { auditActionLabels } from '@/lib/format';
import type { LiveChange, Presence, Viewer } from '@/types/insights';

/** Query keys that never change because of someone else's work; everything else is reloaded after a change. */
const STATIC_KEYS = new Set(['branches', 'document-types', 'dossier-types', 'users', 'document-text', 'saved-searches', 'ai-evaluation',
  'alert-rules', 'graph-layout']);

export type LiveState = 'connecting' | 'live' | 'offline';

interface LiveContextType {
  state: LiveState;
  connectionId: string | null;
  /** The latest changes made by others, newest first (at most 20). */
  recent: LiveChange[];
  /** Who has a dossier open, as last announced by the server. */
  viewersOf: (dossierId: string) => Viewer[];
  /** Tell the server what this tab shows now; pass null when leaving. */
  look: (dossierId: string | null, documentId?: string | null) => void;
  /** Ask to be told when another person changes something in this dossier. */
  watch: (dossierId: string | null) => void;
}

const LiveContext = createContext<LiveContextType | undefined>(undefined);

/** Reads the server's event stream: reloads what others changed, shows who else has a dossier open. */
export const LiveProvider: React.FC<{ children: React.ReactNode }> = ({ children }) => {
  const { isAuthenticated, user } = useAuth();
  const client = useQueryClient();
  const { info } = useToast();
  const notify = useRef(info);
  notify.current = info;
  const [state, setState] = useState<LiveState>('connecting');
  const [connectionId, setConnectionId] = useState<string | null>(null);
  const [recent, setRecent] = useState<LiveChange[]>([]);
  const [presence, setPresence] = useState<Record<string, Viewer[]>>({});
  const watched = useRef<string | null>(null);
  const looking = useRef<{ dossierId: string | null; documentId: string | null }>({ dossierId: null, documentId: null });
  const pending = useRef<number | null>(null);
  const me = user?.username;

  const reload = useCallback(() => {
    if (pending.current) return;
    // Several changes often arrive together (an upload is checked, stored and read); reload once.
    pending.current = window.setTimeout(() => {
      pending.current = null;
      client.invalidateQueries({ predicate: (q) => !STATIC_KEYS.has(String(q.queryKey[0])) });
    }, 400);
  }, [client]);

  const sendLook = useCallback((conn: string | null) => {
    const { dossierId, documentId } = looking.current;
    if (!conn) return;
    insightApi.presence(conn, dossierId, documentId)
      .then((p) => { if (p.dossierId) setPresence((all) => ({ ...all, [p.dossierId as string]: p.viewers })); })
      .catch(() => { /* presence is a nicety; never bother the user with it */ });
  }, []);

  useEffect(() => {
    if (!isAuthenticated || typeof EventSource === 'undefined') return;
    let source: EventSource | null = null;
    let retry: number | null = null;
    let attempts = 0;
    let closed = false;

    const open = () => {
      setState('connecting');
      source = new EventSource('/api/v1/live', { withCredentials: true });
      source.addEventListener('hello', (e) => {
        attempts = 0;
        const id = (JSON.parse((e as MessageEvent).data) as { connectionId: string }).connectionId;
        setConnectionId(id);
        setState('live');
        sendLook(id);
        // Anything may have changed while the stream was down.
        reload();
      });
      source.addEventListener('change', (e) => {
        const change = JSON.parse((e as MessageEvent).data) as LiveChange;
        reload();
        if (change.username === me) return;
        setRecent((list) => [change, ...list].slice(0, 20));
        if (watched.current && change.dossierId === watched.current) {
          const what = auditActionLabels[change.action] ?? change.action;
          notify.current(`${change.displayName ?? change.username ?? 'Ai đó'} vừa cập nhật hồ sơ này`, `${what}. Trang đã tự tải lại.`);
        }
      });
      source.addEventListener('presence', (e) => {
        const p = JSON.parse((e as MessageEvent).data) as Presence;
        if (p.dossierId) setPresence((all) => ({ ...all, [p.dossierId as string]: p.viewers }));
      });
      source.addEventListener('signed-out', () => {
        source?.close();
        // The session ended elsewhere (signed out, timed out): the next request leads to the login page.
        client.invalidateQueries();
      });
      source.onerror = () => {
        if (closed) return;
        source?.close();
        setState('offline');
        setConnectionId(null);
        attempts += 1;
        retry = window.setTimeout(open, Math.min(30_000, 1500 * 2 ** Math.min(attempts, 5)));
      };
    };
    open();
    return () => {
      closed = true;
      if (retry) window.clearTimeout(retry);
      source?.close();
      setConnectionId(null);
    };
  }, [isAuthenticated, me, client, reload, sendLook]);

  const look = useCallback((dossierId: string | null, documentId: string | null = null) => {
    if (looking.current.dossierId === dossierId && looking.current.documentId === documentId) return;
    looking.current = { dossierId, documentId };
    sendLook(connectionId);
  }, [connectionId, sendLook]);

  const watch = useCallback((dossierId: string | null) => { watched.current = dossierId; }, []);
  const viewersOf = useCallback((dossierId: string) => presence[dossierId] ?? [], [presence]);

  const value = useMemo(() => ({ state, connectionId, recent, viewersOf, look, watch }),
    [state, connectionId, recent, viewersOf, look, watch]);
  return <LiveContext.Provider value={value}>{children}</LiveContext.Provider>;
};

const offline: LiveContextType = {
  state: 'offline', connectionId: null, recent: [], viewersOf: () => [], look: () => {}, watch: () => {},
};

/** Works without a provider too (tests, the login page): then nothing is live. */
export const useLive = (): LiveContextType => useContext(LiveContext) ?? offline;

/** Mark this dossier (and document) as open in this tab for as long as the component is shown. */
export function usePresence(dossierId: string | undefined | null, documentId: string | null = null) {
  const { look, watch, viewersOf } = useLive();
  const { user } = useAuth();
  useEffect(() => {
    if (!dossierId) return;
    look(dossierId, documentId);
    watch(dossierId);
  }, [dossierId, documentId, look, watch]);
  useEffect(() => () => { look(null); watch(null); }, [look, watch]);
  return dossierId ? viewersOf(dossierId).filter((v) => v.userId !== user?.id) : [];
}
