import { defineConfig } from 'vite';

// Load the same workspace SDK source that the guest builder compiles.
export default defineConfig({ resolve: { conditions: ['gameable-source'] } });
