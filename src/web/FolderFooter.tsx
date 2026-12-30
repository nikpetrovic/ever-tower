import { useState } from 'react'
import { chooseFolder } from './api.ts'
import { FolderChoice } from './FolderChoice.tsx'

/** Where files are kept, and how to have them somewhere else. */
export function FolderFooter({ kind, dir, text, then }: { kind: 'roles' | 'workflows'; dir: string; text: string; /** What is left to do after a change. */ then: string }) {
  const [isChoosing, setChoosing] = useState(false)
  const [busy, setBusy] = useState(false)
  const [said, setSaid] = useState<{ text: string; isError: boolean } | null>(null)
  const save = async (chosen: string) => {
    setBusy(true)
    try {
      const { restarts } = await chooseFolder(kind, chosen)
      setChoosing(false)
      setSaid({ text: `Saved. ${restarts ? 'EverTower restarts.' : 'Restart EverTower.'} ${then} Files in the old folder stay where they are.`, isError: false })
    } catch (e) {
      setSaid({ text: e instanceof Error ? e.message : String(e), isError: true })
    } finally {
      setBusy(false)
    }
  }
  return (
    <footer>
      {isChoosing
        ? <FolderChoice tool={kind} from={dir} busy={busy} onChoose={(d) => void save(d)} onCancel={() => { setChoosing(false); setSaid(null) }} />
        : <p>{text} <code>{dir}</code> <button type="button" className="quiet" onClick={() => { setSaid(null); setChoosing(true) }}>Change folder</button></p>}
      {said && <p className={said.isError ? 'error' : 'role'} role={said.isError ? 'alert' : 'status'}>{said.text}</p>}
    </footer>
  )
}
