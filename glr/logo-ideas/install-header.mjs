// Puts the header-size logo (out/header-logo-dark.svg and -light.svg) into the site: the two pictures go into
// src/assets.js, and the GLR theme's header in src/themes.js shows them. Run from this folder after make-logo.mjs:
//   node install-header.mjs
import fs from "node:fs";

const read = f => { const raw = fs.readFileSync(f, "utf8"); return { crlf: raw.includes("\r\n"), s: raw.replace(/\r\n/g, "\n") }; };
const write = (f, { crlf, s }) => fs.writeFileSync(f, crlf ? s.replace(/\n/g, "\r\n") : s);
const [W, H] = JSON.parse(fs.readFileSync("out/sizes.json", "utf8"))["header-logo-dark.svg"], shown = Math.round(56 * W / H);

// the pictures: replace them if they're already there, else add them before the closing brace
const a = read("../src/assets.js");
for (const mode of ["dark", "light"]) {
  const name = `glrhub-logo-${mode}.svg`, line = `  "${name}": { type: "image/svg+xml", data: "${fs.readFileSync(`out/header-logo-${mode}.svg`).toString("base64")}" },\n`;
  const at = a.s.indexOf(`  "${name}":`);
  if (at >= 0) a.s = a.s.slice(0, at) + line + a.s.slice(a.s.indexOf("\n", at) + 1);
  else { const end = a.s.lastIndexOf("};"); if (end < 0) throw new Error("assets.js: no closing brace"); a.s = a.s.slice(0, end) + line + a.s.slice(end); }
}
const note = ` * glrhub-logo-dark.svg, glrhub-logo-light.svg: the GLRHUB.APP logo for the GLR theme's header (Dec 2026): the goat head, a red\n *   slash and the name, white for dark mode and black for light. Built in logo-ideas/ (make-logo.mjs, then install-header.mjs).\n`;
if (!a.s.includes("glrhub-logo-dark.svg, glrhub-logo-light.svg")) { const k = " * series-<iRacing league id>.png"; if (!a.s.includes(k)) throw new Error("assets.js: note anchor"); a.s = a.s.replace(k, note + k); }
write("../src/assets.js", a);

// the header: the logo carries the name, so the separate GLR HUB text goes
const t = read("../src/themes.js");
const brand = /    brand: \(\) => `<img class="on-light"[^\n]*`,\n/;
if (!brand.test(t.s)) throw new Error("themes.js: header line not found");
t.s = t.s.replace(brand, () => "    brand: () => `<img class=\"on-light\" src=\"${BASE}/theme/glrhub-logo-light.svg\" alt=\"GLRHUB.APP\" width=\"" + shown + "\" height=\"56\"><img class=\"on-dark\" src=\"${BASE}/theme/glrhub-logo-dark.svg\" alt=\"GLRHUB.APP\" width=\"" + shown + "\" height=\"56\">`,\n");
write("../src/themes.js", t);
console.log(`installed: shown ${shown} x 56 in the header`);
