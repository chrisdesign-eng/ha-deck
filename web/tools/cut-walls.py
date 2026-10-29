"""Make a floor-plan model readable from above: cut full-height walls to a dollhouse height (1.1-1.2 m) and lighten them.
Used for the bundled public/vendor/sample.glb. Usage: python3 web/tools/cut-walls.py house.glb public/vendor/sample.glb
Then run python3 web/build.py, which embeds the model in the single-file version."""
import json, struct, sys
src, dst = sys.argv[1], sys.argv[2]
b = open(src, 'rb').read()
jl = struct.unpack_from('<I', b, 12)[0]
j = json.loads(b[20:20+jl])
bo = 20 + jl; bl = struct.unpack_from('<I', b, bo)[0]; binb = bytearray(b[bo+8:bo+8+bl])
acc, bvs = j['accessors'], j['bufferViews']
def view(ai):
    a = acc[ai]; v = bvs[a['bufferView']]; return v.get('byteOffset', 0) + a.get('byteOffset', 0), a['count']
OUTER, INNER = (222, 219, 212), (236, 234, 229)      # warm light greys: outer shell a step darker than partitions
done_pos, done_col = set(), set()
for m in j['meshes']:
    pr = m['primitives'][0]['attributes']; pa, ca = pr['POSITION'], pr['COLOR_0']
    if acc[pa]['max'][1] < 2.5: continue                 # floors, thresholds, stair treads stay as they are
    H = 1.2 if m['name'].startswith('outer_') else 1.1
    if pa not in done_pos:
        off, n = view(pa)
        for i in range(n):
            y = struct.unpack_from('<f', binb, off + i*12 + 4)[0]
            if y > 0.5: struct.pack_into('<f', binb, off + i*12 + 4, H)
        acc[pa]['max'][1] = H; done_pos.add(pa)
    if ca not in done_col:
        off, n = view(ca); c = OUTER if m['name'].startswith('outer_') else INNER
        for i in range(n): binb[off + i*4: off + i*4 + 3] = bytes(c)
        acc[ca]['max'][:3] = list(c); acc[ca]['min'][:3] = list(c); done_col.add(ca)
j['asset']['extras'] = {'note': 'walls cut to 1.1-1.2 m and lightened for the 寓控中枢 floor plan view'}
js = json.dumps(j, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
binb += b'\0' * ((4 - len(binb) % 4) % 4)
out = struct.pack('<4sII', b'glTF', 2, 12 + 8 + len(js) + 8 + len(binb)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(binb), b'BIN\0') + bytes(binb)
open(dst, 'wb').write(out); print('walls cut:', len(done_pos), 'colours:', len(done_col), 'bytes', len(out))
