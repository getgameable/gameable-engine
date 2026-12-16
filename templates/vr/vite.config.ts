import { gameable } from 'gameable/vite';
import { defineConfig } from 'vite';

export default defineConfig({
  plugins: [gameable()],
  server: { port: 5198, strictPort: true },
  preview: { port: 4198, strictPort: true },
});
