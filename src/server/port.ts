import { connect, createServer } from 'node:net'

export const HOST = '127.0.0.1'
const CONNECT_TIMEOUT_MS = 1000

const answers = (host: string, port: number): Promise<boolean> => new Promise((done) => {
  const socket = connect({ host, port, timeout: CONNECT_TIMEOUT_MS })
  const finish = (answer: boolean) => { socket.destroy(); done(answer) }
  socket.once('connect', () => finish(true)).once('error', () => finish(false)).once('timeout', () => finish(false))
})

/** Fails when the port is taken, before anything else is touched. */
export async function checkPort(port: number): Promise<void> {
  // A program on all addresses doesn't stop us from listening on ours, but the browser could reach it instead.
  if ((await Promise.all(['127.0.0.1', '::1'].map((host) => answers(host, port)))).includes(true)) {
    throw Object.assign(new Error('Port in use'), { code: 'EADDRINUSE', port })
  }
  return new Promise((done, fail) => {
    const probe = createServer().once('error', fail).listen(port, HOST, () => probe.close(() => done()))
  })
}

/** What the terminal says when EverTower can't start. */
export function startProblem(error: NodeJS.ErrnoException & { port?: number }): string {
  return error.code === 'EADDRINUSE'
    ? `Port ${error.port} is already in use. If EverTower is already running, just open http://localhost:${error.port}. Otherwise put another port into ever-tower.config.json, such as { "port": 4400 }.`
    : `ever-tower could not start: ${error.message}`
}
