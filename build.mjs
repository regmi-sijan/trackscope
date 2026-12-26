// Bundles everything into one HTML file that works offline.
import { build } from 'esbuild'; import fs from 'node:fs';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', write: false, minify: true, target: 'es2022', loader: { '.csv': 'text', '.cc': 'text', '.hh': 'text' }, external: ['node:*', 'fs', 'xhr2', 'jsdom', 'mathjax', '@oneidentity/*', '@resvg/*', 'zlib', 'canvas'], legalComments: 'eof', logLevel: 'warning', splitting: false });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'), h264 = fs.readFileSync('node_modules/h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js', 'utf8').replace(/\/\/# sourceMappingURL.*/, ''); if (/<\/script|<!--/i.test(h264)) throw new Error('h264 encoder text would break the page');
const html = fs.readFileSync('src/index.html', 'utf8').replace('<!--h264-->', () => `<script type="text/plain" id="h264">${h264}</script>`).replace('<script type="module" src="app.js"></script>', () => `<script type="module">${js}</script>`);
fs.mkdirSync('dist', { recursive: true }); // a literal U+FFFD in the libraries' strings looks like broken text to web hosts, so write it as an escape
const out = html.replace(/\uFFFD/g, '\\uFFFD'); fs.writeFileSync('dist/trackscope.html', out); console.log('dist/trackscope.html', (out.length / 1e6).toFixed(2), 'MB');
