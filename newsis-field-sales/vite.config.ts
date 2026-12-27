import { defineConfig } from 'vite'
import { tanstackStart } from '@tanstack/react-start/plugin/vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
export default defineConfig({
  ssr: { noExternal: ['@zxing/library', '@zxing/browser'] },
  plugins: [tailwindcss(), tanstackStart({ spa: { enabled: true } }), react()],
  server: { port: 4317, strictPort: true },
})
