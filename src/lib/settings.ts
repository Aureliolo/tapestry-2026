import { getSql } from './db.ts'

export interface Settings {
  dailyThreads: number
  dailyModerations: number
  maxPanelsTotal: number
  loomOpen: boolean
  notice: string
}

const DEFAULTS: Record<string, string> = {
  'daily_threads': '1',
  'max_panels_total': '90',
  'daily_moderations': '400',
  'loom_open': 'true',
  notice: '',
}

export const SETTING_KEYS = Object.keys(DEFAULTS)

/** Read on every request. A bad number or flag falls back to its default rather than failing a visitor. */
export async function getSettings(): Promise<Settings> {
  const rows = await getSql()<{ key: string; value: string }>`select key, value from settings`
  const values = new Map([...Object.entries(DEFAULTS), ...rows.map((row): [string, string] => [row.key, row.value])])
  const text = (key: string): string => (values.get(key) ?? '').trim()
  const count = (key: string): number => {
    const value = Number(text(key))
    return Number.isInteger(value) && value >= 0 ? value : Number(DEFAULTS[key])
  }
  return {
    dailyThreads: count('daily_threads'),
    maxPanelsTotal: count('max_panels_total'),
    dailyModerations: count('daily_moderations'),
    loomOpen: text('loom_open').toLowerCase() !== 'false',
    notice: text('notice'),
  }
}

export async function setSetting(key: string, value: string): Promise<void> {
  await getSql()`insert into settings (key, value) values (${key}, ${value}) on conflict (key) do update set value = excluded.value`
}
