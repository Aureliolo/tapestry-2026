import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'

/**
 * Netlify runs the functions on linux x64, but the deploy is built on this machine, so its sharp binaries must be
 * installed too. Run by npm after `npm ci`. Linux builds already have them.
 */
const npm = process.env['npm_execpath']
if (process.platform !== 'linux' && npm !== undefined) {
  const { optionalDependencies } = JSON.parse(readFileSync(new URL('../node_modules/sharp/package.json', import.meta.url), 'utf8')) as {
    optionalDependencies: Record<string, string>
  }
  const linux = Object.entries(optionalDependencies)
    .filter(([name]) => name.endsWith('-linux-x64'))
    .map(([name, version]) => `${name}@${version}`)
  execFileSync(process.execPath, [npm, 'install', '--no-save', '--force', '--ignore-scripts', ...linux], { stdio: 'inherit' })
}
