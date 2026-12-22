import { createHash } from 'node:crypto'

/** Warm, specific moments of 2026, none naming a person or a brand. The sourdough, swimming, coat, neighbours and lost-book themes are already on the cloth. */
export const MOMENTS: readonly string[] = [
  "I shipped my first app and watched a stranger use it",
  "I met my best friend at the bus stop in the rain",
  "I ran my first marathon, slowly, and cried at the end",
  "I built a bookshelf for the baby's room with borrowed tools",
  "I grew tomatoes on a tiny balcony and shared them with the street",
  "I read twelve novels aloud to my daughter at bedtime",
  "I finished my degree at fifty with my children cheering",
  "I learned sign language so I could talk with my deaf colleague",
  "I opened a small bakery and sold out on the first morning",
  "I walked the old pilgrim road with my brother",
  "I taught my grandson to fish at dawn",
  "I got over my fear and sang at the village fair",
  "I fixed the roof of our house before the storms",
  "I planted an orchard where the old barn burned",
  "I rowed across the bay with my sister at sunrise",
  "I started a choir for retired teachers",
  "I painted the whole kitchen yellow and danced in it",
  "I carried my mother's chair to our new flat",
  "I spent a quiet summer reading in the hay loft"
]

/** Derived from the text, so a moment is skipped wherever it was woven, whatever its place in the list. */
export const seedKey = (text: string): string => `seed-${createHash('sha256').update(text).digest('hex').slice(0, 12)}`
