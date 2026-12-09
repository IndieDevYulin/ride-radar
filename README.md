# Ride Radar

An app for Even G2 glasses: **every bus, tram and train near you as a dot on a north-up radar**, with the nearest ones named beside it. It is an entry for the Transit track of Even's "Create with Even Hub" challenge.

**Version 0.1.0 runs on recorded data.** It replays one answer of the [Transitous](https://transitous.org) service for San Francisco, seen from two street corners, and says RECORDED on the lens and on the phone page. A live source is written and tested, but it is not in the built app, and it has never sent a request to Transitous. See "Before a live mode".

Two things are here:

- **the glasses app** (`src/`, `index.html`, `app.json`), built on a shared app skeleton (`src/kit`, described in `KIT.md`), packed as `ride-radar.ehpk`;
- **a web demo** (`demo/`), the first form of the idea, which paints the same pages in a browser.

Both run the same pure code in `core/`.

This app was built with AI coding tools under the developer's direction. The licence is MIT.

## What it looks like

Three frames from Even's glasses simulator, on the recorded San Francisco answer. The lens is 576 x 288 pixels and shows green light on clear glass; here the frames stand on black.

**The radar and the nearest rides.** You are the cross in the middle, north is up. Each dot is a vehicle, drawn where the timetable and its reported delay put it, on a dim line: its path between two stops. A hollow dot has no live delay. The four nearest are named beside it with their distance and where they go.

![The radar at Powell and Market with a 500 m circle, 16 vehicles, and the four nearest listed](docs/radar-and-list.png)

**One ride.** Scroll to pick a vehicle and tap: its line and kind, its next stops, how late it is, and where it is from you.

![Line N, a tram: its next two stops, 2 minutes late, about 170 m north-east](docs/one-ride.png)

**A wider circle.** Where few vehicles are near, the circle widens by itself, here to 1 km.

![The radar at Geary and Leavenworth with a 1 km circle and 46 vehicles](docs/wider-circle.png)

The word RECORDED stays on the lens for as long as the app replays the recorded answer.

## Run it

You need [Node](https://nodejs.org) and [Bun](https://bun.sh). From the repository's folder:

```bash
npm install          # once
bun test             # 264 tests: 56 core, 52 kit, 156 app
npm run build        # type check, dist/, then the kit's check of dist/ and app.json
npm run walk         # the built app in Even's glasses simulator: 22 steps, screenshots in out/
npm run pack         # ride-radar.ehpk (about 92 KB)
```

To look at it by hand: `npm run dev` in one terminal, `npm run simulate` in another. In a desktop browser alone (http://localhost:5240) the phone page runs without glasses, and the arrow keys, Enter and Esc stand in for the ring.

The address can name the place and the moment to start at: `?place=geary-leavenworth&t=60` (`place` is `powell-market` or `geary-leavenworth`, `t` is seconds into the replay, 0 to 179). The walk uses it to reach the moment where the circle widens without waiting for it. The phone page says the same under "How to test".

The web demo: `bun run demo`, then http://localhost:5220. `bun run artifact` writes it as one file, `demo-dist/ride-radar-demo.html`.

`bun run recorded` writes the answer as the app ships it (`src/recorded/`), from `fixtures/`. A test fails when the two differ.

## The glasses app

### The page

One page, never rebuilt. 2 image boxes and 6 text boxes (the platform allows 4 and 8):

| Box | Where | Holds |
|--|--|--|
| capture | the whole lens, blank | the ring's events (a page needs exactly one such box) |
| top, bottom | 288 x 144 each, left | the radar's upper and lower half |
| head | right column | the place and the circle's radius |
| sub | | "16 near you, estimated", or a vehicle's line and kind |
| list | | four rows: line, distance, next stop. Or four lines about one vehicle |
| hint | | "Dots = timetable + delay", or what a tap does, or the answer to a ring press that changes nothing |
| age | | "RECORDED - 42 s old", and "OLD: RECORDED 3 min" from three minutes |

The words are `core/words.ts`'s, set for the lens's own font: the columns are padded by measured width, and every line stays a tenth short of its box by the kit's width table (an estimate from the simulator, not the real lens).

### The ring

| Gesture | On the radar | In a vehicle's detail |
|--|--|--|
| scroll down / up | the pick moves through the rows, nearest first. Past the last row it lets go. Up from no pick goes to the last row | the next / previous vehicle, round at both ends |
| tap | opens the picked vehicle, or the nearest | back to the list |
| double tap | the system's exit dialog (the kit asks for it) | back to the list |

Every gesture changes the lens. Where nothing can change (no vehicle near, or only one), the hint line answers, in two wordings that alternate, so a second press is answered too.

The first screen is the first page of the data with all its words. The radar picture follows.

### The picture

The radar is painted in software (`src/paint.ts`): 288 x 288 pixels, each one of 16 levels, crisp (a pixel is taken whole or not at all), with its letters in a 5 x 7 dot-matrix face. "EST." stands in the lower right corner and "RECORDED" in the lower left. It is cut into two halves, and each half is an 8-bit greyscale PNG (`src/png.ts`).

**How large a half is** (measured over every third second of both replays, with and without a pick; `test/paint.test.ts`):

| Place | Half | Bytes | Median |
|--|--|--|--|
| Powell and Market (13 to 23 vehicles, 500 m) | upper | 1,454 to 1,778 | 1,576 |
| | lower | 1,160 to 1,457 | 1,259 |
| Geary and Leavenworth (3 or 4 at 500 m, 43 to 47 at 1 km) | upper | 809 to 1,741 | 984 |
| | lower | 931 to 1,953 | 1,094 |

So a half is 0.8 to 2.0 KB, and a whole radar 1.7 to 3.7 KB. The rings and words alone are about 750 bytes. The first, smoothed painter gave halves of about 2.4 KB, which is why the picture is crisp. The SDK's notes say the phone compresses the picture again before it goes to the glasses, so the size on the radio may differ.

### How often the picture is sent

What was measured on real glasses (with a small test app, 2026-12-08): pictures of 120 to 310 bytes reached the lens in a **median of 158 ms**; the first send took 745 ms. This replaces the 0.8 s that the first plan assumed. A radar half is 0.8 to 2.0 KB, several times as large as those pictures, and **nobody has timed one yet**.

One switch, `RHYTHM` in `src/config.ts`, chooses among three rhythms (`src/pace.ts`). The words change every second in all three.

| Rhythm | A new picture | What the wearer sees | Cost and risk |
|--|--|--|--|
| **`paced`** (the choice) | every 2 s at 500 m, 3 s at 1 km, 4 s at 2 km, 6 s at 4 km, 8 s at 8 km. It waits at least three times as long as the last pictures took, and never more than 20 s | At 500 m downtown a dot moves a median of 1.3 pixels between pictures (3.1 for the fastest tenth): close to a glide | If a half goes through in about 160 ms, the radio works a sixth of the time. If it takes 0.8 s, the rule gives a picture every 5 s by itself |
| `steady` | every 5 s, whatever the circle and the glasses | Hops: a median of 3.3 pixels, 7.8 for the fastest tenth | The first plan. Safe if pictures are slow, wasteful of the fast link if they are not |
| `fastest` | every second | About 0.7 pixels a second: many pictures show the same dots | The radio never rests. Battery and radio load are not measured |

Why `paced`:

1. **The fast figure is for small pictures.** A rhythm fixed at 1 to 2 s would bet that a half several times as large is as fast. `paced` starts there and steps back by itself when it is not: it reads how long the last five pictures took and rests three times that.
2. **A pixel is the unit.** At 500 m a downtown dot moves 0.7 pixels a second, so a picture each second often shows the same dots. 2 s is about one pixel a picture. In a wider circle a pixel is more metres, so the wait grows with the radius.
3. **A half that did not change is not sent** (`src/halves.ts`). In the walk 5 to 9 halves of about 55 were left out; in a quiet town more.
4. **A ring press does not wait for the rhythm.** Its picture (the ring around the pick) is asked for at once. One picture goes at a time, and the newest one wins.
5. **A picture never shows a moment ahead of the clock.** It shows the latest whole period, so a picture and the words beside it are at most one period apart.

For about a tenth of a second the upper half is new and the lower one old (0.8 s if a half is slow). The simulator took a half in a median of 2 ms, so it says nothing about this.

### The data seam

`src/source.ts` is the one interface between the radar and its data. A source gives a "sight" (a place, the trip pieces, the clock's moment) or the lines to show while it has nothing.

| Source | Where it gets vehicles | In 0.1.0 |
|--|--|--|
| `recorded` | the answer in `src/recorded/`, replayed on the wall clock at one of its two places: 3 minutes, then again from the start | the only source in the built app |
| `live` (`src/live.ts`) | Transitous `map/trips` in a box around the wearer: one answer moves the dots for about three minutes, then the next is asked | written, tested against the recording with a fake network, **not in the built app** |

The shipped answer holds only the fields `core/` reads: 164 KB (28 KB compressed). The answer as Transitous sent it is in `fixtures/` (274 KB).

**What keeps 0.1.0 from the network**, each held by a test in `test/build.test.ts` or `test/run.test.ts`:

1. `SOURCE` in `src/config.ts` is the constant `'recorded'`, so the build leaves the live source out. The built JavaScript holds no Transitous host, no `fetch(`, no `XMLHttpRequest`, no `WebSocket`, and no address at all.
2. `CONTACT` is empty, and the live source asks nothing unless it holds the address of a public website: no request, and no question to the phone about its position.
3. `app.json` asks for no permission, so the Even app would refuse a request anyway.
4. The kit's check of `dist/` fails on any address that `app.json` does not list.
5. The walk counts requests outside the app's own files: 0.

The wearer's position: `src/position.ts` asks the phone through the SDK and refuses a fix that is missing, impossible or coarser than 250 m. It is used by the live source only, which asks the phone every 20 s and moves the radar's centre with the wearer. In 0.1.0 the wearer stands at the recording's public point.

### State

Saved through the Even app, by name: the place, the wall-clock moment its replay began, the pick, the view. A restart comes back to them. The clock and the radius are never saved: they are read again. Nothing counts ticks, so a page that slept under a locked phone wakes at the right moment of the replay and sends everything again.

## What is real and what is not

Real:

- **The data.** One answer of [Transitous](https://transitous.org) to `map/trips`, fetched once on 2026-12-08 at 11:53 Pacific time for a box around Powell and Market in San Francisco: 291 trip pieces of 148 vehicles. It is in `fixtures/`, unchanged.
- **Both places.** The app stands at two public corners inside that one answer: Powell and Market, which it was asked for, and Geary and Leavenworth, a bus stop about 650 m to the west where three or four vehicles are near. There the circle widens to 1 km by itself (86 s into the replay) and narrows again a minute later, from the recorded data alone.
- **The code under the lens.** `core/` is what the glasses app runs: it reads the answer, places the vehicles, picks the radius, lays out the radar and writes every line of text.
- **The limits of the lens.** 576 × 288, 16 green levels, at most 4 image containers of 288 × 144 and 8 text containers. Tests hold every page of both replays to them.
- **The app's life in the simulator.** The built app was walked through 21 steps in Even's simulator: first screen, the picture moving by itself, every gesture, both places, the circle widening and narrowing, exit. (In the last run the Mac's screen was locked, so the three steps that wait for the app's own clock were driven with ring inputs and are reported as not judged: 19 of 22 passed, 3 not judged, none failed.)

Not real:

- **Nothing is live.** The app and the demo replay the three recorded minutes and start over. **This repository makes no request to Transitous.** The live source has only ever run in tests, against the recording. See "Before a live mode" below.
- **The dots are estimates, in the app as here.** See the next section. The motion is smoother than a real bus: an estimate glides between stops, a bus stops and goes.
- **The age of the answer starts at the start of the replay,** not at the minute the answer was really fetched, so that the whole recorded span can be shown.
- **The wearer stands still at a fixed public point.** No GPS, no walking.
- **The second place sees a little less than a live app would.** The answer was asked for a box around Powell and Market, which reaches at least 1.45 km from that corner (read from the answer: `test/radar.test.ts`). The 1 km circle at Geary and Leavenworth reaches up to about 170 m past its western edge. A vehicle in that sliver, about 4% of the circle, is missing from the radar.
- **Nothing wider than 1 km, and no "OLD".** The answer covers about 1.5 km and three minutes. So this version never shows the 2, 4 or 8 km circle, and its replay starts over just as the answer would turn old (the bottom line can read "OLD: RECORDED 3 min" for its last second). Both are held by tests on constructed data, marked as such: a replay stretched to six minutes, and the answer cut down to two rides (`test/load.ts`, `test/live.test.ts`).
- **The timing of the picture is not known.** Small pictures took a median of 158 ms on real glasses. A radar half is larger and has not been timed, alone or two in a row. The web demo still models 0.8 s a picture.
- **The widths of the text are estimates.** The glasses draw text in their own font. The kit's width table comes from the simulator.
- **The 16 levels are not judged.** The simulator draws every level of a picture at one brightness.
- **Nothing here has run on the glasses.** Not checked there: whether the glasses take these PNG files, how the levels and the small letters read, the exit dialog, the saved state across a real restart, a locked phone.

## Where a dot comes from

Transitous does not give GPS fixes. It gives, per vehicle and per pair of stops, the time it leaves the first stop, the time it reaches the second, and the path between them. Those times are the timetable, moved by the operator's live delay when there is one.

```
share of the way = (now − departure) ÷ (arrival − departure)
position         = the point at that share of the path's length
```

- Between two pieces of a trip the vehicle waits at the stop.
- A vehicle whose times carry no live delay is drawn hollow, and its detail says "Timetable only, no live".
- The lens says it three times: "N near you, **estimated**", "Dots = timetable + delay", and "EST." inside the picture. The detail of one vehicle starts its distance with "Est.".
- One answer covers a few minutes, so the app can move the dots for that long without asking again. The age of the answer is always on the lens. From 3 minutes on the line reads "OLD: …".

## The radar

- **North is up.** The glasses have no compass, and the iPhone's Even Hub web view gives no heading. So the picture does not turn with the wearer. The list names each vehicle's next stop, which tells the direction of travel without a compass.
- **The radius widens by itself:** the smallest of 500 m, 1 km, 2 km, 4 km, 8 km that holds at least 3 vehicles. It widens at once. It narrows only at a re-check every 30 s, so one bus crossing the edge does not make the picture jump.
- **Glyphs:** bus ●, tram or cable car ■, train ○, ferry ◆. Up to 12 dots carry their line's name. A label is dropped where it would cover another label or dot.
- **The list** joins vehicles of one line that head for the same stop, nearest first, 4 rows.
- **The ring:** scroll moves the pick through the list, and a ring on the radar follows it. Tap opens five lines about the picked vehicle (or the nearest one): line and kind, next stop and wait, the stop after, lateness, where the estimate puts it. Tap again goes back.

In the recording: Powell and Market holds 13 to 23 vehicles inside 500 m for the whole replay, and 57% to 90% of them carry a live delay. Geary and Leavenworth holds 3 or 4 inside 500 m, falls to 2 for half a minute, and then shows 43 to 47 inside 1 km.

## Before a live mode

Transitous is run by volunteers, and its usage page (https://transitous.org/api/) is specific. Its conditions, and where this app stands:

| Condition | State |
|--|--|
| The source of the app is published (the service is for open-source, non-commercial use) | this repository, MIT licence |
| Every request names the application, its version and a way of contact | the code is written (`identity()` in `src/live.ts`); what actually leaves a page inside the Even app is not known yet, see below |
| Many or automated requests are agreed with Transitous first (it counts more than 720 requests in 24 hours as many) | **not asked yet.** The rhythm below is the proposal |
| The sources are named with a visible link to https://transitous.org/sources/, and OpenStreetMap where its data is shown | on the phone page and in the store text |

Until Transitous has agreed, `SOURCE` stays `'recorded'` and `CONTACT` stays empty.

### How a live version would ask

One answer of `map/trips` covers a span of timetable, so the app does not need a request to move a dot. The rule (`LIVE` in `src/live.ts`, held by `test/live.test.ts`):

1. **Ask once** for the next 5 minutes of trips in a box of 1 km around the wearer (2, 4, 8 km only where fewer than 3 vehicles are inside).
2. **Move the dots from that answer**, by the clock. No request.
3. **Ask again only when** the answer is 170 s old (ten seconds before the lens would call it OLD), or the wearer has moved more than half the box's half side from where the answer was asked for.
4. **Never two requests closer than 2 minutes**, whatever the reason: a wearer riding fast, a ring that is pressed, a page that wakes.
5. **After a failure the wait doubles:** 2, 4, 8, then 16 minutes. The lens says when the next try is.
6. **Nothing while the app is not on the lens:** no glasses holding the page, a phone page that is hidden or asleep, or after the Even app says the app exited. Nothing without a position either.

Requests from one wearer:

| Case | Requests |
|--|--|
| **the worst case:** riding fast for a whole hour with the app on the lens | **at most 30 an hour** (one every 2 minutes) |
| standing or walking for a whole hour with the app on the lens | 22 an hour (one every 170 s) |
| a look of five minutes | 2 |
| the app closed, the glasses off, the phone page hidden | 0 |
| Transitous not answering for an hour | 6 |

The phone is asked for its position every 20 s. That is a question to the phone, not a request to anyone.

### What a request can carry

The app is a web page inside the Even app's web view, and a page does not control its requests the way a program does.

| Transitous asks for | What a page can do |
|--|--|
| a `User-Agent` with the application's name, the client's version and a way of contact | It can ask for one: the live source sets `User-Agent: RideRadar/<version> (+<website>)`. The Fetch standard allows a page to set this header, but browsers differ in whether they honour it, and where they do, the request is no longer a "simple" one: the service must then permit that header to pages of other sites (a CORS preflight), or the request fails |
| or, from a browser, a `Referer` whose website carries the contact | It cannot choose it. The web view writes the Referer from the page's own address, which belongs to the Even app, not to this app's website. It may be empty |

So the contact value in `src/config.ts` is the address of the app's public website (this repository), never an e-mail address: it ships in the app, where anyone can read it.

**Not known, and not to be found out without a request:** which of the two reaches Transitous from the Even app. Two things help decide it before any request is made:

- The phone page's "Status for testing" block has a line `this page: origin … | user agent …`. It shows what the web view would put on a request by itself. It is read on the phone, never sent.
- The question to Transitous includes: does your service permit a `User-Agent` header from a page, and if not, what should a web-view app send?

No proxy and no server of the developer's own is planned: the requests would go from the wearer's phone to Transitous directly.

### Then, in the code

1. `CONTACT` in `src/config.ts` gets the website's address, and `SOURCE` becomes `'live'`.
2. `app.json` gets two permissions: `network` with the whitelist `https://api.transitous.org`, and `location`.
3. `test/build.test.ts` is changed with them: it holds today's state on purpose.

### Not verified in the live source

Because verifying needs a request:

- **The path and its version.** `/api/v5/map/trips`, read from the public MOTIS API description. That description also lists `v6`.
- **`zoom`.** 15 is a guess at "every vehicle, with its path".
- **The size of an answer** for a box of 4 or 8 km in a large city.
- **The numbers above.** They are a proposal for the talk with Transitous, not their agreement.
- **The phone's position call** has only run against a fake, and how often a phone may be asked is not known.

## Sources and licences

- **Vehicle data:** [Transitous](https://transitous.org) and the transit operators whose timetables and live delays it gathers. Its sources, operator by operator: https://transitous.org/sources/
- **The recording** in `fixtures/` is one answer of Transitous of 8 December 2026, fetched once, unchanged. It is the only third-party data in this repository. Whose feeds it holds, as far as the answer itself says, is in the next section.
- **Map data:** the paths between stops in Transitous's answers can come from OpenStreetMap. © OpenStreetMap contributors, https://www.openstreetmap.org/copyright
- **Code:** MIT licence. Dependencies in the app: Even's SDK and [fflate](https://github.com/101arrowz/fflate) (MIT).

### Whose data the recorded answer holds

The answer names no operator in words. Each trip carries an id whose middle part is the name of the feed in Transitous, and in the regional feed a two-letter agency code follows. Counted over the 148 trips of the file:

| Feed in the trip id | Agency code | Trips | Kinds | Lines seen | Read here as |
|--|--|--|--|--|--|
| `us-ca-SFMTA` | | 123 | bus, tram, cable car | 1, 14R, 38R, N, … | SFMTA (Muni) |
| `us-ca-SF-bayarea` | `BA` | 8 | subway | Blue, Green, Red, Yellow | BART |
| | `GG` | 5 | bus | 101, 120 | Golden Gate Transit |
| | `AC` | 3 | bus | F, NL | AC Transit |
| | `SM` | 2 | bus | 292 | SamTrans |
| | `SB` | 2 | ferry | OA, SEA | San Francisco Bay Ferry |
| | `AM` | 1 | bus | SF | not identified |
| | `WC` | 1 | bus | Lynx | WestCAT |
| `us-ca-Marin-Airporter` | | 2 | bus | MA | Marin Airporter |
| `us-Amtrak` | | 1 | bus | Thruway 99 | Amtrak (a Thruway coach) |

The first four columns are in the file. The last column is this README's reading of the feed names, codes and line names: the answer does not spell the operators out, and it carries no licence text. Which licence each feed is published under is on https://transitous.org/sources/.

## Layout

| Folder | What |
|--|--|
| `core/geo.ts` | metres around a point, polyline decoding, a point along a path, compass points |
| `core/trips.ts` | a Transitous answer → trip pieces → the vehicles at a moment (the estimate) |
| `core/radar.ts` | who is inside the circle, the radius ladder, the radar as shapes in pixels |
| `core/words.ts` | every line of text, each at most 24 plain characters |
| `core/app.ts` | the state, the ring, and the lens page (2 pictures + 8 lines) |
| `src/config.ts` | the three switches: source, contact (a website's address), rhythm |
| `src/source.ts`, `src/recordings.ts`, `src/recorded/` | the seam, the recorded source and its answer |
| `src/live.ts`, `src/position.ts` | the live source and the phone's position: not in the 0.1.0 build |
| `src/paint.ts`, `src/font.ts`, `src/png.ts` | the radar picture: shapes → 16 levels → two PNG halves |
| `src/lens.ts` | the page's boxes, and core's words set for the lens's font |
| `src/app.ts` | the app's state on top of core: the ring, dead ends, the replay's lap, what is saved |
| `src/halves.ts`, `src/pace.ts` | one picture as two sends; when the next picture is due |
| `src/run.ts`, `src/main.ts`, `src/phone.ts` | the app on the kit's shell, its start, and the phone page |
| `src/kit/`, `test/kit/`, `scripts/kit/`, `KIT.md` | the shared skeleton, a tracked copy (kit 0.2.5) of code that the developer's other glasses apps use too. Never edited here: `kit.lock.json` holds its hashes |
| `scripts/walk.mjs` | the simulator walk |
| `scripts/recorded.ts` | fixtures → the answers as shipped |
| `fixtures/` | the recorded answer as sent, and the two public points |
| `demo/`, `scripts/artifact.ts` | the web demo and its one-file form |
| `test/` | 264 tests |

`core/` is pure: no network, no clock, no canvas. The app adds two dependencies, both pinned: Even's SDK and `fflate` (MIT) for the PNG's compression. No engine code.

### One thing the kit could not do

The kit's shell sends one picture to one image box, and keeps every picture's bytes for good under its name. A radar is two boxes and a new picture every few seconds. The app wraps the kit's `Host` (`src/halves.ts`): the shell is given a small "ticket" instead of a picture, and the wrapper sends the two halves it stands for, in order, leaving out a half the box already holds. The app keeps the last six pictures itself. No kit file was changed.
