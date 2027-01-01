import json, sys
ui, eng, imp, gc, shp, how, out = sys.argv[1:8]
h = open(ui).read(); e = open(eng).read(); im = open(imp).read(); g = open(gc).read(); sh = open(shp).read(); ho = open(how).read()
assert all('</script' not in x for x in (e, im, g, sh, ho))
h = h.replace('/*ENGINE*/', e, 1).replace('/*IMPORTERS*/', im, 1).replace('/*GCODE*/', g, 1).replace('/*SHAPES*/', sh, 1).replace('/*HOWTO*/', ho, 1)
open(out, 'w').write(h); print(out, len(h))
