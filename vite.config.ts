import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'

const page = (file: string) => fileURLToPath(new URL(file, import.meta.url))

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // _cache/ is the local, gitignored archive, and db/pgdata the local database's files, which change on every write: the
  // dev server never watches them.
  server: { watch: { ignored: ['**/_cache/**', '**/db/pgdata/**', '**/db/pgdata.log'] } },
  build: {
    // Two pages: the app (index.html) and the public landing page (landing.html), which the server sends at / with its
    // values filled in (server/landing.ts). The landing page loads no script, only its style sheet and images.
    rolldownOptions: {
      input: { index: page('./index.html'), landing: page('./landing.html') },
      // React, React DOM and React Router change only with an upgrade: in a chunk of their own, a deployment of app code
      // leaves the browser's cached copy in use. Recharts stays out: it loads with the first chart.
      output: { codeSplitting: { groups: [{ name: 'react', test: /[\\/]node_modules[\\/](react|react-dom|scheduler|react-router)[\\/]/ }] } },
    },
  },
})
