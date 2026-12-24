import { useContext } from 'react'
import type { Conversation, Person } from '../shared/types.ts'
import { Logo } from './Logo.tsx'
import { WorkingTag } from './Consoles.tsx'
import { DirectoryContext, Face } from './people.tsx'

interface Props {
  conversations: Conversation[]; people: Person[]; current: string
  onChoose: (id: string) => void; onNew: () => void; onPerson: (id: string) => void
}

/** Shows which of a person's sessions are busy right now, so that the user finds the right console. */
function WorkingIn({ personId }: { personId: string }) {
  const { states } = useContext(DirectoryContext)
  const busy = states.find((s) => s.personId === personId)?.consoles?.filter((c) => c.status === 'working') ?? []
  return busy.length > 0 && <span className="working-in"><WorkingTag />{busy.map((c, i) => <small key={i}>{c.name}</small>)}</span>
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
          <span>{p.name}<small>{p.repo} {p.role}</small><WorkingIn personId={p.id} /></span>
        </button>
      ))}
    </aside>
  )
}
