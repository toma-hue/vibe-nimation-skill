// Adapted from the faceless-videos skill's capture tool (free to use, remix and share).
// Frame-exact capture through headless Chrome (no npm deps; Node 22+).
//   node tools/capture.mjs sheet  review/x.jpg "8.7,9.2,10.1" [cols=4] [scale=0.25]   contact sheet
//   node tools/capture.mjs scenes review/x.jpg "V01,V02" [perScene=4] [scale=0.25]      sheet of N frames per scene
//   node tools/capture.mjs frames review/dir "8.7,9.2"                                   full-res JPEGs
//   node tools/capture.mjs eval   'OP.duration()'                                       evaluate in the page, print JSON
//   node tools/capture.mjs meta                                                         data/meta.json + data/cues.json
//   node tools/capture.mjs check  [ids]                                                  render every scene's frames, report errors + ms/frame
//   node tools/capture.mjs video  renders/out.mp4 <start> <end> [workers=4] [--audio] [--draft]
import { spawn } from 'node:child_process';
import http from 'node:http';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const CHROME = process.env.CHROME || ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', 'C:/Program Files/Microsoft/Edge/Application/msedge.exe',
  '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome', '/Applications/Chromium.app/Contents/MacOS/Chromium', '/Applications/Microsoft Edge.app/Contents/MacOS/Microsoft Edge',
  '/usr/bin/google-chrome', '/usr/bin/google-chrome-stable', '/usr/bin/chromium', '/usr/bin/chromium-browser', '/snap/bin/chromium', '/opt/pw-browsers/chromium'].find((p) => fs.existsSync(p))
  || '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome';
const FPS = 30;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));
const args = process.argv.slice(2);
const flags = new Set(args.filter((a) => a.startsWith('--')));
const [mode, ...rest] = args.filter((a) => !a.startsWith('--'));

// ---------- static server ----------
const MIME = { '.woff': 'font/woff', '.webp': 'image/webp', '.html': 'text/html', '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.woff2': 'font/woff2', '.ttf': 'font/ttf', '.mp3': 'audio/mpeg', '.wav': 'audio/wav', '.png': 'image/png', '.jpg': 'image/jpeg', '.css': 'text/css' };
function serve() {
  return new Promise((res) => {
    const srv = http.createServer((req, r) => {
      const u = decodeURIComponent(req.url.split('?')[0]);
      const f = path.join(ROOT, u === '/' ? 'index.html' : u);
      if (!f.startsWith(ROOT) || !fs.existsSync(f) || fs.statSync(f).isDirectory()) { r.writeHead(404); r.end(); return; }
      r.writeHead(200, { 'Content-Type': MIME[path.extname(f)] || 'application/octet-stream', 'Cache-Control': 'no-store' });
      fs.createReadStream(f).pipe(r);
    });
    srv.listen(0, '127.0.0.1', () => res(srv));
  });
}

// ---------- chrome worker ----------
async function openWorker(port) {
  const prof = fs.mkdtempSync(path.join(os.tmpdir(), 'op-chrome-'));
  const chrome = spawn(CHROME, ['--headless=new', '--no-sandbox', '--disable-background-networking', '--disable-component-update', '--remote-debugging-port=0', `--user-data-dir=${prof}`, '--no-first-run', '--no-default-browser-check',
    '--hide-scrollbars', '--window-size=1080,1920', '--ignore-gpu-blocklist', '--enable-gpu-rasterization', ...(process.platform === 'darwin' ? ['--use-angle=metal'] : []), '--autoplay-policy=no-user-gesture-required',
    '--disable-background-timer-throttling', '--disable-renderer-backgrounding', '--disable-backgrounding-occluded-windows', '--js-flags=--max-old-space-size=4096', 'about:blank'], { stdio: 'ignore' });
  let target, dbg;
  for (let i = 0; i < 150 && !dbg; i++) { try { dbg = fs.readFileSync(path.join(prof, 'DevToolsActivePort'), 'utf8').split('\n')[0].trim(); } catch { await sleep(100); } }
  for (let i = 0; i < 150; i++) {
    try { const r = await fetch(`http://127.0.0.1:${dbg}/json/new?http://127.0.0.1:${port}/index.html?capture=1`, { method: 'PUT' }); target = await r.json(); break; } catch { await sleep(150); }
  }
  if (!target) throw new Error('chrome did not start');
  const ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r) => (ws.onopen = r));
  let id = 0; const pend = new Map(); const logs = [];
  ws.onmessage = (e) => {
    const m = JSON.parse(e.data);
    if (m.id && pend.has(m.id)) { const p = pend.get(m.id); pend.delete(m.id); m.error ? p.rej(new Error(m.error.message)) : p.res(m.result); }
    else if (m.method === 'Runtime.exceptionThrown') logs.push('EXCEPTION ' + (m.params.exceptionDetails.exception?.description || m.params.exceptionDetails.text));
    else if (m.method === 'Runtime.consoleAPICalled' && ['error', 'warning'].includes(m.params.type)) logs.push(m.params.type.toUpperCase() + ' ' + m.params.args.map((a) => a.value ?? a.description).join(' '));
  };
  const send = (method, params = {}) => new Promise((res, rej) => { const i = ++id; pend.set(i, { res, rej }); ws.send(JSON.stringify({ id: i, method, params })); });
  const evalv = async (expr) => { const r = await send('Runtime.evaluate', { expression: expr, returnByValue: true, awaitPromise: true }); if (r.exceptionDetails) throw new Error(r.exceptionDetails.exception?.description || r.exceptionDetails.text); return r.result.value; };
  await send('Runtime.enable');
  for (let i = 0; i < 600; i++) {
    const st = await evalv('window.OP ? (OP.bootError ? "ERR:" + OP.bootError : OP.ready) : false').catch(() => false);
    if (st === true) break;
    if (typeof st === 'string') throw new Error('boot failed: ' + st + '\n' + logs.join('\n'));
    if (i === 599) throw new Error('boot timeout\n' + logs.join('\n'));
    await sleep(100);
  }
  try { DUR = DUR || await evalv('OP.duration()'); } catch {}
  const close = () => { try { ws.close(); } catch {} chrome.kill('SIGKILL'); setTimeout(() => { try { fs.rmSync(prof, { recursive: true, force: true }); } catch {} }, 500); };
  return { evalv, logs, close };
}
const jpg = (d) => Buffer.from(d.slice(d.indexOf(',') + 1), 'base64');

// ---------- modes ----------
const srv = await serve(); const port = srv.address().port;
let exit = 0;
let DUR = 0;
try {
  if (mode === 'sheet' || mode === 'scenes') {
    const [out, list, cols = '4', scale = '0.25'] = rest;
    const w = await openWorker(port);
    let times;
    if (mode === 'sheet') times = list.split(',').map(Number);
    else {
      const per = parseInt(cols || '4', 10);
      const sc = await w.evalv('OP.scenes()');
      const ids = list === 'all' ? sc.map((s) => s.id) : list.split(',');
      times = [];
      for (const id of ids) { const s = sc.find((x) => x.id === id); if (!s) { console.error('no scene', id); continue; } const next = sc[s.i + 1]?.start ?? DUR; for (let k = 0; k < per; k++) times.push(+(s.start + (next - s.start) * (k + 0.5) / per).toFixed(3)); }
    }
    const c = mode === 'scenes' ? Math.max(parseInt(cols, 10), 4) : parseInt(cols, 10);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, jpg(await w.evalv(`OP.sheet(${JSON.stringify(times)}, ${c}, ${parseFloat(scale)})`)));
    console.log(out, times.length, 'frames');
    const errs = await w.evalv('OP.errors()'); if (errs.length) { console.log('SCENE ERRORS:'); errs.forEach((e) => console.log(' ', e.id, e.msg)); }
    if (w.logs.length) console.log('PAGE LOGS:\n ' + [...new Set(w.logs)].slice(0, 20).join('\n '));
    w.close();
  } else if (mode === 'panels') {
    // node tools/capture.mjs panels review/x.jpg "1.2,3.4" [cols=2] [scale=0.5]   — illustration only, bigger
    const [out, list, cols = '2', scale = '0.5'] = rest;
    const w = await openWorker(port);
    fs.mkdirSync(path.dirname(out), { recursive: true });
    fs.writeFileSync(out, jpg(await w.evalv(`OP.panels(${JSON.stringify(list.split(',').map(Number))}, ${parseInt(cols, 10)}, ${parseFloat(scale)})`)));
    console.log(out);
    const errs = await w.evalv('OP.errors()'); if (errs.length) { console.log('SCENE ERRORS:'); errs.forEach((e) => console.log(' ', e.id, e.msg, '\n', (e.stack || '').split('\n').slice(0, 3).join('\n'))); }
    if (w.logs.length) console.log('PAGE LOGS:\n ' + [...new Set(w.logs)].slice(0, 20).join('\n '));
    w.close();
  } else if (mode === 'eval') {
    const w = await openWorker(port);
    console.log(JSON.stringify(await w.evalv(rest[0]), null, 1));
    if (w.logs.length) console.log('PAGE LOGS:\n ' + [...new Set(w.logs)].slice(0, 20).join('\n '));
    w.close();
  } else if (mode === 'meta') {
    // data/meta.json {duration, music, cues} + data/cues.json — read by scripts/music.py and scripts/mix.py
    const w = await openWorker(port);
    const meta = { duration: await w.evalv('OP.duration()'), music: await w.evalv('OP.music()'), cues: await w.evalv('OP.cues()'), shots: await w.evalv('OP.scenes()') };
    fs.mkdirSync(path.join(ROOT, 'data'), { recursive: true });
    fs.writeFileSync(path.join(ROOT, 'data/meta.json'), JSON.stringify(meta, null, 1));
    fs.writeFileSync(path.join(ROOT, 'data/cues.json'), JSON.stringify(meta.cues, null, 1));
    console.log('data/meta.json', meta.duration.toFixed(2) + 's', meta.shots.length, 'shots', meta.cues.length, 'cues');
    const errs = await w.evalv('OP.errors()'); if (errs.length) { errs.forEach((e) => console.log('ERR', e.id, e.msg)); exit = 2; }
    if (w.logs.length) console.log('PAGE LOGS:\n ' + [...new Set(w.logs)].slice(0, 20).join('\n '));
    w.close();
  } else if (mode === 'cues') {
    const w = await openWorker(port);
    const cues = await w.evalv('OP.cues()');
    fs.writeFileSync(rest[0] || 'data/cues.json', JSON.stringify(cues, null, 1));
    console.log(rest[0] || 'data/cues.json', cues.length, 'cues');
    w.close();
  } else if (mode === 'frames') {
    const [dir, list] = rest; fs.mkdirSync(dir, { recursive: true });
    const w = await openWorker(port);
    for (const t of list.split(',').map(Number)) { const f = path.join(dir, `f_${t.toFixed(2)}.jpg`); fs.writeFileSync(f, jpg(await w.evalv(`OP.frame(${Math.round(t * FPS)}, 0.92)`))); console.log(f); }
    const errs = await w.evalv('OP.errors()'); if (errs.length) errs.forEach((e) => console.log('ERR', e.id, e.msg));
    w.close();
  } else if (mode === 'check') {
    const w = await openWorker(port);
    const sc = await w.evalv('OP.scenes()');
    const ids = rest[0] ? rest[0].split(',') : sc.map((s) => s.id);
    let framing = 0;
    for (const id of ids) {
      const s = sc.find((x) => x.id === id); if (!s) continue;
      const next = sc[s.i + 1]?.start ?? DUR, f0 = Math.ceil(s.start * FPS), f1 = Math.floor(next * FPS) - 1;
      const step = Math.max(1, Math.floor((f1 - f0) / 6)); let tot = 0, n = 0, max = 0;
      for (let f = f0; f <= f1; f += step) { const ms = await w.evalv(`OP.bench(${f})`); tot += ms; n++; max = Math.max(max, ms); }
      console.log(`${id.padEnd(4)} ${s.start.toFixed(2)}-${next.toFixed(2)}  avg ${(tot / n).toFixed(0)}ms  max ${max.toFixed(0)}ms  ${s.tech}`);
      // framing: characters / marked props off the 9:16 frame or under the caption band, faces under the captions
      const fstep = Math.max(1, Math.floor((f1 - f0) / 8)), warn = new Map();
      const vis = (b, W, H) => { const w = Math.max(0, Math.min(b[2], W) - Math.max(b[0], 0)), h = Math.max(0, Math.min(b[3], H) - Math.max(b[1], 0)); return (w * h) / Math.max(1, (b[2] - b[0]) * (b[3] - b[1])); };
      const ov = (a, b) => { const w = Math.max(0, Math.min(a[2], b[2]) - Math.max(a[0], b[0])), h = Math.max(0, Math.min(a[3], b[3]) - Math.max(a[1], b[1])); return (w * h) / Math.max(1, (a[2] - a[0]) * (a[3] - a[1])); };
      let samples = 0;
      for (let f = f0; f <= f1; f += fstep) {
        const P = await w.evalv(`OP.probe(${f})`); samples++;
        for (const it of P.items) {
          if ((s.allowOff || []).includes(it.name)) continue;
          const add = (k) => { const e = warn.get(k) || { n: 0, t: f / FPS }; e.n++; warn.set(k, e); };
          const v = vis(it.box, P.W, P.H);
          if (it.kind === 'character') {
            const fv = vis(it.face, P.W, P.H);
            if (v === 0) add(`off-frame: ${it.name}`);
            else if (fv < 0.75) add(`face cut by the frame edge: ${it.name}`);
            if (P.cap && fv > 0 && ov(it.face, P.cap) > 0.2) add(`face under the captions: ${it.name}`);
          } else {
            if (v < 0.5) add(`off-frame: ${it.name} (${Math.round(v * 100)}% visible)`);
            if (P.cap && ov(it.box, P.cap) > 0.5) add(`under the caption band: ${it.name}`);
          }
        }
      }
      for (const [k, e] of warn) { console.log(`  ⚠ ${k}  (${e.n}/${samples} samples, first at ${e.t.toFixed(2)}s)`); framing++; }
    }
    if (framing) console.log(`FRAMING WARNINGS: ${framing} — fix them (shot helpers closeUp/medium/wide, focus(), captions:{y}) or list deliberate exits in the shot's allowOff: [names]`);
    else console.log('framing ok: no character, face or marked prop off-frame or under the captions');
    // opening: a cold open — the picture from frame 0 and the first word right away (the agent fixes it, then re-checks)
    if (!rest[0] || ids.includes(sc[0].id)) {
      const l0 = await w.evalv('OP.luma(0)'), l1 = await w.evalv(`OP.luma(${Math.round(FPS * 1.2)})`);
      let w0 = null; try { w0 = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/words.json'), 'utf8'))[0]?.s ?? null; } catch {}
      const op = [];
      if (l0 < 18 || l0 < l1 * 0.45) op.push(`frame 0 is dark (brightness ${l0.toFixed(0)} vs ${l1.toFixed(0)} at 1.2 s): S01 must open on the full picture — no fade, black or bars coming in`);
      if (w0 != null && w0 > 0.15) op.push(`the first word starts at ${w0.toFixed(2)} s: re-run vn.py voice (no lead-in) and cut S01 on line 0`);
      // winning opener: frame 0 is a close-up on a main character's face (no wide establishing shot first)
      const faceH = async (f) => Math.max(0, ...(await w.evalv(`OP.probe(${f})`)).items.filter((x) => x.kind === 'character').map((x) => x.face[3] - x.face[1]));
      const fh0 = await faceH(0), fh1 = await faceH(Math.round(FPS * 0.5));
      if (Math.max(fh0, fh1) < 300) op.push(`frame 0 is not a face close-up (largest face ${Math.round(Math.max(fh0, fh1))} px, close-up ≥ 300): S01 must be closeUp / extremeCloseUp on a main character — no wide or medium opening`);
      // the title's action is explained FIRST: script.json "title" (= the plan / post title) and line 0 says that action
      // and why, ending early; "show" = the character or mark() name of what the title is about, on screen by 3 s
      let sj = {}; try { sj = JSON.parse(fs.readFileSync(path.join(ROOT, 'script.json'), 'utf8')); } catch {}
      const norm = (x) => String(x).toLowerCase().replace(/[’']s\b/g, '').replace(/[^a-z0-9]/g, '');
      const STOP = new Set('a an the and or but of to in on at by for with from into is are was were be been it its this that these those he she they his her their him them who what why how when where not no never just all one out up so as do does did has have had i you we me my your our'.split(' '));
      const line0 = sj.lines?.[0]?.text || '';
      if (!sj.title) op.push('script.json has no "title": put the planned title there (the same as post.json) — line 0 must explain its action first');
      else {
        const tw = [...new Set(sj.title.split(/\s+/).map(norm).filter((x) => x && !STOP.has(x)))];
        const lw = line0.split(/\s+/).map(norm).filter(Boolean);
        const same = (x, y) => x === y || (x.length >= 4 && y.length >= 4 && x.slice(0, 4) === y.slice(0, 4));
        const got = tw.filter((x) => lw.some((y) => same(x, y)));
        if (tw.length && got.length < (tw.length >= 4 ? 2 : 1))
          op.push(`line 0 does not explain the title's action — title "${sj.title}", line 0 "${line0}": the first sentence says what the title says happens (its words: ${tw.join(', ')}) and why; everything else comes after`);
        let ws = []; try { ws = JSON.parse(fs.readFileSync(path.join(ROOT, 'data/words.json'), 'utf8')); } catch {}
        const e0 = Math.max(0, ...ws.filter((x) => x.line === 0).map((x) => x.e));
        if (e0 > 4.5) op.push(`line 0 (the title's action) ends at ${e0.toFixed(2)} s: say it in a shorter first sentence, done by ~4 s`);
      }
      if (sj.show) {
        const want = norm(sj.show); let seen = null;
        const shown = (b, W, H) => { const a = Math.max(0, Math.min(b[2], W) - Math.max(b[0], 0)) * Math.max(0, Math.min(b[3], H) - Math.max(b[1], 0)); return a / Math.max(1, (b[2] - b[0]) * (b[3] - b[1])); };
        for (let f = 0; f <= Math.round(FPS * 3) && seen == null; f += Math.round(FPS / 4)) {
          const P = await w.evalv(`OP.probe(${f})`);
          if (P.items.some((it) => norm(it.name).includes(want) && shown(it.box, P.W, P.H) > 0.15)) seen = f / FPS;
        }
        if (seen == null) op.push(`"${sj.show}" (what the title is about) is not on screen in the first 3 s: show it, or a glimpse of it (silhouette, reflection, insert), by 3.0 s — a prop needs mark(c, '${sj.show}', …)`);
      }
      if (op.length) { console.log('OPENING (fix it yourself before showing anything):'); op.forEach((x) => console.log('  ⚠ ' + x)); }
      else console.log(`opening ok: face close-up on frame 0, first word at ${(w0 ?? 0).toFixed(2)} s, line 0 explains the title — re-read: "${sj.title}" → "${line0}"`);
    }
    const errs = await w.evalv('OP.errors()'); if (errs.length) { console.log('SCENE ERRORS:'); errs.forEach((e) => console.log(' ', e.id, e.msg, '\n', (e.stack || '').split('\n').slice(0, 4).join('\n'))); exit = 2; }
    if (w.logs.length) console.log('PAGE LOGS:\n ' + [...new Set(w.logs)].slice(0, 30).join('\n '));
    w.close();
  } else if (mode === 'video') {
    const [out, a = '0', b = '-1', nw = '4'] = rest;
    if (b === '-1') { const w0 = await openWorker(port); DUR = await w0.evalv('OP.duration()'); w0.close(); }
    const f0 = Math.round(parseFloat(a) * FPS), f1 = Math.round((b === '-1' ? DUR : parseFloat(b)) * FPS), N = parseInt(nw, 10);
    const draft = flags.has('--draft');
    fs.mkdirSync(path.dirname(path.resolve(out)), { recursive: true });
    const tmp = fs.mkdtempSync(path.join(path.dirname(path.resolve(out)), '.chunks-'));
    const per = Math.ceil((f1 - f0) / N), t0 = Date.now();
    let done = 0;
    await Promise.all(Array.from({ length: N }, async (_, k) => {
      const s = f0 + k * per, e = Math.min(f1, s + per); if (s >= e) return;
      const w = await openWorker(port);
      const seg = path.join(tmp, `c${String(k).padStart(3, '0')}.mp4`);
      const vf = draft ? 'scale=trunc(iw/4)*2:trunc(ih/4)*2,format=yuv420p' : 'format=yuv420p';  // draft = half size, any aspect
      const ff = spawn('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'image2pipe', '-framerate', String(FPS), '-c:v', 'mjpeg', '-i', '-', '-vf', vf, '-c:v', 'libx264', '-preset', draft ? 'veryfast' : 'medium', '-crf', draft ? '23' : '15', '-g', '30', '-bf', '0', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-colorspace', 'bt709', '-r', String(FPS), seg], { stdio: ['pipe', 'inherit', 'inherit'] });
      for (let f = s; f < e; f++) {
        const buf = jpg(await w.evalv(`OP.frame(${f}, ${draft ? 0.8 : 0.95})`));
        if (!ff.stdin.write(buf)) await new Promise((r) => ff.stdin.once('drain', r));
        done++;
        if (done % 150 === 0) console.log(`  ${done}/${f1 - f0} frames · ${((Date.now() - t0) / 1000).toFixed(0)}s`);
      }
      ff.stdin.end(); await new Promise((r) => ff.on('close', r));
      const errs = await w.evalv('OP.errors()'); if (errs.length) errs.forEach((x) => console.log('ERR', x.id, x.msg));
      w.close();
    }));
    const listF = path.join(tmp, 'list.txt');
    fs.writeFileSync(listF, fs.readdirSync(tmp).filter((f) => f.endsWith('.mp4')).sort().map((f) => `file '${path.join(tmp, f)}'`).join('\n'));
    const silent = flags.has('--audio') ? path.join(tmp, 'silent.mp4') : out;
    await run('ffmpeg', ['-y', '-loglevel', 'error', '-f', 'concat', '-safe', '0', '-i', listF, '-c', 'copy', '-movflags', '+faststart', silent]);
    if (flags.has('--audio')) {
      const audio = process.env.AUDIO || path.join(ROOT, 'data/mix.wav');
      await run('ffmpeg', ['-y', '-loglevel', 'error', '-i', silent, '-ss', String(f0 / FPS), '-t', String((f1 - f0) / FPS), '-i', audio, '-map', '0:v', '-map', '1:a', '-c:v', 'copy', '-c:a', 'aac', '-b:a', '320k', '-shortest', '-movflags', '+faststart', out]);
    }
    fs.rmSync(tmp, { recursive: true, force: true });
    console.log(out, `${f1 - f0} frames in ${((Date.now() - t0) / 1000).toFixed(1)}s`);
  } else {
    console.log('usage: sheet|scenes|frames|check|video (see header)');
  }
} catch (e) { console.error('ERROR', e.message); exit = 1; }
srv.close();
setTimeout(() => process.exit(exit), 600);

function run(cmd, a) { return new Promise((res, rej) => { const p = spawn(cmd, a, { stdio: 'inherit' }); p.on('close', (c) => (c === 0 ? res() : rej(new Error(cmd + ' exited ' + c)))); }); }
