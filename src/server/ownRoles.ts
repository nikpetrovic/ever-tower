import { randomUUID } from 'node:crypto'
import { existsSync, readFileSync, realpathSync, renameSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { isMap, parseDocument } from 'yaml'
import { agentsNamedIn, agentsTool, canBeNamed, isLead, LEAD_HELPERS, withoutAgents } from '../shared/lead.ts'
import type { RoleContent, RoleDetails } from '../shared/imports.ts'
import { agentNameOf, isSameRole, RESEARCH_LEAD, ROLE_ACCESS } from '../shared/roles.ts'
import type { Role } from '../shared/types.ts'
import { parseAgentFile, printOf } from './agentFiles.ts'
import type { AgentFile } from './agentFiles.ts'
import { isCurrent } from './config.ts'
import type { Config } from './config.ts'
import { fileNameOf, isReserved, writeRole } from './roleFolders.ts'
import type { Store } from './store.ts'

interface Deps { store: Store; config: Pick<Config, 'rolesDir' | 'claudeDir'>; /** The roles, each with the place of its instructions. */ roles: () => Role[] }
/** `before` is the print of what the page has shown. */
export interface Replacement extends Omit<RoleContent, 'name'> { id: string; before: string }
export type OwnRoles = ReturnType<typeof createOwnRoles>

const contentOf = (file: AgentFile, name: string): RoleContent => ({ name, description: file.description, instructions: file.instructions, tools: file.tools })

/** The files of the user's own roles. The version before a change is kept, and none is ever overwritten by a new role. */
export function createOwnRoles({ store, config, roles }: Deps) {
  const readFile = (role: Role): AgentFile | null => {
    if (!role.file) return null
    const file = parseAgentFile(readFileSync(role.file, 'utf8'), role.file)
    return file && !file.unclear ? file : null
  }
  const isOwn = ({ file, source }: Role): boolean => {
    if (!file || source !== 'own' || !config.rolesDir) return false
    try {
      return realpathSync(file).startsWith(realpathSync(config.rolesDir) + sep)
    } catch {
      return false
    }
  }
  const problemOfNew = (name: string): string | null => {
    const file = fileNameOf(name)
    if (!config.rolesDir) return 'EverTower has no folder for own roles. Set “rolesDir” in the settings file.'
    if (!file) return `Please use only plain letters, digits and spaces in the name “${name}”, because it becomes the name of a file`
    if (isReserved(name)) return `“${name}” is already the name of an agent that Claude Code or EverTower brings along. Please choose another name.`
    const taken = [config.rolesDir, join(config.claudeDir, 'agents')].map((dir) => join(dir, file)).find((path) => existsSync(path))
    return taken ? `There are instructions with this name already: ${taken}` : null
  }
  const details = (id: string): RoleDetails | null => {
    const role = roles().find((r) => r.id === id)
    const file = role && readFile(role)
    if (!role || !file) return null
    return {
      id, ...contentOf(file, role.name), print: printOf(file), canChange: isOwn(role),
      people: store.people().filter((p) => isCurrent(p) && isSameRole(p.role, role.name)).map((p) => p.name),
      workflows: store.workflows().filter((w) => w.steps.some((s) => isSameRole(s.role, role.name))).map((w) => `${w.name} (${w.repo})`),
      versions: store.roleVersions(id),
    }
  }
  const problemOfReplacement = ({ id, before }: Replacement): string | null => {
    const role = roles().find((r) => r.id === id)
    const now = role && readFile(role)
    if (!role || !now) return 'This role no longer exists'
    if (!isOwn(role)) return `The role “${role.name}” isn’t one of your own, so EverTower can’t change it. Save yours under another name.`
    return printOf(now) === before ? null : `The instructions of the ${role.name} have just changed. Open them again to see how they are now.`
  }
  const replace = ({ id, description, instructions, tools }: Replacement): void => {
    const role = roles().find((r) => r.id === id)!
    const path = role.file!
    const text = readFileSync(path, 'utf8')
    const [, head = ''] = /^\uFEFF?---[ \t]*\r?\n([\s\S]*?)\r?\n---/.exec(text) ?? []
    // Other settings in the file, such as a model, stay as they are.
    const doc = parseDocument(head)
    if (doc.errors.length > 0 || !isMap(doc.contents)) doc.contents = doc.createNode({ name: agentNameOf(role.name) }) as never
    doc.set('description', description.replace(/\s+/g, ' ') || role.name)
    if (tools === null) doc.delete('tools')
    else doc.set('tools', tools.join(', '))
    store.addRoleVersion(id, contentOf(readFile(role)!, role.name), new Date().toISOString())
    writeFileSync(`${path}.new`, `---\n${doc.toString({ lineWidth: 0 }).trimEnd()}\n---\n\n${instructions.trim()}\n`, { mode: 0o600 })
    renameSync(`${path}.new`, path)
    store.saveRole({ id, name: role.name, description })
  }
  const create = (content: RoleContent): void => {
    writeRole(config.rolesDir!, content.name, content.description, content)
    store.saveRole({ id: randomUUID(), name: content.name, description: content.description })
  }
  /** Claude Code only lets a research lead start those its file names. The included file stays as it is: more helpers need a copy among the user's roles. */
  const allowHelpers = (agents: string[]): string | null => {
    const strange = agents.find((a) => !canBeNamed(a))
    if (strange !== undefined) return `The research lead can’t start “${strange}”: its name may only have plain letters, digits and hyphens.`
    const allowed = [...new Set([...LEAD_HELPERS, ...agents])]
    const role = roles().find((r) => isLead(r.name))
    const file = role && readFile(role)
    if (!role || !file) return agents.every((a) => LEAD_HELPERS.includes(a)) ? null : 'The research lead has no instructions, so EverTower can’t allow it any helpers.'
    const now = agentsNamedIn(file.tools)
    if (now.length === allowed.length && allowed.every((a) => now.includes(a))) return null
    const tools = [...withoutAgents(file.tools ?? ROLE_ACCESS.web.tools), agentsTool(allowed)]
    const { description, instructions } = file
    if (isOwn(role)) {
      replace({ id: role.id, description, instructions, tools, before: '' })
      return null
    }
    if (role.source !== 'included') return allowed.every((a) => now.includes(a)) ? null : `Please write “${agentsTool(allowed)}” under “tools” in ${role.file}, so that the research lead can start its helpers.`
    if (!config.rolesDir) return 'EverTower has no folder for own roles. Set “rolesDir” in the settings file.'
    writeRole(config.rolesDir, RESEARCH_LEAD, description.replace(/\s*Comes with EverTower\.?/, ''), { instructions, tools })
    return null
  }
  return {
    problemOfNew,
    allowHelpers,
    details,
    /** All or nothing, as far as that can be told before. Gives the reason when it isn't possible. */
    save(added: RoleContent[], changed: Replacement[]): string | null {
      const known = store.roles()
      const twice = added.find((r, i) => known.some((k) => isSameRole(k.name, r.name)) || added.findIndex((x) => agentNameOf(x.name) === agentNameOf(r.name)) !== i)
      const again = changed.find((r, i) => changed.findIndex((x) => x.id === r.id) !== i)
      const problem = twice ? `The role “${twice.name}” exists already. Please choose another name.` : again ? 'Two roles can’t replace the same one. Merge them first.'
        : [...added.map((r) => problemOfNew(r.name)), ...changed.map(problemOfReplacement)].find((p) => p !== null) ?? null
      if (problem) return problem
      added.forEach(create)
      changed.forEach(replace)
      return null
    },
  }
}
