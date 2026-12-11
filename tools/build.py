import json, sys
ui, eng, sample, out = sys.argv[1:5]
h = open(ui).read(); e = open(eng).read(); s = open(sample).read()
assert '</script' not in e
h = h.replace('/*ENGINE*/', e, 1).replace('/*SAMPLE*/', json.dumps(s).replace('<', '\\u003c'), 1)
open(out, 'w').write(h); print(out, len(h))
