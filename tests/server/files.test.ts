import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import Fastify from 'fastify'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { serveFiles } from '../../src/server/files.ts'

let dir: string
let app: ReturnType<typeof Fastify>
beforeEach(() => {
  dir = mkdtempSync(join(tmpdir(), 'files-'))
  mkdirSync(join(dir, 'page/guide'), { recursive: true })
  mkdirSync(join(dir, 'photos'))
  writeFileSync(join(dir, 'secret.txt'), 'secret')
  writeFileSync(join(dir, 'page/index.html'), '<p>page</p>')
  writeFileSync(join(dir, 'page/guide/index.html'), '<p>guide</p>')
  writeFileSync(join(dir, 'page/.hidden'), 'hidden')
  writeFileSync(join(dir, 'photos/my photo.jpg'), '0123456789')
  app = Fastify()
  serveFiles(app, '/photos/', join(dir, 'photos'))
  serveFiles(app, '/', join(dir, 'page'), 'index.html')
  app.get('/api/state', () => 'state')
})
afterEach(async () => {
  await app.close()
  rmSync(dir, { recursive: true, force: true })
})
const get = (url: string, headers = {}) => app.inject({ url, headers })

describe('serveFiles', () => {
  it('sends the page, its folders and photos with their types', async () => {
    const page = await get('/?x=1')
    expect([page.statusCode, page.body, page.headers['content-type']]).toEqual([200, '<p>page</p>', 'text/html; charset=utf-8'])
    expect((await get('/guide/')).body).toBe('<p>guide</p>')
    const photo = await get('/photos/my%20photo.jpg?v=2')
    expect([photo.body, photo.headers['content-type']]).toEqual(['0123456789', 'image/jpeg'])
    expect((await get('/api/state')).body).toBe('state')
  })

  it.each(['/nothing.js', '/guide', '/photos/', '/photos/nobody.jpg', '/.hidden', '/api/nothing'])('answers %s with not found', async (url) => {
    const { statusCode, body } = await get(url)
    expect(statusCode).toBe(404)
    expect(body).not.toBe('hidden')
  })

  it.each(['/../secret.txt', '/%2e%2e/secret.txt', '/..%2fsecret.txt', '/photos/../../secret.txt', '/photos/%2e%2e%2f%2e%2e%2fsecret.txt', '/photos/..%5c..%5csecret.txt', '/photos/%00', '/%E0%A4%A'])('never leaves the folder: %s', async (url) => {
    const { statusCode, body } = await get(url)
    expect(statusCode).toBeGreaterThanOrEqual(400)
    expect(statusCode).toBeLessThan(500)
    expect(body).not.toBe('secret')
  })

  it('sends nothing again that the browser still has, and parts when asked', async () => {
    const { headers } = await get('/photos/my%20photo.jpg')
    const again = await get('/photos/my%20photo.jpg', { 'if-none-match': headers.etag })
    expect([again.statusCode, again.body]).toEqual([304, ''])
    const part = await get('/photos/my%20photo.jpg', { range: 'bytes=2-4' })
    expect([part.statusCode, part.body]).toEqual([206, '234'])
    expect((await get('/photos/my%20photo.jpg', { range: 'bytes=99-' })).statusCode).toBe(416)
    const head = await app.inject({ method: 'HEAD', url: '/photos/my%20photo.jpg' })
    expect([head.statusCode, head.body, head.headers['content-length']]).toEqual([200, '', '10'])
  })
})

it('needs none of the packages that kept changing', () => {
  const { packages } = JSON.parse(readFileSync(join(import.meta.dirname, '../../package-lock.json'), 'utf8')) as { packages: object }
  expect(Object.keys(packages).filter((p) => /(^|\/)(glob|minimatch|nonrecursive-glob-match)$/.test(p))).toEqual([])
})
