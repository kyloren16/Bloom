import { build } from 'esbuild';
import { fileURLToPath } from 'node:url';

const root = fileURLToPath(new URL('../', import.meta.url));
await build({
  entryPoints: {
    indexer: fileURLToPath(new URL('../lambda/indexer.js', import.meta.url)),
    refresh: fileURLToPath(new URL('../lambda/refresh.js', import.meta.url)),
  },
  outdir: fileURLToPath(new URL('../lambda/dist/', import.meta.url)),
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'cjs',
  minify: true,
  sourcemap: false,
  logLevel: 'info',
  absWorkingDir: root,
});
