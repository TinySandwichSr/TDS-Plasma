# TDS Plasma

Phone and tablet app that turns a DXF into plasma G-code for the TDS Fab table
(OpenBuilds GRBL/BlackBox, torch height probe, 1.1 mm kerf). Open a DXF, SVG or flat-part STL (or an existing G-code program), scale, rotate,
pick the material, check the backplot, save the `.gcode`.

Live app: https://tinysandwichsr.github.io/TDS-Plasma/ — add it to your home screen; it works offline.

- `index.html`, `sw.js`, `manifest.json`, `icon-*.png`: the built app (served by GitHub Pages).
- `src/engine.js`: the conversion engine (JS port of the tds-plasma-gcode skill's `dxf2plasma.py`).
- `src/ui.html`: the app's page, before the engine and sample are inlined.
- `tools/`: build scripts and test DXFs.

Rebuild: `python3 tools/build.py src/ui.html src/engine.js src/importers.js src/gcode.js src/shapes.js /tmp/app.html && python3 tools/build_pwa.py /tmp/app.html .`

Feeds for 16 ga and 1/8 aluminum are confirmed. The others are starting points, and the G-code header says so.

## Hollowmoor Asylum: The Night Shift (game)

A night-guard survival horror game (with a gentle Little Buddy mode) lives in `night-watch/`, separate from the plasma app (its own manifest and service worker).

Play: https://tinysandwichsr.github.io/TDS-Plasma/night-watch/
