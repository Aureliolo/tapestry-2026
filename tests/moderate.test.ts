import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { scenePrompt } from '../src/lib/prompt.ts'
import { askModerator, captionBroken, namesAction, parseVerdict, rewriteCaption } from '../src/lib/moderate.ts'

const verdict = (caption: string): unknown => ({ allowed: true, reason: '', caption, scene: 'A swimmer.' })
const reply = (text: string): Response => Response.json({ content: [{ type: 'text', text }] })
const answers = (...texts: string[]): ReturnType<typeof vi.fn> => {
  const fetcher = vi.fn()
  for (const text of texts) {fetcher.mockResolvedValueOnce(reply(text))}
  vi.stubGlobal('fetch', fetcher)
  return fetcher
}

beforeEach(() => {
  vi.stubEnv('ANTHROPIC_BASE_URL', 'https://gateway.test')
  vi.stubEnv('ANTHROPIC_API_KEY', 'test')
  vi.spyOn(console, 'warn').mockImplementation(() => undefined)
})
afterEach(() => {
  vi.unstubAllGlobals()
  vi.unstubAllEnvs()
  vi.restoreAllMocks()
})

describe('caption rule', () => {
  it('finds an action in singular and plural captions and none in a bare subject', () => {
    for (const good of ['HERE TWO BROTHERS FISH', 'HERE THE MONKS SING', 'HERE TWO SISTERS ROW ACROSS THE BAY', 'HERE THREE FRIENDS PAINT A KITCHEN', 'HERE A MOTHER AND CHILD WALK', 'HERE MONKS SING', 'HERE A BAKER RISES EARLY']) {
      expect(namesAction(good), good).toBe(true)
    }
    for (const bad of ['HERE AN ELDERLY MAN', 'HERE TWO YOUNG SISTERS', 'HERE THE ELDERLY MONKS', 'HERE A CHOIR OF OLD TEACHERS', 'HERE A BAKER WITH HIS LOAVES', 'HERE AN OLD MAN AND HIS GRANDSONS', 'HERE TWO ELDERLY BROTHERS']) {
      expect(namesAction(bad), bad).toBe(false)
    }
  })

  it('flags first person, vague nouns and the past tense', () => {
    for (const bad of ['HERE I TAUGHT MY GRANDSON', 'HERE A PERSON READS', 'HERE A VISITOR PLANTS TREES', 'HERE FOLK GROW TOMATOES', 'HERE A BAKER BAKED BREAD', 'HERE A WOMAN TAUGHT SIGNS']) {
      expect(captionBroken(bad), bad).toBe(true)
    }
    for (const good of ['HERE A MAN BUILDS A SHELF', 'HERE TWO FRIENDS MEET IN THE RAIN', 'HERE A GRANDMOTHER TEACHES HER GRANDSON']) {
      expect(captionBroken(good), good).toBe(false)
    }
  })

  it('blanks a first-person caption so the retry runs, and never lets a retry through that breaks the rule', async () => {
    expect(parseVerdict(verdict('here I bake my bread'))).toMatchObject({ caption: '' })
    answers(JSON.stringify({ ...(verdict('HERE I BAKE BREAD') as object), scene: 'A baker lifts a loaf from an oven.' }), 'HERE MY BREAD RISES')
    expect((await askModerator('I baked bread')).caption).toBe('HERE A BAKER LIFTS A LOAF')
  })

  it('rewrites from the scene with the model, or from the scene alone when it fails', async () => {
    answers('Here a baker lifts a loaf.')
    expect(await rewriteCaption('A baker lifts a loaf.')).toBe('HERE A BAKER LIFTS A LOAF')
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new Error('down')))
    expect(await rewriteCaption('A baker in a red tunic lifts a loaf from the oven.')).toBe('HERE A BAKER LIFTS A LOAF')
    await expect(rewriteCaption('Hm.')).rejects.toThrow('No caption')
  })
})

describe('keeping the visitor\'s details', () => {
  it('asks the moderator to keep the place, season and objects', async () => {
    const fetcher = answers(JSON.stringify(verdict('HERE A GARDENER TENDS BASIL')))
    await askModerator('Grew basil on my windowsill all summer')
    const system = (JSON.parse((fetcher.mock.calls[0]?.[1] as { body: string }).body) as { system: string }).system
    expect(system).toContain('Keep the concrete details the visitor gave')
    expect(system).toContain('windowsill')
  })

  it('stores the scene with the details where the model gives them', async () => {
    const scene = 'A gardener tends pots of basil on a window ledge in summer sun.'
    answers(JSON.stringify({ ...(verdict('HERE A GARDENER TENDS BASIL') as object), scene }))
    expect(await askModerator('Grew basil on my windowsill all summer')).toMatchObject({ scene })
  })

  it('asks the image model to keep the episode details too', () => {
    expect(scenePrompt('A gardener tends basil on a window ledge in summer.')).toContain('keep every concrete detail')
  })
})

describe('captions', () => {
  it('forces the caption into capitals, starting HERE, and ends a long one before its first trailing detail', () => {
    expect(parseVerdict(verdict('a woman learns to swim in the cold lake'))).toMatchObject({ caption: 'HERE A WOMAN LEARNS TO SWIM' })
    expect(parseVerdict(verdict('HERE A BAKER'))).toMatchObject({ caption: 'HERE A BAKER' })
    expect(parseVerdict(verdict('a man mends an old coat by the fire in winter'))).toMatchObject({ caption: 'HERE A MAN MENDS AN OLD COAT' })
  })

  it('leaves the caption empty when it is too long or no phrase, never a stock line', () => {
    expect(parseVerdict(verdict('a man mends an old coat that his father wore'))).toMatchObject({ allowed: true, caption: '' })
    expect(parseVerdict(verdict(''))).toMatchObject({ allowed: true, caption: '' })
  })

  it('keeps the caption from the first answer without a second call', async () => {
    const fetcher = answers(JSON.stringify(verdict('HERE A SWIMMER CROSSES THE LAKE')))
    expect(await askModerator('I swam')).toMatchObject({ caption: 'HERE A SWIMMER CROSSES THE LAKE' })
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('asks once more for a whole phrase when the first caption is not one', async () => {
    const fetcher = answers(JSON.stringify(verdict('a man mends an old coat that his father wore')), 'Here a son mends his father\'s coat.')
    expect(await askModerator('I mended my father\'s old coat')).toMatchObject({ caption: "HERE A SON MENDS HIS FATHER'S COAT" })
    expect(fetcher).toHaveBeenCalledTimes(2)
  })

  it('falls back to a caption from the scene, never the visitor\'s first person', async () => {
    answers(JSON.stringify({ ...(verdict('') as object), scene: 'An old woman in a blue wool dress mends a coat by the fire.' }), 'HERE I MENDED MY COAT')
    expect((await askModerator('I mended my father\'s old coat')).caption).toBe('HERE AN OLD WOMAN MENDS A COAT')
  })

  it('uses the visitor words when they are already a clean phrase', async () => {
    const fetcher = vi.fn().mockResolvedValueOnce(reply(JSON.stringify(verdict('')))).mockRejectedValueOnce(new Error('down'))
    vi.stubGlobal('fetch', fetcher)
    expect((await askModerator('a baker sells bread')).caption).toBe('HERE A BAKER SELLS BREAD')
  })

  it('gives the caption retry a small token ceiling', async () => {
    const fetcher = answers(JSON.stringify(verdict('')), 'HERE A BAKER RISES EARLY')
    await askModerator('I baked bread')
    const ceilings = fetcher.mock.calls.map(([, init]) => (JSON.parse((init as { body: string }).body) as { max_tokens: number }).max_tokens)
    expect(ceilings[0]).toBeGreaterThan(ceilings[1] ?? 0)
    expect(ceilings[1]).toBeLessThanOrEqual(300)
  })

  it('makes no second call and falls back when the budget is spent', async () => {
    const fetcher = answers(JSON.stringify({ ...(verdict('') as object), scene: 'A baker lifts a loaf from an oven.' }))
    expect((await askModerator('I baked bread', () => Promise.resolve(false))).caption).toBe('HERE A BAKER LIFTS A LOAF')
    expect(fetcher).toHaveBeenCalledTimes(1)
  })

  it('throws when the model ran out of tokens before answering', async () => {
    vi.stubGlobal('fetch', vi.fn().mockResolvedValue(Response.json({ content: [], 'stop_reason': 'max_tokens' })))
    await expect(askModerator('I baked bread')).rejects.toThrow('unusable')
  })
})
