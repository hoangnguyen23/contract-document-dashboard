import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router-dom';
import { Modal } from '@/components/ui/Modal';
import { CommandPalette } from './CommandPalette';

const GO: Record<string, [string, string]> = {
  t: ['/dashboard', 'Tổng quan'],
  s: ['/search', 'Tra cứu tài liệu'],
  k: ['/customers', 'Khách hàng'],
  h: ['/dossiers', 'Hồ sơ'],
  n: ['/audit-logs', 'Nhật ký thao tác'],
  v: ['/my-work', 'Việc của tôi'],
  q: ['/network', 'Sơ đồ quan hệ'],
  b: ['/board', 'Bảng luồng hồ sơ'],
};

const LIST: [string[], string][] = [
  [['/'], 'Tìm kiếm: mở trang Tra cứu và đặt con trỏ vào ô từ khóa'],
  [['Ctrl', 'K'], 'Tìm nhanh: nhảy tới khách hàng, hồ sơ, tài liệu hay trang bất kỳ (dùng được cả khi đang gõ)'],
  ...Object.entries(GO).map(([key, [, label]]) => [['G', key.toUpperCase()], `Đi tới ${label}`] as [string[], string]),
  [['Enter'], 'Trong ô tìm trong tài liệu: kết quả tiếp theo (Shift+Enter: kết quả trước)'],
  [['Esc'], 'Đóng cửa sổ đang mở'],
  [['?'], 'Mở bảng phím tắt này'],
];

function typing(target: EventTarget | null) {
  const el = target as HTMLElement | null;
  return !!el && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));
}

function focusSearch() {
  const input = document.querySelector<HTMLInputElement>('input[aria-label="Từ khóa tìm kiếm"]');
  input?.focus();
  input?.select();
}

/** Global keyboard shortcuts; letters are ignored while the user types in a field. */
export function Shortcuts() {
  const navigate = useNavigate();
  const [help, setHelp] = useState(false);
  const [palette, setPalette] = useState(false);
  const pendingG = useRef(0);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'k') {
        e.preventDefault();
        setPalette((p) => !p);
        return;
      }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (document.querySelector('[role="dialog"]') && e.key !== '?') return;
      if (e.key === '?') { e.preventDefault(); setHelp(true); return; }
      if (e.key === '/') {
        e.preventDefault();
        if (window.location.pathname !== '/search') navigate('/search');
        window.setTimeout(focusSearch, 50);
        return;
      }
      const key = e.key.toLowerCase();
      if (Date.now() - pendingG.current < 1500 && GO[key]) {
        pendingG.current = 0;
        navigate(GO[key][0]);
        return;
      }
      pendingG.current = key === 'g' ? Date.now() : 0;
    };
    const openPalette = () => setPalette(true);
    window.addEventListener('keydown', onKey);
    window.addEventListener('open-palette', openPalette);
    return () => { window.removeEventListener('keydown', onKey); window.removeEventListener('open-palette', openPalette); };
  }, [navigate]);

  return (
    <>
    <CommandPalette open={palette} onClose={() => setPalette(false)} />
    <Modal open={help} onClose={() => setHelp(false)} title="Phím tắt">
      <table className="w-full text-sm">
        <tbody>
          {LIST.map(([keys, label]) => (
            <tr key={label} className="border-b last:border-0 border-slate-100 dark:border-slate-800">
              <td className="py-2 pr-4 whitespace-nowrap">
                {keys.map((k, i) => (
                  <span key={k}>
                    {i > 0 && <span className="text-slate-400 mx-1">{keys[0] === 'G' ? 'rồi' : '+'}</span>}
                    <kbd className="inline-block min-w-[1.75rem] text-center rounded border border-slate-300 dark:border-slate-600 bg-slate-50 dark:bg-slate-800 px-1.5 py-0.5 font-mono text-xs">{k}</kbd>
                  </span>
                ))}
              </td>
              <td className="py-2 text-slate-600 dark:text-slate-300">{label}</td>
            </tr>
          ))}
        </tbody>
      </table>
    </Modal>
    </>
  );
}
