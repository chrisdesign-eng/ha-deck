"""Build the bundled 3D floor plan (public/vendor/sample.glb) from a plain description: rooms, walls, doors,
windows and furniture as boxes and cylinders. No dependencies beyond the standard library.

Layout: the house_3d floor plan (12.4 x 9.9 m, five rooms, living room, hall, bathroom, stair hall and a long
balcony), furnished in the style of the reference model: walls 1.75 m high with a darker cap so rooms read from
above, light floors, white and wood furniture, warm lamp shades (material name "warm_light", which the panel
lights up when the lamp is on) and glass panes (material name "glass", drawn see-through by the panel).

Coordinates are metres with y up: x runs left to right, z from the back wall (0) to the front (9.9).
Usage: python3 web/tools/make-house.py public/vendor/sample.glb   then   python3 web/build.py
"""
import json, math, struct, sys

H = 1.75          # wall height: high enough to read as rooms, low enough to see into them from above
CAP = 0.03        # dark cap on top of every wall

MATS = {  # name: (r, g, b, roughness, metalness)
    'shell': (.95, .95, .94, .8, 0), 'tile': (.91, .90, .88, .7, 0), 'light_wood': (.90, .84, .73, .65, 0),
    'bath': (.86, .90, .92, .5, 0), 'walls': (.88, .88, .87, .85, 0), 'edge': (.54, .58, .60, .7, 0),
    'glass': (.67, .83, .84, .1, 0), 'metal': (.55, .57, .58, .35, .6), 'dark_wood': (.55, .42, .30, .6, 0),
    'rug': (.85, .83, .80, .95, 0), 'white': (1, 1, .98, .5, 0), 'cream': (.91, .87, .81, .9, 0),
    'fabric': (.80, .76, .69, .95, 0), 'pillow': (.98, .98, .96, .95, 0), 'warm_light': (1, .9, .69, .4, 0),
    'wood': (.84, .75, .62, .6, 0), 'marble': (.95, .94, .92, .3, 0), 'dark': (.25, .28, .29, .6, 0),
    'black': (.14, .15, .15, .4, 0), 'soil': (.42, .35, .27, 1, 0), 'plant': (.41, .53, .36, .8, 0),
    'screen': (.20, .22, .24, .2, 0), 'brass': (.76, .63, .44, .4, .5), 'blue': (.62, .74, .84, .9, 0),
}
GEO = {k: ([], [], []) for k in MATS}   # positions, normals, indices per material


def box(mat, x0, x1, y0, y1, z0, z1):
    P, N, I = GEO[mat]
    faces = [((1, 0, 0), [(x1, y0, z0), (x1, y1, z0), (x1, y1, z1), (x1, y0, z1)]),
             ((-1, 0, 0), [(x0, y0, z1), (x0, y1, z1), (x0, y1, z0), (x0, y0, z0)]),
             ((0, 1, 0), [(x0, y1, z0), (x0, y1, z1), (x1, y1, z1), (x1, y1, z0)]),
             ((0, -1, 0), [(x0, y0, z1), (x0, y0, z0), (x1, y0, z0), (x1, y0, z1)]),
             ((0, 0, 1), [(x1, y0, z1), (x1, y1, z1), (x0, y1, z1), (x0, y0, z1)]),
             ((0, 0, -1), [(x0, y0, z0), (x0, y1, z0), (x1, y1, z0), (x1, y0, z0)])]
    for n, vs in faces:
        b = len(P); P.extend(vs); N.extend([n] * 4); I.extend([b, b + 1, b + 2, b, b + 2, b + 3])


def cyl(mat, cx, cz, r, y0, y1, seg=20, r1=None):
    P, N, I = GEO[mat]; r1 = r if r1 is None else r1
    for k in range(seg):
        a0, a1 = 2 * math.pi * k / seg, 2 * math.pi * (k + 1) / seg
        c0, s0, c1, s1 = math.cos(a0), math.sin(a0), math.cos(a1), math.sin(a1)
        am = (a0 + a1) / 2; n = (math.cos(am), 0, math.sin(am))
        b = len(P)
        P.extend([(cx + r * c0, y0, cz + r * s0), (cx + r1 * c0, y1, cz + r1 * s0), (cx + r1 * c1, y1, cz + r1 * s1), (cx + r * c1, y0, cz + r * s1)])
        N.extend([n] * 4); I.extend([b, b + 2, b + 1, b, b + 3, b + 2])
        b = len(P); P.extend([(cx, y1, cz), (cx + r1 * c1, y1, cz + r1 * s1), (cx + r1 * c0, y1, cz + r1 * s0)]); N.extend([(0, 1, 0)] * 3); I.extend([b, b + 1, b + 2])
        b = len(P); P.extend([(cx, y0, cz), (cx + r * c0, y0, cz + r * s0), (cx + r * c1, y0, cz + r * s1)]); N.extend([(0, -1, 0)] * 3); I.extend([b, b + 1, b + 2])


def wall(x0, x1, z0, z1, windows=(), along='x'):
    """A wall box; windows are (start, end, sill, head) spans along its length, filled with glass."""
    lo, hi = (x0, x1) if along == 'x' else (z0, z1)
    cuts = sorted(windows); pos = lo
    def seg(a, b, y0, y1, mat='walls'):
        if b - a < 1e-6: return
        if along == 'x': box(mat, a, b, y0, y1, z0, z1)
        else: box(mat, x0, x1, y0, y1, a, b)
    for a, b, sill, head in cuts:
        seg(pos, a, 0, H)
        seg(a, b, 0, sill); seg(a, b, head, H)
        m = ((z0 + z1) / 2) if along == 'x' else ((x0 + x1) / 2)
        if along == 'x': box('glass', a, b, sill, head, m - .02, m + .02)
        else: box('glass', m - .02, m + .02, sill, head, a, b)
        box('metal', *( (a, b, sill - .02, sill, z0, z1) if along == 'x' else (x0, x1, sill - .02, sill, a, b) ))
        pos = b
    seg(pos, hi, 0, H)
    if along == 'x': box('edge', x0 - .005, x1 + .005, H, H + CAP, z0 - .005, z1 + .005)
    else: box('edge', x0 - .005, x1 + .005, H, H + CAP, z0 - .005, z1 + .005)


def bed(x0, x1, z0, z1, head='x1', pillows=2, duvet='fabric'):
    box('wood', x0, x1, 0, .3, z0, z1); box('white', x0 + .03, x1 - .03, .3, .48, z0 + .03, z1 - .03)
    L = (x1 - x0) if head in ('x0', 'x1') else (z1 - z0); W = (z1 - z0) if head in ('x0', 'x1') else (x1 - x0)
    if head == 'x1':
        box(duvet, x0 + .02, x1 - .5, .48, .53, z0 + .02, z1 - .02); box('wood', x1 - .08, x1, 0, .95, z0, z1)
        for k in range(pillows): w = (W - .2) / pillows; box('pillow', x1 - .45, x1 - .12, .48, .62, z0 + .1 + k * w + .04, z0 + .1 + (k + 1) * w - .04)
    elif head == 'z0':
        box(duvet, x0 + .02, x1 - .02, .48, .53, z0 + .5, z1 - .02); box('wood', x0, x1, 0, .95, z0, z0 + .08)
        for k in range(pillows): w = (W - .2) / pillows; box('pillow', x0 + .1 + k * w + .04, x0 + .1 + (k + 1) * w - .04, .48, .62, z0 + .12, z0 + .45)


def lamp(cx, cz, y0):
    cyl('brass', cx, cz, .02, y0, y0 + .2, 8); cyl('warm_light', cx, cz, .14, y0 + .2, y0 + .42, 20, .09)


def floor_lamp(cx, cz):
    cyl('metal', cx, cz, .14, 0, .03, 16); cyl('metal', cx, cz, .015, 0, 1.35, 8); cyl('warm_light', cx, cz, .2, 1.3, 1.6, 20, .13)


def plant(cx, cz, s=1):
    cyl('white', cx, cz, .2 * s, 0, .38 * s, 18, .16 * s); cyl('soil', cx, cz, .17 * s, .38 * s, .4 * s, 14)
    for k in range(6):
        a = k * math.pi / 3
        box('plant', cx + math.cos(a) * .05 - .06, cx + math.cos(a) * .32 * s + .06, .42 * s, .48 * s + .05 * (k % 2), cz + math.sin(a) * .05 - .06, cz + math.sin(a) * .32 * s + .06)
    cyl('plant', cx, cz, .12 * s, .4 * s, .85 * s, 10, .02)


def chair(cx, cz, face='z0', mat='fabric'):
    box(mat, cx - .23, cx + .23, .42, .48, cz - .23, cz + .23)
    for dx in (-.19, .19):
        for dz in (-.19, .19): box('metal', cx + dx - .02, cx + dx + .02, 0, .42, cz + dz - .02, cz + dz + .02)
    if face == 'z0': box(mat, cx - .23, cx + .23, .48, .9, cz + .19, cz + .23)
    elif face == 'z1': box(mat, cx - .23, cx + .23, .48, .9, cz - .23, cz - .19)
    elif face == 'x0': box(mat, cx + .19, cx + .23, .48, .9, cz - .23, cz + .23)
    else: box(mat, cx - .23, cx - .19, .48, .9, cz - .23, cz + .23)


def table(x0, x1, z0, z1, h=.75, top='wood'):
    box(top, x0, x1, h - .04, h, z0, z1)
    for x in (x0 + .05, x1 - .09):
        for z in (z0 + .05, z1 - .09): box('metal', x, x + .04, 0, h - .04, z, z + .04)


# ---------------- base and floors ----------------
box('shell', -.35, 12.75, -.32, -.14, -.35, 10.25)
FLOORS = [('tile', 0, 2.9, 0, 3.8),           # kitchen
          ('light_wood', 0, 2.9, 3.8, 7.8),   # study
          ('tile', 2.9, 6.7, 0, 6.5),         # living
          ('light_wood', 6.7, 9.6, 0, 3.8),   # main bedroom
          ('light_wood', 6.7, 9.6, 3.8, 7.8), # second bedroom
          ('light_wood', 9.6, 12.3, 0, 3.8),  # kids room
          ('tile', 9.6, 10.75, 3.8, 7.4),     # hall
          ('bath', 10.75, 12.3, 3.8, 7.4),    # bathroom
          ('tile', 9.6, 12.3, 7.4, 9.8),      # stair hall (entrance)
          ('tile', 0, 9.6, 7.8, 9.8),         # balcony
          ('tile', 2.9, 6.7, 6.5, 7.8)]       # passage below the living room
for m, x0, x1, z0, z1 in FLOORS: box(m, x0, x1, -.14, 0, z0, z1)
# door sills
for x0, x1, z0, z1 in [(2.842, 2.957, .55, 1.15), (6.642, 6.758, .55, 1.15), (2.842, 2.957, 6.9, 7.45), (6.0, 6.55, 6.443, 6.557),
                       (6.642, 6.758, 6.8, 7.35), (9.542, 9.658, 8.17, 8.77), (9.8, 10.35, 7.343, 7.457), (9.86, 10.3, 3.743, 3.858)]:
    box('dark_wood', x0, x1, .002, .02, z0, z1)

# ---------------- walls (door gaps as in the source plan; glass where there are windows) ----------------
wall(-.09, 12.39, -.09, .09, [(.6, 2.3, 1.0, 1.6), (3.5, 6.1, .6, 1.6), (7.3, 9.0, .6, 1.6), (10.2, 11.7, .8, 1.6)])   # back
wall(-.09, .09, -.09, 9.89, [(4.6, 6.6, .8, 1.6)], along='z')                                                         # left
wall(12.21, 12.39, -.09, 9.89, [(1.0, 2.7, .8, 1.6), (5.2, 6.2, 1.2, 1.6)], along='z')                               # right
wall(-.09, 9.75, 9.71, 9.89, [(.4, 3.0, .45, 1.6), (3.3, 6.2, .45, 1.6), (6.5, 9.1, .45, 1.6)])                     # front, balcony glazing
wall(10.55, 12.39, 9.71, 9.89)                                                                                         # front, right of the entrance door
box('dark_wood', 9.75, 10.55, 0, H, 9.74, 9.80); box('brass', 10.42, 10.47, .95, 1.0, 9.66, 9.74)                    # front door
box('edge', 9.745, 10.555, H, H + CAP, 9.705, 9.895)
for x0, x1, z0, z1 in [(2.845, 2.955, -.055, .605), (2.845, 2.955, 1.095, 6.555), (2.845, 2.955, 7.395, 7.855), (-.055, 2.955, 3.745, 3.855),
                       (-.055, 2.955, 7.745, 7.855), (2.845, 6.055, 6.445, 6.555), (6.495, 6.755, 6.445, 6.555), (6.645, 6.755, -.055, .605),
                       (6.645, 6.755, 1.095, 6.855), (6.645, 6.755, 7.295, 7.855), (6.645, 9.655, 3.745, 3.855), (6.645, 9.655, 7.745, 7.855),
                       (9.545, 9.655, -.055, 3.855), (9.545, 9.655, 3.745, 7.455), (10.695, 10.805, 4.495, 7.455), (10.295, 12.355, 3.745, 3.855),
                       (9.545, 9.855, 3.745, 3.855), (9.545, 9.855, 7.345, 7.455), (10.295, 12.355, 7.345, 7.455), (9.545, 9.655, 7.345, 8.225),
                       (9.545, 9.655, 8.715, 9.855)]:
    wall(x0, x1, z0, z1)

# ---------------- kitchen (room1) ----------------
box('white', .1, 2.3, 0, .86, .1, .68); box('marble', .1, 2.32, .86, .9, .1, .7)                       # back counter
box('white', .1, .68, 0, .86, .68, 2.6); box('marble', .1, .7, .86, .9, .68, 2.6)                       # side counter
box('black', .16, .62, .9, .912, 1.55, 2.25); cyl('dark', .39, 1.72, .1, .912, .92, 16); cyl('dark', .39, 2.08, .1, .912, .92, 16)  # hob
box('metal', 1.2, 1.75, .88, .905, .18, .6)                                                              # sink
box('white', .1, .76, 0, 1.7, 2.7, 3.4); box('metal', .74, .76, .9, 1.3, 2.75, 2.8)                      # fridge
table(1.35, 2.35, 2.25, 3.15); chair(1.85, 2.0, 'z1', 'wood'); chair(1.85, 3.4, 'z0', 'wood')
cyl('metal', .45, .4, .08, .9, 1.12, 14)                                                                  # kettle
cyl('white', .4, 1.2, .14, .9, 1.12, 16)                                                                  # rice cooker

# ---------------- study (room2) ----------------
table(.12, .78, 4.55, 6.25); box('screen', .16, .22, .82, 1.22, 5.0, 5.8); box('black', .2, .26, .76, .82, 5.3, 5.5)
chair(1.05, 5.4, 'x1'); lamp(.45, 4.8, .75)
box('wood', 2.4, 2.8, 0, 1.6, 3.95, 5.8)
for y in (.4, .8, 1.2): box('cream', 2.42, 2.78, y, y + .03, 3.97, 5.78)
box('rug', 1.0, 2.2, .002, .015, 4.6, 6.6)
box('fabric', .25, 1.0, 0, .42, 6.75, 7.5); box('fabric', .25, .38, .42, .85, 6.75, 7.5); floor_lamp(1.25, 7.45)

# ---------------- living room ----------------
box('rug', 3.8, 5.45, .002, .015, 1.8, 4.8)
box('wood', 3.0, 3.45, 0, .45, 2.2, 4.4); box('black', 3.02, 3.08, .58, 1.36, 2.38, 4.22); box('screen', 3.081, 3.09, .62, 1.32, 2.42, 4.18)
box('dark', 3.15, 3.35, .45, .75, 3.95, 4.25)                                                              # speaker
box('fabric', 5.6, 6.5, 0, .42, 2.0, 4.6); box('fabric', 6.22, 6.55, .42, .86, 2.0, 4.6)                   # sofa
box('fabric', 5.6, 6.5, .42, .62, 1.85, 2.0); box('fabric', 5.6, 6.5, .42, .62, 4.6, 4.75)
for z in (2.2, 2.95, 3.7): box('pillow', 6.0, 6.2, .42, .78, z, z + .55)
box('wood', 4.3, 5.0, 0, .36, 2.75, 3.85); box('marble', 4.28, 5.02, .36, .4, 2.73, 3.87)                  # coffee table
box('fabric', 4.3, 4.95, 0, .42, 5.0, 5.6); box('fabric', 4.3, 4.95, .42, .82, 5.5, 5.6)                   # armchair
box('wood', 3.1, 5.6, 0, .75, 6.08, 6.42)                                                                  # sideboard
floor_lamp(6.3, 1.45); plant(3.4, 1.6); plant(6.25, 5.85, .9)
box('white', 3.6, 4.6, 1.38, 1.66, .1, .34)                                                                # air conditioner
box('cream', 3.3, 3.48, .1, 1.62, .1, .2); box('cream', 6.12, 6.3, .1, 1.62, .1, .2)                      # curtains
cyl('dark', 3.45, 5.85, .17, 0, .09, 20)                                                                   # robot vacuum

# ---------------- main bedroom (room3) ----------------
bed(7.5, 9.48, 1.05, 2.75, 'x1')
box('wood', 9.02, 9.47, 0, .5, .55, 1.0); lamp(9.25, .78, .5); box('wood', 9.02, 9.47, 0, .5, 2.8, 3.25); lamp(9.25, 3.03, .5)
box('wood', 6.8, 7.4, 0, 1.7, 1.6, 3.65); box('brass', 6.79, 6.8, .8, 1.0, 2.55, 2.7)                    # wardrobe
box('rug', 7.6, 8.9, .002, .015, 2.85, 3.6)
box('white', 7.8, 8.8, 1.38, 1.66, .1, .34); box('cream', 7.12, 7.3, .1, 1.62, .1, .2); box('cream', 9.02, 9.2, .1, 1.62, .1, .2)
cyl('white', 7.65, 3.45, .15, 0, .62, 18); cyl('white', 8.8, 3.45, .13, 0, .42, 18)                        # purifier, humidifier

# ---------------- second bedroom (room4) ----------------
bed(7.45, 8.95, 3.9, 5.95, 'z0', duvet='cream')
box('wood', 9.0, 9.45, 0, .5, 3.95, 4.4); lamp(9.22, 4.18, .5)
box('wood', 7.6, 9.45, 0, 1.7, 7.15, 7.7); box('rug', 7.3, 9.1, .002, .015, 6.0, 6.9)

# ---------------- kids room (room5) ----------------
bed(11.25, 12.15, .3, 2.25, 'z0', 1, duvet='blue')
box('wood', 11.65, 12.15, 0, .45, 2.35, 2.75); lamp(11.9, 2.55, .45)
table(9.72, 10.27, .9, 2.1, .7); chair(10.55, 1.5, 'x1', 'blue')
box('blue', 10.3, 11.1, .002, .015, 2.4, 3.4); box('wood', 9.7, 10.15, 0, 1.1, .12, .62)
box('white', 10.35, 11.15, 1.38, 1.66, .1, .34)

# ---------------- bathroom ----------------
box('white', 11.6, 12.18, 0, .82, 4.05, 5.1); box('marble', 11.58, 12.2, .82, .86, 4.03, 5.12); cyl('white', 11.9, 4.58, .17, .86, .9, 20)
box('glass', 12.16, 12.19, 1.0, 1.6, 4.1, 5.05)                                                            # mirror
box('white', 11.95, 12.18, 0, .8, 5.35, 5.85); cyl('white', 11.75, 5.6, .2, 0, .42, 20)                    # toilet
box('glass', 10.85, 12.2, 0, 1.6, 6.15, 6.19); box('white', 10.85, 12.2, .002, .06, 6.2, 7.3)              # shower
cyl('metal', 12.1, 7.2, .015, 0, 1.6, 8)
box('white', 10.84, 11.1, 1.0, 1.6, 4.9, 5.7)                                                              # water heater

# ---------------- stair hall (entrance) ----------------
for k in range(8):
    y = k * .13; box('cream', 10.65, 12.25, y - .005, y + .115, 7.44 + k * .26, 7.68 + k * .26)
box('metal', 10.6, 10.63, .98, 1.02, 7.45, 9.55)
for z in (7.5, 8.5, 9.5): box('metal', 10.6, 10.63, 0, 1.0, z, z + .03)
box('rug', 9.75, 10.5, .002, .015, 8.9, 9.6)

# ---------------- balcony ----------------
for x in (.3, 1.0):
    box('white', x, x + .62, 0, .85, 7.95, 8.55); cyl('dark', x + .31, 8.56, .2, .25, .55, 20)            # washer, dryer
box('metal', 3.0, 6.6, 1.55, 1.58, 9.15, 9.2); box('metal', 3.0, 6.6, 1.55, 1.58, 9.35, 9.4)               # clothes rack
plant(2.6, 9.3); plant(7.4, 9.3, 1.1); plant(8.9, 9.25, .9)
box('wood', 7.9, 8.6, 0, .42, 8.2, 8.9)                                                                     # bench

# ---------------- write the .glb ----------------
names = [k for k in MATS if GEO[k][0]]
binb = bytearray(); views = []; accs = []; meshes = []; mats = []
def add(data, fmt, target):
    off = len(binb); binb.extend(data); pad = (4 - len(binb) % 4) % 4; binb.extend(b'\0' * pad)
    views.append({'buffer': 0, 'byteOffset': off, 'byteLength': len(data), 'target': target}); return len(views) - 1
for i, k in enumerate(names):
    P, N, I = GEO[k]; r, g, b, rough, metal = MATS[k]
    mats.append({'name': k, 'pbrMetallicRoughness': {'baseColorFactor': [r, g, b, 1], 'roughnessFactor': rough, 'metallicFactor': metal}})
    pv = add(struct.pack(f'<{3*len(P)}f', *[c for v in P for c in v]), 'f', 34962)
    nv = add(struct.pack(f'<{3*len(N)}f', *[c for v in N for c in v]), 'f', 34962)
    iv = add(struct.pack(f'<{len(I)}I', *I), 'I', 34963)
    accs.append({'bufferView': pv, 'componentType': 5126, 'count': len(P), 'type': 'VEC3',
                 'min': [min(v[j] for v in P) for j in range(3)], 'max': [max(v[j] for v in P) for j in range(3)]})
    accs.append({'bufferView': nv, 'componentType': 5126, 'count': len(N), 'type': 'VEC3'})
    accs.append({'bufferView': iv, 'componentType': 5125, 'count': len(I), 'type': 'SCALAR'})
    meshes.append({'name': k, 'primitives': [{'attributes': {'POSITION': 3 * i, 'NORMAL': 3 * i + 1}, 'indices': 3 * i + 2, 'material': i}]})
gltf = {'asset': {'version': '2.0', 'generator': '寓控中枢 web/tools/make-house.py'}, 'scene': 0,
        'scenes': [{'nodes': [0]}], 'nodes': [{'name': 'house', 'children': list(range(1, len(names) + 1))}] + [{'name': k, 'mesh': i} for i, k in enumerate(names)],
        'meshes': meshes, 'materials': mats, 'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(binb)}]}
js = json.dumps(gltf, ensure_ascii=False, separators=(',', ':')).encode(); js += b' ' * ((4 - len(js) % 4) % 4)
out = struct.pack('<4sII', b'glTF', 2, 28 + len(js) + len(binb)) + struct.pack('<I4s', len(js), b'JSON') + js + struct.pack('<I4s', len(binb), b'BIN\0') + bytes(binb)
open(sys.argv[1] if len(sys.argv) > 1 else 'house.glb', 'wb').write(out)
print('meshes', len(names), 'triangles', sum(len(GEO[k][2]) // 3 for k in names), 'bytes', len(out))
