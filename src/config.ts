// config — the switches. Each is one value, and nothing else in the app decides what they decide.
//
// The store build asks Transitous for live data (0.3.0, from 2026-12-10). Why it may: Transitous answered the question about
// this app's way of asking in their chat room, "Sounds like this is very clearly within our usage policy" (2026-12-10;
// README, "Live data"), and the developer chose to submit the app on live data the same day. Until 0.2.0 the app replayed
// a recorded answer; that source is still here, for the tests and the web demo, and never in the built app.

/** Where the vehicles come from. 'recorded': a recorded answer, replayed. 'live': Transitous, around the wearer. The
 *  built app is 'live': the build then holds the live source and the position call, and the recorded source is dead code
 *  it drops, with its answer (test/build.test.ts holds both). */
export const SOURCE: 'recorded' | 'live' = 'live'

/** The way of contact that Transitous's usage page asks for with every request: the address of a public website that
 *  says who runs the app. The app's public source repository (until 0.2.1 the developer's public profile stood in). This
 *  is the only place in the code the address is written. While it is empty, or anything but an https address, the live source asks nothing, whatever
 *  SOURCE says. Never an e-mail address: whatever is here ships in the app and can be read by anyone. */
export const CONTACT = 'https://github.com/IndieDevYulin/ride-radar'

/** How distances are written for someone who has never chosen: 'ft' is feet and miles, 'm' is metres and kilometres.
 *  Feet, because most of the people who can buy the glasses today live in the United States (the operator, 2026-12-09).
 *  The wearer changes it in the glasses' own menu or on the phone page, and the choice is saved with the app's state. */
export const UNIT: 'ft' | 'm' = 'ft'

/** How often the radar picture is sent (src/pace.ts holds the choices and the reasons). */
export const RHYTHM: 'paced' | 'steady' | 'fastest' = 'paced'

/** The app's version, as the live source names itself to Transitous. test/build.test.ts holds it to package.json. */
export const VERSION = '0.4.2'
