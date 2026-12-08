// Сервер (бот + API) собирается в один файл: на сервере не нужен npm install
import { build } from 'esbuild';

await build({
  entryPoints: ['src/index.ts'],
  outfile: 'dist/server.mjs',
  bundle: true,
  platform: 'node',
  target: 'node22',
  format: 'esm',
  sourcemap: false,
  minify: true,
  legalComments: 'none',
  // необязательные нативные ускорители discord.js — без них всё работает
  external: ['zlib-sync', 'bufferutil', 'utf-8-validate', '@discordjs/opus', 'ffmpeg-static'],
  // CommonJS-зависимостям (express) внутри ESM-бандла нужен require
  banner: { js: "import { createRequire as __cr } from 'node:module'; const require = __cr(import.meta.url);" },
  logLevel: 'info',
});
