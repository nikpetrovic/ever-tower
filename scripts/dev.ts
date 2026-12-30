/** npm run dev: runs EverTower, and the page with live reload. */
import { join, resolve } from 'node:path'
import { freePort, serve } from './serve.ts'

process.env.EVER_TOWER_PORT = String(await freePort())
const { createServer } = await import('vite')
const page = await createServer({ configFile: join(resolve(import.meta.dirname, '..'), 'vite.config.ts'), logLevel: 'warn' })
await page.listen()
serve({ EVER_TOWER_PAGE: `http://localhost:${page.config.server.port}` })
