import type { FormEvent, ReactNode } from 'react'
import { DEFAULT_ROLES, isSameRole } from '../shared/roles.ts'
import { groupOf } from '../shared/roleGroups.ts'
import type { RoleGroup } from '../shared/roleGroups.ts'
import type { Option } from './Dropdown.tsx'
import { Modal } from './Modal.tsx'
import type { RoleFile } from '../shared/types.ts'
import { RoleIcon } from './RoleIcon.tsx'
import { toolsText } from './RoleChange.tsx'

export const TINTS: Record<RoleGroup, string> = { 'Build and coordinate': 'tint-build', 'Research and write': 'tint-write', 'Review and check': 'tint-check', 'Your own roles': 'tint-own' }
/** The colour a role has everywhere. */
export const tintOf = (role: string): string => TINTS[groupOf({ id: DEFAULT_ROLES.find((r) => isSameRole(r.name, role))?.id ?? '', name: role })]

interface Props { title: string; /** Below the title. */ intro: ReactNode; /** Decides the colour. */ role: string; onClose: () => void; onSubmit: (e: FormEvent) => void; children: ReactNode; /** Who it will be. Nobody while something is in the way. */ card?: ReactNode; buttons: ReactNode }

/** Someone joins: on the left what they do, on the right who they are. The buttons are always in view. */
export function PersonWindow({ title, intro, role, onClose, onSubmit, children, card, buttons }: Props) {
  return (
    <Modal label={title} className={`dialog person-window ${tintOf(role)}`} onClose={onClose}>
      <form onSubmit={onSubmit}>
        <header><h1>{title}</h1>{intro}</header>
        <div className={card ? 'person-panes' : 'person-panes alone'}>
          <div className="person-work">{children}</div>
          {card && <section className="person-card" aria-label="Person">{card}</section>}
        </div>
        <div className="actions">{buttons}</div>
      </form>
    </Modal>
  )
}

/** The photo, large, and what it will say in the menu. */
export function Portrait({ photo, isOwn = false, name, role, project }: { photo: string | null; isOwn?: boolean; name: string; role: string; project: string }) {
  return (
    <div className="portrait">
      {photo ? <img src={photo} alt={isOwn ? 'The new photo' : ''} width={132} height={132} /> : <span className="no-photo"><RoleIcon role={role} size={56} /></span>}
      <b>{name.trim() || 'No name yet'}</b>
      <span>{project} {role}</span>
    </div>
  )
}

/** A role in a dropdown. */
export const roleOption = (name: string, obstacle?: unknown): Option => ({ value: name, label: name, note: obstacle ? 'not possible yet' : undefined, icon: <span className={`option-icon ${tintOf(name)}`}><RoleIcon role={name} size={18} /></span> })

/** What the user approves for someone in pi. */
export const RoleText = ({ file, once = false }: { file: RoleFile; /** Only when they are employed. */ once?: boolean }) => (
  <>
    <p className="hint">{once ? 'Once employed, may use' : 'May use'}: {toolsText(file.tools)}<br />Instructions: <code>{file.path}</code></p>
    <pre className="instructions" tabIndex={0} aria-label="Instructions">{file.instructions}</pre>
  </>
)

/** What a role is about, next to its icon. */
export const AboutRole = ({ role, children }: { role: string; children: ReactNode }) => (
  <div className="about-role"><span className="role-badge"><RoleIcon role={role} size={26} /></span><p>{children}</p></div>
)
