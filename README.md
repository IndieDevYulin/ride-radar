# Ride Radar

An app for Even G2 glasses: **every bus, tram and train near you as a dot on a north-up radar**, with the rides coming to a stop near you named beside it. It is an entry for the Transit track of Even's "Create with Even Hub" challenge.

**Version 0.4.0 runs on live data, with a radius setting and a pin.** While the glasses show the app, it asks the [Transitous](https://transitous.org) service for the rides around the phone's position, or around a place the wearer pinned, and says LIVE on the lens and on the phone page. The radius is auto (it widens by itself) or one the wearer fixes, in the glasses' own menu or on the phone page ("The radius you choose"); the pin centres the radar on a stop or a spot instead of the wearer ("The pin"). Both came from the developer's questions of 2026-12-11: "how do we determine the radius to display? Can we add a setting in even menu so that users have more control?" and "Can we add an option to pin radar scan location, e.g current location v.s a specific station or transit hub?" How it asks, why it may, and what real requests showed: "Live data". Up to 0.2.0 the app replayed one recorded answer of Transitous for San Francisco and said RECORDED; that recorded source is still here, for the tests and the web demo, and is never in the built app. Parts of this README describe that recorded build; where they do, they say so.

Two things are here:

- **the glasses app and its phone page** (`src/`, `index.html`, `app.json`), built on a shared app skeleton (`src/kit`, described in `KIT.md`), packed as `ride-radar.ehpk`;
- **a web demo** (`demo/`): the lens as the app draws it, beside the app's phone page, on one state. A page to judge the two together, not part of the app.

Both run the same pure code in `core/`.

This app was built with AI coding tools under the developer's direction. The licence is MIT.

## What it looks like

Four frames from Even's glasses simulator (0.9.5, its Linux build in a container), taken on 2026-12-10 by `npm run shots` for the store, and a fifth, the pin, on 2026-12-11. The simulator gives no position, so for these pictures the app's live source is fed one real answer of Transitous, saved at 12:24pm Pacific that day with the app's own request at the corner of Powell St & Market St in San Francisco, and the app's clock is set to that moment (`shots/`, never in the built app: see "The data seam"). The lens is 576 x 288 pixels and shows green light on clear glass; here the frames stand on black. The simulator draws the app's four steps of brightness closer together than they are set (see "Brightness").

**The radar and the rides coming to you.** You are the cross in the middle, north is up (the small triangle on the rim). Each dot is a vehicle, drawn where the timetable and its reported delay put it, on a dim line: its path between two stops. A hollow dot, a step dimmer, is scheduled, not tracked. Beside it the first five rows of the list: the rides that will reach a stop near you come first, nearest first, with their distance ("?" when not tracked) and their next stop; then the others, and rides that have passed you last. The outer ring and the ring half-way in carry their range. The picture's lower left corner says LIVE and the clock time of the answer; once the answer is three minutes old, how old it is ("12:25pm, 4 min old").

![The radar near Powell and Market with a 1,500 ft circle and LIVE 12:25pm in its lower left corner; beside it rows 1-5 of 15, such as PM 640ft > Powell/Mar., 14 810ft > Mission/5th and R-N 0.2mi > Powell](docs/radar-and-list.png)

**One ride.** Scroll to pick a vehicle and tap: its line and kind, whose stop it is ("At your stop in 1 min"), its next stop with the time first, how late it is, and where it is in street words. On the radar the picked ride has a ring around its dot.

![Line 38, a bus: at your stop in 1 min, next stop Geary/Powell in 1 min, 2 min early (live), on Geary between Stockton and Powell](docs/one-ride.png)

**Where nothing runs.** With no ride inside the widest circle (4 mi, or 8 km), the line under the list says how far the app looked. (This frame is from an empty answer, as Transitous gives where it has no trips.) Distances are in feet and miles, or in metres and kilometres: the switch is in the glasses' own menu and on the phone page.

![An empty radar with a 4 mi circle and the line No rides within 4 mi](docs/no-rides.png)

**Pinned to a stop.** The same answer with the radar pinned on the phone page to the stop at Geary St & Powell St, about 300 m north of the first frame. The top line names it ("Near Geary/Powell"), the count says "near pin", and distances and "At pin's stop" count from there.

![The radar pinned to Geary and Powell with a 1,500 ft circle; rows 1-5 of 17 near pin, such as 38 530ft > Geary/Pow.](docs/pinned.png)

**The phone page.** The phone's own view of the same rides, not a copy of the lens: a larger radar to touch, a chip for each line, and the whole list in the lens's order. A touch picks or opens a ride, a chip shows only that line, and the glasses follow at once. Settings holds the unit, the radius, the pin (Center), how to test, the sources and your data. (The simulator's own picture of the page, at the moment of the first frame above.)

![The phone page near Powell and Market: LIVE, as of 12:25pm, glasses connected; the radar; line chips; the list with rides coming to your stop first](docs/phone.png)

## Run it

You need [Node](https://nodejs.org) and [Bun](https://bun.sh). From the repository's folder:

```bash
npm install          # once
bun test             # 387 tests: 100 core, 64 kit, 219 app, 4 of the web demo
npm run build        # type check, dist/, then the kit's check of dist/ and app.json
npm run pack         # builds first, then ride-radar.ehpk (about 75 KB)
npm run shots:build  # the build for the store pictures, dist-shots/: the app on one saved answer (never packed)
npm run shots        # the store pictures from dist-shots/ in Even's simulator: out/store/
                     # (EVENHUB_SIM=<launcher> runs another simulator with the same arguments, such as one in a container)
```

`npm run walk` (the simulator, 31 steps) and `npm run phone` (the phone page in headless Chrome) were written for the recorded build of 0.2.0. On the live build they stop at their first step that needs a ride: the simulator gives no position, and a page without glasses asks nothing, so both show "Waiting for...". The store pictures come from `npm run shots` instead.

To look at it by hand: `npm run dev` in one terminal, `npm run simulate` in another. In a desktop browser alone (http://localhost:5240) the phone page runs without glasses, and the arrow keys, Enter and Esc stand in for the ring.

The address can name the place, the moment to start at, the unit and the lines to show: `?place=geary-leavenworth&t=45&unit=m&filter=38,38R` (`place` is `powell-market` or `geary-leavenworth`, `t` is seconds into the replay, 0 to 179, `unit` is `ft` or `m`, `filter` is lines). `?sheet=settings` opens the phone page's settings. The walk uses it to reach the moment where the circle widens without waiting for it. The phone page says the same under "How to test".

The web demo: `bun run demo`, then http://localhost:5220. `bun run artifact` writes it as one file, `demo-dist/ride-radar-demo.html`. Its address can open it in a given state, for example `#paused&t=40&filter=38,38R&open=1` (the list of keys is at the end of `demo/main.ts`).

`bun run recorded` writes the answer as the app ships it (`src/recorded/`), from `fixtures/`. A test fails when the two differ.

## The glasses app

### The page

One page. 2 image boxes and 5 text boxes (the platform allows 4 and 8). From the top of the right column down:

| Box | Step of brightness | Holds |
|--|--|--|
| capture | | the whole lens, blank: the ring's events (a page needs exactly one such box) |
| top, bottom | | 288 x 144 each, left: the radar's upper and lower half. Its lower left corner says what the data is and the clock time of the answer, "LIVE 12:25pm"; once the answer is three minutes old, how old it is instead, "12:25pm, 4 min old" |
| head | 2 place | the place and the circle's radius: "Powell & Market 1500ft" |
| list | 1 rides | five rows: the pick mark "*", line, distance ("?" when not tracked, or "passed"), next stop. Or four lines about one vehicle |
| sub | 3 frame | which rows are in view, "1-5 of 16 near you" (with a filter "5 of 16 shown"); in a vehicle's detail where it is, "on Market, Powell > 4th"; or the answer to a ring press that changes nothing |
| hint | 4 legend | "Dots: estimates, not GPS", or what a tap does |

**The time in the picture's corner, not on a line (0.4.0).** Until then a sixth box under the legend held the clock time ("LIVE as of 5:45am"), and from three minutes the list's first row said "OLD DATA - 4 MIN". The developer asked to free that line and to say old data more quietly (2026-12-11: "remove the LIVE as of 5:45am to free a line from the screen, and expand the main list by one line ... when the data is stale, the OLD DATA - 4 MIN status line take an entire line. Can we show it in a non intrusive way?"). So:

1. The clock time stands in the radar's lower left corner, where "RECORDED" stood, at the dimmest step: "LIVE 12:25pm".
2. From three minutes the same corner says how old the answer is, "12:25pm, 4 min old", at the same step. The dots stand still, as before, and the line under the list names the next try ("No update. Retry 12:31pm"). The list keeps its five rides, in the overview and in a ride's detail.
3. The list has a fifth row in the freed height. A line of the lens is 27 px high (Even's docs): five rows take 135 px of the list box's 140.
4. The corner words at their widest, "12:45pm, 59 min old", are 113 pixels of the picture's font, under the ring (its lowest row is 272, the words' 278 to 284). The range on the rim and every vehicle's name keep clear of them (`CORNER` in `core/radar.ts`, a test over both replays).
5. The corner is part of the picture's name, so a new minute of age is a new picture: once a minute at most, while the dots stand still.

The page is made once and its words are changed in place. It is made again only when the app's entry in the glasses' menu changes, which is when the unit changes (see "The glasses' own menu").

The words are `core/words.ts`'s, set for the lens's own font: the columns are padded by measured width, and every line stays a tenth short of its box by the kit's width table (an estimate from the simulator, not the real lens). In the head the radius is written without a space or a comma ("1500ft"), so that the longest place name fits beside it; on the rim of the radar it is written in full ("1,500 ft").

### The ring

| Gesture | On the radar | In a vehicle's detail |
|--|--|--|
| scroll down / up | the pick moves through the rows in the list's order (coming to you first). Past the last row it lets go. Up from no pick goes to the last row | the next / previous vehicle, round at both ends |
| tap | opens the picked vehicle, or the nearest | back to the list |
| double tap | the system's exit dialog (the kit asks for it) | back to the list |

Every gesture changes the lens. Where nothing can change (no vehicle near, or only one), the line under the list answers, in two wordings that alternate, so a second press is answered too.

The first screen is the first page of the data with all its words. The radar picture follows.

### Coming or going, and what a ride says

0.2.0 follows a rider's review of 0.1.1 (its group A; the developer's ruling, 2026-12-09: "Start 0.2.0: group A + companion"). What changed on the lens:

1. **Coming or going** (`core/approach.ts`). For each ride, from the stops ahead of it in the answer: *coming* (it will reach a stop within a quarter mile of you, 402 m, and that stop is nearer to you than the ride is, or at your own corner), *here* (waiting at such a stop), *passed* (every stop ahead is farther from you than it is, and it was near you), or *far* (none of these). The list puts coming and here first, then far, then passed; nearest first inside each. A passed ride's row says "passed" where its distance stood.
2. **Whose stop it is, first.** A ride's detail: "38R - bus", then "At your stop in 4 min" / "At your stop now" / "Passed you" / "No stop near you yet", then the next stop with the time first ("1 min > O'Farrell/Grant"), then "On time (live)", "2 min late (live)" or "Scheduled, not tracked", and under the list where it is.
3. **Street words, not compass words.** "on Market, Powell > 4th": the street it runs on, and the two stops it is between. Without a shared street, the two stops. The glasses have no compass, so "NE of you" asked the wearer to know where north-east is. North on the rim is a small triangle, not the letter N.
4. **Not tracked.** A ride with no live delay has "?" after its distance, and its hollow dot is one step dimmer (11 of 15).
5. **The clock time of the answer** is in the picture's lower left corner, "LIVE 12:25pm" ("RECORDED 11:52am" in a replay), in the place's own time zone. A count of seconds stood still and looked fresh when the phone was locked; a clock time stays true. From three minutes the corner says how old the answer is, "12:25pm, 3 min old", and the dots stop where they were: an estimate made from an old answer is not drawn as if it moved. (Until 0.4.0 the time was a line of its own under the list, and the list's first row said "OLD DATA - 3 MIN"; see "The page".)
6. **The list holds still while it is read.** Its order is chosen again every 10 s, not every second, and a ring press holds it from that moment. A ride that comes into the circle takes its place after the others until the next choice. When the circle widens or narrows the list is a new one, and its order is chosen at once: held, the few rows of the old list would stand above every newcomer, a ride that passed you above one coming to you.
7. **A picked ride keeps the circle wide enough to hold it.** The circle never narrows past it, and widens at once for one picked beyond it.
8. **Words.** Stop names are cut so both streets stay readable, and every cut is marked with a period, so a cut reads as shortened, never as a misspelt word ("Gear/Powell" read as a typo; from 0.3.0 it is "Geary/Pow."). First a direction word at the end goes ("Powell Stn/Outbound" → "Powell Stn"). Then one street alone, the longer first, down to 3 letters ("Geary/Pow.", "Powell/Mar."), never ending at a space or an apostrophe ("Van." for Van Ness, "O'F."). Only then the first street, as far as one letter, with the cross street whole ("Po./O'Farrell", "O./Van Ness"), and last both. A test runs every stop of the recorded answer through it. Metres are rounded to tens as feet are. The pick mark is "*". The count line says which rows are in view ("1-4 of 12 near you").

Left out: a ride's destination. The recorded answer has no headsign or destination field; a row names the next stop.

### The glasses' own menu

The glasses have a menu of their own, which the wearer opens over any app (by Even's description: a tap, then a hold; the developer saw it on the glasses on 2026-12-10). An app may put entries into it: the SDK takes up to 10, each named in at most 32 bytes, with an id of the app's choosing (`checkMenu` in `src/kit/transport.ts` holds the limits). The SDK supports one flat level only (no nested submenus). From 0.4.0 Ride Radar puts 2 entries there (3 while pinned), keeping the menu compact (`menuOf`, `menuPick` in `src/app.ts`):

| Entry | Id | When it is there | A pick |
|--|--|--|--|
| Units: use meters / Units: use feet | 1 / 2 | always, the other unit | below |
| Radius: auto / Radius: 1 mi / … | 4 | always, showing the current choice | opens an in-app radius picker beside the radar (scroll Auto + 5 steps with the ring, tap to set, double tap to cancel) |
| Center on me | 3 | only while a pin is set | ends the pin: the radar is centred on the wearer again |

Opening the radius picker updates the right-hand text boxes in place without rebuilding the page or re-sending the radar picture. Confirming a different radius updates the menu label and rebuilds once.

The unit switch:

| The lens is in | The entry reads | A pick |
|--|--|--|
| feet and miles | Units: use meters | changes every distance, both rings and the radius to metres and kilometres |
| metres and kilometres | Units: use feet | changes them back |

A pick keeps the place, the picked ride and the view; the radius is read afresh from the new unit's radii; the choice is saved. Because the entry's words change, the page is made again once, with the new words already in it, and both halves of the radar are sent again after it. The same switch is on the phone page, with the choice in use marked, **because nobody has seen this menu on real glasses yet** and a wearer must not be left without the switch.

What Even's simulator (0.9.5) does, seen on 2026-12-09 and repeated by the walk:

- It opens the menu on its input `context_menu`, as a panel over the left half of the lens with the app's entry in it. A long press does not open it there.
- A tap picks the entry in focus, and the app gets the pick with the entry's id. A double tap closes the menu with no pick.
- The app is told "foreground" when the menu opens and "background" when it closes, after the pick.
- The kit answers "foreground" by sending the words and the radar again, so both halves of a picture arrive while the menu is open. The simulator takes them and keeps its panel whole on top.
- A page made again in answer to a pick is taken, and the next menu shows the new entry.
- A name is cut at about 21 characters. That is why the entries are short: "Units: switch to meters" came out as "Units: switch to met…".

### The picture

The radar is painted in software (`src/paint.ts`): 288 x 288 pixels, each one of 16 levels of which it uses four (see "Brightness"), crisp (a pixel is taken whole or not at all), with its letters in a 5 x 7 dot-matrix face. "EST." stands in the lower right corner and "RECORDED" in the lower left. It is cut into two halves, and each half is an 8-bit greyscale PNG (`src/png.ts`).

**How large a half is** (measured over every third second of both replays, with and without a pick, in both units; `test/paint.test.ts`):

| Place | Unit | Half | Bytes | Median |
|--|--|--|--|--|
| Powell and Market (10 to 20 vehicles inside 1,500 ft, 13 to 23 inside 500 m) | feet | upper | 1,403 to 1,697 | 1,514 |
| | | lower | 1,116 to 1,367 | 1,249 |
| | metres | upper | 1,438 to 1,733 | 1,548 |
| | | lower | 1,150 to 1,450 | 1,268 |
| Geary and Leavenworth (1 to 4 inside 1,500 ft, 32 to 43 inside 3,000 ft; 3 or 4 inside 500 m, 43 to 47 inside 1 km) | feet | upper | 775 to 1,599 | 994 |
| | | lower | 1,015 to 1,880 | 1,217 |
| | metres | upper | 771 to 1,703 | 953 |
| | | lower | 930 to 1,930 | 1,109 |

So a half is 0.8 to 1.9 KB, and a whole radar 1.7 to 3.6 KB. Four levels in place of seven changed the size by a few bytes in a hundred. The rings and words alone are about 750 bytes. The first, smoothed painter gave halves of about 2.4 KB, which is why the picture is crisp. The SDK's notes say the phone compresses the picture again before it goes to the glasses, so the size on the radio may differ.

### Brightness

0.1.0 was worn on real glasses (2026-12-09), and the wish that came back was "different brightness in this UI, with intention". 0.1.0 had its levels close together: nearly everything in the picture stood between 8 and 15 of 15, and every box of words at 2 to 4 of 4. From 0.1.1 the lens has **four steps**, the same four in the picture and in the words, and a thing stands at the step of the question it answers.

| Step | Picture, of 0 to 15 | Words, of 0 to 4 | What stands there | Why |
|--|--|--|--|--|
| **1 rides** | 15 | 4 | every tracked vehicle, every vehicle's name, the ring around the picked one. The five rows of the list; in a ride's detail its line, whose stop it is, its next stop and whether it is tracked | What the app is for, and what the eye must find first |
| **2 place** | 11 | 3 | the cross (you), the stop the picked ride goes to, and a vehicle that is scheduled, not tracked (hollow). The head line: the place and the radius | Where you are. Read once, and then the fixed point from which the rest is seen. A ride with no live data is less certain, so it stands a step below the tracked ones (0.2.0) |
| **3 frame** | 8 | 2 | the two rings, their ranges ("750 ft", "1,500 ft"), the north mark. The line under the list: "1-5 of 16 near you", or where the picked ride is in street words | What the rides are measured against. There when looked for, never competing with the dots |
| **4 legend** | 5 | 1 | the routes under the dots, "EST." and the time of the answer in the corners ("LIVE 12:25pm", or "12:25pm, 4 min old" once it is old). The legend line ("Dots: estimates, not GPS") | The same in every picture, or nearly. Read once; after that it only has to be findable |

What the table rests on:

1. **Four steps and no more.** A step must be told from the next at a glance, so in the picture they are at least three levels apart (15, 11, 8, 5), and no part has a level of its own in between. A test holds every picture to exactly these four.
2. **Nothing is dimmer than a quarter of full.** In the words the dimmest step is 1, the level Big Move (another app of ours) draws its dimmed lines at. In the picture it is 5: a quarter of 15 would be 3.75, and the picture's letters are 5 x 7 pixels and its lines 1 to 1.5 pixels wide, finer than the glasses' own font.
3. **A box of words has one brightness for all its lines, fixed when the page is built.** So what differs in brightness is in different boxes, and a box holds the same kind of thing in every view. This moved one line: the count ("16 near you, estimated") stood above the list in 0.1.0 and stands under it now. Above the list, the same box would hold a ride's own name when its detail is open: the brightest thing on the page in the box that is dim for the count. Under the list it holds the count, or where the open ride is, which are both step 3. The page is still never rebuilt for a view.
4. **An answer to the wearer is never at the dimmest step.** A ring press that can change nothing is answered in words ("No ride to pick yet"). In 0.1.0 they took the legend's line. They take the line under the list now, two steps brighter than the legend.
5. **The routes are at the dimmest step, not with the rings.** They cover about as many pixels as the two rings and their ranges together (a median of 700 against 1,040 at Powell and Market), and they run through the middle, under the dots. At the rings' level they would be a mesh as bright as the frame.

Each step is one number: `TIER` in `src/paint.ts` for the picture, `BRIGHT` in `src/lens.ts` for the words. Which part has which step is one table in each file.

The four steps, drawn as even steps of light. This is a drawing made by the web demo from the app's own painter and words (the words in a browser font, so their columns are less even than on the lens), not a photograph of the lens, and the glasses' steps may be closer together:

![A lens frame with the vehicles and list rows brightest, the place name and the cross next, the rings and the count dimmer, the routes and the two bottom lines dimmest (drawn from 0.1.1, which still had its age line)](docs/brightness-even-steps.png)

| Part | 0.1.0 | 0.1.1 | 0.2.0 to 0.4.0 |
|--|--|--|--|
| vehicle with a live delay; the ring around the pick | 15 | 15 | 15 |
| vehicle without one (hollow) | 12 | 15 | 11 |
| a vehicle's name (the picked one's) | 12 (15) | 15 | 15 |
| the cross; the picked ride's next stop | 15; 12 | 11 | 11 |
| north (the letter N; from 0.2.0 a small triangle) | 12 | 8 | 8 |
| the outer ring; the half-way ring (dashed) | 8; 5 | 8 | 8 |
| the half-way ring's range; the radius on the rim | 9; not drawn | 8 | 8 |
| the routes | 4 | 5 | 5 |
| "RECORDED" (from 0.4.0 the time and its age, "LIVE 12:25pm"); "EST." | 11; 9 | 5 | 5 |
| the rows of the list; "OLD DATA" | 4 of 4; (the age line, 3) | 4; (the age line, 1) | 4; 4 (from 0.4.0 in the picture's corner, 5) |
| the head line | 4 | 3 | 3 |
| the count line | 3 | 2 | 2 |
| the legend line; the age line | 2; 3 | 1 | 1; (no age line from 0.4.0) |

**"OLD", from a full line to the corner.** A box's brightness changes only when the page is made again. So in 0.2.0 the warning changed no box: it was the first line of the list's box, the brightest, and the list showed three rows under it. That took a whole line, and at the brightest step, for news the eye does not need first. From 0.4.0 it is in the picture's corner, at the dimmest step, in place of the clock time: findable when looked for, and the dots standing still say it too.

**What the simulator shows of it, and what only the glasses can say.** Even's simulator (0.9.5) draws the steps much closer together than even steps of light would be. Read from its frames (2026-12-09), as opacity of 255:

| | Step 1 rides | Step 2 place | Step 3 frame | Step 4 legend |
|--|--|--|--|--|
| picture (15, 11, 8, 5) | 255 | 255 | 244 | 197 |
| words (4, 3, 2, 1) | 255 | 230 | 197 | 179 |

So in the simulator the cross is as bright as the dots, and the dimmest words still stand at 70% of full. Whether the glasses follow that curve, even steps, or another is not known: the steps were chosen without seeing them on the lens. If the legend at 1 cannot be read on the lens, or the routes at 5, raise that one number; if two steps cannot be told apart, widen them.

### The radius you choose

By default the radius is **auto**, the rule of 0.1.0 (`nextRadius` in `core/radar.ts`): the smallest circle of the unit's ladder with at least three rides inside, never narrower than a picked ride needs, chosen again every 30 s, widened at once when too few are inside. From 0.4.0 the wearer may fix it instead, at a step of the same ladder: 1,500 ft, 3,000 ft, 1 mi, 2 mi or 4 mi, or 500 m to 8 km (`setCircle` in `src/app.ts`, `fixed` in `core/app.ts`). A fixed circle keeps its radius whatever is inside, and a picked ride that leaves it is let go, as one that leaves an auto circle is. The choice is in the glasses' own menu ("Radius: 1 mi") and on the phone page (Settings, Radius), and it is saved.

The live source sizes its box to cover a fixed radius (`coverStep` in `src/live.ts`): the smallest box of its ladder whose half side is at least the step's metric radius (1 km for 1,500 ft to 1 km, 2 km for 1 mi and 2 km, 4 km for 2 mi and 4 km, 8 km for 4 mi and 8 km), kept as long as the choice. A wider choice than the last box covers asks again, as soon as the rhythm allows, never sooner. The rhythm is the same in every case: never two requests within two minutes, the longer waits after a failure, nothing off the lens, the grid snap (`test/pin-radius.test.ts`, an hour at 4 mi riding fast: at most 30 requests). A wider box is a larger answer: in San Francisco 677 KB for 2 km, 2.05 MB for 8 km (measured 2026-12-10).

### The pin

The radar is centred on the wearer, as the phone says, or on a place the wearer pinned (`setPin` in `src/app.ts`, `Where.pin` in `src/source.ts`). The phone page sets it, under Settings, Center:

- **a stop of the answer:** a short list of the answer's stops, nearest the centre first, found by any part of a name ("geary powell"); the two platforms of a station are one place (`stopsOf` in `src/companion.ts`);
- **"Pin where I am now":** the wearer's position at that moment, named after the nearest stop within 150 m ("Powell/Market"), else "pinned spot" (`pinHere`).

While a pin is set:

1. **The lens says so.** The top line names it ("Near Geary/Powell" for "Near you"; a long name is cut as a stop name is, marked). The words that measure from the centre say "pin": "1-5 of 17 near pin", "At pin's stop in 4 min", "Passed the pin", "No stop near pin yet", "Still no ride near pin". With nothing yet: "Asking Transitous for rides near Geary/Powell...". When the pin is moved outside the last answer: "The pin is outside the area of the last answer. Next try 12:31pm."
2. **The phone is never asked where it is** (`step` in `src/live.ts`; a test runs 20 minutes pinned and counts no position call).
3. **Requests are the pin's,** snapped to the same 100 m grid, at the same rhythm.
4. **The way back:** "Center on me" on the phone page, and in the glasses' own menu (the entry is there only while a pin is set). The phone is then asked at once.

The pin is saved with the app's state, on the phone only: its name and its position to 5 decimals. A stop's position is public. A spot pinned with "Pin where I am now" is the wearer's position at that moment, kept because the wearer asked for it, until the pin is changed or ended.

### The radius on the rim

0.1.0 wrote the circle's radius only in the head line. It is now also on the outer ring, as the half-way ring's range is on its own ring: "1,500 ft" on the rim, "750 ft" half-way in.

Where it stands (`rimSpot` in `src/paint.ts`):

1. **At the bottom of the rim**, straight under the half-way ring's range, so that the two read as one scale from the cross down to the edge.
2. **When something is there, at the first free place of eight more** along the lower rim: 15, 30, 45 and 60 degrees from the bottom, to the right and to the left in turn.
3. **Free means:** on no vehicle (a picked one counts with its ring), on no vehicle's name, not on the picked ride's stop, not on the half-way ring's range, and wholly inside the picture.
4. **Never near north.** The north mark is at the top of the rim; the nine places are all within 60 degrees of the bottom.
5. **Clear of the corners.** The corner words begin one row under the bottom place. "EST." is 70 pixels and more to its side; the time at the left, at its widest ("12:45pm, 59 min old"), ends 11 pixels and more before a range at the bottom begins.

The vehicles' names are placed first and do not know of the range: the range gives way to them. Over every second second of both replays, in both units, with no pick and with three different picks (1,092 pictures), it stands at the bottom in 960 and to the side in 132, and it never touches a vehicle, a name, the north mark or a corner (`test/paint.test.ts`). If all nine places were taken it would stand at the bottom all the same; neither recording comes to that.

### Feet and miles, or metres and kilometres

Feet and miles for someone who never chose (`UNIT` in `src/config.ts`): most of the people who can buy the glasses today live in the United States. The other choice is metres and kilometres. Inside the app everything stays in metres; the unit decides how a number is written, and which radii the circle takes (`core/units.ts`).

- **The conversions are the exact ones:** 1 ft = 0.3048 m, 1 mi = 1609.344 m.
- **A distance in a row:** feet to the nearest 10 ("560ft"), under 10 ft "<10ft", and from 1,000 ft on miles with one decimal ("0.2mi" is the first: 1,000 ft is 0.19 mi). A dot's place is an estimate between two stops, so a single foot would claim more than is known. From 0.2.0 metres are rounded the same way: to the nearest 10 ("170m"), under 10 m "<10m", from 1 km kilometres with one decimal.
- **A ring is a round number in the unit it is labelled in.** So the circle has other radii in feet and miles:

| Step | Metres | Feet and miles | Half-way ring | Its size in metres |
|--|--|--|--|--|
| 1 | 500 m | 1,500 ft | 750 ft | 457.2 |
| 2 | 1 km | 3,000 ft | 1,500 ft | 914.4 |
| 3 | 2 km | 1 mi | 0.5 mi | 1,609.3 |
| 4 | 4 km | 2 mi | 1 mi | 3,218.7 |
| 5 | 8 km | 4 mi | 2 mi | 6,437.4 |

  Each radius in feet or miles is the largest round one that is not larger than the metric radius of its step (2,000 ft would be 610 m, and 5 mi would be 8.05 km) and whose half is round too. So a circle in feet or miles never shows a place that the metric circle of its step would not show.
- **Where the choice is made:** in the glasses' own menu (the app's entry there says what a pick does: "Units: use meters", then "Units: use feet"), and on the phone page, where the choice in use is marked. The words on the lens and on the phone page are American ("meters"), for the same reason feet are the first choice.
- **Saved** with the rest of the app's state, by name. A state saved by 0.1.0 names no unit and gets feet.

### How often the picture is sent

What was measured on real glasses (with a small test app, 2026-12-08): pictures of 120 to 310 bytes reached the lens in a **median of 158 ms**; the first send took 745 ms. This replaces the 0.8 s that the first plan assumed. A radar half is 0.8 to 2.0 KB, several times as large as those pictures, and **nobody has timed one yet**.

One switch, `RHYTHM` in `src/config.ts`, chooses among three rhythms (`src/pace.ts`). The words change every second in all three.

| Rhythm | A new picture | What the wearer sees | Cost and risk |
|--|--|--|--|
| **`paced`** (the choice) | every 2 s at 500 m, 3 s at 1 km, 4 s at 2 km, 6 s at 4 km, 8 s at 8 km; in feet and miles the same five waits at 1,500 ft, 3,000 ft, 1 mi, 2 mi, 4 mi. It waits at least three times as long as the last pictures took, and never more than 20 s | At 500 m downtown a dot moves a median of 1.3 pixels between pictures (3.1 for the fastest tenth): close to a glide | If a half goes through in about 160 ms, the radio works a sixth of the time. If it takes 0.8 s, the rule gives a picture every 5 s by itself |
| `steady` | every 5 s, whatever the circle and the glasses | Hops: a median of 3.3 pixels, 7.8 for the fastest tenth | The first plan. Safe if pictures are slow, wasteful of the fast link if they are not |
| `fastest` | every second | About 0.7 pixels a second: many pictures show the same dots | The radio never rests. Battery and radio load are not measured |

Why `paced`:

1. **The fast figure is for small pictures.** A rhythm fixed at 1 to 2 s would bet that a half several times as large is as fast. `paced` starts there and steps back by itself when it is not: it reads how long the last five pictures took and rests three times that.
2. **A pixel is the unit.** At 500 m a downtown dot moves 0.7 pixels a second, so a picture each second often shows the same dots. 2 s is about one pixel a picture. In a wider circle a pixel is more metres, so the wait grows with the radius.
3. **A half that did not change is not sent** (`src/halves.ts`). In the walk 7 halves of 154 were left out; in a quiet town more.
4. **A ring press does not wait for the rhythm.** Its picture (the ring around the pick) is asked for at once. One picture goes at a time, and the newest one wins.
5. **A picture never shows a moment ahead of the clock.** It shows the latest whole period, so a picture and the words beside it are at most one period apart.

For about a tenth of a second the upper half is new and the lower one old (0.8 s if a half is slow). The simulator took a half in a median of 2 ms, so it says nothing about this.

### The data seam

`src/source.ts` is the one interface between the radar and its data. A source gives a "sight" (a place, the trip pieces, the clock's moment) or the lines to show while it has nothing.

| Source | Where it gets vehicles | In the built app |
|--|--|--|
| `live` (`src/live.ts`) | Transitous `map/trips` in a box around the wearer: one answer moves the dots for about three minutes, then the next is asked | **the only source in the built app from 0.3.0** |
| `recorded` | the answer in `src/recorded/`, replayed on the wall clock at one of its two places: 3 minutes, then again from the start | the built app's source up to 0.2.0; now for the tests and the web demo only |

The recorded answer holds only the fields `core/` reads: 164 KB (28 KB compressed). The answer as Transitous sent it is in `fixtures/` (274 KB). The answer the store pictures replay is in `shots/` (339 KB, as sent).

**What holds the built app to Transitous alone**, each held by a test in `test/build.test.ts`:

1. `SOURCE` is `'live'` and `CONTACT` is the app's public repository, `https://github.com/IndieDevYulin/ride-radar`, written only in `src/config.ts`. No e-mail address anywhere in the app, the store text, the phone page or this README.
2. `app.json` asks for two permissions: `network` with the whitelist `https://api.transitous.org` and nothing else, and `location`.
3. The built JavaScript names two addresses: the Transitous host it asks, and `https://github.com`, the contact's host, which it only names in the request's User-Agent (so `package.json` lists it under `kit.linksOnly`, beside the two source pages the phone shows). The kit's check of `dist/` fails on any other.
4. **No recorded answer ships.** The recorded source is dead code in the live build, and a JSON module that nothing reads is dropped (`vite.config.ts`), so the build is about 150 KB. The answer the store pictures replay comes in only through `shots/shots.ts`, which `src/main.ts` imports only when Vite builds in the mode "shots" (`npm run shots:build`, into `dist-shots/`, which is never packed). A test reads both answers and finds none of their stop names, trip ids or paths in `dist/`, from which the pack is made.

Up to 0.2.0, with `SOURCE` `'recorded'` and an empty `CONTACT`, the built app held no Transitous host, no `fetch(` and no address at all, and `app.json` asked for no permission.

The wearer's position: `src/position.ts` asks the phone through the SDK and refuses a fix that is missing, impossible or coarser than 250 m. It is used by the live source only, which asks the phone every 20 s and moves the radar's centre with the wearer. In the recorded build the wearer stands at the recording's public point.

**What the live build says when it has no rides to draw** (`src/live.ts`, `src/lens.ts`, each held by a test in `test/live.test.ts` or `test/run.test.ts`):

| When | The lens's list says |
|--|--|
| the app has just started, or has no position yet | "Waiting for your position from the phone..." |
| the phone gives no position | "Location is off. Allow location for Ride Radar in the Even app, or pin a stop on your phone." |
| the position is known, the first answer is on its way | "Asking Transitous for rides near you..." |
| no answer ever came | "Cannot load transit data. Check phone internet connection. Retrying at 12:31pm." |
| the last answer's five minutes are over and no new one came | "Live feed offline. Check phone internet. Last update 12:25pm. Retrying at 12:31pm." |
| the wearer has left the last answer's area | "You have left the area of the last answer. Next try 12:31pm." |
| no glasses hold the page (a browser alone) | "Connect your glasses. Open Ride Radar on your G2 glasses to start live updates." |
| glasses disconnected after an answer ran out | "Glasses disconnected. Check Bluetooth in the Even app, then reopen Ride Radar to resume." |
| the app exited and the last answer's five minutes are over | "Ride Radar closed. Reopen Ride Radar in the Even app to resume live updates." |

While an answer is drawn, the line under the list (where the legend stands) says what the radar cannot show by itself: "No update. Retry 12:31pm" after a failed try, or "Paused. Reopen app." / "Paused. Check glasses." while nothing is asked. Where no ride at all is inside the widest circle, the line under the list reads "No rides within 4 mi" (8 km), in place of "Nothing moving near you". The phone page shows the same note over its list. The times follow the backoff below: 2, 4, 8, then 16 minutes after a failed try.

### State

Saved through the Even app, by name: the place, the wall-clock moment its replay began, the pick, the view, the unit, and from 0.4.0 the radius chosen ("auto" or a step) and the pin (a name and a position). A state saved before 0.4.0 comes back as auto with no pin. A filter set on the phone page is not saved: the next start shows every ride again, so a filter set once and forgotten never hides a ride for good. A restart comes back to them. The first screen goes up before anything is read, so a wearer who chose metres sees feet for a moment at each start (in the simulator: under a tenth of a second), and then the page is made again once, in metres. The clock and the radius the circle has at a moment are never saved: they are read again. Nothing counts ticks, so a page that slept under a locked phone wakes at the right moment of the replay and sends everything again.

## The phone page

Until 0.1.1 the phone page held a preview of the lens. The developer asked to take every "on your glasses" part out of the phone (2026-12-09: "can remove the on your glasses section from all mobile UI?"). From 0.2.0 the phone page is the phone's own view of the same rides (`src/phone.ts`, drawn by `src/companion.ts`, which the web demo uses too):

| Part | What it does |
|--|--|
| top line | the place ("Near you"), LIVE, the clock time of the answer ("as of 12:25pm"), whether glasses took the page, and the settings button. Over the list, the source's note while it has one ("No update. Retry 12:31pm") |
| radar | the lens's scene, larger. Touch a ride or its name to pick it; touch it again to let go. Rides a filter hides are faint points |
| chips | "All", then one chip for each line in view, nearest first. A chip shows only its lines, on the phone and on the glasses |
| list | every row, in the lens's order, with whose stop it is and whether it is tracked; the rows the lens shows are marked "on lens". Touch a row to open it: its next stops with their clock times, "your stop" marked ("pin's stop" while pinned), and where it is in street words. The lens opens the same ride |
| settings | units (feet by default), the radius (Auto and the five steps, named in the unit in use), the centre (you, or a pin: a stop found by name, or where you stand; a live source only), about the data, how to test, the sources, your data, and a status block for testing (the recorded build also listed its two places) |

A pick, an opened ride or a filter set on the phone is the app's one state (`choose` and `filterTo` in `src/app.ts`), so the glasses follow at once; a ring press shows on the phone. Everything on the page is in English.

**The phone's filter also governs the lens** (the developer's ruling, 2026-12-10: "Yes"). The lens's count line then reads "5 of 13 shown", and a filter that hides everything reads "0 of 13 shown: filter". The other choice is a filter on the phone only, with the lens always showing every ride.

`npm run phone` (written for the recorded build of 0.2.0) walks the built page in headless Chrome at 390 px with no glasses and no network: the main screen, a row opened and closed, a chip, the address's filter, the settings sheet and the unit switch in it. At each step nothing is wider than the screen, every control is at least 44 px high, and no console error; once, that the page holds no copy of the lens and no word that is not English; at the end, that nothing was asked of any host but its own server.

## What is real and what is not

From 0.3.0 the vehicles are live: real answers of Transitous around the wearer. What is below was written for the recorded build of 0.2.0, and holds for the code under the lens, which is the same; where it speaks of the replay, the two places or the recorded answer, it is about that build and the web demo.

Real:

- **The data.** One answer of [Transitous](https://transitous.org) to `map/trips`, fetched once on 2026-12-08 at 11:53 Pacific time for a box around Powell and Market in San Francisco: 291 trip pieces of 148 vehicles. It is in `fixtures/`, unchanged.
- **Both places.** The app stands at two public corners inside that one answer: Powell and Market, which it was asked for, and Geary and Leavenworth, a bus stop about 650 m to the west where three or four vehicles are near. There the circle widens by itself and narrows again, from the recorded data alone: in feet from 1,500 ft to 3,000 ft at 62 s into the replay and back at 152 s, in metres from 500 m to 1 km at 86 s and back at 146 s.
- **The code under the lens.** `core/` is what the glasses app runs: it reads the answer, places the vehicles, picks the radius, lays out the radar and writes every line of text.
- **The limits of the lens.** 576 × 288, 16 green levels, at most 4 image containers of 288 × 144 and 8 text containers. Tests hold every page of both replays to them.
- **The app's life in the simulator.** The built app was walked through 31 steps in Even's simulator (0.9.5): first screen, the picture moving by itself, every gesture, the unit switch in the glasses' menu there and back, both places, the circle widening and narrowing in feet and widening in metres, exit. The last run (2026-12-09, 22:41 Pacific) used the simulator's Linux build in a container with no route out, whose lens frames were checked to be the same pixels as the Mac build's. All 31 steps passed, with the page's clock running: 77 radar pictures, all taken, 147 halves sent and 7 left out as unchanged, no console error, no note from the app, no request outside the app's own files. A radar picture sent after the double tap at the root is noted, not judged: the simulator clears the page at once (it draws no exit dialog), so whether one lands there is a race of its timers. Three of the five runs that evening ended with such a picture failing there ("sendFailed"), the last run among them; in the other two none failed. On the glasses the exit dialog stands over the page; what happens to a picture sent then is item 17 under "What only real glasses can settle".

Not real:

- **Nothing is live in the recorded build.** It and the demo replay the three recorded minutes and start over. The live build (0.3.0) asks Transitous; its requests were checked from a Mac on 2026-12-10. See "Live data" below.
- **The dots are estimates, in the app as here.** See the next section. The motion is smoother than a real bus: an estimate glides between stops, a bus stops and goes.
- **The replay's clock starts at the time of the answer** (11:52am), which the lens shows; the answer was fetched about a minute later. So the whole recorded span can be shown.
- **The wearer stands still at a fixed public point.** No GPS, no walking.
- **The second place sees a little less than a live app would.** The answer was asked for a box around Powell and Market, which reaches at least 1.45 km from that corner (read from the answer: `test/radar.test.ts`). The 1 km circle at Geary and Leavenworth reaches up to about 170 m past its western edge. A vehicle in that sliver, about 4% of the circle, is missing from the radar. In feet the circle there is 3,000 ft (914 m), which reaches about 86 m past the edge: every radius in feet or miles is a little smaller than the metric one it stands for, never larger.
- **Nothing wider than 1 km (3,000 ft), and never old.** The answer covers about 1.5 km and three minutes. So this version never shows the 2, 4 or 8 km circle (1, 2 or 4 mi), and its replay starts over just before the answer would turn old. Both are held by tests on constructed data, marked as such: a replay stretched to six minutes, and the answer cut down to two rides (`test/load.ts`, `test/live.test.ts`). During development a second, longer recording of a small town showed both from real data. It is not part of this repository.
- **The timing of the picture is not known.** Small pictures took a median of 158 ms on real glasses. A radar half is larger and has not been timed, alone or two in a row. The web demo still models 0.8 s a picture.
- **The widths of the text are estimates.** The glasses draw text in their own font. The kit's width table comes from the simulator.
- **The steps of brightness are not judged.** The simulator draws them close together, and two of the picture's four alike (see "Brightness").
- **What has been seen on the glasses is little, and was looked at, not measured.** 0.1.0 was loaded onto real glasses once; the three wishes behind 0.1.1 come from that look. 0.2.0's changes come from a rider's review of 0.1.1. On 2026-12-10 the developer checked 0.2.0 on the glasses and answered yes to three things the simulator cannot show: a tap, then a hold, opens the glasses' menu with Ride Radar's entry and its unit switch; the four steps of brightness can be told apart; with the phone locked the age line keeps counting ("it moves"). The live builds (0.3.0, and 0.4.0 with the radius setting and the pin) have not yet been looked at on the glasses: how the glasses' menu shows seven entries, and whether a pin reads at a glance, are seen only in the simulator so far. See "What only real glasses can settle".
- **The phone page has not run inside the Even app.** It was walked in headless Chrome at a phone's width, and the simulator shows it beside the lens.

### What only real glasses can settle

About the menu:

1. **How it opens.** Even describes a tap, then a hold. The simulator opens it on an input of its own, and a long press does nothing there. *Seen on the glasses on 2026-12-10 (0.2.0): a tap, then a hold, opens the menu with Ride Radar's entry and its unit switch.*
2. **What it looks like, and what else is in it.** The simulator shows the app's entries alone (from 0.4.0 up to seven, five at a time), in a panel over the left half. Even's own entries, if the glasses add any, are not shown.
3. **How a name is cut.** The simulator cuts at about 21 characters. The entries are 12 to 17 characters. The glasses' own limit is 32 bytes.
4. **Whether a page that is made again while the menu closes is taken,** and what the lens shows in between. In the simulator it is taken, and the radar is whole again within one picture.
5. **Whether the app is told "foreground" and "background" around the menu** as in the simulator, and if so, **whether the radar picture that is then sent draws over the open menu.** In the simulator it does not.

About brightness:

6. **Whether four steps are told apart** on the lens, in the picture and in the words, in daylight and indoors. *The developer told them apart on the glasses on 2026-12-10 (0.2.0).*
7. **Whether the dimmest step can be read:** words at 1 of 4, and the routes and corner words at 5 of 15, drawn 1 pixel wide.
8. **How the steps of words sit against the steps of the picture.** In the simulator a word at level 1 has the opacity of a picture pixel at level 4, and a word at level 2 that of level 5. If the glasses do the same, the legend's words are a little dimmer than the routes, and the head line dimmer than the rings. The four steps would then need other numbers in the words than 4, 3, 2, 1.

About the words of 0.2.0:

9. **Whether "?" after a distance, and "passed" in its place, read at a glance,** and whether "*" is a clear mark for the pick in the glasses' font.
10. **Whether cut stop names read:** "Geary/Pow.", "Po./O'Farrell", "Powell/Mar.", "on Mar., Powell > Stock.". The cuts are made by the kit's width table, an estimate from the simulator; the glasses' font may keep more letters or fewer.
11. **Whether the north triangle (9 pixels wide, at step 3) is seen** at the top of the rim.
12. **Whether a list that holds its order for 10 s feels steady or stale** while a bus moves past.

About the phone page:

13. **How it sits in the Even app:** how tall its web view is (the radar and the chips take about 430 px, the list the rest), whether a touch on the radar finds the ride, and how the settings sheet scrolls.
14. **How quickly the glasses follow a touch:** a pick or a filter sends the words at once and the radar picture after them.

About the rest:

15. **The first screen of a wearer who chose metres** shows feet until the saved choice is read. How long that is on the glasses is not known.
16. **A page made again** costs the whole radar twice over the radio (two halves). It happens on a change of unit, of radius or of pin (each changes the menu's entries), and once at such a wearer's start.
17. **A radar picture sent while the exit dialog stands.** A double tap at the root asks the glasses for their exit dialog, and the app goes on sending its picture every few seconds until the wearer answers. Whether the glasses draw such a picture under the dialog, refuse it, or show it over the dialog is not known. The simulator clears the page at once, so a picture sent then fails there (see "What is real").
18. **How seven entries sit in the glasses' own menu** (0.4.0): whether the list scrolls with the ring as in the simulator (five at a time there), and whether "Radius: 3,000 ft" (16 characters) is whole. And whether "Near Geary/Powell" and "near pin" tell a wearer at a glance that the radar is not centred on them.

And as before: whether the glasses take these PNG files at the pace chosen, how the small letters read, the exit dialog, the saved state across a real restart, a locked phone.

## Where a dot comes from

Transitous does not give GPS fixes. It gives, per vehicle and per pair of stops, the time it leaves the first stop, the time it reaches the second, and the path between them. Those times are the timetable, moved by the operator's live delay when there is one.

```
share of the way = (now − departure) ÷ (arrival − departure)
position         = the point at that share of the path's length
```

- Between two pieces of a trip the vehicle waits at the stop.
- A vehicle whose times carry no live delay is drawn hollow and a step dimmer, its row has "?" after the distance, and its detail says "Scheduled, not tracked".
- The lens says it twice: "Dots: estimates, not GPS" under the list, and "EST." inside the picture.
- One answer covers a few minutes, so the app can move the dots for that long without asking again. The clock time of the answer is always on the lens, in the radar's lower left corner. From 3 minutes on that corner says how old the answer is ("12:25pm, 3 min old") and the dots stop.

## The radar

- **North is up.** The glasses have no compass, and the iPhone's Even Hub web view gives no heading. So the picture does not turn with the wearer. The list names each vehicle's next stop, which tells the direction of travel without a compass.
- **The radius widens by itself:** the smallest of 1,500 ft, 3,000 ft, 1 mi, 2 mi, 4 mi (in metres: 500 m, 1 km, 2 km, 4 km, 8 km) that holds at least 3 vehicles. It widens at once. It narrows only at a re-check every 30 s, so one bus crossing the edge does not make the picture jump.
- **Glyphs:** bus ●, tram or cable car ■, train ○, ferry ◆. Up to 12 dots carry their line's name. A label is dropped where it would cover another label or dot.
- **The list** joins vehicles of one line that head for the same stop. Rides coming to a stop near you first, passed last, nearest first inside each; 5 rows in view, "1-5 of 12 near you". Its order holds for 10 s.
- **The ring:** scroll moves the pick through the list, and a ring on the radar follows it. Tap opens five lines about the picked vehicle (or the first one): line and kind, whose stop it is, the next stop with the time first, tracked or not, where it is in street words. Tap again goes back.

In the recording, in feet: Powell and Market holds 10 to 20 vehicles inside 1,500 ft for the whole replay. Geary and Leavenworth holds 3 or 4 inside 1,500 ft for the first minute, then fewer, and shows 32 to 43 inside 3,000 ft. In metres: Powell and Market holds 13 to 23 inside 500 m, and 57% to 90% of them carry a live delay. Geary and Leavenworth holds 3 or 4 inside 500 m, falls to 2 for half a minute, and then shows 43 to 47 inside 1 km.

## Live data

Transitous is run by volunteers, and its usage page (https://transitous.org/api/) is specific. Its conditions, and where this app stands:

| Condition | State |
|--|--|
| The source of the app is published (the service is for open-source, non-commercial use) | this repository, MIT licence |
| Every request names the application, its version and a way of contact | the code asks for `User-Agent: RideRadar/0.3.0 (+https://github.com/IndieDevYulin/ride-radar)` (`identity()` in `src/live.ts`). From Chrome the header is dropped (see "What a request can carry"); what leaves a page inside the Even app is not known yet |
| Many or automated requests are agreed with Transitous first (it counts more than 720 requests in 24 hours as many) | **asked, 2026-12-10**, in Transitous's chat room, with the rhythm below. Their answer: "Sounds like this is very clearly within our usage policy" |
| The sources are named with a visible link to https://transitous.org/sources/, and OpenStreetMap where its data is shown | on the phone page and in the store text |

Live data was first turned on for development (0.2.1, the developer, 2026-12-10: "can we turn on live data for dev/prototyping?"), with the developer's public GitHub profile as the contact. The same day the developer chose to submit the app on live data: 0.3.0, whose contact is this repository. The question of what a web-view app should send in place of a User-Agent (below) is put to Transitous separately.

### How the live version asks

One answer of `map/trips` covers a span of timetable, so the app does not need a request to move a dot. The rule (`LIVE` in `src/live.ts`, held by `test/live.test.ts`):

1. **Ask once** for the next 5 minutes of trips in a box of 1 km around the wearer, or around the pin while one is set (2, 4, 8 km only where fewer than 3 vehicles are inside; with a radius the wearer fixed, the box that covers it: "The radius you choose"). The box is centred on the point of a 100 m grid nearest the wearer (`snapCentre`, from 0.3.0), never more than about 71 m from the true position, so Transitous learns where the wearer is to about 100 m, not to a few metres. The radar on the lens stays centred on the true position. The box does not depend on the unit on the lens: a circle in feet or miles (1,500 ft to 4 mi) is never larger than the metric circle (500 m to 8 km) at the same step, so it lies inside the same box.
2. **Move the dots from that answer**, by the clock. No request.
3. **Ask again only when** the answer is 170 s old (ten seconds before the lens would call it OLD), or the wearer has moved more than half the box's half side from where the answer was asked for.
4. **Never two requests closer than 2 minutes**, whatever the reason: a wearer riding fast, a ring that is pressed, a page that wakes.
5. **After a failure the wait doubles:** 2, 4, 8, then 16 minutes. The lens says when the next try is.
6. **Nothing while the app is not on the lens:** no glasses holding the page, or after the Even app says the app exited. Locking the phone hides the web view without pausing live updates while the glasses still hold the app. Nothing without a position either.

Requests from one wearer:

| Case | Requests |
|--|--|
| **the worst case:** riding fast for a whole hour with the app on the lens | **at most 30 an hour** (one every 2 minutes) |
| standing or walking for a whole hour with the app on the lens | 22 an hour (one every 170 s) |
| a look of five minutes | 2 |
| the app closed, the glasses off | 0 |
| Transitous not answering for an hour | 6 |

The phone is asked for its position every 20 s. That is a question to the phone, not a request to anyone.

### What a request can carry

The app is a web page inside the Even app's web view, and a page does not control its requests the way a program does.

| Transitous asks for | What a page can do |
|--|--|
| a `User-Agent` with the application's name, the client's version and a way of contact | It can ask for one: the live source sets `User-Agent: RideRadar/<version> (+<website>)`. The Fetch standard allows a page to set this header, but browsers differ in whether they honour it, and where they do, the request is no longer a "simple" one: the service must then permit that header to pages of other sites (a CORS preflight), or the request fails |
| or, from a browser, a `Referer` whose website carries the contact | It cannot choose it. The web view writes the Referer from the page's own address, which belongs to the Even app, not to this app's website. It may be empty |

So the contact value in `src/config.ts` is the address of a public website (this repository), never an e-mail address: it ships in the app, where anyone can read it.

**Measured on 2026-12-10** (one request each, below):

- **Transitous permits the header.** A CORS preflight asking for `user-agent` from another site was answered 200 with `access-control-allow-origin: *` and `access-control-allow-headers: *`. Every answer carries the same two headers.
- **Chrome drops it.** A page in headless Chrome 158 on the Mac made the app's own request, `fetch(url, { headers: { 'User-Agent': 'RideRadar/0.2.1 (+https://github.com/IndieDevYulin)' } })`. Chrome sent no preflight and its own User-Agent ("… HeadlessChrome/158 …"), with the page's address as `Origin` and `Referer`, and the answer came back 200 (339,812 bytes). So from a Chromium web view (Android's is one) the contact does not reach Transitous at all: neither header carries it.

**Still not known:** what the Even app's web view on the iPhone sends. The phone page's "Status for testing" block has a line `this page: origin … | user agent …`: it shows what the web view would put on a request by itself (read on the phone, never sent). Whether WebKit there honours the app's User-Agent is shown only by a request from the glasses.

No proxy and no server of the developer's own is planned: the requests go from the wearer's phone to Transitous directly.

### What was verified with real requests (2026-12-10)

16 requests to `https://api.transitous.org` from the Mac, between 12:24 and 12:36pm Pacific: 15 with curl, each with `User-Agent: RideRadar/0.2.1 (+https://github.com/IndieDevYulin)`, and one from headless Chrome (above). Only at public points: Powell St & Market St, San Francisco (37.7847, -122.4079), and one public point in a small town. Every request was the app's own address (`tripsUrl()`), for the next 5 minutes, except where a row says otherwise.

| What | Asked | Found |
|--|--|--|
| **The path** | `/api/v5/map/trips` and `/api/v6/map/trips`, the same box (1 km) | both 200, the same 367 trip pieces of 128 trips. The shape is the recording's: a list of pieces with `trips`, `mode`, `from`, `to`, `departure`, `arrival`, their scheduled twins, `realTime`, `polyline`, `distance`, `routeColor`. One difference: v6 leaves a stop's `level` out when it is 0, which `core/` reads as 0 anyway. **v5 is kept** (`TRIPS_PATH`); both read the same |
| **`zoom`** | 10, 13, 14, 15, 16, the same box | 13 to 16 bring every kind in the box: bus, tram, cable car, subway, coach (358 to 367 pieces, the differences from the minutes moving on). At 10 the cable cars are missing (300 pieces, no `FUNICULAR`). **15 is kept** |
| **The answer's size, San Francisco** | boxes of 1, 2, 4, 8 km (half side) at Powell & Market | 1 km: 339 KB (35 KB as sent, gzip), 83 vehicles at that moment, 60 of them with a live delay, 19 inside 500 m. 2 km: 677 KB (69 KB). 4 km: 1.15 MB (109 KB). 8 km: 2.05 MB (196 KB), 2,323 pieces. Answers took 0.6 to 1.2 s. Reading the 8 km answer and placing its vehicles took 7 ms on the Mac. Downtown never needs more than the 1 km box |
| **A small town** | a second, small-town network, at a public point | **covered**: its buses come back, most with a live delay |
| **An error** | a request without `max` | 400, `{"error":"missing parameter: max"}`. The app reads it as a failure ("not a list"), never as an empty street |
| **No limits seen** | | no rate-limit header in any answer; the server names itself `MOTIS v2.11.4` and sends `link: <https://transitous.org/sources/>; rel="license"` |

Not verified, because only the glasses can show it:

- **The phone's position call** has only run against a fake, and how often a phone may be asked is not known.
- **What the Even app's web view sends** with a request (above).
- **An answer's reading time on the phone.** On the Mac it is a few milliseconds even for 8 km.
- **The rhythm itself on the glasses:** it is held by tests on a fake clock and a fake network, not yet watched on a real one.

## Sources and licences

- **Vehicle data:** [Transitous](https://transitous.org) and the transit operators whose timetables and live delays it gathers. Its sources, operator by operator: https://transitous.org/sources/
- **Two recorded answers** of Transitous are the only third-party data in this repository, each fetched once and unchanged: `fixtures/` (8 December 2026, for the tests and the web demo; whose feeds it holds, as far as the answer itself says, is in the next section) and `shots/` (10 December 2026, for the store pictures; its trip ids name the same feeds, SFMTA and the regional Bay Area feed, with Marin Airporter and one intercity coach). Neither is in the built app.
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
| `core/approach.ts` | coming or going: whether a ride will reach a stop near the wearer, is at one, or has passed |
| `core/trips.ts` | a Transitous answer → trip pieces → the vehicles at a moment (the estimate) |
| `core/radar.ts` | who is inside the circle, the radius ladder, the radar as shapes in pixels |
| `core/units.ts` | feet and miles or metres and kilometres: the exact conversions, how a distance and a ring are written, the radii of each unit |
| `core/words.ts` | every line of text, each at most 24 plain characters |
| `core/app.ts` | the state, the ring, and the lens page (2 pictures + 8 lines) |
| `src/config.ts` | the four switches: source, contact (a website's address), rhythm, the unit for someone who never chose |
| `src/source.ts`, `src/recordings.ts`, `src/recorded/` | the seam, the recorded source and its answer |
| `src/live.ts`, `src/position.ts` | the live source and the phone's position: the source of the built app |
| `shots/` | the store pictures only: one saved answer of Transitous and the source that replays it (`npm run shots:build`); never in the built app |
| `src/paint.ts`, `src/font.ts`, `src/png.ts` | the radar picture: shapes → four of 16 levels → two PNG halves; where the two rings' ranges stand |
| `src/lens.ts` | the page's boxes and their steps of brightness, and core's words set for the lens's font |
| `src/app.ts` | the app's state on top of core: the ring, dead ends, the replay's lap, the unit and its entry in the glasses' menu, what is saved |
| `src/halves.ts`, `src/pace.ts` | one picture as two sends; when the next picture is due |
| `src/run.ts`, `src/main.ts`, `src/phone.ts` | the app on the kit's shell, its start, and the phone page |
| `src/companion.ts` | what the phone page draws from core's page: its radar, chips and rows (the web demo uses it too) |
| `src/kit/`, `test/kit/`, `scripts/kit/`, `KIT.md` | the shared skeleton, a tracked copy (kit 0.2.9) of code that the developer's other glasses apps use too. Never edited here: `kit.lock.json` holds its hashes |
| `scripts/walk.mjs` | the simulator walk |
| `scripts/phone.mjs` | the phone page in headless Chrome at 390 px: pictures and checks |
| `scripts/recorded.ts` | fixtures → the answers as shipped |
| `fixtures/` | the recorded answer as sent, and the two public points |
| `core/filter.ts` | a filter over the rides, and the chips the phone page offers for it |
| `demo/`, `scripts/artifact.ts` | the web demo (the lens beside the app's phone page) and its one-file form |
| `test/` | 387 tests |

`core/` is pure: no network, no clock, no canvas. The app adds two dependencies, both pinned: Even's SDK and `fflate` (MIT) for the PNG's compression. No engine code.

### One thing the app does beside the kit

When the app was written, the kit's shell could send one picture to one image box. A radar is two boxes and a new picture every few seconds. So the app wraps the kit's `Host` (`src/halves.ts`): the shell is given a small "ticket" instead of a picture, and the wrapper sends the two halves it stands for, in order, leaving out a half the box already holds. The app keeps the last six pictures itself. Since kit 0.2.7 a layout may have several image boxes with a picture for each. The app keeps its wrapper all the same: the kit sends every box's picture, and the wrapper leaves out the half that did not change. The wrapper hands the app's menu entries on to the host untouched. No kit file is changed here.

### The web demo: the lens and the phone page, one state

`demo/` is a page to judge the two views together, not a part of the app. Left stands the lens, drawn by the app's own painter and words (`src/paint.ts`, `src/lens.ts`) on `core/`'s page. Right stands the app's phone page as `src/companion.ts` draws it: a larger radar that can be touched, a chip for each line in view, and the whole list. The phone holds no copy of the lens. Both read one `core/` state, so each follows the other.

What the phone can ask of `core/` that the ring cannot, each with tests (`test/filter.test.ts`, `test/run.test.ts`). Since 0.2.0 the app's phone page uses both:

- **A direct pick** (`select` in `core/app.ts`): this very ride, from a touch on its shape, its name or its row. A row opens with its next stops, and the lens shows that ride's detail.
- **A filter** (`core/filter.ts`): lines, and kinds (bus, tram, train, ferry). The page offers a chip for each line in view and none for kinds. The lens obeys it and its count line reads "5 of 13 shown". The circle's radius is never chosen by the filter. A filter that hides everything reads "0 of 13 shown: filter" on the lens, and the phone's radar keeps the hidden rides as faint points.

A row names the next stop, not the end of the line: the answer does not say where a ride ends.
