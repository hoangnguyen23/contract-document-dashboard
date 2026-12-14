import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Bookmark, BookmarkPlus, X } from 'lucide-react';
import { Button } from '@/components/ui/Button';
import { Input } from '@/components/ui/Input';
import { fieldErrors } from '@/components/ui/Form';
import { useToast } from '@/context/ToastContext';
import { archiveApi } from '@/lib/archiveApi';

/** The user's saved search filters as chips, plus saving the current filters under a name. */
export function SavedSearches({ query, onRun }: { query: string; onRun: (query: string) => void }) {
  const client = useQueryClient();
  const { success, showApiError } = useToast();
  const [naming, setNaming] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState<string>();
  const saved = useQuery({ queryKey: ['saved-searches'], queryFn: archiveApi.savedSearches });
  const save = useMutation({
    mutationFn: () => archiveApi.saveSearch(name, query),
    onSuccess: (s) => { success('Đã lưu bộ lọc', s.name); setNaming(false); setName(''); setError(undefined); void client.invalidateQueries({ queryKey: ['saved-searches'] }); },
    onError: (e) => { setError(fieldErrors(e).name); showApiError(e); },
  });
  const remove = useMutation({
    mutationFn: archiveApi.deleteSavedSearch,
    onSuccess: () => void client.invalidateQueries({ queryKey: ['saved-searches'] }),
    onError: (e) => showApiError(e),
  });

  return (
    <div className="flex flex-wrap items-center gap-2">
      {saved.data?.map((s) => (
        <span key={s.id} className={`inline-flex items-center rounded-full border text-xs ${s.query === query ? 'border-indigo-400 bg-indigo-50 dark:bg-indigo-500/10 text-indigo-700 dark:text-indigo-300' : 'border-slate-300 dark:border-slate-700 text-slate-700 dark:text-slate-300'}`}>
          <button type="button" className="inline-flex items-center gap-1.5 pl-3 pr-1.5 py-1 hover:underline" onClick={() => onRun(s.query)} title="Chạy bộ lọc đã lưu">
            <Bookmark className="w-3.5 h-3.5" /> {s.name}
          </button>
          <button type="button" aria-label={`Xóa bộ lọc ${s.name}`} className="p-1 mr-1 rounded-full hover:bg-slate-200 dark:hover:bg-slate-700" onClick={() => remove.mutate(s.id)}>
            <X className="w-3 h-3" />
          </button>
        </span>
      ))}
      {naming ? (
        <form className="flex items-start gap-2" onSubmit={(e) => { e.preventDefault(); save.mutate(); }}>
          <Input aria-label="Tên bộ lọc" placeholder="VD: Hợp đồng sắp hết hạn" value={name} error={error} autoFocus maxLength={80}
            onChange={(e) => setName(e.target.value)} onKeyDown={(e) => { if (e.key === 'Escape') setNaming(false); }} />
          <Button type="submit" size="sm" className="mt-1" isLoading={save.isPending} disabled={!name.trim()}>Lưu</Button>
          <Button type="button" size="sm" variant="ghost" className="mt-1" onClick={() => setNaming(false)}>Hủy</Button>
        </form>
      ) : query && (
        <Button size="sm" variant="ghost" onClick={() => { setNaming(true); setError(undefined); }}><BookmarkPlus className="w-3.5 h-3.5" /> Lưu bộ lọc này</Button>
      )}
    </div>
  );
}
