import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { ONLY_INFORMATION } from '../shared/lead.ts'
import { withoutSecrets } from '../shared/mask.ts'
import { resultIn } from '../shared/result.ts'
import type { Item, Person } from '../shared/types.ts'
import { safeName } from './research.ts'
import type { Store } from './store.ts'

const fileOf = (dir: string, { repo, name }: Person, title: string): string =>
  join(resolve(dir), safeName(repo, 'project'), `${safeName(title.toLowerCase(), 'result')}-${safeName(name.trim().split(/\s+/)[0]!.toLowerCase(), 'agent')}.md`)

/** Saves what agents write for the whole team, in one folder for each project. Each once: a file the user has deleted stays away. */
export function createResults({ store, dir, onChange }: { store: Store; dir: string; onChange: () => void }) {
  const save = (item: Item, people: Person[]): boolean => {
    const author = people.find((p) => item.from.type === 'person' && p.id === item.from.personId)
    const result = author && !author.candidate ? resultIn(item.text) : null
    if (!author || !result) return false
    const file = fileOf(dir, author, result.title)
    mkdirSync(dirname(file), { recursive: true, mode: 0o700 })
    writeFileSync(`${file}.new`, `# ${result.title}\n\nBy ${author.name}, ${author.role} in ${author.repo}, ${item.at}\n\n${ONLY_INFORMATION}\n\n---\n\n${withoutSecrets(result.text)}\n`, { mode: 0o600 })
    renameSync(`${file}.new`, file)
    return store.addResult(item.id, file)
  }
  return {
    look(items: Item[]): void {
      const known = store.results()
      const people = store.people()
      // Oldest first, so that the newest version stays.
      const fresh = items.filter((i) => i.kind === 'closing' && !known.has(i.id)).toSorted((a, b) => a.at.localeCompare(b.at))
      const saved = fresh.filter((i) => {
        try {
          return save(i, people)
        } catch (error) {
          console.error(error)
          return false
        }
      })
      if (saved.length > 0) onChange()
    },
  }
}
