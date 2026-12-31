// @vitest-environment jsdom
import { existsSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { describe, expect, it } from 'vitest'
import { loadConfig } from '../../src/server/config.ts'

const REPO = resolve(import.meta.dirname, '../..')
const GUIDE = join(REPO, 'src/web/public/guide')
const read = (path: string) => readFileSync(join(REPO, path), 'utf8')
const page = new DOMParser().parseFromString(readFileSync(join(GUIDE, 'index.html'), 'utf8'), 'text/html')
const all = (selector: string) => [...page.querySelectorAll(selector)]
const text = page.body.textContent!

describe('the installation guide', () => {
  it('has an example of the settings file that really works', () => {
    const file = join(mkdtempSync(join(tmpdir(), 'guide-')), 'ever-tower.config.json')
    writeFileSync(file, page.getElementById('example')!.textContent!)
    const { people, port } = loadConfig(file)
    expect(port).toBe(4317)
    for (const { photo } of people) expect(existsSync(join(REPO, 'src/web/public', photo))).toBe(true)
  })
  it('names only commands and files that exist', () => {
    const { scripts, engines } = JSON.parse(read('package.json')) as { scripts: Record<string, string>; engines: { node: string } }
    const used = [...text.matchAll(/npm (?:run )?([\w:]+)/g)].map((m) => m[1]!).filter((name) => name !== 'install')
    expect(used).toContain('setup')
    for (const name of used) expect(Object.keys(scripts)).toContain(name)
    expect(engines.node).toBe('>=24')
    expect(text).toContain('24 or newer')
    expect(existsSync(join(REPO, 'pi/ever-tower.ts'))).toBe(true)
  })
  it('says the version of Copilot that the setup asks for, and the messages EverTower really shows', () => {
    const needed = /NEEDED = \[(\d+), (\d+), (\d+)\]/.exec(read('scripts/setup-copilot.ts'))!.slice(1).join('.')
    expect(text).toContain(`older than ${needed}`)
    expect(read('src/server/config.ts')).toContain('needs someone in people')
    expect(read('src/server/port.ts')).toContain('is already in use')
    expect(read('src/server/http.ts')).toContain('The page is not built yet')
  })
  it('works as a file too: every link inside it leads somewhere, and nothing is loaded from elsewhere', () => {
    for (const a of all('a[href^="#"]')) expect(page.getElementById(a.getAttribute('href')!.slice(1))).not.toBeNull()
    const files = [...all('link[href], script[src], img[src]')].map((e) => e.getAttribute('href') ?? e.getAttribute('src')!)
    for (const file of files) expect(existsSync(join(GUIDE, file))).toBe(true)
    // The page's security rules block scripts written into it.
    expect(all('script:not([src])')).toEqual([])
  })
  it('leads back to EverTower', () => {
    expect(page.querySelector('a.brand')!.getAttribute('href')).toBe('../')
    // Only the pointer shows that it can be clicked.
    expect(readFileSync('src/web/public/guide/guide.css', 'utf8')).not.toMatch(/a\.brand:hover/)
  })
  it('lists every part in its contents', () => {
    expect(all('nav a').map((a) => a.getAttribute('href'))).toEqual(all('main section').map((s) => `#${s.id}`))
  })
})
