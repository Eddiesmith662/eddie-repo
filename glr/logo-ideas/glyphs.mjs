// Reads letter shapes out of a TrueType font file, so a logo's lettering can be drawn as shapes (no font needed to
// show it). Only what the logo needs: plain letters, their widths, no kerning. Used by make-logo.mjs.
import fs from "node:fs";

export function loadFont(file) {
  const b = fs.readFileSync(file), tables = {};
  for (let i = 0, n = b.readUInt16BE(4); i < n; i++) { const o = 12 + i * 16; tables[b.toString("latin1", o, o + 4)] = b.readUInt32BE(o + 8); }
  const need = t => { if (!(t in tables)) throw new Error(`font has no ${t} table`); return tables[t]; };
  const head = need("head"), upm = b.readUInt16BE(head + 18), longLoca = b.readInt16BE(head + 50) === 1;
  const hhea = need("hhea"), ascent = b.readInt16BE(hhea + 4), descent = b.readInt16BE(hhea + 6), nH = b.readUInt16BE(hhea + 34);
  const hmtx = need("hmtx"), loca = need("loca"), glyf = need("glyf");
  // the character map: a Windows Unicode table in format 4
  const cmap = need("cmap"); let sub = 0;
  for (let i = 0, n = b.readUInt16BE(cmap + 2); i < n; i++) { const o = cmap + 4 + i * 8; if (b.readUInt16BE(o) === 3 && b.readUInt16BE(o + 2) === 1) sub = cmap + b.readUInt32BE(o + 4); }
  if (!sub || b.readUInt16BE(sub) !== 4) throw new Error("font has no format 4 character map");
  const segX2 = b.readUInt16BE(sub + 6), endO = sub + 14, startO = endO + segX2 + 2, deltaO = startO + segX2, rangeO = deltaO + segX2;
  const glyphOf = code => {
    for (let i = 0; i < segX2; i += 2) {
      if (b.readUInt16BE(endO + i) < code) continue;
      const start = b.readUInt16BE(startO + i); if (start > code) return 0;
      const delta = b.readInt16BE(deltaO + i), range = b.readUInt16BE(rangeO + i);
      if (!range) return (code + delta) & 0xffff;
      const g = b.readUInt16BE(rangeO + i + range + (code - start) * 2);
      return g ? (g + delta) & 0xffff : 0;
    }
    return 0;
  };
  const advance = g => b.readUInt16BE(hmtx + Math.min(g, nH - 1) * 4);
  const offset = g => longLoca ? b.readUInt32BE(loca + g * 4) : b.readUInt16BE(loca + g * 2) * 2;
  // one glyph's outline: a list of closed contours, each a list of { x, y, on } points
  const contours = g => {
    const o0 = offset(g), o1 = offset(g + 1); if (o1 === o0) return [];
    let o = glyf + o0; const nC = b.readInt16BE(o);
    if (nC < 0) throw new Error("a letter built from other letters (composite glyph): not handled");
    o += 10; const ends = []; for (let i = 0; i < nC; i++, o += 2) ends.push(b.readUInt16BE(o));
    const nP = ends[nC - 1] + 1; o += 2 + b.readUInt16BE(o);
    const flags = []; while (flags.length < nP) { const f = b[o++]; flags.push(f); if (f & 8) for (let r = b[o++]; r > 0; r--) flags.push(f); }
    const read = (shortBit, sameBit) => { const out = []; let v = 0; for (const f of flags) { if (f & shortBit) { const d = b[o++]; v += f & sameBit ? d : -d; } else if (!(f & sameBit)) { v += b.readInt16BE(o); o += 2; } out.push(v); } return out; };
    const xs = read(2, 16), ys = read(4, 32), out = []; let s = 0;
    for (const e of ends) { out.push(xs.slice(s, e + 1).map((x, i) => ({ x, y: ys[s + i], on: !!(flags[s + i] & 1) }))); s = e + 1; }
    return out;
  };
  return { upm, ascent, descent, glyphOf, advance, contours };
}

// a contour as an SVG path: TrueType curves are quadratic, and two curve points in a row have a point half way between
const mid = (a, b) => ({ x: (a.x + b.x) / 2, y: (a.y + b.y) / 2, on: true });
export function contourPath(pts, put) {
  const n = pts.length; if (!n) return "";
  let start = pts.findIndex(p => p.on), first;
  if (start < 0) { first = mid(pts[n - 1], pts[0]); start = 0; } else { first = pts[start]; start++; }
  let d = `M${put(first)}`, ctrl = null;
  for (let i = 0; i < n + (first === pts[start - 1] ? 0 : 1); i++) {
    const p = pts[(start + i) % n];
    if (p === first) break;
    if (p.on) { d += ctrl ? `Q${put(ctrl)} ${put(p)}` : `L${put(p)}`; ctrl = null; }
    else { if (ctrl) { const m = mid(ctrl, p); d += `Q${put(ctrl)} ${put(m)}`; } ctrl = p; }
  }
  return d + (ctrl ? `Q${put(ctrl)} ${put(first)}` : "") + "Z";
}

// text as one path: starts at x, sits on the line at y (the baseline), `size` tall as a font size, `spacing` extra
// after each letter in the same units. Returns the path and where the text ends.
export function textPath(font, text, x, y, size, spacing = 0) {
  const k = size / font.upm, r = v => Math.round(v * 100) / 100; let d = "";
  for (const ch of text) {
    const g = font.glyphOf(ch.codePointAt(0)); if (!g) throw new Error(`the font has no "${ch}"`);
    const put = p => `${r(x + p.x * k)} ${r(y - p.y * k)}`;
    for (const c of font.contours(g)) d += contourPath(c, put);
    x += font.advance(g) * k + spacing;
  }
  return { d, end: x };
}
