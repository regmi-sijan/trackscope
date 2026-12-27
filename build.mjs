// Bundles everything into one HTML file that works offline.
import { build } from 'esbuild'; import fs from 'node:fs';
const r = await build({ entryPoints: ['src/app.js'], bundle: true, format: 'esm', write: false, minify: true, target: 'es2022', loader: { '.csv': 'text', '.cc': 'text', '.hh': 'text' }, external: ['node:*', 'fs', 'xhr2', 'jsdom', 'mathjax', '@oneidentity/*', '@resvg/*', 'zlib', 'canvas'], legalComments: 'eof', logLevel: 'warning', splitting: false });
const js = r.outputFiles[0].text.replace(/<\/script/gi, '<\\/script').replace(/<!--/g, '<\\!--'), h264 = fs.readFileSync('node_modules/h264-mp4-encoder/embuild/dist/h264-mp4-encoder.web.js', 'utf8').replace(/\/\/# sourceMappingURL.*/, ''); if (/<\/script|<!--/i.test(h264)) throw new Error('h264 encoder text would break the page');
// The font is part of the page, so nothing is fetched when it opens
const face = w => `@font-face{font-family:"IBM Plex Sans";font-weight:${w};font-display:swap;src:url(data:font/woff2;base64,${fs.readFileSync(`node_modules/@fontsource/ibm-plex-sans/files/ibm-plex-sans-latin-${w}-normal.woff2`).toString('base64')}) format("woff2")}`;
const font = `<style>/* IBM Plex Sans, Copyright 2017 IBM Corp. with Reserved Font Name "Plex", SIL Open Font License 1.1: https://openfontlicense.org */\n${[400, 500, 600].map(face).join('\n')}</style>`;
const html = fs.readFileSync('src/index.html', 'utf8').replace('<!--font-->', () => font).replace('<!--h264-->', () => `<script type="text/plain" id="h264">${h264}</script>`).replace('<script type="module" src="app.js"></script>', () => `<script type="module">${js}</script>`);
fs.mkdirSync('dist', { recursive: true }); // a literal U+FFFD in the libraries' strings looks like broken text to web hosts, so write it as an escape
const out = html.replace(/\uFFFD/g, '\\uFFFD'); fs.writeFileSync('dist/trackscope.html', out); console.log('dist/trackscope.html', (out.length / 1e6).toFixed(2), 'MB');
