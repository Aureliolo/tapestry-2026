import { getPanels, type Panel, type PanelsPage } from './api.ts'
import { reducedMotion, sleep } from './dom.ts'

const PAGE = 24
/** Panels fetched past a shared one, so it opens with cloth on both sides. */
const AHEAD = 7
const PRIORITY = 3
const FRESH_MS = 6000
/** How far from the left end the cloth starts fetching older panels, in viewport widths. */
const LOOK_AHEAD = 2
const STEPS: Partial<Record<string, number>> = { ArrowRight: 1, ArrowLeft: -1 }
const woven = new Intl.DateTimeFormat('en-GB', { day: 'numeric', month: 'short', timeZone: 'Europe/Zurich' })

const typesText = (target: EventTarget | null): boolean =>
  target instanceof HTMLInputElement || target instanceof HTMLTextAreaElement || target instanceof HTMLSelectElement || (target instanceof HTMLElement && target.isContentEditable)

export interface ClothParts {
  root: HTMLElement
  label: HTMLElement
  copy: HTMLButtonElement
  newestLink: HTMLElement
  where: HTMLElement
  start: HTMLButtonElement
  older: HTMLButtonElement
  newer: HTMLButtonElement
  newest: HTMLButtonElement
}

export interface Cloth {
  open: (target: number | null) => Promise<PanelsPage>
  /** Adds a woven panel at the newest end, glides to it and marks it. */
  weave: (seq: number) => Promise<PanelsPage>
  currentSeq: () => number
}

function makeHem(side: string): HTMLElement {
  const hem = document.createElement('div')
  hem.className = `hem ${side}`
  hem.setAttribute('aria-hidden', 'true')
  return hem
}

export function createCloth(parts: ClothParts): Cloth {
  const { root, label, copy, newestLink, where, start, older, newer, newest: newestButton } = parts
  const figures = new Map<number, HTMLElement>()
  // The hems close the two ends of the cloth. The oldest one shows only once the oldest panel is loaded.
  const hemStart = makeHem('hem-start')
  const hemEnd = makeHem('hem-end')
  hemStart.hidden = true
  root.append(hemStart, hemEnd)
  let newest = 0
  let total = 0
  let oldest = 0
  let exhausted = false
  let toStart = false
  let running: Promise<void> | null = null
  /** The panel in view, kept so a resize can bring it back. */
  let anchor = 0
  let pending: { seq: number; timer: number } | null = null
  const behavior = (): ScrollBehavior => (reducedMotion() ? 'auto' : 'smooth')

  function makeFigure(panel: Panel, priority: boolean): HTMLElement {
    const figure = document.createElement('figure')
    figure.className = 'panel'
    figure.dataset['seq'] = String(panel.seq)
    figure.dataset['caption'] = panel.caption
    figure.dataset['position'] = String(panel.position)
    figure.dataset['woven'] = woven.format(new Date(panel.createdAt))
    const image = new Image()
    image.alt = panel.alt
    image.width = panel.width
    image.height = panel.height
    image.draggable = false
    image.decoding = 'async'
    image.loading = priority ? 'eager' : 'lazy'
    image.fetchPriority = priority ? 'high' : 'auto'
    image.src = panel.image
    figure.append(image)
    return figure
  }

  function imageOf(seq: number): HTMLImageElement | undefined {
    return figures.get(seq)?.querySelector('img') ?? undefined
  }

  async function decoded(seqs: number[]): Promise<void> {
    const images = seqs.map(imageOf).filter((image) => image !== undefined)
    await Promise.race([Promise.all(images.map((image) => image.decode().catch(() => undefined))), sleep(3000)])
  }

  const seqOf = (figure: HTMLElement | undefined): number => Number(figure?.dataset['seq'] ?? 0)
  /** Older panels join the map after newer ones, so the order comes from the sequence. */
  const ordered = (): HTMLElement[] => [...figures.values()].sort((a, b) => seqOf(a) - seqOf(b))

  function centreFigure(): HTMLElement | undefined {
    const all = ordered()
    // The end panels can be narrower than half the view and never reach the centre, so each end of the cloth names its own.
    if (root.scrollLeft <= 1) {
      return all[0]
    }
    if (root.scrollLeft + root.clientWidth >= root.scrollWidth - 1) {
      return all.at(-1)
    }
    const middle = root.scrollLeft + root.clientWidth / 2
    return all.find((figure) => figure.offsetLeft + figure.offsetWidth >= middle) ?? all.at(-1)
  }

  const currentSeq = (): number => seqOf(centreFigure())

  function centreOn(seq: number, smooth: boolean): void {
    const figure = figures.get(seq)
    if (figure === undefined) {
      return
    }
    root.scrollTo({
      left: figure.offsetLeft + figure.offsetWidth / 2 - root.clientWidth / 2,
      behavior: smooth ? behavior() : 'instant',
    })
  }

  function addPanels(panels: Panel[], where: 'start' | 'end', priority: (seq: number) => boolean): void {
    const added = panels.filter((panel) => !figures.has(panel.seq)).map((panel) => makeFigure(panel, priority(panel.seq)))
    for (const figure of added) {
      figures.set(seqOf(figure), figure)
    }
    if (where === 'end') {
      hemEnd.before(...added)
      return
    }
    const widthBefore = root.scrollWidth
    hemStart.hidden = !exhausted
    hemStart.after(...added)
    root.scrollLeft += root.scrollWidth - widthBefore
  }

  function refresh(): void {
    const seq = currentSeq()
    const figure = figures.get(seq)
    if (figure === undefined) {
      return
    }
    anchor = seq
    label.textContent = figure.dataset['caption'] ?? ''
    where.textContent = `Panel ${figure.dataset['position'] ?? ''} of ${String(total)}, woven ${figure.dataset['woven'] ?? ''}`
    copy.hidden = false
    const keys = ordered().map(seqOf)
    const atStart = exhausted && seq === keys[0]
    const atEnd = seq === keys.at(-1)
    start.disabled = atStart
    older.disabled = atStart
    newer.disabled = atEnd
    newestButton.disabled = atEnd && newestLink.hidden === true
  }

  const wantsStart = (): boolean => toStart
  const isExhausted = (): boolean => exhausted
  const wantsMore = (): boolean => toStart || root.scrollLeft < root.clientWidth * LOOK_AHEAD

  async function pump(): Promise<void> {
    try {
      while (!exhausted && wantsMore()) {
        const page = await getPanels({ before: oldest, limit: PAGE })
        // eslint-disable-next-line require-atomic-updates -- one pump runs at a time
        exhausted = page.panels.length < PAGE
        const first = page.panels[0]
        if (first !== undefined) {
          oldest = Math.min(oldest, first.seq)
        }
        addPanels(page.panels, 'start', () => false)
        await sleep(50)
      }
    } catch {
      // The next scroll tries again.
      toStart = false
    }
  }

  function loadOlder(): Promise<void> {
    running ??= pump().finally(() => {
      running = null
    })
    return running
  }

  let frame = 0
  root.addEventListener('scroll', () => {
    cancelAnimationFrame(frame)
    frame = requestAnimationFrame(() => {
      refresh()
      loadOlder().catch(() => undefined)
    })
  })

  let drag: { x: number; left: number } | null = null
  root.addEventListener('pointerdown', (event) => {
    if (event.pointerType !== 'mouse' || event.button !== 0) {
      return
    }
    drag = { x: event.clientX, left: root.scrollLeft }
    root.setPointerCapture(event.pointerId)
    root.classList.add('dragging')
  })
  root.addEventListener('pointermove', (event) => {
    if (drag !== null) {
      root.scrollLeft = drag.left - (event.clientX - drag.x)
    }
  })
  const endDrag = (): void => {
    drag = null
    root.classList.remove('dragging')
  }
  root.addEventListener('pointerup', endDrag)
  root.addEventListener('pointercancel', endDrag)

  function walk(step: number): void {
    const keys = ordered().map(seqOf)
    const from = keys.indexOf(pending?.seq ?? currentSeq())
    const target = keys[Math.min(Math.max(from + step, 0), keys.length - 1)]
    if (target === undefined) {
      return
    }
    if (pending !== null) {
      clearTimeout(pending.timer)
    }
    pending = { seq: target, timer: window.setTimeout(() => (pending = null), 600) }
    centreOn(target, true)
  }

  // The keys walk the cloth wherever focus is, except where a visitor is typing.
  document.addEventListener('keydown', (event) => {
    const step = STEPS[event.key]
    if (step === undefined || event.defaultPrevented || event.altKey || event.ctrlKey || event.metaKey || event.shiftKey || typesText(event.target)) {
      return
    }
    event.preventDefault()
    walk(step)
  })
  older.addEventListener('click', () => { walk(-1) })
  newer.addEventListener('click', () => { walk(1) })
  start.addEventListener('click', () => {
    toStart = true
    const reach = async (): Promise<void> => {
      while (wantsStart() && !isExhausted()) {
        await loadOlder()
      }
      toStart = false
      root.scrollTo({ left: 0, behavior: 'instant' })
    }
    reach().catch(() => undefined)
  })
  newestButton.addEventListener('click', () => {
    if (newestLink.hidden) {
      root.scrollTo({ left: root.scrollWidth, behavior: 'instant' })
    } else {
      location.assign('/')
    }
  })

  let size = `${String(root.clientWidth)}x${String(root.clientHeight)}`
  window.addEventListener('resize', () => {
    const now = `${String(root.clientWidth)}x${String(root.clientHeight)}`
    if (now !== size) {
      size = now
      centreOn(anchor, false)
    }
  })

  async function show(page: PanelsPage, target: number | null): Promise<void> {
    newest = page.newest ?? 0
    total = page.total
    const seqs = page.panels.map((panel) => panel.seq)
    exhausted = page.panels.length < PAGE
    hemStart.hidden = !exhausted
    const focus = target !== null && seqs.includes(target) ? target : null
    const near = (seq: number): boolean => (focus === null ? seq > newest - PRIORITY : Math.abs(seq - focus) <= 1)
    addPanels(page.panels, 'end', near)
    oldest = seqs[0] ?? 0
    newestLink.hidden = (seqs.at(-1) ?? 0) >= newest
    // The hem closes the cloth at its newest panel only, never after a partial load.
    hemEnd.hidden = !newestLink.hidden
    await decoded(seqs.filter(near))
    if (focus !== null) {
      figures.get(focus)?.classList.add('shared')
    }
    if (focus === null) {
      root.scrollTo({ left: root.scrollWidth, behavior: 'instant' })
    } else {
      centreOn(focus, false)
    }
    refresh()
  }

  return {
    currentSeq,
    async open(target) {
      let page = await getPanels(target === null ? { limit: PAGE } : { before: target + AHEAD, limit: PAGE })
      // A panel that is gone leaves the cloth where the window ended, but the notice promises the newest end.
      if (target !== null && !page.panels.some((panel) => panel.seq === target) && (page.panels.at(-1)?.seq ?? 0) < (page.newest ?? 0)) {
        page = await getPanels({ limit: PAGE })
      }
      await show(page, target)
      loadOlder().catch(() => undefined)
      return page
    },
    async weave(seq) {
      // Threads woven ahead of this one must join the cloth too, or a gap opens before it.
      const last = Math.max(0, ...figures.keys())
      const page = await getPanels({ before: seq + 1, limit: Math.min(PAGE, Math.max(1, seq - last)) })
      // A cloth opened on an older panel has a gap before the newest end, so start again there.
      if (!newestLink.hidden) {
        location.assign('/')
        return page
      }
      document.getElementById('shared')?.setAttribute('hidden', '')
      for (const framed of figures.values()) {framed.classList.remove('shared')}
      newest = page.newest ?? seq
      total = page.total
      addPanels(page.panels, 'end', () => true)
      await decoded([seq])
      centreOn(seq, true)
      const figure = figures.get(seq)
      figure?.classList.add('fresh')
      refresh()
      window.setTimeout(() => figure?.classList.remove('fresh'), FRESH_MS)
      return page
    },
  }
}
