const http = require('http'), fs = require('fs'), path = require('path'), crypto = require('crypto');
const MAX = 25 * 1048576, QUOTA = 500 * 1048576, DB = 'data/files.json';
fs.mkdirSync('data/files', { recursive: true });
let files = fs.existsSync(DB) ? JSON.parse(fs.readFileSync(DB)) : [];
const save = () => fs.writeFileSync(DB, JSON.stringify(files));
const CATS = { Documents:'pdf docx doc txt pptx', Spreadsheets:'xlsx xls csv', Images:'jpg jpeg png webp svg', Audio:'mp3 wav m4a ogg', Videos:'mp4 mov webm' };
const TYPES = { html:'text/html; charset=utf-8', css:'text/css', js:'text/javascript', jpg:'image/jpeg', jpeg:'image/jpeg', png:'image/png', webp:'image/webp', pdf:'application/pdf', mp3:'audio/mpeg', wav:'audio/wav', m4a:'audio/mp4', ogg:'audio/ogg', mp4:'video/mp4', webm:'video/webm', mov:'video/quicktime' };
const hits = new Map();
setInterval(() => hits.clear(), 3600000);
const json = (res, code, data) => { res.writeHead(code, { 'Content-Type':'application/json' }); res.end(JSON.stringify(data)); };

function upload(req, res, url) {
  const name = path.basename(url.searchParams.get('name') || '').slice(0, 150);
  const ext = path.extname(name).slice(1).toLowerCase();
  const cat = Object.keys(CATS).find(c => CATS[c].split(' ').includes(ext));
  const n = (hits.get(req.socket.remoteAddress) || 0) + 1; hits.set(req.socket.remoteAddress, n);
  if (n > 30) return json(res, 429, { error:'Upload limit reached. Try again in an hour.' });
  if (!cat) return json(res, 400, { error:'This file type is not supported.' });
  const chunks = []; let size = 0;
  req.on('data', c => { size += c.length; if (size <= MAX) chunks.push(c); });
  req.on('end', () => {
    if (!size || size > MAX) return json(res, 400, { error:'Files must be 25 MB or smaller.' });
    if (files.reduce((s, f) => s + f.size, size) > QUOTA) return json(res, 507, { error:'Shared storage is full.' });
    const id = crypto.randomUUID();
    fs.writeFileSync('data/files/' + id, Buffer.concat(chunks));
    files.unshift({ id, name, ext, cat, size, date: new Date().toISOString(), reports: 0 }); save();
    json(res, 200, { id });
  });
}

http.createServer((req, res) => {
  res.setHeader('X-Content-Type-Options', 'nosniff');
  const url = new URL(req.url, 'http://x');
  const [, a, b, id, action] = url.pathname.split('/');
  if (a !== 'api') {
    const page = ['app.js','style.css'].includes(a) ? a : 'index.html';
    res.writeHead(200, { 'Content-Type': TYPES[page.split('.').pop()] });
    return fs.createReadStream(path.join('public', page)).pipe(res);
  }
  if (b !== 'files') return json(res, 404, { error:'Not found.' });
  if (!id && req.method === 'POST') return upload(req, res, url);
  if (!id) return json(res, 200, files.filter(f => f.reports < 3));
  const f = files.find(x => x.id === id && x.reports < 3);
  if (!f) return json(res, 404, { error:'File not found.' });
  if (req.method === 'DELETE') {
    const t = process.env.ADMIN_TOKEN;
    if (!t || req.headers.authorization !== 'Bearer ' + t) return json(res, 403, { error:'Not allowed.' });
    files = files.filter(x => x !== f); save(); fs.rmSync('data/files/' + f.id, { force: true });
    return json(res, 200, {});
  }
  if (req.method === 'POST' && action === 'report') { f.reports++; save(); return json(res, 200, {}); }
  if (!action) return json(res, 200, f);
  const inline = action === 'preview' && TYPES[f.ext];
  res.writeHead(200, { 'Content-Type': inline || 'application/octet-stream',
    'Content-Disposition': `${inline ? 'inline' : 'attachment'}; filename*=UTF-8''${encodeURIComponent(f.name)}` });
  fs.createReadStream('data/files/' + f.id).pipe(res);
}).listen(3000, () => console.log('FileForge is running on port 3000'));
