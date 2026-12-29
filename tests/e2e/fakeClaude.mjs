#!/usr/bin/env node
// Stands in for Claude Code: lists agents, and passes a message on like the real helper session does.
import { appendFileSync, readFileSync, writeFileSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { dirname, join } from 'node:path'

const file = join(dirname(process.argv[1]), 'agents.json')
/** `closed` sessions aren't listed, but can be continued. */
const { agents, closed = [] } = JSON.parse(readFileSync(file, 'utf8'))
const args = process.argv.slice(2)
const print = (record) => console.log(JSON.stringify(record))

if (args[0] === 'agents') {
  console.log(JSON.stringify(agents.map(({ transcript, ...a }) => a)))
} else if (args.includes('--system-prompt')) {
  // Writes a suggested reply.
  console.log(/colour/.test(readFileSync(0, 'utf8')) ? 'Use blue, as you suggest.' : '')
} else if (args[0] === 'stop') {
  writeFileSync(file, JSON.stringify({ agents: agents.map((a) => (a.id === args[1] ? { ...a, pid: undefined } : a)), closed }))
} else if (args.includes('--name') && args[0] === '--bg') {
  // Someone new, or a copy of a candidate with the whole role. The transcript begins with the first message.
  const sessionId = randomUUID()
  // macOS has two names for its temporary folder.
  const cwd = process.cwd().replace(/^\/private(?=\/var\/)/, '')
  const option = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
  const transcript = join(dirname(dirname(file)), '.claude/projects', cwd.replace(/[^a-zA-Z0-9]/g, '-'), `${sessionId}.jsonl`)
  const agent = { sessionId, id: sessionId.slice(0, 8), kind: 'background', name: option('--name'), pid: 1, status: 'idle', cwd, transcript, setting: option('--agent'), tools: option('--tools') }
  writeFileSync(file, JSON.stringify({ agents: [...agents, agent], closed }))
  console.log(`backgrounded · ${agent.id} · ${agent.name} (idle — send a prompt to start)`)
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
    if (agent.setting) appendFileSync(agent.transcript, `${JSON.stringify({ type: 'agent-setting', agentSetting: agent.setting, sessionId: agent.sessionId })}\n`)
    appendFileSync(agent.transcript, `${JSON.stringify(record)}\n`)
  }
}
