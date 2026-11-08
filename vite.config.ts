import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // _cache/ is the local, gitignored archive: the dev server never watches it.
  server: { watch: { ignored: ['**/_cache/**'] } },
  build: {
    chunkSizeWarningLimit: 1200,
    // Two pages: the app (index.html) and the public landing page (landing.html), which the server sends at / with its
    // values filled in (server/landing.ts). The landing page loads no script, only its style sheet and images.
    rolldownOptions: { input: { index: page('./index.html'), landing: page('./landing.html') } },
  },
})
