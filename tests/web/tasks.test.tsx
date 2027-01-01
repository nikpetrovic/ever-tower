// @vitest-environment jsdom
import { useState } from 'react'
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import type { Progress } from '../../src/shared/steps.ts'
import type { HoldUp } from '../../src/shared/holdUps.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { TaskRequest } from '../../src/shared/requests.ts'
import type { Item, Person, PersonState } from '../../src/shared/types.ts'
import { DirectoryContext } from '../../src/web/people.tsx'
import { TasksPage } from '../../src/web/TasksPage.tsx'
import { parsePlace, placeHash } from '../../src/web/usePage.ts'
import type { TasksPlace } from '../../src/web/usePage.ts'
import { item, reply } from '../items.ts'

const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'draft', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const people = ['ever-admin', 'ever-news'].map((repo): Person => ({ id: repo, repo, role: 'worker', name: repo, photo: '/x.jpg' }))
const part = (o: Partial<TaskRequest> = {}): TaskRequest => ({ id: 'r', name: 'Sports', after: [], missing: [], showFirst: false, decision: null, ...o })
const find = task('find', { repo: 'ever-admin', request: part({ showFirst: true }) })
const build = task('build', { request: part({ after: ['find'] }) })
const calls = vi.fn(async (_url: string, _init?: { method: string; body?: string }) => new Response(null, { status: 204 }))
const show = (tasks: Task[], holdUps: object = {}, progress: Record<string, Progress> = {}, first: TasksPlace = { project: 'ever-news' }, o: { items?: Item[]; states?: PersonState[]; people?: Person[] } = {}) => {
  const all = o.people ?? people
  function Page() {
    const [place, setPlace] = useState(first)
    return <DirectoryContext value={{ people: all, everyone: all, states: o.states ?? [], yourPhoto: null, openPerson: () => {} }}><TasksPage place={place} onPlace={setPlace} queue={{ tasks, holdUps: holdUps as Record<string, HoldUp>, progress }} projects={['ever-admin', 'ever-news']} people={all} workflows={[]} items={o.items ?? []} onSaved={async () => {}} onShow={shown} onMeet={met} /></DirectoryContext>
  }
  return render(<Page />)
}
const shown = vi.fn()
const met = vi.fn()
const lane = (name: string) => within(screen.getByRole('region', { name }))
const click = (name: string) => userEvent.click(screen.getByRole('button', { name }))
beforeEach(() => { calls.mockClear(); shown.mockClear(); met.mockClear(); vi.stubGlobal('fetch', calls) })
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

it('puts a draft into the queue with what it shows', async () => {
  show([task('a:0', { title: 'Export' })])
  await click('Put into the queue')
  const [url, init] = calls.mock.calls[0]!
  expect(url).toBe('/api/tasks/a%3A0/actions')
  expect(JSON.parse(init!.body!)).toEqual({ do: 'queue', seen: { repo: 'ever-news', title: 'Export', goal: 'G', notIncluded: '', doneWhen: '' } })
})
it('shows what needs the user first, and why the queue waits', () => {
  show([task('b', { status: 'waiting' }), task('a', { status: 'needsYou', report: 'May I merge?' })], { 'ever-news': { kind: 'task', text: 'Sam has another task.' } })
  expect(within(screen.getByRole('region', { name: 'The chosen task' })).getByText('May I merge?')).toBeTruthy()
  expect(screen.getByText('Waiting: Sam has another task.')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Do this next' })).toBeNull()
})
it('doesn’t queue a task of an unknown project, but lets the user choose one', async () => {
  show([task('a', { repo: 'nowhere' })], {}, {}, { project: 'nowhere' })
  expect(screen.queryByRole('button', { name: 'Put into the queue' })).toBeNull()
  await click('Edit')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Save' }).disabled).toBe(true)
})
it('writes a new task', async () => {
  show([], {}, {}, {})
  await click('New task')
  await userEvent.type(screen.getByLabelText('Title'), 'Export')
  await userEvent.type(screen.getByLabelText('What should be reached'), 'All orders')
  await click('Save')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ repo: 'ever-admin', title: 'Export', goal: 'All orders' })
})
it('says when something went wrong', async () => {
  calls.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'It has changed.' }), { status: 409 }))
  show([task('a')])
  await click('Put into the queue')
  expect((await screen.findByRole('alert')).textContent).toBe('It has changed.')
})
it('shows a request in its order, and starts all of it with one click', async () => {
  show([build, find], {}, {}, { request: 'r' })
  expect(screen.getAllByRole('heading', { level: 4 }).map((h) => h.textContent)).toEqual(['find', 'build'])
  expect(screen.queryByRole('button', { name: 'Put into the queue' })).toBeNull()
  await click('Start all')
  const [url, init] = calls.mock.calls[0]!
  expect(url).toBe('/api/requests/r/start')
  expect(JSON.parse(init!.body!).seen.map((t: Task) => t.id)).toEqual(['find', 'build'])
})
it('says why a request can’t start', () => {
  show([task('a', { request: part({ missing: ['x'] }) })], {}, {}, { request: 'r' })
  expect(screen.getByRole('status').textContent).toContain('“x”, which isn’t in this request')
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Start all' }).disabled).toBe(true)
})
const ended = '2026-12-31T10:00:00.000Z'
const result: Item = { ...item({ from: 'ever-admin' }), id: 'res', kind: 'closing', via: 'closing', sessionId: 's1', to: { type: 'you' }, forYou: null, text: 'Take A.', at: ended }
const adminRuns: PersonState[] = [{ personId: 'ever-admin', status: 'idle', sessions: ['admin'] }]
const showResult = (items: Item[] = [result], states = adminRuns) => show([{ ...find, status: 'done', report: 'Take A.', startedAt: '2026-12-31T09:00:00.000Z', endedAt: ended }, { ...build, status: 'waiting' }], {}, {}, { request: 'r' }, { items, states })
const decisionBox = () => screen.getByLabelText<HTMLTextAreaElement>('Your question or decision')
it('starts the next task only with the button that says so, and hands the decision over', async () => {
  showResult()
  expect(screen.getByText('Take A.')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Tasks of the request' })).getByText('“build” waits for your decision about “find”.')).toBeTruthy()
  expect(screen.getByText(/“build” begins/)).toBeTruthy()
  expect(screen.queryByRole('button', { name: /agree/i })).toBeNull()
  await userEvent.type(decisionBox(), 'B')
  await click('Start the next task with this decision')
  expect([calls.mock.calls[0]![0], JSON.parse(calls.mock.calls[0]![1]!.body!)]).toEqual(['/api/tasks/find/decision', { text: 'B', seen: 'Take A.', talk: [] }])
})
it('starts the next task without a word when the user has nothing to add', async () => {
  showResult()
  await click('Start the next task')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!).text).toBe('')
})
it('asks the worker about the result, and starts nothing', async () => {
  showResult()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Ask ever-admin' }).disabled).toBe(true)
  await userEvent.type(decisionBox(), 'Why not B?')
  await click('Ask ever-admin')
  expect(calls).toHaveBeenCalledTimes(1)
  expect(calls.mock.calls[0]![0]).toBe('/api/messages')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ to: [{ personId: 'ever-admin', session: 'admin' }], text: 'Why not B?', answers: 'res', audience: null })
  expect(await screen.findByText(/^Sent to ever-admin\. Nothing has started\./)).toBeTruthy()
  expect(decisionBox().value).toBe('')
})
it('only asks with Enter, and never starts a task with it', async () => {
  showResult()
  await userEvent.type(decisionBox(), '{Enter}')
  expect(calls).not.toHaveBeenCalled()
  await userEvent.type(decisionBox(), 'B{Shift>}{Enter}{/Shift}please')
  expect([decisionBox().value, calls.mock.calls.length]).toEqual(['B\nplease', 0])
  await userEvent.type(decisionBox(), '{Enter}')
  expect(calls.mock.calls.map((c) => c[0])).toEqual(['/api/messages'])
})
it('shows the questions about a result with their answers, and goes on from the last one', async () => {
  const asked: Item = { ...reply('ever-admin', 'Why not B?', { answers: 'res' }), id: 'm1', at: '2026-12-31T10:01:00.000Z' }
  const said: Item = { ...result, id: 'res2', text: 'B costs more.', at: '2026-12-31T10:02:00.000Z' }
  showResult([result, asked, said])
  const talk = within(screen.getByRole('region', { name: 'Your questions about the result' }))
  expect(talk.getAllByRole('listitem').map((l) => l.textContent)).toEqual([expect.stringMatching(/^You.*Why not B\?/), expect.stringMatching(/^ever-admin.*B costs more\./)])
  await userEvent.type(decisionBox(), 'How much?{Enter}')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!).answers).toBe('res2')
  await click('Start the next task')
  expect(JSON.parse(calls.mock.calls.at(-1)![1]!.body!).talk).toEqual(['m1', 'res2'])
})
it('shows that the worker is on the question, until the answer is there', () => {
  const asked: Item = { ...reply('ever-admin', 'Why not B?', { answers: 'res', state: 'read' }), id: 'm1', at: '2026-12-31T10:01:00.000Z' }
  const works: PersonState[] = [{ ...adminRuns[0]!, status: 'working' }]
  showResult([result, asked], works)
  expect(screen.getByText('ever-admin is working on your question.')).toBeTruthy()
  cleanup()
  showResult([result, asked, { ...result, id: 'res2', text: 'B costs more.', at: '2026-12-31T10:02:00.000Z' }], works)
  expect(screen.queryByText(/is working on/)).toBeNull()
  cleanup()
  showResult([result], works)
  expect(screen.queryByText(/is working on/)).toBeNull()
})
it('shows that the worker is on an answer in a task', () => {
  show([task('a', { startedAt: ago(9), status: 'working' })], {}, {}, { project: 'ever-news' }, { states: [{ ...running[0]!, status: 'working' }], items: [asks(), answered({ state: 'read' })] })
  expect(screen.getByText('ever-news is working on your answer.')).toBeTruthy()
})
it('says why the worker can’t be asked, and still lets the user decide', async () => {
  showResult([result], [])
  expect(screen.getByText('ever-admin isn’t running.')).toBeTruthy()
  await userEvent.type(decisionBox(), 'B{Enter}')
  expect(calls).not.toHaveBeenCalled()
  expect(screen.getByRole<HTMLButtonElement>('button', { name: 'Ask ever-admin' }).disabled).toBe(true)
  await click('Start the next task with this decision')
  expect(calls.mock.calls[0]![0]).toBe('/api/tasks/find/decision')
})
it('keeps the text when the question couldn’t be sent', async () => {
  calls.mockResolvedValueOnce(new Response(JSON.stringify({ message: 'No connection.' }), { status: 500 }))
  showResult()
  await userEvent.type(decisionBox(), 'Why?{Enter}')
  expect((await screen.findByRole('alert')).textContent).toBe('No connection.')
  expect(decisionBox().value).toBe('Why?')
})
const body = () => JSON.parse(calls.mock.calls.at(-1)![1]!.body!)
it('puts a task on hold, and back', async () => {
  show([task('a', { status: 'waiting' })])
  expect(screen.queryByRole('region', { name: 'On hold' })).toBeNull()
  await click('Put on hold')
  expect(body()).toEqual({ do: 'hold' })
  cleanup()
  show([task('a', { status: 'onHold' })])
  expect(within(screen.getByRole('region', { name: 'On hold' })).getByRole('button', { name: /^a/ })).toBeTruthy()
  await click('Put back into the queue')
  expect(body()).toMatchObject({ do: 'back', seen: { title: 'a' } })
  await click('Back to drafts')
  expect(body()).toEqual({ do: 'draft' })
})
it('says that a draft comes back as a draft', () => {
  show([task('a', { status: 'onHold', wasDraft: true })])
  expect(screen.getByRole('button', { name: 'Bring back as a draft' })).toBeTruthy()
  expect(screen.queryByRole('button', { name: /into the queue|Back to drafts/ })).toBeNull()
  cleanup()
  show([{ ...build, status: 'onHold', wasDraft: true }], {}, {}, { request: 'r' })
  expect(screen.getByRole('button', { name: 'Bring back as a draft' })).toBeTruthy()
})
it('puts a whole request on hold, which then asks for no decision', async () => {
  const result = { ...find, status: 'done' as const, endedAt: ago(5), report: 'Take A.' }
  show([result, { ...build, status: 'waiting' }], {}, {}, { request: 'r' })
  expect(screen.getByRole('button', { name: /^Start the next task/ })).toBeTruthy()
  await click('Put the request on hold')
  expect(calls.mock.calls.at(-1)![0]).toBe('/api/requests/r/hold')
  cleanup()
  show([result, { ...build, status: 'onHold' }], {}, {}, { request: 'r' })
  expect(screen.queryByRole('button', { name: /^Start the next task/ })).toBeNull()
  expect(screen.getByRole('button', { name: 'Sports On hold' })).toBeTruthy()
  await click('Put back into the queue')
  expect(calls.mock.calls.at(-1)![0]).toBe('/api/requests/r/start')
  expect(body()).toMatchObject({ from: 'onHold', seen: [{ id: 'build' }] })
})
it('leads from a task of a project to its request, and deletes the request', async () => {
  show([find, build])
  expect(screen.queryByRole('button', { name: 'Start all' })).toBeNull()
  await userEvent.click(within(screen.getByRole('region', { name: 'The chosen task' })).getByRole('button', { name: 'Sports' }))
  await click('Delete this request')
  expect(calls.mock.calls[0]).toMatchObject(['/api/requests/r', { method: 'DELETE' }])
})

const progress = (marks: string, added = 0): Progress => ({ at: '2026-12-31T10:00:00.000Z', added, steps: [...marks].map((c, i) => ({ text: `Step ${i + 1}`, mark: c === 'x' ? 'done' : c === '>' ? 'now' : 'open' })) })
const bar = (name: string) => screen.getByRole('progressbar', { name })
it('shows how far a task is, from its ticked steps', () => {
  show([task('a', { status: 'working', startedAt: '2026-12-31T09:00:00.000Z' })], {}, { a: progress('xx> ', 1) })
  expect(bar('Progress of “a”').getAttribute('aria-valuenow')).toBe('50')
  expect(screen.getByText('2 of 4 steps done')).toBeTruthy()
  expect(screen.getByText('Step 3').closest('li')!.getAttribute('aria-current')).toBe('step')
  expect(screen.getByText(/1 step was added since the start/)).toBeTruthy()
})
it('claims no percentage without steps, and no 100 before the task is done', () => {
  show([task('a', { status: 'working' })])
  expect(bar('Progress of “a”').hasAttribute('aria-valuenow')).toBe(false)
  expect(screen.getByText('ever-news hasn’t written down the steps yet.')).toBeTruthy()
  cleanup()
  show([task('a', { status: 'working' })], {}, { a: progress('xx') })
  expect(bar('Progress of “a”').getAttribute('aria-valuenow')).toBe('99')
  expect(screen.getByText('All steps done. ever-news still has to finish the task.')).toBeTruthy()
})
it('says that a task waits for the user instead of looking busy', () => {
  show([task('a', { status: 'needsYou', report: 'Please restart it.' })], {}, { a: progress('x>') })
  expect(screen.getByText('1 of 2 steps done. It waits for you.')).toBeTruthy()
  expect(bar('Progress of “a”').className).toContain('needsYou')
})
it('shows the tasks of a request in boxes', () => {
  show([{ ...find, status: 'working' }, { ...build, status: 'waiting' }, task('other')], {}, { find: progress('x>') }, { request: 'r' })
  const track = screen.getByRole('list', { name: 'Tasks in their order' })
  expect(within(track).getAllByRole('button').map((b) => b.querySelector('.pill')!.textContent)).toEqual(['In progress 50%', 'In the queue'])
  expect(screen.getByText(/0 of 2 tasks done/)).toBeTruthy()
})
it('shows every part of a draft before it is started', () => {
  const block = (text: string) => `\`\`\`task\n${text}\nproject: a\ntitle: b\ngoal: c\n\`\`\``
  show([task('a', { goal: block('Hidden one'), notIncluded: block('Hidden two'), doneWhen: '```steps\n[x] Fine\nHidden three\n```' })])
  for (const t of [/Hidden one/, /Hidden two/, /Hidden three/]) expect(screen.getByText(t)).toBeTruthy()
})

const news = people[1]!
const running: PersonState[] = [{ personId: 'ever-news', status: 'idle', sessions: ['news'], consoles: [{ name: 'news', status: 'idle', attachId: null, sessionId: 's1' }] }]
const ago = (min: number) => new Date(Date.now() - min * 60_000).toISOString()
const message = (id: string, from: string, to: string, min: number): Item => ({ ...item({ from, to }), id, at: ago(min), via: 'message', delivery: 'confirmed', text: `Text of ${id}` })

it('says in a closed lane what happens now, and opens it with a click', async () => {
  show([task('Export', { status: 'working', startedAt: ago(30) }), task('Later', { status: 'waiting' })], {}, { Export: progress('x>  ') }, {})
  const news = lane('ever-news')
  expect(news.getByText('1 of 4 steps done. Now: Step 2. Next task: Later')).toBeTruthy()
  expect(bar('In short: “Export”').getAttribute('aria-valuenow')).toBe('25')
  expect(lane('ever-admin').getByText('Free, nothing in the queue.')).toBeTruthy()
  await userEvent.click(news.getByRole('button', { name: /^ever-news/, expanded: false }))
  expect(within(screen.getByRole('region', { name: 'In the queue' })).getByText('Later')).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Participants' })).getByText('ever-news')).toBeTruthy()
  await userEvent.click(news.getByRole('button', { name: /^ever-news/, expanded: true }))
  expect(screen.queryByRole('region', { name: 'Participants' })).toBeNull()
})
it('shows in both lanes that a message has no answer yet, and leads to it', async () => {
  show([task('Export', { status: 'working', startedAt: ago(30) })], {}, {}, {}, { items: [message('m1', 'ever-news', 'ever-admin', 5)] })
  await userEvent.click(lane('ever-news').getByRole('button', { name: 'Asked ever-admin (ever-admin), 5 min ago' }))
  expect(shown).toHaveBeenCalledWith('m1')
  expect(lane('ever-admin').getByRole('button', { name: 'ever-news (ever-news) wrote 5 min ago, no answer yet' })).toBeTruthy()
})
it('names who covers a project among its participants, and the messages with those outside', () => {
  const henry: Person = { ...news, id: 'henry', name: 'Henry', role: 'coordinator', repo: 'coordination', covers: ['ever-news'] }
  show([], {}, {}, { project: 'ever-news' }, { people: [...people, henry], items: [message('m1', 'henry', 'ever-news', 9)] })
  expect(within(screen.getByRole('region', { name: 'Participants' })).getByText(/coordinator, for this project/)).toBeTruthy()
  expect(within(screen.getByRole('region', { name: 'Messages with agents outside' })).getByText('Text of m1')).toBeTruthy()
})
it('says which task in another project the queue waits for, and opens a task that needs the user', async () => {
  show([{ ...find, status: 'needsYou', report: 'Which one?' }, { ...build, status: 'waiting' }], {}, {}, { project: 'ever-news' })
  await userEvent.click(lane('ever-news').getByRole('button', { name: '“build” waits for “find” in ever-admin.' }))
  expect(within(screen.getByRole('region', { name: 'The chosen task' })).getByText('Which one?')).toBeTruthy()
  cleanup()
  show([{ ...find, status: 'needsYou', report: 'Which one?' }], {}, {}, {})
  await userEvent.click(lane('ever-admin').getByRole('button', { name: 'Needs you: find' }))
  expect(within(screen.getByRole('region', { name: 'The chosen task' })).getByText('Which one?')).toBeTruthy()
})
it('numbers the tasks of a request in their lanes, and fades the others', () => {
  const other = task('x', { repo: 'third' })
  show([find, build, other], {}, {}, { request: 'r' })
  expect(lane('ever-news').getByRole('button', { name: '2build' })).toBeTruthy()
  expect(screen.getByRole('region', { name: 'third' }).className).toContain('faded')
  expect(screen.getByRole('region', { name: 'ever-news' }).className).not.toContain('faded')
})
it('answers the worker from the task, and never twice', async () => {
  const asked: Item = { ...item({ from: 'ever-news', to: 'ever-news' }), id: 'q1', kind: 'closing', via: 'closing', sessionId: 's1', to: { type: 'you' }, forYou: 'open', chat: 'c1', text: 'Which?', at: ago(5) }
  show([task('a', { status: 'needsYou', report: 'Which?', startedAt: ago(9) })], {}, {}, { project: 'ever-news' }, { states: running, items: [asked] })
  await userEvent.type(screen.getByLabelText('Your answer to ever-news'), 'The first')
  await click('Send')
  expect(calls.mock.calls[0]![0]).toBe('/api/messages')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ to: [{ personId: 'ever-news', session: 'news' }], text: 'The first', answers: 'q1', chat: 'c1', audience: null })
  expect(await screen.findByText(/^Sent\./)).toBeTruthy()
  expect(within(screen.getByRole('group', { name: 'Your answer' })).getByText('The first')).toBeTruthy()
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
})
const asks = (text = 'Which?'): Item => ({ ...question('q1', text), sessionId: 's1', at: ago(5) })
const answered = (o: Partial<Item['outgoing'] & object> = {}): Item => ({ ...reply('ever-news', 'The first', { answers: 'q1', session: 'news', canEdit: true, ...o }), id: 'a1', at: ago(2) })
const showAnswered = (o: object, items: Item[]) => show([task('a', { startedAt: ago(9), status: 'working', ...o })], {}, {}, { project: 'ever-news' }, { states: running, items })
it('shows the answer in place of the text box, and only an approval is still missing', () => {
  showAnswered({}, [asks('May I merge it?'), answered()])
  const mine = within(screen.getByRole('group', { name: 'Your answer' }))
  expect(mine.getByText(/^You answered/)).toBeTruthy()
  expect(mine.getByText('The first')).toBeTruthy()
  expect(mine.getByText(/doesn’t count as your approval/).textContent).toContain('“news”')
  expect(screen.queryByRole('textbox')).toBeNull()
  cleanup()
  showAnswered({}, [asks(), answered()])
  expect(screen.queryByText(/doesn’t count as your approval/)).toBeNull()
})
it('edits the answer, which replaces the old one, or takes it back', async () => {
  showAnswered({}, [asks(), answered()])
  await click('Edit')
  const box = screen.getByLabelText<HTMLTextAreaElement>('Your answer to ever-news')
  expect([box.value, calls.mock.calls[0]]).toMatchObject(['The first', ['/api/messages/a1/edit', { method: 'PUT' }]])
  await userEvent.type(box, ' one{Enter}')
  expect(JSON.parse(calls.mock.calls[1]![1]!.body!)).toMatchObject({ text: 'The first one', answers: 'q1', replaces: 'a1' })
  cleanup()
  calls.mockClear()
  showAnswered({}, [asks(), answered()])
  await click('Edit')
  await click('Keep the old one')
  expect(calls.mock.calls.at(-1)).toMatchObject(['/api/messages/a1/edit', { method: 'DELETE' }])
  expect(screen.queryByRole('textbox')).toBeNull()
  await click('Take back')
  await click('Remove it')
  expect(calls.mock.calls.at(-1)).toMatchObject(['/api/messages/a1', { method: 'DELETE' }])
})
it('keeps what the user wrote during the task, also after the next reply and at the end', async () => {
  const wrote = (id: string, min: number, text: string, o: Partial<Item> = {}): Item => ({ ...reply('ever-news', text), id, at: ago(min), ...o })
  const items = [wrote('old', 20, 'Before it'), wrote('task-a-1', 9, 'The next task from the queue.'), wrote('m1', 8, 'First'), wrote('m2', 7, 'Second'), wrote('m3', 6, 'Third'), wrote('m4', 5.5, 'Fourth'), { ...asks('And now?'), at: ago(3) }]
  showAnswered({ status: 'needsYou', report: 'And now?', startedAt: ago(9.5) }, items)
  const list = () => within(screen.getByRole('region', { name: 'What you wrote' })).getAllByRole('listitem').map((l) => l.textContent)
  expect(list()).toMatchObject([expect.stringContaining('Second'), expect.stringContaining('Third'), expect.stringContaining('Fourth')])
  expect(screen.getByLabelText('Your answer to ever-news')).toBeTruthy()
  await click('Show all 4')
  expect(list()[0]).toContain('First')
  cleanup()
  show([task('a', { status: 'done', report: 'Ready.', startedAt: ago(9.5), endedAt: ago(5.8) })], {}, {}, { project: 'ever-news', task: 'a' }, { states: running, items })
  expect(list()).toHaveLength(3)
  expect(screen.queryByText('Fourth')).toBeNull()
})
it('gives the text box back when the answer wasn’t sent', () => {
  showAnswered({ status: 'needsYou', report: 'Which?' }, [asks(), answered({ state: 'failed', reason: 'No connection.' })])
  expect(screen.getByText(/Not sent\..*No connection/)).toBeTruthy()
  expect(screen.getByLabelText('Your answer to ever-news')).toBeTruthy()
})
it('says that the worker has paused, and lets the user write', async () => {
  showAnswered({ report: 'The review is running.' }, [{ ...asks('The review is running.'), forYou: null }])
  const chosen = within(screen.getByRole('region', { name: 'The chosen task' }))
  expect(chosen.getByText('Paused')).toBeTruthy()
  expect(chosen.getByText('The review is running.')).toBeTruthy()
  expect(chosen.queryByRole('textbox')).toBeNull()
  await click('Write to ever-news')
  await userEvent.type(screen.getByLabelText('Your message to ever-news'), 'How long?{Enter}')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ text: 'How long?', answers: null })
})
it('shows the answer to a question that holds the queue', () => {
  show([task('a', { status: 'waiting' })], { 'ever-news': { ...asking['ever-news'], questions: ['q1'], isAnswered: true } }, {}, { project: 'ever-news' }, { states: running, items: [asks('May I merge it?'), answered()] })
  const held = within(screen.getByRole('region', { name: 'What holds the queue' }))
  expect(held.getByText(/has your answer/)).toBeTruthy()
  expect(held.getByRole('group', { name: 'Your answer' })).toBeTruthy()
  expect(held.queryByRole('button', { name: 'Not needed' })).toBeNull()
})
it('offers no answer to a worker who isn’t there', () => {
  show([task('a', { status: 'needsYou', report: 'Which?' })])
  expect(screen.queryByRole('button', { name: 'Send' })).toBeNull()
  expect(screen.getByText('ever-news isn’t running.')).toBeTruthy()
})
it('keeps its place in the address', () => {
  for (const place of [{}, { project: 'a b&c' }, { project: 'x', task: 'm:0' }, { request: 'r:1' }]) expect(parsePlace(placeHash(place))).toEqual(place)
  expect(['', '#other', '#tasksx'].map(parsePlace)).toEqual([null, null, null])
})

const question = (id: string, text: string) => item({ id, kind: 'closing', via: 'closing', from: { type: 'person', personId: 'ever-news' }, to: { type: 'you' }, forYou: 'open', sessionId: 'aa', text })
const open: PersonState[] = [{ personId: 'ever-news', status: 'idle', sessions: ['sam'], consoles: [{ name: 'sam', status: 'idle', attachId: null, sessionId: 'aa' }] }]
const asking = { 'ever-news': { kind: 'asking', personId: 'ever-news', questions: ['q1', 'q2'], text: 'Sam is waiting for an answer from you.' } }

it('shows the questions that hold a queue, and puts one aside', async () => {
  show([task('a', { status: 'waiting' })], asking, {}, { project: 'ever-news' }, { items: [question('q1', 'Blue or green?'), question('q2', 'Shall I merge it?')], states: open })
  const held = within(screen.getByRole('region', { name: 'What holds the queue' }))
  expect(held.getByText(/2 questions for you/)).toBeTruthy()
  // Only the console can approve a merge.
  expect(held.getAllByRole('button', { name: 'Answer' })).toHaveLength(1)
  await userEvent.click(held.getAllByRole('button', { name: 'Not needed' })[0]!)
  expect(calls.mock.calls[0]).toMatchObject(['/api/items/q1/aside', { method: 'PUT' }])
})
it('answers exactly the question that was clicked', async () => {
  show([task('a', { status: 'waiting' })], asking, {}, { project: 'ever-news' }, { items: [question('q1', 'Blue or green?'), question('q2', 'Big or small?')], states: open })
  await userEvent.click(within(screen.getByRole('region', { name: 'What holds the queue' })).getAllByRole('button', { name: 'Answer' })[0]!)
  await userEvent.type(screen.getByLabelText(/^Your answer to/), 'Blue{Enter}')
  expect(JSON.parse(calls.mock.calls[0]![1]!.body!)).toMatchObject({ text: 'Blue', answers: 'q1' })
})
it('says at the top that questions hold the queue, and goes there', async () => {
  show([task('a', { status: 'waiting' })], asking, {}, {}, { items: [question('q1', 'Blue?'), question('q2', 'Big?')], states: open })
  const top = within(screen.getByRole('region', { name: 'Who is waiting' }))
  expect(top.getByText('Waits for you')).toBeTruthy()
  expect(top.getByText(/Has 2 questions for you/)).toBeTruthy()
  await userEvent.click(top.getByRole('button', { name: 'Answer' }))
  expect(screen.getByText('Blue?')).toBeTruthy()
})
it('goes to what a chain of tasks comes down to', async () => {
  show([find, { ...build, status: 'waiting' }], { 'ever-news': { kind: 'before', text: 'x', cause: { repo: 'ever-admin', task: 'find', text: '“find” is still a draft.' } } })
  expect(screen.getByText(/“find” is still a draft/)).toBeTruthy()
  await click('Go to the task')
  expect(lane('ever-admin').getByRole('button', { name: /^ever-admin/ }).getAttribute('aria-expanded')).toBe('true')
})
it('gives the command that opens a closed session', () => {
  show([task('a', { status: 'waiting' })], { 'ever-news': { kind: 'closed', personId: 'ever-news', text: 'Sam isn’t running.' } }, {}, { project: 'ever-news' }, { states: [{ personId: 'ever-news', status: 'offline', sessions: [], asleep: { sessionId: 'ab12', name: 'sam', lastUsed: '2026-12-30T10:00:00.000Z' } }] })
  expect(screen.getByText('claude --resume ab12')).toBeTruthy()
})
it('offers a candidate to a project without a worker', async () => {
  show([task('a', { status: 'waiting' })], { 'ever-news': { kind: 'none', text: 'ever-news has no worker yet.' } })
  await click('New candidate')
  expect(met).toHaveBeenCalled()
})
it('leads from the top to the task an agent depends on, and to an unanswered message', async () => {
  const scrolled = vi.fn()
  Element.prototype.scrollIntoView = scrolled
  const before = { ...find, status: 'working' as const, startedAt: ago(20) }
  show([before, { ...build, status: 'waiting' }], { 'ever-news': { kind: 'before', text: '“build” waits for “find” in ever-admin.' } }, {}, {}, { items: [message('m1', 'ever-admin', 'ever-news', 5)], states: [{ personId: 'ever-admin', status: 'idle', sessions: ['a'] }] })
  const top = within(screen.getByRole('region', { name: 'Who is waiting' }))
  expect(top.queryByText('Waits for you')).toBeNull()
  await userEvent.click(top.getByRole('button', { name: 'Show the message' }))
  expect(shown).toHaveBeenCalledWith('m1')
  scrolled.mockClear()
  await userEvent.click(top.getByRole('button', { name: 'Go to the task' }))
  const chosen = screen.getByRole('region', { name: 'The chosen task' })
  expect(within(chosen).getByRole('heading', { name: 'find' })).toBeTruthy()
  expect(scrolled.mock.contexts).toContain(chosen)
})
it('has no list when nobody waits', () => {
  show([task('a')])
  expect(screen.queryByRole('region', { name: 'Who is waiting' })).toBeNull()
})
