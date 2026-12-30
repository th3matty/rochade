/**
 * Training on a part of the repertoire cards: one opening or one line. The part is handed to
 * the training page under a short key in the address; the moves it names stay in this tab's
 * storage, so the address stays short and a reload keeps the part.
 */

export type TrainingPart = {
  /** What the part is called on the training page, e.g. "Italian Game". */
  label: string
  /** The repertoire moves whose cards belong to it. */
  refs: string[]
}

const key = (id: string) => `rochade.train.part.${id}`

/** Keeps a part for the training page and returns the key to open it with. */
export function savePart(part: TrainingPart): string {
  const id = crypto.randomUUID().slice(0, 8)
  sessionStorage.setItem(key(id), JSON.stringify(part))
  return id
}

/** The part kept under a key; null when this tab does not hold it (any more). */
export function readPart(id: string | undefined): TrainingPart | null {
  if (!id) return null
  try {
    const value = JSON.parse(sessionStorage.getItem(key(id)) ?? 'null') as Partial<TrainingPart> | null
    return value && typeof value.label === 'string' && Array.isArray(value.refs) ? { label: value.label, refs: value.refs.filter((ref): ref is string => typeof ref === 'string') } : null
  } catch {
    return null
  }
}
