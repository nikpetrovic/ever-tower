import { useEffect, useId, useRef } from 'react'
import type { ReactNode } from 'react'
import type { MailState } from '../shared/letter.ts'
import type { Place, SignalState } from '../shared/types.ts'
import { MailSwitch } from './MailSwitch.tsx'
import { PlaceList } from './Places.tsx'
import { MISSING_TEXT, SIGNAL_TEXT } from './signal.tsx'
import { hasPhone, PhoneSwitch } from './PhoneTiming.tsx'
import { Switch } from './Switch.tsx'
import { YourPhoto } from './YourPhoto.tsx'

interface Props {
  photo: string | null; suggests: boolean; onSuggests: (on: boolean) => void; mail?: MailState | undefined
  signal?: SignalState | undefined; onSignal: () => void; places?: Place[] | undefined; onSaved: () => Promise<void>
}

function Section({ title, children }: { title: string; children: ReactNode }) {
  const id = useId()
  return <section aria-labelledby={id}><h2 id={id}>{title}</h2>{children}</section>
}

export function SettingsPage({ photo, suggests, onSuggests, mail, signal, onSignal, places, onSaved }: Props) {
  const page = useRef<HTMLDivElement>(null)
  // On a narrow screen, the menu is above it.
  useEffect(() => { page.current?.scrollIntoView?.({ block: 'start' }) }, [])
  return (
    <div ref={page} className="settings-page">
      <h1>Settings</h1>
      <Section title="Your photo"><YourPhoto photo={photo} onSaved={onSaved} /></Section>
      <Section title="Messages">
        <Switch name="Suggested replies" isOn={suggests} onChange={onSuggests}>Suggests an answer when an agent asks you something. The question goes to the AI provider that this agent already uses.</Switch>
        {mail && <MailSwitch mail={mail} />}
      </Section>
      {signal && (
        <Section title="Signal">
          <div className="switch-row">
            <div><b>{SIGNAL_TEXT[signal.status]}</b><p className="hint">{signal.missing ? `${MISSING_TEXT[signal.missing]}. ` : ''}Write with your agents from your phone.</p></div>
            <button type="button" className="button" onClick={onSignal}>{signal.status === 'off' ? 'Connect Signal' : 'Manage Signal'}</button>
          </div>
          {hasPhone(signal) && (
            <div className="switch-row">
              <div><b>When messages go to your phone</b><p className="hint">Automatic: when you haven’t clicked, typed or scrolled on this page for the chosen time. They stop as soon as you do. Never: only after you write from your phone.</p></div>
              <div className="phone-when"><PhoneSwitch timing={signal.timing} withMinutes /></div>
            </div>
          )}
        </Section>
      )}
      {places && (
        <Section title="Agents on this computer">
          <PlaceList places={places} />
          <p className="hint">Copilot inside VS Code can’t be connected, only the program <code>copilot</code> in a terminal.</p>
        </Section>
      )}
    </div>
  )
}
