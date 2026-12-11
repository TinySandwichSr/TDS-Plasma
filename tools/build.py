import json, sys
ui, eng, imp, gc, sample, out = sys.argv[1:7]
h = open(ui).read(); e = open(eng).read(); im = open(imp).read(); g = open(gc).read(); s = open(sample).read()
assert all('</script' not in x for x in (e, im, g))
h = h.replace('/*ENGINE*/', e, 1).replace('/*IMPORTERS*/', im, 1).replace('/*GCODE*/', g, 1).replace('/*SAMPLE*/', json.dumps(s).replace('<', '\\u003c'), 1)
open(out, 'w').write(h); print(out, len(h))
