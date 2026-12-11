import json, sys
ui, eng, imp, sample, out = sys.argv[1:6]
h = open(ui).read(); e = open(eng).read(); im = open(imp).read(); s = open(sample).read()
assert '</script' not in e and '</script' not in im
h = h.replace('/*ENGINE*/', e, 1).replace('/*IMPORTERS*/', im, 1).replace('/*SAMPLE*/', json.dumps(s).replace('<', '\\u003c'), 1)
open(out, 'w').write(h); print(out, len(h))
