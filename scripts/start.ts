/** npm start: builds the page if needed, then runs EverTower. */
import { join, resolve } from 'node:path'
import { freePort, needsBuild, serve } from './serve.ts'

await freePort()
if (needsBuild()) {
  console.log('Building the page…')
  const { build } = await import('vite')
  await build({ configFile: join(resolve(import.meta.dirname, '..'), 'vite.config.ts'), logLevel: 'warn' })
}
serve()
