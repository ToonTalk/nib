// Makes the 30-second film of Nib: demo.mp4, its captions demo.vtt and its still picture demo-poster.jpg.
//
//   node tools/make-demo-video.mjs ask     what the page sends its helper for the next drawing that has no recorded
//                                          answer yet: the words (ask-N.txt) and the picture (ask-N.png), in the work folder
//   node tools/make-demo-video.mjs film    films the real page in a Chrome nobody sees
//   node tools/make-demo-video.mjs voice   makes the narration with OpenAI (needs OPENAI_API_KEY)
//   node tools/make-demo-video.mjs mix     puts the picture, the page's own sounds and the narration together
//   node tools/make-demo-video.mjs         film, voice and mix, in that order
//
// What is real in the film and what is not. The picture is the real page (index.html), in real time. The drawings
// are made with pointer events, as a mouse makes them; the pencil is only there to show where the pointer is. The page
// runs as it does on claude.ai, where Nib's helper is Claude. A Chrome nobody sees cannot reach Claude, so Claude's
// answers were recorded beforehand, in tools/demo-scenes.json: each one is what Claude wrote, word for word, when it
// was given the words and the picture the page made for that drawing ("ask" writes those out), with one line added
// that asks for a short scene (FILM_NOTE below; the page itself never sends that line, and its scenes run longer).
// The Claude that was asked was Claude Sonnet, from Claude Code and not through claude.ai. Three answers were asked
// for each drawing and one was chosen. In the film a stand-in for claude.ai hands each recorded answer back after a
// short wait (shorter than Claude really takes). Everything after that, checking the scene and acting it out, is the
// page itself. The second drawing is begun while Nib is still busy with the first, which the page allows. The film
// opens on the whole page and then moves in on the part where things happen; the closing words at the bottom are the
// film's, not the page's. The page's own sounds are recorded from the page. The narrator is one of OpenAI's voices.
//
//   node tools/make-demo-video.mjs takes a.txt b.txt   how long the next drawing's scene takes with each answer
//
// Needs Node 22 or later, Chrome or Edge, and ffmpeg (on the PATH, or its path in FFMPEG).
// Working files go in DEMO_WORK, or a folder in the system's temporary folder.
import { spawn, spawnSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { writeFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { dirname, extname, join, normalize } from 'node:path';
import { fileURLToPath } from 'node:url';

const root = normalize(join(dirname(fileURLToPath(import.meta.url)), '..'));
const work = process.env.DEMO_WORK || join(tmpdir(), 'nib-demo');
const ffmpeg = process.env.FFMPEG || 'ffmpeg';
const out = join(root, 'demo.mp4');
const scenesFile = process.env.DEMO_SCENES || join(root, 'tools', 'demo-scenes.json');
// A scene of the usual length takes 10 to 17 seconds, too long for two drawings in a 30-second film.
// So when Claude was asked for the film's scenes, this one line was added to the page's own words.
const FILM_NOTE = '\n\nOne more thing, for this scene only: it is for a 30-second film, so keep it short and quick. 5 or 6 steps, and none of the slow ones (no sleep, wait, dance or lift).';
const sleep = ms => new Promise(ok => setTimeout(ok, ms));
mkdirSync(join(work, 'voice'), { recursive: true });

// ---- the story: what is drawn, and where. Sizes are in Nib-heights; the page works out the rest when it is drawn.
const DRAWINGS = [
  { shape: 'apple', x: 705, at: 1.9 },     // on the ground near the middle of the page (x in page measures), begun as he walks in
  { shape: 'cloud', up: 3.75, at: 13.6 },  // in the air, right over his head, begun while he finishes the apple
];
const PLAN = {
  speed: 6,          // how fast the pencil draws, in Nib-heights a second
  lift: 0.22,        // the pause between two strokes of one drawing
  between: 0.3,      // for a drawing with no `at`: the pause after the scene before it
  delay: 400,        // how long the stand-in for Claude waits before it hands back the recorded answer, in ms
  tail: 1.2,         // seconds filmed after the last scene
  titleAt: 26.4,     // when the closing words come up
  stop: 30.8,        // when filming stops
};
// The page is filmed 1280 by 720 at one and a half picture dots to the page's one (at two, Chrome with no graphics
// card manages only 30 pictures a second), so the camera can move in without much blur.
// The film opens on the whole page, then moves in on the part where things happen (page measures, top left corner).
const DOTS = 1.5, CAMERA = { from: 1.5, to: 2.9, zoom: 4 / 3, x: 160, y: 146 };
const LENGTH = 30.5;

// ---- the words. `at` is when each line starts; `on` ties a line to something that happened in the film
// (the start of a line in the film's log), `plus` seconds after it. `show` is how a line is written in the
// captions, where that differs from how it is said.
const VOICE = { voice: 'fable', instructions: 'A warm, friendly storyteller narrating a short video about a playful drawing toy for children. Natural and clear, with a smile in the voice. A lively, natural pace with no long pauses: this is a short demo.' };
const LINES = [
  { id: 'n1', at: 0.25, text: 'This is Nib. He lives on a sheet of paper.' },
  { id: 'n2', at: 4.4, on: 'pen up: drawing 1', plus: 0.3, text: 'An AI looks at each drawing and writes him a little scene.' },
  { id: 'n3', at: 10.2, on: 'say: Nib: Ooh', plus: 1.6, text: 'Then Nib acts it out.' },
  { id: 'n4', at: 13.9, on: 'pen down: drawing 2', plus: 0, text: 'Every drawing gets a scene of its own.' },
  { id: 'n5', at: 22.85, on: 'say: Nib: Free hat', plus: 2.3, text: 'Some hats are better than others.' },
  { id: 'n6', at: 26.65, on: 'title', plus: 0.25, text: 'What will you draw for him?' },
];

const run = (args, opts = {}) => {
  const r = spawnSync(ffmpeg, args, { encoding: 'utf8', maxBuffer: 1 << 26, ...opts });
  if (r.error) { console.log('Could not run ffmpeg (' + ffmpeg + '): ' + r.error.message); process.exit(1); }
  return r;
};
const seconds = file => {                     // how long a sound file lasts
  const m = /Duration: (\d+):(\d+):([\d.]+)/.exec(run(['-hide_banner', '-i', file]).stderr);
  return m ? +m[1] * 3600 + +m[2] * 60 + +m[3] : 0;
};
const scenes = () => (existsSync(scenesFile) ? JSON.parse(readFileSync(scenesFile, 'utf8')) : []);
const voiceFile = l => join(work, 'voice', l.id + '-' + createHash('sha1').update(JSON.stringify([l.text, VOICE])).digest('hex').slice(0, 10) + '.wav');
const trimmed = l => voiceFile(l).replace(/\.wav$/, '.cut.wav');
const CUT = 'silenceremove=start_periods=1:start_threshold=-45dB:start_silence=0.03';

function setTimes() {                         // tie the lines that have `on` to what happened in the film
  const file = join(work, 'film.json');
  if (!existsSync(file)) return;
  const log = JSON.parse(readFileSync(file, 'utf8')).log;
  for (const l of LINES) if (l.on) { const hit = log.find(([, what]) => what.startsWith(l.on)); if (hit) l.at = +(hit[0] + (l.plus || 0)).toFixed(2); else console.log('Nothing in the film starts with "' + l.on + '" (line ' + l.id + ').'); }
}

// =============================================================== in the page
// This runs inside the page before its own script: the stand-in for claude.ai, a tap on the loudspeaker so that
// the page's sounds are recorded, the pencil that shows where the pointer is, and the hand that draws.
function filmStage(opts) {
  try { localStorage.setItem('nib.settings.v1', JSON.stringify({ helper: 'here', tier: 'default', models: {}, sound: true, voice: false, remember: false })); } catch (e) { /* the page then asks first */ }
  const F = window.__film = { asks: [], replies: opts.replies, delay: opts.delay, log: [], t0: performance.now(), wall: 0, rolling: false, go: false };
  // The page's clock runs on animation frames. They are held back until the film starts, so the film opens
  // with Nib's own entrance: he walks in, waves and says hello, as he does for anyone who opens the page.
  const realRaf = window.requestAnimationFrame.bind(window), held = [];
  window.requestAnimationFrame = cb => (F.go ? realRaf(cb) : (held.push(cb), 0));
  F.release = () => { F.go = true; for (const cb of held.splice(0)) realRaf(cb); };
  const log = what => F.log.push([+((performance.now() - F.t0) / 1000).toFixed(3), what]);

  // ---- the stand-in for claude.ai: it keeps what the page asks, and hands back the recorded answer
  const sample = async (input, o = {}) => {
    if (/"ok"\s*:\s*true/.test(String(input))) return { text: '{"ok":true}', truncated: false };
    const i = F.asks.length, ask = { prompt: String(input), pic: '', tier: o.modelTier };
    F.asks.push(ask);
    log('asked: drawing ' + (i + 1));
    if (o.images && o.images[0]) ask.pic = await new Promise(ok => { const r = new FileReader(); r.onload = () => ok(r.result); r.readAsDataURL(o.images[0]); });
    await new Promise(ok => setTimeout(ok, F.delay));
    log('answered: drawing ' + (i + 1));
    return { text: F.replies[i] || '(No answer was recorded for this drawing.)', truncated: false };
  };
  sample.limits = async () => ({ images: true });
  window.claude = { use: async name => (name === 'sample' ? sample : null) };

  // ---- the page's sounds, recorded
  const taps = new WeakMap(), connect = AudioNode.prototype.connect;
  AudioNode.prototype.connect = function (to, ...rest) {
    if (to instanceof AudioDestinationNode) {
      let tap = taps.get(this.context);
      if (!tap) {
        tap = this.context.createMediaStreamDestination();
        taps.set(this.context, tap);
        const rec = new MediaRecorder(tap.stream, { mimeType: 'audio/webm;codecs=opus', audioBitsPerSecond: 192000 }), parts = [];
        rec.ondataavailable = e => parts.push(e.data);
        rec.onstart = () => { window.__recStart = Date.now(); };
        rec.start(200);
        window.__recStop = () => new Promise(ok => {
          rec.onstop = async () => {
            const bytes = new Uint8Array(await new Blob(parts).arrayBuffer());
            let s = '';
            for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
            ok(btoa(s));
          };
          rec.stop();
        });
      }
      connect.call(this, tap, ...rest);
    }
    return connect.call(this, to, ...rest);
  };

  // ---- the pencil, and a veil. Chrome's film of a page drops a quarter of a second of pictures whenever the part
  // of the page that changes gets bigger or smaller. The veil, too faint to see, changes all over on every frame.
  let pencil = null, veil = null, card = null, flip = false, lastRaf = 0;
  const dress = () => {
    veil = document.createElement('div');
    veil.style.cssText = 'position:fixed;inset:0;pointer-events:none;background:rgb(0 0 0 / .004);z-index:2147483646';
    pencil = document.createElement('div');
    pencil.style.cssText = 'position:fixed;left:0;top:0;width:58px;height:58px;pointer-events:none;z-index:2147483647;opacity:0;transition:opacity .3s';
    pencil.innerHTML = '<svg width="58" height="58" viewBox="0 0 44 44" style="overflow:visible"><polygon points="2,42 5.89,33.16 34.88,4.17 37.7,1.35 42.65,6.3 39.83,9.12 10.84,38.11" transform="translate(1.6 2.6)" fill="#191a3c" opacity=".2"/>' +   // its shadow on the paper
      '<polygon points="10.84,38.11 39.83,9.12 34.88,4.17 5.89,33.16" fill="#f2b632" stroke="#191a3c" stroke-width="1.3" stroke-linejoin="round"/>' +
      '<polygon points="2,42 10.84,38.11 5.89,33.16" fill="#f3dcb0" stroke="#191a3c" stroke-width="1.3" stroke-linejoin="round"/><polygon points="2,42 4.97,40.73 3.27,39.03" fill="#191a3c"/>' +
      '<polygon points="39.83,9.12 34.88,4.17 37.7,1.35 42.65,6.3" fill="#e9836f" stroke="#191a3c" stroke-width="1.3" stroke-linejoin="round"/></svg>';
    // the film's closing title, in the page's own hand
    card = document.createElement('div');
    card.style.cssText = 'position:fixed;left:50%;bottom:52px;transform:translateX(-50%) rotate(-1deg);pointer-events:none;z-index:2147483645;opacity:0;transition:opacity .45s;text-align:center;white-space:nowrap;' +
      'color:#232a6e;font:400 38px/1.2 var(--font-hand);background:#fffef8;border:2.5px solid #232a6e;border-radius:16px;padding:9px 30px 11px;box-shadow:0 4px 0 rgb(35 42 110 / .14)';
    card.innerHTML = 'Draw something for Nib: <span style="color:#6c73a8">toontalk.github.io/nib</span>';
    document.body.append(card, veil, pencil);
    const frame = () => {
      const n = performance.now();
      if (F.rolling && lastRaf && n - lastRaf > 60) log('stall: nothing drawn for ' + Math.round(n - lastRaf) + ' ms');
      lastRaf = n; veil.style.opacity = (flip = !flip) ? 1 : 0.5;
      realRaf(frame);
    };
    realRaf(frame);
  };
  if (document.body) dress(); else addEventListener('DOMContentLoaded', dress);
  const penAt = { x: 0, y: 0 };
  const movePencil = (x, y) => { penAt.x = x; penAt.y = y; pencil.style.transform = 'translate(' + (x - 2.6).toFixed(1) + 'px,' + (y - 55.4).toFixed(1) + 'px)'; };   // its point is at the bottom left

  // ---- the page's measures, as the page works them out
  const geo = () => {
    const cv = document.getElementById('page'), r = cv.getBoundingClientRect(), W = Math.round(r.width), H = Math.round(r.height);
    return { cv, left: r.left, top: r.top, W, H, S: Math.min(60, Math.max(30, Math.min(H * 0.088, W * 0.115))), ground: Math.round(H * 0.8) };
  };

  // ---- the drawings: lists of strokes, in Nib-heights, x to the right and y downward from where the drawing is put
  const along = (pts, step) => {                // the same line as points an even step apart
    const out = [pts[0]];
    let need = step;
    for (let i = 1; i < pts.length; i++) {
      let [ax, ay] = pts[i - 1];
      const [bx, by] = pts[i];
      let d = Math.hypot(bx - ax, by - ay);
      while (d >= need) { const k = need / d; ax += (bx - ax) * k; ay += (by - ay) * k; out.push([ax, ay]); d -= need; need = step; }
      need -= d;
    }
    out.push(pts[pts.length - 1]);
    return out;
  };
  const curve = (n, f) => Array.from({ length: n + 1 }, (_, i) => f(i / n));
  const wobble = (pts, seed) => pts.map(([x, y], i) => [x + 0.022 * Math.sin(i * 0.31 + seed) * Math.sin(i * 0.083 + seed * 2), y + 0.022 * Math.sin(i * 0.27 + seed * 3) * Math.cos(i * 0.071)]);   // a hand is never quite steady
  const near = (a, to, wide) => { const d = Math.atan2(Math.sin(a - to), Math.cos(a - to)); return Math.exp(-d * d / (wide * wide)); };
  const SHAPES = {
    apple: () => [                               // sits on the ground: the drawing is put at its foot
      curve(90, u => { const a = -Math.PI / 2 + 0.1 + u * (Math.PI * 2 + 0.12); return [0.8 * Math.cos(a), -0.74 + 0.74 * Math.sin(a) * (1 - 0.2 * near(a, -Math.PI / 2, 0.42)) * (1 - 0.05 * near(a, Math.PI / 2, 0.5))]; }),
      curve(10, u => [0.02 + 0.13 * u * u, -1.3 - 0.44 * u]),                                                     // the stalk
      [...curve(12, u => [0.13 + 0.55 * u, -1.66 - 0.2 * Math.sin(u * Math.PI) - 0.14 * u]), ...curve(12, u => [0.68 - 0.55 * u, -1.8 + 0.14 * u + 0.1 * Math.sin(u * Math.PI)])],   // a leaf
    ],
    cloud: () => {                               // put at its middle: four puffs side by side on a flat base, in one line
      const puffs = [[-1.02, 0.02, 0.44], [-0.5, -0.2, 0.5], [0.3, -0.36, 0.62], [1.02, 0.04, 0.43]], c = [0, 0.08], base = 0.44;
      return [curve(240, u => {                  // round from the bottom left, over the top, and back along the base
        const a = Math.PI * 0.75 + u * (Math.PI * 2 + 0.05), d = [Math.cos(a), Math.sin(a)];
        let r = 0;
        for (const [px, py, R] of puffs) { const ox = px - c[0], oy = py - c[1], along = d[0] * ox + d[1] * oy, disc = along * along - (ox * ox + oy * oy - R * R); if (disc >= 0) r = Math.max(r, along + Math.sqrt(disc)); }
        if (d[1] > 0) { const rb = (base - c[1]) / d[1]; r = Math.abs(c[0] + rb * d[0]) <= 1.02 ? rb : Math.min(r, rb); }   // the flat base
        return [c[0] + r * d[0], c[1] + r * d[1]];
      })];
    },
  };
  // Where a drawing goes, given where Nib is now: a list of strokes in the window's own pixels.
  const place = d => {
    const g = geo(), nx = window.NibDebug.nib.x;
    let x = nx, y = g.ground;
    if (d.x != null) x = d.x;                    // a set place on the page; with none, right where Nib is
    if (d.up) y = g.ground - d.up * g.S;
    return SHAPES[d.shape]().map((s, i) => wobble(along(s, 0.035), i * 1.7 + d.shape.length).map(([px, py]) => [g.left + x + px * g.S, g.top + y + py * g.S]));
  };
  const point = (type, [x, y], down) => geo().cv.dispatchEvent(new PointerEvent(type, { clientX: x, clientY: y, button: 0, buttons: down ? 1 : 0, pointerId: 1, pointerType: 'mouse', isPrimary: true, bubbles: true, cancelable: true }));
  const frame = () => new Promise(ok => realRaf(ok));
  const wait = async sec => { const end = performance.now() + sec * 1000; while (performance.now() < end) await frame(); };
  const idle = () => !window.NibDebug.busy && window.NibDebug.queue === 0;
  const heard = () => { for (const s of window.NibDebug.said.splice(0)) log('say: ' + s); };
  setInterval(() => { if (window.NibDebug && F.rolling) heard(); }, 50);

  // ---- the film: every drawing made at a hand's speed. A drawing with `at` is begun at that second of the film,
  // whatever Nib is doing (the page lets you draw while he is busy); one without is begun once he is free again.
  F.run = async plan => {
    F.t0 = performance.now(); F.wall = Date.now(); F.log.length = 0; F.rolling = true;
    F.release();
    const film = () => (performance.now() - F.t0) / 1000, until = async t => { while (film() < t) await frame(); };
    let scene = 0, was = false;
    const watch = setInterval(() => { const now = !!window.NibDebug.busy; if (now !== was) { was = now; if (now) scene++; log((now ? 'scene starts: drawing ' : 'scene over: drawing ') + scene); } }, 20);
    const g = geo();
    movePencil(g.left + g.W + 40, g.top + g.H * 0.45);
    for (let n = 0; n < plan.drawings.length; n++) {
      const d = plan.drawings[n];
      if (d.at != null) await until(d.at);
      else { while (!idle() || scene < n) await frame(); await wait(plan.between); }
      const strokes = place(d);
      pencil.style.opacity = 1;
      for (let s = 0; s < strokes.length; s++) {
        const pts = strokes[s], from = [penAt.x, penAt.y], to = pts[0], far = Math.hypot(to[0] - from[0], to[1] - from[1]);
        const glide = s === 0 ? Math.min(0.6, Math.max(0.3, far / 1500)) : plan.lift;      // the pencil comes over, lifted
        for (let t0 = performance.now(), u = 0; u < 1;) { await frame(); u = Math.min(1, (performance.now() - t0) / (glide * 1000)); const e = u * u * (3 - 2 * u); movePencil(from[0] + (to[0] - from[0]) * e, from[1] + (to[1] - from[1]) * e); }
        point('pointerdown', pts[0], true);
        if (s === 0) log('pen down: drawing ' + (n + 1));
        let i = 1, last = performance.now(), owed = 0;
        while (i < pts.length) {
          await frame();
          const now = performance.now();
          owed += plan.speed * g.S * (now - last) / 1000; last = now;
          while (i < pts.length && owed >= Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1])) { owed -= Math.hypot(pts[i][0] - pts[i - 1][0], pts[i][1] - pts[i - 1][1]); point('pointermove', pts[i], true); movePencil(pts[i][0], pts[i][1]); i++; }
        }
        point('pointerup', pts[pts.length - 1], false);
      }
      log('pen up: drawing ' + (n + 1));
      { const from = [penAt.x, penAt.y]; for (let t0 = performance.now(), u = 0; u < 1;) { await frame(); u = Math.min(1, (performance.now() - t0) / 400); movePencil(from[0] + 46 * u, from[1] - 34 * u); } }   // the pencil draws back
      pencil.style.opacity = 0;
    }
    const title = () => { if (card.style.opacity !== '1') { card.style.opacity = 1; log('title'); } };
    if (plan.titleAt != null) setTimeout(title, Math.max(0, (plan.titleAt - film()) * 1000));
    while (scene < plan.drawings.length || !idle()) await frame();      // the last scene plays out
    title();
    if (plan.stop != null) await until(plan.stop); else await wait(plan.tail);
    clearInterval(watch);
    heard(); log('the end'); F.rolling = false;
    return { wall: F.wall, log: F.log, asks: F.asks.length };
  };

  // ---- the same drawings with no waiting, to find out what the page asks its helper and how long each scene takes
  F.fast = async plan => {
    const lengths = [];
    F.release();
    await window.NibDebug.run(plan.start + 0.6);
    window.NibDebug.said.splice(0);
    for (let n = 0; n < plan.drawings.length; n++) {
      for (const pts of place(plan.drawings[n])) { point('pointerdown', pts[0], true); for (let i = 1; i < pts.length; i++) point('pointermove', pts[i], true); point('pointerup', pts[pts.length - 1], false); }
      let r = await window.NibDebug.run(2);
      const from = r.t, said = [...r.said];
      for (let k = 0; k < 400 && (r.busy || r.queue); k++) { await new Promise(ok => setTimeout(ok, 5)); r = await window.NibDebug.run(0.25); said.push(...r.said); }
      lengths.push({ drawing: n + 1, seconds: +(r.t - from).toFixed(2), things: r.things, said, nib: Math.round(r.x) });
    }
    return { lengths, asks: F.asks, banner: document.getElementById('banner').classList.contains('show') ? document.getElementById('bannerText').textContent : '' };
  };
  window.READY = true;
}

// =============================================================== a Chrome nobody sees, with the page in it
async function withPage(replies, delay, job) {
  const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.svg': 'image/svg+xml' };
  const server = createServer((req, res) => {
    const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
    const path = normalize(join(root, name));
    if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); res.end('not found'); return; }
    res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream' });
    res.end(readFileSync(path));
  });
  await new Promise(ok => server.listen(0, '127.0.0.1', ok));
  const url = `http://127.0.0.1:${server.address().port}/index.html`;
  const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
    'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
    '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
  if (!chrome) { console.log('Could not find Chrome or Edge.'); process.exit(1); }
  const port = 9300 + Math.floor(Math.random() * 500), profile = mkdtempSync(join(tmpdir(), 'nib-film-'));
  const proc = spawn(chrome, [`--remote-debugging-port=${port}`, `--user-data-dir=${profile}`, '--headless=new', '--no-first-run', '--no-default-browser-check',
    '--autoplay-policy=no-user-gesture-required', '--mute-audio', '--hide-scrollbars', '--window-size=1280,720',
    `--force-device-scale-factor=${DOTS}`,     // the pictures Chrome films are as big as its real screen dots, not the ones a page is told about
    '--disable-gpu',                             // with the graphics card, Chrome stops drawing for a quarter of a second whenever the scene changes shape
    'about:blank'], { stdio: 'ignore' });
  let ws;
  try {
    let page;
    for (let i = 0; i < 60 && !page; i++) { await sleep(250); try { page = (await (await fetch(`http://127.0.0.1:${port}/json/list`)).json()).find(t => t.type === 'page'); } catch {} }
    ws = new WebSocket(page.webSocketDebuggerUrl);
    await new Promise((ok, no) => { ws.onopen = ok; ws.onerror = no; });
    let next = 1;
    const waiting = new Map(), errors = [], onFrame = { fn: null };
    const send = (method, params = {}) => new Promise(ok => { const id = next++; waiting.set(id, ok); ws.send(JSON.stringify({ id, method, params })); });
    ws.onmessage = m => {
      const msg = JSON.parse(m.data);
      if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
      else if (msg.method === 'Page.screencastFrame') { send('Page.screencastFrameAck', { sessionId: msg.params.sessionId }); if (onFrame.fn) onFrame.fn(msg.params); }
      else if (msg.method === 'Runtime.exceptionThrown') errors.push(msg.params.exceptionDetails.exception?.description || msg.params.exceptionDetails.text);
    };
    const evaluate = async expression => {
      const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
      if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 600));
      return r.result?.result?.value;
    };
    await send('Page.enable'); await send('Runtime.enable');
    await send('Emulation.setDeviceMetricsOverride', { width: 1280, height: 720, deviceScaleFactor: 0, mobile: false });
    await send('Page.addScriptToEvaluateOnNewDocument', { source: `(${filmStage})(${JSON.stringify({ replies, delay })})` });
    await send('Page.navigate', { url });
    for (let i = 0; i < 100 && !(await evaluate('window.READY === true && !!window.NibDebug && document.readyState === "complete"')); i++) await sleep(100);
    await sleep(1200);
    await job({ send, evaluate, errors, onFrame });
    if (errors.length) console.log('Errors on the page:\n' + errors.join('\n'));
  } finally {
    try { ws.close(); } catch {}
    proc.kill(); server.close();
    await sleep(700);
    try { rmSync(profile, { recursive: true, force: true, maxRetries: 5, retryDelay: 300 }); } catch {}
  }
}

// =============================================================== ask
async function ask(take) {
  const have = scenes(), n = Math.min(DRAWINGS.length, have.length + 1);
  const replies = have.map(s => s.reply);
  if (take) replies[n - 1] = readFileSync(take, 'utf8');     // try out one answer for the next drawing
  await withPage(replies, 0, async ({ send, evaluate }) => {
    const r = await evaluate(`__film.fast(${JSON.stringify({ start: DRAWINGS[0].at, drawings: DRAWINGS.slice(0, n) })})`);
    if (take) { const l = r.lengths[n - 1]; console.log(`${take}: drawing ${n} takes ${l.seconds} s from the moment it is finished. Nib ends at x ${l.nib}. On the page: ${l.things.join(', ') || 'nothing'}.` + (r.banner ? ' THE PAGE SAYS: ' + r.banner : '') + (l.said.length ? '\n    ' + l.said.join('\n    ') : '')); return; }
    for (const l of r.lengths) console.log(`Drawing ${l.drawing} (${DRAWINGS[l.drawing - 1].shape}): its scene took ${l.seconds} s. On the page now: ${l.things.join(', ')}.` + (l.said.length ? '\n    ' + l.said.join('\n    ') : ''));
    if (r.banner) console.log('The page says: ' + r.banner);
    r.asks.forEach((a, i) => {
      writeFileSync(join(work, `ask-${i + 1}.txt`), a.prompt);
      writeFileSync(join(work, `ask-${i + 1}-film.txt`), a.prompt + FILM_NOTE);
      if (a.pic) writeFileSync(join(work, `ask-${i + 1}.png`), Buffer.from(a.pic.slice(a.pic.indexOf(',') + 1), 'base64'));
    });
    const shot = await send('Page.captureScreenshot', { format: 'png' });
    writeFileSync(join(work, 'look.png'), Buffer.from(shot.result.data, 'base64'));
    console.log(`${r.asks.length} asked (thinking: ${r.asks.map(a => a.tier).join(', ')}). ` + (have.length < DRAWINGS.length ? `Drawing ${n} has no recorded answer yet: its words are in ask-${n}.txt (with the film's line added, ask-${n}-film.txt) and its picture in ask-${n}.png.` : 'Every drawing has a recorded answer.') + ' The page as it ended: look.png. All in ' + work);
  });
}

// =============================================================== film
async function film() {
  const have = scenes();
  if (have.length < DRAWINGS.length) console.log(`Only ${have.length} of ${DRAWINGS.length} drawings have a recorded answer: Nib will guess at the rest.`);
  const frames = join(work, 'frames');
  rmSync(frames, { recursive: true, force: true }); mkdirSync(frames, { recursive: true });
  await withPage(have.map(s => s.reply), PLAN.delay, async ({ send, evaluate, onFrame }) => {
    const shots = [], writes = [];
    onFrame.fn = p => { const i = shots.length; shots.push({ i, ts: p.metadata.timestamp }); writes.push(writeFile(join(frames, 'f' + String(i).padStart(5, '0') + '.jpg'), Buffer.from(p.data, 'base64'))); };
    await send('Page.startScreencast', { format: 'jpeg', quality: 93, maxWidth: 1280 * DOTS, maxHeight: 720 * DOTS, everyNthFrame: 1 });
    await sleep(400);
    console.log('Filming…');
    const done = await evaluate(`__film.run(${JSON.stringify({ ...PLAN, drawings: DRAWINGS })})`);
    await sleep(300);
    await send('Page.stopScreencast');
    const recStart = await evaluate('window.__recStart || 0');
    const sound = await evaluate('window.__recStop ? window.__recStop() : ""');
    await Promise.all(writes);
    if (sound) writeFileSync(join(work, 'app.webm'), Buffer.from(sound, 'base64'));
    const length = done.log[done.log.length - 1][0];
    writeFileSync(join(work, 'film.json'), JSON.stringify({ wall: done.wall, recStart, shots, log: done.log, length }));
    const t0 = done.wall / 1000, inFilm = shots.filter(s => s.ts >= t0 && s.ts <= t0 + length);
    let gap = 0;
    for (let i = 1; i < inFilm.length; i++) gap = Math.max(gap, inFilm[i].ts - inFilm[i - 1].ts);
    let slow = 0;
    for (let i = 1; i < inFilm.length; i++) if (inFilm[i].ts - inFilm[i - 1].ts > 0.07) slow++;
    console.log(`${length.toFixed(2)} s filmed: ${inFilm.length} pictures (${(inFilm.length / length).toFixed(1)} a second; longest wait between two ${(gap * 1000).toFixed(0)} ms; ${slow} waits of more than 70 ms).`);
    console.log(sound ? `The page's sounds: ${(Buffer.from(sound, 'base64').length / 1024).toFixed(0)} KB, starting ${((recStart - done.wall) / 1000).toFixed(2)} s into the film.` : 'No sound came from the page.');
    const stalls = done.log.filter(([t, what]) => what.startsWith('stall') && t > 1);
    console.log(stalls.length ? 'The page stopped drawing ' + stalls.length + ' times after the first second.' : 'No stalls after the first second.');
    console.log('What happened, in seconds from the start:');
    for (const [t, what] of done.log) if (!what.startsWith('stall')) console.log('  ' + t.toFixed(2).padStart(6) + '  ' + what);
  });
}

// =============================================================== voice
async function voice() {
  const key = process.env.OPENAI_API_KEY;
  for (const l of LINES) {
    const file = voiceFile(l);
    if (!existsSync(file)) {
      if (!key) { console.log('Set OPENAI_API_KEY to make the narration.'); process.exit(1); }
      const r = await fetch('https://api.openai.com/v1/audio/speech', {
        method: 'POST', headers: { authorization: 'Bearer ' + key, 'content-type': 'application/json' },
        body: JSON.stringify({ model: 'gpt-4o-mini-tts', input: l.text, response_format: 'wav', ...VOICE }),
      });
      if (!r.ok) { console.log(`OpenAI said no to "${l.text}": HTTP ${r.status} ${(await r.text()).slice(0, 300)}`); process.exit(1); }
      writeFileSync(file, Buffer.from(await r.arrayBuffer()));
    }
    if (!existsSync(trimmed(l))) run(['-hide_banner', '-y', '-i', file, '-af', `${CUT},areverse,${CUT},areverse`, trimmed(l)]);   // cut the silence off both ends
  }
  timetable();
}
function timetable() {
  setTimes();
  console.log('The words (start, length, end, then the quiet before the next line):');
  let bad = false;
  LINES.forEach((l, i) => {
    const file = trimmed(l);
    if (!existsSync(file)) { console.log('  ' + l.id.padEnd(3) + '  ' + l.at.toFixed(2).padStart(5) + '  not made yet  ' + l.text); bad = true; return; }
    const len = seconds(file), end = l.at + len, gap = i + 1 < LINES.length ? LINES[i + 1].at - end : LENGTH - end;
    if (gap < 0.1) bad = true;
    console.log(`  ${l.id.padEnd(3)}  ${l.at.toFixed(2).padStart(5)}  ${len.toFixed(2)}  ${end.toFixed(2).padStart(5)}  ${gap.toFixed(2).padStart(5)}${gap < 0.1 ? '  <-- too close' : ''}  ${l.text}`);
  });
  return !bad;
}

// =============================================================== mix
function mix() {
  const f = JSON.parse(readFileSync(join(work, 'film.json'), 'utf8')), t0 = f.wall / 1000;
  // The pictures arrived when Chrome had them, not evenly. Say how long each one stays up.
  const shots = f.shots.filter(s => existsSync(join(work, 'frames', 'f' + String(s.i).padStart(5, '0') + '.jpg')));
  let first = 0;
  while (first + 1 < shots.length && shots[first + 1].ts <= t0) first++;
  const list = [];
  for (let i = first; i < shots.length && shots[i].ts < t0 + LENGTH; i++) {
    const from = Math.max(t0, shots[i].ts), to = Math.min(t0 + LENGTH, i + 1 < shots.length ? shots[i + 1].ts : t0 + LENGTH);
    list.push(`file 'frames/f${String(shots[i].i).padStart(5, '0')}.jpg'\nduration ${(to - from).toFixed(5)}`);
  }
  list.push(list[list.length - 1].split('\n')[0]);
  writeFileSync(join(work, 'frames.txt'), list.join('\n') + '\n');

  const args = ['-hide_banner', '-y', '-f', 'concat', '-safe', '0', '-i', 'frames.txt'], sounds = [];
  const add = (file, at, gain) => {
    args.push('-i', file);
    const n = sounds.length + 1, ms = Math.round(at * 1000);
    // async=1: the recording of the page has no sound stored where the page was silent; this puts the silences back
    sounds.push(`[${n}:a]aresample=48000:async=1:first_pts=0,aformat=channel_layouts=stereo,${ms >= 0 ? `adelay=${ms}:all=1` : `atrim=start=${(-at).toFixed(3)},asetpts=PTS-STARTPTS`},volume=${gain}[a${n}]`);
  };
  if (existsSync(join(work, 'app.webm')) && f.recStart) add('app.webm', (f.recStart - f.wall) / 1000, 1.6);   // the page's sounds are quiet beside a voice
  for (const l of LINES) add(trimmed(l), l.at, 1.25);
  // The camera: how far it has moved in (0 to 1, easing at both ends), by the film's clock at 30 pictures a second.
  const C = CAMERA, moved = `(st(0,clip((on/30-${C.from})/${(C.to - C.from).toFixed(3)},0,1))*ld(0)*(3-2*ld(0)))`;
  const camera = `zoompan=z='1+${(C.zoom - 1).toFixed(6)}*${moved}':x='${C.x * DOTS}*${moved}':y='${C.y * DOTS}*${moved}':d=1:s=1920x1080:fps=30`;
  const picture = `[0:v]fps=30,${camera},scale=1920:1080:flags=lanczos:in_range=pc:out_range=tv:in_color_matrix=bt601:out_color_matrix=bt709,format=yuv420p,` +
    `fade=t=in:st=0:d=0.3,fade=t=out:st=${LENGTH - 0.5}:d=0.5[v]`;
  const sound = sounds.join(';') + ';' + sounds.map((_, i) => `[a${i + 1}]`).join('') +
    `amix=inputs=${sounds.length}:normalize=0:duration=longest,volume=4.3dB,alimiter=limit=0.89,afade=t=out:st=${LENGTH - 0.7}:d=0.7,apad[a]`;
  args.push('-filter_complex', picture + ';' + sound, '-map', '[v]', '-map', '[a]', '-t', String(LENGTH),
    '-c:v', 'libx264', '-preset', 'slow', '-crf', '19', '-pix_fmt', 'yuv420p', '-colorspace', 'bt709', '-color_primaries', 'bt709', '-color_trc', 'bt709', '-color_range', 'tv',
    '-c:a', 'aac', '-b:a', '192k', '-ar', '48000', '-movflags', '+faststart', out);
  const r = run(args, { cwd: work });
  if (r.status !== 0) { console.log(r.stderr.slice(-1500)); process.exit(1); }
  console.log(`Wrote ${out} (${(statSync(out).size / 1e6).toFixed(1)} MB, ${seconds(out).toFixed(2)} s, from ${list.length - 1} pictures).`);

  // The captions: the same words at the same times, for anyone who cannot hear them.
  const clock = t => { const ms = Math.round(t * 1000); return `00:${String(Math.floor(ms / 60000)).padStart(2, '0')}:${String(Math.floor(ms / 1000) % 60).padStart(2, '0')}.${String(ms % 1000).padStart(3, '0')}`; };
  const cues = LINES.map((l, i) => {
    const end = Math.min(l.at + seconds(trimmed(l)) + 0.3, i + 1 < LINES.length ? LINES[i + 1].at - 0.02 : LENGTH);
    return `${clock(l.at)} --> ${clock(end)}\n${l.show || l.text}`;
  });
  writeFileSync(join(root, 'demo.vtt'), 'WEBVTT\n\n' + cues.join('\n\n') + '\n');
  // The still picture shown before the film is played: Nib in his apple hat, with his line written out in full.
  const hat = f.log.find(([, what]) => what.startsWith('say: Nib: Ooh'));
  const still = run(['-hide_banner', '-y', '-ss', String(hat ? hat[0] + 1.2 : 10.4), '-i', out, '-frames:v', '1', '-vf', 'scale=1280:-1', '-q:v', '3', '-update', '1', join(root, 'demo-poster.jpg')]);
  if (still.status !== 0) console.log(still.stderr.slice(-600));
  console.log('Wrote the captions (demo.vtt) and the still picture (demo-poster.jpg).');
}

const what = process.argv[2] || 'all';
if (what === 'ask') await ask();
if (what === 'takes') for (const take of process.argv.slice(3)) await ask(take);
if (what === 'film' || what === 'all') await film();
if (what === 'voice' || what === 'all') await voice();
if (what === 'times') timetable();
if (what === 'mix' || what === 'all') { if (!timetable()) console.log('(Some lines are too close together. Mixing anyway.)'); mix(); }
