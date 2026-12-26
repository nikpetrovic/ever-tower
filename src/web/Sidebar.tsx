import { useContext } from 'react'
import type { Conversation, Person, RunningAgent } from '../shared/types.ts'
import { Logo } from './Logo.tsx'
import { StatusTag } from './Consoles.tsx'
import { RoleOff } from './Obstacle.tsx'
import { RoleChanged } from './RoleChange.tsx'
import { useStatusChanges } from './useStatusChanges.ts'
import { describing, DirectoryContext, Face, useActivity } from './people.tsx'

interface Props {
  conversations: Conversation[]; /** New messages per conversation id. */ unread: Record<string, number>; people: Person[]; running: RunningAgent[]; current: string
  onChoose: (id: string) => void; onNew: () => void; onPerson: (id: string) => void; onAgent: (agent: RunningAgent) => void; onRoles: () => void
}

function WorkingIn({ person }: { person: Person }) {
  const { status, sessions } = useActivity(person.id)
  const changes = useStatusChanges(status, person.id)
  return status === 'working' && <span className="working-in"><StatusTag status={status} changes={changes} />{describing(person, sessions).map((name, i) => <small key={i}>{name}</small>)}</span>
}

export function Sidebar({ conversations, unread, people, running, current, onChoose, onNew, onPerson, onAgent, onRoles }: Props) {
  const { states } = useContext(DirectoryContext)
  return (
    <aside className="sidebar">
      <Logo />
      <h2>Conversations</h2>
      <nav>
        {conversations.map((c) => (
          <button key={c.id} type="button" className="entry" aria-current={c.id === current || undefined} onClick={() => onChoose(c.id)}>
            {c.name}{unread[c.id]! > 0 && <>{' '}<span className="badge" title={`${unread[c.id]} new`}>{unread[c.id]}</span></>}
          </button>
        ))}
        <button type="button" className="entry" onClick={onNew}>+ New conversation</button>
      </nav>
      <h2>People</h2>
      {people.map((p) => (
        <button key={p.id} type="button" className="entry" onClick={() => onPerson(p.id)}>
          <Face person={p} size={34} />
          <span>{p.name}<small>{p.repo} {p.role}</small>{states.some((s) => s.personId === p.id && s.roleProblem) && <RoleOff />}{states.some((s) => s.personId === p.id && s.roleUpdate && !s.roleProblem) && <RoleChanged />}<WorkingIn person={p} /></span>
        </button>
      ))}
      <button type="button" className="entry" onClick={onRoles}>Roles</button>
      {running.length > 0 && <h2>Also running</h2>}
      {running.map((r) => (
        <button key={r.sessionId} type="button" className="entry" onClick={() => onAgent(r)}>
          <span className="face stranger" style={{ width: 34, height: 34 }} aria-hidden="true">+</span>
          <span>{r.name}<small>{r.project}{r.tool && ' (pi)'}</small>{r.status === 'working' && <span className="working-in"><StatusTag status={r.status} /></span>}</span>
        </button>
      ))}
    </aside>
  )
}
