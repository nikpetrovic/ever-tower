import { chmodSync, existsSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, utimesSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { createPortraitMaker, drawWithCopilot, hasProgram, promptFor } from '../../src/server/portraitMaker.ts'
import type { Draw } from '../../src/server/portraitMaker.ts'
import { createdIsMan } from '../../src/shared/portraits.ts'

const PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 1, 2, 3])
let root: string
let used: string[]
beforeEach(() => { root = mkdtempSync(join(tmpdir(), 'portraits-')); used = [] })
const maker = (draw: Draw, canDraw = () => true) => createPortraitMaker({ photosDir: root, isUsed: (p) => used.includes(p), draw, canDraw })
const done = (m: ReturnType<typeof maker>) => vi.waitFor(() => expect(m.state().making).toBeNull())
const older = (name: string, days: number) => { writeFileSync(join(root, name), PNG); utimesSync(join(root, name), new Date(), new Date(Date.now() - days * 86_400_000)) }
const uuid = (n: number) => `00000000-0000-4000-8000-${String(n).padStart(12, '0')}`

describe('creating photos', () => {
  it('makes three men and three women, once at a time, exactly as they came', async () => {
    const draw = vi.fn<Draw>(async () => ({ picture: PNG }))
    const m = maker(draw)
    expect(m.start()).toBe(true)
    expect(m.start()).toBe(false)
    expect(m.state().making).toEqual({ done: 0, total: 6 })
    await done(m)
    const { photos, problem } = m.state()
    expect([photos.length, photos.filter((p) => createdIsMan(p)).length, problem, draw.mock.calls.length]).toEqual([6, 3, null, 6])
    expect(readFileSync(join(root, photos[0]!.slice(8)))).toEqual(PNG)
    expect(draw.mock.calls.filter(([p]) => p.includes('invented woman'))).toHaveLength(3)
  })
  it('stops after the first one when it isn’t possible, and can be tried again', async () => {
    let answer: Awaited<ReturnType<Draw>> = { problem: 'Not in your plan.' }
    const draw = vi.fn<Draw>(async () => answer)
    const m = maker(draw)
    m.start()
    await done(m)
    expect(m.state()).toEqual({ photos: [], canCreate: true, making: null, problem: 'Not in your plan.' })
    expect(draw).toHaveBeenCalledTimes(1)
    answer = { picture: PNG }
    m.start()
    expect(m.state().problem).toBeNull()
    await done(m)
    expect(m.state().photos).toHaveLength(6)
  })
  it('keeps what worked, and refuses what is no picture', async () => {
    let n = 0
    const m = maker(async () => { if (++n === 3) throw new Error('Broken.'); return { picture: n === 4 ? Buffer.from('<svg/>') : PNG } })
    m.start()
    await done(m)
    expect(m.state().photos).toHaveLength(4)
    expect(m.state().problem).toBe('Only 4 of 6 could be created. Broken.')
  })
  it('replaces the oldest unused ones, never one that someone has or had, or that the user brought', async () => {
    const brought = `${uuid(99)}.png`
    older(brought, 90)
    for (let i = 0; i < 24; i++) older(`man-${uuid(i)}.png`, 10 + i)
    used = [`/photos/man-${uuid(23)}.png`]
    const m = maker(async () => ({ picture: PNG }))
    m.start()
    await done(m)
    const files = readdirSync(root)
    expect(m.state().photos).toHaveLength(24)
    expect(files).toEqual(expect.arrayContaining([brought, `man-${uuid(23)}.png`]))
    expect(files).not.toContain(`man-${uuid(22)}.png`)
    // The new ones come first.
    expect(m.state().photos.slice(6)[0]).toBe(`/photos/man-${uuid(0)}.png`)
  })
  it('doesn’t start without Copilot, and ends with EverTower', async () => {
    const draw = vi.fn<Draw>(async (_p, signal) => new Promise((resolve) => { signal.addEventListener('abort', () => resolve({ problem: 'x' })) }))
    expect(maker(draw, () => false).start()).toBe(false)
    const m = maker(draw)
    m.start()
    m.stop()
    await done(m)
    expect([draw.mock.calls.length, m.start()]).toEqual([1, false])
  })
})

describe('with Copilot', () => {
  const path = process.env.PATH
  const copilot = (script: string) => {
    mkdirSync(join(root, 'bin'), { recursive: true })
    writeFileSync(join(root, 'bin/copilot'), `#!/bin/sh\n${script}\n`)
    chmodSync(join(root, 'bin/copilot'), 0o755)
    process.env.PATH = `${join(root, 'bin')}:/bin:/usr/bin`
  }
  const draw = () => drawWithCopilot(promptFor(true), new AbortController().signal)
  afterEach(() => { process.env.PATH = path })

  it('takes the picture from an empty folder, with settings of its own and without a terminal', async () => {
    copilot(`ls -A > "${root}/seen"; echo "$COPILOT_HOME" > "${root}/home"; echo "$*" > "${root}/args"; mkdir images; printf '\\211PNGabc' > images/portrait.png; echo text > notes.txt`)
    expect(await draw()).toEqual({ picture: Buffer.from([0x89, 0x50, 0x4e, 0x47, 97, 98, 99]) })
    expect(readFileSync(join(root, 'seen'), 'utf8')).toBe('')
    const home = readFileSync(join(root, 'home'), 'utf8').trim()
    expect(home).toMatch(/ever-tower-portrait-/)
    expect(existsSync(home)).toBe(false)
    expect(readFileSync(join(root, 'args'), 'utf8')).toMatch(/--deny-tool shell --deny-tool url/)
  })
  it('says what Copilot said when there is none', async () => {
    copilot('echo "Image generation is not in your plan."')
    expect(await draw()).toEqual({ problem: expect.stringMatching(/Free and Student plans can’t create images.* Copilot said: “Image generation is not in your plan\.”/) })
    copilot('echo "Please sign in" >&2; exit 1')
    expect(await draw()).toEqual({ problem: expect.stringMatching(/Please sign in/) })
  })
  it('knows whether it is there', () => {
    copilot('')
    expect([hasProgram('copilot', join(root, 'bin')), hasProgram('copilot', root), hasProgram('copilot', '')]).toEqual([true, false, false])
  })
})
