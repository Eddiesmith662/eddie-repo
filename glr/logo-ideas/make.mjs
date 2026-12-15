import fs from "node:fs";
const RED = "#e5262c";
const font = `font-family="Roboto, 'Arial Black', Arial, Helvetica, sans-serif" font-weight="900" font-style="italic"`;
// the wheel-hub mark: a ring, five lug holes and a centre cap, drawn around (0,0) with radius 50
const hub = (ink, bg) => {
  const lugs = [0, 1, 2, 3, 4].map(i => { const a = (-90 + i * 72) * Math.PI / 180; return `<circle cx="${(27 * Math.cos(a)).toFixed(2)}" cy="${(27 * Math.sin(a)).toFixed(2)}" r="6.5" fill="${bg}"/>`; }).join("");
  return `<circle r="50" fill="${RED}"/><circle r="40" fill="${ink}"/>${lugs}<circle r="11" fill="${RED}"/><circle r="4.5" fill="${bg}"/>`;
};
const L = { G: "M56 8H20Q8 8 8 20V60Q8 72 20 72H56V42H34", L: "M8 1V72H54", R: "M8 79V8H44Q56 8 56 20V30Q56 42 44 42H8M34 42L56 79", H: "M8 1V79M56 1V79M8 40H56", U: "M8 1V60Q8 72 20 72H44Q56 72 56 60V1", B: "M8 8V72H44Q56 72 56 60V52Q56 40 44 40H8M8 8H40Q52 8 52 20V28Q52 40 40 40" };
const letters = (t, x, c) => [...t].map((ch, i) => `<path d="${L[ch]}" transform="translate(${x + i * 76},0)" fill="none" stroke="${c}" stroke-width="14" stroke-linejoin="round"/>`).join("");
// GLR HUB, 480 wide and 80 tall before scaling, leaning forward
const mark = (x, y, k, ink) => `<g transform="translate(${x},${y}) scale(${k}) translate(0,80) skewX(-12) translate(0,-80)">${letters("GLR", 0, ink)}${letters("HUB", 252, RED)}</g>`;
const wordOld = (x, y, size, ink, anchor = "start") => `<text x="${x}" y="${y}" font-size="${size}" ${font} text-anchor="${anchor}" letter-spacing="-1"><tspan fill="${ink}">GLR</tspan><tspan fill="${RED}" dx="${size * 0.16}">HUB</tspan></text>`;
const svg = (w, h, inner, bg) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${w} ${h}" width="${w}" height="${h}">${bg ? `<rect width="${w}" height="${h}" fill="${bg}"/>` : ""}${inner}</svg>`;

// 1. Hub and wordmark, side by side, with three speed lines trailing the hub
const one = (ink, bg) => `<g transform="translate(86,70)"><g fill="${RED}"><rect x="-84" y="-22" width="30" height="7" rx="3.5"/><rect x="-78" y="-3.5" width="24" height="7" rx="3.5"/><rect x="-84" y="15" width="30" height="7" rx="3.5"/></g><g transform="translate(18,0)">${hub(ink, bg)}</g></g>${mark(172, 36, 0.86, ink)}`;
// 2. Badge: a rounded shield-like plate with a checkered strip and the wordmark stacked
const check = (x, y, n, s, ink) => Array.from({ length: n * 2 }, (_, i) => (i % n + Math.floor(i / n)) % 2 ? "" : `<rect x="${x + (i % n) * s}" y="${y + Math.floor(i / n) * s}" width="${s}" height="${s}" fill="${ink}"/>`).join("");
const two = (ink, bg) => `<path d="M20 14h300a14 14 0 0 1 14 14v84l-164 60L6 112V28a14 14 0 0 1 14-14z" fill="${bg}" stroke="${RED}" stroke-width="8" stroke-linejoin="round"/>${check(40, 30, 26, 10, ink)}${mark(38, 62, 0.54, ink)}<g transform="translate(170,138) scale(.3)">${hub(ink, bg)}</g>`;
// 3. The mark alone, for a browser tab, Discord server icon or app icon: the hub with GLR under it
const three = (ink, bg) => `<rect width="200" height="200" rx="36" fill="${bg}"/><g transform="translate(100,84) scale(1.25)">${hub(ink, bg)}</g>${mark(24, 158, 0.31, ink)}`;

const DARK = "#121214", LIGHT = "#ffffff";
const out = { "1-hub-wordmark": [620, 140, one], "2-badge": [340, 190, two], "3-icon": [200, 200, three] };
for (const [name, [w, h, f]] of Object.entries(out)) {
  fs.writeFileSync(`${name}-dark.svg`, svg(w, h, f("#ffffff", DARK), name === "3-icon" ? null : DARK));
  fs.writeFileSync(`${name}-light.svg`, svg(w, h, f("#141414", LIGHT), name === "3-icon" ? null : LIGHT));
}
// one sheet with all three, on dark and on light
const cell = (x, y, w, h, f, ink, bg) => `<g transform="translate(${x},${y})">${f(ink, bg)}</g>`;
const label = (x, y, t, c) => `<text x="${x}" y="${y}" font-size="15" font-family="Arial, Helvetica, sans-serif" fill="${c}">${t}</text>`;
const sheet = `<rect width="1000" height="560" fill="${DARK}"/><rect x="500" width="500" height="560" fill="${LIGHT}"/>` +
  [[DARK, "#ffffff", 0, "#a2a2a9"], [LIGHT, "#141414", 500, "#666"]].map(([bg, ink, x, c]) =>
    label(x + 30, 34, "1. Hub and name", c) + `<g transform="translate(${x + 24},50) scale(.73)">${one(ink, bg)}</g>` +
    label(x + 30, 214, "2. Badge", c) + cell(x + 30, 224, 340, 190, two, ink, bg) +
    label(x + 30, 444, "3. Icon", c) + `<g transform="translate(${x + 30},452) scale(.5)">${three(ink, bg === DARK ? "#1b1b1e" : "#f1f1f1")}</g>` +
    `<g transform="translate(${x + 150},452) scale(.25)">${three(ink, bg === DARK ? "#1b1b1e" : "#f1f1f1")}</g>`).join("");
fs.writeFileSync("all-three.svg", svg(1000, 560, sheet));
