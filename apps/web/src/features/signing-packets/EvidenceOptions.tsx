import type { StoredFile } from '@/types/business';

export function EvidenceOptions({ files, name }: { files: StoredFile[]; name: string }) {
  if (!files.length) return <p className="text-slate-400">Chưa có tài liệu đã quét sạch trong phạm vi được phép đọc.</p>;
  return <div className="max-h-40 space-y-1 overflow-auto rounded border border-slate-700 p-2">
    {files.map(file => <label key={file.id} className="flex items-start gap-2 rounded px-1 py-1 text-sm hover:bg-slate-800">
      <input className="mt-1" type="checkbox" name={name} value={file.id} />
      <span className="min-w-0 break-words">{file.filename}<span className="block text-xs text-slate-400">{file.targetKind === 'CONTRACT' ? 'Tài liệu hợp đồng' : 'Hồ sơ đã duyệt'} · {file.purpose}</span></span>
    </label>)}
  </div>;
}
