import * as esbuild from 'esbuild';

// Solo la CLI se empaqueta: quien usa el núcleo como biblioteca importa el fuente y arma su propio paquete.
await esbuild.build({
  entryPoints: ['src/cli/main.ts'],
  outfile: 'dist/cli.js',
  bundle: true,
  platform: 'node',
  target: 'node18',
  format: 'cjs',
  banner: { js: '#!/usr/bin/env node' },
  logLevel: 'info',
});
