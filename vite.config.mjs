import { defineConfig } from 'vite';
import { viteStaticCopy } from 'vite-plugin-static-copy';
import fs from 'node:fs';

// Build id: lo fija el workflow (BUILD_ID=run_id); en local es 'dev'. Sirve para el auto-recarga y el cache-bust de audio/.
const BUILD_ID = process.env.BUILD_ID || 'dev';

// rlcoach (Python) que Pyodide descarga para el gimnasio: la lista sale de public/webbots/gym_manifest.json
// (se regenera con `python3 tools/gym/build_manifest.py`).
const gym = JSON.parse(fs.readFileSync(new URL('./public/webbots/gym_manifest.json', import.meta.url), 'utf8'));

function buildInfo() {
  return {
    name: 'rocketgym-build-info',
    transformIndexHtml: (html) => html.replace('content="dev"', `content="${BUILD_ID}"`).replace('build dev', `build ${BUILD_ID}`),
    generateBundle() {
      this.emitFile({ type: 'asset', fileName: 'version.json', source: JSON.stringify({ build: BUILD_ID }) });
      this.emitFile({ type: 'asset', fileName: '.nojekyll', source: '' });
    },
  };
}

export default defineConfig({
  base: './',                       // funciona en GitHub Pages bajo /<repo>/ y en cualquier subcarpeta
  plugins: [
    buildInfo(),
    viteStaticCopy({
      targets: gym.files.map((f) => ({ src: f, dest: f.split('/').slice(0, -1).join('/') })),
    }),
  ],
  build: { assetsDir: 'build', target: 'es2022', chunkSizeWarningLimit: 1500 },
  server: { host: true, port: 5173 },
});
