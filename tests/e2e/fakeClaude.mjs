#!/usr/bin/env node
// Stands in for Claude Code: lists agents, and passes a message on like the real helper session does.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const file = join(dirname(process.argv[1]), 'agents.json')
/** `closed` sessions aren't listed, but can be continued. */
const { agents, closed = [] } = JSON.parse(readFileSync(file, 'utf8'))
const args = process.argv.slice(2)
const print = (record) => console.log(JSON.stringify(record))

if (args[0] === 'agents') {
  console.log(JSON.stringify(agents.map(({ transcript, ...a }) => a)))
} else if (args[0] === 'respawn' || args[1] === '--resume') {
  const woken = [...agents, ...closed].find((a) => (args[0] === 'respawn' ? a.id === args[1] : a.sessionId === args[2]))
  const others = agents.filter((a) => a !== woken)
  writeFileSync(file, JSON.stringify({ agents: [...others, { ...woken, pid: 2, status: 'idle', kind: 'background', id: 'ab12cd34' }], closed: closed.filter((a) => a !== woken) }))
} else {
  const to = JSON.parse(/"to" set to ("(?:[^"\\]|\\.)*")/.exec(args.at(-1))[1])
  const message = /^===== BEGIN (\S+) =====\n([\s\S]*)\n===== END \1 =====$/.exec(readFileSync(0, 'utf8'))[2]
  const agent = agents.find((a) => a.name === to && a.pid)
  const msg_id = `m-${process.pid}`
  print({ type: 'assistant', message: { content: [{ type: 'tool_use', id: 't', name: 'SendMessage', input: { to, message } }] } })
  const result = agent ? { success: true, msg_id } : { success: false, message: `No agent named '${to}' is reachable.` }
  print({ type: 'user', message: { content: [{ type: 'tool_result', tool_use_id: 't', content: [{ type: 'text', text: JSON.stringify(result) }] }] } })
  if (agent) {
    const origin = { kind: 'peer', from: `uds:/tmp/cc-socks/${process.pid}.sock`, name: args[args.indexOf('--name') + 1], msg_id, body: message }
    const record = { uuid: msg_id, timestamp: new Date().toISOString(), sessionId: agent.sessionId, cwd: agent.cwd, type: 'user', origin, message: { role: 'user', content: message } }
    appendFileSync(agent.transcript, `${JSON.stringify(record)}\n`)
  }
}
