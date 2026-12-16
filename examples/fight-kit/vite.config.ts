import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

/** Direct mode under `npm run dev`; the page is served to the room (a phone on the same network plays it). */
export default defineConfig({
  plugins: [gameable()],
  server: { port: 5195, host: true, fs: { allow: ['../..'] } },
  preview: { port: 4195 },
});
