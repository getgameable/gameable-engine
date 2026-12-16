import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [gameable()],
  server: { port: 5182 },
  preview: { port: 4182 },
});
