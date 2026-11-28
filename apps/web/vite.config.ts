import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { readFileSync } from 'node:fs'
import { isIPv4 } from 'node:net'
import { fileURLToPath, URL } from 'node:url'

function signingPortalDevelopment() {
  const { CG_WEB_TLS_CERT, CG_WEB_TLS_KEY, CG_WEB_API_HTTPS_ORIGIN, CG_WEB_LAN_HOST, CG_WEB_LAN_PORT } = process.env
  if (!CG_WEB_TLS_CERT && !CG_WEB_TLS_KEY && !CG_WEB_API_HTTPS_ORIGIN && !CG_WEB_LAN_HOST && !CG_WEB_LAN_PORT) return undefined
  if (!CG_WEB_TLS_CERT || !CG_WEB_TLS_KEY || !CG_WEB_API_HTTPS_ORIGIN) {
    throw new Error('Set CG_WEB_TLS_CERT, CG_WEB_TLS_KEY and CG_WEB_API_HTTPS_ORIGIN together.')
  }
  const backend = new URL(CG_WEB_API_HTTPS_ORIGIN)
  if (backend.protocol !== 'https:' || backend.origin !== CG_WEB_API_HTTPS_ORIGIN) {
    throw new Error('CG_WEB_API_HTTPS_ORIGIN must be an exact HTTPS origin.')
  }
  if (CG_WEB_LAN_HOST && CG_WEB_LAN_HOST !== '127.0.0.1' && (!isIPv4(CG_WEB_LAN_HOST) || !/^(?:10\.|172\.(?:1[6-9]|2[0-9]|3[01])\.|192\.168\.)/.test(CG_WEB_LAN_HOST))) {
    throw new Error('CG_WEB_LAN_HOST must be a private LAN or loopback IPv4 address.')
  }
  const port = CG_WEB_LAN_PORT ? Number(CG_WEB_LAN_PORT) : 5173
  if (!Number.isInteger(port) || port < 1024 || port > 65535) throw new Error('Invalid CG_WEB_LAN_PORT.')
  return {
    target: backend.origin,
    host: CG_WEB_LAN_HOST,
    port,
    https: { cert: readFileSync(CG_WEB_TLS_CERT), key: readFileSync(CG_WEB_TLS_KEY) },
  }
}

export default defineConfig(({ command }) => {
  const portal = command === 'serve' ? signingPortalDevelopment() : undefined
  return {
    envDir: '../..',
    envPrefix: portal ? 'VITE_WORK_INBOX_AI' : 'VITE_',
    plugins: [react()],
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    server: {
      host: portal?.host,
      port: portal?.port ?? 5173,
      strictPort: !!portal,
      https: portal?.https,
      proxy: {
        '/api': {
          target: portal?.target ?? 'http://127.0.0.1:8081',
          changeOrigin: true,
          secure: true,
        },
      },
    },
  }
})
