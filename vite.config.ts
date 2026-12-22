import { defineConfig } from 'vite'

export default defineConfig({ build: { outDir: 'dist', target: 'es2024', rolldownOptions: { input: { index: 'index.html', notFound: '404.html' } } } })
