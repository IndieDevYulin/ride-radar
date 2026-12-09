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
5. To take a newer kit: sync again, run the tests, commit. Never edit a file under `src/kit`, `test/kit` or `scripts/kit` in the app. Change it in the kit's home, with a test, and sync.

## What the kit holds, and what the app writes

| Kit file | What it gives | The app writes |
|--|--|--|
| `src/kit/shell.ts` | the app's life: first screen, attach, create or rebuild the page, another layout, send everything again, save, repair, waking after a sleep, root double tap, `update()` for a value from outside | an `AppDef`: its state as pure functions (`start`, `restore`, `save`, `gesture`, `back`, `tick`, `wake`) and `view()`, which says which layout, each box's text and which picture |
| `src/kit/layouts.ts` | two layouts (a picture with a caption; text over the whole width), `pageLines`, `pageText` | its own layouts if these two do not fit: a function from texts to boxes |
| `src/kit/transport.ts` | the queues for text, pictures and saved state, the frame loop, `checkPage` | nothing |
| `src/kit/glasses.ts` | the SDK's bridge as a `Host`, the clock from two timers with its `sleep`, `connect`, `appFile` | `main.ts`: the phone page, and about ten lines of wiring. The page learns whether there are glasses from the shell (`ui.glasses(on)`), not from `connect` |
| `src/kit/events.ts` | ring and touch events as `up`, `down`, `tap`, `back` | nothing |
| `src/kit/timers.ts` | several timers at once, each kept by its end time; `countdown`, `timerText`, `clockTime`, `span` | where a timer starts and what its end means |
| `src/kit/net.ts` | `fetchJson` (a time limit, retries), and `Kept`: no data, fresh, or "old data, from 14:02" | the address, `parse` for the answer's shape, when to ask again, and `update()` on the shell when the answer comes |
| `src/kit/textw.ts` | text width by estimate, `wrapPx` | nothing |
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

## Limits, and what they rest on

| Limit | Value | Rests on |
|--|--|--|
| a picture send | 8 s, then 2 more tries (after waits of 0.4 s and 0.8 s) | real glasses, 2026-12-08: pictures of 120 to 310 bytes took a median of 158 ms, the first one 745 ms. The test app's pictures are 310 to 1489 bytes. The limit is far above that on purpose: too high costs a slow recovery once, too low means a large picture never shows. Lower it when sends of full pictures have been measured |
| a text call, a save, a page | 5 s, then 2 more tries | the same reading |
| repair after a failure | every 5 s | not measured |
| a sleep | 10 s without a clock tick | both timers ticked once a second for 321 s on an iPhone; whether the phone was locked then is not known |
| a fetch | 8 s, then 2 more tries (after waits of 0.5 s and 1 s) | not measured. The lens shows old data meanwhile |

**A count on the lens can stand still for up to 5 s in the simulator, once in a long while.** Seen once (one app's simulator walk, 2026-12-08, with a second simulator running on the same Mac): a text call and a picture send were posted 3 ms apart, and then neither queue posted anything for 4.4 s while the clock kept ticking, which is what an answer that does not come looks like. It could not be made to happen again: 120 pairs of calls straight to the bridge, 0 to 100 ms apart in both orders, were all answered within 8 ms (a probe kept in the kit's home), and so were 182 calls of the app itself. So the cause is not known; the kit's queues were read and tested for it and are not it. What bounds it is the time limit above: after 5 s the text is sent again. A walk step that waits for a text to change by itself should allow 7 s. On real glasses it is not measured: on the test app's animation page at 8 frames, the line "Frame 1 of 8" should count on with the picture for a minute and never stand still for about 5 s while the picture moves.

## Left out, because an app has to shape it

- **What the pages are**, their gestures and their texts.
- **A list.** The kit has no list layout. A list is a text layout whose rows the app draws, with its own mark for the chosen row. Even's own list container is not in the kit: this review has not seen its events and limits on the glasses.
- **More than one picture on a page.** A layout has at most one image box.
- **Long press.** The shell passes `up`, `down`, `tap` and `back` to the app.
- **When to fetch**: on a timer, on a gesture, on waking. The kit gives the fetch and the record, not the schedule.
- **A settings page on the phone**, and anything else on the phone page.
- **Announcing a timer's end while the phone is locked.** If the page sleeps, nothing on the lens changes until it wakes. That needs Even's notification path, which is not tested here.
- **Text width in the real lens font.** `textw.ts` is an estimate from the simulator. Whether to use `@evenrealities/pretext` for it is not decided.
- **The simulator walk** (an app's `scripts/walk.mjs`). Its steps are the app's pages: copy one from an app on the kit and write the app's steps.
- **The build test** (an app's `test/build.test.ts`). It names the app's own `app.json`: copy one from an app on the kit and change the names.
