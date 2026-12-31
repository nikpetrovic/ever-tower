/** Everything that some program shows as a new line. */
const LINE_BREAK = /\r\n|[\n\r\v\f\u0085\u2028\u2029]/
/** Characters nobody sees, which could hide or turn around what is there. Tabs stay. */
const UNSEEN = /[\u0000-\u0008\u000e-\u001f\u007f-\u0084\u0086-\u009f\u200b\u200e\u200f\u202a-\u202e\u2060-\u2069\ufeff]/g

/** Someone else's words, with a mark at every line, so that none of them can pass for the user's. */
export const quoteLines = (text: string): string => text.split(LINE_BREAK).map((line) => `> ${line.replace(UNSEEN, '')}`).join('\n')
