import { expect, it, vi } from 'vitest'
import { createClaudeMail } from '../../src/server/claudeMail.ts'
import type { PiSession } from '../../src/server/piLink.ts'

const session = (sessionId: string, parent?: number): PiSession => ({ sessionId, cwd: '/x', name: null, busy: false, takesRoles: false, tools: [], role: null, letters: [], ...(parent && { parent }) })
const agents = JSON.stringify([{ sessionId: 'new', pid: 7 }, { sessionId: 'closed', pid: null }, { pid: 8 }])
const mail = (list: PiSession[], listAgents = async () => agents) => {
  const answer = vi.fn(async () => true)
  const take = vi.fn()
  return { answer, take, ...createClaudeMail({ link: { list: async () => list, answer }, listAgents, take: (s) => take(s.map((x) => x.sessionId)) }) }
}

it('knows a resumed session by its process, and answers it under the ID it was started with', async () => {
  const m = mail([session('old', 7), session('same', 9), session('older tool')])
  expect(await m.look()).toBe(agents)
  expect(m.take).toHaveBeenCalledWith(['new', 'same', 'older tool'])
  await m.reply('new', 'l1', { ok: true, text: 'Sent.' })
  await m.reply('same', 'l2', { ok: true, text: 'Sent.' })
  expect(m.answer.mock.calls).toEqual([['old', 'l1', { ok: true, text: 'Sent.' }], ['same', 'l2', { ok: true, text: 'Sent.' }]])
})
it('still takes the messages when Claude Code doesn’t answer or says something odd', async () => {
  const silent = mail([session('a', 7)], async () => { throw new Error('gone') })
  await expect(silent.look()).rejects.toThrow('gone')
  expect(silent.take).toHaveBeenCalledWith(['a'])
  const odd = mail([session('a', 7)], async () => 'nothing')
  expect(await odd.look()).toBe('nothing')
  expect(odd.take).toHaveBeenCalledWith(['a'])
})
