import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import { fileURLToPath, URL } from 'node:url'

export default defineConfig(({ mode }) => {
  const isPwa = mode === 'pwa'
  const base = process.env.VITE_BASE_PATH || (isPwa ? '/transit-eta-hk/' : '/')
  const edition = process.env.VITE_EDITION || (isPwa ? 'standalone' : 'server')

  return {
    base,
    plugins: [react()],
    define: {
      __APP_EDITION__: JSON.stringify(edition),
      __APP_VERSION__: JSON.stringify(process.env.npm_package_version || '1.0.0'),
    },
    resolve: {
      alias: {
        '@': fileURLToPath(new URL('./src', import.meta.url)),
      },
    },
    build: {
      outDir: isPwa ? 'dist-pwa' : 'dist',
      emptyOutDir: true,
    },
    server: {
      port: 5173,
      proxy: {
        '/api': {
          target: 'http://127.0.0.1:4173',
          changeOrigin: true,
        },
      },
    },
  }
})
