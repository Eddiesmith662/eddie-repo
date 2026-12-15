# The GLRHUB.APP logo

The site's logo (Dec 2026): the Goat Locker Racing goat head, a leaning red slash, and GLRHUB.APP with a smaller .APP.

- `out/`: the finished files. `glrhub-app-logo.svg` (clear background, for dark surfaces), `glrhub-app-logo-on-dark.svg`,
  PNG copies at several widths, two square icons (`glrhub-icon-red`, `glrhub-icon-dark`), and the small
  `header-logo-dark.svg` / `header-logo-light.svg` the site's header uses.
- `goat-white.webp`: the goat head as Eddie supplied it (white, 2000 x 2000).
- `font-download/Roboto-BlackItalic.ttf`: the site's title font, from Google Fonts (free to use and to pass on, under
  the SIL Open Font License). Only used to read the letters' shapes; the logo files don't need it.

## Building it again

1. `crop.html` cuts the goat head out of `goat-white.webp`, and `render.html` draws the PNG copies. Both run in a
   browser and save through a small local server, so they need this folder served on this PC only.
2. `node make-logo.mjs` writes the SVG files in `out/` (`glyphs.mjs` reads the letter shapes from the font).
3. `node install-header.mjs` puts the header-size logo into `../src/assets.js` and `../src/themes.js`.

The other files (`all-three.svg`, `1-…`, `2-…`, `3-…`, `goat-ideas.*`, `glrhub-app.*`, `site-logo-preview.*`, `make.mjs`)
are the earlier ideas that led to this one. Nothing on the site uses them.
