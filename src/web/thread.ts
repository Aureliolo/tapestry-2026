import { getTicket, postThread, type PanelsPage } from './api.ts'
import { byId, copyLink, reducedMotion, sleep } from './dom.ts'

const POLL_MS = 1500
const GIVE_UP_MS = 5 * 60 * 1000
const MIN_LENGTH = 3
const WOVEN_KEY = 'tapestry-woven-day'
const WAIT = 'It usually takes about a minute.'

const localTime = (iso: string): string => new Intl.DateTimeFormat(undefined, { hour: '2-digit', minute: '2-digit' }).format(new Date(iso))

const today = (): string => new Intl.DateTimeFormat('en-CA', { timeZone: 'Europe/Zurich' }).format(new Date())

/** Site storage can be blocked, and then the weave note is simply absent. */
const wovenToday = (): boolean => {
  try {
    return localStorage.getItem(WOVEN_KEY) === today()
  } catch {
    return false
  }
}

const noteWoven = (): void => {
  try {
    localStorage.setItem(WOVEN_KEY, today())
  } catch {
    // Nothing to keep: the server still limits each browser.
  }
}

export interface ThreadHooks {
  /** Called with the new panel number once it is woven. Resolves to the refreshed page. */
  woven: (seq: number) => Promise<PanelsPage>
}

export function setupThread(page: PanelsPage, hooks: ThreadHooks): void {
  const form = byId('thread-form', HTMLFormElement)
  const input = byId('moment', HTMLInputElement)
  const submit = byId('weave', HTMLButtonElement)
  const left = byId('threads-left', HTMLElement)
  const characters = byId('count', HTMLElement)
  const notice = byId('notice', HTMLElement)
  const progress = byId('progress', HTMLElement)
  const status = byId('status', HTMLElement)

  let canWeave = false
  let latest = page

  function showPage(next: PanelsPage): void {
    latest = next
    form.hidden = !next.loomOpen
    notice.hidden = next.loomOpen
    notice.textContent = next.notice ?? 'The loom is resting. Please come back soon.'
    const count = next.threadsLeft
    const noted = wovenToday()
    canWeave = count > 0 && !noted
    if (noted) {
      left.textContent = 'You have added your moment today. The next one opens after midnight, Zurich time. Until then, walk the cloth.'
    } else {
      left.textContent =
        count > 0
          ? "Today's moment is still free. The cloth takes one a day, shared by all visitors."
          : `Today's moment has been claimed. Sorry, no more today. The next one opens at ${localTime(next.reopensAt)}, your time. Until then, walk the cloth.`
    }
    submit.disabled = !canWeave
  }

  const showCount = (): void => {
    characters.textContent = `${input.value.length} of ${input.maxLength} characters`
  }
  input.addEventListener('input', showCount)
  // A plain anchor jump drops focus, so the link scrolls and focuses by hand.
  byId('add-link', HTMLAnchorElement).addEventListener('click', (event) => {
    event.preventDefault()
    byId('add', HTMLElement).scrollIntoView({ behavior: reducedMotion() ? 'auto' : 'smooth' })
    input.focus({ preventScroll: true })
  })

  function say(message: string, weaving = false): void {
    status.textContent = message
    progress.hidden = !weaving
    status.scrollIntoView({ block: 'nearest', behavior: reducedMotion() ? 'auto' : 'smooth' })
  }

  async function follow(ticket: string): Promise<void> {
    const started = Date.now()
    while (Date.now() - started < GIVE_UP_MS) {
      await sleep(POLL_MS)
      const state = await getTicket(ticket).catch(() => undefined)
      if (state?.state === 'woven') {
        await finish(state.seq)
        return
      }
      if (state?.state === 'failed' || state?.state === 'refused') {
        say(state.message)
        return
      }
      if (state?.state === 'weaving') {
        say(`Your moment is being woven. ${WAIT}`, true)
      }
    }
    say('This is taking longer than expected. Your moment may still be woven, so look for it on the cloth later.')
  }

  async function finish(seq: number): Promise<void> {
    noteWoven()
    say(`Panel ${seq} is woven into the cloth.`)
    const next = await hooks.woven(seq)
    const button = document.createElement('button')
    button.type = 'button'
    button.className = 'quiet'
    button.textContent = 'Copy link'
    copyLink(button, () => seq)
    status.append(' ', button)
    input.value = ''
    showCount()
    showPage(next)
  }

  form.addEventListener('submit', (event) => {
    event.preventDefault()
    const text = input.value.trim()
    if (text.length < MIN_LENGTH) {
      say('Write at least three characters.')
      return
    }
    submit.disabled = true
    input.disabled = true
    postThread(text)
      .then(async (result) => {
        if (!result.ok) {
          if (result.loomOpen === false) {
            say('')
            showPage({ ...latest, loomOpen: false, notice: result.message })
            return
          }
          if (result.threadsLeft !== undefined) {showPage({ ...latest, threadsLeft: result.threadsLeft, reopensAt: result.reopensAt ?? latest.reopensAt })}
          if (result.reopensAt === undefined) {
            say(result.message)
          } else {
            left.textContent = ''
            say(`${result.message} The next one opens at ${localTime(result.reopensAt)}, your time.`)
          }
          return
        }
        say(`Your moment is number ${result.position} in the queue. ${WAIT}`, true)
        await follow(result.ticket)
      })
      .catch(() => {
        say('Something went wrong while weaving. Please try again.')
      })
      .finally(() => {
        input.disabled = false
        submit.disabled = !canWeave
      })
  })

  showCount()
  showPage(page)
}
