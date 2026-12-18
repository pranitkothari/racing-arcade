// Bundles the game into static files that run from any web server or straight
// from disk (no ES-module loading, so file:// works too).
//   index.html + game.js      -> deploy as a static site (GitHub Pages, Netlify, ...)
//   dist/relic-racer.html     -> single self-contained file
import { build } from 'esbuild';
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';

const watch = process.argv.includes('--dev');
const res = await build({
  entryPoints: ['src/main.js'],
  bundle: true,
  minify: !watch,
  format: 'iife',
  target: ['es2020', 'safari15'],
  write: false,
  legalComments: 'none',
});
const js = res.outputFiles[0].text;
const tpl = readFileSync('src/index.template.html', 'utf8');
writeFileSync('game.js', js);
writeFileSync('index.html', tpl.replace('<!--GAME_SCRIPT-->', '<script src="game.js"></script>'));
mkdirSync('dist', { recursive: true });
writeFileSync('dist/relic-racer.html', tpl.replace('<!--GAME_SCRIPT-->', () => `<script>${js.replace(/<\/script/gi, '<\\/script')}</script>`));
console.log(`game.js ${(js.length / 1024).toFixed(0)} KB`);
