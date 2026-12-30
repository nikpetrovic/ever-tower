/** Projects whose agents may look into each other and ask for changes. */
export interface Group { id: string; name: string; projects: string[]; /** Since when they are connected like this. */ at: string }
export interface GroupState extends Group {
  /** What the shared liaison has written down last. */
  agreement: { text: string; at: string } | null
  /** Where the shared liaison works, and where the agreement is saved. */
  folder: string
  /** For each project, where it is. A worker in Claude Code or Copilot may need it. */
  paths: Record<string, string>
}

/** A shared liaison belongs to its group, not to one project. */
const PREFIX = 'group-'
export const groupPlace = (id: string): string => `${PREFIX}${id}`
export const groupOfPlace = (repo: string): string | null => (repo.startsWith(PREFIX) ? repo.slice(PREFIX.length) : null)

/** The agreement in an answer, if there is one. */
export const projectAgreementIn = (text: string): string | null => {
  const last = [...text.matchAll(/^(`{3,})project-agreement[ \t]*\r?\n([\s\S]*?)^\1`*[ \t]*$/gm)].at(-1)
  return last?.[2]!.trim() || null
}
