/* One guard for every graphic's animations (overlay.html and standings-graphic.html both load this first).

   Why: the browsers built into vMix and OBS sometimes leave a part of a graphic hidden after the animation that
   brings it on has ended, or stop an animation partway, and the graphic stays like that until the input is refreshed.
   Seen on the results board (Oct 25 and 30, 2026), Biggest movers (Nov 1, 13 and 30), the ticker (Phoenix, Nov 8),
   the starting grid (Nov 15) and the Broadcast team graphic (Chicagoland, Dec 7), on three producers' PCs, and never
   in a current browser. Each graphic used to get its own check after it had gone wrong on air. This watches every
   animation any graphic starts, so all of them are covered, new ones included.

   What it does, for each animation a page starts:
   - once it should have ended (and a little longer): if it is still going, it is finished by hand, which also runs
     whatever the page does when it ends (a graphic going off is taken off);
   - then, if the part is still in a hidden state (folded away, see-through, or squashed flat) although the animation
     was meant to leave it showing, the part is put where the animation ends;
   - either way a line goes in the log (Save diagnostics) saying which part, what state, and the browser.
   A part put on screen this way is let go again as soon as it is animated again or its graphic goes off.

   It leaves alone: animations the page cancelled itself, looping ones, parts no longer on the page, and parts whose
   graphic is off. It never touches where a part sits, only whether it shows. */
(function () {
  'use strict';
  if (typeof Element === 'undefined' || !Element.prototype.animate || window.AnimGuard) return;
  var real = Element.prototype.animate;
  var GRACE = 600, SWEEP = 250, MAX_LOG = 40;
  var PROPS = [['clipPath', 'clip-path'], ['opacity', 'opacity'], ['transform', 'transform']];
  var recs = [], held = new Map(), latest = new WeakMap(), seq = 0, logged = 0, probe = null;
  var G = window.AnimGuard = { page: 'overlay', names: {}, on: true, fixes: 0 };

  function say(msg) {
    if (++logged > MAX_LOG) return;
    try { navigator.sendBeacon('/api/clientlog', JSON.stringify({ page: G.page, msg: msg })); } catch (e) {}
  }
  function browser() { return (navigator.userAgent.match(/(Chrome|Firefox|Edg|Safari|OBS|vMix)\/[\d.]+/g) || [navigator.userAgent]).join(' '); }
  // "Ticker › tRows": the graphic the part belongs to (its name where the page gave one), then the part
  function where(el) {
    var own = el.id || String(el.className || el.tagName).split(' ')[0], top = null;
    for (var p = el; p && p !== document.body; p = p.parentElement) if (p.id && (G.names[p.id] || !top)) { top = p.id; if (G.names[p.id]) break; }
    var name = top ? (G.names[top] || top) : 'page';
    return top === el.id ? name : name + ' › ' + own;
  }
  // how the browser writes a value for a property, so a keyframe can be compared with what the part shows
  function canon(css, value) {
    if (!probe) {
      probe = document.createElement('div');
      probe.style.cssText = 'position:absolute;left:-9999px;top:0;width:100px;height:100px;visibility:hidden;pointer-events:none';
      (document.body || document.documentElement).appendChild(probe);
    }
    probe.style.setProperty(css, '');
    probe.style.setProperty(css, String(value));
    var v = getComputedStyle(probe).getPropertyValue(css);
    probe.style.removeProperty(css);
    return v;
  }
  // does this value hide the part? folded to nothing, see-through, or squashed flat
  function hides(css, v) {
    if (!v) return false;
    if (css === 'opacity') return parseFloat(v) < 0.05;
    if (css === 'clip-path') return /(^|[\s(])100%/.test(v);
    var m = /^matrix\(([^,]+),[^,]+,[^,]+,([^,)]+)/.exec(v);
    return !!m && (Math.abs(parseFloat(m[1])) < 0.02 || Math.abs(parseFloat(m[2])) < 0.02);
  }
  function showing(el) {   // on the page, and not inside a graphic that is off
    if (!el.isConnected) return false;
    var cs = getComputedStyle(el);
    if (cs.visibility !== 'visible' || cs.display === 'none') return false;
    for (var p = el; p && p !== document.body; p = p.parentElement) {
      if (p.classList.contains('off')) return false;
      if (p !== el && getComputedStyle(p).display === 'none') return false;
    }
    return true;
  }
  function state(el) { return el.className + '|' + (el.parentElement ? el.parentElement.className : ''); }
  function release(el) {
    var h = held.get(el);
    if (!h) return;
    h.props.forEach(function (css) { el.style.removeProperty(css); });
    held.delete(el);
  }

  function note(el, frames, opts, a) {
    var o = typeof opts === 'number' ? { duration: opts } : (opts || {});
    release(el);                                     // it's being animated again: let go of anything held on screen
    var n = ++seq, it = o.iterations == null ? 1 : +o.iterations, dur = +o.duration || 0;
    if (!isFinite(it) || !isFinite(dur)) return;     // looping: nothing to wait for
    var rec = { el: el, a: a, n: n, cancelled: false, nudged: false, pseudo: !!o.pseudoElement, props: [],
                end: (+o.delay || 0) + dur * it + (+o.endDelay || 0) };
    rec.due = Date.now() + rec.end + GRACE;
    if (!rec.pseudo && Array.isArray(frames) && frames.length >= 2) {
      var first = frames[0] || {}, last = frames[frames.length - 1] || {}, lat = latest.get(el);
      if (!lat) latest.set(el, lat = {});
      PROPS.forEach(function (p) {
        if (first[p[0]] == null || last[p[0]] == null) return;
        lat[p[1]] = n;                               // a later animation of the same property takes over
        if (String(first[p[0]]) !== String(last[p[0]])) rec.props.push({ css: p[1], first: first[p[0]], last: last[p[0]] });
      });
    }
    try { a.addEventListener('cancel', function () { rec.cancelled = true; }); } catch (e) {}
    recs.push(rec);
  }

  function check(rec) {
    var el = rec.el, a = rec.a;
    if (rec.cancelled || !el.isConnected) return;
    // still going well after it should have ended: finish it, which runs what the page does at the end
    if (!rec.nudged && a.playState !== 'finished' && a.playState !== 'idle') {
      rec.nudged = true;
      var at = Math.round(+a.currentTime || 0);
      try { a.finish(); } catch (e) { return; }
      G.fixes++;
      say(where(el) + ': its animation didn\'t finish (' + a.playState + ' at ' + at + ' of ' + Math.round(rec.end) + ' ms): finished by the page; browser ' + browser());
      rec.due = Date.now() + 300;                    // then look at where that left the part
      recs.push(rec);
      return;
    }
    if (!rec.props.length || !showing(el)) return;
    var cs = getComputedStyle(el), lat = latest.get(el) || {}, bad = [];
    rec.props.forEach(function (p) {
      if (lat[p.css] !== rec.n) return;              // animated again since: that one decides
      var now = cs.getPropertyValue(p.css), first = canon(p.css, p.first), last = canon(p.css, p.last);
      // it started hidden, was meant to end showing, and is hidden now
      if (hides(p.css, first) && !hides(p.css, last) && hides(p.css, now) && now !== last) bad.push({ css: p.css, now: now, last: p.last });
    });
    if (!bad.length) return;
    var anims = [];
    try { anims = el.getAnimations().map(function (x) { return x.playState; }); } catch (e) {}
    try { el.getAnimations().forEach(function (x) { x.cancel(); }); } catch (e) {}
    // !important: a leftover animation the browser doesn't list still beats a plain inline style (the ticker, Nov 8)
    bad.forEach(function (b) { el.style.setProperty(b.css, String(b.last), 'important'); });
    held.set(el, { props: bad.map(function (b) { return b.css; }), state: state(el), verify: Date.now() + 1000 });
    G.fixes++;
    say(where(el) + ': left hidden after coming on (' + bad.map(function (b) { return b.css + ' ' + b.now; }).join(', ') +
        '): put on screen; anims ' + (anims.length ? anims.join(', ') : 'none') + '; browser ' + browser());
  }

  function sweep() {
    if (!G.on || document.hidden) return;
    var now = Date.now(), due = [], keep = [];
    recs.forEach(function (r) { (r.due <= now ? due : keep).push(r); });
    recs = keep;
    due.forEach(function (r) { try { check(r); } catch (e) {} });
    held.forEach(function (h, el) {
      try {
        if (!showing(el) || state(el) !== h.state) return release(el);       // its graphic went off, or the page changed it
        if (h.verify && now >= h.verify) {
          h.verify = 0;
          var cs = getComputedStyle(el), still = h.props.filter(function (css) { return hides(css, cs.getPropertyValue(css)); });
          if (still.length) say(where(el) + ': still hidden after the fix (' + still.join(', ') + ')');
        }
      } catch (e) {}
    });
  }

  Element.prototype.animate = function (frames, opts) {
    var a = real.apply(this, arguments);
    if (G.on) { try { note(this, frames, opts, a); } catch (e) {} }
    return a;
  };
  setInterval(sweep, SWEEP);
})();
