import { describe, expect, it } from 'vitest'
import { gather, sentText } from '../../src/shared/broadcast.ts'
import { item, reply } from '../items.ts'

describe('messages to everyone', () => {
  const copy = (to: string, o = {}) => ({ ...reply(to, 'Hi', { audience: 'all', ...o }), id: `a:${to}` })
  it('begin with a line that says who has to reply', () => {
    const line = (audience?: 'all' | 'affected', urgent = false) => sentText({ text: 'Hi', urgent, audience }).split('\n')
    expect(line()).toEqual(['Hi'])
    expect(line('all')).toEqual(['TO EVERYONE: please reply, even if this changes nothing for you.', 'Hi'])
    expect(line('affected')).toEqual(['TO EVERYONE: reply only if this affects your work. Otherwise carry on and don’t reply.', 'Hi'])
    expect(line('all', true)[0]).toBe('URGENT')
  })
  it('are gathered for several tagged agents only when asked, and never for one', () => {
    const tagged = ['news-liaison', 'news-worker'].map((to) => ({ ...reply(to, 'Hi'), id: `b:${to}` }))
    const single = { ...reply('news-worker', 'Hi'), id: 'c:news-worker' }
    expect(gather([...tagged, single]).map((i) => i.id)).toEqual(['b:news-liaison', 'b:news-worker', 'c:news-worker'])
    const shown = gather([...tagged, single], { tagged: true })
    expect(shown.map((i) => [i.id, i.copies?.length])).toEqual([['b', 2], ['c:news-worker', undefined]])
  })
  it('are one message with its copies, in the place of the first', () => {
    const [one, two, three] = [item({ text: 'One' }), item({ text: 'Two' }), reply('news-worker', 'Three')]
    const shown = gather([one, copy('news-liaison'), two, copy('news-worker'), three])
    expect(shown.map((i) => i.id)).toEqual([one.id, 'a', two.id, three.id])
    expect(shown[1]!.copies!.map((c) => c.id)).toEqual(['a:news-liaison', 'a:news-worker'])
  })
})
