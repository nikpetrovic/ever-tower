// @vitest-environment jsdom
import { cleanup, render, screen, within } from '@testing-library/react'
import { userEvent } from '@testing-library/user-event'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MEN, WOMEN } from '../../src/shared/names.ts'
import { PORTRAITS } from '../../src/shared/portraits.ts'
import type { Lost, Person, PersonState, RunningAgent, SessionChoices, TowerState } from '../../src/shared/types.ts'
import { Tower } from '../../src/web/App.tsx'
import { hasLane, heirsOf, laneSpan } from '../../src/web/lanes.ts'
import { testConfig } from '../config.ts'
import { choicesFor, closing, item, noteToYou, towerState } from '../items.ts'

const AT = '2026-12-26T10:00:00.000Z'
const session: RunningAgent = { sessionId: 's1', name: 'Weather', project: 'ever-news', path: '/x/ever-news', status: 'idle' }
const base = { repo: 'ever-news', role: 'researcher', added: true as const }
const marina: Person = { ...base, id: 'm', name: 'Marina R News', photo: '/faces/emma.jpg' }
const former: Person = { ...marina, former: { by: 'c', name: 'Clara R News', at: AT } }
const clara: Person = { ...base, id: 'c', name: 'Clara R News', photo: '/faces/clara.jpg', tookOver: { from: 'm', name: 'Marina R News', at: AT } }
const lost: Lost = { id: 'm', name: 'Marina R News', role: 'researcher', isMan: false, obstacle: null }
const COMMAND = "cd '/x/ever-news' && claude --agent researcher"
const gone: PersonState = { personId: 'm', status: 'offline', sessions: [], lost: { reason: 'Marina R News can’t come back: the history of the last session is gone.', ways: [{ title: 'Let someone new take over', steps: [{ text: 'Run this.', command: COMMAND }] }] } }

let answer: SessionChoices
const fetched = vi.fn<(url: string, request?: RequestInit) => Promise<Response>>()
const show = (o: Partial<TowerState> = {}) => render(<Tower state={towerState(o)} connected reload={async () => {}} />)
const dialog = () => within(screen.getByRole('dialog', { name: 'Agent details' }))
const open = async (o: Partial<TowerState> = {}) => {
  show({ running: [session], people: [...testConfig.people, marina], usedPhotos: ['/faces/emma.jpg'], ...o })
  await userEvent.click(screen.getByRole('button', { name: '1 new agent' }))
}
const posted = () => fetched.mock.calls.filter(([url, r]) => url === '/api/people' && r?.method === 'POST').map(([, r]) => JSON.parse(String(r!.body)))
const photos = () => dialog().getAllByRole('radio', { name: /^[A-Z]/ }).map((r) => r.getAttribute('aria-label'))

beforeEach(() => {
  localStorage.clear()
  answer = choicesFor(session, {}, { successors: [lost] })
  fetched.mockReset().mockImplementation(async (url) => (url.startsWith('/api/sessions/') ? Response.json(answer) : url === '/api/photos' ? Response.json({ photo: '/photos/new.jpg' }, { status: 201 }) : new Response(null, { status: 204 })))
  vi.stubGlobal('fetch', fetched)
})
afterEach(() => { cleanup(); vi.unstubAllGlobals() })

describe('taking over from someone who can’t come back', () => {
  it('suggests it, with a woman’s photo nobody had and a name that fits', async () => {
    await open()
    expect((await dialog().findByLabelText<HTMLSelectElement>('Who is it?')).selectedOptions[0]!.textContent).toBe('Successor of Marina R News')
    expect(dialog().getByText(/Earlier messages stay Marina R News’s/)).toBeTruthy()
    expect(photos()).toEqual(['Clara', 'Julia', 'Laura', 'Sophie', 'Anna', 'Lucy', 'Mia'])
    expect(dialog().getByLabelText<HTMLInputElement>('Name').value).toBe('Clara R News')
    await userEvent.click(dialog().getByRole('button', { name: 'Take over from Marina R News' }))
    expect(posted()).toEqual([{ sessionId: 's1', name: 'Clara R News', photo: '/faces/clara.jpg', succeeds: 'm', isMan: false }])
  })
  it('suggests other names of the same gender, but never replaces a typed one', async () => {
    await open({ seed: 'one' })
    const name = await dialog().findByLabelText<HTMLInputElement>('Name')
    const first = name.value
    await userEvent.click(dialog().getByRole('button', { name: 'Suggest another name' }))
    expect(name.value).not.toBe(first)
    expect(WOMEN).toContain(name.value.split(' ')[0])
    const [, second] = dialog().getAllByRole<HTMLInputElement>('radio', { name: /^[A-Z]/ })
    await userEvent.click(second!)
    expect(name.value).toBe(`${second!.getAttribute('aria-label')} R News`)
    await userEvent.clear(name)
    await userEvent.type(name, 'Vera')
    await userEvent.click(dialog().getAllByRole('radio', { name: /^[A-Z]/ })[2]!)
    expect(name.value).toBe('Vera')
  })
  it('takes an own photo while there are others, and suggests a name for it', async () => {
    answer = choicesFor(session, {}, {})
    await open({ seed: 'one' })
    await userEvent.upload(await dialog().findByLabelText('Use your own photo'), new File(['x'], 'x.jpg', { type: 'image/jpeg' }))
    await dialog().findByAltText('The new photo')
    // A worker has a technical role.
    expect(dialog().queryByRole('button', { name: 'Suggest a woman’s name' })).toBeNull()
    await userEvent.click(dialog().getByRole('button', { name: 'Suggest a man’s name' }))
    expect(MEN).toContain(dialog().getByLabelText<HTMLInputElement>('Name').value.split(' ')[0])
    await userEvent.click(dialog().getByRole('button', { name: 'Add to EverTower' }))
    expect(posted()[0]).toMatchObject({ photo: '/photos/new.jpg' })
  })
  it('can still be someone new', async () => {
    await open()
    await userEvent.selectOptions(await dialog().findByLabelText('Who is it?'), 'Someone new')
    expect(dialog().getByLabelText('Role')).toBeTruthy()
    await userEvent.click(dialog().getByRole('button', { name: 'Add to EverTower' }))
    expect(posted()[0]).toMatchObject({ role: 'worker' })
    expect(posted()[0]).not.toHaveProperty('succeeds')
  })
  it('asks for the gender when the photo doesn’t tell', async () => {
    answer = choicesFor(session, {}, { successors: [{ ...lost, isMan: null }] })
    await open()
    const add = await dialog().findByRole<HTMLButtonElement>('button', { name: 'Take over from Marina R News' })
    expect(add.disabled).toBe(true)
    await userEvent.click(dialog().getByLabelText('a woman'))
    expect(photos()).not.toContain('Leo')
    await userEvent.click(add)
    expect(posted()[0]).toMatchObject({ isMan: false, photo: '/faces/clara.jpg' })
  })
  it('asks for a new photo when every fitting one is used', async () => {
    await open({ usedPhotos: PORTRAITS.map((p) => p.photo) })
    const add = await dialog().findByRole<HTMLButtonElement>('button', { name: 'Take over from Marina R News' })
    expect(dialog().getByText(/none is used twice/)).toBeTruthy()
    await userEvent.type(dialog().getByLabelText('Name'), 'Vera R News')
    expect(add.disabled).toBe(true)
    await userEvent.upload(dialog().getByLabelText('Use your own photo'), new File(['x'], 'vera.jpg', { type: 'image/jpeg' }))
    await dialog().findByAltText('The new photo')
    await userEvent.click(add)
    expect(posted()[0]).toMatchObject({ name: 'Vera R News', photo: '/photos/new.jpg' })
  })
  it('someone new can bring a photo when only the one of a removed person is left', async () => {
    answer = choicesFor(session, {}, { before: { name: 'Leo W News', photo: '/faces/leo.jpg', isTheirs: false } })
    await open({ people: testConfig.people, usedPhotos: PORTRAITS.map((p) => p.photo) })
    const add = await dialog().findByRole<HTMLButtonElement>('button', { name: 'Add to EverTower' })
    expect(dialog().getByRole<HTMLInputElement>('radio', { name: 'Leo W News' }).checked).toBe(false)
    await userEvent.type(dialog().getByLabelText('Name'), 'Otto W News')
    expect(add.disabled).toBe(true)
    await userEvent.upload(dialog().getByLabelText('Use your own photo'), new File(['x'], 'otto.jpg', { type: 'image/jpeg' }))
    await dialog().findByAltText('The new photo')
    await userEvent.click(add)
    expect(posted()[0]).toMatchObject({ name: 'Otto W News', photo: '/photos/new.jpg' })
  })
  it('offers someone who was removed their own photo, and only them', async () => {
    answer = choicesFor(session, {}, { before: { name: 'Marina R News', photo: '/faces/emma.jpg', isTheirs: false } })
    await open({ people: testConfig.people })
    await userEvent.selectOptions(await dialog().findByLabelText('Role'), 'researcher')
    expect(dialog().getByText(/Choose it only if this is Marina R News again/)).toBeTruthy()
    expect(dialog().getByLabelText<HTMLInputElement>('Name').value).toBe('Leo R News')
    await userEvent.click(dialog().getByRole('radio', { name: 'Marina R News' }))
    expect(dialog().getByLabelText<HTMLInputElement>('Name').value).toBe('Marina R News')
  })
})

describe('on the page', () => {
  const people = [...testConfig.people, former, clara]
  it('someone lost is marked, and the profile says how to go on', async () => {
    show({ people: [...testConfig.people, marina], states: [gone] })
    const entry = screen.getByRole('button', { name: /Marina R News.*Can’t come back/ })
    await userEvent.click(entry)
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
    expect(profile.getByText(gone.lost!.reason)).toBeTruthy()
    expect(profile.getByText(COMMAND)).toBeTruthy()
  })
  it('the new person is marked, and the old one is out of the menu but not out of the messages', async () => {
    show({ people, items: [item({ from: 'm', to: 'news-worker', text: 'Old news' })], conversations: [...towerState().conversations, { id: 'x', name: 'Weather', members: ['m', 'c'], updates: 'none' }] })
    const menu = within(screen.getByRole('region', { name: 'People' }))
    expect(menu.getByRole('button', { name: /Clara R News.*Reincarnated/ })).toBeTruthy()
    expect(menu.queryByRole('button', { name: /Marina/ })).toBeNull()
    await userEvent.click(within(screen.getByRole('main')).getByRole('button', { name: 'Open profile of Marina R News' }))
    const profile = within(screen.getByRole('complementary', { name: 'Profile of Marina R News' }))
    expect(profile.getByText(/Clara R News took over on 26 December 2026/)).toBeTruthy()
    for (const name of ['Edit profile', 'Remove from EverTower']) expect(profile.queryByRole('button', { name })).toBeNull()
    await userEvent.click(menu.getByRole('button', { name: /Clara/ }))
    expect(screen.getByText(/Took over from Marina R News on 26 December 2026/)).toBeTruthy()
    // Only the new one gets what is written in their conversation.
    await userEvent.click(screen.getByRole('button', { name: 'Weather' }))
    expect(screen.getByPlaceholderText(/^Write to Clara R News\./)).toBeTruthy()
  })
  it('a note of the old person says who works there now, and can’t be answered', () => {
    show({ people, items: [{ ...noteToYou('m', 'Which colour?'), forYou: 'open' }, closing('m', 'Done')] })
    const panel = within(screen.getByRole('complementary', { name: 'To you' }))
    expect(panel.getByText(/Clara R News does this work now, but hasn’t read this message/)).toBeTruthy()
    expect(panel.queryByRole('button', { name: 'Answer' })).toBeNull()
    expect(panel.getByRole('button', { name: 'Not needed' })).toBeTruthy()
  })
  it('messages of the old person are in the lane of the new one', () => {
    const third: Person = { ...clara, id: 'j', tookOver: { from: 'c', name: clara.name, at: AT } }
    const heirs = heirsOf([former, { ...clara, former: { by: 'j', name: 'Julia', at: AT } }, third])
    const order = { ids: ['news-worker', 'j'], others: false, heirs }
    const old = item({ from: 'm', to: 'news-worker' })
    expect([hasLane(old, order), laneSpan(old, order)]).toEqual([true, { from: 0, to: 1, arrow: 'left' }])
  })
})
