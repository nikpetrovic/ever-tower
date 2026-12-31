// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import type { TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { hasLane, laneSpan, moveLane, parseChoice, planLanes, toggleLane, toggleOthers, toOthers, withNewcomers } from '../../src/web/lanes.ts'
import { testConfig } from '../config.ts'
import { item, noteToYou, person, reply, towerState, update } from '../items.ts'

const outside = { type: 'outside' as const, name: 'T' }
const everyone = testConfig.people
const names = (p: { shown: { id: string }[]; rest: { id: string }[]; others: boolean }) => [p.shown.map((x) => x.id), p.rest.map((x) => x.id), p.others]

describe('laneSpan', () => {
  it('covers everyone who got a message to everyone', () => {
    const copies = ['admin-liaison', 'news-worker', 'max'].map((to) => item({ from: { type: 'you' }, to }))
    expect(laneSpan({ ...copies[0]!, copies }, all)).toEqual({ from: 1, to: 3, arrow: null })
    expect(hasLane({ ...copies[2]!, copies: [copies[2]!] }, all)).toBe(false)
  })
  const all = { ids: everyone.map((p) => p.id), others: false }
  const two = { ids: ['admin-liaison', 'news-liaison'], others: true }
  it('covers the lanes between sender and recipient', () => {
    expect(laneSpan(item({ from: 'news-worker', to: 'admin-worker' }), all)).toEqual({ from: 0, to: 3, arrow: 'left' })
    expect(laneSpan(item(), all)).toEqual({ from: 1, to: 2, arrow: 'right' })
  })
  it('keeps notes, updates and outside messages in one lane', () => {
    expect(laneSpan(noteToYou('admin-liaison'), all)).toEqual({ from: 1, to: 1, arrow: null })
    expect(laneSpan(update('news-worker', 'x'), all)).toEqual({ from: 3, to: 3, arrow: null })
    expect(laneSpan(item({ from: outside }), all)).toEqual({ from: 2, to: 2, arrow: null })
  })
  it('draws agents without a lane, and other projects, to and from "Others"', () => {
    expect(laneSpan(item({ from: 'admin-liaison', to: 'news-worker' }), two)).toEqual({ from: 0, to: 2, arrow: 'right' })
    expect(laneSpan(item({ from: 'admin-worker', to: 'news-liaison' }), two)).toEqual({ from: 1, to: 2, arrow: 'left' })
    expect(laneSpan(item({ from: outside }), two)).toEqual({ from: 1, to: 2, arrow: 'left' })
  })
  it('keeps what agents without a lane say to each other, their updates and notes inside "Others"', () => {
    const inOthers = { from: 2, to: 2, arrow: null }
    expect(laneSpan(item({ from: 'admin-worker', to: 'news-worker' }), two)).toEqual(inOthers)
    expect(laneSpan(update('news-worker', 'x'), two)).toEqual(inOthers)
    expect(laneSpan(noteToYou('admin-worker'), two)).toEqual(inOthers)
    expect(laneSpan(reply('news-worker'), two)).toEqual(inOthers)
  })
  it('without "Others" keeps a message in the lane of the one who has a lane, and hides the rest', () => {
    const off = { ...two, others: false }
    expect(laneSpan(item({ from: 'news-worker', to: 'news-liaison' }), off)).toEqual({ from: 1, to: 1, arrow: null })
    expect(hasLane(item({ from: 'news-worker', to: 'news-liaison' }), off)).toBe(true)
    expect(hasLane(item({ from: 'news-worker', to: 'admin-worker' }), off)).toBe(false)
    expect(hasLane(update('news-worker', 'x'), off)).toBe(false)
    expect(hasLane(update('news-worker', 'x'), two)).toBe(true)
  })
})

describe('choosing lanes', () => {
  it('starts with a lane for everyone', () => {
    expect(names(planLanes(everyone, null))).toEqual([everyone.map((p) => p.id), [], false])
  })
  it('turns "Others" on with the first agent that is removed, and respects it being turned off', () => {
    const one = toggleLane(everyone, null, 'admin-worker')
    expect(names(planLanes(everyone, one))).toEqual([['admin-liaison', 'news-liaison', 'news-worker'], ['admin-worker'], true])
    const off = toggleOthers(everyone, one)
    expect(planLanes(everyone, toggleLane(everyone, off, 'news-worker')).others).toBe(false)
  })
  it('moves an agent into "Others", and turns it on for that', () => {
    const off = { lanes: ['admin-worker', 'admin-liaison', 'news-liaison'], others: false }
    expect(names(planLanes(everyone, toOthers(everyone, off, 'admin-liaison')))).toEqual([['admin-worker', 'news-liaison'], ['admin-liaison', 'news-worker'], true])
    // Someone without a lane while "Others" is off.
    expect(planLanes(everyone, toOthers(everyone, off, 'news-worker')).others).toBe(true)
    const last = { lanes: ['news-liaison'], others: true }
    expect(toOthers(everyone, last, 'news-liaison')).toEqual(last)
  })
  it('opens "Others" with the offline agents, and leaves at least one lane', () => {
    expect(names(planLanes(everyone, toggleOthers(everyone, null, ['news-liaison'])))[1]).toEqual(['news-liaison'])
    expect(planLanes(everyone, toggleOthers(everyone, null, everyone.map((p) => p.id))).shown).toHaveLength(1)
    // Not when someone is there already.
    expect(names(planLanes(everyone, toggleOthers(everyone, { lanes: ['admin-worker', 'news-liaison'], others: false }, ['news-liaison'])))[0]).toEqual(['admin-worker', 'news-liaison'])
  })
  it('goes back to the start when everyone has a lane again', () => {
    expect(toggleLane(everyone, toggleLane(everyone, null, 'admin-worker'), 'admin-worker')).toBeNull()
  })
  it('never removes the last lane', () => {
    const last = { lanes: ['news-liaison'], others: true }
    expect(toggleLane(everyone, last, 'news-liaison')).toEqual(last)
  })
  it('puts an agent that was added later into "Others"', () => {
    const later = [...everyone, { ...everyone[0]!, id: 'new' }]
    expect(names(planLanes(later, { lanes: ['news-liaison'], others: true }))[1]).toContain('new')
  })
  it('copes with agents that no longer exist and with broken stored values', () => {
    expect(names(planLanes(everyone, { lanes: ['gone', 'news-liaison'], others: true }))[0]).toEqual(['news-liaison'])
    expect(names(planLanes(everyone, { lanes: ['gone'], others: true }))).toEqual([everyone.map((p) => p.id), [], false])
    for (const broken of ['', '{', '{"lanes":1}', '[]', 'null', '{"lanes":[1],"others":true}']) expect(parseChoice(broken)).toBeNull()
    expect(parseChoice('{"lanes":["a"],"others":true}')).toEqual({ lanes: ['a'], others: true })
  })
})

describe('the order of the lanes', () => {
  const ids = (choice: ReturnType<typeof moveLane>, people = everyone) => planLanes(people, choice).shown.map((p) => p.id)
  const moved = moveLane(everyone, null, 'news-worker', 0)
  it('moves a lane and keeps the others in order', () => {
    expect(ids(moved)).toEqual(['news-worker', 'admin-worker', 'admin-liaison', 'news-liaison'])
    expect(planLanes(everyone, moved).others).toBe(false)
  })
  it('stays inside the lanes, and moving back returns to the start', () => {
    expect(ids(moveLane(everyone, null, 'admin-worker', 9))).toEqual(['admin-liaison', 'news-liaison', 'news-worker', 'admin-worker'])
    expect(ids(moveLane(everyone, null, 'admin-worker', -1))).toEqual(everyone.map((p) => p.id))
    expect(moveLane(everyone, moved, 'news-worker', 3)).toBeNull()
  })
  it('keeps the order when a lane is removed and when "Others" is switched', () => {
    const two = toggleLane(everyone, toggleLane(everyone, moved, 'admin-worker'), 'admin-liaison')
    expect(ids(two)).toEqual(['news-worker', 'news-liaison'])
    expect(ids(toggleOthers(everyone, two))).toEqual(['news-worker', 'news-liaison'])
    expect(planLanes(everyone, moveLane(everyone, two, 'news-worker', 1)).others).toBe(true)
  })
  it('gives an agent added later a lane when everyone had one, whatever the order', () => {
    const later = [...everyone, { ...everyone[0]!, id: 'new' }]
    const stored = parseChoice(JSON.stringify(moved))
    expect(ids(stored, later)).toEqual(['news-worker', 'admin-worker', 'admin-liaison', 'news-liaison', 'new'])
    expect(planLanes(later, stored).rest).toEqual([])
  })
})

describe('the lanes on the page', () => {
  const show = (state: Partial<TowerState> = {}) => render(<Tower state={towerState(state)} connected reload={async () => {}} />)
  const click = (name: string | RegExp) => userEvent.click(screen.getByRole('button', { name }))
  const heads = () => [...document.querySelectorAll('.lane')].map((l) => l.querySelector('b')!.textContent)
  const rows = (name: string) => [...[...document.querySelectorAll('.lane')].find((l) => l.querySelector('b')!.textContent === name)!.querySelectorAll('.lane-row-text')].map((r) => r.textContent)
  const between = item({ from: 'admin-worker', to: 'news-worker', text: 'Between two' })
  beforeEach(() => { localStorage.clear(); localStorage.setItem('view', 'Lanes') })
  afterEach(cleanup)

  it('removes a lane with ×, shows its messages in "Others", and remembers it for this conversation only', async () => {
    const { unmount } = show({ items: [between, item({ text: 'Liaisons talk' })] })
    await click('Remove Alex W Admin from the lanes')
    await click('Remove Sam W News from the lanes')
    expect(heads()).toEqual(['Robin L Admin', 'Nora L News', 'Others (2)'])
    expect(screen.getAllByRole('article')).toHaveLength(2)
    expect(document.activeElement).toBe(screen.getByRole('button', { name: /^Choose lanes/ }))
    unmount()
    show()
    expect(heads()).toEqual(['Robin L Admin', 'Nora L News', 'Others (2)'])
    await click('Liaisons')
    expect(heads()).toEqual(['Robin L Admin', 'Nora L News'])
  })
  it('chooses lanes from a list', async () => {
    show()
    expect(screen.getByRole('button', { name: 'Choose lanes (4 of 4)' })).toBeTruthy()
    await click(/^Choose lanes/)
    const dialog = () => within(screen.getByRole('dialog', { name: 'Choose lanes' }))
    const place = (name: string, where: 'Own lane' | 'Others') => within(dialog().getByRole('group', { name })).getByRole<HTMLButtonElement>('button', { name: where })
    const others = () => dialog().getByRole<HTMLInputElement>('checkbox', { name: /Others/ })
    expect(others().checked).toBe(false)
    await userEvent.click(place('Alex W Admin', 'Others'))
    expect(others().checked).toBe(true)
    expect(place('Alex W Admin', 'Others').getAttribute('aria-pressed')).toBe('true')
    expect(place('Alex W Admin', 'Own lane').getAttribute('aria-pressed')).toBe('false')
    await userEvent.click(place('Robin L Admin', 'Others'))
    await userEvent.click(place('Sam W News', 'Own lane'))
    expect(place('Sam W News', 'Own lane').getAttribute('aria-pressed')).toBe('true')
    await userEvent.click(place('Sam W News', 'Others'))
    expect(place('Nora L News', 'Others').disabled).toBe(true)
    await click('Done')
    expect(heads()).toEqual(['Nora L News', 'Others (3)'])
    expect(screen.getByRole('button', { name: 'Choose lanes (1 of 4 + Others)' })).toBeTruthy()
  })
  it('opens the same choice from the top of "Others", but not from a photo or × there', async () => {
    show()
    await click('Remove Alex W Admin from the lanes')
    const choice = () => screen.queryByRole('dialog', { name: 'Choose lanes' })
    await click('Others (1)')
    expect(choice()).toBeTruthy()
    await click('Done')
    expect(choice()).toBeNull()
    const head = screen.getByRole('button', { name: 'Others (1)' }).closest<HTMLElement>('.lane')!
    // Anywhere on it, not only on the name.
    await userEvent.click(head.querySelector('small')!)
    expect(choice()).toBeTruthy()
    await click('Done')
    await userEvent.click(within(head).getByRole('button', { name: /Alex W Admin/ }))
    expect(choice()).toBeNull()
    await userEvent.click(within(head).getByRole('button', { name: 'Remove Others from the lanes' }))
    expect(choice()).toBeNull()
  })
  it('puts offline agents into "Others" when it is opened and nobody is there', async () => {
    const offline = (personId: string) => ({ personId, status: 'offline' as const, sessions: [] })
    show({ states: [offline('admin-liaison'), offline('news-liaison'), { personId: 'admin-worker', status: 'idle', sessions: ['A'] }, { personId: 'news-worker', status: 'idle', sessions: ['S'] }] })
    await click(/^Choose lanes/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Others/ }))
    await click('Done')
    expect(heads()).toEqual(['Alex W Admin', 'Sam W News', 'Others (2)'])
    expect(rows('Others (2)')).toEqual(['Others (2)', 'Offline', 'Robin L Admin, Nora L News'])
  })
  it('never shows "Others" without anyone, also when everyone is online', async () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, 2, 10, n)).toISOString()
    const items = ['news-liaison', 'admin-worker', 'admin-liaison', 'news-worker'].map((from, n) => update(from, `From ${from}`, at(n)))
    show({ items })
    await click(/^Choose lanes/)
    await userEvent.click(screen.getByRole('checkbox', { name: /Others/ }))
    await click('Done')
    // The one who has been quiet for the longest time.
    expect(heads()).toEqual(['Alex W Admin', 'Robin L Admin', 'Sam W News', 'Others (1)'])
    await click('Remove Others from the lanes')
    await click('Show Others')
    expect(heads()).toEqual(['Alex W Admin', 'Robin L Admin', 'Sam W News', 'Others (1)'])
  })
  it('repairs an empty "Others" that the browser remembers', () => {
    localStorage.setItem('lanes:everything', JSON.stringify({ lanes: everyone.map((p) => p.id), others: true }))
    show()
    expect(heads()).toHaveLength(4)
    expect(heads().at(-1)).toBe('Others (1)')
  })
  it('names everyone without a lane, and gives everyone one again', async () => {
    show()
    await click('Remove Robin L Admin from the lanes')
    await click('Remove Nora L News from the lanes')
    await click('Remove Others from the lanes')
    expect(screen.getByText(/Not shown: Robin L Admin, Nora L News\./)).toBeTruthy()
    await click('Give everyone a lane')
    expect(heads()).toEqual(everyone.map((p) => p.name))
    expect(screen.queryByText(/Not shown/)).toBeNull()
    expect(screen.queryByRole('button', { name: 'Give everyone a lane' })).toBeNull()
  })
  it('jumps to the latest message of "Others"', async () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, 2, 10, n)).toISOString()
    show({ items: [{ ...update('news-worker', 'Old one of Sam'), id: 'old', at: at(1) }, { ...update('admin-worker', 'New'), id: 'new', at: at(2) }] })
    await click('Remove Sam W News from the lanes')
    await click(/^Latest in Others/)
    expect(document.querySelector('main .target')?.textContent).toContain('Old one of Sam')
  })
  it('names everyone who is not in the conversation, and shows all of them with one click', async () => {
    localStorage.setItem('lanes:everything', JSON.stringify({ lanes: ['news-worker', 'admin-worker'], others: false }))
    show()
    await click('Worker updates')
    expect(heads()).toEqual(['Alex W Admin', 'Sam W News'])
    expect(screen.getByText(/Not in “Worker updates”: Robin L Admin, Nora L News\./)).toBeTruthy()
    await click(/^Choose lanes/)
    const dialog = within(screen.getByRole('dialog', { name: 'Choose lanes' }))
    expect(dialog.getByText(/Robin L Admin, Nora L News/)).toBeTruthy()
    await userEvent.click(dialog.getByRole('button', { name: 'Show everyone' }))
    expect(screen.getByRole('heading', { level: 1, name: 'Everything' })).toBeTruthy()
    // The order chosen there stays.
    expect(heads().slice(0, 2).toSorted()).toEqual(['Alex W Admin', 'Sam W News'])
    expect(heads().toSorted()).toEqual(everyone.map((p) => p.name).toSorted())
    expect(screen.queryByText(/^Not in/)).toBeNull()
  })
  it('shows everyone from the bar as well', async () => {
    show()
    await click('Liaisons')
    await click('Show everyone')
    expect(heads()).toEqual(everyone.map((p) => p.name))
  })
  it('says how many messages are hidden without "Others", and brings them back', async () => {
    show({ items: [between, update('admin-worker', 'Built'), item()] })
    await click('Remove Alex W Admin from the lanes')
    await click('Remove Sam W News from the lanes')
    await click('Remove Others from the lanes')
    expect(screen.getAllByRole('article')).toHaveLength(1)
    expect(screen.getByText(/2 messages are hidden/)).toBeTruthy()
    await click('Show Others')
    expect(screen.getAllByRole('article')).toHaveLength(3)
    expect(screen.queryByText(/hidden/)).toBeNull()
  })
  it('goes to the latest message of "Others" when that lane is opened again', async () => {
    const at = (n: number) => new Date(Date.UTC(2026, 0, 2, 10, n)).toISOString()
    const old = { ...update('news-worker', 'Old one of Sam'), id: 'old', at: at(1) }
    show({ items: [old, ...Array.from({ length: 5 }, (_, n) => ({ ...update('admin-worker', `New ${n}`), id: `n${n}`, at: at(n + 2) }))] })
    await click('Remove Sam W News from the lanes')
    const marked = () => document.querySelector('main .target')?.textContent
    expect(marked()).toBeUndefined()
    await click('Remove Others from the lanes')
    await click('Show Others')
    expect(marked()).toContain('Old one of Sam')
  })
  it('shows in the head of "Others" who works, how many there are, and keeps the three rows', async () => {
    const at = (personId: string, status: 'working' | 'idle') => ({ personId, status, sessions: ['S'], consoles: [{ name: 'S', status, attachId: null }] })
    show({ states: [at('admin-worker', 'working'), at('news-worker', 'idle')] })
    await click('Remove Alex W Admin from the lanes')
    expect(rows('Others (1)')).toEqual(['Others (1)', 'Working', 'Alex W Admin'])
    await click('Remove Sam W News from the lanes')
    await click('Remove Robin L Admin from the lanes')
    expect(rows('Others (3)')).toEqual(['Others (3)', 'Working', 'Alex W Admin, Sam W News, Robin L Admin'])
    expect(screen.queryByRole('button', { name: 'Remove Nora L News from the lanes' })).toBeNull()
  })
  it('moves a lane with the arrow keys, says where it is, and remembers it', async () => {
    const { unmount } = show()
    screen.getByRole('button', { name: 'Move Alex W Admin' }).focus()
    await userEvent.keyboard('{ArrowRight}')
    expect(heads()).toEqual(['Robin L Admin', 'Alex W Admin', 'Nora L News', 'Sam W News'])
    expect(screen.getByText('Alex W Admin is now lane 2 of 4')).toBeTruthy()
    expect(document.activeElement).toBe(screen.getByRole('button', { name: 'Move Alex W Admin' }))
    await userEvent.keyboard('{ArrowLeft}{ArrowLeft}')
    expect(heads()[0]).toBe('Alex W Admin')
    await userEvent.keyboard('{ArrowRight}')
    unmount()
    show()
    expect(heads()[1]).toBe('Alex W Admin')
  })
  it('keeps "Others" last and has nothing to move with a single lane', async () => {
    localStorage.setItem('lanes:everything', '{"lanes":["news-liaison","admin-liaison"],"others":true}')
    show()
    expect(heads()).toEqual(['Nora L News', 'Robin L Admin', 'Others (2)'])
    expect(screen.queryByRole('button', { name: /^Move Others/ })).toBeNull()
    await click('Remove Robin L Admin from the lanes')
    expect(screen.queryByRole('button', { name: /^Move/ })).toBeNull()
  })
  it('names the real people in "Others"', async () => {
    show({ items: [between, item({ from: person('news-liaison'), to: 'news-worker' })] })
    await click('Remove Sam W News from the lanes')
    expect(screen.getAllByRole('article').map((a) => a.querySelector('.who')!.textContent!.trim())).toEqual(['Alex W Admin to Sam W News', 'Nora L News to Sam W News'])
  })
})

describe('someone who is employed after the lanes were chosen', () => {
  const choice = { lanes: ['news-worker'], others: true }
  const henry = { ...everyone[0]!, id: 'henry', name: 'Henry C Admin', role: 'coordinator', agent: 'tower-coordinator' }
  const later = [...everyone, henry]
  it('gets a lane, and only once', () => {
    const known = everyone.map((p) => p.id)
    expect(withNewcomers(later, { ...choice, known })).toMatchObject({ lanes: ['news-worker', 'henry'], others: true })
    expect(withNewcomers(later, { ...choice, known: [...known, 'henry'] })).toEqual({ ...choice, known: [...known, 'henry'] })
  })
  it('gets one also when the choice is from before this was remembered', () => {
    expect(withNewcomers(later, choice)).toMatchObject({ lanes: ['news-worker', 'henry'] })
    expect(withNewcomers(everyone, choice)).toEqual(choice)
  })
  it('needs no “Others” when nobody is left for it, and changes nothing when no chosen lane is left', () => {
    const all = { lanes: everyone.map((p) => p.id), others: true }
    expect(withNewcomers(later, all)).toMatchObject({ others: false })
    expect(withNewcomers(later, { lanes: ['gone'], others: true })).toEqual({ lanes: ['gone'], others: true })
    expect(withNewcomers(later, null)).toBeNull()
  })
  it('stays away on the page once the user has removed the lane', async () => {
    localStorage.setItem('lanes:everything', JSON.stringify(choice))
    const state = towerState({ people: later })
    render(<Tower state={state} connected reload={async () => {}} />)
    await userEvent.click(screen.getByRole('button', { name: 'Lanes' }))
    await userEvent.click(screen.getByRole('button', { name: 'Remove Henry C Admin from the lanes' }))
    expect(screen.queryByRole('button', { name: 'Remove Henry C Admin from the lanes' })).toBeNull()
    cleanup()
    render(<Tower state={state} connected reload={async () => {}} />)
    expect(JSON.parse(localStorage.getItem('lanes:everything')!)).toMatchObject({ lanes: ['news-worker'], known: expect.arrayContaining(['henry']) })
    expect(screen.queryByRole('button', { name: 'Remove Henry C Admin from the lanes' })).toBeNull()
  })
})
