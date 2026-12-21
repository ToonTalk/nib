# Nib

A drawing toy. You draw anything on a sheet of ruled notebook paper, and Nib, a small
ink-drop character, walks over and reacts to it: he might eat it, wear it as a hat, slip on
it or run away.

**Try it:** https://toontalk.github.io/nib/

**Watch:** a 30-second film, https://toontalk.github.io/nib/demo.html

[![A film strip of ten frames: Nib walks onto the page, an apple is drawn, he wears it as a hat and eats it, a cloud is drawn, it falls on him, he wears it as a hat, it rains on him and floats away](nib-filmstrip.png)](https://toontalk.github.io/nib/demo.html)

## How it works

Nib cannot see. A little after you lift the pen, your strokes become one thing on the page,
and a helper AI is shown a small picture of it with a description of what else is there.
The helper says what it thinks the drawing is and writes a short scene: a list of steps
taken from a fixed vocabulary of things Nib, the drawing and the page can do. The page
checks each step and Nib acts the scene out.

**Behind the scenes** shows what the helper was sent, what it answered and which steps were
used. With no helper, or when the helper fails, Nib guesses from the shape of the strokes
alone. He is often wrong, and still plays.

## Who helps Nib

On the web page, open **Nib's helper** and choose one:

- Claude, Gemini or ChatGPT, each with your own API key. A key stays in your browser and is
  sent only to the company that issued it. Each drawing costs a little on that key. The
  model name can be changed.
- Nobody: shape guesses only. This is how the page starts.

Two other editions need no key:

- **In Claude:** https://claude.ai/artifact/DvpGadH63yoqdjUCrYSvCb. Claude helps on the
  account of whoever is using the page. If you open it from that link, sign in to Claude
  and press **Duplicate** at the top right for a copy of your own, where Claude helps.
- **In Gemini Canvas:** https://share.gemini.google/nz0e2KyHK3EU. Gemini helps anyone signed
  in to Google, in Chrome. If Gemini refuses the shared page for your account, the page
  shows how to make a copy of your own.

**Voice** makes Nib and his drawings say their lines aloud with the browser's own voice.

## Files

- `index.html`: the whole toy, one file. It is also the Claude edition.
- `canvas/nib-canvas.html`: the Gemini Canvas edition, to paste into a Canvas's code view.
  `node tools/build-canvas.mjs` builds it from `index.html` (the pieces it swaps in are in
  `tools/canvas-parts.js`).
- `demo.html`: the film's page. The film (`demo.mp4`), its captions (`demo.vtt`) and its still
  picture (`demo-poster.jpg`) are made by `node tools/make-demo-video.mjs`, which films the
  real page in a Chrome nobody sees. Its first lines say what in the film is real and what is
  not. The scenes Claude wrote for the film's two drawings are in `tools/demo-scenes.json`.
  Making the narration needs an OpenAI API key.
- `nib-filmstrip.png`: ten frames of the film as a strip, made by
  `python tools/make-filmstrip.py`.
- `tests/stress.js`: load it in the page's console, then `await NibStress.all()` plays
  several hundred one-step scenes and reports anything that throws or leaves Nib stuck.
- `tests/pretend-claude.html` and `tests/pretend-canvas.html`: the page inside a stand-in
  for each host, for trying what happens when the helper is refused, slow or talks nonsense.

Nib was built with Claude (Anthropic's Claude Code) in December 2026.

## License

MIT. See [LICENSE](LICENSE).
