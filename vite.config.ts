import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

const SERVER = 'http://localhost:4317'
/** ever-tower refuses other origins, so the development server passes requests on as its own. */
const proxy = { target: SERVER, changeOrigin: true, headers: { origin: SERVER } }

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: { outDir: '../../dist', emptyOutDir: true },
  server: { host: '127.0.0.1', proxy: { '/api': proxy, '/photos': proxy } },
})
