// The pieces that tools/build-canvas.mjs adds to index.html to make the Gemini Canvas copy.
// Each piece starts at a "//#piece name" line. Nothing loads this file as it stands.

//#piece choice
      <label class="choice"><input type="radio" name="helper" id="helper-canvas" value="canvas"><span><b>Gemini, through this page</b><small>No key needed. It works inside Gemini Canvas, on your own Google account.</small></span></label>
      <div class="sub" id="sub-canvas">
        <p class="fine" id="canvasNote"></p>
        <button type="button" class="ink" id="canvasRetry" style="align-self:flex-start">Try Gemini again</button>
        <div id="canvasCopy">
          <p><b>A copy of your own, where Gemini helps</b></p>
          <ol>
            <li>Press <b>Copy Nib's code</b>.</li>
            <li>Open <a href="https://gemini.google.com/app" target="_blank" rel="noopener">gemini.google.com</a> and choose <b>Canvas</b>. It is in the + menu by the message box, under More tools.</li>
            <li>Paste into the message box and send.</li>
          </ol>
          <p>Gemini takes a couple of minutes to build your copy. In it Gemini helps Nib on your own Google account, with no key and no bill.</p>
          <button type="button" class="ink" id="canvasCopyBtn">Copy Nib's code</button>
          <p id="canvasCopied" role="status"></p>
          <textarea id="canvasCode" readonly="" spellcheck="false" aria-label="Nib's code, to copy"></textarea>
        </div>
      </div>

//#piece css
/* Gemini Canvas copy: how to make a copy of your own, shown in Nib's helper when Gemini refuses. */
#canvasCopy { display: none; flex-direction: column; gap: 8px; margin-top: 8px; padding-top: 10px; border-top: 2px dashed var(--rule); font-size: 14px; }
#canvasCopy.show { display: flex; }
#canvasCopy p, #canvasCopy ol { margin: 0; }
#canvasCopy ol { padding-left: 20px; }
#canvasCopy a { color: var(--ink); }
#canvasCopy button { align-self: flex-start; }
#canvasCopied:empty { display: none; }
#canvasCode { display: none; width: 100%; height: 96px; resize: vertical; font: 12px/1.3 ui-monospace, Consolas, monospace; color: var(--ink); background: #fff; border: 2px solid var(--ink-soft); border-radius: 8px; padding: 6px 8px; }

//#piece code
// ── Gemini Canvas copy: this page's own code, read before anything on the page changes, for "Copy Nib's code" ──
// Only what lies between this file's own marks is kept, so nothing that a host page adds around them is copied too.
// The tags are put together from pieces so that this script never holds one whole: a host that looks for a tag
// to add its own parts beside must find the real one.
const PAGE_CODE = (() => {
  try {
    const tag = t => "<" + t + ">", mark = t => tag("!--" + t + "--");
    const codeOf = n => { const box = document.createElement("div"); box.append(n.cloneNode(true)); return box.innerHTML; };
    const part = (parent, last) => {
      let out = "", on = false, ended = false;
      for (const n of parent.childNodes) {
        if (n.nodeType === 8 && n.nodeValue === "nib:code") { on = true; continue; }
        if (n.nodeType === 8 && n.nodeValue === "/nib:code") { ended = true; break; }
        if (on) out += codeOf(n);
        if (on && n === last) { ended = true; break; }
      }
      if (!on || !ended) throw new Error("this file's marks were not found");
      return out;
    };
    const me = document.currentScript;
    if (!me || me.parentNode !== document.body) throw new Error("not run as the page's own script");
    return [tag("!DOCTYPE html"), tag('html lang="en"'), tag("head"), mark("nib:code") + part(document.head) + mark("/nib:code"), tag("/head"),
      tag("body"), mark("nib:code") + part(document.body, me), tag("/body"), tag("/html"), ""].join("\n");
  } catch (e) { return ""; }
})();

//#piece call
// ── Gemini Canvas copy: Gemini with no key ── Inside Gemini Canvas, a request to Google's API address with an empty
// key is answered by Gemini on the viewer's own Google account. Which model names it takes is not written down
// anywhere official, so these are tried in turn and the first that answers is kept. In a real Canvas in December
// 2026 the first three answered and the newer names were refused (403). Those stay at the end in case Canvas
// takes them later.
const CANVAS_MODELS = ["gemini-3-flash-preview", "gemini-2.5-flash-preview-09-2025", "gemini-2.5-flash", "gemini-4-hydrogen", "gemini-3.6-flash", "gemini-3.5-flash-lite"];
const CANVAS = { model: "", off: "", calls: 0 };   // off: why Gemini is not being asked, in words for the person
const inCanvas = () => { try { return window.self !== window.top; } catch (e) { return true; } };
async function canvasOnce(model, parts, timeoutMs) {
  const url = "https://generativelanguage.googleapis.com/v1beta/models/" + encodeURIComponent(model) + ":generateContent?key=";
  const gen = { maxOutputTokens: 8000 }, gm = /^gemini-(\d+)/.exec(model);
  if (/^gemini-2\.5-flash/.test(model)) gen.thinkingConfig = { thinkingBudget: 0 };
  else if (gm && +gm[1] >= 3) gen.thinkingConfig = { thinkingLevel: "low" };
  // No signal goes to fetch: Canvas hands the request to its own page as a message, and a signal cannot travel that way.
  const ask = (async () => {
    let res, text = "", json = null;
    try {
      res = await fetch(url, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ contents: [{ role: "user", parts }], generationConfig: gen }) });
      text = await res.text();
    } catch (e) { throw fail("network", "Gemini could not be reached, so Nib guessed. Check the internet connection."); }
    try { json = JSON.parse(text); } catch (e) { json = null; }
    return { ok: res.ok, status: res.status, text, json };
  })();
  return Promise.race([ask, new Promise((_, rej) => setTimeout(() => rej(fail("timeout", "Gemini took too long to answer, so Nib guessed.")), timeoutMs))]);
}
async function askCanvas(prompt, pic, quick) {
  const parts = pic ? [{ inlineData: { mimeType: "image/png", data: pic.dataUrl.slice(pic.dataUrl.indexOf(",") + 1) } }, { text: prompt }] : [{ text: prompt }];
  let last = null, refused = false;
  // The model that answered last time first, then the rest.
  for (const m of [...new Set([CANVAS.model, ...CANVAS_MODELS].filter(Boolean))]) {
    const r = await canvasOnce(m, parts, quick ? 30000 : 60000);
    CANVAS.calls++;
    if (!r.ok) {
      if (![400, 401, 403, 404].includes(r.status)) throw httpFail(r, "Gemini");
      last = r; refused = refused || r.status === 401 || r.status === 403;
      continue;                                              // this model name is not offered here: try the next
    }
    const out = ((((r.json && r.json.candidates) || [])[0] || {}).content || {}).parts || [];
    const text = out.filter(p => !p.thought).map(p => p.text || "").join("").trim();
    if (!text) throw fail("empty", "Gemini sent back an empty answer, so Nib guessed.");
    CANVAS.model = m; CANVAS.off = "";
    return { text, by: "Gemini (" + m + ", no key)" };
  }
  const e = last && last.json && (last.json.error || last.json), detail = cleanText(e && (e.message || e.status) || (last && last.text), 100).replace(/\.$/, "");
  const said = last ? " (" + last.status + (detail ? ": " + detail : "") + ")" : "";
  if (!refused) throw fail("http", "Gemini would not take that request" + said + ", so Nib guessed.");
  const way = PAGE_CODE ? " Nib's helper shows how to make a copy of your own, where Gemini does help." : " A grown-up can add a key in Nib's helper.";
  CANVAS.off = !inCanvas()
    ? "Gemini did not take a request with no key" + said + ". That works only when Nib is opened inside Gemini Canvas. Here Nib guesses from shapes." + way
    : IN_EDGE
      ? "Gemini refused the request" + said + ". In Microsoft Edge, Gemini Canvas does not pass these requests on to your Google account. Open the Gemini link in Chrome. Until then Nib guesses from shapes."
      // Two causes look the same from in here. On 20 December 2026 every shared link tried (this copy's, two older apps'
      // whose links had worked before, and an app Gemini wrote itself) was refused while signed in, in Chrome; the Canvas
      // in the chat still answered. A copy made in the visitor's own Gemini chat answered too, hence the way round it.
      : "Gemini refused the request" + said + ". That happens on a shared link, where Gemini Canvas is not passing Nib's requests on at present, and in a browser that is not signed in to Google, as in a private window. Meanwhile Nib guesses from shapes." + way;
  throw fail("auth", CANVAS.off);
}
// The way round a refusal is a copy of Nib in the person's own Gemini Canvas. It is not offered in Edge, where a copy is refused too.
const IN_EDGE = /Edg\//.test(navigator.userAgent);
const canvasCopyOffer = () => !!(CANVAS.off && PAGE_CODE && !IN_EDGE);
// A first, tiny question with no picture: it finds the model name that answers here, and says so at once when none does.
let canvasProbing = null;
function canvasProbe() {
  if (canvasProbing) return canvasProbing;
  const had = CANVAS.off;
  CANVAS.off = "";
  canvasProbing = (async () => {
    try { await askCanvas('Reply with exactly this and nothing else: {"ok":true}', null, true); if (had) $("banner").classList.remove("show"); }
    catch (e) { trouble(e); }
    canvasProbing = null; refreshStatus();
  })();
  refreshStatus();
  return canvasProbing;
}

//#piece ui
// ── Gemini Canvas copy: what Nib's helper says about Gemini with no key ──
function canvasShow() {
  const note = $("canvasNote"), again = $("canvasRetry");
  if (!note) return;
  note.textContent = CANVAS.off || (canvasProbing ? "Asking Gemini…" : "Each drawing is sent to Google as a small picture, on your own Google account. There is no bill." + (CANVAS.model ? " Answering now: " + CANVAS.model + "." : ""));
  again.style.display = CANVAS.off ? "" : "none";
  $("canvasCopy").classList.toggle("show", canvasCopyOffer());
}
$("canvasRetry").onclick = () => { fire(canvasProbe()); };
// "Copy Nib's code": what lands on the clipboard is one message for Gemini, a request and then this page's code.
// In December 2026 Gemini, asked for a copy of the app at a shared link, said it could not open the link, but it
// built a working copy from the code pasted after a request worded like this one.
const COPY_LEAD = "Put this code into a new Canvas exactly as it is, with nothing changed:\n\n";
// Copying must happen during the press itself. Inside a frame the old command is the one sure to be allowed, so it goes first.
function copyNow(text) {
  const ta = document.createElement("textarea");
  ta.value = text; ta.readOnly = true; ta.style.cssText = "position:fixed;left:0;top:0;width:2px;height:2px;opacity:0";
  document.body.append(ta); ta.select(); ta.setSelectionRange(0, text.length);
  let ok = false;
  try { ok = document.execCommand("copy"); } catch (e) { ok = false; }
  ta.remove();
  return ok;
}
$("canvasCopyBtn").onclick = () => {
  const text = COPY_LEAD + PAGE_CODE, said = $("canvasCopied"), box = $("canvasCode");
  const done = ok => {
    said.textContent = ok ? "Copied. Now open Gemini, choose Canvas, paste and send." : "This browser would not let Nib copy. The code is in the box below: copy all of it yourself, then paste it into Gemini.";
    box.style.display = ok ? "none" : "block";
    if (ok) $("canvasCopyBtn").focus(); else { box.value = text; box.focus(); box.select(); }
  };
  if (copyNow(text)) done(true);
  else if (navigator.clipboard && navigator.clipboard.writeText) withTimeout(navigator.clipboard.writeText(text), 3000).then(() => done(true), () => done(false));
  else done(false);
};
