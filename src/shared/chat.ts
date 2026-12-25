import type { Conversation } from './types.ts'

const READY_MADE = /^(?:everything|liaisons|updates|team-.+)$/

/** Conversations the user creates are chats. The ready-made ones only choose what is shown. */
export const isChat = ({ id, members }: Pick<Conversation, 'id' | 'members'>): boolean => members !== 'all' && !READY_MADE.test(id)
