// Bundles src/*.js into the single self-contained index.html
//   npm run build            minified
//   npm run build:readable   unminified, for debugging
//   npm run build:dev        dev.html: unminified, plus the capture and report tools in src/dev.js
//   npm run check            bundles and minifies in memory to catch syntax errors, writes nothing
import { readFileSync, writeFileSync } from 'node:fs';
import { gzipSync } from 'node:zlib';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { transformSync } from 'esbuild';

const here = path.dirname(fileURLToPath(import.meta.url));
const FILES = ['math.js', 'shaders.js', 'world.js', 'main.js', 'eggs.js', 'photo.js', 'audio.js', 'vr.js']; // concatenation order matters
const check = process.argv.includes('--check'), dev = process.argv.includes('--dev'), readable = dev || process.argv.includes('--readable');
const out = dev ? 'dev.html' : 'index.html';
if (dev) FILES.push('dev.js');

let js = FILES.map((f) => readFileSync(path.join(here, 'src', f), 'utf8')).join('\n');
const tpl = readFileSync(path.join(here, 'template.html'), 'utf8');
// everything runs inside one async function; startup errors are shown on screen
const wrap = (body) => `(async()=>{${body}\n})().catch(e=>{console.error(e);document.body.className='err';document.getElementById('load').textContent=e.message});`;
// the check also parses the dev tools, which only dev.html carries
if (check) transformSync(wrap(js + '\n' + readFileSync(path.join(here, 'src', 'dev.js'), 'utf8')), { target: 'es2022' });

let html;
if (readable) {
  html = tpl.replace('/*SCRIPT*/', () => wrap(js));
} else {
  // shrink the WGSL inside /*wgsl*/ template literals, then minify the JS and the page's CSS
  const minWgsl = (s) => s.replace(/\/\/[^\n]*/g, '').replace(/\s+/g, ' ').replace(/ ?([{}()\[\];,:=+\-*\/<>&|!%@]) ?/g, '$1').trim();
  js = js.replace(/\/\*wgsl\*\/`([^`]*)`/g, (_, w) => '`' + minWgsl(w) + '`');
  const code = transformSync(wrap(js), { minify: true, target: 'es2022', legalComments: 'none' }).code.trim();
  const css = (_, s) => '<style>' + transformSync(s, { loader: 'css', minify: true }).code.trim();
  html = tpl.replace(/<style>([^]*?)(?=<\/style>)/, css).replace(/>\s+</g, '><').replace('/*SCRIPT*/', () => code).replace(/<script>\s+/, '<script>').replace(/\s+<\/script>/, '</script>');
}
if (!check) writeFileSync(path.join(here, out), html);
const gz = gzipSync(Buffer.from(html), { level: 9 }).length;
console.log(`${check ? 'check ok, ' : ''}${out}: ${(html.length / 1024).toFixed(1)} kB${readable ? ' (readable)' : ''}, ${(gz / 1024).toFixed(1)} kB gzipped`);
