// Checks the error-report block in the real page, and that the other two editions leave it out:
//   node tests/error-reports.mjs              (add --shot <file.png> to keep a picture of the notice)
// Needs Node 22 or later and Chrome or Edge. It runs both builds (tools/build-artifact.mjs, tools/build-canvas.mjs),
// serves this folder on a free port and drives a Chrome nobody sees: its own profile in the system's temp folder
// (removed after), a DevTools port Chrome picks itself. Nothing can reach Sentry: the page is on localhost, the check fails
// every request to a sentry address, and a report is sent to a stand-in (window.__sentryStub). The helper's answer
// comes from a stand-in fetch, so no AI is asked and no key is used.
import { spawn, spawnSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, rmSync, statSync } from 'node:fs';
import { createServer } from 'node:http';
import { tmpdir } from 'node:os';
import { extname, join, normalize, resolve } from 'node:path';

const root = resolve(import.meta.dirname, '..');
const shot = process.argv.includes('--shot') ? resolve(process.argv[process.argv.indexOf('--shot') + 1]) : null;
let fails = 0;
const ok = (c, m) => { if (c) console.log('ok   ' + m); else { fails++; console.log('FAIL ' + m); } };
const sleep = ms => new Promise(r => setTimeout(r, ms));

// ---------------------------------------------------------------- the block in index.html, and the two builds
const page = readFileSync(join(root, 'index.html'), 'utf8');
const BEGIN = '<!-- error-reports: begin', END = '<!-- error-reports: end -->\n';
const begin = page.indexOf(BEGIN), end = page.indexOf(END);
ok(begin > 0 && page.indexOf(BEGIN, begin + 1) < 0 && end > begin && page.indexOf(END, end + 1) < 0, 'index.html has the error-report block once');
ok(page[begin - 1] === '\n' && begin > page.indexOf('<meta charset') && end < page.indexOf('</head>') && page.lastIndexOf('<script', begin) < 0,
  'the block is in <head>, after <meta charset>, before any other script');
for (const b of ['tools/build-artifact.mjs', 'tools/build-canvas.mjs']) {
  const r = spawnSync(process.execPath, [join(root, b)], { encoding: 'utf8' });
  ok(r.status === 0, b + ' builds' + (r.status ? ': ' + String(r.stderr).trim().split('\n').slice(-2).join(' ') : ''));
}
const built = f => (existsSync(join(root, f)) ? readFileSync(join(root, f), 'utf8') : '');
for (const [f, what] of [['artifact/index.html', 'the claude.ai edition'], ['canvas/nib-canvas.html', 'the Gemini Canvas edition']]) {
  const s = built(f);
  ok(s.length > 100000 && !/sentry/i.test(s) && !s.includes('error-reports') && !s.includes('SENTRY_DSN') && !s.includes('__reportOn'),
    what + ' (' + f + ') has no "sentry", "error-reports", "SENTRY_DSN" or "__reportOn"');
}
ok(built('artifact/index.html') === page.slice(0, begin) + page.slice(end + END.length), 'the claude.ai edition is index.html less the block, byte for byte');
const same = spawnSync('git', ['diff', '--quiet', '--', 'canvas/nib-canvas.html'], { cwd: root });
console.log('note ' + (same.status === 0 ? 'the Canvas build equals the committed canvas/nib-canvas.html'
  : 'the Canvas build differs from the committed canvas/nib-canvas.html (expected only after a change to index.html)'));

// ---------------------------------------------------------------- the page in a Chrome nobody sees
const types = { '.html': 'text/html; charset=utf-8', '.js': 'text/javascript', '.png': 'image/png', '.jpg': 'image/jpeg' };
const server = createServer((req, res) => {
  const name = decodeURIComponent(new URL(req.url, 'http://x').pathname).replace(/\/$/, '/index.html');
  const path = normalize(join(root, name));
  if (!path.startsWith(root) || !existsSync(path) || !statSync(path).isFile()) { res.writeHead(404); res.end('not found'); return; }
  res.writeHead(200, { 'content-type': types[extname(path)] || 'application/octet-stream', 'cache-control': 'no-store' });
  res.end(readFileSync(path));
});
await new Promise(r => server.listen(0, '127.0.0.1', r));
const port = server.address().port, site = `http://127.0.0.1:${port}`;
const chrome = ['C:/Program Files/Google/Chrome/Application/chrome.exe', 'C:/Program Files (x86)/Google/Chrome/Application/chrome.exe',
  'C:/Program Files (x86)/Microsoft/Edge/Application/msedge.exe', '/Applications/Google Chrome.app/Contents/MacOS/Google Chrome',
  '/usr/bin/google-chrome', '/usr/bin/chromium', '/usr/bin/chromium-browser'].find(existsSync);
if (!chrome) { console.log('Could not find Chrome or Edge.'); process.exit(1); }
const profile = mkdtempSync(join(tmpdir(), 'nib-reports-'));
const proc = spawn(chrome, ['--remote-debugging-port=0', `--user-data-dir=${profile}`, '--headless=new', '--no-first-run',
  '--no-default-browser-check', '--mute-audio', '--window-size=1280,800', 'about:blank'], { stdio: 'ignore' });
const watchdog = setTimeout(() => { console.log('FAIL took longer than 3 minutes'); finish(1); }, 180000);
let ws, browserWs, finished = false;
async function finish(code) {
  if (finished) return; finished = true;
  clearTimeout(watchdog);
  try { ws && ws.close(); } catch {}
  // close the Chrome this check started, and only that one
  try { if (browserWs) { browserWs.send(JSON.stringify({ id: 1, method: 'Browser.close' })); await sleep(800); } } catch {}
  if (proc.exitCode === null) { try { proc.kill(); } catch {} await sleep(500); }
  server.close();
  try { rmSync(profile, { recursive: true, force: true, maxRetries: 8, retryDelay: 250 }); } catch {}
  console.log(code ? (fails || 1) + ' FAILED' : 'all passed');
  process.exit(code);
}

try {
  let devtools;
  for (let i = 0; i < 80 && !devtools; i++) { await sleep(150); try { devtools = readFileSync(join(profile, 'DevToolsActivePort'), 'utf8').split('\n'); } catch {} }
  const dport = devtools[0].trim();
  browserWs = new WebSocket(`ws://127.0.0.1:${dport}${devtools[1].trim()}`);
  await new Promise((r, no) => { browserWs.onopen = r; browserWs.onerror = no; });
  let target;
  for (let i = 0; i < 40 && !target; i++) { try { target = (await (await fetch(`http://127.0.0.1:${dport}/json/list`)).json()).find(t => t.type === 'page'); } catch {} if (!target) await sleep(150); }
  ws = new WebSocket(target.webSocketDebuggerUrl);
  await new Promise((r, no) => { ws.onopen = r; ws.onerror = no; });
  let next = 1;
  const waiting = new Map(), sentryAsked = [];
  const send = (method, params = {}) => new Promise(r => { const id = next++; waiting.set(id, r); ws.send(JSON.stringify({ id, method, params })); });
  ws.onmessage = m => {
    const msg = JSON.parse(m.data);
    if (msg.id && waiting.has(msg.id)) { waiting.get(msg.id)(msg); waiting.delete(msg.id); }
    else if (msg.method === 'Fetch.requestPaused') {     // anything bound for Sentry: noted, and refused
      sentryAsked.push(msg.params.request.url);
      send('Fetch.failRequest', { requestId: msg.params.requestId, errorReason: 'BlockedByClient' });
    }
  };
  const evaluate = async expression => {
    const r = await send('Runtime.evaluate', { expression, awaitPromise: true, returnByValue: true });
    if (r.result?.exceptionDetails) throw new Error(JSON.stringify(r.result.exceptionDetails).slice(0, 400));
    return r.result?.result?.value;
  };
  await send('Page.enable'); await send('Runtime.enable');
  await send('Fetch.enable', { patterns: [{ urlPattern: '*sentry*' }] });
  let early = null;
  async function load(url, reportOn) {
    if (early) await send('Page.removeScriptToEvaluateOnNewDocument', { identifier: early });
    early = reportOn ? (await send('Page.addScriptToEvaluateOnNewDocument', { source: 'window.__reportOn = true;' })).result.identifier : null;
    await send('Page.navigate', { url });
    for (let i = 0; i < 100; i++) { await sleep(100); try { if (await evaluate('document.readyState === "complete" && !!window.NibDebug')) break; } catch {} }
    await evaluate('NibDebug.run(1)');
  }
  // an uncaught error, or a rejection nobody handles, in a task of its own
  const raise = expr => evaluate(`new Promise(r => setTimeout(() => { setTimeout(r, 60); throw (${expr}); }))`);
  const reject = expr => evaluate(`new Promise(r => setTimeout(() => { setTimeout(r, 60); Promise.reject(${expr}); }))`);
  const box = () => evaluate('(() => { const b = document.getElementById("reportAsk"); return b ? { shown: b.style.display !== "none", text: b.textContent, buttons: [...b.querySelectorAll("button")].map(x => x.dataset.report) } : null; })()');
  const state = () => evaluate('window.__report ? __report.state() : null');
  const press = what => evaluate(`(async () => { document.querySelector('#reportAsk button[data-report="${what}"]').click(); await new Promise(r => setTimeout(r, 100)); })()`);

  // 1. Off on localhost (not toontalk.github.io, whatever the DSN)
  await load(`http://localhost:${port}/index.html`, false);
  ok((await state())?.on === false, 'off on localhost: the block is there and off');
  await raise('new TypeError("a check: off here")');
  ok(!(await box()) && (await state()).held === 0, 'off on localhost: an uncaught error asks nothing');

  // 2. On, with window.__reportOn: a scene from a stand-in helper, a typed key and a kept value
  await load(site + '/index.html', true);
  ok((await state())?.on === true, 'on with window.__reportOn');
  const scene = { label: 'snorkelmoose', sure: true, recap: 'Glimmerfrog swallowed the whole moon', steps: [
    { who: 'nib', act: 'say', text: 'Purple wombats juggle' }, { who: 'it', act: 'say', text: 'Glorp' }, { who: 'nib', act: 'jump' }] };
  await evaluate(`(() => {
    localStorage.setItem('nib.test.kept', JSON.stringify({ note: 'Bartholomew the kept' }));
    window.fetch = async () => new Response(JSON.stringify({ candidates: [{ content: { parts: [{ text: ${JSON.stringify(JSON.stringify(scene))} }] } }] }), { status: 200 });
    document.getElementById('helper-gemini').checked = true;
    const k = document.getElementById('key-gemini'); k.value = 'typed-Zogworth-key';
    k.dispatchEvent(new Event('input', { bubbles: true }));
  })()`);
  const played = await evaluate(`(async () => {
    const g = Math.round(innerHeight * 0.8), x = innerWidth * 0.62, pts = [];
    for (let i = 0; i <= 24; i++) pts.push([x + Math.cos(i / 24 * 6.2832) * 38, g - 40 + Math.sin(i / 24 * 6.2832) * 38]);
    NibDebug.after = null; NibDebug.draw([pts]);
    const said = [];     // run() hands back the lines said (and takes them from NibDebug.said): put them back, as the page holds them
    for (let n = 0; !NibDebug.after && n < 90; n++) said.push(...(await NibDebug.run(0.5)).said);
    NibDebug.said.push(...said);
    return { done: !!NibDebug.after, label: NibDebug.things[0] && NibDebug.things[0].label, said: NibDebug.said.join(' | '),
      raw: (document.querySelector('#peekBody pre') || {}).textContent || '' };
  })()`);
  const playedOk = played.done && played.label === 'snorkelmoose' && /Purple wombats juggle/.test(played.said) && /Glorp/.test(played.said) && /Glimmerfrog/.test(played.raw);
  ok(playedOk, 'a scene from the stand-in helper played (its name, the lines said, the exact answer in Behind the scenes)' + (playedOk ? '' : ': ' + JSON.stringify(played).slice(0, 400)));
  ok((await state()).asked === 0 && !(await box()), 'a whole scene, with its cancelled waits, asks nothing');
  ok(sentryAsked.length === 0, 'nothing fetched from Sentry before an error');

  // an uncaught error that quotes all of it
  const quoting = n => `new TypeError("Cannot read properties of undefined (reading 'snorkelmoose') at step ${n}: Purple wombats juggle Glorp Glimmerfrog swallowed the whole moon typed-Zogworth-key Bartholomew the kept")`;
  await raise(quoting(3));
  let b = await box();
  ok(b && b.shown && b.buttons.join() === 'send,no,never', 'an uncaught error asks, with Send, No thanks and Don\'t ask again');
  ok(sentryAsked.length === 0, 'asking fetches nothing from Sentry');
  if (shot) {
    await evaluate('document.querySelector("#reportAsk details").open = true');
    const pic = await send('Page.captureScreenshot', { format: 'png' });
    (await import('node:fs')).writeFileSync(shot, Buffer.from(pic.result.data, 'base64'));
    console.log('note a picture of the notice is in ' + shot);
  }
  const preview = await evaluate('JSON.stringify(__report.preview())');
  const leaks = ['snorkelmoose', 'Purple wombats', 'Glorp', 'Glimmerfrog', 'Zogworth', 'Bartholomew'].filter(w => preview.includes(w) || b.text.includes(w));
  ok(leaks.length === 0, 'the report and the notice hold no drawing name, scene line, helper answer, typed key or kept value' + (leaks.length ? ': ' + leaks : ''));
  const p0 = JSON.parse(preview)[0];
  ok(/^TypeError: Cannot read properties of undefined/.test(p0.error) && p0.where.length > 0 && /^Nib /.test(p0.app) && p0.page === site + '/index.html',
    'the report has the error, where it happened, Nib\'s name and the page\'s address: ' + p0.error.slice(0, 90));

  // No thanks, then the same kind again
  await press('no');
  await raise(quoting(7));     // the same kind: only a number differs
  b = await box();
  ok(!b.shown && (await state()).held === 0, 'after No thanks, the same kind of error is not asked about again');

  // Nib's own expected failures, thrown or rejected, are never asked about
  const asked0 = (await state()).asked;
  for (const m of ['The helper took too long to answer, so Nib guessed.', 'The helper could not be reached, so Nib guessed. Check the internet connection.',
    'Gemini would not accept the API key. Check it in Nib\'s helper.', 'ChatGPT could not find that model. Check the model name in Nib\'s helper.',
    'Claude is busy, or a usage limit was reached. Try again in a minute.', 'Gemini is having trouble at its own end. Try again in a moment.',
    'ChatGPT answered with an error (418).', 'Claude sent back an empty answer, so Nib guessed.', 'Claude declined to look at that one, so Nib guessed.',
    'Gemini answered, but not with a scene Nib could act out. Nib guessed instead.', 'You are signed out of Claude. Sign in again, then press your browser\'s reload button.',
    'Claude is not available for this account here, so Nib is guessing from shapes.'])
    await raise('new Error(' + JSON.stringify(m) + ')');
  for (const r of ['{ code: "timeout" }', '{ code: "odd" }', '{ cancelled: true }', 'new DOMException("The user aborted a request.", "AbortError")', 'new TypeError("Failed to fetch")'])
    await reject(r);
  ok((await state()).asked === asked0 && (await state()).held === 0 && !(await box()).shown, 'Nib\'s expected failures (slow, unreachable, key, model, busy, no scene, timeout, cancel, abort) ask nothing');

  // Send, to the stand-in: only with the visitor's consent, and scrubbed
  await evaluate(`(() => {
    window.__sent = [];
    window.__sentryStub = {
      withScope(fn) { const scope = { tags: {}, extra: {}, setTag(k, v) { this.tags[k] = v; }, setExtras(x) { Object.assign(this.extra, x); } }; this._scope = scope; fn(scope); },
      captureException(err) { const s = this._scope; __sent.push(__report.scrub({ tags: { app: 'nib', ...s.tags }, extra: { ...s.extra }, user: { ip_address: '1.2.3.4' }, breadcrumbs: [1],
        exception: { values: [{ type: err.name, value: err.message, stacktrace: { frames: [{ filename: location.href, function: 'f' }] } }] } })); },
      flush: async () => true,
    };
  })()`);
  await raise('new RangeError("a check: a new kind, with snorkelmoose and typed-Zogworth-key in it")');
  await press('send');
  await sleep(200);
  const sent = JSON.parse(await evaluate('JSON.stringify(__sent)'));
  ok(sent.length === 1 && sent[0] && !sent[0].user && !sent[0].breadcrumbs && !sent[0].extra && sent[0].tags.kind === 'error-sent-by-visitor',
    'Send: one report, with the visitor\'s consent, no user, breadcrumbs or extras');
  ok(!/snorkelmoose|Zogworth/.test(JSON.stringify(sent)), 'Send: what is sent is scrubbed too');
  ok((await box()).text === 'Sent. Thank you!' && (await state()).sent === 1, 'Send: the notice says it was sent');
  ok(await evaluate('__report.scrub({ tags: { kind: "error-sent-by-visitor" }, extra: { consent: "forged" } }) === null && __report.scrub({ tags: {}, extra: {} }) === null && __report.scrub({ message: "x" }) === null'),
    '__report.scrub drops any event the visitor did not send');
  ok(sentryAsked.length === 0, 'nothing fetched from Sentry with the stand-in');

  // Don't ask again, and the way back in Nib's helper
  await raise('new EvalError("a check: one more kind")');
  await press('never');
  ok(await evaluate('localStorage.getItem("nib.report") === "never"'), 'Don\'t ask again is kept (nib.report)');
  ok(await evaluate('!!document.querySelector("#brainPanel > #reportAgain button")'), 'an "Ask me again" line is at the end of Nib\'s helper');
  await raise('new SyntaxError("a check: yet another kind")');
  ok((await state()).held === 0 && !(await box()).shown, 'after Don\'t ask again, nothing is asked');
  await evaluate('document.querySelector("#reportAgain button").click()');
  ok(await evaluate('localStorage.getItem("nib.report") === null && /asked again/.test(document.getElementById("reportAgain").textContent)'), 'Ask me again undoes it');

  // 3. Without the stand-in, Sentry's script is asked for only once Send is pressed (and this check refuses it)
  await evaluate('localStorage.clear(); sessionStorage.clear()');     // the stand-in helper's key and settings go
  await load(site + '/index.html', true);
  await raise('new TypeError("a check: send with no stand-in")');
  ok(sentryAsked.length === 0 && (await box()).shown, 'asked, and nothing fetched from Sentry yet');
  await press('send');
  let t;
  for (let i = 0; i < 60 && !/couldn/.test(t = (await box()).text); i++) await sleep(100);
  ok(sentryAsked.length >= 1 && sentryAsked.every(u => u.startsWith('https://browser.sentry-cdn.com/')) && /couldn\u2019t be sent/.test(t),
    'Send fetches Sentry\'s script only then (refused here, so the notice says it could not be sent): ' + sentryAsked.length + ' request(s)');

  // 4. The claude.ai and Gemini Canvas editions have no block at all, even with window.__reportOn
  for (const f of ['artifact/index.html', 'canvas/nib-canvas.html']) {
    await load(site + '/' + f, true);
    await raise('new TypeError("a check: in another edition")');
    ok(await evaluate('typeof window.__report === "undefined" && !document.getElementById("reportAsk") && !!window.NibDebug'), f + ' runs with no error-report block');
  }
  ok(sentryAsked.every(u => u.startsWith('https://browser.sentry-cdn.com/')), 'nothing but the script was ever asked of Sentry');
} catch (e) {
  fails++;
  console.log('FAIL the check itself broke: ' + (e && e.stack || e));
}
await finish(fails ? 1 : 0);
