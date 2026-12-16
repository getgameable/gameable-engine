import { createServer } from 'vite';

const server = await createServer({
  configFile: false,
  resolve: { conditions: ['gameable-source'] },
  optimizeDeps: { entries: ['tests/compute/surface-overrides.html'] },
  server: { host: '127.0.0.1', port: 4189, strictPort: true },
});
await server.listen();
