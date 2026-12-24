// What a reviewer must not judge from a picture: sizes, weights, colours, contrast, corners, targets and cut text, read
// from the page itself. `measure` runs inside the page, so it uses nothing from this file's scope.

export interface TextRun {
  text: string
  x: number
  y: number
  w: number
  h: number
  size: number
  weight: number
  mono: boolean
  color: string // as drawn, over its background
  bg: string
  contrast: number
}
export type Rule = 'contrast' | 'type-size' | 'type-weight' | 'radius' | 'target' | 'name' | 'cut' | 'sideways'
export interface Fault {
  rule: Rule
  what: string
  measured: string
  expected: string
  box: { x: number; y: number; w: number; h: number }
}
export interface Icon {
  near: string // the words of the control or line it sits in
  size: number
}
export interface Measured {
  texts: TextRun[]
  icons: Icon[]
  faults: Fault[]
  ellipsis: { text: string; x: number; y: number; hiddenPx: number; title: string | null }[] // shortened on purpose; is the rest reachable?
}

export function measure(): Measured {
  const SIZES = [11, 12, 13, 16, 20] // DESIGN-LANGUAGE.md, Tokens
  const WEIGHTS = [400, 500]
  const RADII = [0, 2, 4, 6, 8, 12, 16]
  const round = (n: number) => Math.round(n * 10) / 10
  const boxOf = (r: DOMRect) => ({ x: round(r.left), y: round(r.top), w: round(r.width), h: round(r.height) })
  const clean = (s: string | null | undefined) => (s ?? '').replace(/\s+/g, ' ').trim()

  // Any CSS colour (oklab, color-mix, …) to rgba through a canvas.
  const ctx = Object.assign(document.createElement('canvas'), { width: 1, height: 1 }).getContext('2d', { willReadFrequently: true })!
  const cache = new Map<string, number[]>()
  const rgba = (css: string) => {
    let v = cache.get(css)
    if (!v) {
      ctx.clearRect(0, 0, 1, 1)
      ctx.fillStyle = css
      ctx.fillRect(0, 0, 1, 1)
      v = [...ctx.getImageData(0, 0, 1, 1).data]
      cache.set(css, v)
    }
    return v
  }
  const over = (top: number[], alpha: number, under: number[]) => under.map((u, i) => top[i] * alpha + u * (1 - alpha))
  const hex = (c: number[]) => `#${c.map((n) => Math.round(n).toString(16).padStart(2, '0')).join('')}`
  const lum = (c: number[]) => c.reduce((sum, n, i) => {
    const s = n / 255
    return sum + [0.2126, 0.7152, 0.0722][i] * (s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4)
  }, 0)
  const ratio = (a: number[], b: number[]) => (Math.max(lum(a), lum(b)) + 0.05) / (Math.min(lum(a), lum(b)) + 0.05)

  // The colours painted under a point, from the page up to the element that is drawn there.
  const backgroundAt = (el: Element, x: number, y: number) => {
    const stack = document.elementsFromPoint(x, y)
    const from = stack.findIndex((s) => s === el || el.contains(s) || s.contains(el))
    const under = from < 0 ? [] : stack.slice(from)
    return under.reverse().reduce((c, s) => {
      const [r, g, b, a] = rgba(getComputedStyle(s).backgroundColor)
      return over([r, g, b], a / 255, c)
    }, [0, 0, 0])
  }
  const opacityOf = (el: Element) => {
    let o = 1
    for (let a: Element | null = el; a; a = a.parentElement) o *= Number(getComputedStyle(a).opacity)
    return o
  }
  const shown = (el: Element) => !el.closest('[inert], .sr-only') && el.checkVisibility({ opacityProperty: true, visibilityProperty: true })
  // Drawn at that point, not behind a dialog, a panel or a menu, and not scrolled away. elementsFromPoint also sees through pointer-events.
  const onTop = (el: Element, r: DOMRect) => {
    const x = r.left + r.width / 2
    const y = r.top + r.height / 2
    if (x < 0 || y < 0 || x >= innerWidth || y >= innerHeight) return false
    const t = document.elementFromPoint(x, y)
    return !!t && (el.contains(t) || t.contains(el))
  }
  const disabled = (el: Element) => !!el.closest(':disabled, [aria-disabled="true"], [data-disabled]')

  const texts: TextRun[] = []
  const faults: Fault[] = []
  const ellipsis: Measured['ellipsis'] = []
  const walker = document.createTreeWalker(document.body, NodeFilter.SHOW_TEXT)
  for (let n = walker.nextNode(); n; n = walker.nextNode()) {
    const el = n.parentElement
    const text = clean(n.nodeValue)
    if (!el || !text || el.closest('svg, style, script') || !shown(el)) continue
    const range = document.createRange()
    range.selectNodeContents(n)
    let r = range.getBoundingClientRect()
    if (r.width < 1 || r.height < 1) continue

    // Cut or shortened by the nearest ancestors that hide what spills out.
    let cutPx = 0
    let short = false
    for (let a: Element | null = el; a && a !== document.body; a = a.parentElement) {
      const cs = getComputedStyle(a)
      if (cs.overflowX === 'visible' && cs.overflowY === 'visible') continue
      const b = a.getBoundingClientRect()
      if (r.right <= b.left || r.left >= b.right || r.bottom <= b.top || r.top >= b.bottom) {
        cutPx = -1 // scrolled away or folded
        break
      }
      const x = Math.max(b.left - r.left, r.right - b.right, 0)
      const y = Math.max(b.top - r.top, r.bottom - b.bottom, 0)
      if (x > 1 && cs.textOverflow === 'ellipsis') {
        short = true
        ellipsis.push({ text, x: round(r.left), y: round(r.top), hiddenPx: Math.round(x), title: el.closest('[title]')?.getAttribute('title') ?? null })
      } else if (x > 1 && !['auto', 'scroll'].includes(cs.overflowX)) cutPx = Math.max(cutPx, x)
      if (y > 1 && !['auto', 'scroll'].includes(cs.overflowY)) cutPx = Math.max(cutPx, y)
      r = new DOMRect(Math.max(r.left, b.left), Math.max(r.top, b.top), Math.min(r.right, b.right) - Math.max(r.left, b.left), Math.min(r.bottom, b.bottom) - Math.max(r.top, b.top))
      if (short) break
    }
    if (cutPx < 0 || !onTop(el, r)) continue
    const box = boxOf(r)
    if (cutPx > 1) faults.push({ rule: 'cut', what: text, measured: `${Math.round(cutPx)}px hidden`, expected: 'whole, or shortened with an ellipsis', box })

    const cs = getComputedStyle(el)
    const bg = backgroundAt(el, r.left + r.width / 2, r.top + r.height / 2)
    const [cr, cg, cb, ca] = rgba(cs.color)
    const color = over([cr, cg, cb], (ca / 255) * opacityOf(el), bg)
    const contrast = Math.floor(ratio(color, bg) * 100) / 100
    const size = round(parseFloat(cs.fontSize))
    const weight = Number(cs.fontWeight)
    texts.push({ text, ...box, size, weight, mono: /mono/i.test(cs.fontFamily.split(',')[0]), color: hex(color), bg: hex(bg), contrast })
    if (contrast < 4.5 && !disabled(el)) faults.push({ rule: 'contrast', what: text, measured: `${contrast}:1 (${hex(color)} on ${hex(bg)})`, expected: '4.5:1 or more', box })
    if (!SIZES.includes(size)) faults.push({ rule: 'type-size', what: text, measured: `${size}px`, expected: SIZES.join(', '), box })
    if (!WEIGHTS.includes(weight)) faults.push({ rule: 'type-weight', what: text, measured: String(weight), expected: WEIGHTS.join(' or '), box })
  }

  for (const el of document.body.querySelectorAll('*')) {
    if (el.closest('svg') || !shown(el)) continue
    const r = el.getBoundingClientRect()
    if (r.width < 2 || r.height < 2 || !onTop(el, r)) continue
    const cs = getComputedStyle(el)
    const box = boxOf(r)
    const what = `${el.tagName.toLowerCase()}${el.getAttribute('data-slot') ? `[${el.getAttribute('data-slot')}]` : ''} "${clean(el.getAttribute('aria-label') || el.textContent).slice(0, 50)}"`
    const painted = rgba(cs.backgroundColor)[3] > 5 || (parseFloat(cs.borderTopWidth) > 0 && rgba(cs.borderTopColor)[3] > 5)
    const radius = parseFloat(cs.borderTopLeftRadius) || 0
    if (painted && radius < Math.min(r.width, r.height) / 2 - 0.5 && !RADII.includes(round(radius))) faults.push({ rule: 'radius', what, measured: `${round(radius)}px`, expected: `${RADII.join(', ')} or round`, box })
    if (el.matches('button, a[href], input, textarea, [role="button"], [role="checkbox"], [role="switch"], [role="menuitem"]')) {
      // An invisible ::after around a small control is part of what a click hits.
      const after = getComputedStyle(el, '::after')
      const grown = after.content !== 'none' && after.position === 'absolute' ? [parseFloat(after.width) || 0, parseFloat(after.height) || 0] : [0, 0]
      if (Math.max(r.width, grown[0]) < 24 || Math.max(r.height, grown[1]) < 24) {
        // A label around a small checkbox is the target.
        const label = el.closest('label')?.getBoundingClientRect()
        if (!label || label.width < 24 || label.height < 24) faults.push({ rule: 'target', what, measured: `${box.w} x ${box.h}`, expected: '24 x 24 or more', box })
      }
      const labels = 'labels' in el ? [...((el as HTMLInputElement).labels ?? [])] : []
      if (!clean(el.getAttribute('aria-label') || el.getAttribute('title') || el.textContent) && !el.getAttribute('aria-labelledby') && labels.length === 0 && !el.closest('label')) {
        faults.push({ rule: 'name', what, measured: 'no name', expected: 'a name a screen reader can say', box })
      }
    }
    const sideways = ['auto', 'scroll'].includes(cs.overflowX) && el.scrollWidth > el.clientWidth + 1
    if (sideways) faults.push({ rule: 'sideways', what, measured: `${el.scrollWidth - el.clientWidth}px`, expected: 'no sideways scrolling', box })
  }
  const icons: Icon[] = []
  for (const svg of document.body.querySelectorAll('svg')) {
    const r = svg.getBoundingClientRect()
    if (r.width < 2 || !shown(svg)) continue
    let near = ''
    for (let a = svg.parentElement, i = 0; a && i < 3 && !near; a = a.parentElement, i++) near = clean(a.getAttribute('aria-label') || a.textContent || a.querySelector('input')?.placeholder)
    if (near && near.length <= 40) icons.push({ near, size: round(r.width) })
  }
  const se = document.scrollingElement!
  if (se.scrollWidth > innerWidth + 1) faults.push({ rule: 'sideways', what: 'the page', measured: `${se.scrollWidth - innerWidth}px`, expected: 'no sideways scrolling', box: { x: 0, y: 0, w: innerWidth, h: innerHeight } })
  return { texts, icons, faults, ellipsis }
}
