"""The places: floor tile, pads, lights, props and the scenery behind the last row. First place: fair, the temple fair at blue hour."""
FLOOR = {'fair': (('#4d72f2', '#587df8'), ('#8d7bff', '#9c8bff'), '#3f63e6'), 'rail': (('#5468b8', '#5d72c4'), ('#7f8fe0', '#8b9bea'), '#44569f'), 'roof': (('#6c6fd0', '#7578da'), ('#8f86ee', '#9a92f6'), '#5659b4'), 'air': (('#a9c4f7', '#b4cdfb'), ('#8fb2f5', '#98baf8'), '#8aa9e6')}
def floor(p):
    if p in ('float', 'float-low'): return water(p)
    if p == 'beach': return shore()
    a, b, g = FLOOR[p]; slab((0, 0, -.3), (12, 14, .2), g, r=0, rough=.7)
    for i in range(-3, 5):
        for j in range(-5, 6): slab(((i - .5) * CW / 2, (j - .5) * CD / 3 , -.05), (CW / 4 - .03, CD / 6 - .03, .04), (b if j % 3 == 2 else a)[(i + j % 3) % 2], r=.05, rough=.6)
def water(p):
    """canal. Ripples repeat with the cell, so the tile has no seam"""
    lo = p.endswith('low'); slab((0, 0, -.3), (12, 14, .2), '#3fb2f2' if lo else '#2b7df0', r=0, rough=.3)
    for cx in range(-2, 3):
        for cy in range(-2, 3):
            for k, (x, y, w) in enumerate(((-.9, 1.7, .5), (.6, 1.1, .34), (-.2, .2, .6), (1.0, -.7, .42), (-1.0, -1.2, .36), (.2, -1.9, .5))): orb((cx * CW + x, cy * CD + y, -.1), (w, .045, .02), '#8fdcff' if lo else '#5fa8ff', rough=.4, emit=.25, sub=3)
            if lo: [orb((cx * CW + x, cy * CD + y, -.16), (rx, ry, .07), '#6fcaf8', rough=.6, sub=3) for x, y, rx, ry in ((-.7, .9, .6, .34), (.8, -1.5, .5, .3))]
def shore():
    """cool lilac-pink sand: shells and small dunes"""
    slab((0, 0, -.3), (12, 14, .2), '#e3c4f4', r=0, rough=.95)
    for cx in range(-2, 3):
        for cy in range(-2, 3):
            for x, y, w in ((-.9, 1.5, .6), (.7, .7, .5), (-.4, -.5, .7), (1.0, -1.6, .4)): orb((cx * CW + x, cy * CD + y, -.13), (w, .16, .05), '#ecd2f8', rough=.95, sub=3)
            for x, y, c in ((.2, 1.9, PINK), (-1.2, .1, W), (1.2, -.4, AQUA), (-.3, -1.9, GOLD)): orb((cx * CW + x, cy * CD + y, -.08), (.07, .05, .04), c, sub=2)
TBOX = (CW / 2, CW / 2, 65 / UNIT, 65 / UNIT)
PAD = {'plain': ('#a8b6ff', None), 'select': (GOLD, '#ff5f7a'), 'good': ('#35d6ff', '#1f8fff'), 'bad': ('#ff3d55', '#8f1a4c'), 'mark': ('#c79bff', '#7a3df0')}
def pad(k):
    a, b = PAD[k]; slab((0, .05, .0), (1.42, 1.35, .045), a, r=.1, rough=.5, emit=0 if k in ('plain', 'mark') else .35)
    if b: slab((0, .05, .03), (1.3, 1.23, .045), b, r=.08)
    if k == 'mark': sheet_flat((0, .05, .082), .62, '#ff8fd8'); [orb((x, y, .13), (.09, .09, .07), '#ffe14a', emit=2.2, sub=2) for x in (-1.2, 1.2) for y in (-1.1, 1.18)]
def sheet_flat(c, r, col):
    with F(c): sheet([(math.sin(math.pi * i / 5) * r * (.48 if i % 2 else 1), math.cos(math.pi * i / 5) * r * (.48 if i % 2 else 1)) for i in range(10)], col, th=.02, emit=.25)
def pad_next(): [slab((x, .05 + y, .02), (w, h, .03), '#dfe6ff', r=.02, emit=.2) for x, y, w, h in ((-1.05, 1.28, .3, .06), (0, 1.28, .3, .06), (1.05, 1.28, .3, .06), (-1.05, -1.28, .3, .06), (0, -1.28, .3, .06), (1.05, -1.28, .3, .06), (-1.36, .95, .06, .3), (-1.36, 0, .06, .3), (-1.36, -.95, .06, .3), (1.36, .95, .06, .3), (1.36, 0, .06, .3), (1.36, -.95, .06, .3))]; slab((0, .05, .04), (.42, .12, .05), GOLD, r=.04, emit=.4); slab((0, .05, .04), (.12, .42, .05), GOLD, r=.04, emit=.4)
BULB = ('#ffe14a', '#ff5fb0', '#5fe4ff', '#ffffff')
def pole(): cyl((0, 0, .08), .22, .08, '#7a8cff', r2=.16); rod((0, 0, 0), (0, 0, 3.5), .07, W); orb((0, 0, 3.62), (.2,) * 3, '#ffe9a0', emit=2.0); [star((0, -.1, 2.5), .26, PINK)()]
def swag(): rope((-CW / 2, 0, 3.5), (CW / 2, 0, 3.5), .42, .015, '#2a3a9c', n=8, bulbs=BULB[::-1] + BULB[:3], size=.1)
def swag_side(): rope((0, -CD / 2, 3.5), (0, CD / 2, 3.5), .5, .015, '#2a3a9c', n=8, bulbs=BULB[::-1] + BULB[:3], size=.1)
def crates(): [(slab((-.8 + .78 * i, 0, .2), (.36, .28, .2), COLS[i], r=.04), [orb((-.8 + .78 * i + (j % 3 - 1) * .21, .1 if j > 2 else -.1, .46), (.13,) * 3, COLS[(i + 3) % 6], rough=.4, sub=3) for j in range(6)]) for i in range(3)]
def planter(): cyl((0, 0, .2), .24, .2, PINK, r2=.3); [rod((0, 0, .36), (math.cos(a) * .42, math.sin(a) * .26, .95 + .16 * (i % 2)), .055, ('#1f8fe0', '#35b0ff')[i % 2]) for i, a in enumerate((0, 1.1, 2.2, 3.3, 4.4, 5.5))]; [orb((math.cos(a) * .3, math.sin(a) * .2 - .05, .95), (.1,) * 3, (GOLD, PINK)[i % 2], sub=3) for i, a in enumerate((.5, 2, 3.8, 5.2))]
def bench(): slab((0, 0, .34), (.75, .24, .05), RED, r=.03); slab((0, .22, .62), (.75, .05, .16), RED, r=.03); [slab((q * .6, 0, .16), (.05, .2, .16), W, r=.02) for q in (-1, 1)]
def bin_(): cyl((0, 0, .34), .24, .34, BLUE, r2=.28); cyl((0, 0, .7), .3, .05, W); orb((0, 0, .74), (.2, .2, .1), BLUE)
def table(): cyl((0, 0, .6), .55, .04, W); rod((0, 0, 0), (0, 0, .6), .05, STEEL); [cyl((math.cos(a) * .85, math.sin(a) * .7, .22), .2, .22, (RED, BLUE, GOLD)[i], r2=.22) for i, a in enumerate((.5, 2.6, 4.7))]; cup(.1, -.1, .64, ORA, .8); cup(-.18, .1, .64, PINK, .8)
def speaker(): slab((0, 0, .6), (.3, .28, .6), '#1c1f5c', r=.05); cyl((0, -.29, .38), .2, .02, '#5f78f0', rot=(90, 0, 0)); cyl((0, -.29, .86), .12, .02, '#5f78f0', rot=(90, 0, 0)); bulbs((-.24, -.28, 1.16), (.24, -.28, 1.16), 4, .04)
def ferris(x, y, z, turn=0):
    R = 3.5; c = (x, y, z)
    for q in (-1, 1): rod((x + q * 1.7, y, 0), c, .12, W)
    for i in range(16):
        a, b = ((j * math.pi / 8 + turn) for j in (i, i + 1)); [rod((x + math.cos(a) * r, y, z + math.sin(a) * r), (x + math.cos(b) * r, y, z + math.sin(b) * r), .08, '#ff4f88') for r in (R, R * .82)]; orb((x + math.cos(a) * R, y - .15, z + math.sin(a) * R), (.11,) * 3, ('#ffe14a', '#8ae9ff')[i % 2], emit=2.4, sub=2)
    for i in range(8):
        a = i * math.pi / 4 + turn; e = (x + math.cos(a) * R, y, z + math.sin(a) * R); rod(c, e, .05, '#ffd6ea'); p = (e[0], y - .2, e[2] - .5); cyl(p, .42, .2, COLS[i % 6], r2=.48); cyl((p[0], p[1], p[2] + .62), .5, .14, COLS[(i + 2) % 6], r2=.06); [rod((p[0] + q * .4, p[1], p[2]), (p[0] + q * .4, p[1], p[2] + .55), .03, W) for q in (-1, 1)]
    orb(c, (.34, .3, .34), '#ffe14a', emit=.7)
def tent(x, y, cols, R=2.0):
    cyl((x, y, .9), R * .86, .9, cols[2]); slab((x, y - R * .84, .7), (.55, .1, .7), '#16307a', r=.1)
    parasol((x, y, 1.9), R * 1.08, 1.9, cols[:2], 14); bulbs_ring(x, y - .0, 1.8, R * 1.1); rod((x, y, 3.8), (x, y, 4.6), .04, W); sheet_at((x, y, 4.55), [(0, 0), (.7, -.2), (0, -.42)], GOLD)
def bulbs_ring(x, y, z, R, n=18): [orb((x + math.cos(a) * R, y + math.sin(a) * R, z), (.08,) * 3, BULB[i % 4], emit=2.4, sub=2) for i, a in ((i, math.pi * 2 * i / n) for i in range(n))]
def stage(x, y):
    with F((x, y, 0), zoom=1.12):
        slab((0, .1, .22), (2.0, 1.15, .22), '#6a3df0', r=.08); slab((0, -1.06, .22), (1.9, .03, .13), '#ff4fa3', r=.02, emit=.6); slab((0, 1.0, 1.7), (1.95, .08, 1.3), '#3a1fa8', r=.06); slab((0, .9, 2.95), (2.05, .16, .22), RED, r=.08); bulbs((-1.85, .72, 2.95), (1.85, .72, 2.95), 13, .08, BULB)
        for q in (-1, 1): slab((q * 1.7, .45, .95), (.24, .25, .5), '#1c1f5c', r=.05); cyl((q * 1.7, .19, .8), .16, .02, '#5f78f0', rot=(90, 0, 0)); cyl((q * 1.7, .19, 1.18), .1, .02, '#5f78f0', rot=(90, 0, 0)); rod((q * 1.95, .9, 0), (q * 1.95, .9, 3.1), .06, GOLD)
        star((0, .86, 2.1), .5, '#ffe14a')(); [star((q * .95, .86, 1.95), .22, PINK)() for q in (-1, 1)]
        with F((-.1, -.35, .44), yaw=-90): body(P(top='#ff3d88', bot=W, kind='dress', hs='long', hair=H3, item='mic'), arm=1.1, far=.9)
        with F((.85, .05, .44), yaw=-100): body(P(top=GOLD, hs='side', hair=H1, item='guitar'), arm=.4, far=.3)
        with F((-1.0, .25, .44), yaw=-80): cyl((.42, 0, .5), .3, .22, RED, rot=(0, 0, 0)); cyl((.42, 0, .74), .31, .03, W); body(P(top=BLUE, hs='spike', hair=H2), arm=.7, far=.6)
    lamp((x, y - .8, 2.6), '#ff7ae0', 70); lamp((x + 1.2, y - .6, 2.2), '#5fd8ff', 40)
def slide(x, y):
    """helter-skelter"""
    cyl((x, y, 1.9), .95, 1.9, W, r2=.6); [cyl((x, y, .5 + .9 * i), .92 - .075 * i * 1.0, .2, RED, r2=.88 - .075 * i) for i in range(4)]; parasol((x, y, 3.8), .95, 1.0, (RED, GOLD), 10)
    pts = [(x + math.cos(a) * 1.25, y + math.sin(a) * 1.25, 3.3 - .45 * i) for i, a in enumerate(-1.2 - .9 * j for j in range(7))]; Skin(k=.02, vox=.05, rough=.3).tube(pts, .22, BLUE)
def back_fair():
    ferris(-4.6, 5.0, 4.5); stage(0, 1.5); tent(4.9, 4.2, (RED, W, '#2f7bff'), 2.1); slide(-8.0, 3.4); tent(8.2, 2.6, (VIO, GOLD, PINK), 1.5)
    for x, y, f in ((-3.6, .9, table), (3.4, .7, table), (-6.3, 1.0, crates), (6.2, .8, bench), (-2.75, .5, planter), (2.75, .4, planter), (-8.8, .6, planter), (9.0, .5, planter), (4.6, .4, bin_)):
        with F((x, y, 0)): f()

# ---------------------------------------------------------------- the five other places. Every scene is an original set made of simple shapes
def at(x, y, f, z=0, zoom=1, yaw=0):
    with F((x, y, z), zoom=zoom, yaw=yaw): f()
def windows(x, y, z, nx, nz, dx, dz, seed=0, w=.11, h=.13): [slab((x + (i - (nx - 1) / 2) * dx, y, z + k * dz), (w, .02, h), ('#ffe58a', '#8fd8ff', '#3a4bb0', '#ffb3dc')[(i * 7 + k * 5 + seed) % 4], r=.01, emit=(.9, .5, 0, .7)[(i * 7 + k * 5 + seed) % 4]) for i in range(nx) for k in range(nz)]
def track(): # one cell long, repeats upwards
    slab((0, 0, -.12), (1.3, 8, .06), '#39468f', r=0, rough=.9); [slab((0, (k + .5) * CD / 5, -.03), (1.12, .2, .05), '#8e9be8', r=.03) for k in range(-9, 9)]; [slab((q * .72, 0, .06), (.07, 9, .07), '#dfe6ff', r=.02, metal=.4) for q in (-1, 1)]; [slab((q * 1.4, 0, -.02), (.06, 9, .05), '#ffd21a', r=.01, emit=.2) for q in (-1, 1)]
def car(kind):
    """market train, seen from its nose; travels towards the viewer"""
    L = 2.5; c = RED if kind == 'nose' else VIO; slab((0, 0, .34), (1.12, L, .2), NAVY, r=.1); slab((0, 0, 1.1), (1.2, L, .72), c, r=.28); slab((0, 0, 1.86), (1.0, L - .12, .14), W, r=.12); slab((0, 0, .72), (1.22, L - .05, .07), GOLD, r=.03)
    [slab((0, (k - 1) * 1.45, 2.04), (.5, .4, .08), '#c9d6ff', r=.05) for k in range(3)]
    if kind == 'nose':
        slab((0, -L - .02, 1.36), (.92, .05, .34), '#1c2a6e', r=.12); slab((0, -L - .07, 1.4), (.8, .02, .24), AQUA, r=.08, emit=.35); [cyl((q * .74, -L - .08, .72), .17, .05, '#fff2a0', rot=(90, 0, 0), emit=2) for q in (-1, 1)]; star((0, -L - .12, .74), .24, '#ffe14a')(); slab((0, -L - .06, .34), (1.0, .12, .12), STEEL, r=.05); cyl((0, -L + .4, 2.14), .16, .1, GOLD)
    else: slab((0, -L - .03, 1.2), (.4, .03, .5), NAVY, r=.06); [slab((q * .78, -L - .03, 1.4), (.2, .03, .24), '#ffe58a', r=.05, emit=.7) for q in (-1, 1)]
def signal(on):
    slab((0, 0, .06), (.22, .22, .06), STEEL, r=.04); rod((0, 0, 0), (0, 0, 2.5), .055, W); slab((0, -.02, 2.5), (.24, .12, .46), '#1c1f5c', r=.08); cyl((0, -.15, 2.72), .14, .03, '#ff3d55' if on else '#5a2340', rot=(90, 0, 0), emit=2 if on else 0); cyl((0, -.15, 2.3), .14, .03, '#27d6ff' if not on else '#1f4a6e', rot=(90, 0, 0), emit=2 if not on else 0)
def barrier(): cyl((0, 0, .4), .16, .4, RED); [slab((.28 + .46 * i, 0, .72), (.23, .05, .08), (W, RED)[i % 2], r=.02) for i in range(5)]
def back_rail():
    slab((0, 1.3, .12), (10, 1.5, .12), '#9aa8f2', r=.03); slab((0, -.16, .12), (10, .05, .13), '#ffd21a', r=.01, emit=.2)
    slab((-4.2, 2.5, 1.3), (3.0, .8, 1.3), '#5f7cf5', r=.08); stripes(-4.2, 2.2, 2.9, 3.2, 1.0, (RED, W), 13, a=22, skirt=.14); windows(-4.2, 1.68, .95, 6, 1, .86, 1, 2, .26, .34); slab((-4.2, 2.6, 3.5), (1.1, .5, .6), '#5f7cf5', r=.06); parasol((-4.2, 2.6, 4.0), 1.2, .8, (RED, GOLD), 8); cyl((-4.2, 2.04, 3.5), .4, .06, W, rot=(90, 0, 0), emit=.5); rod((-4.2, 1.96, 3.5), (-4.2, 1.96, 3.78), .03, K); rod((-4.2, 1.96, 3.5), (-4.0, 1.96, 3.42), .03, K)
    with F((3.4, 3.6, 0), yaw=90): car('nose')
    with F((8.6, 3.6, 0), yaw=90): car('mid')
    slab((2.6, 3.6, .0), (12, .9, .03), '#39468f', r=0)
    for x, f in ((-7.8, planter), (-.8, planter), (2.3, planter), (7.6, planter)): at(x, .7, f)
    at(1.0, .9, bench); at(5.6, .9, bench); at(4.0, .7, bin_); at(-8.6, 1.0, lambda: signal(0)); at(8.6, 1.0, lambda: signal(1)); [lantern(x, .2, 2.9, c) for x, c in ((-6.6, GOLD), (-5, PINK), (-3.4, AQUA), (-1.8, GOLD))]
    cyl((1.8, 6.6, 2.7), 1.2, .9, AQUA); parasol((1.8, 6.6, 3.6), 1.35, .8, (BLUE, W), 10); [rod((1.8 + a * .8, 6.6 + b * .8, 0), (1.8 + a * .8, 6.6 + b * .8, 2), .09, W) for a in (-1, 1) for b in (-1, 1)]
    lamp((-4.2, .4, 2.2), '#ffd08a', 60)
def hull(c, L=1.5, w=1.45, deck='#b9c6ff'):
    """flat market boat; its deck carries a stall"""
    for q, s_, z in ((c, 1, -.02), (mix(c, '#ffffff', .18), 1.03, .17)):
        bm = bmesh.new(); pts = [(math.copysign(abs(math.cos(a)) ** .45, math.cos(a)) * w * s_, math.copysign(abs(math.sin(a)) ** .6, math.sin(a)) * L * s_) for a in (2 * math.pi * k / 36 for k in range(36))]
        lo = [bm.verts.new((x * .86, y * .86, z - .2)) for x, y in pts] if z < 0 else [bm.verts.new((x, y, z - .05)) for x, y in pts]; hi = [bm.verts.new((x, y, z + (.2 if z < 0 else .05))) for x, y in pts]; bm.faces.new(hi); [bm.faces.new((lo[k], lo[(k + 1) % 36], hi[(k + 1) % 36], hi[k])) for k in range(36)]; bm.transform(CUR[-1]); me = bpy.data.meshes.new('h'); bm.to_mesh(me); bm.free(); Mesh(me, q, (.4, 0, .05, 0))
    slab((0, 0, .2), (w * .86, L * .74, .035), deck, r=.03)
def rowboat(c, full=0):
    with F((0, 0, 0), zoom=.62): hull(c, 2.2, .85, '#8fa4ff'); [slab((0, y, .32), (.7, .14, .05), W, r=.03) for y in (-.8, .5)]; [orb((x, y, .42), (.24,) * 3, COLS[k % 6], rough=.4, sub=3) for k, (x, y) in enumerate(((-.3, -.1), (.25, .0), (0, -.35), (-.2, 1.1), (.25, 1.15)))] if full else None; rod((.7, -.9, .3), (1.5, -1.6, .0), .05, GOLD)
def lotus(): [orb((x, y, .03), (r_, r_ * .9, .03), '#17b5b0', rough=.5, sub=3) for x, y, r_ in ((0, 0, .38), (.62, .22, .28), (-.5, .36, .26))]; [orb((math.cos(a) * .12, math.sin(a) * .12, .16), (.09, .09, .15), '#ff8fd0', rot=(0, 20 * math.cos(a), 0), sub=3) for a in (0, 1.25, 2.5, 3.8, 5)]; orb((0, 0, .18), (.07,) * 3, GOLD)
def house(x, y, w, h, c, rc, seed=0):
    [rod((x + q * w * .8, y - .5, -.1), (x + q * w * .8, y - .5, .5), .08, STEEL) for q in (-1, 1)]; slab((x, y, .5 + h / 2), (w, .7, h / 2), c, r=.06); slab((x, y - .85, .5), (w * 1.1, .35, .06), '#b9c6ff', r=.03)
    for q in (-1, 1): slab((x + q * w * .52, y, .5 + h + w * .33), (w * .72, .95, .06), rc, r=.04, rot=(0, q * 36, 0))
    windows(x, y - .71, .5 + h * .55, 2, 1, w * .95, 1, seed, .24, .28)
def back_float():
    slab((0, 4.6, .1), (11, 1.2, .25), '#8f9cf5', r=.05)
    for i, (x, w, h, c, rc) in enumerate(((-8.2, 1.2, 1.5, PINK, VIO), (-5.2, 1.4, 1.9, '#5fb8ff', RED), (5.4, 1.4, 1.8, '#ffd25a', RED), (8.3, 1.2, 1.5, '#a07bff', BLUE))): house(x, 3.6, w, h, c, rc, i)
    n = 14 # arched bridge
    for k in range(n): a, b = (math.pi * (j / n) for j in (k, k + 1)); m = (a + b) / 2; p = (-math.cos(m) * 3.1, 2.6, .25 + math.sin(m) * 1.5); slab(p, (.42, .62, .07), ('#ff4f88', '#ff6d9c')[k % 2], r=.02, rot=(0, -math.degrees(math.atan2(math.cos(m) * 1.5, math.sin(m) * 3.1)), 0)); [rod((p[0], 2.6 + q * .6, p[2]), (p[0], 2.6 + q * .6, p[2] + .6), .035, W) for q in (-1, 1)]
    for q in (-1, 1): Skin(k=.01, vox=.04).tube([(-math.cos(math.pi * k / 8) * 3.1, 2.6 + q * .6, .9 + math.sin(math.pi * k / 8) * 1.5) for k in range(9)], .05, GOLD)
    [lantern(x, 2.0, z, c) for x, z, c in ((-2.1, 1.9, RED), (-.75, 2.4, GOLD), (.75, 2.4, PINK), (2.1, 1.9, AQUA))]
    at(-3.6, .9, lambda: rowboat(RED, 1), yaw=60); at(3.6, 1.0, lambda: rowboat(BLUE, 1), yaw=-64); at(0, .7, lambda: rowboat(VIO, 1), yaw=80); at(-6.6, .6, lotus); at(6.6, .7, lotus); at(8.6, .3, lotus); at(-8.6, .2, lotus); at(-1.9, .3, lotus, zoom=.8)
    lamp((0, 1.2, 2.2), '#ffb0c8', 50)
def tower_(x, y, w, h, c, seed): slab((x, y, h / 2), (w, .6, h / 2), c, r=.04); windows(x, y - .62, .6, max(2, int(w / .26)), max(2, int(h / .52) - 1), .48, .5, seed)
def back_roof():
    for i, (x, y, w, h, c) in enumerate(((-8.8, 7, 1.0, 3.6, '#4a55c8'), (-6.6, 7.6, .9, 5.2, '#5a3fc8'), (-4.6, 7, 1.0, 4.0, '#3f6fe0'), (-2.5, 7.8, .8, 5.6, '#4a55c8'), (-.5, 7.2, 1.0, 3.6, '#7a4fe0'), (1.6, 7.7, .9, 5.0, '#3f6fe0'), (3.7, 7.1, 1.0, 4.2, '#5a3fc8'), (5.9, 7.8, .9, 5.6, '#4a55c8'), (8.0, 7.2, 1.1, 3.8, '#3f6fe0'))): tower_(x, y, w, h, c, i); rod((x, y, h), (x, y, h + .5), .03, W); orb((x, y, h + .55), (.08,) * 3, RED, emit=2, sub=2)
    slab((0, 4.6, .4), (10, .16, .4), '#c3c8ff', r=.03); slab((0, 4.5, .84), (10, .2, .05), W, r=.02); bulbs((-9.6, 4.3, 1.0), (9.6, 4.3, 1.0), 40, .07, BULB)
    slab((-5.2, 2.9, 1.1), (1.5, .9, 1.1), '#5f7cf5', r=.07); slab((-5.2, 1.98, .85), (.45, .03, .8), AQUA, r=.04, emit=.4); stripes(-5.2, 2.5, 2.35, 1.7, .9, (PINK, W), 9, a=20, skirt=.12)
    cyl((6.2, 3.2, 1.9), 1.0, .85, '#ff6a9c'); parasol((6.2, 3.2, 2.75), 1.12, .6, (RED, W), 10); [rod((6.2 + a * .7, 3.2 + b * .7, 0), (6.2 + a * .7, 3.2 + b * .7, 1.2), .08, W) for a in (-1, 1) for b in (-1, 1)]
    slab((.6, 3.8, 2.3), (2.1, .1, .95), '#1c2a6e', r=.08); [rod((.6 + q * 1.5, 3.9, 0), (.6 + q * 1.5, 3.9, 1.4), .08, STEEL) for q in (-1, 1)]; star((.6, 3.66, 2.3), .55, '#ffe14a')(); [orb((.6 + q * 1.2, 3.66, 2.3), (.3, .04, .3), (PINK, AQUA)[q > 0], emit=.6) for q in (-1, 1)]; bulbs((-1.4, 3.66, 3.3), (2.6, 3.66, 3.3), 13, .07, BULB)
    for x, y, f in ((-2.6, 1.0, table), (2.8, 1.0, table), (.2, 1.2, planter), (-7.6, .9, planter), (8.2, 1.1, planter), (4.6, .8, bench), (-8.9, 1.2, crates)): at(x, y, f)
    lamp((.6, 2.6, 2.4), '#ff9ae0', 50)
def awning():
    """one cell of a long striped eave that shelters the first column from its outer side; repeats upwards"""
    for k in range(6): slab((-1.72, (k - 2.5) * CD / 6, 2.6), (.42, CD / 12, .05), (BLUE, W)[k % 2], r=.005, rot=(0, -16, 0)); slab((-1.33, (k - 2.5) * CD / 6, 2.66), (.03, CD / 12, .13), (BLUE, W)[k % 2], r=.005)
    rod((-1.36, -CD / 2, 2.78), (-1.36, CD / 2, 2.78), .04, GOLD); rod((-1.9, 0, 0), (-1.9, 0, 2.5), .06, W)
def palm():
    Skin(k=.03, rough=.7).tube([(0, 0, 0), (.14, 0, .9), (.05, 0, 1.9), (.3, 0, 2.8)], [.17, .13, .12, .1], '#9a86e6'); g = Skin(k=.03, rough=.5); [g.tube([(.3, 0, 2.8), (.3 + math.cos(a) * .7, math.sin(a) * .7, 3.05), (.3 + math.cos(a) * 1.35, math.sin(a) * 1.35, 2.45)], [.07, .19, .03], ('#12b8c8', '#1fa0e0')[i % 2]) for i, a in enumerate(2 * math.pi * k / 7 for k in range(7))]; [orb((.3 + math.cos(a) * .18, math.sin(a) * .18, 2.66), (.13,) * 3, GOLD, sub=3) for a in (4, 5.2, 6)]
def lounger(c=RED): slab((0, -.2, .3), (.36, .75, .06), c, r=.04); slab((0, .68, .58), (.36, .34, .06), c, r=.04, rot=(48, 0, 0)); [slab((q * .28, y, .14), (.04, .04, .14), W, r=.01) for q in (-1, 1) for y in (-.7, .3)]; rod((.62, .5, 0), (.62, .5, 2.0), .04, W); parasol((.62, .5, 1.9), 1.0, .42, (c, W), 10)
def campfire(i=0):
    [rod((math.cos(a) * .36, math.sin(a) * .36, .06), (-math.cos(a) * .1, -math.sin(a) * .1, .3), .07, '#7a5fd8') for a in (0, 1.25, 2.5, 3.8, 5)]; [orb((math.cos(a) * .5, math.sin(a) * .5, .06), (.12, .1, .09), '#aab4ee', sub=2) for a in (.1 + .63 * k for k in range(10))]
    g = Skin(k=.06, emit=1.4); w = (.06, -.05, .03, -.07)[i]; g.tube([(0, 0, .2), (w, 0, .55), (-w, 0, 1.05 + w)], [.24, .18, .02], '#ff5a1f'); g.tube([(.14, 0, .2), (.22 - w, 0, .7 - w)], [.13, .02], '#ff5a1f'); g.tube([(-.14, 0, .2), (-.24 - w, 0, .72 + w)], [.13, .02], '#ff5a1f'); Skin(k=.04, emit=2).tube([(0, -.2, .18), (w, -.2, .55)], [.14, .02], '#ffe14a'); lamp((0, -.4, .7), '#ff9a3a', 14)
def board(c, x=0): orb((x, 0, .95), (.24, .06, .95), c, rough=.2); orb((x, -.04, .95), (.05, .04, .85), W, rough=.2)
def wave(i):
    """edge of the sea for one cell; four steps of foam"""
    d = (0, .16, .26, .12)[i]
    for k in range(-2, 3): [orb((k * CW + x, y - d, .0), (.62, .2 + e, .07), W, rough=.5, emit=.25, sub=3) for x, y, e in ((-1.2, .02, .0), (-.4, -.1, .04), (.4, .03, .0), (1.2, -.07, .03))]
    slab((0, 1.4 - d, -.03), (12, 1.4, .04), '#35b4f5', r=0, rough=.2); [orb((k * CW + x, 1.0 - d * .5 + y, .03), (.5, .05, .02), '#9fe4ff', emit=.3, sub=3) for k in range(-2, 3) for x, y in ((-.7, 0), (.8, .5), (0, 1.0))]
def back_beach():
    slab((0, 10.4, -.02), (14, 8.6, .04), '#2f9cf0', r=0, rough=.2); [orb((x, y, .04), (w, .07, .02), '#8fdcff', emit=.3, sub=3) for x, y, w in ((-7, 3, .8), (-3, 4.4, 1), (1.5, 3.2, .7), (6, 4.2, .9), (3.4, 6, 1), (-5.8, 6.4, .9), (-.6, 5.6, .7), (8.6, 6.4, .7), (-8.8, 5, .5))]
    cyl((-6.4, 7, .2), 1.6, .35, '#a9a2f0', r2=1.2); cyl((-6.4, 7, 2.1), .7, 1.6, W, r2=.5); [cyl((-6.4, 7, z), .7 - (z - .5) * .062, .2, RED, r2=.68 - (z - .5) * .062) for z in (1.1, 2.2, 3.2)]; cyl((-6.4, 7, 4.0), .42, .3, '#fff2a0', emit=1.6); parasol((-6.4, 7, 4.35), .72, .6, (RED, W), 8)
    def sail(c): hull(c, 1.0, .5); rod((0, 0, .2), (0, 0, 2.6), .04, W); sheet_at((.06, 0, .5), [(0, 0), (1.1, .1), (0, 2.0)], c); sheet_at((-.08, 0, .6), [(0, 0), (-.7, .1), (0, 1.6)], W)
    at(-1.4, 6.2, lambda: sail(PINK)); at(4.6, 7.2, lambda: sail(GOLD)); at(8.4, 5.2, lambda: sail(VIO), zoom=.8)
    at(-8.4, .9, palm); at(8.2, .9, palm); at(2.6, 1.2, palm, zoom=.9); at(-5.6, .7, lambda: lounger(RED)); at(-3.6, .7, lambda: lounger(BLUE)); at(5.2, .7, lambda: lounger(PINK))
    for k, c in enumerate((RED, GOLD, VIO)): at(-.9 + .62 * k, 1.0, lambda c=c: board(c))
def jet(c=RED):
    """small original airliner, nose to the right"""
    g = Skin(k=.12, vox=.05, rough=.3); g.tube([(-2.3, 0, .25), (-1.4, 0, 0), (1.6, 0, 0), (2.5, 0, -.08)], [.16, .5, .52, .2], W); g.tube([(-2.2, 0, .3), (-2.75, 0, 1.25)], [.26, .14], c, k=.05); [g.tube([(.5, q * .3, -.1), (-.7, q * 2.1, .1)], [.22, .09], c, k=.05) for q in (-1, 1)]; [g.tube([(-2.0, q * .1, .3), (-2.5, q * .85, .4)], [.13, .06], c, k=.05) for q in (-1, 1)]
    [orb((x, -.5, .14), (.09, .04, .11), '#3fc8ff', sub=2) for x in (-1.1, -.7, -.3, .1, .5, .9, 1.3)]; orb((2.1, -.16, .12), (.2, .24, .1), '#1c2a6e', sub=3); [cyl((.1, q * 1.15, -.28), .2, .3, GOLD, rot=(0, 90, 0)) for q in (-1, 1)]
def trolley(): slab((0, 0, .3), (.42, .6, .05), STEEL, r=.03); [rod((q * .36, .56, .3), (q * .36, .72, 1.1), .035, STEEL) for q in (-1, 1)]; rod((-.36, .72, 1.1), (.36, .72, 1.1), .045, RED); slab((-.05, -.1, .58), (.32, .22, .26), VIO, r=.07); slab((.02, .22, .62), (.32, .16, .3), GOLD, r=.07); slab((0, -.05, .98), (.22, .18, .12), PINK, r=.05); [orb((q * .34, y, .1), (.1, .06, .1), K, sub=2) for q in (-1, 1) for y in (-.5, .5)]
def seats(): [(slab(((i - 1) * .72, -.05, .46), (.32, .34, .06), BLUE, r=.05), slab(((i - 1) * .72, .28, .84), (.32, .06, .34), BLUE, r=.06)) for i in range(3)]; slab((0, .05, .36), (1.05, .05, .04), STEEL, r=.01); [slab((q * .8, 0, .18), (.05, .28, .18), STEEL, r=.01) for q in (-1, 1)]
def ropes(): [(cyl((q * 1.1, 0, .04), .2, .04, GOLD), rod((q * 1.1, 0, 0), (q * 1.1, 0, .95), .045, GOLD), orb((q * 1.1, 0, 1.0), (.09,) * 3, GOLD)) for q in (-1, 1)]; rope((-1.1, 0, .88), (1.1, 0, .88), .3, .045, RED, n=8)
def back_air():
    slab((0, 4.4, .1), (11, .4, .16), '#8fa8f0', r=.03); slab((0, 9.6, -.05), (13, 5.0, .04), '#4460c8', r=0); [slab((-9 + 3 * i, 7.0, .0), (.8, .08, .02), W, r=0, emit=.3) for i in range(7)]
    [rod((-9.6 + 2.4 * i, 4.4, 0), (-9.6 + 2.4 * i, 4.4, 2.3), .08, W) for i in range(9)]; slab((0, 4.4, 2.4), (10, .12, .1), W, r=.03); bulbs((-9.4, 4.2, 2.4), (9.4, 4.2, 2.4), 34, .06, ('#ffffff', '#8ae9ff'))
    at(-4.2, 8.2, lambda: jet(RED), z=1.0, zoom=1.15, yaw=14); at(4.8, 8.6, lambda: jet(VIO), z=1.0, zoom=1.15, yaw=-12)
    cyl((.3, 9.4, 2.0), .5, 2.0, W, r2=.38); cyl((.3, 9.4, 4.2), .62, .35, '#2fc8ff', r2=.86, emit=.35); cyl((.3, 9.4, 4.65), .95, .1, RED); rod((.3, 9.4, 4.7), (.3, 9.4, 5.5), .04, W)
    slab((0, 3.1, 2.0), (2.1, .12, .85), '#16235e', r=.06); [rod((q * 1.6, 3.2, 0), (q * 1.6, 3.2, 1.3), .08, STEEL) for q in (-1, 1)]; [(slab((-.75, 2.96, 2.5 - .3 * k), (1.0, .01, .07), ('#ffe14a', '#8ae9ff')[k % 2], r=.01, emit=.8), orb((1.4, 2.96, 2.5 - .3 * k), (.1, .02, .1), (AQUA, RED, GOLD, AQUA)[k], emit=1, sub=2), slab((.75, 2.96, 2.5 - .3 * k), (.28, .01, .07), W, r=.01, emit=.6)) for k in range(4)]
    for x, y, f in ((-4.2, 1.2, seats), (4.3, 1.2, seats), (-7.6, 1.2, seats), (7.7, 1.3, seats), (-2.4, .8, planter), (2.3, .8, trolley), (-6, .8, bin_), (6.1, .7, planter), (9.2, .9, trolley)): at(x, y, f)
    lamp((0, 1.8, 2.4), '#a8d8ff', 40)
def folded(cat):
    """a stall packed away while the train passes: flat awning, boxes pulled off the rails"""
    c, c2, ic = {'food': (RED, W, sg_meatball), 'drink': (ORA, W, sg_thaitea), 'fashion': (BLUE, W, sg_tee), 'games': (PINK, W, sg_balloon), 'service': (VIO, W, sg_photobooth)}[cat]
    for q in (-1, 1):
        [slab((q * 1.33, .5, .18 + .3 * k), (.2, .5 - .06 * k, .14), (c, GOLD, c)[k], r=.04) for k in range(3)]
        with F((q * 1.28, -.55, 0)): cyl((0, 0, .62), .15, .62, c); cyl((0, 0, .3), .16, .07, c2); cyl((0, 0, .8), .16, .07, c2); cyl((0, 0, 1.26), .06, .05, GOLD)
    with F((1.3, .5, 1.04), roll=-14, zoom=.5): ic()
def rain(i): [rod((x * CW / 8 + .07 * ((z * 5 + i) % 3), 0, z * .62 + i * .155), (x * CW / 8 + .07 * ((z * 5 + i) % 3) - .07, 0, z * .62 + i * .155 + .34), .016, '#cfe6ff', emit=.8) for x in range(-4, 5) for z in range(-3, 4) if (x + z) % 2]
def splash(): Skin(k=.02, vox=.02, emit=.5).ring((0, 0, .02), .2, .022, '#dff0ff'); [orb((math.cos(a) * .2, math.sin(a) * .2, .16), (.035, .035, .05), '#dff0ff', emit=.5, sub=2) for a in (0, 2, 4)]
def gust(): g = Skin(k=.01, vox=.02, emit=.6); g.tube([(-.9, 0, 0), (.2, 0, .04), (.55, 0, .2), (.4, 0, .42), (.18, 0, .3)], [.01, .035, .035, .03, .01], '#e6eeff'); g.tube([(-.6, 0, -.2), (.6, 0, -.16)], [.01, .03], '#e6eeff')
PFX = { # name: (model, box, shadow)
    'rail': {**{f'train-{k}': (lambda k=k: car(k), (1.5, 1.9, 2.4, 3.9), 1) for k in ('nose', 'mid')}, 'signal-clear': (lambda: signal(0), (.6, 1.2, .5, 2.6), 1), 'signal-train': (lambda: signal(1), (.6, 1.2, .5, 2.6), 1), 'barrier': (barrier, (.6, 2.8, .5, 1.1), 1), **{f'folded-{k}': (lambda k=k: folded(k), (1.75, 2.2, 1.2, 2.0), 1) for k in ('food', 'drink', 'fashion', 'games', 'service')}},
    'float': {**{f'boat-{i}': (lambda c=c: hull(c, 1.62, 1.5), (1.75, 1.75, 1.5, 1.5), 0) for i, c in enumerate((RED, BLUE, VIO, '#ff5fa8'))}, **{f'rowboat-{i}': (lambda c=c, i=i: rowboat(c, i), (1.2, 1.2, 1.3, 1.4), 0) for i, c in enumerate((GOLD, PINK))}, 'lotus': (lotus, (.8, 1.0, .5, .7), 0)},
    'roof': {'awning': (awning, (2.3, .6, 2.2, 4.0), 0), **{f'rain-{i}': (lambda i=i: rain(i), (CW / 2, CW / 2, 1.77, 1.77), 0) for i in range(4)}, 'splash': (splash, (.4, .4, .3, .4), 0), 'gust': (gust, (1, 1, .4, .6), 0)},
    'beach': {**{f'wave-{i}': (lambda i=i: wave(i), (CW / 2, CW / 2, .5, 1.6), 0) for i in range(4)}, **{f'campfire-{i}': (lambda i=i: campfire(i), (.8, 1.0, .6, 1.2), 1) for i in range(4)}, 'palm': (palm, (1.5, 3.4, .5, 3.6), 1), 'lounger-0': (lambda: lounger(RED), (.8, 2.4, .9, 2.9), 1), 'lounger-1': (lambda: lounger(BLUE), (.8, 2.4, .9, 2.9), 1), 'surfboard': (lambda: board(GOLD), (.5, 1.2, .4, 1.7), 1)},
    'air': {'plane': (lambda: at(0, 0, lambda: jet(RED), zoom=1.1), (3.4, 3.2, 2.2, 2.6), 0), 'trolley': (trolley, (.7, 1.2, .7, 1.4), 1), 'seats': (seats, (1.3, 1.8, .6, 1.2), 1), 'rope': (ropes, (1.5, 1.8, .4, 1.1), 1)}}
PROP = dict(pole=(pole, (.6, 1.6, .5, 3.2)), swag=(swag, (1.75, 1.75, .3, 3.2)), swagside=(swag_side, (.5, .5, 2.2, 4.7)), crates=(crates, (1.4, 2.0, .6, 1.2)), planter=(planter, (.7, 1.3, .5, 1.5)), bench=(bench, (1.0, 1.5, .5, 1.1)), bin=(bin_, (.5, 1.1, .5, 1.2)), table=(table, (1.4, 1.8, 1.0, 1.4)), speaker=(speaker, (.6, 1.4, .5, 1.5)))
BACKS = {'fair': back_fair, 'rail': back_rail, 'float': back_float, 'roof': back_roof, 'beach': back_beach, 'air': back_air}
def set_place():
    for p in ('fair', 'rail', 'float', 'float-low', 'roof', 'beach', 'air'): yield p, f'place.{p}.floor', lambda p=p: floor(p), TBOX, dict(shadow=False)
    for p, f in BACKS.items(): yield p, f'place.{p}.back', f, (10.2, 10.2, .7, 9.6), dict(shadow=True)
    yield 'rail', 'place.rail-track.floor', track, TBOX, dict(shadow=False)
    for p, l in PFX.items():
        for k, (f, b, sh) in l.items(): yield p, f'pfx.{p}.{k}', f, b, dict(shadow=bool(sh))
def set_props():
    for k in PAD: yield k, f'pad.{k}', lambda k=k: pad(k), (1.6, 1.6, 1.3, 1.3), dict(shadow=False)
    yield 'next', 'pad.next', pad_next, (1.6, 1.6, 1.3, 1.3), dict(shadow=False)
    for k, (f, b) in PROP.items(): yield k, f'prop.{k}', f, b, dict(shadow=not k.startswith('swag'))
SETS['place'] = set_place; SETS['props'] = set_props
