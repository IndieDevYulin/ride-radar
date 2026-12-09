// textw — how wide a line of text is on the lens, in pixels, as an estimate. The lens has one proportional font and Even does
// not publish its metrics. The table comes from an earlier app: measured in the Even Hub simulator 0.9.5 on
// 2026-10-27, runs of 10 to 20 of each character. It has NOT been measured on the glasses: the test app's Characters page
// has a width ruler to do that. Until then, wrap with a margin. Even's own measuring library is
// @evenrealities/pretext; an app that must fit text exactly should use it.
const W: Record<string, number> = {}
const set = (chars: string, w: number) => { for (const c of chars) W[c] = w }
set(' ', 5)
set("il|!.,:;'`I", 5)
set('tjf()[]{}"/\\', 6.5)
set('r', 7)
set('*^+=<>~_?-', 10)
set('0123456789$', 12)
set('abdeghknopqsuvxyzc', 10.5)
set('mw', 16)
set('ABCDGHKNOPQRUVXYZ&#', 12.5)
set('EFJLST', 10.5)
set('MW%@', 16.5)
set('·', 5)
set('•°¦', 9)
set('…', 10)
set('–', 11)
set('—', 20)
set('→←↑↓»«', 17.5)
set('●○◉◆◇■□▶▷◀▲▼★✓✗', 20)
set('─│█▓▒░▀▄▌▐▁▂▃▅▆▇', 19)
/** a character not in the table: counted wide, so an unknown character can make a line wrap early but never overflow */
export const UNKNOWN_W = 16

/** A line's estimated width on the lens, in pixels. */
export function textW(s: string): number { let n = 0; for (const c of s) n += W[c] ?? UNKNOWN_W; return n }

/** Wrap to lines of at most `w` estimated pixels, at spaces; a word wider than a line is cut. */
export function wrapPx(s: string, w: number): string[] {
  const lines: string[] = []
  let line = ''
  for (const word of s.split(' ').filter(Boolean)) {
    const tryLine = line ? `${line} ${word}` : word
    if (textW(tryLine) <= w) { line = tryLine; continue }
    if (line) lines.push(line)
    line = word
    while (textW(line) > w) { const cs = [...line]; let k = cs.length; while (k > 1 && textW(cs.slice(0, k).join('')) > w) k--; lines.push(cs.slice(0, k).join('')); line = cs.slice(k).join('') }
  }
  if (line) lines.push(line)
  return lines
}
