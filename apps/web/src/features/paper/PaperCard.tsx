import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArchiveRestore, BookOpenCheck, HandHelping, MapPin } from 'lucide-react';
import { Card, CardHeader } from '@/components/ui/Card';
import { Badge } from '@/components/ui/Badge';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { Select, Textarea, fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';
import { formatDate, formatDateTime } from '@/lib/format';

const inDays = (days: number) => {
  const d = new Date();
  d.setDate(d.getDate() + days);
  return d.toLocaleDateString('sv-SE');
};

/** Where the dossier's paper folder is kept, who has it now, and the history of loans. */
export function PaperCard({ dossierId, branchId, editable }: { dossierId: string; branchId: string; editable: boolean }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const paper = useQuery({ queryKey: ['paper', dossierId], queryFn: () => archiveApi.dossierPaper(dossierId) });
  const locations = useQuery({ queryKey: ['storage-locations'], queryFn: archiveApi.storageLocations, enabled: editable });
  const [lending, setLending] = useState(false);
  const [form, setForm] = useState({ borrowerName: '', borrowerUnit: '', purpose: '', dueOn: inDays(7) });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [returnNote, setReturnNote] = useState('');
  const [returning, setReturning] = useState(false);

  const done = (title: string) => {
    success(title);
    void client.invalidateQueries({ queryKey: ['paper', dossierId] });
    void client.invalidateQueries({ queryKey: ['storage-locations'] });
    void client.invalidateQueries({ queryKey: ['dashboard'] });
  };
  const place = useMutation({
    mutationFn: (locationId: string | null) => archiveApi.setDossierLocation(dossierId, locationId),
    onSuccess: () => done('Đã cập nhật vị trí lưu kho'),
    onError: (error) => showApiError(error),
  });
  const lend = useMutation({
    mutationFn: () => archiveApi.lendDossier(dossierId, form),
    onSuccess: () => { setLending(false); done('Đã ghi nhận cho mượn hồ sơ giấy'); },
    onError: (error) => { setErrors(fieldErrors(error)); showApiError(error); },
  });
  const giveBack = useMutation({
    mutationFn: (loanId: string) => archiveApi.returnDossier(loanId, returnNote),
    onSuccess: () => { setReturning(false); setReturnNote(''); done('Đã ghi nhận trả hồ sơ giấy'); },
    onError: (error) => showApiError(error),
  });

  const p = paper.data;
  if (!p) return null;
  const loan = p.currentLoan;
  const choices = (locations.data ?? []).filter((l) => l.branchId === branchId && (l.active || l.id === p.location?.id));

  return (
    <Card>
      <CardHeader>
        <h2 className="flex items-center gap-2 font-semibold text-slate-900 dark:text-white"><BookOpenCheck className="w-4 h-4 text-indigo-500" /> Hồ sơ giấy</h2>
        <p className="text-xs text-slate-500 mt-0.5">Bản giấy gốc nằm ở đâu trong kho và ai đang mượn.</p>
      </CardHeader>
      <div className="px-5 py-4 space-y-3 text-sm">
        <div className="flex items-start gap-2">
          <MapPin className="w-4 h-4 mt-0.5 text-slate-400 shrink-0" />
          {editable ? (
            <Select aria-label="Vị trí lưu kho" value={p.location?.id ?? ''} disabled={place.isPending || !!loan}
              onChange={(e) => place.mutate(e.target.value || null)} className="flex-1">
              <option value="">Chưa xếp vào kho</option>
              {choices.map((l) => (
                <option key={l.id} value={l.id}>{l.code} – {l.name}{l.capacity ? ` (${l.dossierCount}/${l.capacity})` : ''}</option>
              ))}
            </Select>
          ) : (
            <span>{p.location ? `${p.location.code} – ${p.location.name}` : 'Chưa xếp vào kho'}</span>
          )}
        </div>
        {editable && choices.length === 0 && !locations.isLoading && (
          <p className="text-xs text-slate-500">Chi nhánh chưa khai báo vị trí kho. Kiểm soát viên thêm ở trang "Kho hồ sơ giấy".</p>
        )}

        {loan ? (
          <div className={`rounded-lg border p-3 ${loan.overdue ? 'border-rose-200 bg-rose-50/70 dark:border-rose-900 dark:bg-rose-950/30' : 'border-amber-200 bg-amber-50/70 dark:border-amber-900 dark:bg-amber-950/30'}`}>
            <p className="flex items-center gap-2 font-semibold">
              <HandHelping className="w-4 h-4" /> Đang cho mượn
              {loan.overdue && <Badge variant="rose">Quá hạn</Badge>}
            </p>
            <p className="mt-1 text-xs">{loan.borrowerName}{loan.borrowerUnit && ` · ${loan.borrowerUnit}`}</p>
            <p className="text-xs text-slate-600 dark:text-slate-400">{loan.purpose}</p>
            <p className="text-xs mt-1">Mượn {formatDateTime(loan.lentAt)} · hạn trả <b>{formatDate(loan.dueOn)}</b></p>
            {editable && <Button size="sm" variant="secondary" className="mt-2" onClick={() => setReturning(true)}><ArchiveRestore className="w-3.5 h-3.5" /> Ghi nhận đã trả</Button>}
          </div>
        ) : (
          p.location && <div className="flex items-center justify-between gap-2">
            <Badge variant="emerald">Đang trong kho</Badge>
            {editable && <Button size="sm" variant="outline" onClick={() => { setErrors({}); setLending(true); }}><HandHelping className="w-3.5 h-3.5" /> Cho mượn</Button>}
          </div>
        )}

        {p.history.filter((l) => l.returnedAt).length > 0 && (
          <details className="text-xs">
            <summary className="cursor-pointer text-slate-500">Lịch sử mượn ({p.history.filter((l) => l.returnedAt).length})</summary>
            <ul className="mt-2 space-y-1.5">
              {p.history.filter((l) => l.returnedAt).map((l) => (
                <li key={l.id} className="border-l-2 border-slate-200 dark:border-slate-700 pl-2">
                  <b>{l.borrowerName}</b> · {formatDate(l.lentAt)} → {formatDate(l.returnedAt)}
                  {l.returnNote && <span className="text-slate-500"> · {l.returnNote}</span>}
                </li>
              ))}
            </ul>
          </details>
        )}
      </div>

      <Modal open={lending} onClose={() => setLending(false)} title="Cho mượn hồ sơ giấy" footer={
        <><Button variant="outline" onClick={() => setLending(false)}>Hủy</Button><Button onClick={() => lend.mutate()} isLoading={lend.isPending}>Ghi nhận</Button></>
      }>
        <div className="space-y-4">
          <div className="grid gap-4 sm:grid-cols-2">
            <Input label="Người mượn" value={form.borrowerName} error={errors.borrowerName} onChange={(e) => setForm({ ...form, borrowerName: e.target.value })} />
            <Input label="Đơn vị" value={form.borrowerUnit} error={errors.borrowerUnit} placeholder="Phòng Kiểm toán nội bộ" onChange={(e) => setForm({ ...form, borrowerUnit: e.target.value })} />
          </div>
          <Textarea label="Mục đích mượn" rows={2} value={form.purpose} error={errors.purpose} onChange={(e) => setForm({ ...form, purpose: e.target.value })} />
          <Input type="date" label="Hạn trả" value={form.dueOn} error={errors.dueOn} min={inDays(0)} max={inDays(90)} onChange={(e) => setForm({ ...form, dueOn: e.target.value })} />
        </div>
      </Modal>
      <Modal open={returning} onClose={() => setReturning(false)} title="Ghi nhận trả hồ sơ giấy" footer={
        <><Button variant="outline" onClick={() => setReturning(false)}>Hủy</Button><Button onClick={() => loan && giveBack.mutate(loan.id)} isLoading={giveBack.isPending}>Đã nhận lại</Button></>
      }>
        <Textarea label="Ghi chú khi nhận lại (tùy chọn)" rows={2} placeholder="Đủ số tờ, còn nguyên niêm phong…" value={returnNote} onChange={(e) => setReturnNote(e.target.value)} />
      </Modal>
    </Card>
  );
}
