# React + TypeScript + Vite

## Trợ lý cục bộ cho mục Việc cần theo dõi

Mục này dùng mô hình MiniLMv2 đa ngôn ngữ để gợi ý một trong năm truy vấn nghiệp vụ. Trình duyệt chỉ truy vấn Backend sau khi người dùng chọn nhóm được gợi ý. Mô hình xử lý câu hỏi trong Web Worker, còn dữ liệu nghiệp vụ được lấy qua các API hiện có theo phiên đăng nhập.

Từ thư mục gốc, sau khi cài dependency từ lockfile, tải tài nguyên mô hình đã ghim và kiểm tra SHA-256.

```sh
npm --prefix apps/web ci
node apps/web/scripts/install-work-inbox-ai.mjs
```

Đặt `VITE_WORK_INBOX_AI=true` trong `.env` ở thư mục gốc rồi chạy lại Vite hoặc build lại. Bản build mang tài nguyên qua thư mục `apps/web/dist/local-ai/work-intent/`. Khi triển khai, máy chủ tĩnh phục vụ nội dung này cùng origin, trả đúng MIME JavaScript cho `.mjs` và `application/wasm` cho `.wasm`, với dung lượng khoảng 140 MB. Nếu dùng CSP, cho phép worker cùng origin, `script-src blob:` cho trình nạp ONNX đã tải từ origin ứng dụng và `'wasm-unsafe-eval'` để chạy WebAssembly. Ứng dụng tải mô hình khi người dùng lần đầu hỏi ngoài nhóm tra cứu chính xác.

Mô hình, tokenizer và runtime được giữ ngoài Git. Trình cài đặt tải bản đã ghim từ [ONNX Community MiniLMv2](https://huggingface.co/onnx-community/multilingual-MiniLMv2-L6-mnli-xnli-ONNX/tree/ca5daf3d11b6c4b3143b1f4602a2edfb64c3ad7e) và lấy runtime từ lockfile. Câu hỏi nằm trên thiết bị, tài nguyên được tải từ origin ứng dụng và từ chối redirect. Khi thiếu tài nguyên, có thể dùng các nhóm tra cứu có sẵn.

This template provides a minimal setup to get React working in Vite with HMR and some Oxlint rules.

Currently, two official plugins are available:

- [@vitejs/plugin-react](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react) uses [Oxc](https://oxc.rs)
- [@vitejs/plugin-react-swc](https://github.com/vitejs/vite-plugin-react/blob/main/packages/plugin-react-swc) uses [SWC](https://swc.rs/)

## React Compiler

The React Compiler is not enabled on this template because of its impact on dev & build performances. To add it, see [this documentation](https://react.dev/learn/react-compiler/installation).

## Expanding the Oxlint configuration

If you are developing a production application, we recommend enabling type-aware lint rules by installing `oxlint-tsgolint` and editing `.oxlintrc.json`:

```json
{
  "$schema": "./node_modules/oxlint/configuration_schema.json",
  "plugins": ["react", "typescript", "oxc"],
  "options": {
    "typeAware": true
  },
  "rules": {
    "react/rules-of-hooks": "error",
    "react/only-export-components": ["warn", { "allowConstantExport": true }]
  }
}
```

See the [Oxlint rules documentation](https://oxc.rs/docs/guide/usage/linter/rules) for the full list of rules and categories.
