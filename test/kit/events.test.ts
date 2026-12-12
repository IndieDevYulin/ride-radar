// The event map: what the glasses and the host send, as the words the shell takes. The ring's part came unchanged from an
// earlier app, where it was proven on the glasses; these tests hold the part that was added here, a pick in the app's
// entries of the glasses' own menu, to the SDK's own parser (evenHubEventFromJson, 0.0.16).
import test from 'node:test'
import assert from 'node:assert/strict'
import { evenHubEventFromJson, MenuItemClickEvent, OsEventTypeList } from '@evenrealities/even_hub_sdk'
import { menuPick, resolveAction } from '../../src/kit/events.ts'

test('a menu pick: the entry\'s id, from the event as the SDK parses it, in each spelling a host may use', () => {
  assert.equal(menuPick(evenHubEventFromJson({ type: 'menuItemClickEvent', jsonData: { itemID: 7 } })), 7)
  assert.equal(menuPick(evenHubEventFromJson({ type: 'menuItemClickEvent', jsonData: { itemID: '7' } })), 7, 'a number that came as text')
  assert.equal(menuPick(evenHubEventFromJson({ type: 'menu_item_click_event', data: { Item_ID: 4294967295 } })), 4294967295)
  assert.equal(menuPick({ menuItemClickEvent: new MenuItemClickEvent({ itemID: 2 }) }), 2)
})

test('a menu pick is never a ring gesture, and a ring gesture is never a menu pick', () => {
  const pick = evenHubEventFromJson({ type: 'menuItemClickEvent', jsonData: { itemID: 7 } })
  assert.equal(resolveAction(pick), 'unknown', 'not "tap": the shell would move the app')
  // a pick whose id is missing or cannot be one is no pick, and still no tap
  for (const itemID of [undefined, 0, -3, 1.5, 4294967296]) {
    const e = { menuItemClickEvent: new MenuItemClickEvent({ itemID }), jsonData: { itemID } }
    assert.equal(menuPick(e), null, String(itemID)); assert.equal(resolveAction(e), 'unknown', String(itemID))
  }
  const tap = evenHubEventFromJson({ type: 'sysEvent', jsonData: { eventType: OsEventTypeList.CLICK_EVENT } })
  assert.equal(menuPick(tap), null); assert.equal(resolveAction(tap), 'tap')
  assert.equal(menuPick(evenHubEventFromJson({ type: 'textEvent', jsonData: { eventType: OsEventTypeList.DOUBLE_CLICK_EVENT } })), null)
  assert.equal(menuPick({}), null)
})
