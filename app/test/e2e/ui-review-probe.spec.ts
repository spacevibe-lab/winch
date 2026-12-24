// The measurements a UI review rests on: a clean page has none of these faults, and each planted one is reported.
import { expect, test } from '@playwright/test'
import { makeFixtureHome } from '../fixture'
import { launchApp } from '../launch'
import { compare, compareIcons } from '../ui-review/compare'
import { measure, type TextRun } from '../ui-review/probe'

test('measures the running page: nothing on a clean one, every planted fault on a broken one', async () => {
  const home = makeFixtureHome()
  const app = await launchApp(home.env)
  try {
    const page = await app.firstWindow()
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.locator('[data-slot="sidebar-menu-button"]').filter({ has: page.getByText('Hooks', { exact: true }) }).click()
    await expect(page.locator('main h1')).toHaveText('Hooks')
    const clean = await page.evaluate(measure)
    expect(clean.faults).toEqual([])
    expect(clean.texts.length).toBeGreaterThan(40)
    expect(clean.texts.find((t) => t.text === 'SessionStart')).toMatchObject({ size: 16, weight: 500, mono: false, color: '#f5f5f5' })

    await page.addStyleTag({
      content: `main h1 { font-size: 21px !important; font-weight: 700 !important }
        main h1 + p { color: rgb(245 245 245 / 30%) !important }
        main [aria-label=Summary] { border-radius: 3px !important }
        main [data-slot=dropdown-menu-trigger] { width: 20px !important; padding: 0 !important; overflow: hidden !important }
        main .overflow-y-auto::after { content: ''; display: block; width: 3000px; height: 1px }`,
    })
    const rules = new Set((await page.evaluate(measure)).faults.map((f) => f.rule))
    expect([...rules].sort()).toEqual(['contrast', 'cut', 'radius', 'sideways', 'target', 'type-size', 'type-weight'])
  } finally {
    await app.close()
    home.remove()
  }
})

test('compares a mock with the app by the words both have', () => {
  const run = (text: string, y: number, more: Partial<TextRun> = {}): TextRun => ({ text, x: 20, y, w: 50, h: 16, size: 13, weight: 400, mono: false, color: '#f5f5f5', bg: '#000000', contrast: 18, ...more })
  const mock = [run('Title', 0), run('Event', 30), run('Command', 60), run('Only here', 90)]
  expect(compare(mock, mock).drift).toEqual([])
  const app = [run('Title', 0, { weight: 500 }), run('Event', 40), run('Command', 70, { x: 25, color: '#a1a1a1' }), run('New', 100)]
  const { drift, onlyMock, onlyApp } = compare(mock, app)
  // The 10px that Event moved is reported once, not again for Command below it.
  expect(drift.map((d) => `${d.prop} ${d.text}`)).toEqual(['weight Title', 'color Command', 'x Command', 'y-step Event'])
  expect(compareIcons([{ near: 'Close', size: 14 }, { near: 'Rules', size: 16 }], [{ near: 'Close', size: 16 }, { near: 'Rules', size: 16 }])).toEqual([{ text: 'Close', prop: 'icon', mock: '14px', app: '16px' }])
  expect([onlyMock, onlyApp]).toEqual([['Only here'], ['New']])
})
