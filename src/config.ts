// config — the switches. Each is one value, and nothing else in the app decides what they decide.

/** Where the vehicles come from. 'recorded': the answer shipped in the app, replayed. 'live': Transitous, around
 *  the wearer. 0.1.0 is 'recorded': with this value the build leaves the live source and every network call out of the
 *  app altogether (test/build.test.ts holds that). Do not set 'live' before Transitous has agreed to the way this app
 *  would ask (README, "Before a live mode"). */
export const SOURCE: 'recorded' | 'live' = 'recorded'

/** The way of contact that Transitous's usage page asks for with every request: the address of the app's public
 *  website (its source repository), which says who runs the app. This is the only place the address is written.
 *  Empty until that website exists. While it is empty, or anything but an https address, the live source asks nothing,
 *  whatever SOURCE says. Never an e-mail address: whatever is here ships in the app and can be read by anyone. */
export const CONTACT = ''

/** How often the radar picture is sent (src/pace.ts holds the choices and the reasons). */
export const RHYTHM: 'paced' | 'steady' | 'fastest' = 'paced'

/** The app's version, as the live source names itself to Transitous. test/build.test.ts holds it to package.json. */
export const VERSION = '0.1.0'
