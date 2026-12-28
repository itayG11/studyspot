// The site's own visit counter (backend app/usage.py): one call when the
// site is opened, saying only whether it is this browser's first visit
// today. No page, no account, no cookie, and nothing that names the browser:
// what it keeps for itself is a date, which never leaves it.

import { API_URL } from '../config'
import { dateInZone } from './zoned'

export const LAST_VISIT_KEY = 'studyspot:last-visit-day'
export const NOT_COUNTED_KEY = 'studyspot:visits-not-counted'

const ZONE = 'Asia/Jerusalem' // the server's day too
// Pages that stand open on a wall or inside another site: not a visit.
const NOT_VISITS = /^\/(embed|screen)(\/|$)/
const ROBOT = /(?<!cu)bot|crawl|spider|headless|lighthouse/i

type Surfer = Pick<Navigator, 'userAgent' | 'webdriver'> & { globalPrivacyControl?: boolean }

export function isVisit(path: string, who: Surfer = navigator): boolean {
  return !NOT_VISITS.test(path) && !who.webdriver && !who.globalPrivacyControl && !ROBOT.test(who.userAgent)
}

// True once a day. When storage is refused (private mode) the browser cannot
// know, so it is not counted as a new visitor every time.
function firstToday(now: Date): boolean {
  const today = dateInZone(now, ZONE)
  try {
    if (localStorage.getItem(LAST_VISIT_KEY) === today) return false
    localStorage.setItem(LAST_VISIT_KEY, today)
    return true
  } catch {
    return false
  }
}

function notCounted(): boolean {
  try {
    return localStorage.getItem(NOT_COUNTED_KEY) === '1'
  } catch {
    return false
  }
}

// The site's owner checks the site all day: from the first sign-in as system
// admin, this browser is left out, signed in or not.
export function leaveOutThisBrowser(): void {
  try {
    localStorage.setItem(NOT_COUNTED_KEY, '1')
  } catch {
    // not remembered; nothing else breaks
  }
}

// The server did not count it: the next visit today may be the first again.
function forgetToday(): void {
  try {
    localStorage.removeItem(LAST_VISIT_KEY)
  } catch {
    // nothing was remembered
  }
}

// Called before the page is drawn, so nothing here may ever throw.
export async function countVisit(now: Date = new Date()): Promise<void> {
  try {
    if (!isVisit(window.location.pathname) || notCounted()) return
    const first = firstToday(now)
    const counted = await fetch(`${API_URL}/visits`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ first_today: first }),
      credentials: 'omit',
      keepalive: true,
    }).then((answer) => answer.ok, () => false)
    if (first && !counted) forgetToday()
  } catch {
    // a visit that is not counted is simply lost
  }
}
