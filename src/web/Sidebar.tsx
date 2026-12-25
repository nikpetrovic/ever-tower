import type { Conversation, Person } from '../shared/types.ts'
import { Logo } from './Logo.tsx'
import { StatusTag } from './Consoles.tsx'
import { useStatusChanges } from './useStatusChanges.ts'
import { describing, Face, useActivity } from './people.tsx'

interface Props {
  conversations: Conversation[]; people: Person[]; current: string
  onChoose: (id: string) => void; onNew: () => void; onPerson: (id: string) => void
}

function WorkingIn({ person }: { person: Person }) {
  const { status, sessions } = useActivity(person.id)
  const changes = useStatusChanges(status, person.id)
  return status === 'working' && <span className="working-in"><StatusTag status={status} changes={changes} />{describing(person, sessions).map((name, i) => <small key={i}>{name}</small>)}</span>
}

export function Sidebar({ conversations, people, current, onChoose, onNew, onPerson }: Props) {
  return (
    <aside className="sidebar">
      <Logo />
      <h2>Conversations</h2>
      <nav>
        {conversations.map((c) => (
          <button key={c.id} type="button" className="entry" aria-current={c.id === current || undefined} onClick={() => onChoose(c.id)}>{c.name}</button>
        ))}
        <button type="button" className="entry" onClick={onNew}>+ New conversation</button>
      </nav>
      <h2>People</h2>
      {people.map((p) => (
        <button key={p.id} type="button" className="entry" onClick={() => onPerson(p.id)}>
          <Face person={p} size={34} />
          <span>{p.name}<small>{p.repo} {p.role}</small><WorkingIn person={p} /></span>
        </button>
      ))}
    </aside>
  )
}
