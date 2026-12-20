import { useEffect, useRef } from 'react'
import type { TreeStep } from './game-tree'

const KEYS: Record<string, TreeStep> = {
  ArrowLeft: 'previous',
  ArrowRight: 'next',
  ArrowUp: 'variationBefore',
  ArrowDown: 'variationAfter',
  Home: 'first',
  End: 'last',
}

/** Arrow keys, Home and End walk a move tree, unless the user is typing in a field. */
export function useTreeKeys(step: (to: TreeStep) => void): void {
  const stepRef = useRef(step)
  useEffect(() => {
    stepRef.current = step
  }, [step])
  useEffect(() => {
    function onKey(event: KeyboardEvent) {
      const target = event.target as HTMLElement
      if (target.tagName === 'INPUT' || target.tagName === 'TEXTAREA') return
      const to = KEYS[event.key]
      if (!to) return
      stepRef.current(to)
      event.preventDefault()
    }
    window.addEventListener('keydown', onKey)
    return () => window.removeEventListener('keydown', onKey)
  }, [])
}
