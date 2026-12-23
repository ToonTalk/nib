// Paste into the page (or load with a <script> tag from the console) to play every act once and
// report anything that threw, got stuck, or left Nib in a strange state.
//   await NibStress.all()      -> { ran, problems: [...] }
(() => {
  const D = window.NibDebug;
  const warns = [];
  const ow = console.warn, oe = console.error;
  const text = a => a.map(x => (x && x.message ? x.message + " @ " + String(x.stack || "").split("\n")[1] : typeof x === "object" ? JSON.stringify(x) : String(x))).join(" ");
  console.warn = (...a) => { warns.push(text(a)); ow.apply(console, a); };
  console.error = (...a) => { warns.push("ERROR " + text(a)); oe.apply(console, a); };
  window.addEventListener("error", e => warns.push("UNCAUGHT " + e.message));

  const gy = () => Math.round(window.innerHeight * 0.8);
  const circle = (cx, cy, r, n = 24) => Array.from({ length: n + 1 }, (_, i) => [cx + Math.cos(i / n * 6.2832) * r, cy + Math.sin(i / n * 6.2832) * r]);
  const shapes = {
    ball: () => [circle(window.innerWidth * 0.62, gy() - 40, 38)],
    sky: () => [circle(window.innerWidth * 0.5, gy() * 0.3, 45)],
    big: () => [[[window.innerWidth * 0.55, gy() - 5], [window.innerWidth * 0.55, gy() - 260], [window.innerWidth * 0.8, gy() - 260], [window.innerWidth * 0.8, gy() - 5], [window.innerWidth * 0.55, gy() - 5]]],
    tiny: () => [[[window.innerWidth * 0.4, gy() - 8], [window.innerWidth * 0.4 + 5, gy() - 5]]],
  };
  const finite = o => ["x", "y", "sx", "sy", "rot", "alpha"].every(k => Number.isFinite(o[k]));

  async function scene(name, steps, shape = "ball") {
    document.getElementById("btnNew").click();
    await D.run(0.4);
    const n0 = warns.length;
    if (!D.play(steps, "thing")) return { name, problem: "the scene was thrown away by the checker" };
    D.after = null;
    D.draw(shapes[shape]());
    let n = 0;
    // half his width: past this he is partly off the page. Fine while he walks or rides, or when he
    // rode right out of sight and has yet to walk back; wrong when he just stands there
    const edge = Math.max(30, Math.min(60, window.innerHeight * 0.088, window.innerWidth * 0.115)) * 0.5;
    const isOff = o => o.x < edge || o.x > window.innerWidth - edge, isPart = o => isOff(o) && o.x > -edge && o.x < window.innerWidth + edge;
    let off = 0, offMost = 0;
    do { await D.run(0.5); n++; off = isPart(D.nib) && !D.nib.moving && !D.nib.on && !D.nib.hang ? off + 1 : 0; offMost = Math.max(offMost, off); } while (!D.after && n < 90);
    const nib = D.after || D.nib, bad = [];     // D.after is Nib as he stood the moment the scene ended
    if (!D.after) bad.push("still busy after 45 s");
    if (!finite(nib) || !Number.isFinite(nib.size) || !Number.isFinite(nib.twirl)) bad.push("Nib has a broken number");
    for (const t of D.things) if (!finite(t)) bad.push("a thing has a broken number");
    if (nib.ctrl !== 0) bad.push("ctrl=" + nib.ctrl);
    if (nib.pose !== "idle") bad.push("pose=" + nib.pose);
    if (nib.moving) bad.push("moving=" + nib.moving);
    if (Math.abs(nib.sx - 1) > 0.01 || Math.abs(nib.sy - 1) > 0.01) bad.push("squashed " + nib.sx.toFixed(2) + "," + nib.sy.toFixed(2));
    if (Math.abs(nib.rot) > 0.01 || Math.abs(nib.twirl) > 0.01) bad.push("tilted " + nib.rot.toFixed(2) + "," + nib.twirl.toFixed(2));
    if (nib.alpha < 0.99) bad.push("alpha=" + nib.alpha);
    if (!nib.on && !nib.hang && Math.abs(nib.y) > 1) bad.push("y=" + Math.round(nib.y));
    if (isOff(nib)) bad.push("off the page at x=" + Math.round(nib.x));
    if (offMost > 1) bad.push("stood partly off the page for " + offMost / 2 + " s");
    if (nib.mouth) bad.push("mouth=" + nib.mouth);
    if (nib.behind) bad.push("still behind");
    if (nib.droop) bad.push("droop");
    for (const w of warns.slice(n0)) bad.push(w);
    return bad.length ? { name, problem: bad.join("; ") } : { name };
  }

  const N = (act, o) => Object.assign({ who: "nib", act }, o), I = (act, o) => Object.assign({ who: "it", act }, o), P = act => ({ who: "page", act });
  const MOODS = "calm curious happy love laugh proud puzzled scared shock angry grumpy sad sleepy dizzy disgust hurt".split(" ");
  const list = [];
  const add = (name, steps, shape) => list.push([name, steps, shape]);
  add("say", [N("say", { text: "Hello there, page!" })]);
  for (const m of MOODS) add("feel " + m, [N("feel", { mood: m })]);
  for (const to of ["it", "left", "right", "middle", "away"]) { add("walk " + to, [N("walk", { to })]); add("run " + to, [N("run", { to })]); }
  for (const at of ["it", "you", "up"]) add("look " + at, [N("look", { at })]);
  for (const a of ["wait", "jump", "wave", "shiver", "spin", "dance", "sleep", "faint", "slip", "squash"]) add(a, [N(a)]);
  add("size small", [N("size", { scale: 0.5 }), N("walk", { to: "it" })]);
  add("size big", [N("size", { scale: 1.8 }), N("jump")]);
  for (const shape of ["ball", "sky", "big", "tiny"]) {
    for (const a of ["poke", "sniff", "hug", "climb", "sit", "stand", "hide", "wear", "hold", "flee"]) add(a + " / " + shape, [N(a)], shape);
    for (const then of ["flies", "rolls", "nothing"]) add("kick " + then + " / " + shape, [N("kick", { then })], shape);
    for (const then of ["slides", "nothing"]) add("push " + then + " / " + shape, [N("push", { then })], shape);
    for (const then of ["holds", "too_heavy"]) add("lift " + then + " / " + shape, [N("lift", { then })], shape);
    for (const to of ["away", "up"]) add("throw " + to + " / " + shape, [N("throw", { to })], shape);
    for (const then of ["yum", "yuck"]) add("eat " + then + " / " + shape, [N("eat", { then })], shape);
    for (const out of ["same", "top", "left", "right"]) add("enter " + out + " / " + shape, [N("enter", { out })], shape);
    for (const how of ["slide", "roll", "hop", "fly"]) for (const to of ["left", "away"]) add("ride " + how + " " + to + " / " + shape, [N("ride", { how, to })], shape);
    for (const a of ["bounce", "wobble", "shake", "spin", "flip", "tip", "open", "pop", "melt", "vanish", "sink", "float", "chase"]) add("it " + a + " / " + shape, [I(a)], shape);
    for (const on of ["ground", "nib"]) add("it fall " + on + " / " + shape, [I("fall", { on })], shape);
    for (const to of ["left", "right", "middle", "nib", "away"]) for (const a of ["roll", "slide", "hop"]) add("it " + a + " " + to + " / " + shape, [I(a, { to })], shape);
    for (const to of ["around", "sky", "nib", "left", "away", "ground"]) add("it fly " + to + " / " + shape, [I("fly", { to })], shape);
  }
  add("drop a hat", [N("wear"), N("drop")]);
  add("drop a held thing", [N("hold"), N("drop")]);
  add("hold then float", [N("hold"), I("float")]);
  add("wear then float", [N("wear"), I("float")]);
  add("sit then it rolls away", [N("sit"), I("roll", { to: "away" })]);
  add("stand then it pops", [N("stand"), I("pop")]);
  add("stand then it sinks", [N("stand"), I("sink")]);
  add("climb then it tips", [N("climb"), I("tip")], "big");
  for (const to of ["left", "right"]) add("scared at the " + to + " edge", [N("walk", { to }), N("flee"), N("say", { text: "I shall stay right here, thank you." })]);
  add("lift then walk then throw", [N("lift", { then: "holds" }), N("walk", { to: "left" }), N("throw", { to: "up" })]);
  add("hold then eat", [N("hold"), N("eat", { then: "yum" })]);
  add("wear then eat", [N("wear"), N("eat", { then: "yum" })]);
  add("wear then kick", [N("wear"), N("kick", { then: "flies" })]);
  add("ride then melt", [N("ride", { how: "fly", to: "right" }), I("melt")]);
  add("it grows then shrinks", [I("size", { scale: 2.5 }), I("size", { scale: 0.3 })]);
  add("it says", [I("say", { text: "Woof" })]);
  for (const what of ["rain", "snow", "sparks", "hearts", "smoke", "bubbles", "notes", "stars", "zzz", "fire", "light"]) add("emit " + what, [I("emit", { what, sec: 1.5 })]);
  add("page acts", [P("shake"), P("flash"), P("night"), P("day")]);
  add("words the checker should mend", [{ who: "nib", act: "laugh" }, { who: "it", act: "rain" }, { who: "nib", act: "pick up" }, { who: "nib", act: "run_away" }, { who: "it", act: "explode" }]);

  window.NibStress = {
    list, warns, scene,
    async some(from, to) {
      const problems = [];
      for (const [name, steps, shape] of list.slice(from, to)) { const r = await scene(name, steps, shape); if (r.problem) problems.push(r.name + " → " + r.problem); }
      return { ran: Math.min(to, list.length) - from, of: list.length, problems };
    },
    async all() { return this.some(0, list.length); },
  };
})();
