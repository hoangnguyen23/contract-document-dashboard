import { useState } from 'react';
import { Link } from 'react-router-dom';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Landmark, Link2, Unlink } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Modal';
import { Checkbox } from '@/components/ui/Form';
import { EmptyState } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatDate } from '@/lib/format';
import type { Dossier } from '@/types/archive';

/** The customer's shared legal papers used by this dossier, with a picker to link more. */
export function LinkedDocumentsCard({ dossier, onOpen, readOnly = false }: { dossier: Dossier; onOpen: (id: string) => void; readOnly?: boolean }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const editable = dossier.status === 'IN_PROGRESS' && !readOnly;
  const [picking, setPicking] = useState(false);
  const [chosen, setChosen] = useState<string[]>([]);
  const links = useQuery({ queryKey: ['links', dossier.id], queryFn: () => archiveApi.dossierLinks(dossier.id) });
  const legal = useQuery({ queryKey: ['legal', dossier.customerId], queryFn: () => archiveApi.customerLegal(dossier.customerId), enabled: picking });
  const papers = useQuery({
    queryKey: ['documents', { dossierId: legal.data?.id }],
    queryFn: () => archiveApi.documents({ dossierId: legal.data!.id, size: 100, sort: 'title' }),
    enabled: !!legal.data,
  });
  const refresh = () => {
    void client.invalidateQueries({ queryKey: ['links', dossier.id] });
    void client.invalidateQueries({ queryKey: ['dossier', dossier.id] });
    void client.invalidateQueries({ queryKey: ['checklist'] });
    void client.invalidateQueries({ queryKey: ['consistency'] });
  };
  const link = useMutation({
    mutationFn: async () => { for (const id of chosen) await archiveApi.linkDocument(dossier.id, id); },
    onSuccess: () => { success('Đã thêm giấy tờ pháp lý', `${chosen.length} giấy tờ`); setPicking(false); setChosen([]); refresh(); },
    onError: (error) => { showApiError(error); refresh(); },
  });
  const unlink = useMutation({
    mutationFn: (documentId: string) => archiveApi.unlinkDocument(dossier.id, documentId),
    onSuccess: () => { success('Đã bỏ liên kết'); refresh(); },
    onError: (error) => showApiError(error),
  });
  const linked = new Set(links.data?.map((l) => l.documentId));
  const available = papers.data?.items.filter((p) => !linked.has(p.id)) ?? [];

  return (
    <Card>
      <CardHeader className="flex items-start justify-between gap-3">
        <div>
          <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><Landmark className="w-4 h-4 text-indigo-500" /> Giấy tờ pháp lý dùng chung ({links.data?.length ?? 0})</h2>
          <p className="text-xs text-slate-500 mt-0.5">Lưu một lần ở hồ sơ pháp lý của khách hàng, dùng cho mọi hồ sơ. Khi giấy tờ có bản mới, hồ sơ này sẽ được nhắc.</p>
        </div>
        {editable && <Button size="sm" variant="outline" onClick={() => { setChosen([]); setPicking(true); }}><Link2 className="w-3.5 h-3.5" /> Thêm</Button>}
      </CardHeader>
      {links.data && links.data.length > 0 ? (
        <ul className="divide-y divide-slate-100 dark:divide-slate-800">
          {links.data.map((l) => (
            <li key={l.documentId} className="px-5 py-3 flex items-start gap-3 text-sm">
              <div className="min-w-0 flex-1">
                <button type="button" onClick={() => onOpen(l.documentId)} className="font-semibold text-left text-slate-900 dark:text-white hover:text-indigo-600">{l.title}</button>
                <p className="text-xs text-slate-500">{l.typeName}{l.documentNumber ? ` · Số ${l.documentNumber}` : ''}{l.expiresOn ? ` · HH ${formatDate(l.expiresOn)}` : ''}</p>
                <p className="mt-1 flex flex-wrap gap-1.5">
                  {l.newerVersion && <Badge variant="amber">Có bản mới v{l.currentVersion} (đã đối chiếu v{l.linkedVersion})</Badge>}
                  {l.expired && <Badge variant="rose">Đã hết hạn</Badge>}
                  {l.reviewStatus === 'REJECTED' && <Badge variant="rose">Bị trả lại</Badge>}
                </p>
              </div>
              {editable && (
                <Button size="sm" variant="ghost" aria-label={`Bỏ liên kết ${l.title}`} isLoading={unlink.isPending && unlink.variables === l.documentId}
                  onClick={() => unlink.mutate(l.documentId)}><Unlink className="w-3.5 h-3.5" /></Button>
              )}
            </li>
          ))}
        </ul>
      ) : (
        <EmptyState title="Chưa dùng giấy tờ pháp lý chung" hint={editable ? 'Bấm "Thêm" để chọn từ hồ sơ pháp lý của khách hàng.' : undefined} />
      )}
      <Modal open={picking} onClose={() => setPicking(false)} title="Thêm giấy tờ pháp lý dùng chung" footer={
        <><Button variant="outline" onClick={() => setPicking(false)}>Hủy</Button>
          <Button disabled={chosen.length === 0} isLoading={link.isPending} onClick={() => link.mutate()}>Thêm {chosen.length || ''} giấy tờ</Button></>
      }>
        {legal.data && (
          <p className="text-xs text-slate-500 mb-3">Từ <Link className="text-indigo-600 hover:underline" to={`/dossiers/${legal.data.id}`}>{legal.data.code}</Link>. Giấy tờ chưa có thì tải lên ở hồ sơ pháp lý trước.</p>
        )}
        {papers.isLoading || legal.isLoading ? <p className="text-sm text-slate-500">Đang tải…</p> : available.length === 0
          ? <EmptyState title="Không còn giấy tờ nào để thêm" />
          : (
            <div className="space-y-2">
              {available.map((p) => (
                <Checkbox key={p.id} label={p.title} hint={`${p.typeName}${p.expiresOn ? ` · HH ${formatDate(p.expiresOn)}` : ''}`}
                  checked={chosen.includes(p.id)} onChange={(v) => setChosen(v ? [...chosen, p.id] : chosen.filter((x) => x !== p.id))} />
              ))}
            </div>
          )}
      </Modal>
    </Card>
  );
}

/** Where a shared legal paper is used; shown in the document viewer. */
export function UsagesList({ documentId, onNavigate }: { documentId: string; onNavigate: () => void }) {
  const usages = useQuery({ queryKey: ['usages', documentId], queryFn: () => archiveApi.documentUsages(documentId) });
  if (!usages.data || usages.data.length === 0) return null;
  return (
    <div className="rounded-xl border border-slate-200 dark:border-slate-800 p-3 text-xs space-y-1.5">
      <p className="font-semibold uppercase tracking-wider text-slate-500">Đang dùng ở {usages.data.length} hồ sơ</p>
      <ul className="space-y-1">
        {usages.data.map((u) => (
          <li key={u.dossierId}><Link to={`/dossiers/${u.dossierId}`} onClick={onNavigate} className="text-indigo-600 dark:text-indigo-400 hover:underline">{u.dossierCode}</Link> · {u.dossierTitle} <span className="text-slate-400">(đối chiếu v{u.linkedVersion})</span></li>
        ))}
      </ul>
    </div>
  );
}
