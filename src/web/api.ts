import type { TrashEntry } from '../shared/trash.ts'
import type { OpenSession } from '../shared/duplicates.ts'
import type { CheckedFile, Merged, RoleContent, RoleDetails } from '../shared/imports.ts'
import type { FolderKind } from '../shared/tools.ts'
import type { OtherTool } from '../shared/tools.ts'
import type { RoleInput, Assignment, Conversation, FolderList, HelperRole, MeetingPlace, NewRole, Obstacle, Outgoing, Person, Role, SessionChoices, TowerState } from '../shared/types.ts'

/** The server's answer when something can't be done, with what to do instead when it knows. */
export class Refusal extends Error {
  readonly obstacle: Obstacle | null
  constructor(message: string, obstacle: Obstacle | null) {
    super(message)
    this.obstacle = obstacle
  }
}

async function check(response: Response): Promise<Response> {
  if (response.ok) return response
  const { message, obstacle } = await response.json().catch(() => ({ message: null })) as { message: string | null; obstacle?: Obstacle }
  throw new Refusal(message ?? `ever-tower answered with an error (${response.status})`, obstacle ?? null)
}

export const loadState = async (): Promise<TowerState> => (await check(await fetch('/api/state'))).json() as Promise<TowerState>

const json = (method: string, body: object): RequestInit => ({ method, headers: { 'content-type': 'application/json' }, body: JSON.stringify(body) })

export async function send(method: 'POST' | 'PATCH' | 'DELETE' | 'PUT', url: string, body?: object): Promise<void> {
  await check(await fetch(url, body ? json(method, body) : { method }))
}

export const loadTrash = async (): Promise<TrashEntry[]> => (await check(await fetch('/api/trash'))).json() as Promise<TrashEntry[]>

export const loadSessions = async (personId: string): Promise<OpenSession[]> =>
  ((await (await check(await fetch(`/api/people/${encodeURIComponent(personId)}/sessions`))).json()) as { sessions: OpenSession[] }).sessions

export const createConversation = async (conversation: Omit<Conversation, 'id'>): Promise<Conversation> =>
  (await check(await fetch('/api/conversations', json('POST', conversation)))).json() as Promise<Conversation>

export async function loadSuggestion(itemId: string): Promise<string | null> {
  const { text } = await (await check(await fetch(`/api/items/${encodeURIComponent(itemId)}/suggestion`, { method: 'POST' }))).json() as { text: string | null }
  return text
}

export const loadFolders = async (tool: FolderKind, dir: string): Promise<FolderList> =>
  (await check(await fetch(`/api/folders?${new URLSearchParams({ tool, dir })}`))).json() as Promise<FolderList>


/** Whether EverTower starts again by itself. */
export const chooseFolder = async (tool: FolderKind, dir: string): Promise<{ restarts: boolean }> =>
  (await check(await fetch('/api/places', json('PUT', { tool, dir })))).json() as Promise<{ restarts: boolean }>

export async function createRole(role: RoleInput): Promise<void> {
  await check(await fetch('/api/roles', json('POST', role)))
}

export async function addPerson(person: { sessionId: string; name: string; role?: string; photo: string; print?: string; /** Someone who can't come back; their role is the new one's too. */ succeeds?: string; isMan?: boolean; assignment?: Assignment }): Promise<void> {
  await check(await fetch('/api/people', json('POST', person)))
}

/** A project by its name, or any folder. */
export interface Where { project: string; folder?: string | undefined }

const query = (values: Record<string, string | undefined>) => new URLSearchParams(Object.entries(values).flatMap(([k, v]): [string, string][] => (v === undefined ? [] : [[k, v]])))

/** Without a session, only what is wrong with the roles themselves counts in pi and Copilot. */
export async function loadNewRoles({ project, folder }: Where, inTerminal?: { tool: OtherTool; session: string | undefined; /** The projects of a coordinator. */ covers?: string[] }): Promise<NewRole[]> {
  const params = query({ project, folder, ...(inTerminal && { tool: inTerminal.tool, session: inTerminal.session }) })
  inTerminal?.covers?.forEach((c) => params.append('covers', c))
  return (await check(await fetch(`/api/candidates/roles?${params}`))).json() as Promise<NewRole[]>
}

export const loadMeetingPlace = async (where: Partial<Where> & { coordinator?: 'yes' | undefined }): Promise<MeetingPlace> =>
  (await check(await fetch(`/api/candidates/place?${query({ ...where })}`))).json() as Promise<MeetingPlace>

export const meetCandidate = async (candidate: Where & { id: string; /** Only in pi and Copilot: the session the user has opened. */ tool?: OtherTool; sessionId?: string; print?: string | undefined; role: string; name: string; photo: string; /** Who introduces the work. */ guests?: string[]; /** Someone who can't come back. */ succeeds?: string; isMan?: boolean; /** The projects of a coordinator. */ covers?: string[]; /** For a shared liaison. */ group?: string }): Promise<Person> =>
  (await check(await fetch('/api/candidates', json('POST', candidate)))).json() as Promise<Person>

export async function employ(personId: string, body: { id: string; assignment: Assignment; /** Who briefs a new coordinator. */ briefers?: string[]; /** Only in pi: the version of the role that was shown. */ print?: string | undefined }): Promise<void> {
  await check(await fetch(`/api/candidates/${personId}/employ`, json('POST', body)))
}

/** Null when the session is closed. */
export async function loadChoices(sessionId: string): Promise<SessionChoices | null> {
  const response = await fetch(`/api/sessions/${encodeURIComponent(sessionId)}`)
  return response.status === 404 ? null : (await check(response)).json() as Promise<SessionChoices>
}

/** Someone goes on in a new session, without the history of the old one. With the version of the instructions they were shown. */
export async function continueAs(personId: string, sessionId: string, print?: string): Promise<void> {
  await check(await fetch(`/api/people/${personId}/sessions`, json('POST', { sessionId, ...(print && { print }) })))
}

/** For someone who isn't there yet. Returns its address. */
export async function uploadPhoto(file: File): Promise<string> {
  const response = await check(await fetch('/api/photos', { method: 'POST', headers: { 'content-type': file.type }, body: file }))
  return (await response.json() as { photo: string }).photo
}

/** The user's own. */
export async function saveYourPhoto(picture: Blob): Promise<void> {
  await check(await fetch('/api/you/photo', { method: 'PUT', headers: { 'content-type': picture.type }, body: picture }))
}
export async function removeYourPhoto(): Promise<void> {
  await check(await fetch('/api/you/photo', { method: 'DELETE' }))
}

export async function sendPhoto(personId: string, file: File): Promise<void> {
  await check(await fetch(`/api/people/${personId}/photo`, { method: 'PUT', headers: { 'content-type': file.type }, body: file }))
}

export interface OutgoingMessage { id: string; to: { personId: string; session: string; wake?: string }[]; text: string; urgent: boolean; answers: string | null; audience: Outgoing['audience'] | null; /** The conversation it is written in. */ chat?: string; /** The message it is a new version of. */ replaces?: string; /** Members who get it when they are back. */ waits?: string[] }

export async function sendMessage(message: OutgoingMessage): Promise<void> {
  const response = await fetch('/api/messages', json('POST', message)).catch(() => {
    throw new Error('EverTower is not reachable. Your text is still here: try again when it is back.')
  })
  await check(response)
}

export const loadHelperRoles = async (project: string, /** For the research lead. */ lead = false): Promise<HelperRole[]> =>
  (await check(await fetch(`/api/workflows/helpers?project=${encodeURIComponent(project)}${lead ? '&lead=yes' : ''}`))).json() as Promise<HelperRole[]>

const post = async <T>(url: string, body: object): Promise<T> => (await check(await fetch(url, json('POST', body)))).json() as Promise<T>
/** Only reads the text. Nothing is saved. */
export const checkImport = (text: string): Promise<CheckedFile> => post('/api/imports/check', { text })
export const reviewImport = (text: string): Promise<{ suggestions: string[] }> => post('/api/imports/review', { text })
const plain = ({ name, description, instructions, tools }: RoleContent): RoleContent => ({ name, description, instructions, tools })
export const mergeRoles = (a: RoleContent, b: RoleContent): Promise<Merged> => post('/api/roles/merge', { a: plain(a), b: plain(b) })
export const loadImportFile = async (file: string): Promise<{ text: string; before: string | null }> =>
  (await check(await fetch(`/api/imports/files/${encodeURIComponent(file)}`))).json() as Promise<{ text: string; before: string | null }>
export const loadRoleDetails = async (id: string): Promise<RoleDetails> =>
  (await check(await fetch(`/api/roles/${encodeURIComponent(id)}/details`))).json() as Promise<RoleDetails>
