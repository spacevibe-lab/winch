// One picture, one set of measurements and, where a mock draws it, one comparison per state. scripts/ui-review.sh runs it.
import { chromium, expect, test, type Page } from '@playwright/test'
import { chmodSync, existsSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'
import { makeFixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { compare, compareIcons, type Compared } from './compare'
import { PLANTED } from './planted'
import { measure, type Measured } from './probe'
import { PAGES } from './states'

export interface Result {
  state: string
  about: string
  size: [number, number]
  measured: Measured
  layout: { kind: string; line: string }[] | null // null: the layout check is not on this Mac
  mock: (Compared & { file: string }) | null
  approved: 'same' | 'changed' | 'none'
}

const out = process.env.WINCH_REVIEW_DIR
const key = process.env.WINCH_REVIEW_PAGE ?? ''
const mockDir = process.env.WINCH_MOCK_DIR
const plant = process.env.WINCH_REVIEW_PLANT === '1'
const target = PAGES[key]
// The owner's shared check for cut, overlapping and spilling elements; optional, so the review also runs without it.
const LAYOUT_CHECK = process.env.WINCH_LAYOUT_CHECK ?? join(homedir(), '.claude', 'scripts', 'layout-check.mjs')

async function layoutOf(page: Page): Promise<Result['layout']> {
  if (!existsSync(LAYOUT_CHECK)) return null
  const check = await import(pathToFileURL(LAYOUT_CHECK).href)
  const found = await check.checkPage(page)
  const lines = ['overflow', 'clipped', 'overlap'].flatMap((kind) => found[kind].map((f: unknown) => ({ kind, line: check.describe[kind](f) as string })))
  // The kit's checkbox has a larger, invisible click area around it, which counts as a spill.
  return lines.filter((l) => !(l.kind === 'overflow' && l.line.includes('[role=checkbox]')))
}

// The mock at the app's size, and pairs of its quarters beside the app's: a whole window is shrunk when a model reads it.
async function mockOf(file: string, [width, height]: [number, number], state: string, shot: Buffer) {
  const browser = await chromium.launch().catch(() => chromium.launch({ channel: 'chrome' }))
  try {
    const page = await browser.newPage({ viewport: { width, height }, deviceScaleFactor: 2 })
    await page.goto(pathToFileURL(file).href, { waitUntil: 'networkidle' })
    await page.evaluate(() => document.fonts.ready)
    const measured = await page.evaluate(measure)
    // Without its fonts and Tailwind (offline) the mock is another drawing, and every comparison would be false.
    if (!(await page.evaluate(() => document.fonts.check('500 13px Inter') && document.fonts.size > 0))) throw new Error(`${file}: its fonts did not load, so it cannot be compared`)
    const mock = await page.screenshot()
    const [w, h] = [width / 2, height / 2]
    const board = await browser.newPage({ viewport: { width: width + 12, height: Math.ceil(h) + 24 }, deviceScaleFactor: 2 })
    const src = (b: Buffer) => `data:image/png;base64,${b.toString('base64')}`
    for (const [i, [x, y]] of [[0, 0], [w, 0], [0, h], [w, h]].entries()) {
      const half = (label: string, b: Buffer) => `<div><p>${label}</p><i style="background-image:url(${src(b)});background-position:${-x}px ${-y}px"></i></div>`
      await board.setContent(`<style>body{margin:0;display:flex;gap:12px;background:#4a4a4a}p{margin:0;height:24px;font:600 14px/24px system-ui;color:#fff;padding-left:6px}i{display:block;width:${w}px;height:${h}px;background-size:${width}px ${height}px}</style>${half('MOCK', mock)}${half('APP', shot)}`)
      await board.waitForTimeout(100)
      await board.screenshot({ path: join(out!, 'pairs', `${state}-${i + 1}.png`) })
    }
    return measured
  } finally {
    await browser.close()
  }
}

if (!out || !target) throw new Error(`Run through scripts/ui-review.sh <page>; pages: ${Object.keys(PAGES).join(', ')}`)
for (const dir of ['shots', 'pairs', 'data']) mkdirSync(join(out, dir), { recursive: true })

for (const state of target.states) {
  const css = PLANTED.filter((p) => p.state === state.name).map((p) => p.css).join('\n')
  if (plant && !css) continue
  test(state.name, async () => {
    const size = state.size ?? [1280, 1024]
    const home = makeFixtureHome()
    const restore = state.home?.(home)
    let core: string | undefined
    if (state.core) {
      core = join(home.dir, 'stand-in-core')
      writeFileSync(core, state.core)
      chmodSync(core, 0o755)
    }
    const app = await launchApp(home.env, { core })
    try {
      const page = await app.firstWindow()
      await page.setViewportSize({ width: size[0], height: size[1] })
      // Playwright's own pictures of an Electron window are 1x; a reviewer needs 2x, like the mock's.
      const cdp = await page.context().newCDPSession(page)
      await cdp.send('Emulation.setDeviceMetricsOverride', { width: size[0], height: size[1], deviceScaleFactor: 2, mobile: false })
      await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText(target.label, { exact: true }) }).click()
      if (state.open !== false) await target.ready(page)
      await state.go?.(page)
      if (!state.pointer) await page.mouse.move(0, 0) // the last click leaves a hover behind
      if (plant) await page.addStyleTag({ content: css })
      await page.waitForTimeout(400) // let open and close animations finish
      const shot = Buffer.from((await cdp.send('Page.captureScreenshot', { format: 'png' })).data, 'base64')
      writeFileSync(join(out, 'shots', `${state.name}.png`), shot)
      const measured = await page.evaluate(measure)
      const layout = await layoutOf(page)

      let approved: Result['approved'] = 'none'
      const picture = [key, `${state.name}.png`]
      const kept = test.info().snapshotPath(...picture)
      if (!plant && (existsSync(kept) || process.env.WINCH_REVIEW_APPROVE === '1')) {
        const covered = await page.screenshot({ scale: 'css', mask: target.moving(page) })
        if (process.env.WINCH_REVIEW_APPROVE === '1') {
          mkdirSync(join(kept, '..'), { recursive: true })
          writeFileSync(kept, covered)
        }
        try {
          expect(covered).toMatchSnapshot(picture, { maxDiffPixels: 20 })
          approved = 'same'
        } catch {
          approved = 'changed'
          writeFileSync(join(out, 'shots', `${state.name}-approved.png`), readFileSync(kept))
        }
      }

      let mock: Result['mock'] = null
      if (state.mock && mockDir) {
        const file = join(mockDir, state.mock)
        const drawn = await mockOf(file, size, state.name, shot)
        const compared = compare(drawn.texts, measured.texts)
        mock = { file: state.mock, ...compared, drift: [...compareIcons(drawn.icons, measured.icons), ...compared.drift] }
      }
      const result: Result = { state: state.name, about: state.about, size, measured, layout, mock, approved }
      writeFileSync(join(out, 'data', `${state.name}.json`), JSON.stringify(result, null, 1))
    } finally {
      await app.close()
      chmodSync(home.dir, 0o755)
      restore?.()
      home.remove()
    }
  })
}
