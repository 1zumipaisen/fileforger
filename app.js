const app = document.querySelector('#app');
const $ = s => app.querySelector(s);
const esc = s => String(s).replace(/[&<>"']/g, c => `&#${c.charCodeAt(0)};`);
const size = n => n < 1048576 ? `${Math.ceil(n/1024)} KB` : `${(n/1048576).toFixed(1)} MB`;
const CDN = 'https://cdn.jsdelivr.net/npm/';
const loaded = {};
const lib = url => loaded[url] ||= new Promise((ok, no) => {
  const s = document.createElement('script'); s.src = CDN + url; s.onload = ok;
  s.onerror = () => { delete loaded[url]; no(Error('Could not load a tool. Check your internet.')); };
  document.head.append(s);
});
function download(blob, name) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name; a.click();
}
const IMG = { jpg:['png','webp'], jpeg:['png','webp'], png:['jpg','webp'], webp:['jpg','png'], svg:['png','jpg'] };
const TARGETS = { ...IMG, txt:['pdf','docx'], docx:['txt','html'], pdf:['txt'], csv:['xlsx'], xlsx:['csv'], xls:['csv','xlsx'],
  mp3:['wav'], m4a:['wav'], ogg:['wav'], mp4:['wav'], webm:['wav'], mov:['wav'] };

async function audioData(file) {
  const ctx = new AudioContext({ sampleRate: 16000 });
  try {
    const buf = await ctx.decodeAudioData(await file.arrayBuffer());
    const out = new Float32Array(buf.length);
    for (let c = 0; c < buf.numberOfChannels; c++) buf.getChannelData(c).forEach((v, i) => out[i] += v / buf.numberOfChannels);
    return out;
  } catch { throw Error('No readable audio in this file.'); } finally { ctx.close(); }
}
function wav(data) {
  const v = new DataView(new ArrayBuffer(44 + data.length * 2));
  const str = (o, s) => [...s].forEach((c, i) => v.setUint8(o + i, c.charCodeAt(0)));
  str(0,'RIFF'); v.setUint32(4, 36 + data.length * 2, true); str(8,'WAVEfmt '); v.setUint32(16, 16, true);
  v.setUint16(20, 1, true); v.setUint16(22, 1, true); v.setUint32(24, 16000, true); v.setUint32(28, 32000, true);
  v.setUint16(32, 2, true); v.setUint16(34, 16, true); str(36,'data'); v.setUint32(40, data.length * 2, true);
  data.forEach((s, i) => v.setInt16(44 + i * 2, Math.max(-1, Math.min(1, s)) * 32767, true));
  return new Blob([v], { type:'audio/wav' });
}
async function textFile(text, to) {
  if (to === 'txt') return new Blob([text]);
  if (to === 'pdf') {
    await lib('jspdf@2.5.2/dist/jspdf.umd.min.js');
    const pdf = new jspdf.jsPDF(); let y = 15;
    for (const line of pdf.splitTextToSize(text, 180)) { if (y > 285) { pdf.addPage(); y = 15; } pdf.text(line, 15, y); y += 7; }
    return pdf.output('blob');
  }
  await lib('docx@8.5.0/build/index.umd.js');
  return docx.Packer.toBlob(new docx.Document({ sections: [{ children: text.split('\n').map(t => new docx.Paragraph(t)) }] }));
}
async function convert(file, ext, to) {
  if (IMG[ext]) {
    const img = new Image(); img.src = URL.createObjectURL(file);
    await img.decode().catch(() => { throw Error('This image is damaged.'); });
    const c = document.createElement('canvas'); c.width = img.width || 1024; c.height = img.height || 1024;
    const g = c.getContext('2d');
    if (to === 'jpg') { g.fillStyle = '#fff'; g.fillRect(0, 0, c.width, c.height); }
    g.drawImage(img, 0, 0, c.width, c.height);
    return new Promise(ok => c.toBlob(ok, 'image/' + (to === 'jpg' ? 'jpeg' : to), 0.92));
  }
  if (to === 'wav') return wav(await audioData(file));
  if (['csv','xlsx','xls'].includes(ext)) {
    await lib('xlsx@0.18.5/dist/xlsx.full.min.js');
    const book = ext === 'csv' ? XLSX.read(await file.text(), { type:'string' }) : XLSX.read(await file.arrayBuffer());
    if (to === 'csv') return new Blob([XLSX.utils.sheet_to_csv(book.Sheets[book.SheetNames[0]])]);
    return new Blob([XLSX.write(book, { type:'array', bookType:'xlsx' })]);
  }
  if (ext === 'docx') {
    await lib('mammoth@1.8.0/mammoth.browser.min.js');
    const data = { arrayBuffer: await file.arrayBuffer() };
    return new Blob([(to === 'html' ? await mammoth.convertToHtml(data) : await mammoth.extractRawText(data)).value]);
  }
  if (ext === 'pdf') {
    const pdfjs = await import(CDN + 'pdfjs-dist@4.10.38/build/pdf.min.mjs');
    pdfjs.GlobalWorkerOptions.workerSrc = CDN + 'pdfjs-dist@4.10.38/build/pdf.worker.min.mjs';
    const doc = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise; let text = '';
    for (let i = 1; i <= doc.numPages; i++) text += (await (await doc.getPage(i)).getTextContent()).items.map(t => t.str + (t.hasEOL ? '\n' : '')).join('') + '\n\n';
    return new Blob([text]);
  }
  return textFile(await file.text(), to);
}
let asr;
async function transcribe(file, language) {
  const audio = await audioData(file);
  asr ||= import(CDN + '@huggingface/transformers@3.7.2').then(t => t.pipeline('automatic-speech-recognition', 'Xenova/whisper-tiny', { dtype:'q8' })).catch(e => { asr = null; throw e; });
  const r = await (await asr)(audio, { language, task:'transcribe', chunk_length_s:30, stride_length_s:5, return_timestamps:true });
  return r.chunks.map(c => `[${new Date((c.timestamp[0] || 0) * 1000).toISOString().slice(11, 19)}] ${c.text.trim()}`).join('\n\n');
}

function tool(el, extra, label, onFile, run) {
  el.innerHTML = `<form class="card"><label class="drop">Drop a file here or choose one<br><input type="file" required></label><p class="info"></p><div class="row">${extra}<button>${label}</button></div><p role="status"></p></form><div class="out"></div>`;
  const form = el.querySelector('form'), input = form.querySelector('[type=file]'), drop = form.querySelector('.drop'), status = form.querySelector('[role=status]');
  const picked = () => { const f = input.files[0]; if (!f) return; form.querySelector('.info').textContent = `${f.name}, ${size(f.size)}`; status.textContent = ''; onFile?.(f, form); };
  input.onchange = picked;
  drop.ondragover = e => { e.preventDefault(); drop.classList.add('over'); };
  drop.ondragleave = () => drop.classList.remove('over');
  drop.ondrop = e => { e.preventDefault(); drop.classList.remove('over'); input.files = e.dataTransfer.files; picked(); };
  form.onsubmit = async e => {
    e.preventDefault(); const button = form.querySelector('button'); button.disabled = true; status.textContent = 'Working. Please wait.';
    try { await run(input.files[0], new FormData(form), el.querySelector('.out')); status.textContent = 'Done.'; }
    catch (err) { status.textContent = err.message || 'Something went wrong.'; }
    button.disabled = false;
  };
}
const extOf = f => f.name.split('.').pop().toLowerCase();
const converter = el => tool(el, '<label>Convert to <select name="to" required></select></label>', 'Convert file',
  (f, form) => {
    const list = TARGETS[extOf(f)] || [];
    form.to.innerHTML = list.map(t => `<option value="${t}">${t.toUpperCase()}</option>`).join('');
    if (!list.length) form.querySelector('[role=status]').textContent = 'This format cannot be converted in the lightweight version.';
  },
  async (file, data, out) => {
    const to = data.get('to'), blob = await convert(file, extOf(file), to);
    out.innerHTML = '<button>Download converted file</button>';
    out.firstChild.onclick = () => download(blob, file.name.replace(/\.[^.]+$/, '') + '.' + to);
  });
const transcriber = el => tool(el, `<label>Language <select name="language">${['english','tagalog','spanish','japanese','korean','chinese'].map(l => `<option>${l}</option>`).join('')}</select></label>`, 'Transcribe', null,
  async (file, data, out) => {
    const text = await transcribe(file, data.get('language'));
    out.innerHTML = '<div class="card"><textarea aria-label="Transcript"></textarea><div class="row"><button data-a="copy">Copy</button><button data-a="txt">TXT</button><button data-a="docx">DOCX</button><button data-a="pdf">PDF</button></div></div>';
    const area = out.querySelector('textarea'); area.value = text;
    out.querySelectorAll('button').forEach(b => b.onclick = async () => {
      const a = b.dataset.a;
      if (a === 'copy') { area.select(); document.execCommand('copy'); b.textContent = 'Copied'; }
      else download(await textFile(area.value, a), 'transcript.' + a);
    });
  });
const getFiles = async () => (await fetch('/api/files')).json();
const cards = list => list.length ? `<div class="grid">${list.map(f => `<a class="card" href="#file/${f.id}">${esc(f.name)}<br><small>${f.ext.toUpperCase()}, ${size(f.size)}, ${new Date(f.date).toLocaleDateString()}</small></a>`).join('')}</div>` : '<p>No files yet.</p>';
const pages = {
  async home() {
    app.innerHTML = `<section class="hero"><div><h1>Every file, in the format you need</h1><p>Convert, transcribe and share. No account needed.</p><div class="row actions"><a class="button ghost" href="#transcribe">Video to text</a><a class="button ghost" href="#explore">Explore files</a></div></div><div id="tool"></div></section>
      <h2>Supported formats</h2><div class="chips">${Object.keys(TARGETS).map(t => `<span>${t.toUpperCase()}</span>`).join('')}</div><h2>Recently shared</h2><div id="recent"></div>`;
    converter($('#tool'));
    const list = await getFiles(); if ($('#recent')) $('#recent').innerHTML = cards(list.slice(0, 6));
  },
  convert() { app.innerHTML = '<h1>File converter</h1><div id="tool"></div>'; converter($('#tool')); },
  transcribe() { app.innerHTML = '<h1>Video and audio to text</h1><p>Runs on your device. The first use downloads the speech model.</p><div id="tool"></div>'; transcriber($('#tool')); },
  explore() {
    app.innerHTML = `<h1>Explore files</h1><p>Everything shared here is public.</p><div id="tool"></div><div class="row"><input id="q" type="search" placeholder="Search by name" aria-label="Search by name"><select id="cat" aria-label="Category"><option value="">All categories</option>${['Documents','Images','Videos','Audio','Spreadsheets'].map(c => `<option>${c}</option>`).join('')}</select></div><div id="list"></div>`;
    let all = [];
    const show = () => { if ($('#list')) $('#list').innerHTML = cards(all.filter(f => f.name.toLowerCase().includes($('#q').value.toLowerCase()) && (!$('#cat').value || f.cat === $('#cat').value))); };
    const load = async () => { all = await getFiles(); show(); };
    tool($('#tool'), '<label><input type="checkbox" required> Anyone can download this file</label>', 'Share publicly', null, async file => {
      const r = await fetch('/api/files?name=' + encodeURIComponent(file.name), { method:'POST', body: file });
      if (!r.ok) throw Error((await r.json()).error);
      await load();
    });
    $('#q').oninput = show; $('#cat').onchange = show; load();
  },
  async file(id) {
    const r = await fetch('/api/files/' + encodeURIComponent(id));
    if (!r.ok) { app.innerHTML = '<h1>File not found</h1>'; return; }
    const f = await r.json(), src = `/api/files/${f.id}/preview`;
    const view = f.cat === 'Images' && f.ext !== 'svg' ? `<img class="preview" src="${src}" alt="">` : f.cat === 'Audio' ? `<audio controls src="${src}"></audio>` : f.cat === 'Videos' ? `<video class="preview" controls src="${src}"></video>` : f.ext === 'pdf' ? `<iframe class="preview" src="${src}" title="Preview"></iframe>` : '<p>No preview for this format.</p>';
    app.innerHTML = `<h1>File details</h1><div class="card"><h2>${esc(f.name)}</h2><p>${f.cat}, ${size(f.size)}, ${new Date(f.date).toLocaleString()}</p>${view}<div class="row"><a class="button" href="/api/files/${f.id}/download">Download</a><button id="report">Report</button></div></div>`;
    $('#report').onclick = async e => { const b = e.target; await fetch(`/api/files/${f.id}/report`, { method:'POST' }); b.textContent = 'Reported'; b.disabled = true; };
  }
};
const info = {
  about: ['About', 'FileForge converts files, turns speech into text and shares files, with no account.'],
  privacy: ['Privacy Policy', 'Conversion and transcription happen in your browser. Files you share are stored on the server and are public.'],
  terms: ['Terms of Service', 'Share only files you have the right to share. Nothing harmful or private.'],
  contact: ['Contact', 'Add your contact email here.']
};
function route() {
  const [page, id] = (location.hash.slice(1) || 'home').split('/');
  if (info[page]) app.innerHTML = `<h1>${info[page][0]}</h1><p>${info[page][1]}</p>`;
  else (pages[page] || pages.home)(id);
}
addEventListener('hashchange', route);
route();
