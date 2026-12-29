#!/usr/bin/env node
// Stands in for Signal CLI. What the "phone" sends is written into in.jsonl next to FAKE_SIGNAL_DIR, what it gets is in out.jsonl.
import { appendFileSync, existsSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createInterface } from 'node:readline'

const dir = process.env.FAKE_SIGNAL_DIR
const file = (name) => join(dir, name)
const args = process.argv.slice(2)
if (args.includes('listAccounts')) {
  if (existsSync(file('no-list'))) process.exit(1)
  console.log(existsSync(file('accounts.json')) ? readFileSync(file('accounts.json'), 'utf8') : '[{"number":"+10000000000"}]')
  process.exit(0)
}
if (existsSync(file('busy'))) console.error('INFO  SignalAccount - Config file is in use by another instance, waiting…')
appendFileSync(file('args.jsonl'), `${JSON.stringify(args)}\n`)
let time = Date.now()
const say = (value) => console.log(JSON.stringify({ jsonrpc: '2.0', ...value }))
console.log('a line for people')
createInterface({ input: process.stdin }).on('line', (line) => {
  const { id, method, params } = JSON.parse(line)
  if (existsSync(file('busy')) || existsSync(file('silent'))) return
  if (method === 'send') {
    if (existsSync(file('fail'))) return say({ id, error: { code: -1, message: readFileSync(file('fail'), 'utf8') } })
    const timestamp = ++time
    appendFileSync(file('out.jsonl'), `${JSON.stringify({ timestamp, ...params })}\n`)
    return say({ id, result: { timestamp, results: [{ type: 'SUCCESS' }] } })
  }
  appendFileSync(file('calls.jsonl'), `${JSON.stringify({ method, ...params })}\n`)
  say({ id, result: method === 'version' ? { version: '0.14.11' } : {} })
}).on('close', () => process.exit(0))
// What was delivered once isn't delivered again after a restart.
let done = existsSync(file('done')) ? Number(readFileSync(file('done'), 'utf8')) : 0
setInterval(() => {
  if (existsSync(file('die'))) process.exit(3)
  const lines = existsSync(file('in.jsonl')) ? readFileSync(file('in.jsonl'), 'utf8').split('\n').filter(Boolean) : []
  for (const line of lines.slice(done)) say({ method: 'receive', params: JSON.parse(line) })
  if (done !== lines.length) writeFileSync(file('done'), String(done = lines.length))
}, 20)
