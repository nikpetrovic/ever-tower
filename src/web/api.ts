import type { TowerState } from '../shared/types.ts'

async function check(response: Response): Promise<Response> {
  if (response.ok) return response
  const { message } = await response.json().catch(() => ({ message: null })) as { message: string | null }
  throw new Error(message ?? `ever-tower answered with an error (${response.status})`)
}

export const loadState = async (): Promise<TowerState> => (await check(await fetch('/api/state'))).json() as Promise<TowerState>

export async function send(method: 'POST' | 'PATCH' | 'DELETE', url: string, body?: object): Promise<void> {
  await check(await fetch(url, { method, ...(body && { headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) }) }))
}

export async function sendPhoto(personId: string, file: File): Promise<void> {
  await check(await fetch(`/api/people/${personId}/photo`, { method: 'PUT', headers: { 'content-type': file.type }, body: file }))
}
