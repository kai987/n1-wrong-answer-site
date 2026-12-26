// Local preview only. Keep original PDFs, credentials, dotfiles and Git outside the served tree.
import { createServer } from 'node:http';
import { createReadStream, existsSync } from 'node:fs';
import { readFile, stat } from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { exams } from '../js/practice/model.js';

const root = new URL('../', import.meta.url);
const port = Number(process.env.PORT || 4173);
const types = { json: 'application/json', html: 'text/html; charset=utf-8', css: 'text/css', js: 'text/javascript',
  svg: 'image/svg+xml', png: 'image/png', mp3: 'audio/mpeg', pdf: 'application/pdf' };

const installed = exams.filter(exam => {
  const paths = new Set(exam.questions.flatMap(q => q.pages.map(p => p + '.png')));
  if (!exam.transcriptOnly) paths.add('listening.mp3');
  return [...paths].every(name => existsSync(new URL(`papers-local/${exam.id}/${name}`, root)));
}).map(e => ({
  id: e.id, cards: existsSync(new URL(`papers-local/${e.id}/cards.json`, root)),
}));

createServer(async (req, res) => {
  const stop = status => res.writeHead(status).end();
  if (!['GET','HEAD'].includes(req.method)) return stop(405);
  if (![`127.0.0.1:${port}`, `localhost:${port}`].includes(req.headers.host)) return stop(403);
  const path = req.url.split('?')[0].slice(1) || 'index.html';
  res.setHeader('Cross-Origin-Resource-Policy', 'same-origin');
  res.setHeader('Cache-Control', 'private, no-cache');
  if (path === 'papers-local/catalog.json') {
    res.setHeader('Content-Type', 'application/json');
    return res.end(JSON.stringify(installed));
  }
  if (!/^(?:[\w-]+\.(?:css|html|js|svg)|js\/(?:[\w-]+\/)*[\w-]+\.js|papers-local\/\d{4}-\d{2}\/(?:\d+\.png|listening\.mp3|notes\.pdf|cards\.json|transcript\.pdf))$/.test(path)) return stop(404);
  const file = fileURLToPath(new URL(path, root));
  // The loopback server only speaks HTTP. WebKit otherwise upgrades local
  // script URLs to HTTPS. The deployed HTML retains the full production CSP.
  if (path === 'index.html') {
    const html = await readFile(file, 'utf8').catch(() => null);
    if (!html) return stop(404);
    const body = html.replace('; upgrade-insecure-requests', '');
    res.writeHead(200, { 'Content-Type': types.html, 'Content-Length': Buffer.byteLength(body) });
    return res.end(req.method === 'HEAD' ? undefined : body);
  }
  const info = await stat(file).catch(() => null);
  if (!info?.isFile()) return stop(404);
  const size = info.size;
  let start = 0, end = size - 1;
  const range = req.headers.range?.match(/^bytes=(\d*)-(\d*)$/);
  if (range) {
    start = range[1] ? Number(range[1]) : Math.max(0, size - Number(range[2]));
    if (range[1] && range[2]) end = Math.min(end, Number(range[2]));
    if (start > end) {
      res.setHeader('Content-Range', `bytes */${size}`);
      return stop(416);
    }
    res.setHeader('Content-Range', `bytes ${start}-${end}/${size}`);
  }
  res.writeHead(range ? 206 : 200, {
    'Accept-Ranges': 'bytes', 'Content-Type': types[path.split('.').at(-1)], 'Content-Length': end - start + 1,
  });
  if (req.method === 'HEAD') return res.end();
  const stream = createReadStream(file, { start, end });
  res.on('close', () => stream.destroy());
  stream.on('error', () => res.destroy());
  stream.pipe(res);
}).listen(port, '127.0.0.1', () => console.log(`http://127.0.0.1:${port}/practice.html · ${installed.length} 套本机试卷`));
