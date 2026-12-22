import { readFileSync } from 'node:fs'
import { chromium, type Browser, type Page } from 'playwright-core'
import { afterAll, beforeAll, describe, expect, it } from 'vitest'
import { buildSite, removeSite, startSite, type Behaviour, type Site } from './support/site.ts'

let browser: Browser
let dist: string
const sites: Site[] = []

beforeAll(async () => {
  dist = await buildSite()
  browser = await chromium.launch({ channel: 'chrome', headless: true, args: ['--mute-audio'] })
}, 120_000)

afterAll(async () => {
  await browser.close()
  await Promise.all(sites.map((site) => site.close()))
  await removeSite(dist)
}, 60_000)

const PHONE = { width: 390, height: 844 }
const WIDE = { width: 1440, height: 900 }

async function open(behaviour: Behaviour, path = '/', viewport = { width: 1280, height: 800 }): Promise<{ page: Page; site: Site }> {
  const site = await startSite(dist, behaviour)
  sites.push(site)
  const page = await browser.newPage({ viewport })
  await page.goto(site.url + path)
  await page.waitForSelector('.panel')
  await page.waitForFunction(() => document.getElementById('threads-left')?.textContent)
  return { page, site }
}

const seqs = (page: Page): Promise<number[]> => page.$$eval('.panel', (nodes) => nodes.map((node) => Number((node as HTMLElement).dataset['seq'])))
const olderRequests = (site: Site): string[] => site.requests.filter((path) => path.includes('before='))

describe('the cloth', () => {
  it('opens at the newest panel', async () => {
    const { page, site } = await open({ total: 30 })
    await expect.poll(() => page.$eval('#cloth', (cloth) => cloth.scrollWidth - cloth.scrollLeft - cloth.clientWidth)).toBeLessThan(2)
    expect((await seqs(page)).at(-1)).toBe(30)
    expect(site.requests[0]).toBe('/api/panels?limit=24')
  })

  it('gives each tile its real size before it loads', async () => {
    const { page } = await open({ total: 30 })
    await page.waitForFunction(() => [...document.images].filter((image) => image.complete).length > 2)
    const wrong = await page.$$eval<number, HTMLImageElement>('.panel img', (images) => images.filter((image) => image.complete && (image.getAttribute('width') !== String(image.naturalWidth) || image.getAttribute('height') !== String(image.naturalHeight))).length)
    expect(wrong).toBe(0)
  })

  it('fetches older panels once when scrolled left and never repeats a panel', async () => {
    const { page, site } = await open({ total: 30 })
    for (let attempt = 0; attempt < 3; attempt += 1) {await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })}
    await expect.poll(async () => (await seqs(page)).length).toBe(30)
    await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })
    await page.waitForTimeout(400)
    expect(await seqs(page)).toEqual(Array.from({ length: 30 }, (_unused, index) => index + 1))
    expect(olderRequests(site)).toEqual(['/api/panels?limit=24&before=7'])
  })

  it('centres the panel a share link names', async () => {
    const { page } = await open({ total: 30 }, '/p/12')
    const offset = (): Promise<number> =>
      page.$eval('.panel[data-seq="12"]', (panel) => {
        const box = panel.getBoundingClientRect()
        const view = (panel.parentElement ?? panel).getBoundingClientRect()
        return box.left + box.width / 2 - (view.left + view.width / 2)
      })
    await expect.poll(async () => Math.abs(await offset())).toBeLessThan(4)
    await expect(page.locator('#where').textContent()).resolves.toContain('Panel 12 of 30')
  })
})

describe('walking the cloth', () => {
  it('names the newest panel at the end of the cloth by position', async () => {
    const { page } = await open({ total: 30, missing: [3, 4, 5] })
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 27 of 27')
  })

  it('names a panel by its number in the link, whatever is hidden', async () => {
    const { page } = await open({ total: 30, missing: [3, 4, 5] }, '/p/12')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 9 of 27, woven 12 Jun')
  })

  it('takes a link to a removed panel to the newest end, as its message says', async () => {
    const { page } = await open({ total: 30, missing: [12] }, '/p/12')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 29 of 29')
    await expect.poll(() => page.$eval('#cloth', (cloth) => cloth.scrollWidth - cloth.scrollLeft - cloth.clientWidth)).toBeLessThan(2)
  })

  it('says so when a shared panel is missing or the address is not a panel', async () => {
    for (const path of ['/p/4', '/p/abc', '/p/999']) {
      const { page } = await open({ total: 30, missing: [4] }, path)
      await expect(page.locator('#missing').textContent()).resolves.toContain('not on the cloth')
      expect(await page.locator('#missing').isVisible()).toBe(true)
    }
    const { page } = await open({ total: 30, missing: [4] }, '/p/5')
    expect(await page.locator('#missing').isVisible()).toBe(false)
  })

  it('leaves the wheel to the page', async () => {
    const { page } = await open({ total: 30 })
    await page.evaluate(() => { document.body.style.minHeight = '3000px' })
    await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = cloth.scrollWidth / 2 })
    const before = await page.$eval('#cloth', (cloth) => cloth.scrollLeft)
    await page.mouse.move(400, 200)
    await page.mouse.wheel(0, 300)
    await expect.poll(() => page.evaluate(() => window.scrollY)).toBeGreaterThan(0)
    await expect(page.$eval('#cloth', (cloth) => cloth.scrollLeft)).resolves.toBe(before)
  })

  it('shows buttons that walk along the cloth and stop at the ends', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.locator('#newer').isDisabled()).resolves.toBe(true)
    const first = await page.locator('#where').textContent()
    await page.click('#older')
    await expect.poll(() => page.locator('#where').textContent()).not.toBe(first)
    await expect(page.locator('#newer').isDisabled()).resolves.toBe(false)
    await expect(page.locator('.hint').textContent()).resolves.toContain('arrow keys')
  })

  it('fits one whole panel on a phone', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    const box = await page.$eval('.panel[data-seq="30"]', (panel) => {
      const { left, right } = panel.getBoundingClientRect()
      return { left, right }
    })
    expect(box.left).toBeGreaterThanOrEqual(-1)
    expect(box.right).toBeLessThanOrEqual(PHONE.width + 1)
  })
})

describe('moving along the cloth', () => {
  it('walks with the arrow keys right after load and after pressing Older', async () => {
    const { page } = await open({ total: 30 })
    const where = (): Promise<string | null> => page.locator('#where').textContent()
    await page.keyboard.press('ArrowLeft')
    await expect.poll(where).toContain('Panel 29 of 30')
    await page.click('#older')
    await page.keyboard.press('ArrowLeft')
    await expect.poll(where).toContain('Panel 27 of 30')
    await page.keyboard.press('ArrowRight')
    await expect.poll(where).toContain('Panel 28 of 30')
  })

  it('leaves the arrow keys to a text field', async () => {
    const { page } = await open({ total: 30 })
    await page.click('#moment')
    await page.keyboard.press('ArrowLeft')
    await page.waitForTimeout(300)
    await expect(page.locator('#where').textContent()).resolves.toContain('Panel 30 of 30, woven 30 Jun')
  })

  it('jumps to the start and to the newest panel', async () => {
    const { page } = await open({ total: 30 })
    await page.click('#start')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 1 of 30')
    await expect(page.locator('#older').isDisabled()).resolves.toBe(true)
    await expect(page.locator('#start').isDisabled()).resolves.toBe(true)
    await page.click('#newest')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 30 of 30')
    await expect(page.locator('#newest').isDisabled()).resolves.toBe(true)
  })

  it('disables Older at the first panel on a phone and shows it plainly', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    await page.click('#start')
    await expect.poll(() => page.locator('#older').isDisabled()).toBe(true)
    await expect(page.locator('#older').evaluate((node) => Number(getComputedStyle(node).opacity))).resolves.toBeLessThan(0.6)
  })

  it('keeps every shown walk control at least 44 px tall on a phone and hides the rest', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    const shown = await page.$$eval('.walk button, #newest-link, #add-link', (nodes) => nodes.filter((node) => getComputedStyle(node).display !== 'none').map((node) => node.getBoundingClientRect().height))
    expect(Math.min(...shown)).toBeGreaterThanOrEqual(44)
    await expect(page.locator('#newest-link').evaluate((node) => getComputedStyle(node).display)).resolves.toBe('none')
  })

  it('shows no Copy link on a phone when the cloth failed to load', async () => {
    const site = await startSite(dist, { total: 30, failPanels: true })
    sites.push(site)
    const page = await browser.newPage({ viewport: PHONE })
    await page.goto(site.url)
    await page.waitForTimeout(800)
    await expect(page.locator('#copy').evaluate((node) => getComputedStyle(node).display)).resolves.toBe('none')
  })

  it('keeps the walk controls off until the cloth has loaded, and after a load error', async () => {
    const site = await startSite(dist, { total: 30, failPanels: true })
    sites.push(site)
    const page = await browser.newPage({ viewport: WIDE })
    await page.goto(site.url)
    await page.waitForTimeout(800)
    const states = await page.$$eval('.walk button', (nodes) => nodes.map((node) => (node as HTMLButtonElement).disabled))
    expect(states).toEqual([true, true, true, true])
  })

  it('keeps the same panel in view after a resize', async () => {
    const { page } = await open({ total: 30 }, '/p/12')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 12 of 30')
    await page.setViewportSize(PHONE)
    await page.waitForTimeout(500)
    await expect(page.locator('#where').textContent()).resolves.toContain('Panel 12 of 30')
  })
})

describe('the hem and the lost page', () => {
  it('keeps the end hem seam between the borders with no stripe band', async () => {
    const { page } = await open({ total: 30 })
    const hem = await page.$eval('.hem-end', (node) => {
      const seam = getComputedStyle(node, '::before')
      const band = getComputedStyle(node, '::after')
      return { top: seam.top, bottom: seam.bottom, band: band.content }
    })
    expect(Number.parseFloat(hem.top)).toBeGreaterThan(0)
    expect(Number.parseFloat(hem.bottom)).toBeGreaterThan(0)
    expect(hem.band).toBe('none')
  })

  it('shows its own not-found view with a link to the cloth', async () => {
    const site = await startSite(dist, { total: 30 })
    sites.push(site)
    const page = await browser.newPage({ viewport: WIDE })
    const response = await page.goto(`${site.url}/nowhere`)
    expect(response?.status()).toBe(404)
    await expect(page.locator('main').textContent()).resolves.toContain('not on the cloth')
    await expect(page.locator('a.back').getAttribute('href')).resolves.toBe('/')
  })
})

describe('the page', () => {
  it('names the panel fully on screen at the left end and copies its link', async () => {
    const { page } = await open({ total: 30 })
    await page.evaluate(() => { navigator.clipboard.writeText = (text: string) => { (window as unknown as { copied: string }).copied = text; return Promise.resolve() } })
    for (let attempt = 0; attempt < 3; attempt += 1) {await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })}
    await expect.poll(async () => (await seqs(page)).length).toBe(30)
    await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 1 of')
    await page.click('#copy')
    await expect.poll(() => page.evaluate(() => (window as unknown as { copied: string }).copied)).toMatch(/\/p\/1$/u)
  })

  it('draws the focus outline outside the cloth, where the pictures cannot cover it', async () => {
    const { page } = await open({ total: 30 })
    await page.keyboard.press('Tab')
    await page.keyboard.press('Tab')
    await expect(page.$eval('#cloth', (cloth) => document.activeElement === cloth)).resolves.toBe(true)
    await expect(page.$eval('#cloth', (cloth) => Number.parseFloat(getComputedStyle(cloth).outlineOffset))).resolves.toBeGreaterThanOrEqual(0)
  })

  it('tells a visitor of a shared link who shared and marks the panel', async () => {
    const { page } = await open({ total: 30 }, '/p/12')
    await expect(page.locator('#shared').isVisible()).resolves.toBe(true)
    await expect(page.locator('#shared').textContent()).resolves.toContain('Someone shared this moment')
    expect(await page.$$eval('.panel.shared', (nodes) => nodes.map((node) => (node as HTMLElement).dataset['seq']))).toEqual(['12'])
    const home = await open({ total: 30 })
    await expect(home.page.locator('#shared').isVisible()).resolves.toBe(false)
  })

  it('says above the fold what typing does', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.locator('.standfirst').textContent()).resolves.toContain('AI weaves it in as the next panel')
    await expect(page.$eval('.standfirst', (line) => line.getBoundingClientRect().bottom)).resolves.toBeLessThan(800)
  })

  it('names the image model in full', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.locator('.how').textContent()).resolves.toContain("Google's Gemini image model")
  })

  it('shows the empty cloth with borders before any tile loads', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.$eval('#cloth', (cloth) => getComputedStyle(cloth).backgroundImage)).resolves.toContain('gradient')
  })

  it('lines the label, the walk buttons, the form and the explanation up on one left edge', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    const lefts = await page.evaluate(() => ['#label', '#start', '.thread-form label', '.how p'].map((selector) => document.querySelector(selector)?.getBoundingClientRect().left))
    expect(new Set(lefts.map((left) => Math.round(left ?? -1))).size).toBe(1)
  })

  it('sets the form and the explanation side by side below a tall cloth on a wide screen', async () => {
    const { page } = await open({ total: 30 }, '/', WIDE)
    const box = (selector: string): Promise<{ left: number; top: number; height: number }> => page.$eval(selector, (node) => node.getBoundingClientRect().toJSON() as { left: number; top: number; height: number })
    const [form, how, cloth] = await Promise.all([box('#add'), box('.how'), box('#cloth')])
    expect(how.left).toBeGreaterThan(form.left + 400)
    expect(Math.abs(how.top - form.top)).toBeLessThan(2)
    expect(cloth.height).toBeGreaterThan(500)
    await expect(page.$eval('h1', (title) => Number.parseFloat(getComputedStyle(title).fontSize))).resolves.toBeGreaterThan(38)
  })

  it('sets the shared notice in the page column', async () => {
    const { page } = await open({ total: 30 }, '/p/12', WIDE)
    const lefts = await page.evaluate(() => ['#shared', '#label'].map((selector) => document.querySelector(selector)?.getBoundingClientRect().left))
    expect(Math.round(lefts[0] ?? -1)).toBe(Math.round(lefts[1] ?? -2))
  })

  it('puts the cursor in the field when the header link is used', async () => {
    const { page } = await open({ total: 30 })
    await page.click('.skip')
    await expect(page.evaluate(() => document.activeElement?.id)).resolves.toBe('moment')
  })

  it('draws the empty cloth with the dashed rules and wool brown of the finished borders', async () => {
    const { page } = await open({ total: 30 })
    const image = await page.$eval('#cloth', (cloth) => getComputedStyle(cloth).backgroundImage)
    expect(image).toContain('rgb(58, 31, 20)')
    expect(image).not.toContain('rgb(107, 88, 70)')
  })

  it('closes the newest end with a hem and shows the half tree of no end tile', async () => {
    const { page } = await open({ total: 30 })
    const ends = await page.evaluate(() => {
      const hem = document.querySelector('.hem-end')?.getBoundingClientRect()
      const panel = document.querySelector('.panel[data-seq="30"]')?.getBoundingClientRect()
      const image = document.querySelector('.panel[data-seq="30"] img')?.getBoundingClientRect()
      return { hem: hem?.left, panelRight: panel?.right, imageRight: image?.right }
    })
    expect(Math.round(ends.hem ?? -1)).toBe(Math.round(ends.panelRight ?? -2))
    expect((ends.imageRight ?? 0) - (ends.panelRight ?? 0)).toBeGreaterThan(20)
  })

  it('keeps the newest hem away while newer panels have not loaded', async () => {
    const { page } = await open({ total: 30 }, '/p/12')
    await expect(page.locator('.hem-end').isVisible()).resolves.toBe(false)
    await expect(page.locator('#newest-link').isVisible()).resolves.toBe(true)
  })

  it('closes the oldest end with a hem once the oldest panel is loaded', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.locator('.hem-start').isVisible()).resolves.toBe(false)
    for (let attempt = 0; attempt < 3; attempt += 1) {await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })}
    await expect.poll(async () => (await seqs(page)).length).toBe(30)
    await page.$eval('#cloth', (cloth) => { cloth.scrollLeft = 0 })
    await expect.poll(() => page.$eval('.hem-start', (hem) => hem.getBoundingClientRect().left - (hem.parentElement?.getBoundingClientRect().left ?? 0))).toBe(0)
    const first = await page.$eval('.panel[data-seq="1"]', (panel) => panel.getBoundingClientRect().left - (document.querySelector('.hem-start')?.getBoundingClientRect().right ?? 0))
    expect(Math.round(first)).toBe(0)
  })

  it('counts the characters of the moment against the limit', async () => {
    const { page } = await open({ total: 30 })
    await expect(page.locator('#count').textContent()).resolves.toBe('0 of 140 characters')
    await page.fill('#moment', 'Planted an orchard')
    await expect(page.locator('#count').textContent()).resolves.toBe('18 of 140 characters')
  })

  it('keeps the phone header, hint and walk buttons tidy', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    await expect(page.$eval('.hint', (hint) => (hint as HTMLElement).innerText)).resolves.not.toContain('arrow')
    const tops = await page.evaluate(() => ['#older', '#newer'].map((selector) => Math.round(document.querySelector(selector)?.getBoundingClientRect().top ?? -1)))
    expect(tops[0]).toBe(tops[1])
    const [heading, skip] = await page.evaluate(() => ['h1', '.skip'].map((selector) => document.querySelector(selector)?.getBoundingClientRect().top ?? -1))
    expect(Math.abs((skip ?? 0) - (heading ?? 100))).toBeLessThan(12)
  })
})

describe('adding a moment', () => {
  it('shows a message that is too short on the phone screen', async () => {
    const { page } = await open({ total: 30 }, '/', PHONE)
    await page.fill('#moment', 'hi')
    await page.click('#weave')
    await expect.poll(() => page.locator('#status').textContent()).toContain('at least three')
    await expect.poll(() => page.$eval('#status', (status) => status.getBoundingClientRect().bottom)).toBeLessThanOrEqual(PHONE.height + 1)
  })

  it('says when the loom reopens once the day is spent', async () => {
    const { page } = await open({ total: 30, threadsLeft: 0 })
    const text = await page.locator('#threads-left').textContent()
    expect(text).toContain("Today's moment has been claimed. Sorry, no more today. The next one opens at")
    expect(text).not.toContain('midnight')
    expect(await page.locator('#weave').isDisabled()).toBe(true)
  })

  it('shows a visitor who has woven today their own state and keeps the button off, even with threads free', async () => {
    const { page } = await open({ total: 30 })
    await page.fill('#moment', 'Planted an orchard')
    await page.click('#weave')
    await page.waitForSelector('.panel.fresh', { timeout: 15_000 })
    await expect(page.locator('#threads-left').textContent()).resolves.toContain('You have added your moment today')
    expect(await page.locator('#weave').isDisabled()).toBe(true)
    await page.reload()
    await page.waitForFunction(() => document.getElementById('threads-left')?.textContent)
    await expect(page.locator('#threads-left').textContent()).resolves.toContain('You have added your moment today')
    expect(await page.locator('#weave').isDisabled()).toBe(true)
  })

  it('keeps the form working when site storage is blocked', async () => {
    const site = await startSite(dist, { total: 30 })
    sites.push(site)
    const page = await browser.newPage()
    await page.addInitScript(() => {
      Object.defineProperty(window, 'localStorage', { get: () => { throw new DOMException('blocked', 'SecurityError') } })
    })
    await page.goto(site.url)
    await page.waitForFunction(() => document.getElementById('threads-left')?.textContent)
    await expect(page.locator('#thread-form').isVisible()).resolves.toBe(true)
    await expect(page.locator('#threads-left').textContent()).resolves.toContain("Today's moment is still free")
    expect(await page.locator('#weave').isDisabled()).toBe(false)
  })

  it('says the day is free and keeps the text when the loom refuses', async () => {
    const message = 'You have already added a moment today.'
    const { page } = await open({ total: 30, post: { status: 429, body: { message } } })
    await expect(page.locator('#threads-left').textContent()).resolves.toBe("Today's moment is still free. The cloth takes one a day, shared by all visitors.")
    await page.fill('#moment', 'Ran my first marathon')
    await page.click('#weave')
    await expect.poll(() => page.locator('#status').textContent()).toBe(message)
    await expect(page.inputValue('#moment')).resolves.toBe('Ran my first marathon')
  })

  it('says once that the moment is claimed when another visitor got there first', async () => {
    const message = "Today's moment has been claimed. Sorry, no more today."
    const { page } = await open({ total: 30, post: { status: 429, body: { message, threadsLeft: 0, reopensAt: '2026-12-22T23:00:00.000Z' } } })
    await page.fill('#moment', 'Ran my first marathon')
    await page.click('#weave')
    await expect.poll(() => page.locator('#status').textContent()).toContain(`${message} The next one opens at`)
    await expect(page.locator('#threads-left').textContent()).resolves.toBe('')
    expect(await page.locator('#weave').isDisabled()).toBe(true)
  })

  it('shows the complete notice instead of the form when a refusal says the cloth is full', async () => {
    const message = 'The tapestry is complete. Thank you to everyone who added a moment.'
    const { page } = await open({ total: 30, post: { status: 429, body: { message, threadsLeft: 0, loomOpen: false } } })
    await page.fill('#moment', 'Ran my first marathon')
    await page.click('#weave')
    await expect.poll(() => page.locator('#notice').textContent()).toBe(message)
    await expect(page.locator('#thread-form').isVisible()).resolves.toBe(false)
    await expect(page.locator('#status').textContent()).resolves.toBe('')
  })

  it('marks the woven panel and glides to it', async () => {
    const { page } = await open({ total: 30 })
    await page.fill('#moment', 'Planted an orchard')
    await page.click('#weave')
    await expect.poll(() => page.locator('#status').textContent()).toContain('number 2 in the queue')
    await expect(page.locator('#status').textContent()).resolves.toContain('usually takes about a minute')
    await page.waitForSelector('.panel.fresh', { timeout: 15_000 })
    expect(await page.$$eval('.panel.fresh', (nodes) => nodes.map((node) => (node as HTMLElement).dataset['seq']))).toEqual(['31'])
    await expect(page.locator('#status').textContent()).resolves.toContain('Panel 31 is woven')
    await expect.poll(() => page.locator('#where').textContent()).toContain('Panel 31 of')
  })

  it('does not tell a weaver from a shared link that their own panel was shared', async () => {
    const { page } = await open({ total: 30 }, '/p/12')
    await page.fill('#moment', 'Planted an orchard')
    await page.click('#weave')
    await page.waitForURL((url) => !url.pathname.startsWith('/p/12'), { timeout: 15_000 })
    await page.waitForFunction(() => document.getElementById('where')?.textContent.startsWith('Panel'))
    await page.waitForFunction(() => document.getElementById('threads-left')?.textContent)
    await expect(page.locator('#shared').isVisible()).resolves.toBe(false)
    await expect(page.locator('.panel.shared').count()).resolves.toBe(0)
  })

  it('drops the shared notice and frame once the visitor weaves on the newest panel', async () => {
    const { page } = await open({ total: 30 }, '/p/30')
    await expect(page.locator('#shared').isVisible()).resolves.toBe(true)
    await page.fill('#moment', 'Planted an orchard')
    await page.click('#weave')
    await page.waitForSelector('.panel.fresh', { timeout: 15_000 })
    await expect(page.locator('#shared').isVisible()).resolves.toBe(false)
    await expect(page.locator('.panel.shared').count()).resolves.toBe(0)
  })

  it('lays every panel woven ahead of the visitor before theirs', async () => {
    const { page } = await open({ total: 30, woveAhead: 1 })
    await page.fill('#moment', 'Planted an orchard')
    await page.click('#weave')
    await page.waitForSelector('.panel.fresh', { timeout: 15_000 })
    const all = await seqs(page)
    expect(all.slice(-3)).toEqual([30, 31, 32])
  })

  it('shows the notice instead of the form when the loom is closed', async () => {
    const { page } = await open({ total: 30, loomOpen: false })
    await expect(page.locator('#notice').textContent()).resolves.toBe('The loom is closed for the night.')
    await expect(page.locator('#thread-form').isVisible()).resolves.toBe(false)
  })
})

describe('privacy copy', () => {
  const html = readFileSync(new URL('../index.html', import.meta.url), 'utf8')

  it('does not claim the typed words are never stored', () => {
    expect(html).not.toContain('never store the words you type')
  })

  it('does not promise a seam-free cloth where a panel has been taken down', () => {
    expect(html).toContain('except where a panel has been taken down')
  })

  it('names the IP address once, not a connection', () => {
    expect(html).toContain('whether your browser or IP address has already added a moment')
    expect(html).not.toContain('connection')
  })

  it('says hashing happens only when a moment is added, and that hashes go within four days', () => {
    expect(html).toContain('When you add a moment, we hash that id')
    expect(html).not.toContain('Each day we hash')
    expect(html).toContain('deleted within four days')
  })

  it('says the browser keeps a note that never leaves the device', () => {
    expect(html).toContain('Your browser also notes on this device that you added a moment today. That note never leaves it.')
  })

  it('names the scene description among what is kept', () => {
    expect(html).toContain('a one-line description of the scene')
  })
})
