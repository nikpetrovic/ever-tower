// Stands in for an open pi session: runs the real add-on, and saves what it gets like pi does.
import { appendFileSync } from 'node:fs'
import addOn from '../../pi/ever-tower.ts'
import { answer, prompt } from '../piFixtures.ts'

const [file, cwd, sessionId] = process.argv.slice(2) as [string, string, string]
const entries: { type: string; customType: string; data: unknown }[] = []
let tools = ['read', 'bash']
let write: (to: string, text: string) => Promise<unknown> = async () => {}
const save = (line: string) => appendFileSync(file, `${line}\n`)
let busy = false
const context = { cwd, hasUI: false, isIdle: () => !busy, ui: { notify: () => {} }, sessionManager: { getSessionId: () => sessionId, getSessionName: () => process.argv[5] ?? 'Fix the logo', getEntries: () => entries } }

addOn({
  on: ((event: string, handler: (event: object, ctx: object) => void) => { if (event === 'session_start') handler({}, context) }) as Parameters<typeof addOn>[0]['on'],
  appendEntry: (customType, data) => { entries.push({ type: 'custom', customType, data }) },
  getAllTools: () => ['read', 'bash', 'edit', 'write', 'grep', 'find', 'ls', 'web_search', 'fetch_content'].map((name) => ({ name })),
  getActiveTools: () => tools,
  setActiveTools: (names) => { tools = names },
  registerTool: (tool) => { if (tool.name === 'send_message') write = (to, text) => tool.execute('1', { to, text }, undefined, null, context as never) },
  sendUserMessage: (text) => {
    busy = true
    save(prompt(text, new Date().toISOString()))
    // The user asks for something only a colleague knows.
    const ask = /Please ask (.+?): (.+)/.exec(text)
    if (ask) void write(ask[1]!, ask[2]!).catch((e: Error) => save(answer(`It failed: ${e.message}`, { at: new Date().toISOString() })))
    setTimeout(() => {
      busy = false
      save(answer('Merged. Anything else?', { at: new Date().toISOString() }))
    }, 3000)
  },
})
// The add-on alone doesn't keep a program running.
setInterval(() => {}, 1000)
