// Taken unchanged from an earlier app (2026-12-08), where it was proven on the glasses.
// Ring and touch events resolved to the four words of the input grammar (up, down, tap, back),
// plus lifecycle. The resolution handles
// the firmware quirks: CLICK_EVENT is 0 and drops off the protobuf wire as undefined, some
// hosts send eventType as a numeric string, and the simulator sends a bare {sysEvent: {}} for a tap.

import { OsEventTypeList, type EvenHubEvent } from '@evenrealities/even_hub_sdk'

export type GlassesAction = 'up' | 'down' | 'tap' | 'back' | 'long' | 'release' | 'foreground' | 'background' | 'exit' | 'unknown'

const OS_TO_ACTION: Partial<Record<number, GlassesAction>> = {
  [OsEventTypeList.CLICK_EVENT]: 'tap',
  [OsEventTypeList.SCROLL_TOP_EVENT]: 'up',
  [OsEventTypeList.SCROLL_BOTTOM_EVENT]: 'down',
  [OsEventTypeList.DOUBLE_CLICK_EVENT]: 'back',
  [OsEventTypeList.FOREGROUND_ENTER_EVENT]: 'foreground',
  [OsEventTypeList.FOREGROUND_EXIT_EVENT]: 'background',
  [OsEventTypeList.LONG_PRESS_EVENT]: 'long',
  // The hold's release, seen on the glasses 2026-10-26 as a jsonData event after each hold.
  [OsEventTypeList.LONG_PRESS_RELEASE_EVENT]: 'release',
  [OsEventTypeList.SYSTEM_EXIT_EVENT]: 'exit',
  [OsEventTypeList.ABNORMAL_EXIT_EVENT]: 'exit',
}

function fromType(et: OsEventTypeList | undefined | null): GlassesAction {
  // CLICK_EVENT = 0 is falsy: check for undefined explicitly.
  if (et === undefined || et === null) return 'unknown'
  return OS_TO_ACTION[et] ?? 'unknown'
}

function coerce(raw: unknown): OsEventTypeList | undefined {
  const normalized = OsEventTypeList.fromJson(raw)
  if (normalized !== undefined) return normalized
  const n = Number(raw)
  if (n === n && n in OsEventTypeList) return n as OsEventTypeList // NaN !== NaN
  return undefined
}

export function resolveAction(event: EvenHubEvent): GlassesAction {
  const typed = event.listEvent ?? event.textEvent ?? event.sysEvent
  if (typed && typed.eventType !== undefined && typed.eventType !== null) return fromType(typed.eventType)
  if (event.audioEvent) return 'unknown'
  if (event.jsonData) {
    const j = event.jsonData as Record<string, unknown>
    const raw = j['eventType'] ?? j['event_type'] ?? j['Event_Type'] ?? j['EventType']
    if (raw !== undefined && raw !== null) {
      const et = coerce(raw)
      if (et !== undefined) return fromType(et)
    }
  }
  // A bare sysEvent with no eventType is a tap (simulator and some firmware paths). A list or text
  // event whose eventType dropped off the wire is a click too: CLICK_EVENT is 0, which protobuf omits
  // (the menu page's native list sends its taps this way; unverified on the glasses).
  if (event.sysEvent || event.listEvent || event.textEvent) return 'tap'
  return 'unknown'
}
