// Stands in for an open Copilot session: runs the real add-on, and saves what it gets like Copilot does.
import { appendFileSync } from 'node:fs'
import { registerHooks } from 'node:module'
import { answer, prompt } from '../copilotFixtures.ts'

const [file, cwd, sessionId, name, /** As JSON: its role, and the tools it has now. */ facts = '{"agent":null,"tools":null}'] = process.argv.slice(2)
const { agent, tools } = JSON.parse(facts)
let isWorking = false
const save = (line) => appendFileSync(file, `${line}\n`)
globalThis.copilot = {
  sessionId,
  on: () => {},
  log: () => {},
  send: async ({ prompt: text, clientTurnId }) => {
    isWorking = true
    save(prompt(text, { at: new Date().toISOString(), clientTurnId }))
    setTimeout(() => {
      isWorking = false
      save(answer('The logo is **done**.', { at: new Date().toISOString() }))
    }, 3000)
  },
  rpc: {
    metadata: { activity: async () => ({ hasActiveWork: isWorking }), snapshot: async () => ({ workingDirectory: cwd }) },
    name: { get: async () => ({ name }) },
    agent: { getCurrent: async () => ({ agent }) },
    tools: { getCurrentMetadata: async () => ({ tools: tools && tools.map((t) => ({ name: t })) }) },
    permissions: { pendingRequests: async () => ({ items: [] }) },
  },
}
// Copilot brings this module along.
registerHooks({ resolve: (specifier, context, next) => (specifier === '@github/copilot-sdk/extension'
  ? { url: 'data:text/javascript,export const joinSession = async () => globalThis.copilot', shortCircuit: true }
  : next(specifier, context)) })
await import('../../copilot/ever-tower/extension.mjs')
