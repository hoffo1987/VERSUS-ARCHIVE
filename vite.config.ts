import { defineConfig } from 'vite';
import tailwindcss from '@tailwindcss/vite';
import { relayPlugin } from './server/relay/vitePlugin.ts';

export default defineConfig({
  plugins: [tailwindcss(), relayPlugin()],
  resolve: {
    // Addons import 'three'; route them to the WebGPU build so there is a single copy of three.
    alias: [{ find: /^three$/, replacement: 'three/webgpu' }],
  },
  build: {
    target: 'es2022',
    chunkSizeWarningLimit: 2500,
    rollupOptions: {
      output: {
        manualChunks(id) {
          if (id.includes('node_modules/three')) return 'three';
          if (id.includes('node_modules/gsap')) return 'gsap';
          return undefined;
        },
      },
    },
  },
  server: { host: true },
});
