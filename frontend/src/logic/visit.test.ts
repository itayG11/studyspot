import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { countVisit, isVisit, LAST_VISIT_KEY, leaveOutThisBrowser } from './visit'

const PERSON = { userAgent: 'Mozilla/5.0 Chrome/160', webdriver: false }
const send = vi.fn((_url: string, _init: RequestInit) => Promise.resolve(new Response(null, { status: 204 })))
const bodies = () => send.mock.calls.map(([, init]) => JSON.parse(String(init.body)))

beforeEach(() => {
  localStorage.clear()
  send.mockClear()
  vi.stubGlobal('fetch', send)
  window.history.pushState({}, '', '/demo?secret=1')
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('countVisit', () => {
  it('sends only "first today", with no cookies', () => {
    void countVisit()
    const [url, init] = send.mock.calls[0]
    expect(url).toMatch(/\/visits$/)
    expect(init).toMatchObject({ method: 'POST', credentials: 'omit', keepalive: true })
    expect(bodies()).toEqual([{ first_today: true }])
  })

  it('is a new visitor once a day, by the clock in Israel', () => {
    void countVisit(new Date('2026-12-28T10:00:00Z'))
    void countVisit(new Date('2026-12-28T21:59:00Z')) // 23:59 in Israel
    void countVisit(new Date('2026-12-28T22:00:00Z')) // midnight
    expect(bodies().map((b) => b.first_today)).toEqual([true, false, true])
    expect(localStorage.getItem(LAST_VISIT_KEY)).toBe('2026-12-29')
  })

  it("does not count the system admin's browser, even signed out", () => {
    leaveOutThisBrowser()
    void countVisit()
    expect(send).not.toHaveBeenCalled()
  })

  it('counts a visit, not a new visitor, when storage is refused', () => {
    vi.spyOn(Storage.prototype, 'getItem').mockImplementation(() => { throw new Error('refused') })
    void countVisit()
    expect(bodies()).toEqual([{ first_today: false }])
  })

  it('never breaks the page, and tries again as a first visit, when the call fails', async () => {
    send.mockRejectedValueOnce(new Error('down'))
    await expect(countVisit()).resolves.toBeUndefined()
    send.mockResolvedValueOnce(new Response(null, { status: 429 }))
    await countVisit()
    send.mockImplementationOnce(() => { throw new Error('an extension broke fetch') })
    await expect(countVisit()).resolves.toBeUndefined()
    expect(bodies().slice(0, 2)).toEqual([{ first_today: true }, { first_today: true }])
  })
})

describe('isVisit', () => {
  it('leaves out the wall screen and the widget in other sites', () => {
    for (const path of ['/embed/demo', '/screen']) expect(isVisit(path, PERSON)).toBe(false)
    for (const path of ['/', '/demo', '/screens-of-all-kinds']) expect(isVisit(path, PERSON)).toBe(true)
  })

  it('counts a phone whose name ends in "bot"', () => {
    expect(isVisit('/demo', { ...PERSON, userAgent: 'Mozilla/5.0 (Linux; Android 14; CUBOT KINGKONG)' })).toBe(true)
  })

  it('leaves out robots, and who asked not to be counted', () => {
    expect(isVisit('/demo', { ...PERSON, webdriver: true })).toBe(false)
    expect(isVisit('/demo', { ...PERSON, globalPrivacyControl: true })).toBe(false)
    expect(isVisit('/demo', { ...PERSON, userAgent: 'Mozilla/5.0 (compatible; Googlebot/2.1)' })).toBe(false)
  })
})
