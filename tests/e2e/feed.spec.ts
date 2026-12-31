import { randomUUID } from 'node:crypto'
import { spawn } from 'node:child_process'
import type { ChildProcess } from 'node:child_process'
import { appendFileSync, chmodSync, copyFileSync, existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync, symlinkSync } from 'node:fs'
import { EXAMPLE } from '../../src/shared/imports.ts'
import { createServer } from 'node:net'
import type { AddressInfo } from 'node:net'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { basename, delimiter, dirname, join, resolve } from 'node:path'
import { expect, test } from '@playwright/test'
import type { Locator } from '@playwright/test'
import { piConfig, testConfig } from '../config.ts'
import * as fx from '../fixtures.ts'
import { answer, header } from '../piFixtures.ts'
import { piFolderName } from '../../src/server/pi.ts'
import { start as copilotStart } from '../copilotFixtures.ts'

const LIVE = { timeout: 2000 }
let root: string, port: number, tower: ChildProcess

const repo = (name: string) => join(root, name)
/** Opens a dropdown and chooses. The option may say more after the name. */
const pick = async (field: Locator, option: string | RegExp) => {
  await field.click()
  await field.page().getByRole('option', { name: typeof option === 'string' ? new RegExp(`^${option}(, not possible yet)?$`) : option }).click()
}
const freePort = () => new Promise<number>((done) => {
  const s = createServer().listen(0, '127.0.0.1', () => {
    const { port } = s.address() as AddressInfo
    s.close(() => done(port))
  })
})
const append = (name: string, session: string, ...lines: string[]) => {
  const dir = join(root, '.claude/projects', repo(name).replace(/[^a-zA-Z0-9]/g, '-'))
  mkdirSync(dir, { recursive: true })
  appendFileSync(join(dir, `${session}.jsonl`), lines.map((l) => `${l}\n`).join(''))
}
const agentNamed = (name: string, sessionId: string, sessionName: string, status: string) =>
  ({ sessionId, name: sessionName, pid: 1, status, cwd: repo(name), transcript: join(root, '.claude/projects', repo(name).replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`) })
const setAgents = (...agents: ReturnType<typeof agentNamed>[]) => writeFileSync(join(root, 'bin/agents.json'), JSON.stringify({ agents }))
const [nora, robin] = [() => agentNamed('ever-news', 'nl', 'ever-news-liaison', 'busy'), () => agentNamed('ever-admin', 'al', 'ever-admin-liaison', 'idle')]
const [sam, alex] = [() => agentNamed('ever-news', 'nw', 'News work', 'idle'), () => agentNamed('ever-admin', 'aw', 'Admin work', 'idle')]

/** Written by the worker, whose notes are for the user. */
const inbox = (text: string, at = new Date().toISOString()) => {
  append('ever-news', 'nw', fx.toolUse('Bash', { command: "cat >> .claude/liaison/inbox.md <<'X'" }, { sessionId: 'nw', cwd: repo('ever-news'), at }))
  writeFileSync(join(repo('ever-news'), '.claude/liaison/inbox.md'), text)
}
const startTower = () => new Promise<void>((done, fail) => {
  tower = spawn(process.execPath, ['src/server/main.ts', join(root, 'config.json')], { env: { ...process.env, FAKE_SIGNAL_DIR: join(root, 'signal'), PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` } })
  let output = ''
  const read = (d: Buffer) => { output += d; if (output.includes('is running at')) done() }
  tower.stdout!.on('data', read)
  tower.stderr!.on('data', read)
  tower.once('exit', () => fail(new Error(output)))
})
const stopTower = () => new Promise((done) => { tower.removeAllListeners('exit'); tower.once('exit', done); tower.kill('SIGINT') })

test.beforeEach(async () => {
  root = mkdtempSync(join(tmpdir(), 'tower-e2e-'))
  // Without instructions nobody has a role, and gets no messages.
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  for (const name of ['ever-news-liaison', 'ever-admin-liaison']) writeFileSync(join(root, `.claude/agents/${name}.md`), `---\nname: ${name}\n---\nPass it on.\n`)
  port = await freePort()
  mkdirSync(join(root, 'bin'))
  mkdirSync(join(repo('ever-news'), '.claude/liaison'), { recursive: true })
  setAgents(nora(), robin())
  copyFileSync(join(import.meta.dirname, 'fakeClaude.mjs'), join(root, 'bin/claude'))
  chmodSync(join(root, 'bin/claude'), 0o755)
  // Always there, so that no test can reach a real account.
  copyFileSync(join(import.meta.dirname, 'fakeSignal.mjs'), join(root, 'bin/signal-cli'))
  chmodSync(join(root, 'bin/signal-cli'), 0o755)
  mkdirSync(join(root, 'signal'))
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    ...testConfig, port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: testConfig.repos.map((r) => ({ ...r, path: repo(r.name) })), rolesDir: join(root, 'roles'),
  }))
  append('ever-news', 'nl', fx.agentSetting('ever-news-liaison', 'nl'), fx.userTurn('start', { sessionId: 'nl', cwd: repo('ever-news') }))
  append('ever-admin', 'al', fx.agentSetting('ever-admin-liaison', 'al'), fx.agentName('ever-admin-liaison', 'al'), fx.userTurn('start', { sessionId: 'al', cwd: repo('ever-admin') }))
  inbox('# Inbox\n\n## Needs the user\n\n- 2026-01-01 First question\n', new Date('2026-01-01T00:00:00').toISOString())
  // Names and photos are random on a real installation. An empty seed keeps the ones these tests know.
  mkdirSync(join(root, 'data'), { mode: 0o700 })
  const db = new DatabaseSync(join(root, 'data/tower.db'))
  db.exec("CREATE TABLE installation (id INTEGER PRIMARY KEY CHECK (id = 1), seed TEXT); INSERT INTO installation VALUES (1, '')")
  db.close()
  await startTower()
})
test.afterEach(async () => {
  await stopTower()
  rmSync(root, { recursive: true, force: true })
})

test('shows messages live, joins both copies, and offers all views', async ({ page }) => {
  const foreign: string[] = []
  page.on('request', (r) => { if (new URL(r.url()).host !== `localhost:${port}`) foreign.push(r.url()) })
  await page.goto(`http://localhost:${port}`)
  const messages = page.getByRole('article')
  await expect(messages).toHaveCount(1)
  await expect(page.locator('.sidebar .dot.working')).toHaveCount(1)

  const text = 'Exact  text\n  with <b>marks</b>'
  const admin = { sessionId: 'al', cwd: repo('ever-admin') }
  append('ever-admin', 'al', fx.sent('ever-news-liaison', text, { ...admin, id: 't1' }))
  const message = messages.filter({ hasText: 'Exact' })
  await expect(message).toContainText('Delivery not confirmed', LIVE)
  append('ever-admin', 'al', fx.sentOk('t1', 'm1', admin))
  append('ever-news', 'nl', fx.received(text, { sessionId: 'nl', cwd: repo('ever-news'), msgId: 'm1', name: 'ever-admin-liaison' }))
  await expect(message).not.toContainText('Delivery not confirmed', LIVE)
  await expect(messages).toHaveCount(2)
  expect(await message.locator('.text').textContent()).toBe(text)

  inbox('# Inbox\n\n## Needs the user\n\n- 2026-01-01 First question\n- 2026-01-02 Second question\n')
  await expect(messages.filter({ hasText: 'Second question' })).toContainText('Sam W News to you For you', LIVE)
  await expect(page.getByRole('button', { name: 'To you (2)' })).toBeVisible()
  inbox('# Inbox\n\n## Needs the user\n\n- [done] 2026-01-01 First question\n- 2026-01-02 Second question\n')
  await expect(page.getByRole('button', { name: 'To you (1)' })).toBeVisible(LIVE)
  await page.getByRole('complementary', { name: 'To you' }).getByRole('button', { name: 'Show in list' }).first().click()
  await expect(page.locator('.target')).toContainText('Second question')
  await expect(page.locator('.target')).toBeInViewport()

  await page.getByRole('button', { name: '+ New conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Robin L Admin/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Nora L News/ }).click()
  await page.getByLabel('Name').fill('My two')
  await page.getByRole('button', { name: 'Create conversation' }).click()
  await expect(page.getByRole('heading', { name: 'My two' })).toBeVisible()
  // A chat of its own: nothing that agents write to each other, and no panel.
  await expect(page.locator('.chat')).toContainText('will get what you write here')
  await expect(page.getByRole('complementary', { name: 'To you' })).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'menu.png') })
  await page.getByRole('button', { name: 'Close My two' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Everything' })).toBeVisible()
  await page.reload()
  await page.getByRole('button', { name: 'Closed (1)' }).click()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'closed.png') })
  await page.getByRole('button', { name: 'Open My two again' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'My two' })).toBeVisible()
  await page.getByRole('button', { name: 'Liaisons' }).click()
  await expect(messages).toHaveCount(1)
  await page.getByRole('button', { name: 'Lanes' }).click()
  await expect(page.locator('.lane')).toHaveCount(2)
  await expect(message.locator('.arrow.right')).toHaveCount(1)
  await page.getByRole('button', { name: 'Windows' }).click()
  await expect(page.getByRole('region', { name: 'Liaisons' }).getByRole('article')).toHaveCount(1)
  expect(foreign).toEqual([])
})

test('the panel can be made wider with the mouse, and keeps its width', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 })
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const width = async () => Math.round((await panel.boundingBox())!.width)
  expect(await width()).toBe(340)
  await page.mouse.move(1100, 300)
  await page.mouse.down()
  await page.mouse.move(950, 320, { steps: 5 })
  await page.mouse.up()
  await page.mouse.move(700, 300)
  expect(await width()).toBe(490)
  await page.reload()
  await expect(panel).toBeVisible()
  expect(await width()).toBe(490)
  await page.setViewportSize({ width: 1000, height: 900 })
  expect(await width()).toBe(340)
})

test('the details of an agent are as wide as the panel, and can be dragged too', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 500 })
  await page.goto(`http://localhost:${port}`)
  await page.evaluate(() => localStorage.setItem('toYouWidth', '470'))
  await page.reload()
  const width = async (name: string | RegExp) => Math.round((await page.getByRole('complementary', { name }).boundingBox())!.width)
  expect(await width('To you')).toBe(470)
  await page.getByRole('button', { name: /Alex W Admin/ }).first().click()
  const details = page.getByRole('complementary', { name: 'Profile of Alex W Admin' })
  expect(await width(/^Profile of/)).toBe(470)
  await details.getByRole('button', { name: 'Edit profile' }).click()
  // Its content scrolls, but the edge and × stay.
  await details.locator('.profile-body').evaluate((e) => e.scrollTo(0, 9999))
  await expect(details.getByRole('button', { name: 'Close' })).toBeInViewport()
  const edge = (await details.getByRole('separator').boundingBox())!
  await page.mouse.move(edge.x + 4, 250)
  await page.mouse.down()
  await page.mouse.move(edge.x + 4 - 60, 250, { steps: 4 })
  await page.mouse.up()
  expect(await width(/^Profile of/)).toBe(530)
  await details.getByRole('button', { name: 'Close' }).click()
  expect(await width('To you')).toBe(530)
})

test('comes back by itself after a restart, with what was missed', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  await expect(page.getByRole('article')).toHaveCount(1)
  await stopTower()
  await expect(page.getByText('Reconnecting')).toBeVisible()
  append('ever-admin', 'al', fx.sent('ever-news-liaison', 'While you were away', { sessionId: 'al', cwd: repo('ever-admin'), id: 't2' }))
  await startTower()
  await expect(page.getByRole('article').filter({ hasText: 'While you were away' })).toBeVisible({ timeout: 6000 })
  await expect(page.getByText('Reconnecting')).toHaveCount(0)
})

test('follows new messages until scrolled up, and again after "Follow"', async ({ page }) => {
  const admin = { sessionId: 'al', cwd: repo('ever-admin') }
  const say = (from: number, to: number) => append('ever-admin', 'al', ...Array.from({ length: to - from }, (_, i) => fx.sent('ever-news-liaison', `Message ${from + i}.`, { ...admin, id: `n${from + i}`, at: new Date(Date.UTC(2026, 0, 3, 0, from + i)).toISOString() })))
  const message = (n: number) => page.getByRole('article').filter({ hasText: `Message ${n}.` })
  say(0, 30)
  await page.goto(`http://localhost:${port}`)
  await expect(message(29)).toBeInViewport()
  say(30, 35)
  await expect(message(34)).toBeInViewport({ timeout: 3000 })
  await expect(page.getByRole('button', { name: /^Follow/ })).toHaveCount(0)

  await page.locator('main .scroll').hover()
  await page.mouse.wheel(0, -900)
  await expect(page.getByRole('button', { name: /^Follow/ })).toBeVisible()
  say(35, 37)
  await expect(page.getByRole('button', { name: 'Follow ↓ 2 new' })).toBeVisible({ timeout: 3000 })
  await expect(message(36)).not.toBeInViewport()

  await page.getByRole('button', { name: /^Follow/ }).click()
  await expect(message(36)).toBeInViewport()
  say(37, 38)
  await expect(message(37)).toBeInViewport({ timeout: 3000 })
})

test('answers a note, and interrupts two agents only after confirming', async ({ page }) => {
  setAgents(nora(), robin(), sam())
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const mine = (text: string) => panel.locator('.note.mine').filter({ hasText: text })
  await expect(page.locator('.sidebar .dot.working')).toHaveCount(1, { timeout: 7000 })

  await panel.getByRole('button', { name: 'Answer' }).click()
  await page.keyboard.type('Blue, "please" </text> & $(whoami)')
  await page.keyboard.press('Enter')
  await expect(mine('Blue, "please" </text> & $(whoami)')).toContainText('Read', { timeout: 6000 })
  await expect(mine('Blue')).toHaveCount(1)
  await expect(mine('Blue')).toBeInViewport()

  await panel.getByRole('combobox', { name: 'Message' }).fill('Stop the weather work')
  await panel.getByRole('checkbox', { name: 'Urgent' }).check()
  await panel.getByRole('button', { name: 'Send…' }).click()
  const dialog = page.getByRole('dialog', { name: 'Interrupt agents?' })
  await dialog.getByRole('checkbox', { name: 'Nora L News' }).check()
  await dialog.getByRole('checkbox', { name: 'Robin L Admin' }).check()
  await expect(mine('Stop the weather work')).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'u-dialog.png') })
  await dialog.getByRole('button', { name: 'Interrupt 2 agents' }).click()
  await expect(dialog).toHaveCount(0)
  await expect(mine('Stop the weather work')).toHaveCount(1)
  for (const text of ['Nora L News', 'Robin L Admin', 'Read by 2 of 2']) await expect(mine('Stop the weather work')).toContainText(text, { timeout: 6000 })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'u-sent.png') })
})

test('makes room by moving agents to "Others", and remembers it', async ({ page }) => {
  await page.setViewportSize({ width: 860, height: 700 })
  await page.goto(`http://localhost:${port}`)
  await page.evaluate(() => localStorage.setItem('toYou', 'closed'))
  await page.reload()
  await page.getByRole('button', { name: 'Lanes', exact: true }).click()
  const heads = page.locator('.lane b')
  await expect(heads).toHaveCount(4)
  await expect(heads.last()).not.toBeInViewport()

  await page.getByRole('button', { name: 'Remove Alex W Admin from the lanes' }).click()
  await page.getByRole('button', { name: 'Remove Sam W News from the lanes' }).click()
  await expect(heads).toHaveText(['Robin L Admin', 'Nora L News', 'Others (2)'])
  await expect(heads.last()).toBeInViewport()
  await page.reload()
  await expect(heads).toHaveText(['Robin L Admin', 'Nora L News', 'Others (2)'])

  // Its latest message is shown, also when the lane is beyond the edge.
  const says = (name: string, text: string, n: number) => append(name, `${name}-o`, fx.closing(text, { sessionId: `${name}-o`, cwd: repo(name), at: new Date(Date.UTC(2026, 0, 3, 10, n)).toISOString() }))
  says('ever-admin', 'Only in Others.', 0)
  // Few enough that the message is near the end, but out of sight.
  await page.getByRole('button', { name: 'Remove Robin L Admin from the lanes' }).click()
  await page.getByRole('button', { name: /^Choose lanes/ }).click()
  for (const name of ['Sam W News', 'Robin L Admin']) await page.getByRole('group', { name }).getByRole('button', { name: 'Own lane' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  for (let n = 1; n < 8; n++) says('ever-news', `News ${n}.`, n)
  await expect(page.locator('main .hop', { hasText: 'News 7.' })).toBeInViewport(LIVE)
  // Until then the lane shows it at its top instead of looking empty.
  const latest = page.locator('.lane-latest')
  await expect(latest).toContainText('Only in Others.')
  await latest.click()
  await expect(page.locator('main .target article')).toBeInViewport({ ratio: 0.9 })
  await expect(latest).toBeHidden()

  await page.getByRole('button', { name: 'Remove Sam W News from the lanes' }).click()

  // The top of "Others" opens the choice, also beside its name.
  await page.locator('.lane').last().locator('small').click()
  await page.getByRole('dialog', { name: 'Choose lanes' }).getByRole('group', { name: 'Sam W News' }).getByRole('button', { name: 'Own lane' }).click()
  await page.getByRole('button', { name: 'Done' }).click()
  await expect(heads).toHaveText(['Robin L Admin', 'Nora L News', 'Sam W News', 'Others (1)'])
})

test('changes the order of the lanes by dragging', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Lanes', exact: true }).click()
  const heads = page.locator('.lane b')
  const drag = async (from: string, to: string) => {
    const a = (await page.locator('.lane b', { hasText: from }).boundingBox())!
    const b = (await page.locator('.lane', { hasText: to }).boundingBox())!
    await page.mouse.move(a.x + 10, a.y + 10)
    await page.mouse.down()
    await page.mouse.move(b.x + b.width - 20, b.y + 20, { steps: 8 })
  }
  await drag('Alex W Admin', 'Nora L News')
  await page.keyboard.press('Escape')
  await page.mouse.up()
  await expect(heads).toHaveText(['Alex W Admin', 'Robin L Admin', 'Nora L News', 'Sam W News'])

  await drag('Alex W Admin', 'Nora L News')
  await page.mouse.up()
  const changed = ['Robin L Admin', 'Nora L News', 'Alex W Admin', 'Sam W News']
  await expect(heads).toHaveText(changed)
  await page.reload()
  await expect(heads).toHaveText(changed)
})

test('shows what an agent asks in its console, and where to answer', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const news = { sessionId: 'nl', cwd: repo('ever-news') }
  append('ever-news', 'nl', fx.closing('The map is ready.\n\nShould I merge it?', news))
  const note = panel.locator('.note', { hasText: 'Should I merge it?' })
  await expect(note).toContainText('Answer in the console', LIVE)
  await expect(note).toContainText('Only there can you approve: merge.')

  append('ever-news', 'nl', fx.userTurn('Yes', { ...news, at: '2026-01-02T10:05:00.000Z' }))
  await expect(note).toContainText('Answered', LIVE)
  await expect(note).not.toContainText('Answer in the console')
})

test('the panel waits at a question until it is answered, then goes to the next one and to the end', async ({ page }) => {
  // Workers ask the user; liaisons only answer.
  setAgents(sam(), alex())
  inbox('# Inbox\n')
  const at = (n: number) => new Date(Date.UTC(2026, 0, 3, 10, n)).toISOString()
  const news = (text: string, n: number) => append('ever-news', 'nw', fx.closing(text, { sessionId: 'nw', cwd: repo('ever-news'), at: at(n) }))
  const admin = (text: string, n: number) => append('ever-admin', 'aw', fx.closing(text, { sessionId: 'aw', cwd: repo('ever-admin'), at: at(n) }))
  for (let n = 0; n < 10; n++) admin(`Early info ${n}.`, n)
  news('Which colour?', 10)
  for (let n = 11; n < 20; n++) news(`Info ${n}.`, n)
  admin('Which size?', 20)
  for (let n = 21; n < 30; n++) admin(`Info ${n}.`, n)
  // Ready before the page opens: messages read, and sessions known.
  const isReady = async () => {
    const { items, states } = await (await page.request.get(`http://localhost:${port}/api/state`)).json()
    return items.some((i: { text: string }) => i.text === 'Info 29.') && states.filter((s: { personId: string; sessions: string[] }) => s.personId.endsWith('-worker') && s.sessions.length > 0).length === 2
  }
  await expect.poll(isReady, { timeout: 7000 }).toBe(true)
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const note = (text: string) => panel.locator('.note:not(.mine)', { hasText: text })
  await expect(note('Which colour?')).toBeInViewport({ ratio: 0.95 })
  const marker = panel.getByRole('button', { name: /^↓ \d+ more below$/ })
  await expect(marker).toBeVisible()
  const [box, around] = [(await marker.boundingBox())!, (await panel.getByRole('log').boundingBox())!]
  expect(box.width).toBeLessThan(60)
  expect(box.height).toBeLessThan(26)
  expect(around.x + around.width - (box.x + box.width)).toBeLessThan(20)
  // Mostly below the messages, so that it doesn't cover the last one.
  expect(around.y + around.height - box.y).toBeLessThan(12)
  await expect(note('Info 29.')).not.toBeInViewport()

  news('Info 30.', 30)
  await expect(note('Info 30.')).toHaveCount(1, LIVE)
  await page.waitForTimeout(500)
  await expect(note('Which colour?')).toBeInViewport({ ratio: 0.95 })

  const answer = async (question: string) => {
    await note(question).getByRole('button', { name: 'Answer' }).click()
    await expect(note(question)).toBeInViewport({ ratio: 0.95 })
    await page.keyboard.type('This one')
    await page.keyboard.press('Enter')
  }
  // Once it is out of sight, new messages are followed again, although it is still open.
  const log = panel.getByRole('log')
  await marker.click()
  await expect(note('Info 30.')).toBeInViewport({ timeout: 4000 })
  await page.waitForTimeout(800)
  for (const n of [31, 32, 33, 34, 35, 36]) news(`Info ${n}.`, n)
  await expect(note('Info 36.')).toBeInViewport({ ratio: 0.95, timeout: 6000 })
  await log.evaluate((e) => {
    const question = [...e.querySelectorAll<HTMLElement>('[data-id]')].find((r) => r.textContent!.includes('Which colour?'))!
    e.scrollTo({ top: question.offsetTop, behavior: 'instant' })
  })
  // A refresh keeps the place, also one the reader has scrolled to.
  const place = () => log.evaluate((e) => e.scrollTop)
  await log.hover()
  await page.mouse.wheel(0, -230)
  await page.waitForTimeout(500)
  const before = await place()
  await page.reload()
  await expect.poll(async () => Math.abs(await place() - before)).toBeLessThan(3)
  // At the lower edge, where the growing text box would cover it.
  await note('Which colour?').evaluate((e) => {
    const list = e.closest<HTMLElement>('[role="log"]')!
    list.scrollTo({ top: e.closest<HTMLElement>('[data-id]')!.offsetTop + e.clientHeight - list.clientHeight, behavior: 'instant' })
  })
  await answer('Which colour?')
  // Its lower edge is at the upper edge of the text box, also when the text box has become small again.
  const gap = async () => {
    const [list, question] = [(await log.boundingBox())!, (await note('Which size?').boundingBox())!]
    return Math.abs(list.y + list.height - (question.y + question.height))
  }
  await expect.poll(gap, { timeout: 4000 }).toBeLessThan(3)
  await page.waitForTimeout(600)
  expect(await gap()).toBeLessThan(3)
  await answer('Which size?')
  await expect(panel.locator('.note.mine').last()).toBeInViewport({ timeout: 4000 })
  await expect(panel.getByRole('button', { name: /below/ })).toHaveCount(0)

  // After the answers above have been read, because they have the real time.
  await expect(panel.locator('.note.mine').last()).toContainText('Read', { timeout: 6000 })
  await page.waitForTimeout(20)
  append('ever-admin', 'aw', fx.closing('Should it be blue?', { sessionId: 'aw', cwd: repo('ever-admin'), at: new Date().toISOString() }))
  await note('Should it be blue?').getByRole('button', { name: 'Yes' }).click({ timeout: 4000 })
  await expect(panel.locator('.note.mine').last()).toContainText('Yes', { timeout: 4000 })
  await expect(note('Should it be blue?').getByRole('button', { name: 'Yes' })).toHaveCount(0)

  // Removing the answer opens its question again, and tells the agent.
  const mine = panel.locator('.note.mine', { hasText: 'Should it be blue?' })
  await expect(mine).toContainText('Read', { timeout: 6000 })
  await mine.getByRole('button', { name: 'Remove' }).click()
  await mine.getByRole('button', { name: 'Remove it' }).click()
  await expect(mine).toHaveCount(0, { timeout: 4000 })
  await expect(note('Should it be blue?').getByRole('button', { name: 'Yes' })).toBeVisible()
  await expect.poll(() => readFileSync(join(root, '.claude/projects', repo('ever-admin').replace(/[^a-zA-Z0-9]/g, '-'), 'aw.jsonl'), 'utf8'), { timeout: 6000 }).toContain('I have removed this message')
  await expect(panel.getByText('I have removed this message')).toHaveCount(0)
})

test('chats with two agents at once, apart from everything else', async ({ page }) => {
  setAgents(nora(), sam())
  inbox('# Inbox\n')
  const now = () => new Date(Date.now() + 1000).toISOString()
  const says = (session: 'nl' | 'nw', text: string) => append('ever-news', session, fx.closing(text, { sessionId: session, cwd: repo('ever-news'), at: now() }))
  await page.goto(`http://localhost:${port}`)
  await expect.poll(async () => (await (await page.request.get(`http://localhost:${port}/api/state`)).json()).states.find((s: { personId: string }) => s.personId === 'news-worker').sessions.length, { timeout: 7000 }).toBe(1)
  await page.getByRole('button', { name: '+ New conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Nora L News/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Sam W News/ }).click()
  await page.getByLabel('Name').fill('Both')
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-new.png') })
  await page.getByRole('button', { name: 'Create conversation' }).click()

  const chat = page.locator('.chat')
  await chat.getByRole('combobox', { name: 'Message' }).fill('How far are you?')
  await page.keyboard.press('Enter')
  await expect(chat.locator('.note.mine')).toHaveCount(1)
  await expect(chat.locator('.note.mine')).toContainText('Read by 2 of 2', { timeout: 6000 })
  says('nl', `The plan is ready. ${'It has a few more parts than I expected. '.repeat(9)}\n\n- one\n- two\n\nNext I will write the tests.`)
  says('nw', `**I compared the colours.** ${'Two of them are easy to read on the map. '.repeat(9)}\n\nShall I start with blue?`)
  await expect(chat.locator('.note')).toHaveCount(3, LIVE)
  const [mine, theirs] = [(await chat.locator('.note.mine').boundingBox())!, (await chat.locator('.note', { hasText: 'The plan is ready.' }).boundingBox())!]
  expect(mine.x).toBeGreaterThan(theirs.x + 100)
  await expect(chat.locator('.last-words')).toHaveText(['Next I will write the tests.', 'Shall I start with blue?'])
  setAgents(nora(), { ...sam(), status: 'busy' })
  await expect(chat.locator('.at-work')).toContainText('Nora L News and Sam W News are working', { timeout: 7000 })
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT })
  setAgents(nora(), sam())
  await expect(chat.locator('.at-work')).toContainText('Nora L News is working', { timeout: 7000 })

  // A long message keeps its lines, and the conversation goes to it from the open question.
  await chat.getByRole('combobox', { name: 'Message' }).fill(`My list:\n- one\n- two\n\n${'More words. '.repeat(70)}`)
  await page.keyboard.press('Enter')
  const long = chat.locator('.note.mine').last()
  await expect(long).toBeInViewport()
  await expect(long.locator('.line.bullet')).toHaveCount(2)
  await expect(long.getByRole('button', { name: 'Show more' })).toBeVisible()

  // The last message can be written again; the page shows only the new version.
  await long.getByRole('button', { name: 'Edit', exact: true }).click({ timeout: 7000 })
  await expect(chat.getByText('Being edited.')).toBeVisible(LIVE)
  await expect(chat.getByRole('combobox', { name: 'Message' })).toHaveValue(/^My list:/)
  if (process.env.SHOT) await page.screenshot({ path: process.env.SHOT.replace('.png', '-edit.png') })
  await chat.getByRole('combobox', { name: 'Message' }).fill('My shorter list')
  await page.keyboard.press('Enter')
  await expect(chat.locator('.note.mine').last()).toContainText('My shorter list')
  await expect(chat.locator('.note.mine').last()).toContainText('Edited.', { timeout: 7000 })
  await expect(chat.locator('.note.mine')).toHaveCount(2)

  // One click goes only to the agent who asked, and needs the whole message.
  const asking = chat.locator('.note', { hasText: 'I compared the colours.' })
  await expect(asking.getByRole('button', { name: 'Yes' })).toHaveCount(0)
  await asking.getByRole('button', { name: 'Show more' }).click()
  await asking.scrollIntoViewIfNeeded()
  await chat.getByRole('button', { name: 'Yes' }).click({ timeout: 4000 })
  await expect(chat.locator('.note.mine').last()).toContainText('to Sam W News')
  await page.getByRole('button', { name: 'Liaisons' }).click()
  await page.waitForTimeout(1100)
  says('nw', 'Started.')
  await expect(page.getByRole('button', { name: 'Both 1' })).toBeVisible(LIVE)
  await expect(page.getByRole('button', { name: 'Everything 1' })).toBeVisible()
  await page.getByRole('button', { name: 'Everything 1' }).click()
  await expect(page.getByRole('complementary', { name: 'To you' })).toContainText('Started.')
  await expect(page.getByRole('button', { name: 'Both', exact: true })).toBeVisible()
})

test('puts a question aside, also after a reload, and brings it back', async ({ page }) => {
  inbox('# Inbox\n')
  append('ever-news', 'nl', fx.closing('Which colour?', { sessionId: 'nl', cwd: repo('ever-news') }))
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  await panel.getByRole('button', { name: 'Not needed' }).click({ timeout: 4000 })
  await expect(page.getByRole('button', { name: 'To you (0)' })).toBeVisible()
  await page.reload()
  await panel.getByText('Done (1)').click()
  await panel.getByRole('button', { name: 'Still needed' }).click()
  await expect(page.getByRole('button', { name: 'To you (1)' })).toBeVisible()
})

test('announces a new agent, and adds it with a name and a photo', async ({ page }) => {
  const cwd = repo('ever-tower')
  append('ever-tower', 't1', fx.closing('Which logo do you like?', { sessionId: 't1', cwd }))
  await page.goto(`http://localhost:${port}`)
  await expect(page.locator('.sidebar .dot.working')).toHaveCount(1, { timeout: 7000 })
  await expect(page.getByRole('button', { name: /new agent/ })).toHaveCount(0)
  const file = join(root, 'bin/agents.json')
  const { agents } = JSON.parse(readFileSync(file, 'utf8'))
  writeFileSync(file, JSON.stringify({ agents: [...agents, { sessionId: 't1', name: 'Project goal', pid: 1, status: 'busy', cwd }] }))
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 5000 })
  const dialog = page.getByRole('dialog', { name: 'Agent details' })
  await expect(dialog).toContainText('Project goal')
  await expect(dialog.getByLabel('Name')).toHaveValue('Leo W Tower')
  // The list lies above the window, and is as wide as its field.
  await dialog.getByLabel('Role').click()
  const list = page.getByRole('listbox', { name: 'Choices' })
  const [field, box] = [(await dialog.getByLabel('Role').boundingBox())!, (await list.boundingBox())!]
  expect([Math.round(box.x), Math.round(box.width)]).toEqual([Math.round(field.x), Math.round(field.width)])
  expect(box.y).toBeGreaterThan(field.y)
  expect(field.height).toBeCloseTo((await dialog.getByLabel('Topic').boundingBox())!.height, 0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'dropdown.png') })
  // Beside the window: only the list closes.
  await page.mouse.click(5, 5)
  await expect(page.getByRole('listbox')).toHaveCount(0)
  await expect(dialog).toBeVisible()
  await dialog.getByRole('combobox', { name: 'Role' }).click()
  await page.keyboard.press('Escape')
  await expect(list).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'details.png') })
  // On a narrow page the parts are below each other, and none is squeezed.
  const size = page.viewportSize()!
  await page.setViewportSize({ width: 420, height: 800 })
  expect((await dialog.getByLabel('Assignment').boundingBox())!.y).toBeLessThan((await dialog.getByLabel('Name').boundingBox())!.y)
  await page.setViewportSize(size)
  await dialog.getByRole('button', { name: 'Add to EverTower' }).click()
  const person = page.locator('.sidebar .entry', { hasText: 'Leo W Tower' })
  await expect(person).toContainText('Working')
  expect(await person.locator('img').evaluate((i: HTMLImageElement) => i.naturalWidth)).toBeGreaterThan(0)
  const panel = page.getByRole('complementary', { name: 'To you' })
  await expect(panel).toContainText('Which logo do you like?')
  await page.reload()
  await person.click()
  await page.getByRole('button', { name: 'Remove from EverTower' }).click()
  await expect(person).toHaveCount(0)
  await expect(panel).not.toContainText('Which logo do you like?')
  await expect(page.locator('.sidebar .entry', { hasText: 'Project goal' })).toBeVisible()
})

test('gives an agent in pi a role that really works, and blocks one that doesn’t', async ({ page }) => {
  await stopTower()
  const cwd = repo('ever-news')
  const dir = join(root, '.pi/agent/sessions', piFolderName(cwd))
  const file = join(dir, '2026-01-02T10-00-00-000Z_m1.jsonl')
  const linkDir = join(root, 'link')
  mkdirSync(dir, { recursive: true })
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\ntools: Read, WebSearch\n---\nFind it.\n')
  appendFileSync(file, `${header('m1', { cwd })}\n${answer('Ready.')}\n`)
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    ...piConfig, port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: repo(r.name) })),
    pi: { dir: join(root, '.pi'), linkDir, people: [{ path: root, person: 'max' }] },
  }))
  await startTower()
  await page.goto(`http://localhost:${port}`)
  const pi = spawn(process.execPath, ['tests/e2e/fakePi.ts', file, cwd, 'm1', 'Weather'], { env: { ...process.env, EVER_TOWER_PI_DIR: linkDir }, stdio: 'inherit' })
  try {
    await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 6000 })
    const dialog = page.getByRole('dialog', { name: 'Agent details' })
    const add = dialog.getByRole('button', { name: 'Add to EverTower' })
    await expect(add).toBeEnabled()
    await pick(dialog.getByLabel('Role'), 'writer')
    await expect(dialog).toContainText('~/.claude/agents/writer.md')
    await expect(add).toBeDisabled()
    await pick(dialog.getByLabel('Role'), 'researcher')
    await expect(dialog.getByLabel('Instructions')).toHaveText('Find it.')
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'add-role.png') })
    await dialog.getByLabel('Name').fill('Marina R News')
    await add.click()
    const marina = page.locator('.sidebar .entry', { hasText: 'Marina R News' })
    await expect(marina).toBeVisible()
    await expect(marina).not.toContainText('Role not active')
    await marina.click()
    await expect(page.getByRole('complementary', { name: 'Profile of Marina R News' })).toContainText('pi --session m1')
    // Someone else gives her more tools: she keeps what the user approved.
    writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\ntools: Read, WebSearch, Bash\n---\nFind it.\nRun it.\n')
    await expect(marina).toContainText('Role file changed', { timeout: 6000 })
    const change = page.getByRole('region', { name: 'Changed role' })
    await expect(change).toContainText('May now also use: Bash')
    await expect(change.locator('ins')).toHaveText('Run it.')
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'role-change.png') })
    await change.getByRole('button', { name: 'Use the new version' }).click()
    await expect(change).toHaveCount(0)
    await expect(marina).not.toContainText('Role')
    // Without her instructions the role can no longer be shown as real.
    rmSync(join(root, '.claude/agents/researcher.md'))
    await expect(marina).toContainText('Role not active', { timeout: 6000 })
  } finally {
    pi.kill()
  }
})

test('moves someone from Claude Code to pi and back, as the same person', async ({ page }) => {
  await stopTower()
  const cwd = repo('ever-news')
  const dir = join(root, '.pi/agent/sessions', piFolderName(cwd))
  const file = join(dir, '2026-01-02T10-00-00-000Z_b1.jsonl')
  const linkDir = join(root, 'link')
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\ntools: Read, WebSearch\n---\nFind it.\n')
  appendFileSync(file, `${header('b1', { cwd })}\n${answer('Hello from pi.')}\n`)
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    ...piConfig, port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: repo(r.name) })),
    pi: { dir: join(root, '.pi'), linkDir, people: [{ path: root, person: 'max' }] },
  }))
  const inClaude = agentNamed('ever-news', 'mc', 'Weather', 'idle')
  append('ever-news', 'mc', fx.agentSetting('researcher', 'mc'), fx.closing('Hello from Claude.', { sessionId: 'mc', cwd, id: 'mc1' }))
  setAgents(inClaude)
  await startTower()
  await page.goto(`http://localhost:${port}`)
  const dialog = page.getByRole('dialog', { name: 'Agent details' })
  const marina = page.locator('.sidebar .entry', { hasText: 'Marina R News' })
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 6000 })
  await pick(dialog.getByLabel('Role'), 'researcher')
  await dialog.getByLabel('Name').fill('Marina R News')
  await dialog.getByRole('button', { name: 'Add to EverTower' }).click()
  await expect(marina).toBeVisible()

  const pi = spawn(process.execPath, ['tests/e2e/fakePi.ts', file, cwd, 'b1', 'In pi'], { env: { ...process.env, EVER_TOWER_PI_DIR: linkDir }, stdio: 'inherit' })
  try {
    await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 6000 })
    const go = dialog.getByRole('button', { name: 'Continue as Marina R News' })
    await pick(dialog.getByLabel('Who is it?'), 'Marina R News, until now in Claude Code, not possible yet')
    await expect(dialog).toContainText('still has the session “Weather” open')
    await expect(go).toBeDisabled()
    // The user closes it, and the window goes on by itself.
    setAgents()
    await expect(go).toBeEnabled({ timeout: 9000 })
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'move.png') })
    await go.click()
    await expect(marina).toHaveCount(1)
    await expect(marina).not.toContainText('Role')
    await marina.click()
    const profile = page.getByRole('complementary', { name: 'Profile of Marina R News' })
    await expect(profile).toContainText('pi --session b1')
    await expect(profile).toContainText('claude --resume mc')
    for (const text of ['Hello from Claude.', 'Hello from pi.']) await expect(page.locator('main').getByText(text).first()).toBeVisible()
  } finally {
    pi.kill()
  }
  await page.waitForTimeout(100)
  append('ever-news', 'mc2', fx.agentSetting('researcher', 'mc2'), fx.closing('Back in Claude.', { sessionId: 'mc2', cwd, id: 'mc2' }))
  setAgents(agentNamed('ever-news', 'mc2', 'Weather', 'idle'))
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 8000 })
  await pick(dialog.getByLabel('Who is it?'), /^Marina R News/)
  await expect(dialog.getByRole('button', { name: 'Continue as Marina R News' })).toBeEnabled({ timeout: 9000 })
  await dialog.getByRole('button', { name: 'Continue as Marina R News' }).click()
  await expect(marina).toHaveCount(1)
  await expect(page.locator('main').getByText('Back in Claude.').first()).toBeVisible()
})

test('someone whose history is gone gets a successor, who is clearly someone else', async ({ page }) => {
  const cwd = repo('ever-news')
  const history = (id: string) => join(root, '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${id}.jsonl`)
  writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\n---\nFind it.\n')
  append('ever-news', 'r1', fx.agentSetting('researcher', 'r1'), fx.closing('The old answer.', { sessionId: 'r1', cwd, id: 'r1c' }))
  setAgents(agentNamed('ever-news', 'r1', 'Weather', 'idle'))
  await page.goto(`http://localhost:${port}`)
  const dialog = page.getByRole('dialog', { name: 'Agent details' })
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 6000 })
  await pick(dialog.getByLabel('Role'), 'researcher')
  await dialog.getByRole('radio', { name: 'Emma' }).check()
  await dialog.getByLabel('Name').fill('Marina R News')
  await dialog.getByRole('button', { name: 'Add to EverTower' }).click()
  const entry = (name: string) => page.locator('.sidebar .entry', { hasText: name })
  await expect(entry('Marina R News')).toBeVisible()

  setAgents()
  rmSync(history('r1'))
  await expect(entry('Marina R News')).toContainText('Can’t come back', { timeout: 9000 })
  await entry('Marina R News').click()
  await expect(page.getByRole('complementary', { name: 'Profile of Marina R News' })).toContainText('claude --agent researcher')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'lost.png') })

  append('ever-news', 'r2', fx.agentSetting('researcher', 'r2'), fx.closing('The new answer.', { sessionId: 'r2', cwd, id: 'r2c' }))
  setAgents(agentNamed('ever-news', 'r2', 'Weather 2', 'idle'))
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 8000 })
  await expect(dialog.getByLabel('Name')).toHaveValue('Clara R News')
  await expect(dialog.getByRole('radio', { name: 'Emma' })).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'successor.png') })
  await dialog.getByRole('button', { name: 'Take over from Marina R News' }).click()
  await expect(entry('Clara R News')).toContainText('Reincarnated')
  await expect(entry('Marina R News')).toHaveCount(0)
  await entry('Clara R News').click()
  await expect(page.getByRole('complementary', { name: 'Profile of Clara R News' })).toContainText('Took over from Marina R News')
  const main = page.locator('main')
  await expect(main.locator('article', { hasText: 'The old answer.' }).first()).toContainText('Marina R News')
  await expect(main.locator('article', { hasText: 'The new answer.' }).first()).toContainText('Clara R News')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'reincarnated.png') })
})

test('two people with the same role each have their own topic and messages', async ({ page }) => {
  const cwd = repo('ever-news')
  writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\n---\nFind it.\n')
  const open = (id: string, text: string) => append('ever-news', id, fx.agentSetting('researcher', id), fx.closing(text, { sessionId: id, cwd, id: `${id}c` }))
  open('a1', 'About the weather.')
  setAgents(agentNamed('ever-news', 'a1', 'Weather', 'idle'))
  await page.goto(`http://localhost:${port}`)
  const dialog = page.getByRole('dialog', { name: 'Agent details' })
  const entry = (name: string) => page.locator('.sidebar .entry', { hasText: name })
  const add = async (photo: string, name: string, topic: string) => {
    await pick(dialog.getByLabel('Role'), 'researcher')
    await dialog.getByRole('radio', { name: photo }).check()
    await dialog.getByLabel('Name').fill(name)
    await dialog.getByLabel('Topic').fill(topic)
    await dialog.getByLabel('Assignment').fill(`Research: ${topic}`)
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `add-${photo}.png`) })
    await dialog.getByRole('button', { name: 'Add to EverTower' }).click()
    await expect(entry(name)).toContainText(`ever-news researcher · ${topic}`)
  }
  await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 6000 })
  await add('Emma', 'Marina R News', 'Weather API')

  open('a2', 'About stocks.')
  setAgents(agentNamed('ever-news', 'a1', 'Weather', 'idle'), agentNamed('ever-news', 'a2', 'Stocks', 'idle'))
  await entry('Marina R News').click()
  const profile = page.getByRole('complementary', { name: 'Profile of Marina R News' })
  await profile.getByRole('listitem').filter({ hasText: 'Stocks' }).getByRole('button', { name: 'This is someone else…' }).click({ timeout: 8000 })
  await add('Clara', 'Clara R News', 'Stock markets')
  const main = page.locator('main')
  await expect(main.locator('article', { hasText: 'About the weather.' }).first()).toContainText('Marina R News')
  await expect(main.locator('article', { hasText: 'About stocks.' }).first()).toContainText('Clara R News')
  if (!(await profile.isVisible())) await entry('Marina R News').click()
  await expect(profile).toContainText('Research: Weather API')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'assignment.png') })
})

test('defines a role once and keeps it', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Roles' }).click()
  const dialog = page.getByRole('dialog', { name: 'Roles' })
  const details = dialog.getByRole('region', { name: 'Chosen role' })
  await expect(details).toContainText('Alex W Admin')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'roles.png') })
  await dialog.getByRole('button', { name: '+ New role' }).click()
  await dialog.getByLabel('Name').fill('editor')
  await dialog.getByLabel('Description').fill('Corrects texts.')
  await dialog.getByLabel('Instructions').fill('Correct the text.')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'new-role.png') })
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('region', { name: 'Your own roles' })).toContainText('Corrects texts.')
  expect(readFileSync(join(root, 'roles/editor.md'), 'utf8')).toContain('Correct the text.')
  await page.reload()
  await page.getByRole('button', { name: 'Roles' }).click()
  await dialog.getByRole('searchbox').fill('texts edi')
  await dialog.getByRole('button', { name: 'editor', exact: true }).click()
  await dialog.getByRole('button', { name: 'Delete editor' }).click()
  await expect(dialog).toContainText('No role matches')
  await dialog.getByRole('searchbox').fill('')
  await expect(dialog.locator('.role-card')).toHaveCount(13)
  if (process.env.SHOTS) { await page.setViewportSize({ width: 420, height: 800 }); await page.screenshot({ path: join(process.env.SHOTS, 'roles-narrow.png') }) }
})

test('starts a chat with someone in one click, from the menu and the profile', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  const menu = page.getByRole('region', { name: 'People' })
  await menu.getByRole('button', { name: /^Sam W News/ }).click()
  const profile = page.getByRole('complementary', { name: 'Profile of Sam W News' })
  await expect(profile.getByRole('button', { name: 'Chat with Sam W News' })).toHaveCSS('color', 'rgb(255, 255, 255)')
  await expect(profile.getByRole('button', { name: 'Chat with Sam W News' })).toHaveCSS('background-color', 'rgb(27, 47, 66)')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'chat-buttons.png') })
  await profile.getByRole('button', { name: 'Chat with Sam W News' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Sam W News' })).toBeVisible()
  await expect(profile).toHaveCount(0)
  await expect(page.getByRole('combobox', { name: 'Message' })).toBeFocused()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'chat-open.png') })
  await page.getByRole('button', { name: 'Close Sam W News' }).click()
  await menu.getByRole('button', { name: 'Chat with Sam W News' }).click()
  await expect(page.getByRole('heading', { level: 1, name: 'Sam W News' })).toBeVisible()
  await expect(page.getByRole('button', { name: 'Close Sam W News' })).toHaveCount(1)
  await page.getByRole('button', { name: 'Edit conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: 'Delete' }).click()
})

test('sets up a workflow for one project, and keeps it', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Workflows' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflows' })
  await expect(dialog).toContainText('has no workflow')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'flow-empty.png') })
  await dialog.getByRole('button', { name: 'Software' }).click()
  await expect(dialog.getByLabel('Step 4', { exact: true })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'flow-edit.png') })
  while (await dialog.getByRole('button', { name: 'Remove step 2' }).count()) await dialog.getByRole('button', { name: 'Remove step 2' }).click()
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('heading', { name: 'Software' })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'flow-view.png') })
  await page.reload()
  await page.getByRole('button', { name: 'Workflows' }).click()
  await expect(dialog).toContainText('Do the task.')
  if (process.env.SHOTS) { await page.setViewportSize({ width: 420, height: 800 }); await page.screenshot({ path: join(process.env.SHOTS, 'flow-narrow.png') }) }
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toContainText('has no workflow')
})

test('finds a workflow file by itself, imports it with its role, and shows when the file changes', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
  const file = join(root, 'data/workflows/market.md')
  // What the setup does.
  mkdirSync(join(root, '.claude/agents'), { recursive: true })
  mkdirSync(join(root, 'roles'), { recursive: true })
  symlinkSync(resolve(import.meta.dirname, '../../roles'), join(root, '.claude/agents/ever-tower'))
  symlinkSync(join(root, 'roles'), join(root, '.claude/agents/ever-tower-own'))
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Workflows' }).click()
  const dialog = page.getByRole('dialog', { name: 'Workflows' })
  writeFileSync(file, EXAMPLE)
  await dialog.getByRole('button', { name: /Weekly market report.*Found/ }).click({ timeout: 8000 })
  const role = dialog.getByRole('listitem', { name: 'market researcher' })
  await expect(role).toContainText('Suggested because')
  await shot('import-use')
  await role.getByRole('combobox', { name: 'What to do with market researcher' }).click()
  await page.getByRole('option', { name: 'Create new' }).click()
  await role.scrollIntoViewIfNeeded()
  await shot('import-create')
  await role.getByRole('combobox', { name: 'What to do with market researcher' }).click()
  await page.getByRole('option', { name: 'Merge with another role' }).click()
  await expect(role.getByText(/oth texts are below each other/)).toBeVisible()
  await shot('import-merge')
  await role.getByRole('combobox', { name: 'What to do with market researcher' }).click()
  await page.getByRole('option', { name: 'Create new' }).click()
  await dialog.getByRole('button', { name: 'Save 1 role and check the steps' }).click()
  await expect(dialog.getByLabel('Step 3', { exact: true })).toBeVisible()
  expect(readFileSync(join(root, 'roles/market-researcher.md'), 'utf8')).toContain('Never guess a number')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('button', { name: /market\.md.*In use/ })).toBeVisible()
  await shot('import-done')
  writeFileSync(file, EXAMPLE.replace('Make the Excel sheet', 'Make only the Excel sheet'))
  await dialog.getByRole('button', { name: /market\.md.*Has changed/ }).click({ timeout: 8000 })
  await dialog.getByText('What has changed in the file').click()
  await expect(dialog.getByText('+     task: "Make only the Excel sheet')).toBeVisible()
  await expect(dialog.getByText('Until you save, the workflow stays as it is')).toBeVisible()
  await expect(dialog.getByRole('region', { name: 'Steps' })).toContainText('Make only')
  await shot('import-changed')
  if (process.env.SHOTS) { await page.setViewportSize({ width: 420, height: 800 }); await shot('import-narrow'); await page.setViewportSize({ width: 1280, height: 800 }) }
  await dialog.getByRole('button', { name: 'Cancel' }).click()
  rmSync(file)
  await expect(dialog.getByRole('button', { name: /market\.md/ })).toHaveCount(0, { timeout: 8000 })
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await page.keyboard.press('Escape')
  await page.getByRole('button', { name: 'Roles' }).click()
  const roles = page.getByRole('dialog', { name: 'Roles' })
  await roles.getByRole('button', { name: /^market researcher/i }).click()
  await roles.getByRole('button', { name: 'Change instructions' }).click()
  await roles.getByRole('textbox', { name: 'Instructions' }).fill('Changed here.')
  await shot('role-change')
  await roles.getByRole('button', { name: 'Save' }).click()
  await expect(roles.getByRole('button', { name: 'Change instructions' })).toBeVisible()
  expect(readFileSync(join(root, 'roles/market-researcher.md'), 'utf8')).toContain('Changed here.')
  await roles.getByRole('button', { name: 'Delete' }).click()
  rmSync(join(root, 'roles/market-researcher.md'))
  for (const link of ['ever-tower', 'ever-tower-own']) rmSync(join(root, '.claude/agents', link))
})

test('writes a task, and gives it to a worker only after a click', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Tasks' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tasks' })
  await dialog.getByRole('navigation').getByRole('button', { name: 'ever-news' }).click()
  await dialog.getByRole('button', { name: 'New task' }).click()
  await dialog.getByLabel('Title').fill('Export all orders')
  await dialog.getByLabel('What should be reached').fill('A button downloads all orders as one CSV file.')
  await shot('task-edit')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('region', { name: 'Drafts' })).toContainText('Export all orders')
  await shot('task-draft')
  await dialog.getByRole('button', { name: 'Put into the queue' }).click()
  const queue = dialog.getByRole('region', { name: 'In the queue' })
  await expect(queue).toContainText('Waiting:')
  await shot('task-queue')
  await page.reload()
  await page.getByRole('button', { name: 'Tasks' }).click()
  await expect(queue).toContainText('Export all orders')
  if (process.env.SHOTS) { await page.setViewportSize({ width: 420, height: 800 }); await shot('task-narrow') }
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toContainText('No tasks yet')
})

test('shows one request for two projects, and starts it with one click', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
  const db = new DatabaseSync(join(root, 'data/tower.db'), { timeout: 2000 })
  const add = (id: string, repo: string, title: string, goal: string, o: object) => db.prepare("INSERT INTO tasks (id, repo, title, goal, not_included, done_when, status, position, at, request) VALUES (?, ?, ?, ?, '', '', 'draft', 1, '2026-12-31T10:00:00.000Z', ?)")
    .run(id, repo, title, goal, JSON.stringify({ id: 'x:0', name: 'Sports results', after: [], missing: [], showFirst: false, decision: null, ...o }))
  add('x:0', 'ever-admin', 'Compare sports APIs', 'Find APIs with generous free requests, and recommend one.', { showFirst: true })
  add('x:1', 'ever-admin', 'Store the results', 'Fetch the results every hour and store them.', { after: ['x:0'] })
  add('x:2', 'ever-news', 'Show the results', 'A new screen with the latest results.', { after: ['x:1'] })
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Tasks' }).click()
  const dialog = page.getByRole('dialog', { name: 'Tasks' })
  await expect(dialog.getByRole('heading', { name: 'Sports results' })).toBeVisible()
  await shot('request-draft')
  await dialog.getByRole('button', { name: 'Start all' }).click()
  await expect(dialog).toContainText('“Show the results” waits for “Store the results” in ever-admin.')
  db.exec("UPDATE tasks SET status = 'done', started_at = at, ended_at = at, report = 'Two APIs fit. I recommend the first one: it has the most free requests.' WHERE id = 'x:0'")
  await page.reload()
  await page.getByRole('button', { name: 'Tasks' }).click()
  await dialog.getByLabel('Your decision').fill('Take the first one.')
  await shot('request-decision')
  if (process.env.SHOTS) { await page.setViewportSize({ width: 420, height: 800 }); await shot('request-narrow'); await page.setViewportSize({ width: 1440, height: 900 }) }
  await dialog.getByRole('button', { name: 'Send and continue' }).click()
  await expect(dialog).toContainText('You decided: Take the first one.')
  await dialog.getByRole('button', { name: 'Delete this request' }).click()
  await expect(dialog.getByRole('heading', { name: 'Sports results' })).toHaveCount(0)
  db.close()
})

test('connects two projects, and offers a shared liaison', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: 'Connected projects' }).click()
  const dialog = page.getByRole('dialog', { name: 'Connected projects' })
  await dialog.getByRole('button', { name: '+ Connect projects' }).click()
  await dialog.getByLabel('ever-admin').check()
  await dialog.getByLabel('ever-news').check()
  await shot('group-edit')
  await dialog.getByRole('button', { name: 'Save' }).click()
  await expect(dialog.getByRole('heading', { name: 'ever-admin and ever-news' })).toBeVisible()
  await shot('group-view')
  await dialog.getByRole('button', { name: 'Add shared liaison' }).click()
  const candidate = page.getByRole('dialog', { name: 'Shared liaison for ever-admin and ever-news' })
  await expect(candidate).toContainText('Reads ever-admin, ever-news')
  await expect(candidate).toContainText('Keeps connected projects in step')
  await shot('group-liaison')
  await candidate.getByRole('button', { name: 'Cancel' }).click()
  await page.getByRole('button', { name: 'Connected projects' }).click()
  await dialog.getByRole('button', { name: 'Delete' }).click()
  await expect(dialog).toContainText('No projects are connected yet')
})

test('writes to everyone at once, as one message', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  await expect(page.locator('.sidebar .dot.working')).toHaveCount(1, { timeout: 7000 })
  await panel.getByRole('combobox', { name: 'Message' }).fill('@all what are you doing?')
  await expect(panel).toContainText('To everyone running (2). Everyone has to reply.')
  await page.keyboard.press('Enter')
  const mine = panel.locator('.note.mine')
  await expect(mine).toContainText('Read by 2 of 2', { timeout: 6000 })
  await expect(mine).toContainText('No reply yet: Robin L Admin, Nora L News')
  await expect(mine).toHaveCount(1)
  append('ever-news', 'nl', fx.closing('Working on the map.', { sessionId: 'nl', cwd: repo('ever-news'), at: new Date().toISOString() }))
  await expect(mine).toContainText('No reply yet: Robin L Admin', LIVE)
  await expect(mine).not.toContainText('Nora L News')
  await page.getByRole('button', { name: 'Lanes' }).click()
  await expect(page.locator('.hop.mine')).toHaveCount(1)
})

test('wakes an offline agent that is tagged, and delivers the message', async ({ page }) => {
  const sessionId = '11111111-2222-4333-8444-555555555555'
  const listFile = join(root, 'bin/agents.json')
  const before = JSON.parse(readFileSync(listFile, 'utf8'))
  const transcript = join(root, '.claude/projects', repo('ever-news').replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
  mkdirSync(repo('ever-news'), { recursive: true })
  writeFileSync(listFile, JSON.stringify({ ...before, closed: [{ sessionId, name: 'Fix rain', cwd: repo('ever-news'), transcript }] }))
  append('ever-news', sessionId, fx.agentName('Fix rain', sessionId), fx.closing('The rain is fixed.', { sessionId, cwd: repo('ever-news') }))
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  await expect(panel.getByText('The rain is fixed.')).toBeVisible({ timeout: 6000 })
  await panel.getByRole('combobox', { name: 'Message' }).fill('@Sam W News Now fix the snow.')
  await expect(panel.getByText(/Sam W News is offline\. Sending wakes them up/)).toContainText('“Fix rain”', { timeout: 6000 })
  await panel.getByRole('button', { name: 'Send' }).click()
  await expect(panel.locator('.note', { hasText: 'Now fix the snow.' }).first()).toContainText('Read', { timeout: 8000 })
  expect(readFileSync(transcript, 'utf8')).toContain('Now fix the snow.')
})

test('opens the installation guide from the menu, and copies a command', async ({ page, context }) => {
  await context.grantPermissions(['clipboard-read', 'clipboard-write'])
  await page.goto(`http://localhost:${port}`)
  const opened = context.waitForEvent('page')
  await page.getByRole('link', { name: 'Installation guide' }).click()
  const guide = await opened
  const errors: string[] = []
  guide.on('console', (m) => { if (m.type() === 'error') errors.push(m.text()) })
  await guide.reload()
  await expect(guide.getByRole('heading', { name: 'Installation guide' })).toBeVisible()
  const setup = guide.locator('#copilot .command').first()
  await setup.getByRole('button').click()
  await expect(setup.getByRole('button')).toHaveText('Copied')
  expect(await guide.evaluate(() => navigator.clipboard.readText())).toBe('npm run setup')
  await guide.getByRole('navigation').getByRole('link', { name: 'pi', exact: true }).click()
  await expect(guide.locator('#pi')).toBeInViewport()
  if (process.env.SHOTS) {
    await guide.goto(guide.url().split('#')[0]!)
    await guide.screenshot({ path: join(process.env.SHOTS, 'guide.png'), fullPage: true })
    await guide.setViewportSize({ width: 390, height: 800 })
    expect(await guide.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(390)
    await guide.screenshot({ path: join(process.env.SHOTS, 'guide-phone.png') })
    await page.screenshot({ path: join(process.env.SHOTS, 'guide-menu.png') })
  }
  expect(errors).toEqual([])
})

test('adds a Copilot session as a worker, writes to it and shows its reply', async ({ page }) => {
  await stopTower()
  const cwd = repo('ever-news')
  const linkDir = join(root, 'copilot-link')
  const file = join(root, '.copilot/session-state/c1/events.jsonl')
  mkdirSync(dirname(file), { recursive: true })
  appendFileSync(file, `${copilotStart('c1', cwd)}\n`)
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    ...piConfig, port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: repo(r.name) })),
    pi: { dir: join(root, '.pi'), linkDir: join(root, 'link'), people: [{ path: root, person: 'max' }] }, copilot: { dir: join(root, '.copilot'), linkDir },
  }))
  setAgents()
  await startTower()
  const copilot = spawn(process.execPath, ['tests/e2e/fakeCopilot.mjs', file, cwd, 'c1', 'Logo'], { env: { ...process.env, EVER_TOWER_COPILOT_DIR: linkDir }, stdio: 'inherit' })
  try {
    await page.goto(`http://localhost:${port}`)
    const dialog = page.getByRole('dialog', { name: 'Agent details' })
    await page.getByRole('button', { name: '1 new agent' }).click({ timeout: 8000 })
    await expect(dialog).toContainText('GitHub Copilot')
    await pick(dialog.getByLabel('Role'), 'researcher, not possible yet')
    await expect(dialog.getByRole('button', { name: 'Add to EverTower' })).toBeDisabled()
    await pick(dialog.getByLabel('Role'), 'worker')
    await dialog.getByLabel('Name').fill('Tom W News')
    if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'copilot.png') })
    await dialog.getByRole('button', { name: 'Add to EverTower' }).click()
    const tom = page.locator('.sidebar .entry', { hasText: 'Tom W News' })
    await tom.click()
    await expect(page.getByRole('complementary', { name: 'Profile of Tom W News' })).toContainText('copilot --resume c1')
    const id = (await (await page.request.get(`http://localhost:${port}/api/state`)).json() as { people: { id: string; name: string }[] }).people.find((p) => p.name === 'Tom W News')!.id
    await page.request.post(`http://localhost:${port}/api/messages`, { data: { id: randomUUID(), to: [{ personId: id, session: 'Logo' }], text: 'Is the logo done?', urgent: false, answers: null } })
    await expect(page.locator('main article', { hasText: 'The logo is' }).first()).toBeVisible({ timeout: 9000 })
  } finally {
    copilot.kill()
  }
})

test('shows an agent that works in pi, and passes an answer on to it', async ({ page }) => {
  await stopTower()
  const dir = join(root, '.pi/agent/sessions', piFolderName(root))
  const file = join(dir, '2026-01-02T10-00-00-000Z_p1.jsonl')
  const linkDir = join(root, 'link')
  mkdirSync(dir, { recursive: true })
  appendFileSync(file, `${header('p1', { cwd: root })}\n${answer('The logo is ready.\n\nShould I merge it?')}\n`)
  writeFileSync(join(root, 'config.json'), JSON.stringify({
    ...piConfig, port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), repos: piConfig.repos.map((r) => ({ ...r, path: repo(r.name) })),
    pi: { dir: join(root, '.pi'), linkDir, people: [{ path: root, person: 'max' }] },
  }))
  await startTower()
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const note = panel.locator('.note', { hasText: 'Should I merge it?' }).first()
  await expect(note).toContainText('Its session is closed.')

  const pi = spawn(process.execPath, ['tests/e2e/fakePi.ts', file, root, 'p1'], { env: { ...process.env, EVER_TOWER_PI_DIR: linkDir }, stdio: 'inherit' })
  try {
    await expect(note).toContainText('You can answer here', { timeout: 6000 })
    await page.getByRole('button', { name: 'Lanes' }).click()
    const lane = page.locator('.lane', { hasText: 'Max W Eversoft' })
    await expect(lane).toContainText('Idle')
    await expect(lane).toContainText('Fix the logo')
    await note.getByRole('button', { name: 'Answer' }).click()
    await page.keyboard.type('Yes')
    await page.keyboard.press('Enter')
    await expect(note).toContainText('Answered', { timeout: 4000 })
    await expect(lane).toContainText('Working', { timeout: 4000 })
    await expect(panel).toContainText('Merged. Anything else?', { timeout: 6000 })
  } finally {
    pi.kill()
  }
})

test('introduces agents to themselves, and shows their reactions at the message', async ({ page }) => {
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  await expect(page.locator('.sidebar .dot.working')).toHaveCount(1)
  await panel.getByRole('combobox', { name: 'Message' }).fill('@all A joke for @Nora L News')
  await panel.getByRole('button', { name: 'Send', exact: true }).click()
  const joke = panel.locator('.note.mine', { hasText: 'A joke' })
  await expect(joke).toContainText('Read by 2 of 2', { timeout: 8000 })
  const saved = readFileSync(join(root, '.claude/projects', repo('ever-admin').replace(/[^a-zA-Z0-9]/g, '-'), 'al.jsonl'), 'utf8')
  expect(saved).toContain('You are Robin L Admin')
  await expect(page.getByText('You are Robin L Admin')).toHaveCount(0)
  append('ever-admin', 'al', fx.closing('😂', { sessionId: 'al', cwd: repo('ever-admin'), at: new Date().toISOString() }))
  await expect(joke.getByLabel('Reactions')).toHaveText('😂 Robin', LIVE)
  await expect(joke).toContainText('No reply yet: Nora L News')
})

test('gets to know a candidate, and employs them with what was agreed', async ({ page }) => {
  writeFileSync(join(root, '.claude/agents/researcher.md'), '---\nname: researcher\ntools: Read, Grep, WebSearch\n---\nFind it out.\n')
  const started = () => (JSON.parse(readFileSync(join(root, 'bin/agents.json'), 'utf8')) as { agents: { sessionId: string; name: string; tools: string | null; pid?: number; transcript: string }[] }).agents.filter((a) => a.name === 'Clara R News')
  const answers = (text: string) => { const { sessionId, transcript } = started().at(-1)!; appendFileSync(transcript, `${fx.closing(text, { sessionId, cwd: repo('ever-news'), id: text.slice(0, 20), at: new Date().toISOString() })}\n`) }
  await page.goto(`http://localhost:${port}`)
  await page.getByRole('button', { name: '+ New candidate' }).click()
  const dialog = page.getByRole('dialog', { name: 'New candidate' })
  await pick(dialog.getByLabel('Project'), 'ever-news')
  await dialog.locator('label', { has: page.getByRole('radio', { name: 'Clara' }) }).click()
  await dialog.getByRole('button', { name: 'Start the conversation' }).click()

  await expect(page.getByRole('heading', { name: 'Clara R News', level: 1 })).toBeVisible()
  expect(started().map((a) => a.tools)).toEqual(['Read,Grep'])
  await page.getByRole('combobox').fill('I need a weather API.')
  await page.getByRole('button', { name: 'Send', exact: true }).click()
  await expect.poll(() => { try { return readFileSync(started()[0]!.transcript, 'utf8') } catch { return '' } }).toContain('before you are employed')
  answers('Worldwide?')
  await expect(page.getByText('Worldwide?')).toBeVisible(LIVE)
  await page.getByRole('button', { name: 'Employ…' }).click()
  await expect(page.getByText('is writing down what you agreed')).toBeVisible()
  await expect.poll(() => readFileSync(started()[0]!.transcript, 'utf8')).toContain('write down what we have agreed')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'employ-writing.png') })
  answers('Topic: Weather API\nAssignment: Find a worldwide weather API.')
  await expect(page.getByLabel('Topic')).toHaveValue('Weather API', LIVE)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'employ-filled.png') })
  await page.getByRole('button', { name: 'Employ', exact: true }).click()
  await expect(page.getByRole('region', { name: 'People' }).getByText('ever-news researcher · Weather API')).toBeVisible()
  await expect(page.getByRole('region', { name: 'Decide about Clara R News' })).toHaveCount(0)
  expect(started().map((a) => [a.tools, a.pid !== undefined])).toEqual([['Read,Grep', false], [null, true]])
  await expect.poll(() => { try { return readFileSync(started()[1]!.transcript, 'utf8') } catch { return '' } }).toContain('Find a worldwide weather API.')
  answers('Open-Meteo fits.')
  await expect(page.getByText('Open-Meteo fits.')).toBeVisible(LIVE)
})

test('shows the newest messages, and earlier ones without moving the list', async ({ page }) => {
  inbox('# Inbox\n\n## Needs the user\n\n- [done] 2026-01-01 First question\n')
  const start = Date.now() - 300 * 60_000
  append('ever-news', 'nl', ...Array.from({ length: 250 }, (_, i) => fx.received(`Number ${i}.`, { sessionId: 'nl', cwd: repo('ever-news'), msgId: `n${i}`, name: 'ever-admin-liaison', at: new Date(start + i * 60_000).toISOString() })))
  await page.goto(`http://localhost:${port}`)
  const list = page.getByRole('log', { name: 'Messages', exact: true })
  const messages = list.getByRole('article')
  await expect(messages.filter({ hasText: 'Number 249.' })).toBeInViewport()
  // What arrives while the page is open stays.
  await page.reload()
  await expect(messages).toHaveCount(100)
  await list.evaluate((e) => { e.style.scrollBehavior = 'auto'; e.scrollTop = 0 })
  const top = messages.filter({ hasText: 'Number 160.' })
  const before = (await top.boundingBox())!.y
  await page.getByRole('button', { name: /^Show earlier messages/ }).click()
  await expect(messages).toHaveCount(200)
  expect(Math.abs((await top.boundingBox())!.y - before)).toBeLessThan(2)
  if (process.env.SHOTS) {
    await list.evaluate((e) => { e.style.scrollBehavior = 'auto'; e.scrollTop = 0 })
    await page.screenshot({ path: join(process.env.SHOTS, 'earlier.png') })
  }
})

test('suggests a reply, which is sent only after Tab and Enter', async ({ page }) => {
  inbox('# Inbox\n\n## Needs the user\n\n- [done] 2026-01-01 First question\n')
  append('ever-news', 'nl', fx.closing('I looked at both. Which colour do you want? I would take blue.', { sessionId: 'nl', cwd: repo('ever-news'), id: 'colour' }))
  await page.goto(`http://localhost:${port}`)
  const box = page.getByRole('combobox', { name: 'Message' })
  await expect(box).toHaveAttribute('placeholder', 'Use blue, as you suggest.', { timeout: 7000 })
  const hint = page.getByRole('group', { name: 'Suggested reply', exact: true })
  await expect(hint).toContainText('Suggested for @Nora L News')
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'suggested.png') })
  await box.click()
  await page.keyboard.press('Enter')
  await expect(page.locator('.note.mine')).toHaveCount(0)
  await page.keyboard.press('Tab')
  await expect(box).toHaveValue(/@Nora L News Use blue, as you suggest\.$/)
  await expect(hint).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'used.png') })
  await page.keyboard.press('Enter')
  await expect(page.locator('.note.mine')).toContainText('Use blue, as you suggest.')
  await expect(page.locator('.note.mine')).toContainText('Read', { timeout: 7000 })
})

test('offers a ready-made yes only after a long message was read', async ({ page }) => {
  inbox('# Inbox\n\n## Needs the user\n\n- [done] 2026-01-01 First question\n')
  const long = Array.from({ length: 60 }, (_, i) => `Step ${i} is done, and this is what I found out about it.`).join('\n\n')
  append('ever-news', 'nl', fx.closing(`${long}\n\nShould the blue colour stay?`, { sessionId: 'nl', cwd: repo('ever-news'), id: 'long' }))
  await page.goto(`http://localhost:${port}`)
  const panel = page.getByRole('complementary', { name: 'To you' })
  const yes = panel.getByRole('button', { name: 'Yes', exact: true })
  const hint = panel.getByRole('group', { name: 'Suggested reply', exact: true })
  await expect(panel).toContainText('Should the blue colour stay?')
  await expect(panel).toContainText('Choose “Show more” to answer with one click.')
  await expect(yes).toHaveCount(0)
  await expect(hint).toHaveCount(0)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'unread.png') })
  await panel.getByRole('button', { name: 'Show more' }).click()
  await expect(panel).toContainText('Read the whole message to answer with one click.')
  const list = panel.getByRole('log')
  const scroll = (to: 'start' | 'end') => list.evaluate((e, end) => { e.style.scrollBehavior = 'auto'; e.scrollTop = end ? e.scrollHeight : 0 }, to === 'end')
  await scroll('start')
  await expect(panel.getByText('Step 0 is done')).toBeInViewport()
  await expect(yes).toHaveCount(0)
  await scroll('end')
  await expect(yes).toBeInViewport()
  await expect(hint).toBeVisible({ timeout: 7000 })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'read.png') })
  // Only a sliver of the message is left at the lower edge, or at the upper one: nothing may flicker.
  const height = () => list.evaluate((e) => e.clientHeight)
  const before = await height()
  for (const edge of ['lower', 'upper']) {
    await list.evaluate((e, isLower) => {
      const body = e.querySelector<HTMLElement>('.note.for-you .body')!.getBoundingClientRect()
      const box = e.getBoundingClientRect()
      e.scrollTop += isLower ? body.top - box.bottom + 6 : body.bottom - box.top - 6
    }, edge === 'lower')
    const heights = await list.evaluate(async (e) => {
      const all = new Set<number>()
      for (let i = 0; i < 40; i++) { await new Promise((d) => requestAnimationFrame(d)); all.add(e.clientHeight) }
      return [...all]
    })
    expect(heights).toEqual([before])
  }
})

test('shows who is working without covering a message, and a message read in its conversation is read everywhere', async ({ page, context }) => {
  setAgents(nora(), sam())
  inbox('# Inbox\n')
  const url = `http://localhost:${port}`
  const at = () => new Date(Date.now() + 1000).toISOString()
  const says = (text: string) => append('ever-news', 'nw', fx.closing(text, { sessionId: 'nw', cwd: repo('ever-news'), at: at() }))
  await page.goto(url)
  await expect.poll(async () => (await (await page.request.get(`${url}/api/state`)).json()).states.find((s: { personId: string }) => s.personId === 'news-worker').sessions.length, { timeout: 7000 }).toBe(1)
  await page.getByRole('button', { name: '+ New conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Sam W News/ }).click()
  await page.getByLabel('Name').fill('Only Sam')
  await page.getByRole('button', { name: 'Create conversation' }).click()
  const chat = page.locator('.chat')
  // Another tab, where the user looks at something else.
  const other = await context.newPage()
  await other.goto(url)
  await other.getByRole('button', { name: 'Liaisons' }).click()
  await page.bringToFront()

  // So low that the conversation has to scroll.
  await page.setViewportSize({ width: 1440, height: 520 })
  const long = Array.from({ length: 40 }, (_, i) => `Line ${i} of what I want.`).join('\n')
  await chat.getByRole('combobox', { name: 'Message' }).fill(long)
  await page.keyboard.press('Enter')
  const last = chat.locator('.note.mine').last()
  await expect(last).toContainText('Read', { timeout: 7000 })
  const list = chat.getByRole('log')
  const height = () => list.evaluate((e) => e.clientHeight)
  const before = await height()
  expect(await list.evaluate((e) => e.scrollHeight - e.clientHeight)).toBeGreaterThan(50)
  // It comes, goes, and comes again.
  for (const turn of [1, 2]) {
    setAgents(nora(), { ...sam(), status: 'busy' })
    const line = chat.locator('.at-work p')
    await expect(line).toContainText('Sam W News is working', { timeout: 7000 })
    await page.waitForTimeout(500)
    const [pill, note, box] = [(await line.boundingBox())!, (await last.boundingBox())!, (await list.boundingBox())!]
    expect(pill.width).toBeLessThan(box.width / 2)
    expect(note.y + note.height).toBeLessThanOrEqual(pill.y)
    expect(pill.y + pill.height).toBeLessThanOrEqual(box.y + box.height)
    expect(await height()).toBe(before)
    if (process.env.SHOTS && turn === 2) await page.screenshot({ path: join(process.env.SHOTS, 'working.png') })
    setAgents(nora(), sam())
    await expect(line).toHaveCount(0, { timeout: 7000 })
    await page.waitForTimeout(300)
  }

  // Two labels in a narrow window still need only one row.
  await page.setViewportSize({ width: 700, height: 520 })
  await page.getByRole('button', { name: 'Everything', exact: true }).click()
  setAgents(nora(), { ...sam(), status: 'waiting' })
  const labels = page.locator('main > .at-work-place p')
  await expect(labels).toHaveCount(2, { timeout: 7000 })
  const boxes = await labels.evaluateAll((all) => all.map((e) => e.getBoundingClientRect().toJSON() as DOMRect))
  expect(boxes[0]!.y).toBe(boxes[1]!.y)
  for (const box of boxes) expect(box.height).toBe(32)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'narrow.png') })
  await page.setViewportSize({ width: 1440, height: 520 })
  setAgents(nora(), sam())
  await page.getByRole('button', { name: 'Only Sam', exact: true }).click()

  says('Here is the answer.')
  await expect(chat.locator('.note', { hasText: 'Here is the answer.' })).toBeVisible(LIVE)
  await expect(other.getByRole('button', { name: 'Everything', exact: true })).toBeVisible(LIVE)
  await page.getByRole('button', { name: 'Liaisons' }).click()
  await page.reload()
  for (const tab of [page, other]) {
    await expect(tab.getByRole('button', { name: 'Everything', exact: true })).toBeVisible()
    await expect(tab.getByRole('button', { name: 'Only Sam', exact: true })).toBeVisible()
  }
})

test('connects the phone, and passes messages between it and the agents', async ({ page }) => {
  const shot = async (name: string) => { if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, `${name}.png`) }) }
  let time = 0
  const fromPhone = (message: string, more = {}, sourceUuid = 'my-phone') =>
    appendFileSync(join(root, 'signal/in.jsonl'), `${JSON.stringify({ envelope: { sourceUuid, dataMessage: { timestamp: (time = Math.max(time + 1, Date.now())), message, ...more } } })}\n`)
  const onPhone = () => (existsSync(join(root, 'signal/out.jsonl')) ? readFileSync(join(root, 'signal/out.jsonl'), 'utf8').trim().split('\n').map((l) => JSON.parse(l) as { timestamp: number; recipient: string[]; message: string }) : [])
  const lastOnPhone = () => onPhone().at(-1)?.message ?? ''

  // Without a number, it says what is missing, and notices when that has changed.
  writeFileSync(join(root, 'signal/accounts.json'), '[]')
  await stopTower()
  await startTower()
  await page.goto(`http://localhost:${port}`)
  // The window checks once by itself when it opens.
  const checked = page.waitForResponse(/\/api\/signal\/check$/)
  await page.getByRole('button', { name: 'Connect Signal No number yet' }).click()
  await checked
  const dialog = page.getByRole('dialog', { name: 'Signal' })
  await expect(dialog.getByRole('link', { name: 'installation guide' })).toBeVisible()
  await shot('signal-0-missing')
  rmSync(join(root, 'signal/accounts.json'))
  await dialog.getByRole('button', { name: 'Check again' }).click()
  await shot('signal-1-start')
  await dialog.getByRole('button', { name: 'Connect Signal' }).click()
  const code = (await dialog.getByLabel('Code').textContent())!
  await shot('signal-2-code')
  fromPhone('hello', {}, 'a-stranger')
  fromPhone(code)
  await expect(dialog.getByText(/^Connected/)).toBeVisible(LIVE)
  await expect.poll(lastOnPhone).toContain('connected')
  await dialog.getByRole('button', { name: 'Close' }).click()

  await page.getByRole('button', { name: '+ New conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Signal/ }).click()
  await page.getByRole('dialog').getByRole('button', { name: /Nora L News/ }).click()
  await shot('signal-3-new')
  await page.getByLabel('Name').fill('Trip')
  await page.getByRole('button', { name: 'Create conversation' }).click()
  await expect(page.getByText('also goes to your phone')).toBeVisible()
  await expect.poll(lastOnPhone).toContain('“Trip”')

  fromPhone('Go on please')
  await expect(page.locator('.note.mine')).toContainText('From Signal', LIVE)
  await expect(page.locator('.note.mine')).toContainText('Go on please')
  fromPhone('Delete it', {}, 'a-stranger')
  fromPhone('@Zorro hi')
  await expect.poll(lastOnPhone).toContain('@Zorro')
  await expect(page.locator('.chat')).not.toContainText('Delete it')
  await shot('signal-4-agents')

  // The phone chooses whom to talk to, and the page follows.
  fromPhone('Talk to Sam')
  await expect(page.getByRole('button', { name: /Signal and Sam W News/ }).first()).toBeVisible(LIVE)
  await expect.poll(lastOnPhone).toContain('now talking with Sam W News')
  await shot('signal-6-moved')
  fromPhone('Back')
  await expect.poll(lastOnPhone).toContain('now talking with Nora L News')

  // Sam's session is closed, so nothing moves. Nora gets the whole message.
  fromPhone('Hey Sam, how is it going?')
  await expect.poll(lastOnPhone).toContain('Sam W News didn’t get it')
  fromPhone('Talk to Sam')
  await expect.poll(lastOnPhone).toContain('now talking with Sam W News')
  fromPhone('Hey Nora, how is it going?')
  await expect.poll(lastOnPhone).toContain('now talking with Nora L News')
  await expect(page.locator('.note.mine').last()).toContainText('Hey Nora, how is it going?')

  // A restart neither loses the phone nor sends anything twice.
  const before = onPhone().length
  await stopTower()
  await startTower()
  await page.reload()
  await expect(page.getByRole('button', { name: 'Signal: connected' })).toBeVisible(LIVE)
  expect(onPhone()).toHaveLength(before)

  await page.getByRole('button', { name: '+ New conversation' }).click()
  await page.getByRole('dialog').getByRole('button', { name: /^Signal/ }).click()
  await expect(page.getByText('Signal is in “Trip” now')).toBeVisible()
  await page.getByLabel('Name').fill('Phone')
  await page.getByRole('button', { name: 'Create conversation' }).click()
  const box = page.getByRole('form', { name: 'Write to your phone' }).getByLabel('Message')
  await box.fill('Buy milk')
  await box.press('Enter')
  await expect.poll(lastOnPhone).toBe('Buy milk')
  fromPhone('Done')
  await expect(page.locator('.chat').getByText('Done')).toBeVisible(LIVE)
  await shot('signal-5-alone')
})

test('starts empty on a new computer, and connects an agent that is already running there', async ({ page }) => {
  await stopTower()
  rmSync(join(root, 'data'), { recursive: true, force: true })
  writeFileSync(join(root, 'config.json'), JSON.stringify({ port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data') }))
  setAgents()
  await startTower()
  await page.goto(`http://localhost:${port}`)
  await expect(page.locator('.welcome')).toContainText('doesn’t see an open session yet')
  await expect(page.getByRole('region', { name: 'Teams and groups' })).toHaveCount(0)
  append('ever-news', 'nw', fx.userTurn('start', { sessionId: 'nw', cwd: repo('ever-news') }))
  setAgents(sam())
  await expect(page.getByRole('button', { name: 'Connect News work' })).toBeVisible({ timeout: 15_000 })
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'welcome.png') })
  await page.getByRole('button', { name: 'Connect News work' }).click()
  await page.getByRole('button', { name: 'Add to EverTower' }).click()
  await expect(page.getByRole('region', { name: 'People' }).getByRole('button', { name: /^Chat with/ })).toHaveCount(1)
  await expect(page.getByRole('heading', { name: 'Everything' })).toBeVisible()
})

test('shows where it looks for agents, and restarts to look in a folder that the user has chosen', async ({ page }) => {
  await stopTower()
  rmSync(join(root, 'data'), { recursive: true, force: true })
  mkdirSync(join(root, 'elsewhere/agent/sessions/--x--'), { recursive: true })
  const settings = join(root, 'config.json')
  writeFileSync(settings, JSON.stringify({ port, claudeDir: join(root, '.claude'), dataDir: join(root, 'data'), pi: { dir: join(root, 'nothing'), linkDir: join(root, 'pi'), people: [] } }))
  setAgents()
  tower = spawn(process.execPath, ['scripts/start.ts', settings], { env: { ...process.env, FAKE_SIGNAL_DIR: join(root, 'signal'), PATH: `${join(root, 'bin')}${delimiter}${process.env.PATH}` } })
  let output = ''
  tower.stdout!.on('data', (d: Buffer) => { output += d })
  tower.stderr!.on('data', (d: Buffer) => { output += d })
  await expect.poll(() => output, { timeout: 15_000 }).toContain('is running at')
  await page.goto(`http://localhost:${port}`)
  const pi = page.getByRole('listitem', { name: 'pi' })
  await expect(pi).toContainText('This folder doesn’t exist')
  await pi.getByRole('button', { name: 'Change the folder of pi' }).click()
  await expect(pi.getByRole('button', { name: 'Use this folder' })).toBeDisabled()
  await expect(pi.getByRole('button', { name: /elsewhere.*pi is here/ })).toBeVisible()
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'folders.png') })
  await pi.getByRole('button', { name: /elsewhere.*pi is here/ }).click()
  await pi.getByRole('button', { name: 'Use this folder' }).click()
  await expect(pi).toContainText('npm run setup', { timeout: 20_000 })
  await expect(pi).toContainText(`${basename(root)}/elsewhere`)
  expect(output.match(/is running at/g)).toHaveLength(2)
  if (process.env.SHOTS) await page.screenshot({ path: join(process.env.SHOTS, 'places.png') })
  await page.goto(`http://localhost:${port}/guide/index.html`)
  await page.getByRole('link', { name: 'EverTower', exact: true }).click()
  await expect(page.getByRole('heading', { name: 'Welcome to EverTower' })).toBeVisible()
})
