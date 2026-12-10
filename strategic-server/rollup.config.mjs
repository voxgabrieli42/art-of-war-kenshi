import { nodeResolve } from '@rollup/plugin-node-resolve';
import copy from 'rollup-plugin-copy';

export default {
  input: 'web/livemap.js',
  output: { file: 'public/dist/livemap.js', format: 'es', sourcemap: true },
  plugins: [
    nodeResolve({ browser: true }),
    copy({
      targets: [
        // MapLibre loads its worker by URL (setWorkerUrl in web/livemap.js), so it ships next to the bundle.
        { src: 'node_modules/maplibre-gl/dist/maplibre-gl-worker.mjs', dest: 'public/dist' },
        { src: 'node_modules/maplibre-gl/dist/maplibre-gl.css', dest: 'public/dist' },
      ],
    }),
  ],
};
