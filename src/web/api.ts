import type { Conversation, Outgoing, Role, TowerState } from '../shared/types.ts'

async function check(response: Response): Promise<Response> {
  if (response.ok) return response
  const { message } = await response.json().catch(() => ({ message: null })) as { message: string | null }
  throw new Error(message ?? `ever-tower answered with an error (${response.status})`)
}

export const loadState = async (): Promise<TowerState> => (await check(await fetch('/api/state'))).json() as Promise<TowerState>

const json = (method: string, body: object): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function send(method: 'PATCH' | 'DELETE' | 'PUT', url: string, body?: object): Promise<void> {
  await check(await fetch(url, body ? json(method, body) : { method }))
}

export const createConversation = async (conversation: Omit<Conversation, 'id'>): Promise<Conversation> =>
  (await check(await fetch('/api/conversations', json('POST', conversation)))).json() as Promise<Conversation>

export async function createRole(role: Omit<Role, 'id'>): Promise<void> {
  await check(await fetch('/api/roles', json('POST', role)))
}

export async function addPerson(person: { sessionId: string; name: string; role: string; photo: string }): Promise<void> {
  await check(await fetch('/api/people', json('POST', person)))
}

export async function sendPhoto(personId: string, file: File): Promise<void> {
  await check(await fetch(`/api/people/${personId}/photo`, { method: 'PUT', headers: { 'content-type': file.type }, body: file }))
}

export interface OutgoingMessage { id: string; to: { personId: string; session: string; wake?: string }[]; text: string; urgent: boolean; answers: string | null; audience: Outgoing['audience'] | null; /** The conversation it is written in. */ chat?: string }

export async function sendMessage(message: OutgoingMessage): Promise<void> {
  const response = await fetch('/api/messages', json('POST', message)).catch(() => {
    throw new Error('EverTower is not reachable. Your text is still here: try again when it is back.')
  })
  await check(response)
}
