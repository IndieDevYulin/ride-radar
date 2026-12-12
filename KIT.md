# The kit: what every Even Hub app of ours starts from

The kit is what an app needs whatever it shows: the app's life on the glasses, the queues that carry text and pictures, the clock, timers, a fetch, and the gate before a pack. It is written and tested in one place, the kit's home (`kit.json` names it: the test app Lens Tests). An app holds a **tracked copy**: the files are copied in, with a record of the commit of the home they came from, and the app's own tests fail when a kit file there has been changed.

The kit's home is itself an app on the kit. In any app on the kit, `src/run.ts` (the app on the kit's shell) and `src/main.ts` (the wiring) are the worked example.

## Start an app

1. Make the app's folder with its own `package.json` (the SDK pinned to the exact version, `"type": "module"`), `tsconfig.json`, `vite.config.ts` (`base: './'`), `index.html`, `app.json` and `src/vite-env.d.ts`. Copying these six from an app that is on the kit already and changing the names is the quick way. In `app.json`, `author` stays `"IndieDevYulin"` (rule 12). The kit needs `typescript`, `vite` and `@types/node` as dev dependencies.
2. In the kit's home, with the kit committed: `node scripts/kit/sync.mjs ../<app folder>`. It copies the kit and writes `kit.lock.json` in the app.
3. In the app's `package.json`:
   - `"test": "node --test test/*.test.ts test/kit/*.test.ts"`
   - `"build": "tsc --noEmit && vite build && node scripts/kit/check-dist.mjs"`
   - `"pack": "node scripts/kit/check-dist.mjs && evenhub pack app.json dist -o <name>.ehpk --sdk-ver <the SDK version>"`
4. Write the app (next section). `npm test` runs the kit's tests too.
5. To take a newer kit: sync again, run the tests and the build (the build type-checks the kit's files under the app's own compiler settings, which `npm test` does not), commit. Never edit a file under `src/kit`, `test/kit` or `scripts/kit` in the app. Change it in the kit's home, with a test, and sync. The kit's home is type-checked with `strict` and `noUncheckedIndexedAccess`, the strictest settings an app on the kit uses: run `npx tsc --noEmit` there before a sync.

## What the kit holds, and what the app writes

| Kit file | What it gives | The app writes |
|--|--|--|
| `src/kit/shell.ts` | the app's life: first screen, attach, create or rebuild the page, another layout, send everything again, save, repair, waking after a sleep, root double tap, `update()` for a value from outside, the app's entries in the glasses' own menu | an `AppDef`: its state as pure functions (`start`, `restore`, `save`, `gesture`, `back`, `tick`, `wake`) and `view()`, which says which layout, each box's text and which picture. If it wants entries in the glasses' menu: `menu()` and `menuPick()` |
| `src/kit/layouts.ts` | two layouts (a picture with a caption; text over the whole width), `pageLines`, `pageText` | its own layouts if these two do not fit: a function from texts to boxes |
| `src/kit/transport.ts` | the queues for text, pictures and saved state, the frame loop, `checkPage`, `checkMenu` | nothing |
| `src/kit/glasses.ts` | the SDK's bridge as a `Host`, the clock from two timers with its `sleep`, `connect`, `appFile` | `main.ts`: the phone page, and about ten lines of wiring. The page learns whether there are glasses from the shell (`ui.glasses(on)`), not from `connect` |
| `src/kit/events.ts` | ring and touch events as `up`, `down`, `tap`, `back`; a pick in the glasses' menu as the picked entry's id | nothing |
| `src/kit/timers.ts` | several timers at once, each kept by its end time; `countdown`, `timerText`, `clockTime`, `span` | where a timer starts and what its end means |
| `src/kit/net.ts` | `fetchJson` (a time limit, retries), and `Kept`: no data, fresh, or "old data, from 14:02" | the address, `parse` for the answer's shape, when to ask again, and `update()` on the shell when the answer comes |
| `src/kit/textw.ts` | text width by estimate, `wrapPx` | nothing |
| `src/kit/ui.css`, `src/kit/ui.ts` | Even Realities phone-page design tokens (`--ev-*`), components (`.ev-*`), and pixel-stepped SVG icons (`EV_ICONS`, `evIcon`) | import `src/kit/ui.css` on the phone page and compose screens from `.ev-*` classes |
| `scripts/kit/check-dist.mjs` | the gate before a pack | nothing |
| `scripts/kit/sync.mjs`, `scripts/kit/kit-lib.mjs`, `kit.json` | the tracked copy | nothing |
| `test/kit/*` | the kit's tests, and `fakes.ts`: a clock that can sleep and a host whose calls can be slow, refused or silent | its own tests, with the same fakes |

## Rules an app must keep

Each rule names what holds it. "The app" means: write a test for it in the app.

1. **The first screen is never black.** `AppDef.first` has text in every visible box. The shell creates the page with it before anything is read. (The shell; the app, for the text.)
2. **A double tap at the root asks to exit.** `back()` returns the state one level up, or `null` at the root; the shell then calls the system's exit dialog. Never close without the dialog. (The shell.)
3. **Every gesture changes something on the lens**, the two ends of a list included. (The app.)
4. **State is saved by name and by end time.** A page or a step is saved by its name, never by its position in a list. A timer is saved by its end time, never by what is left. `restore` must take anything: missing, broken, from a newer version. (`timers.ts`; the app, for `restore`.)
5. **Nothing counts ticks.** `tick` and `view` read the wall clock. The phone page may sleep while the phone is locked, and `wake` must put a mark in the state so the view can say so. Show a countdown's end time beside its count (`timerText`). (The shell; the app.)
6. **Nothing stops on "background".** The host also sends it when its own menu closes. Save there, nothing else. (The shell.)
7. **Text is measured before it is paged.** `pageText`, or `wrapPx` and then `pageLines`. A text box takes at most 1000 characters when a page is made and 2000 in an update; `checkPage` and the shell's note say when a page breaks a limit. Stay about a tenth short of the box, because the widths are an estimate until the lens font is measured. (The app.)
8. **No secrets in the pack.** Anything in the `.ehpk` can be read by whoever has the app. A key lives on a server that the app calls. (`check-dist`.)
9. **Hosts are whitelisted in `app.json`**: one full `https://` origin per entry, under the `network` permission. The phone blocks any other address without a word, and the simulator does not. The server must also allow the WebView (CORS). (`check-dist`, for the whitelist.)
10. **No engine code in an app, and no hand in a picture.** Pictures are files made and checked at build time by a picture engine, which stays a dev dependency and never ships. (`check-dist`; the app's picture script.)
11. **One picture send at a time, one text call at a time.** The app does not call the bridge: everything goes through the shell. (The shell.)
12. **The author in `app.json` is `"IndieDevYulin"`.** That field is shown with the app, so it is the public developer name and never a person's own name. The same goes for the page title and anything on the phone page. The check before a pack fails on any other value. To publish under another developer name, change it in one place, `AUTHOR` in `scripts/kit/check-dist.mjs` in the kit's home, and sync. (`check-dist`.)

## A bridge is not yet glasses

In a plain desktop browser SDK 0.0.16's `waitForEvenAppBridge()` resolves at once, and its bridge refuses every call (found in an app on the kit, confirmed in headless Chrome, 2026-12-08). So the shell counts the glasses as there only when the bridge has taken a page.

- Until then the phone page runs alone: the state is kept in the browser's storage, the shell says so once in the notes, and `ui.glasses(false)` tells the page (turn the page's own keys on there).
- The bridge is asked for the page again every 5 s, quietly. Real glasses that were not ready are picked up then: `ui.glasses(true)`, the state saved on them is read (unless the user has already acted), and everything is sent.
- So an app can be tried on the desk: `npm run build`, serve `dist`, open it in a browser. Never show "glasses connected" because a bridge exists.

## The glasses' own menu

The glasses have a menu of their own that the wearer opens over any app (Even's docs: a tap, then a hold). From SDK 0.0.16 an app may put up to ten entries of its own into it (`menuObject` on the page; a pick comes back as `menuItemClickEvent`). It is the place for a setting that has no room in the ring's four gestures, such as a choice of units. Kit 0.2.8 carries it:

- **The app says its entries for a state**: `AppDef.menu(state, now)` returns `{ id, name }[]`. The shell sends them with every page it makes, the first one included, so a rebuild never takes them away by leaving them out (which is how the SDK clears a menu).
- **A pick comes back with the entry's id**: `connect()` hands it to `app.menu(id)`, the shell calls `AppDef.menuPick(state, id, now)`, saves and shows the new state. An app that wraps the shell in an object of its own (its own `action`, `tick`) must pass `menu` on too, or picks are dropped without a word.
- **When the entries change, the page is made again** with the new ones, so a name can say what a pick does now ("Units: use feet", then "Units: use meters"). Making a page again empties its image boxes and every picture is sent again, so entries must not change with the clock.
- **A pick may come late**, after the entries have changed. Give each thing a pick can do an id of its own (1 = to metres, 2 = to feet, never one id for "the other one"): a late pick then still does what its entry said.
- **The rules** (`checkMenu`, and `checkPage(page, menu)`): at most 10 entries; each id a whole number from 1 to 4294967295 that no other entry has; each name 1 to 32 bytes of UTF-8, not characters. The SDK refuses a whole page for one bad entry, so the shell leaves entries that break a rule out, all of them, says so in the notes, and makes the page without them: a bad menu never costs the lens its page. Test the app's entries with `checkMenu` in the app.
- **Keep a name to 20 characters.** In the simulator the menu is a panel over the left half of the lens, and a name is cut after about 21 characters ("Units: switch to met…"). How wide it is on the glasses is not known.
- **Give the phone page the same switch.** Nobody on this project has opened this menu on real glasses yet (2026-12-09). A setting that lives only there may be out of the user's reach.

What the simulator showed (0.9.5, 2026-12-09, `node scripts/menu/run.mjs` in the kit's home): its input `context_menu` opens the menu with the app's entries, the one in focus brighter; `up` and `down` move the focus and do not reach the app; `click` picks, and the app gets the id; `double_click` closes it with no pick. The app gets "foreground" when the menu opens and "background" when it closes, after the pick. A rebuild sent in answer to a pick was taken, and the next menu had the new entries. A page rebuilt without entries has an empty menu. A long press, alone or after a tap, did not open the menu there: it came to the app as a long press.

Not known until someone wears it: how the menu is opened on the glasses and what else stands in it; how a name of 32 bytes is drawn; whether a rebuild sent while the menu is closing is always taken (if not, the shell's repair makes the page again within 5 s); what the lens shows under the open menu.

## Limits, and what they rest on

| Limit | Value | Rests on |
|--|--|--|
| a picture send | 8 s, then 2 more tries (after waits of 0.4 s and 0.8 s) | real glasses, 2026-12-08: pictures of 120 to 310 bytes took a median of 158 ms, the first one 745 ms. The test app's pictures are 310 to 1489 bytes. The limit is far above that on purpose: too high costs a slow recovery once, too low means a large picture never shows. Lower it when sends of full pictures have been measured |
| a text call, a save, a page | 5 s, then 2 more tries | the same reading |
| repair after a failure | every 5 s | not measured |
| a sleep | 10 s without a clock tick | both timers ticked once a second for 321 s on an iPhone; whether the phone was locked then is not known |
| a fetch | 8 s, then 2 more tries (after waits of 0.5 s and 1 s) | not measured. The lens shows old data meanwhile |
| the size of `dist` | under 2 MB, unless the app's `package.json` says `"lensKit": { "distMaxBytes": N }` (2 MB to 50 MB) | a judgement, not a store rule we know of: a phone-side web bundle should be small. An app whose pictures are its content may set more: its pictures go to the glasses one step at a time, not at install (Sous Chef's fifty recipes, 0.3.0, set 5 MB). The setting is in `package.json` because `kit.json` is a kit file, copied over by every sync (`check-dist`) |

**A count on the lens can stand still for up to 5 s in the simulator, once in a long while.** Seen once (one app's simulator walk, 2026-12-08, with a second simulator running on the same Mac): a text call and a picture send were posted 3 ms apart, and then neither queue posted anything for 4.4 s while the clock kept ticking, which is what an answer that does not come looks like. It could not be made to happen again: 120 pairs of calls straight to the bridge, 0 to 100 ms apart in both orders, were all answered within 8 ms (a probe kept in the kit's home), and so were 182 calls of the app itself. So the cause is not known; the kit's queues were read and tested for it and are not it. What bounds it is the time limit above: after 5 s the text is sent again. A walk step that waits for a text to change by itself should allow 7 s. On real glasses it is not measured: on the test app's animation page at 8 frames, the line "Frame 1 of 8" should count on with the picture for a minute and never stand still for about 5 s while the picture moves.

## Left out, because an app has to shape it

- **What the pages are**, their gestures and their texts.
- **A list.** The kit has no list layout. A list is a text layout whose rows the app draws, with its own mark for the chosen row. Even's own list container is not in the kit: this review has not seen its events and limits on the glasses.
- **Where several pictures stand on a page.** The kit's two layouts have one image box or none. A layout of the app's own may have up to four (the lens's limit): `view()` then names a picture for each box by the box's name (`pictures`), the shell sends each box its picture, one at a time, and per box only the newest waits. The first image box is still `picture`'s and the loop's. A box the view does not name is sent nothing, so name a blank picture of the box's size where a box is empty. Measured in the simulator only; how long four sends take on the glasses is not known (the first reading was a median of 158 ms a picture).
- **Long press.** The shell passes `up`, `down`, `tap` and `back` to the app. (On the glasses a tap and then a hold belongs to the glasses' own menu; see above.)
- **When to fetch**: on a timer, on a gesture, on waking. The kit gives the fetch and the record, not the schedule.
- **A settings page on the phone**, and anything else on the phone page.
- **Announcing a timer's end while the phone is locked.** If the page sleeps, nothing on the lens changes until it wakes. That needs Even's notification path, which is not tested here.
- **Text width in the real lens font.** `textw.ts` is an estimate from the simulator. Whether to use `@evenrealities/pretext` for it is not decided.
- **The simulator walk** (an app's `scripts/walk.mjs`). Its steps are the app's pages: copy one from an app on the kit and write the app's steps.
- **The build test** (an app's `test/build.test.ts`). It names the app's own `app.json`: copy one from an app on the kit and change the names.
