import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus, Search, Trash2 } from 'lucide-react';
import { Card, CardContent } from '@/components/ui/Card';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { Modal } from '@/components/ui/Modal';
import { fieldErrors } from '@/components/ui/Form';
import { LoadingRows, PageHeader, rowClass, tableClass, tdClass, thClass } from '@/components/ui/Page';
import { useToast } from '@/context/ToastContext';
import { usePermission } from '@/hooks/usePermission';
import { useDebounced } from '@/hooks/useDebounced';
import { insightApi } from '@/lib/insightApi';
import { fold } from '@/lib/text';
import type { Abbreviation } from '@/types/insights';

/** The bank's shorthand (hđtd, đkkd, cccd…): searching either the short or the long form finds both. */
export default function AbbreviationsPage() {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const { canManageSystem } = usePermission();
  const list = useQuery({ queryKey: ['abbreviations'], queryFn: insightApi.abbreviations });
  const [filter, setFilter] = useState('');
  const [tryText, setTryText] = useState('hdtd cong ty an phat');
  const tried = useDebounced(tryText, 300);
  const explain = useQuery({ queryKey: ['abbreviation-use', tried], queryFn: () => insightApi.explainSearch(tried), enabled: !!tried.trim() });
  const [editing, setEditing] = useState<Abbreviation | 'new' | null>(null);
  const [form, setForm] = useState({ abbreviation: '', expansion: '', note: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const refresh = () => { void client.invalidateQueries({ queryKey: ['abbreviations'] }); void client.invalidateQueries({ queryKey: ['abbreviation-use'] }); };
  const save = useMutation({
    mutationFn: () => insightApi.saveAbbreviation(form, editing === 'new' ? undefined : (editing as Abbreviation).abbreviation),
    onSuccess: (a) => { success('Đã lưu từ viết tắt', `${a.abbreviation} = ${a.expansion}`); setEditing(null); refresh(); },
    onError: (e) => { setErrors(fieldErrors(e)); showApiError(e); },
  });
  const remove = useMutation({
    mutationFn: (key: string) => insightApi.deleteAbbreviation(key),
    onSuccess: () => { success('Đã xóa từ viết tắt'); refresh(); },
    onError: (e) => showApiError(e),
  });
  const words = fold(filter.trim());
  const rows = (list.data ?? []).filter((a) => !words || fold(`${a.abbreviation} ${a.expansion} ${a.note ?? ''}`).includes(words));
  const open = (a: Abbreviation | 'new') => {
    setErrors({});
    setEditing(a);
    setForm(a === 'new' ? { abbreviation: '', expansion: '', note: '' } : { abbreviation: a.abbreviation, expansion: a.expansion, note: a.note ?? '' });
  };

  return (
    <div className="max-w-5xl mx-auto space-y-6">
      <PageHeader title="Từ viết tắt khi tìm"
        description="Nhân viên quen gõ tắt: “hđtd”, “đkkd”, “cccd”. Tra cứu và Ctrl+K hiểu cả hai chiều: gõ tắt vẫn ra giấy tờ ghi đầy đủ, gõ đầy đủ vẫn ra giấy tờ ghi tắt."
        actions={canManageSystem ? <Button onClick={() => open('new')}><Plus className="w-4 h-4" /> Thêm từ viết tắt</Button> : undefined} />
      <Card>
        <CardContent className="space-y-2">
          <label className="eyebrow" htmlFor="try">Thử một câu tìm kiếm</label>
          <input id="try" value={tryText} onChange={(e) => setTryText(e.target.value)}
            className="w-full h-10 rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 text-sm focus:outline-none focus:ring-2 focus:ring-indigo-500" />
          <div className="flex flex-wrap gap-2 text-xs" data-testid="abbreviation-try">
            {explain.data?.length ? explain.data.map((x) => (
              <span key={x.typed} className="rounded-full bg-indigo-50 dark:bg-indigo-500/10 ring-1 ring-inset ring-indigo-200 dark:ring-indigo-400/20 px-2.5 py-1 text-indigo-800 dark:text-indigo-200"><b>{x.typed}</b> cũng tìm “{x.alsoFinds}”</span>
            )) : <span className="text-slate-500">Không có từ nào trong câu này được mở rộng.</span>}
          </div>
        </CardContent>
      </Card>
      <Card>
        <div className="px-5 py-3 border-b border-slate-100 dark:border-slate-800">
          <div className="relative max-w-xs">
            <Search className="w-4 h-4 absolute left-2.5 top-1/2 -translate-y-1/2 text-slate-400" />
            <input value={filter} onChange={(e) => setFilter(e.target.value)} placeholder="Lọc danh sách" aria-label="Lọc từ viết tắt"
              className="h-9 w-full rounded-lg border border-slate-300 dark:border-slate-700 bg-white dark:bg-slate-900 pl-8 pr-3 text-sm" />
          </div>
        </div>
        {list.isLoading ? <LoadingRows /> : (
          <table className={tableClass}>
            <thead><tr><th className={thClass}>Viết tắt</th><th className={thClass}>Viết đầy đủ</th><th className={thClass}>Ghi chú</th>{canManageSystem && <th className={thClass}></th>}</tr></thead>
            <tbody>
              {rows.map((a) => (
                <tr key={a.abbreviation} className={rowClass}>
                  <td className={`${tdClass} font-mono font-semibold`} data-label="Viết tắt">{a.abbreviation}</td>
                  <td className={tdClass} data-label="Viết đầy đủ">{a.expansion}</td>
                  <td className={`${tdClass} text-slate-500`} data-label="Ghi chú">{a.note ?? ''}</td>
                  {canManageSystem && (
                    <td className={`${tdClass} text-right !py-1.5 align-middle whitespace-nowrap`} data-label="">
                      <Button size="sm" variant="ghost" onClick={() => open(a)}><Pencil className="w-3.5 h-3.5" /> Sửa</Button>
                      <Button size="sm" variant="ghost" className="text-rose-600" aria-label={`Xóa ${a.abbreviation}`} onClick={() => remove.mutate(a.abbreviation)}><Trash2 className="w-3.5 h-3.5" /></Button>
                    </td>
                  )}
                </tr>
              ))}
            </tbody>
          </table>
        )}
      </Card>
      <Modal open={editing !== null} onClose={() => setEditing(null)} title={editing === 'new' ? 'Thêm từ viết tắt' : 'Sửa từ viết tắt'} footer={
        <><Button variant="outline" onClick={() => setEditing(null)}>Hủy</Button><Button onClick={() => save.mutate()} isLoading={save.isPending}>Lưu</Button></>
      }>
        <div className="space-y-4">
          <Input label="Viết tắt" value={form.abbreviation} error={errors.abbreviation} disabled={editing !== 'new'} placeholder="hđtd" onChange={(e) => setForm({ ...form, abbreviation: e.target.value })} />
          <Input label="Viết đầy đủ" value={form.expansion} error={errors.expansion} placeholder="hợp đồng tín dụng" onChange={(e) => setForm({ ...form, expansion: e.target.value })} />
          <Input label="Ghi chú" value={form.note} error={errors.note} onChange={(e) => setForm({ ...form, note: e.target.value })} />
        </div>
      </Modal>
    </div>
  );
}
