import { useCallback, useEffect, useState } from 'react'
import type { PortraitState } from '../shared/types.ts'
import { createPortraits, loadPortraits } from './api.ts'

const EVERY_MS = 2000
const NOTHING: PortraitState = { photos: [], canCreate: false, making: null, problem: null }
export interface Created extends PortraitState { create: () => void }

/** The photos that were created here, and those being created while the window is open. */
export function useCreated(first: PortraitState | undefined): Created {
  const [state, setState] = useState(first ?? NOTHING)
  const isAsked = first !== undefined
  const isMaking = state.making !== null
  useEffect(() => {
    if (!isAsked) return
    let isGone = false
    // A look that fails is made again: this must never get in the way of adding someone.
    const look = () => void loadPortraits().then((next) => { if (!isGone) setState(next) }).catch(() => undefined)
    look()
    const timer = isMaking ? setInterval(look, EVERY_MS) : undefined
    return () => { isGone = true; clearInterval(timer) }
  }, [isAsked, isMaking])
  const create = useCallback(() => {
    createPortraits().then(setState).catch((e: Error) => setState((s) => ({ ...s, problem: e.message })))
  }, [])
  return { ...state, create }
}
