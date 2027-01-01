import type { ReactNode } from 'react'
import { labelsOf } from '../shared/labels.ts'
import type { Label } from '../shared/labels.ts'
import type { Item } from '../shared/types.ts'

const LABELS: Record<Label | 'urgent', { words: string; hint?: string; icon: ReactNode }> = {
  forYou: { words: 'For you', icon: <path d="M8 1.6l1.9 4 4.4.6-3.2 3 .8 4.4L8 11.5l-3.9 2.1.8-4.4-3.2-3 4.4-.6z" fill="currentColor" /> },
  needed: { words: 'Something is missing', hint: 'Only you can provide it', icon: <><circle cx="5.2" cy="8" r="2.7" /><path d="M7.9 8h6M11.6 8v2.6M13.9 8v1.8" /></> },
  question: { words: 'Question', icon: <><path d="M5 5.6a3 3 0 1 1 4.4 2.6C8.4 8.8 8 9.3 8 10.4" /><path d="M8 13.3v.1" /></> },
  done: { words: 'Done', hint: 'Nothing left to do here', icon: <path d="M2.8 8.6l3.4 3.4 7-7.6" /> },
  answered: { words: 'Answered', hint: 'You have written to this session since', icon: <path d="M2.8 8.6l3.4 3.4 7-7.6" /> },
  aside: { words: 'Not needed', hint: 'You have put it aside', icon: <path d="M3 8h10" /> },
  replaced: { words: 'Replaced', hint: 'A newer message took its place', icon: <><path d="M13 8a5 5 0 1 1-1.6-3.7" /><path d="M13.2 1.8v3h-3" /></> },
  info: { words: 'Info', icon: <><path d="M8 7.2v5.4" /><path d="M8 3.5v.1" /></> },
  note: { words: 'Note', icon: <path d="M3 13l.7-3L11 2.7 13.3 5 6 12.3z" /> },
  editedNote: { words: 'Edited note', icon: <path d="M3 13l.7-3L11 2.7 13.3 5 6 12.3z" /> },
  update: { words: 'Update', hint: 'An automatic summary of this worker’s session', icon: <path d="M1.5 8.5h3L6.5 3l3 10 2-4.5h3" /> },
  urgent: { words: 'Urgent', icon: <><path d="M8 2.5v7" /><path d="M8 13.2v.1" /></> },
}

export function LabelTag({ label }: { label: Label | 'urgent' }) {
  const { words, hint, icon } = LABELS[label]
  return (
    <span className={`label label-${label}`} title={hint}>
      <svg viewBox="0 0 16 16" aria-hidden="true">{icon}</svg>{words}
    </span>
  )
}

export const Labels = ({ item }: { item: Item }) => labelsOf(item).map((label) => <LabelTag key={label} label={label} />)
