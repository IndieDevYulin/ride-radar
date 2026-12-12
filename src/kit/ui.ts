// Even Realities mobile UI kit helpers (src/kit/ui.ts).
// Pure TypeScript, zero external dependencies, pure ASCII.
// Inline pixel-stepped SVG icons matching Even's dotted/pixelated iconography.

export type EvIconName =
  | 'back'
  | 'chevron'
  | 'plus'
  | 'check'
  | 'more'
  | 'settings'
  | 'close'
  | 'refresh'

function pxSvg(viewBox: string, rects: ReadonlyArray<readonly [number, number, number?, number?]>, size = 18): string {
  const body = rects
    .map(([x, y, w = 1, h = 1]) => `<rect x="${x}" y="${y}" width="${w}" height="${h}"/>`)
    .join('')
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="${viewBox}" fill="currentColor" shape-rendering="crispEdges" aria-hidden="true">${body}</svg>`
}

export const EV_ICONS: Readonly<Record<EvIconName, string>> = {
  // Left-pointing stepped pixel chevron (<)
  back: pxSvg('0 0 15 15', [
    [9, 2], [8, 3], [7, 4], [6, 5], [5, 6], [4, 7],
    [5, 8], [6, 9], [7, 10], [8, 11], [9, 12],
  ], 20),

  // Right-pointing stepped pixel chevron (>)
  chevron: pxSvg('0 0 15 15', [
    [5, 2], [6, 3], [7, 4], [8, 5], [9, 6], [10, 7],
    [9, 8], [8, 9], [7, 10], [6, 11], [5, 12],
  ], 16),

  // Crisp 1px pixel plus (+)
  plus: pxSvg('0 0 15 15', [
    [7, 2, 1, 11],
    [2, 7, 11, 1],
  ], 18),

  // Stepped pixel checkmark
  check: pxSvg('0 0 15 15', [
    [2, 7], [3, 8], [4, 9], [5, 10],
    [6, 9], [7, 8], [8, 7], [9, 6], [10, 5], [11, 4], [12, 3],
  ], 18),

  // Three horizontal pixel dots (...)
  more: pxSvg('0 0 16 16', [
    [2, 7, 2, 2],
    [7, 7, 2, 2],
    [12, 7, 2, 2],
  ], 18),

  // Pixel cog / settings gear
  settings: pxSvg('0 0 15 15', [
    // Cardinal teeth
    [6, 1, 3, 2], [6, 12, 3, 2], [1, 6, 2, 3], [12, 6, 2, 3],
    // Diagonal teeth
    [3, 3, 2, 2], [10, 3, 2, 2], [3, 10, 2, 2], [10, 10, 2, 2],
    // Ring
    [5, 3, 5, 1], [5, 11, 5, 1], [3, 5, 1, 5], [11, 5, 1, 5],
    [4, 4, 1, 1], [10, 4, 1, 1], [4, 10, 1, 1], [10, 10, 1, 1],
    // Inner hole rim
    [6, 5, 3, 1], [6, 9, 3, 1], [5, 6, 1, 3], [9, 6, 1, 3],
  ], 18),

  // Stepped pixel close (x)
  close: pxSvg('0 0 15 15', [
    [3, 3], [4, 4], [5, 5], [6, 6], [7, 7], [8, 8], [9, 9], [10, 10], [11, 11],
    [11, 3], [10, 4], [9, 5], [8, 6], [6, 8], [5, 9], [4, 10], [3, 11],
  ], 18),

  // Stepped pixel circular refresh arrow
  refresh: pxSvg('0 0 15 15', [
    // Top arc + right arrowhead
    [5, 2, 5, 1], [3, 3, 2, 1], [10, 3, 2, 1],
    [11, 2, 1, 3], [9, 4, 3, 1],
    // Left arc
    [2, 4, 1, 7],
    // Bottom arc
    [3, 11, 2, 1], [5, 12, 5, 1], [10, 11, 2, 1],
    // Right lower tail
    [12, 8, 1, 3],
  ], 18),
}

export function evIcon(name: EvIconName, size?: number): string {
  const svg = EV_ICONS[name]
  if (size === undefined) return svg
  return svg.replace(/width="\d+" height="\d+"/, `width="${size}" height="${size}"`)
}
