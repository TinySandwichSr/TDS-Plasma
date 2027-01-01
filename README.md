# TDS Plasma

Phone and tablet app that turns a DXF into plasma G-code for the TDS Fab table
(OpenBuilds GRBL/BlackBox, torch height probe, 1.1 mm kerf). Open a DXF, SVG or flat-part STL (or an existing G-code program), scale, rotate,
pick the material, check the backplot, save the `.gcode`.

Live app: https://tinysandwichsr.github.io/TDS-Plasma/ — add it to your home screen; it works offline.

- `index.html`, `sw.js`, `manifest.json`, `icon-*.png`: the built app (served by GitHub Pages).
- `src/engine.js`: the conversion engine (JS port of the tds-plasma-gcode skill's `dxf2plasma.py`).
- `src/ui.html`: the app's page, before the engine and sample are inlined.
- `tools/`: build scripts and test DXFs.

Tables: a picker switches between the TDS table and a Langmuir CrossFire running FireControl. Langmuir files are in inches,
match the line patterns of Langmuir's own Fusion post (`tools/tests/check_langmuir.js` compares against real files), and save as `<name>_langmuir.nc`. Its cut settings start from the
PrimeWeld CUT60 chart and are not confirmed on a table yet. TDS table output is not affected by the Langmuir code.

Rebuild: `python3 tools/build.py src/ui.html src/engine.js src/importers.js src/gcode.js src/shapes.js src/howto.js src/posts.js /tmp/app.html && python3 tools/build_pwa.py /tmp/app.html .`

Tables: the TDS table and the Langmuir have their own writers in `src/engine.js`. Every other format (GRBL, Mach3, UCCNC, LinuxCNC
QtPlasmaC, MASSO, ArcDroid, Avid, Tormach 1300PL, Torchmate, ShopSabre) is a preset plus settings in `src/posts.js`. None of those has been run on a real table yet.

Public test page for every table: `tables-test/` on `main`, built with `python3 tools/build_pwa.py /tmp/app.html tables-test tables`
(copy `howto/` into it first). It keeps its own saved settings and offline cache.

Test cut and How to: words and rules are in `src/howto.js`; the clips are `howto/*.mp4`, made by `tools/clips/make.js`
(Chrome + ffmpeg). `sw.js` keeps them for offline use.

Feeds for 16 ga and 1/8 aluminum are confirmed. The others are starting points, and the G-code header says so.

## Ownership

Copyright (c) 2026 Mike Edwards. All rights reserved. This is not open source: see [LICENSE](LICENSE). The repo is public only so GitHub Pages can host the app.
