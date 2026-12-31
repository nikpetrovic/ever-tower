import type { Conversation } from './types.ts'

const READY_MADE = /^(?:everything|liaisons|updates|team-.+)$/

/** Conversations the user creates are chats. The ready-made ones only choose what is shown. */
export const isChat = ({ id, members }: Pick<Conversation, 'id' | 'members'>): boolean => members !== 'all' && !READY_MADE.test(id)

/** The user's conversation with only this person: an open one first. One with Signal in it goes to the phone too, so it isn't meant. */
export function directChat(conversations: Conversation[], personId: string): Conversation | undefined {
  const own = conversations.filter((c) => isChat(c) && c.members.length === 1 && c.members[0] === personId)
  return own.find((c) => !c.closed) ?? own.at(-1)
}
