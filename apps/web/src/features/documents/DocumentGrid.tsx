import { useState } from 'react';
import { FileImage, FileText, LayoutGrid, List, ShieldAlert } from 'lucide-react';
import { Badge } from '@/components/ui/Badge';
import { Highlight } from '@/components/ui/Highlight';
import { formatDate, scanLabels, scanVariant } from '@/lib/format';
import type { DocumentSummary } from '@/types/archive';
import { ExpiryBadge } from './DocumentViewer';
import { ReviewBadge } from './ReviewPanel';

export type DocumentView = 'list' | 'grid';
const VIEW_KEY = 'archive.documentView';

/** List or grid, remembered in this browser for every document list. */
export function useDocumentView(): [DocumentView, (view: DocumentView) => void] {
  const [view, setView] = useState<DocumentView>(() => {
    try { return localStorage.getItem(VIEW_KEY) === 'grid' ? 'grid' : 'list'; } catch { return 'list'; }
  });
  return [view, (next) => {
    setView(next);
    try { localStorage.setItem(VIEW_KEY, next); } catch { /* private mode */ }
  }];
}

export function ViewToggle({ view, onChange }: { view: DocumentView; onChange: (view: DocumentView) => void }) {
  const button = (value: DocumentView, label: string, Icon: typeof List) => (
    <button type="button" onClick={() => onChange(value)} aria-pressed={view === value} title={label} aria-label={label}
      className={'p-1.5 rounded-md ' + (view === value
        ? 'bg-white dark:bg-slate-700 text-indigo-600 dark:text-indigo-300 shadow-sm'
        : 'text-slate-500 hover:text-slate-800 dark:hover:text-slate-200')}>
      <Icon className="w-4 h-4" />
    </button>
  );
  return (
    <div className="inline-flex rounded-lg bg-slate-100 dark:bg-slate-800 p-0.5" role="group" aria-label="Kiểu hiển thị">
      {button('list', 'Xem dạng danh sách', List)}
      {button('grid', 'Xem dạng lưới ảnh thu nhỏ', LayoutGrid)}
    </div>
  );
}

/** Cards with a picture of each document's first page, for recognising papers at a glance. */
export function DocumentGrid({ items, onOpen, showContext = true, highlight = [] }: {
  items: DocumentSummary[];
  onOpen: (id: string) => void;
  showContext?: boolean;
  highlight?: string[];
}) {
  return (
    <ul className="grid gap-4 p-4 grid-cols-2 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {items.map((doc) => (
        <li key={doc.id}>
          <button type="button" onClick={() => onOpen(doc.id)}
            className="group w-full text-left rounded-xl border border-slate-200 dark:border-slate-800 bg-white dark:bg-slate-900 overflow-hidden hover:border-indigo-400 hover:shadow-md focus:outline-none focus:ring-2 focus:ring-indigo-500 transition">
            <Thumbnail doc={doc} />
            <div className="p-2.5 space-y-1">
              <p className="text-sm font-semibold text-slate-900 dark:text-white line-clamp-2 group-hover:text-indigo-600 dark:group-hover:text-indigo-400">
                <Highlight text={doc.title} words={highlight} />
              </p>
              <p className="text-xs text-slate-500 truncate">{doc.typeName}{doc.documentNumber ? ` · ${doc.documentNumber}` : ''}</p>
              {showContext && <p className="text-xs text-slate-500 truncate">{doc.customerName}</p>}
              <p className="flex flex-wrap items-center gap-1 text-xs text-slate-500">
                {doc.expiresOn ? <>HH {formatDate(doc.expiresOn)} <ExpiryBadge expiresOn={doc.expiresOn} /></> : <span>v{doc.currentVersion}</span>}
                <ReviewBadge doc={doc} />
              </p>
            </div>
          </button>
        </li>
      ))}
    </ul>
  );
}

function Thumbnail({ doc }: { doc: DocumentSummary }) {
  const [failed, setFailed] = useState(false);
  const ready = doc.scanStatus === 'CLEAN' || doc.scanStatus === 'SKIPPED';
  const Icon = doc.scanStatus === 'INFECTED' ? ShieldAlert : doc.contentType === 'application/pdf' ? FileText : FileImage;
  return (
    <div className="relative aspect-[3/4] bg-slate-100 dark:bg-slate-800 flex items-center justify-center overflow-hidden border-b border-slate-100 dark:border-slate-800">
      {ready && !failed ? (
        <img src={`/api/v1/documents/${doc.id}/thumbnail?v=${doc.currentVersion}`} alt="" loading="lazy" decoding="async"
          onError={() => setFailed(true)} className="w-full h-full object-cover object-top bg-white" />
      ) : (
        <Icon className={'w-10 h-10 ' + (doc.scanStatus === 'INFECTED' ? 'text-rose-400' : 'text-slate-300 dark:text-slate-600')} />
      )}
      {!ready && <Badge className="absolute top-2 left-2" variant={scanVariant[doc.scanStatus]}>{scanLabels[doc.scanStatus]}</Badge>}
    </div>
  );
}
