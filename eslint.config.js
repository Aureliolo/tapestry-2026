import js from '@eslint/js'
import { defineConfig } from 'eslint/config'
import tseslint from 'typescript-eslint'

/** @param {string[]} names */
const off = (names) => Object.fromEntries(names.map((name) => [name, 'off']))

export default defineConfig(
  { ignores: ['node_modules', 'dist', '.netlify'] },
  js.configs.all,
  tseslint.configs.strictTypeChecked,
  tseslint.configs.stylisticTypeChecked,
  {
    languageOptions: { parserOptions: { projectService: { allowDefaultProject: ['eslint.config.js'] }, tsconfigRootDir: import.meta.dirname } },
    rules: {
      // Pure taste rules that contradict each other or the formatter.
      ...off(['sort-imports', 'sort-keys', 'no-ternary', 'no-magic-numbers', 'id-length', 'one-var', 'no-inline-comments', 'line-comment-position', 'capitalized-comments', 'init-declarations', 'func-style', 'prefer-destructuring', 'no-undefined', 'no-plusplus', 'no-continue', 'no-console', 'new-cap', 'require-unicode-regexp']),
      // Size limits that only count lines.
      ...off(['max-lines-per-function', 'max-statements', 'max-params', 'max-lines', 'complexity']),
      // The type-aware typescript-eslint rules replace these base rules.
      ...off(['no-undef', 'no-unused-vars', 'no-shadow', 'no-redeclare', 'no-return-await', 'no-throw-literal', 'no-implied-eval', 'dot-notation', 'default-param-last', 'no-loop-func', 'no-invalid-this', 'no-use-before-define', 'no-empty-function', 'no-array-constructor', 'no-dupe-class-members', 'no-useless-constructor', 'prefer-promise-reject-errors', 'require-await', 'consistent-return', 'class-methods-use-this']),
      // Numbers in SVG attributes are safe to print.
      '@typescript-eslint/restrict-template-expressions': ['error', { allowNumber: true }],
      // Awaiting in order is the point of the weave script, and TypeScript already checks default cases.
      ...off(['no-await-in-loop', 'default-case']),
    },
  },
  { linterOptions: { reportUnusedDisableDirectives: 'error' } },
)
