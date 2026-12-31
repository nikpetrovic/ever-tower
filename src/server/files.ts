import { send } from '@fastify/send'
import type { FastifyInstance } from 'fastify'

/** Sends the files of a folder below an address, and nothing outside of it. `index` is what a folder answers with. */
export function serveFiles(app: FastifyInstance, prefix: string, root: string, index: string | false = false): void {
  app.get(`${prefix}*`, async (request, reply) => {
    const [path = ''] = request.raw.url!.split('?')
    const result = await send(request.raw, `/${path.slice(prefix.length)}`, { root, index, dotfiles: 'ignore' })
    // What isn't allowed looks like what doesn't exist.
    if (result.type === 'directory' || result.statusCode === 403 || result.statusCode === 404) {
      result.stream.destroy()
      return reply.callNotFound()
    }
    return reply.code(result.statusCode).headers(result.headers).send(result.stream)
  })
}
