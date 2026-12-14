// Builds the player - player.js, what every exported game is played with -
// from src/player/main.ts: felt and the studio's runtime, no Angular, one
// minified module. Also lists the files an export may take from public/
// (the card art, the fonts), as public/player/files.json, since a page
// cannot list a folder.
//
//   node scripts/build-player.mjs           once (npm run build:player)
//   node scripts/build-player.mjs --watch   and again on every change (serve.sh)
import { readdirSync, statSync, writeFileSync, mkdirSync } from 'node:fs';
import { dirname, join, relative } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as esbuild from 'esbuild';

const root = join(dirname(fileURLToPath(import.meta.url)), '..');
const out = join(root, 'public', 'player');
mkdirSync(out, { recursive: true });

/** Every file under a folder of public/ (following its symlinks), as paths from public/. */
function filesUnder(dir) {
  const found = [];
  const walk = (at) => {
    for (const name of readdirSync(at)) {
      const path = join(at, name);
      if (statSync(path).isDirectory()) walk(path);
      else found.push(relative(join(root, 'public'), path).split('\\').join('/'));
    }
  };
  walk(join(root, 'public', dir));
  return found.sort();
}
writeFileSync(join(out, 'files.json'), `${JSON.stringify([...filesUnder('cards'), ...filesUnder('fonts')], null, 1)}\n`);

const options = {
  entryPoints: [join(root, 'src', 'player', 'main.ts')],
  outfile: join(out, 'player.js'),
  bundle: true,
  format: 'esm',
  target: 'es2022',
  minify: true,
  sourcemap: false,
  legalComments: 'eof',
  tsconfig: join(root, 'tsconfig.json'),
  logLevel: 'info',
};

if (process.argv.includes('--watch')) {
  const context = await esbuild.context(options);
  await context.watch();
} else {
  await esbuild.build(options);
}
