import { describe, expect, it } from 'vitest'
import type { HoldUp } from '../../src/shared/holdUps.ts'
import type { TaskRequest } from '../../src/shared/requests.ts'
import type { Task } from '../../src/shared/tasks.ts'
import type { Person, PersonState } from '../../src/shared/types.ts'
import { waitsOf } from '../../src/shared/waits.ts'
import { item, reply } from '../items.ts'

const NOW = Date.parse('2027-01-01T12:00:00.000Z')
const person = (id: string, repo: string, o: Partial<Person> = {}): Person => ({ id, repo, role: 'worker', name: id, photo: '/x.jpg', ...o })
const [sam, alex] = [person('sam', 'ever-news'), person('alex', 'ever-admin')]
const part = (after: string[] = [], o: Partial<TaskRequest> = {}): TaskRequest => ({ id: 'r', name: 'Sports', after, missing: [], showFirst: false, decision: null, ...o })
const task = (id: string, o: Partial<Task> = {}): Task => ({ id, repo: 'ever-news', title: id, goal: 'G', notIncluded: '', doneWhen: '', status: 'waiting', position: 1, at: '2026-12-30T10:00:00.000Z', author: null, workflow: null, startedAt: null, endedAt: null, report: null, ...o })
const message = (id: string, from: string, to: string, at = '2027-01-01T11:55:00.000Z') => item({ id, at, via: 'message', from: { type: 'person', personId: from }, to: { type: 'person', personId: to } })
const question = (id: string, from: string, at = '2027-01-01T11:00:00.000Z') => item({ id, at, kind: 'closing', forYou: 'open', from: { type: 'person', personId: from }, to: { type: 'you' } })
const find = (o: Partial<Parameters<typeof waitsOf>[0]>) => waitsOf({ tasks: [], holdUps: {}, people: [sam, alex], states: [], items: [], now: NOW, ...o })
const hold = (o: Partial<HoldUp> & Pick<HoldUp, 'kind' | 'text'>) => ({ 'ever-news': { personId: 'sam', ...o } })

describe('who waits for what', () => {
  it('leads to the task that has to be done before, not to the waiting one', () => {
    const tasks = [task('contract', { repo: 'ever-admin', status: 'working' }), task('build', { request: part(['contract']) })]
    expect(find({ tasks, holdUps: hold({ kind: 'before', text: '“build” waits for “contract” in ever-admin.' }) })).toEqual([
      { person: sam, project: 'ever-news', isForUser: false, text: '“build” waits for “contract” in ever-admin. It is in progress now.', button: 'Go to the task', target: { project: 'ever-admin', task: 'contract' } },
    ])
  })
  it('leads to where the chain begins, when the user can do something there', () => {
    const tasks = [task('study', { repo: 'ever-admin', status: 'draft' }), task('contract', { repo: 'ever-admin', request: part(['study']) }), task('build', { request: part(['contract']) })]
    const [wait] = find({ tasks, holdUps: hold({ kind: 'before', text: '“build” waits for “contract” in ever-admin.', cause: { repo: 'ever-admin', task: 'study', text: '“study” is still a draft.' } }) })
    expect(wait).toMatchObject({ isForUser: true, text: '“build” waits for “contract” in ever-admin. “study” is still a draft.', target: { project: 'ever-admin', task: 'study' } })
  })
  it('leads to the result the user has to decide about', () => {
    const tasks = [task('study', { repo: 'ever-admin', status: 'done', request: part([], { showFirst: true }) }), task('build', { request: part(['study']) })]
    expect(find({ tasks, holdUps: hold({ kind: 'decision', text: '“build” waits for your decision about “study”.' }) })).toMatchObject([{ isForUser: true, button: 'Decide', target: { project: 'ever-admin', task: 'study' } }])
  })
  it('doesn’t wait for the user once they have answered', () => {
    const items = [question('q1', 'sam'), { ...reply('sam', 'Yes', { answers: 'q1' }), at: '2027-01-01T11:30:00.000Z' }]
    expect(find({ items })).toEqual([])
    expect(find({ items, tasks: [task('build')], holdUps: hold({ kind: 'asking', text: 'T', questions: ['q1'], isAnswered: true }) }))
      .toMatchObject([{ isForUser: false, text: 'Has your answer and still has to go on from there. “build” starts after that.' }])
    const both = [...items, question('q2', 'sam', '2027-01-01T11:40:00.000Z')]
    expect(find({ items: both, tasks: [task('build')], holdUps: hold({ kind: 'asking', text: 'T', questions: ['q1', 'q2'] }) })).toMatchObject([{ isForUser: true, text: 'Has a question for you. “build” starts after that.' }])
  })
  it('says when someone has paused without a question', () => {
    expect(find({ tasks: [task('now', { status: 'working', startedAt: '2027-01-01T11:00:00.000Z', report: 'The review is running.' })], states: [{ personId: 'sam', status: 'idle', sessions: ['s'] }] }))
      .toMatchObject([{ isForUser: false, text: 'Paused “now” without a question for you.', button: 'Go to the task', target: { project: 'ever-news', task: 'now' } }])
  })
  it('names what the user can do about a queue that stands still', () => {
    const tasks = [task('build')]
    expect(find({ tasks, holdUps: hold({ kind: 'asking', text: 'sam is waiting for an answer from you.', questions: ['q1', 'q2'] }), items: [question('q1', 'sam'), question('q2', 'sam')] }))
      .toMatchObject([{ isForUser: true, text: 'Has 2 questions for you. “build” starts after that.', button: 'Answer', target: { project: 'ever-news' } }])
    expect(find({ tasks, holdUps: hold({ kind: 'sessions', text: 'sam has several open sessions. Close all but one.' }) }))
      .toMatchObject([{ isForUser: true, text: 'sam has several open sessions. Close all but one. “build” starts after that.', button: 'Choose which one stays', target: { sessionsOf: 'sam' } }])
    expect(find({ tasks, people: [alex], holdUps: { 'ever-news': { kind: 'none', text: 'ever-news has no worker yet.' } } })).toMatchObject([{ person: null, project: 'ever-news', isForUser: true }])
  })
  it('names every reason of a queue at once', () => {
    const more: HoldUp[] = [{ kind: 'asking', text: 'sam is waiting for an answer from you.', questions: ['q1'] }]
    expect(find({ tasks: [task('build')], holdUps: hold({ kind: 'sessions', text: 'sam has several open sessions. Close all but one.', more }) }))
      .toMatchObject([{ text: 'sam has several open sessions. Close all but one. Has a question for you. “build” starts after that.', button: 'Choose which one stays', target: { sessionsOf: 'sam' } }])
  })
  it('says what is missing, in a queue, in a task, and without any task', () => {
    const text = 'Built.\n\n```needed\nwhat: The server key\nsteps:\n1. Open the file\n```'
    const items = [{ ...question('q1', 'sam'), text }]
    expect(find({ items })).toMatchObject([{ text: 'Needs something only you can provide: The server key.', button: 'See what to do', isMissing: true, target: { item: 'q1' } }])
    expect(find({ items, tasks: [task('build')], holdUps: hold({ kind: 'asking', text: 'T', questions: ['q1'] }) }))
      .toMatchObject([{ text: 'Needs something only you can provide: The server key. “build” starts after that.', button: 'See what to do', isMissing: true }])
    expect(find({ items, tasks: [task('now', { status: 'needsYou', startedAt: '2027-01-01T11:00:00.000Z', report: text })] }))
      .toMatchObject([{ text: 'Can’t go on with “now”. Needs something only you can provide: The server key.', button: 'See what to do', isMissing: true }])
  })
  it('shows a task that needs the user, and nobody who is simply at work', () => {
    const tasks = [task('now', { status: 'working', startedAt: '2027-01-01T11:00:00.000Z' }), task('next')]
    expect(find({ tasks, holdUps: hold({ kind: 'task', text: 'sam has another task.' }) })).toEqual([])
    expect(find({ tasks, holdUps: hold({ kind: 'busy', text: 'sam is still busy.' }) })).toEqual([])
    expect(find({ tasks: [task('now', { status: 'needsYou', startedAt: '2027-01-01T11:00:00.000Z' })], items: [question('q', 'sam')] }))
      .toMatchObject([{ isForUser: true, text: 'Needs you to go on with “now”.', button: 'Go to the task', target: { project: 'ever-news', task: 'now' } }])
  })
  it('shows an unanswered message of a task under way, unless its author is working', () => {
    const tasks = [task('now', { status: 'working', startedAt: '2027-01-01T11:00:00.000Z' })]
    const items = [message('m', 'sam', 'alex')]
    const state = (status: PersonState['status']): PersonState[] => [{ personId: 'sam', status, sessions: ['s'] }]
    expect(find({ tasks, items, states: state('idle') })).toMatchObject([{ person: sam, isForUser: false, text: 'Asked alex 5 min ago, no answer yet.', button: 'Show the message', target: { item: 'm' } }])
    expect(find({ tasks, items, states: state('working') })).toEqual([])
    expect(find({ tasks, items: [...items, message('back', 'alex', 'sam', '2027-01-01T11:58:00.000Z')], states: state('idle') })).toEqual([])
    expect(find({ items, states: state('idle') })).toEqual([])
  })
  it('shows a question of someone without a task, the oldest first, and what waits for the user at the top', () => {
    const tasks = [task('contract', { repo: 'ever-admin', status: 'working' }), task('build', { request: part(['contract']) })]
    const waits = find({ tasks, holdUps: hold({ kind: 'before', text: 'B.' }), items: [question('new', 'alex'), question('old', 'alex', '2026-12-31T11:00:00.000Z')] })
    expect(waits.map((w) => [w.person?.id, w.text, w.target])).toEqual([['alex', 'Has 2 questions for you.', { item: 'old' }], ['sam', 'B. It is in progress now.', { project: 'ever-admin', task: 'contract' }]])
    expect(find({ people: [{ ...alex, former: { by: 'x', name: 'x', at: '' } }, { ...sam, candidate: true }], items: [question('a', 'alex'), question('b', 'sam')] })).toEqual([])
  })
})
