// Builds the GLRHUB.APP logo as SVG files in out/: the goat head, a leaning red slash, then GLRHUB.APP with a smaller
// .APP. The letters are shapes read from Roboto Black Italic (glyphs.mjs), so no font is needed to show the logo.
// The goat head is the picture out/goat-head-white.png (cut from goat-white.webp by crop.html), put inside the file.
// Run from this folder: node make-logo.mjs
import fs from "node:fs";
import { loadFont, textPath } from "./glyphs.mjs";

const RED = "#e5262c", DARK = "#121214";
const font = loadFont("font-download/Roboto-BlackItalic.ttf");
const png = f => `data:image/png;base64,${fs.readFileSync(f).toString("base64")}`;
const r = v => Math.round(v * 100) / 100;

// Everything is measured from the goat head's width, 1000 units (the same proportions as the chosen preview).
const GOAT_W = 1000, GOAT_H = r(1000 * 1286 / 1313), MID = GOAT_H / 2;
const GAP = 150, SLASH_W = 75, SLASH_H = 780, SLASH_PAD = 40, SIZE = 580, APP = 0.62;
const slashX = GOAT_W + GAP + SLASH_PAD, textX = slashX + SLASH_W + SLASH_PAD + GAP;
// where the letters sit so the line of text is centred on the head, as a browser centres it
const baseline = MID - SIZE / 2 + ((1 - (font.ascent - font.descent) / font.upm) / 2 + font.ascent / font.upm) * SIZE;

function logo({ ink, goat, bg = null, pad = 90 }) {
  const glr = textPath(font, "GLR", textX, baseline, SIZE, SIZE * 0.02);
  const hub = textPath(font, "HUB", glr.end, baseline, SIZE, SIZE * 0.02);
  const app = textPath(font, ".APP", hub.end, baseline, SIZE * APP, SIZE * APP * 0.04);
  const right = app.end - SIZE * APP * 0.04, w = r(right + pad * 2), h = r(GOAT_H + pad * 2), cx = slashX + SLASH_W / 2;
  return { w, h, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="${-pad} ${-pad} ${w} ${h}" width="${w}" height="${h}" role="img" aria-label="GLRHUB.APP">
<title>GLRHUB.APP</title>${bg ? `\n<rect x="${-pad}" y="${-pad}" width="${w}" height="${h}" fill="${bg}"/>` : ""}
<image href="${png(goat)}" x="0" y="0" width="${GOAT_W}" height="${GOAT_H}"/>
<rect x="${slashX}" y="${r(MID - SLASH_H / 2)}" width="${SLASH_W}" height="${SLASH_H}" rx="14" fill="${RED}" transform="translate(${cx} ${MID}) skewX(-12) translate(${-cx} ${-MID})"/>
<path fill="${ink}" d="${glr.d}"/>
<path fill="${RED}" d="${hub.d}"/>
<path fill="${ink}" d="${app.d}"/>
</svg>\n` };
}

// a square icon: the goat head on a rounded plate
function icon({ plate, goat }) {
  const S = 1000, gw = 640, gh = r(gw * 1286 / 1313);
  return { w: S, h: S, svg: `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${S} ${S}" width="${S}" height="${S}" role="img" aria-label="GLR HUB">
<title>GLR HUB</title>
<rect width="${S}" height="${S}" rx="220" fill="${plate}"/>
<image href="${png(goat)}" x="${(S - gw) / 2}" y="${r((S - gh) / 2)}" width="${gw}" height="${gh}"/>
</svg>\n` };
}

const files = {
  "glrhub-app-logo.svg": logo({ ink: "#ececec", goat: "out/goat-head-white.png" }),                       // clear background, for dark surfaces
  "glrhub-app-logo-on-dark.svg": logo({ ink: "#ececec", goat: "out/goat-head-white.png", bg: DARK, pad: 160 }),
  // for the site header: tight to the drawing, with a small goat picture inside so the file stays small
  "header-logo-dark.svg": logo({ ink: "#ececec", goat: "out/goat-head-white-240.png", pad: 12 }),
  "header-logo-light.svg": logo({ ink: "#141414", goat: "out/goat-head-black-240.png", pad: 12 }),
  "glrhub-icon-red.svg": icon({ plate: RED, goat: "out/goat-head-white.png" }),
  "glrhub-icon-dark.svg": icon({ plate: DARK, goat: "out/goat-head-white.png" }),
};
const sizes = {};
for (const [name, f] of Object.entries(files)) { fs.writeFileSync(`out/${name}`, f.svg); sizes[name] = [f.w, f.h]; console.log(name, f.w, "x", f.h, Math.round(f.svg.length / 1024) + " KB"); }
fs.writeFileSync("out/sizes.json", JSON.stringify(sizes));
