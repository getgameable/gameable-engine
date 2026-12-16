import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';
export default defineConfig({
  base: './',
  plugins: [gameable()],
  server: { port: 5185 },
  preview: { port: 4185 },
});
