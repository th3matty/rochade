import { useSyncExternalStore } from 'react'

/**
 * Asking before an action that cannot be undone, and saying afterwards what happened. Any code
 * can call `confirmAction` and `toast`; the FeedbackHost in the app layout shows them.
 */

export type ConfirmRequest = {
  /** The question, short: "Delete this game?" */
  title: string
  /** What is affected and what goes with it. */
  description?: string
  /** The button that goes ahead, named after what it does. */
  confirm: string
  /** Marks the button for an action that removes something. */
  destructive?: boolean
}

export type Toast = { id: number; text: string; tone: 'done' | 'error' }

type State = { asking: (ConfirmRequest & { answer: (yes: boolean) => void }) | null; toasts: Toast[] }

/** How long a toast stays unless it is closed, in milliseconds. */
const TOAST_TIME = 6000

let state: State = { asking: null, toasts: [] }
let nextId = 1
const listeners = new Set<() => void>()

function set(next: State): void {
  state = next
  for (const listener of listeners) listener()
}

/** Asks in the app's dialog. Resolves to true only when the action's own button was pressed. */
export function confirmAction(request: ConfirmRequest): Promise<boolean> {
  // A question still open is answered with no: only one can be asked at a time.
  state.asking?.answer(false)
  return new Promise((resolve) => {
    const answer = (yes: boolean) => {
      if (state.asking?.answer === answer) set({ ...state, asking: null })
      resolve(yes)
    }
    set({ ...state, asking: { ...request, answer } })
  })
}

export function dismissToast(id: number): void {
  set({ ...state, toasts: state.toasts.filter((item) => item.id !== id) })
}

/** Says in a corner of the page what just happened; it leaves by itself after a few seconds. */
export function toast(text: string, tone: Toast['tone'] = 'done'): void {
  const id = nextId++
  set({ ...state, toasts: [...state.toasts, { id, text, tone }] })
  setTimeout(() => dismissToast(id), TOAST_TIME)
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useFeedback(): State {
  return useSyncExternalStore(subscribe, () => state)
}
