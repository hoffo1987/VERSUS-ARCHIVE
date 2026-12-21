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
    chunkSizeWarningLimit: 1000,
    rolldownOptions: {
      output: {
        codeSplitting: {
          groups: [
            { name: 'three', test: /node_modules[\\/]three/ },
            { name: 'gsap', test: /node_modules[\\/]gsap/ },
            // data on its own file: it is parsed as JSON, and a release that only touches the code leaves it cached
            { name: 'roster', test: /src[\\/]data[\\/]roster\.json/ },
            // Preload the choreography alongside the signature library on the first draw.
            // Both libraries and the Epic prologues use the same prop builders.
            {
              name: 'entrances',
              test: /src[\\/]vfx[\\/](?:entrances[\\/]|signatures[\\/]sets[\\/](?:miniature|hand|baseball)\.ts$)/,
              includeDependenciesRecursively: false,
            },
            // Fetch the two sets in parallel, still behind loadSignatures().
            {
              name: 'signatures-delta',
              test: /src[\\/]vfx[\\/]signatures[\\/]sets[\\/]delta-[^/\\]+\.ts$/,
              includeDependenciesRecursively: false,
            },
            // what the game shares with the chunks it fetches later (cinematics, signatures, FX lab)
            { name: 'game', test: /src[\\/]/, minShareCount: 2 },
          ],
        },
      },
    },
  },
  // its glue and its WASM must share one module: bundled ahead for the dev server, there would be two
  optimizeDeps: { exclude: ['@dimforge/rapier3d'] },
  // Captures and QA builds are generated outside the application's source tree.
  // Watching every frame can stall the dev server on Windows.
  server: { host: true, watch: { ignored: ['**/.cache/**'] } },
});
