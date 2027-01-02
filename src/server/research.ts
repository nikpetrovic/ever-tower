import { mkdirSync, renameSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { ONLY_INFORMATION } from '../shared/lead.ts'
import type { Task } from '../shared/tasks.ts'
import type { Store } from './store.ts'

/** Names come from people and agents, so nothing of them can lead elsewhere. */
export const safeName = (text: string, otherwise: string) => text.replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').slice(0, 60) || otherwise

export const reportFile = (dir: string, { id, repo, title, endedAt }: Task): string =>
  join(resolve(dir), safeName(repo, 'project'), `${(endedAt ?? '').slice(0, 10)}-${safeName(title.toLowerCase(), 'research')}-${safeName(id, 'task').slice(-12)}.md`)

/** Writes down what a research lead has found out. Each report once: a file the user has deleted stays away. */
export function saveReports(store: Store, dir: string): void {
  for (const task of store.tasks().filter((t) => t.lead && t.status === 'done' && t.report && !t.file)) {
    const file = reportFile(dir, task)
    mkdirSync(join(file, '..'), { recursive: true, mode: 0o700 })
    writeFileSync(`${file}.new`, `# ${task.title}\n\nResearch for ${task.repo}, finished ${task.endedAt}\n\n${ONLY_INFORMATION}\n\n## What should be found out\n\n${task.goal}\n\n## Report\n\n${task.report}\n`, { mode: 0o600 })
    renameSync(`${file}.new`, file)
    store.setReportFile(task.id, file)
  }
}
