import { mkdirSync, writeFileSync } from 'node:fs';
import * as path from 'node:path';
import { build, createServer } from 'vite';

const rootDir = path.resolve(import.meta.dirname, '..');
const outDir = path.join(rootDir, 'dist-cli');
mkdirSync(outDir, { recursive: true });

// 1. Extract live registered design catalog via Vite SSR loader so CLI stays synced with src/designs/
const viteServer = await createServer({
  root: rootDir,
  logLevel: 'silent',
  server: { middlewareMode: true },
  appType: 'custom',
});

let catalog = [];
try {
  const registryMod = await viteServer.ssrLoadModule('/src/designs/registry.ts');
  const typesMod = await viteServer.ssrLoadModule('/src/designs/types.ts');
  const rawDesigns = registryMod.getAllDesigns();
  catalog = rawDesigns.map((d) => ({
    id: d.id,
    name: d.name,
    description: d.description,
    kind: d.kind,
    ...(d.badge ? { badge: d.badge } : {}),
    ...(d.order !== undefined ? { order: d.order } : {}),
    defaultView: d.defaultView ?? d.spec?.view ?? 'amalgamation',
    ...(d.defaultSize ? { defaultSize: d.defaultSize } : {}),
    params: d.params ?? [],
    defaultParams: typesMod.getDefaultParamValues(d),
  }));
} finally {
  await viteServer.close();
}

writeFileSync(path.join(outDir, 'design-catalog.json'), `${JSON.stringify(catalog, null, 2)}\n`, 'utf8');

// 2. Bundle CLI entry cleanly for Node without overwriting dist/
await build({
  root: rootDir,
  logLevel: 'warn',
  configFile: false,
  build: {
    outDir: 'dist-cli',
    emptyOutDir: false,
    ssr: 'src/cli/index.ts',
    target: 'node22',
    minify: false,
    rollupOptions: {
      external: [/^node:/],
      output: {
        entryFileNames: 'pixciirt.mjs',
        format: 'es',
        banner: '#!/usr/bin/env node',
      },
    },
  },
});
