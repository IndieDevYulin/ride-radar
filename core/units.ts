// units — the two ways this app writes a distance: feet and miles, or metres and kilometres. Pure.
//
// Everything inside the app is in metres: positions, distances, the radar's radius. A unit is only how a number is
// written, with one exception, the radar's radii: a ring must be a round number in the unit it is labelled in, so each
// unit has its own ladder of radii (below).
//
// The conversions are exact by definition (the international foot and mile, 1959): 1 ft = 0.3048 m, 1 mi = 1609.344 m.

export type Unit = 'ft' | 'm'
export const FT = 0.3048
export const MI = 1609.344

/** The radii the radar may use, in metres, smallest first, by the unit they are shown in.
 *  m:  500 m, 1 km, 2 km, 4 km, 8 km.
 *  ft: 1,500 ft, 3,000 ft, 1 mi, 2 mi, 4 mi. Each is the largest round number that is not larger than the metric radius
 *      at the same step (1,640 ft, 3,281 ft, 1.24 mi, 2.49 mi, 4.97 mi), and whose half is round too (the half-way ring:
 *      750 ft, 1,500 ft, 0.5 mi, 1 mi, 2 mi). So a circle in feet or miles never shows a place the metric circle of its
 *      step would not: whatever was asked of a data source for the metric circle covers it. */
export const LADDERS: Record<Unit, readonly number[]> = {
  m: [500, 1000, 2000, 4000, 8000],
  ft: [1500 * FT, 3000 * FT, 1 * MI, 2 * MI, 4 * MI].map((m) => Math.round(m * 1000) / 1000),   // 457.2, 914.4, 1609.344, 3218.688, 6437.376
}

/** The metric radius a radius stands for: itself, or for a radius of the feet ladder the metric one at the same step.
 *  What depends on how wide the circle is in the world (how often a picture is due) is decided by it. */
export function metricStep(radiusM: number): number {
  const i = LADDERS.ft.indexOf(radiusM)
  return i < 0 ? radiusM : LADDERS.m[i]!
}

const thousands = (n: number): string => String(n).replace(/\B(?=(\d{3})+$)/g, ',')

/** A radius or a ring's range, for a label: "500 m", "1 km", "2.5 km"; "1,500 ft", "750 ft", "0.5 mi", "1 mi".
 *  In feet and miles: miles from one mile on, and for a half mile or more that is a whole number of tenths of a mile
 *  ("0.5 mi", not "2,640 ft"); otherwise feet, to the nearest ten. */
export function fmtRange(m: number, unit: Unit = 'm'): string {
  if (unit === 'm') return m >= 1000 ? `${+(m / 1000).toFixed(1)} km` : `${Math.round(m)} m`
  const mi = m / MI, tenths = mi * 10
  if (mi >= 1 - 1e-9 || (mi >= 0.5 - 1e-9 && Math.abs(tenths - Math.round(tenths)) < 1e-6)) return `${+mi.toFixed(1)} mi`
  return `${thousands(Math.round(m / FT / 10) * 10)} ft`
}

/** under this many feet a distance is written in feet, from it on in miles */
export const FEET_UNTIL = 1000

/** A vehicle's distance, short enough for a list row: "170m", "1.2km"; "560ft", "0.2mi".
 *  Rounded to the nearest ten in both units ("560ft", "170m"): a dot's place is an estimate between two stops, and a
 *  single foot or metre would claim more than is known. "<10ft" and "<10m" for what rounds to nothing. From 1,000 ft
 *  on, miles with one decimal ("0.2mi" is the first: 1,000 ft is 0.19 mi); from 1,000 m on, kilometres with one. */
export function fmtDist(m: number, unit: Unit = 'm'): string {
  if (unit === 'm') { const r = Math.round(m / 10) * 10; return r >= 1000 ? `${(m / 1000).toFixed(1)}km` : r < 10 ? '<10m' : `${r}m` }
  const ft = Math.round(m / FT / 10) * 10
  if (ft >= FEET_UNTIL) return `${(m / MI).toFixed(1)}mi`
  return ft < 10 ? '<10ft' : `${ft}ft`
}
