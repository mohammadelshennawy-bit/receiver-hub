import { defineConfig } from 'vitest/config';
import react from '@vitejs/plugin-react';
import tailwindcss from '@tailwindcss/vite';

export default defineConfig({
  plugins: [react(), tailwindcss()],
  // مسارات نسبية: يعمل على Cloudflare Pages وVercel وGitHub Pages (مسار فرعي) دون تعديل.
  base: './',
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
});
