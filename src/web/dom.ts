export function byId<T extends HTMLElement>(id: string, type: new () => T): T {
  const element = document.getElementById(id)
  if (!(element instanceof type)) {throw new Error(`#${id} is missing from the page`)}
  return element
}

export const reducedMotion = (): boolean => window.matchMedia('(prefers-reduced-motion: reduce)').matches

export const sleep = (ms: number): Promise<void> => new Promise((resolve) => {
    setTimeout(resolve, ms)
  })

/** A button that copies the share link of the panel `seq()` names. */
export function copyLink(button: HTMLButtonElement, seq: () => number): void {
  button.addEventListener('click', () => {
    navigator.clipboard
      .writeText(`${location.origin}/p/${seq()}`)
      .then(() => {
        button.textContent = 'Link copied'
        return sleep(2000)
      })
      .then(() => {
        button.textContent = 'Copy link'
      })
      .catch(() => {
        button.textContent = 'Copy failed'
      })
  })
}
