import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'
import type { ProxyOptions } from 'vite'

/** Set by `npm run dev`. */
const SERVER = `http://localhost:${process.env.EVER_TOWER_PORT ?? 4317}`
/** ever-tower refuses other origins. Requests from the development page pass as its own; those from any other page are still refused. */
const proxy: ProxyOptions = {
  target: SERVER, changeOrigin: true,
  configure: (server) => {
    server.on('proxyReq', (request, { headers }) => {
      if (headers.origin === `http://${headers.host}`) request.setHeader('origin', SERVER)
    })
  },
}

export default defineConfig({
  root: 'src/web',
  plugins: [react()],
  build: {
    // React changes rarely, and keeps the page's own file below the size Vite warns about.
    rolldownOptions: { output: { codeSplitting: { groups: [{ name: 'react', test: /node_modules\/(?:react|react-dom|scheduler)\// }] } } },
    outDir: '../../dist', emptyOutDir: true,
  },
  server: { host: '127.0.0.1', cors: false, proxy: { '/api': proxy, '/photos': proxy } },
})
