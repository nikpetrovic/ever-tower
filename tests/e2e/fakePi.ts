// Stands in for an open pi session: runs the real add-on, and saves what it gets like pi does.
import { appendFileSync } from 'node:fs'
import addOn from '../../pi/ever-tower.ts'
import { answer, prompt } from '../piFixtures.ts'

const [file, cwd, sessionId] = process.argv.slice(2) as [string, string, string]
const save = (line: string) => appendFileSync(file, `${line}\n`)
let busy = false
type Handler = Parameters<Parameters<typeof addOn>[0]['on']>[1]
const context = { cwd, hasUI: false, isIdle: () => !busy, ui: { notify: () => {} }, sessionManager: { getSessionId: () => sessionId, getSessionName: () => 'Fix the logo' } }

addOn({
  on: (event, handler: Handler) => { if (event === 'session_start') handler({}, context) },
  sendUserMessage: (text) => {
    busy = true
    save(prompt(text, new Date().toISOString()))
    setTimeout(() => {
      busy = false
      save(answer('Merged. Anything else?', { at: new Date().toISOString() }))
    }, 3000)
  },
})
// The add-on alone doesn't keep a program running.
setInterval(() => {}, 1000)
