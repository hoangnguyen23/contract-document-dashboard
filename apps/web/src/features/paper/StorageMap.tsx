import { useMemo, useState } from 'react';
import { Link } from 'react-router-dom';
import { useQuery } from '@tanstack/react-query';
import { MapPin, Search } from 'lucide-react';
import { Card, CardContent, CardHeader } from '@/components/ui/Card';
import { LoadError, LoadingRows } from '@/components/ui/Page';
import { insightApi } from '@/lib/insightApi';
import { formatDate } from '@/lib/format';
import { fold } from '@/lib/text';
import type { MapDossier, MapLocation } from '@/types/insights';

/** "T2-A-01" → room T2, cabinet A, shelf 01; "K1-02" → room K1, shelf 02. */
export function parseShelf(code: string, name: string) {
  const parts = code.split(/[-./]/).filter(Boolean);
  const room = parts[0] ?? code;
  const cabinet = parts.length >= 3 ? parts[1] : '';
  const shelf = parts.length >= 3 ? parts.slice(2).join('-') : parts[1] ?? '';
  const roomName = name.split(/[–-]/)[0].trim() || room;
  return { room, roomName, cabinet, shelf };
}

const matches = (d: MapDossier, words: string) => !!words && fold(`${d.code} ${d.title} ${d.customerName}`).includes(words);

/** A floor plan of the paper store: rooms, cabinets and shelves, how full they are and which folders are out on loan. */
export function StorageMap() {
  const map = useQuery({ queryKey: ['storage-map'], queryFn: insightApi.storageMap });
  const [q, setQ] = useState('');
  const [open, setOpen] = useState<MapLocation | null>(null);
  const words = fold(q.trim());

  const rooms = useMemo(() => {
    const out = new Map<string, { label: string; branch: string; cabinets: Map<string, MapLocation[]> }>();
    for (const loc of map.data?.locations ?? []) {
      const p = parseShelf(loc.code, loc.name);
      const key = `${loc.branchCode}:${p.room}`;
      if (!out.has(key)) out.set(key, { label: `${p.roomName} (${p.room})`, branch: loc.branchCode, cabinets: new Map() });
      const cabs = out.get(key)!.cabinets;
      cabs.set(p.cabinet, [...(cabs.get(p.cabinet) ?? []), loc]);
    }
    return [...out.values()];
  }, [map.data]);

  if (map.isLoading) return <Card><LoadingRows /></Card>;
  if (map.isError) return <Card><LoadError error={map.error} onRetry={() => void map.refetch()} /></Card>;
  const hits = words ? (map.data?.locations ?? []).filter((l) => l.dossiers.some((d) => matches(d, words))) : [];
  const unfiledHits = words ? map.data!.unfiled.filter((d) => matches(d, words)) : [];

  return (
    <Card data-testid="storage-map">
      <CardHeader className="flex flex-wrap items-center justify-between gap-2">
        <h2 className="flex items-center gap-2"><MapPin className="w-4 h-4 text-indigo-500" /> Sơ đồ kho</h2>
        <div className="relative">
          <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
          <input value={q} onChange={(e) => setQ(e.target.value)} placeholder="Hồ sơ đang nằm ở đâu? Gõ mã, tên khách hàng" aria-label="Tìm vị trí hồ sơ"
            className="h-9 w-72 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
        </div>
      </CardHeader>
      <CardContent className="space-y-5">
        {words && (
          <p className="text-sm" role="status">
            {hits.length || unfiledHits.length
              ? <>Tìm thấy ở {hits.map((h) => <b key={h.id} className="text-indigo-700 dark:text-indigo-300">{h.code} </b>)}{unfiledHits.length > 0 && <span className="text-amber-700"> · {unfiledHits.length} hồ sơ chưa xếp vào kho</span>}</>
              : <span className="text-slate-500">Không có hồ sơ giấy nào khớp.</span>}
          </p>
        )}
        <div className="grid gap-4 lg:grid-cols-2">
          {rooms.map((room) => (
            <div key={room.label + room.branch} className="rounded-xl border-2 border-slate-300 dark:border-slate-700 p-3 bg-[repeating-linear-gradient(45deg,transparent,transparent_8px,rgb(148_163_184/0.06)_8px,rgb(148_163_184/0.06)_16px)]">
              <p className="mb-2 text-xs font-semibold uppercase tracking-wider text-slate-500">{room.label} · {room.branch}</p>
              <div className="flex flex-wrap gap-3">
                {[...room.cabinets.entries()].map(([cab, shelves]) => (
                  <div key={cab} className="rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 p-2 shadow-sm min-w-[9rem]">
                    <p className="text-[11px] font-medium text-slate-500 mb-1.5">{cab ? `Tủ ${cab}` : 'Kệ'}</p>
                    <div className="space-y-1.5">
                      {shelves.map((loc) => {
                        const n = loc.dossiers.length;
                        const pct = loc.capacity ? Math.min(100, Math.round((n / loc.capacity) * 100)) : null;
                        const hit = hits.includes(loc);
                        return (
                          <button key={loc.id} type="button" onClick={() => setOpen(open?.id === loc.id ? null : loc)} data-shelf={loc.code}
                            className={`w-full text-left rounded-md border px-2 py-1.5 transition ${hit ? 'border-indigo-500 ring-2 ring-indigo-400 animate-pulse' : open?.id === loc.id ? 'border-indigo-400' : 'border-slate-200 dark:border-slate-700 hover:border-slate-400'} ${loc.active ? '' : 'opacity-50'}`}>
                            <span className="flex items-center justify-between gap-2 text-xs">
                              <b className="text-slate-800 dark:text-slate-100">{parseShelf(loc.code, loc.name).shelf || loc.code}</b>
                              <span className="tabular-nums text-slate-500">{n}{loc.capacity ? `/${loc.capacity}` : ''}</span>
                            </span>
                            <span className="mt-1 flex flex-wrap gap-[2px]">
                              {loc.dossiers.slice(0, 40).map((d) => (
                                <span key={d.id} title={`${d.code} · ${d.customerName}${d.borrowerName ? ` · đang cho ${d.borrowerName} mượn` : ''}`}
                                  className={`w-2 h-3 rounded-[2px] ${matches(d, words) ? 'bg-indigo-600' : d.overdue ? 'bg-rose-500' : d.borrowerName ? 'bg-amber-400' : 'bg-slate-400 dark:bg-slate-500'}`} />
                              ))}
                            </span>
                            {pct != null && <span className="mt-1 block h-1 rounded-full bg-slate-100 dark:bg-slate-800 overflow-hidden"><span className={`block h-full ${pct > 90 ? 'bg-rose-500' : pct > 70 ? 'bg-amber-500' : 'bg-emerald-500'}`} style={{ width: `${pct}%` }} /></span>}
                          </button>
                        );
                      })}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          ))}
        </div>
        <div className="flex flex-wrap gap-4 text-xs text-slate-500">
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-3 rounded-[2px] bg-slate-400" />Trong kho</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-3 rounded-[2px] bg-amber-400" />Đang cho mượn</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-3 rounded-[2px] bg-rose-500" />Quá hạn trả</span>
          <span className="inline-flex items-center gap-1.5"><span className="w-2 h-3 rounded-[2px] bg-indigo-600" />Khớp tìm kiếm</span>
          {map.data!.unfiled.length > 0 && <span className="text-amber-700 dark:text-amber-300">{map.data!.unfiled.length} hồ sơ đã chốt nhưng chưa xếp vào kho</span>}
        </div>
        {open && (
          <div className="rounded-xl border border-slate-200 dark:border-slate-800">
            <p className="px-4 py-2.5 text-sm font-semibold border-b border-slate-100 dark:border-slate-800">{open.code} · {open.name}</p>
            <ul className="divide-y divide-slate-100 dark:divide-slate-800 max-h-72 overflow-y-auto">
              {open.dossiers.length === 0 && <li className="px-4 py-3 text-sm text-slate-500">Ngăn trống.</li>}
              {open.dossiers.map((d) => (
                <li key={d.id}>
                  <Link to={`/dossiers/${d.id}`} className={`flex items-center gap-3 px-4 py-2 text-sm hover:bg-slate-50 dark:hover:bg-slate-800/40 ${matches(d, words) ? 'bg-indigo-50 dark:bg-indigo-950/40' : ''}`}>
                    <span className="min-w-0 flex-1 truncate"><b className="font-medium">{d.code}</b> <span className="text-slate-500">· {d.customerName}</span></span>
                    {d.borrowerName && <span className={`text-xs ${d.overdue ? 'text-rose-600' : 'text-amber-700'}`}>{d.borrowerName} mượn, hạn {formatDate(d.dueOn)}</span>}
                  </Link>
                </li>
              ))}
            </ul>
          </div>
        )}
      </CardContent>
    </Card>
  );
}
