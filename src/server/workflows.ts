import { join } from 'node:path'
import type { Step, Workflow } from '../shared/workflows.ts'
import { afterText, leads, whenText } from '../shared/workflows.ts'
import { isAuditor } from '../shared/roles.ts'
import { isLead } from '../shared/lead.ts'
import type { Obstacle, Person, StepState, WorkflowState } from '../shared/types.ts'
import { projectOf } from './config.ts'
import type { PiRole } from './piLink.ts'
import type { Store } from './store.ts'

/** A role as a helper of the worker: what the worker calls it, and why it wouldn't work. */
export interface Helper { agent: string | null; obstacle: Obstacle | null; path: string | null; tools: string[] | null; print: string | null; text: string | null; /** What the add-on in pi needs to start it. */ inPi?: PiRole }
/** With `print`, only the instructions that belong to it will do, in a tool that gets them from EverTower. */
export type HelperFor = (repo: string, role: string, print?: string, /** For the research lead, not the worker. */ lead?: boolean) => Helper
interface Deps { store: Store; /** Seen from the session of the project's worker. */ helperFor: HelperFor; /** For the reports of auditors, with a folder for each project. */ reportsDir?: string; now?: () => Date }

const isSameDay = (a: Date, b: Date) => a.toDateString() === b.toDateString()
const list = new Intl.ListFormat('en')

const RULES = [
  'Rules for the workflow:',
  '- A line from EverTower below a message says which steps are due. Without one, for example when I type here, the steps for every task are due. A question, a plan or a chat needs no steps.',
  '- What I say counts more, for that task only: “run all checks”, “only the tester”, “no checks this time”, or the name of another workflow.',
  '- Do the steps in their order, one after another, and wait for each to finish. Start a helper only as the agent named here. Tell it the task, its step, and what the step before gave, because it knows nothing else.',
  '- When a helper finds something that is yours to fix, fix what is right. Then you may run it once more, not more often.',
  '- Where the result comes to me first, stop after that step, show it to me and wait.',
  '- When a helper can’t be started, say so. Never do its step under its name.',
  '- End your answer with one line for each helper: its role and its result. A helper’s word never replaces my approval.',
].join('\n')

export function createWorkflows({ store, helperFor, reportsDir, now = () => new Date() }: Deps) {
  const isIn = (repo: string) => {
    const config = store.config()
    return ({ session, cwd }: { session: string; cwd: string | null }) => projectOf(config, session, cwd) === repo
  }
  /** When this agent last ran in the project, as its sessions say, and how many tasks were finished since. */
  const historyOf = (repo: string, agent: string | null, from: string): { last: string | null; tasks: number } => {
    const ends = store.taskEnds().filter(isIn(repo))
    const last = agent === null ? undefined : store.helperRuns(agent).filter(isIn(repo)).at(-1)
    if (!last) return { last: null, tasks: ends.filter((e) => e.at > from).length }
    // The task it ran in doesn't count. Without an end, that is still going on.
    const own = store.nextClosing(last.session, last.at)
    return { last: last.at, tasks: own === null ? 0 : ends.filter((e) => e.at > own).length }
  }
  const isDue = ({ when }: Step, { last, tasks }: { last: string | null; tasks: number }): boolean => {
    if (when === 'asked') return false
    if (when === 'daily') return last === null || !isSameDay(new Date(last), now())
    return tasks + 1 >= when.every
  }
  const stateOf = (w: Workflow & { at: string }): WorkflowState => {
    const { at, ...workflow } = w
    return {
      ...workflow,
      steps: w.steps.map((s): StepState => {
        if (leads(s.role)) return { ...s, obstacle: null, last: null, isDue: s.when !== 'asked' }
        const { agent, obstacle, path, tools } = helperFor(w.repo, s.role, s.print ?? '', w.lead)
        const history = historyOf(w.repo, agent, at)
        return { ...s, obstacle, last: history.last, isDue: isDue(s, history), ...(agent && { agent }), ...(path && { file: path, tools }) }
      }),
    }
  }
  /** What this person leads. */
  const ledBy = (p: Person) => (!leads(p.role) || p.candidate || p.former ? [] : store.workflows().filter((w) => w.repo === p.repo && Boolean(w.lead) === isLead(p.role)).map(stateOf))

  const stepText = (person: Person) => (s: StepState, i: number): string => {
    const start = person.tool === 'pi' ? `the tool run_helper with “${s.agent}”` : `the subagent “${s.agent}”`
    const who = leads(s.role) ? 'you' : s.obstacle || !s.agent ? `${s.role}, which can’t be started at the moment: skip it and tell me` : `${s.role}, ${start}`
    const reports = reportsDir && isAuditor(s.role) ? ` Tell it that the folder for its reports is ${join(reportsDir, person.repo)}.` : ''
    return `${i + 1}. ${who}. ${s.task}${reports} (${whenText(s.when)}${leads(s.role) ? '' : `. ${afterText(s.then, isLead(person.role))}`})`
  }
  return {
    list: (): WorkflowState[] => store.workflows().map(stateOf),
    /** For the introduction of the one who leads. Nothing for everyone else, or without a workflow. */
    textFor(person: Person): string | undefined {
      const all = ledBy(person)
      if (all.length === 0) return undefined
      return [
        `How work is done in ${person.repo}. I have set who does what, and you lead it:`,
        ...all.map((w) => [`Workflow “${w.name}”${w.isDefault ? ', which counts when I say nothing' : ', only when I name it'}:`, ...w.steps.map(stepText(person))].join('\n')),
        RULES,
      ].join('\n')
    },
    /** The steps that are due with the next task. Undefined when there are none, so that nothing is added to a message. */
    dueFor(person: Person): string | undefined {
      const workflow = ledBy(person).find((w) => w.isDefault)
      if (!workflow) return undefined
      const due = workflow.steps.map((s, i) => ({ ...s, number: i + 1 })).filter((s) => !s.obstacle && s.isDue)
      // Their own steps are named too: what isn't in the line would be left out.
      if (!due.some((s) => !leads(s.role))) return undefined
      return `EverTower: due in the workflow “${workflow.name}”, if this is a task: ${list.format(due.map((s) => `step ${s.number} (${leads(s.role) ? 'you' : s.role})`))}.`
    },
  }
}
export type Workflows = ReturnType<typeof createWorkflows>
