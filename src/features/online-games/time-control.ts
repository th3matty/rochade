/**
 * A PGN time control as players say it: "600" is "10+0", "180+2" is "3+2", "90+1" is "1.5+1".
 * A daily game ("1/86400", one move per so many seconds) gives the days per move instead.
 */
export function readTimeControl(control: string | null): { clock: string } | { days: number } | null {
  const daily = control?.match(/^1\/(\d+)$/)
  if (daily) return { days: Math.max(1, Math.round(Number(daily[1]) / 86_400)) }
  const live = control?.match(/^(\d+)(?:\+(\d+))?$/)
  if (!live) return null
  const minutes = Math.round((Number(live[1]) / 60) * 10) / 10
  return { clock: `${minutes}+${live[2] ?? '0'}` }
}
