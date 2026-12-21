import { useSyncExternalStore } from 'react'

/**
 * Light or dark. The choice is kept in this browser; "system" follows the device. The class
 * `dark` on the page's root element switches the colours (see index.css).
 *
 * A small script in index.html sets the class before the page is first painted, so a dark page
 * never flashes white. It reads the same key and decides the same way: change both together.
 */

export const THEMES = ['system', 'light', 'dark'] as const
export type ThemeChoice = (typeof THEMES)[number]

const STORAGE_KEY = 'rochade.theme'
const SYSTEM_DARK = '(prefers-color-scheme: dark)'

/** What was stored, or "system" for nothing or anything unknown. */
export function parseTheme(value: string | null): ThemeChoice {
  return value === 'light' || value === 'dark' ? value : 'system'
}

export function isDark(choice: ThemeChoice, systemDark: boolean): boolean {
  return choice === 'dark' || (choice === 'system' && systemDark)
}

export function readTheme(): ThemeChoice {
  try {
    return parseTheme(localStorage.getItem(STORAGE_KEY))
  } catch {
    return 'system'
  }
}

function apply(): void {
  document.documentElement.classList.toggle('dark', isDark(readTheme(), window.matchMedia(SYSTEM_DARK).matches))
}

const listeners = new Set<() => void>()

function changed(): void {
  apply()
  for (const listener of listeners) listener()
}

export function setTheme(choice: ThemeChoice): void {
  try {
    if (choice === 'system') localStorage.removeItem(STORAGE_KEY)
    else localStorage.setItem(STORAGE_KEY, choice)
  } catch {
    // Storage is switched off: the choice cannot be kept, and the page stays as the device asks.
  }
  changed()
}

/** Follows the device while the choice is "system", and a choice made in another tab. Call once at start. */
export function startTheme(): void {
  apply()
  window.matchMedia(SYSTEM_DARK).addEventListener('change', changed)
  window.addEventListener('storage', (event) => {
    if (event.key === STORAGE_KEY || event.key === null) changed()
  })
}

function subscribe(listener: () => void): () => void {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function useTheme(): ThemeChoice {
  return useSyncExternalStore(subscribe, readTheme)
}
