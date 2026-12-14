# Giao diện kho lưu trữ hồ sơ

React 19 + Vite + TypeScript + Tailwind. Dev server chạy ở `http://127.0.0.1:5173` và chuyển `/api` tới `http://127.0.0.1:8081` (đổi bằng `CG_API_ORIGIN`).

```powershell
npm ci
npm run dev      # giao diện
npm run build    # kiểm tra kiểu và build
npm run lint
```

Các trang nằm trong `src/features`: `dashboard`, `search`, `customers`, `dossiers`, `documents` (tải lên, xem trước, phiên bản), `audit`, `admin` (người dùng, chi nhánh, loại tài liệu), `settings`. OCR tiếng Việt chạy trong trình duyệt bằng tesseract.js (`src/features/ocr/readDocument.ts`).
