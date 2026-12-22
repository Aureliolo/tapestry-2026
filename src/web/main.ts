import './style.css'
import { createCloth } from './cloth.ts'
import { byId, copyLink } from './dom.ts'
import { panelSeqFromPath } from './share.ts'
import { setupThread } from './thread.ts'

const label = byId('label', HTMLElement)
const copy = byId('copy', HTMLButtonElement)
const cloth = createCloth({
  root: byId('cloth', HTMLElement),
  label,
  copy,
  newestLink: byId('newest-link', HTMLElement),
  where: byId('where', HTMLElement),
  start: byId('start', HTMLButtonElement),
  older: byId('older', HTMLButtonElement),
  newer: byId('newer', HTMLButtonElement),
  newest: byId('newest', HTMLButtonElement),
})
copyLink(copy, cloth.currentSeq)

const target = panelSeqFromPath(location.pathname)
cloth
  .open(target)
  .then((page) => {
    if (page.newest === null) {
      label.textContent = 'The cloth is still bare. Be the first to add a moment.'
    }
    if (target !== null && page.panels.some((panel) => panel.seq === target)) {
      byId('shared', HTMLElement).hidden = false
    }
    if (location.pathname.startsWith('/p/') && !page.panels.some((panel) => panel.seq === target)) {
      const missing = byId('missing', HTMLElement)
      missing.textContent = 'That panel is not on the cloth. It may have been taken down, so here is the newest end.'
      missing.hidden = false
    }
    setupThread(page, { woven: cloth.weave })
  })
  .catch(() => {
    label.textContent = 'The cloth could not be unrolled. Please refresh in a moment.'
    byId('thread-form', HTMLFormElement).hidden = true
  })
