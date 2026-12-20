"""The 5 districts of ศึกปากซอย, each in layers. Run: ... build-solo-soi-art.py -- --scene market [--layer street] --out DIR
1 unit = 30 CSS px. The picture is 844 x 480 CSS px (2x pixels) = the whole 1000-unit lane; the street lane is 300 px from the top and
the roof lane 127 px (150 field units) above it. Layers, back to front: skyline, shops, roof, street, front. The sky is painted by the packer."""
import random
SW, SH, GROUND = 28.14, 16.0, 10.0      # width, height and the street line measured from the top
ROOFZ, FACE, RLANE = 3.7, 2.0, 3.2      # roof height, depth of the shop fronts, depth of the roof lane
AMBER = '#ffb52e'; NEON = ('#ff2f9a', '#25d0ff', '#ffc21a', '#8d5bff')
def slab(c, h, col, r=.05, emit=0, rough=.55, metal=0, rot=(0, 0, 0)):
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=2); bmesh.ops.scale(bm, verts=bm.verts[:], vec=h)
    if r: bmesh.ops.bevel(bm, geom=bm.edges[:], offset=min(r, min(h) * .9), segments=2, affect='EDGES', profile=.6)
    bm.transform(CUR[-1] @ Matrix.Translation(c) @ Euler([math.radians(v) for v in rot]).to_matrix().to_4x4()); me = bpy.data.meshes.new('b'); bm.to_mesh(me); bm.free(); Mesh(me, col, (rough, metal, emit, 0))
def cyl(c, r, h, col, r2=None, rot=(0, 0, 0), emit=0, rough=.5, metal=0, seg=28):
    bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=seg, radius1=r, radius2=r if r2 is None else r2, depth=2 * h)
    for f in bm.faces: f.smooth = len(f.verts) == 4
    bm.transform(CUR[-1] @ Matrix.Translation(c) @ Euler([math.radians(v) for v in rot]).to_matrix().to_4x4()); me = bpy.data.meshes.new('c'); bm.to_mesh(me); bm.free(); Mesh(me, col, (rough, metal, emit, 0))
def rod(a, b, r, col, **k): v = Vector(b) - Vector(a); e = v.to_track_quat('Z', 'Y').to_euler(); cyl((Vector(a) + Vector(b)) / 2, r, v.length / 2, col, rot=[math.degrees(x) for x in e], seg=10, **k)
def rope(a, b, sag, r, col, n=10, bulbs=None, every=1, size=.085):
    p = [tuple(a[i] + (b[i] - a[i]) * t / n - (sag * 4 * t / n * (1 - t / n) if i == 2 else 0) for i in range(3)) for t in range(n + 1)]
    for q, w in zip(p, p[1:]): rod(q, w, r, col)
    if bulbs:
        for i, q in enumerate(p[1:-1]):
            if i % every == 0: orb((q[0], q[1], q[2] - size), (size, size, size * 1.15), bulbs[i % len(bulbs)], emit=2.2, sub=2)
def stripes(x, y, z, w, d, cols, n, a=24, skirt=.16):
    for i in range(n): u = x - w + (i + .5) * 2 * w / n; slab((u, y - d * .46, z), (w / n, d * .52, .035), cols[i % 2], r=.01, rot=(a, 0, 0)); slab((u, y - d * .96, z - d * .28), (w / n, .03, skirt), cols[i % 2], r=.02)
LIGHTS = []
def lamp(c, col, e, r=.4): LIGHTS.append((c, col, e, r))
def neon(x, z, kind, col, y=FACE - .25, k=1):
    """signs without words"""
    slab((x, y + .08, z), (.5 * k, .07, .5 * k), '#1c1668', r=.1)
    if kind == 'ring':
        for i in range(16): a, b = (math.pi * j / 8 for j in (i, i + 1)); rod((x + math.cos(a) * .32 * k, y - .03, z + math.sin(a) * .32 * k), (x + math.cos(b) * .32 * k, y - .03, z + math.sin(b) * .32 * k), .04, col, emit=2.4)
    elif kind == 'bowl': rod((x - .34 * k, y - .03, z + .05), (x + .34 * k, y - .03, z + .05), .04, col, emit=2.4); [rod((x + math.cos(a) * .32 * k, y - .03, z + .05 + math.sin(a) * .32 * k), (x + math.cos(a + .45) * .32 * k, y - .03, z + .05 + math.sin(a + .45) * .32 * k), .04, col, emit=2.4) for a in (3.14, 3.59, 4.04, 4.49, 4.94, 5.39, 5.84)]; [rod((x + q * k, y - .03, z + .16 * k), (x + q * k + .05, y - .03, z + .36 * k), .03, '#ffffff', emit=2) for q in (-.22, -.04, .14)]
    elif kind == 'bolt': [rod((x + a[0] * k, y - .03, z + a[1] * k), (x + b[0] * k, y - .03, z + b[1] * k), .045, col, emit=2.4) for a, b in (((.12, .36), (-.14, .02)), ((-.14, .02), (.14, .04)), ((.14, .04), (-.1, -.36)))]
    else:   # star outline
        q = [(math.sin(math.pi * i / 5) * r, math.cos(math.pi * i / 5) * r) for i, r in ((i, (.17 if i % 2 else .38) * k) for i in range(11))]
        for a, b in zip(q, q[1:]): rod((x + a[0], y - .03, z + a[1]), (x + b[0], y - .03, z + b[1]), .035, col, emit=2.4)
    lamp((x, y - .9, z), col, 34)
def window(x, z, w, h, lit, y=FACE, col=None, frame='#2a2478'):
    slab((x, y - .02, z), (w + .07, .05, h + .07), frame, r=.03); slab((x, y - .05, z), (w, .04, h), col or (AMBER if lit else '#252a80'), r=.01, emit=.55 if lit else .05)
    slab((x, y - .09, z), (.025, .03, h), frame, r=0); slab((x, y - .09, z), (w, .03, .025), frame, r=0)
def shutter_(x, z, w, h, col):
    n = int(h * 2 / .16)
    for i in range(n): slab((x, FACE - .04, z - h + .08 + i * .16), (w, .05, .07), col, r=.03, metal=.15)
def towers(R, cols, lits, lo, hi, dens=.34, step=2.1, y=26, base=-2):
    x = -SW / 2 - 2
    while x < SW / 2 + 2:
        w = R.uniform(.8, 1.5); h = R.uniform(lo, hi); c = R.choice(cols); slab((x + w, y + R.uniform(0, 3), base + h / 2), (w, 1.2, h / 2), c, r=.06, rough=.8)
        for i in range(int(w * 2 / .5)):
            for j in range(int(h / .62) - 1):
                if R.random() < dens: slab((x + .32 + i * .5, y - 1.25 + 0, base + .5 + j * .62), (.13, .03, .18), R.choice(lits), r=0, emit=.75)
        if R.random() < .4: rod((x + w, y, base + h), (x + w, y, base + h + R.uniform(.5, 1.3)), .04, c); orb((x + w, y, base + h + .9), (.07,) * 3, '#ff3f6e', emit=2, sub=2)
        x += 2 * w + R.uniform(.05, .5)
def tank(x, y, z, k=1, col='#4d7cf0'): [rod((x + a * .3 * k, y + b * .3 * k, z), (x + a * .3 * k, y + b * .3 * k, z + .5 * k), .04, '#3a3f9a') for a in (-1, 1) for b in (-1, 1)]; cyl((x, y, z + .95 * k), .48 * k, .45 * k, col, metal=.2); cyl((x, y, z + 1.48 * k), .5 * k, .09 * k, col, r2=.08)
def dish_(x, y, z, k=1): rod((x, y, z), (x, y, z + .5 * k), .04, '#5a66c8'); F_ = F((x, y - .1, z + .62 * k), yaw=-30, pit=0); F_.__enter__(); cyl((0, 0, 0), .38 * k, .05, '#93a6f0', r2=.1, rot=(64, 0, 0)); rod((0, 0, 0), (0, -.34 * k, .16 * k), .02, '#93a6f0'); F_.__exit__()
def aerial(x, y, z, h=1.2): rod((x, y, z), (x, y, z + h), .025, '#7c88e0'); [rod((x - .3 + .05 * i, y, z + h - .12 * i), (x + .3 - .05 * i, y, z + h - .12 * i), .018, '#7c88e0') for i in range(3)]
def ac(x, y, z): slab((x, y, z + .22), (.34, .22, .22), '#8494ea', r=.05); cyl((x, y - .23, z + .22), .16, .02, '#2a2c80', rot=(90, 0, 0))
def crate(x, y, z, c, k=1, fruit_=None): slab((x, y, z + .18 * k), (.34 * k, .26 * k, .18 * k), c, r=.04); [orb((x + (i % 3 - 1) * .2 * k, y + (.1 if i > 2 else -.1) * k, z + .42 * k), (.12 * k,) * 3, fruit_, rough=.4, sub=2) for i in range(6)] if fruit_ else None
def plant(x, y, z, col='#1aa08a', k=1): cyl((x, y, z + .16 * k), .16 * k, .16 * k, '#ff3f8a', r2=.2 * k); [rod((x, y, z + .3 * k), (x + math.cos(a) * .34 * k, y + math.sin(a) * .2 * k, z + (.75 + .1 * (i % 2)) * k), .05 * k, col) for i, a in enumerate((0, 1.1, 2.2, 3.3, 4.4, 5.5))]
def roofs(R, cols, top, n=7, furniture=True):
    w = (SW + 1.2) / n / 2
    for i in range(n):
        x = -SW / 2 - .6 + (2 * i + 1) * w; c = cols[i % len(cols)]; slab((x, 3.6, ROOFZ - .12), (w - .02, 1.95, .12), c, r=.05); slab((x, 1.68, ROOFZ - .14), (w - .02, .07, .2), mix(c, '#ffffff', .16), r=.04)
        slab((x, 5.5, ROOFZ + .2), (w - .02, .1, .28), mix(c, K, .3), r=.04)
        for k in range(4): slab((x - w + (k + .5) * w / 2, 3.6, ROOFZ + .005), (.018, 1.9, .012), mix(c, K, .28), r=0)
        if furniture:
            q = R.random(); z = ROOFZ; u = x + R.uniform(-.6, .6)
            (tank(u, 5.0, z, 1.0, R.choice(('#3f6ae0', '#6a4be0', '#2f9ad0'))) if q < .36 else dish_(u, 4.9, z, 1.2) if q < .62 else ac(u, 4.9, z)); aerial(x + w * .7, 5.3, z, R.uniform(1.0, 1.7))
def shopfronts(R, walls, n=7):
    w = (SW + 1.2) / n / 2; out = []
    for i in range(n):
        x = -SW / 2 - .6 + (2 * i + 1) * w; c = walls[i % len(walls)]; slab((x, 3.6, ROOFZ / 2 - .1), (w + .03, 1.6, ROOFZ / 2 - .05), c, r=.05)
        for s in (-1, 1): slab((x + s * (w - .12), FACE - .06, ROOFZ / 2), (.09, .08, ROOFZ / 2 - .1), mix(c, '#ffffff', .12), r=.03)
        out.append((x, w, c))
    return out

# ================================================================ districts: each returns {layer: function}
def s_market():
    R = random.Random(11)
    def skyline(): towers(R, ('#2b2f92', '#37309e', '#26408f'), ('#ffb52e', '#7fd8ff', '#ff8ad0'), 6, 10.5)
    def shops():
        Q = random.Random(4)
        for i, (x, w, c) in enumerate(shopfronts(Q, ('#3c50b8', '#5a42bd', '#3468b8', '#7040ad'))):
            window(x - .85, 2.95, .42, .34, Q.random() < .6); window(x + .85, 2.95, .42, .34, Q.random() < .5); slab((x, FACE - .03, 1.05), (w - .36, .06, 1.0), '#2c2a86', r=.03); slab((x, FACE - .08, 1.15), (w - .5, .03, .78), ('#b03a86', '#6a3fb0', '#2f6fb0')[i % 3], r=.02, emit=.28)   # dim interior
            for k in range(3): slab((x - 1.0 + k, FACE - .12, .85 + .1 * (k % 2)), (.34, .04, .05), '#2c2a86', r=.01); [orb((x - 1.2 + k + .2 * q, FACE - .14, 1.0 + .1 * (k % 2)), (.085,) * 3, NEON[(k + q + i) % 4], rough=.5, sub=2) for q in range(3)]
            stripes(x, FACE, 2.28, w - .12, .95, (('#e0203a', '#dfe4ff'), ('#1f6be0', '#dfe4ff'), ('#e02a80', '#c9d2ff'))[i % 3], 8)
            for k in (-1, 1): crate(x + k * .9 - .2, 1.35, 0, ('#5a6ae0', '#8a4be0')[k > 0], 1, ('#ff5a3c', '#ffb52e', '#e84aa0', '#4ad07a')[(i + (k > 0)) % 4])
        for x, z, t, c in ((-12.2, 3.15, 'bowl', '#ff2f9a'), (-4.1, 3.2, 'star', '#25d0ff'), (4.1, 3.2, 'bowl', '#ffc21a'), (12.3, 3.15, 'ring', '#ff2f9a')): neon(x, z, t, c, FACE - .4, .9)
        for i in range(4): rope((-14.6 + 7.3 * i, 1.3, 3.4), (-7.3 + 7.3 * i, 1.3, 3.4), .6, .018, '#2a2478', 12, ('#ff3f9a', '#ffc21a', '#35d8ff', '#ffffff'))
    def roof():
        Q = random.Random(9); roofs(Q, ('#4353b4', '#5a48b8', '#3d62b4', '#6c48ac'), 0)
        for i in range(3): rope((-13 + 9 * i, 5.6, ROOFZ + 1.6), (-4 + 9 * i, 5.6, ROOFZ + 1.5), .55, .016, '#2a2478', 12, ('#ff3f9a', '#ffc21a', '#35d8ff'), 2, .07)
    def street(): road('#39447f', '#5c69ad', '#8793d8', marks='#e0a62a')
    def front():
        for x in (-14.2, 14.3): rod((x, -4.2, -4), (x, -4.2, 3.4), .09, '#2b2a86'); orb((x + (.5 if x < 0 else -.5), -4.2, 3.5), (.26, .26, .3), '#ff5a7a', emit=1.1)
        crate(-12.9, -5.0, -1.0, '#4a3fc0', 1.7, '#ff7a3c'); crate(12.6, -5.0, -1.0, '#8a3fc0', 1.7, '#ffb52e'); plant(13.8, -5.2, -1.0, '#1b8f9a', 1.8)
    return locals()
def road(c, walk, kerb, marks=None, gloss=.42, tile=None):
    slab((0, 1.55, -.06), (16, .62, .14), walk, r=.03, rough=.7); slab((0, .92, -.07), (16, .06, .13), kerb, r=.03)
    slab((0, -16, -.3), (16, 16.9, .2), c, r=0, rough=gloss)
    for i in range(15): slab((-14 + 2 * i, 1.55, .085), (.016, .6, .01), mix(walk, K, .35), r=0)
    if marks: [slab((-13.5 + 3 * i, -1.9, -.095), (.75, .1, .012), marks, r=0, emit=.12) for i in range(10)]
    slab((0, -5.4, -.07), (16, .1, .14), kerb, r=.03); slab((0, -19, -.06), (16, 13.5, .13), walk, r=0, rough=.75)
def s_canal():
    def skyline():
        R = random.Random(5); towers(R, ('#1f3c8c', '#2a3a98', '#233080'), ('#ffb52e', '#7fd8ff'), 3.5, 6.5, .25)
        for i in range(15): x = -14 + 2 * i + R.uniform(-.5, .5); h = R.uniform(4.2, 6.6); rod((x, 20, -2), (x + .4, 20, h), .12, '#1d2f7c'); [rod((x + .4, 20, h), (x + .4 + math.cos(a) * 1.15, 20, h + math.sin(a) * .8 - .12), .13, '#1f5a94') for a in (-.4, .2, .8, 1.5, 2.2, 2.9, 3.5)]
    def shops():
        R = random.Random(8)
        for i, (x, w, c) in enumerate(shopfronts(R, ('#2f62b0', '#4a4cb8', '#2a78ac', '#6446b4'), 6)):
            for k in range(8): slab((x, FACE - .02, .2 + .42 * k), (w - .3, .05, .19), mix(c, K, .1 + .06 * (k % 2)), r=.02)                    # boards
            slab((x - .9, FACE - .07, .95), (.5, .04, .95), '#221f74', r=.03); window(x + .75, 1.5, .62, .5, i % 2 == 0, col=AMBER if i % 2 == 0 else '#24509a'); window(x, 3.0, .5, .25, i % 3 == 0)
            stripes(x + .75, FACE, 2.42, .95, .6, (('#12a5c8', '#dfe4ff'), ('#e02a80', '#dfe4ff'))[i % 2], 5); plant(x + 1.75, 1.6, .08, '#159a9a', 1); cyl((x - 1.75, 1.6, .38), .3, .3, ('#d0357f', '#3a55d0')[i % 2], r2=.22)
            orb((x - .15, 1.5, 2.15), (.2, .2, .26), ('#ff5a8a', '#ffb52e')[i % 2], emit=1.2); rod((x - .15, 1.5, 2.4), (x - .15, 1.7, 3.1), .015, '#221f74'); lamp((x - .15, .9, 2.1), ('#ff5a8a', '#ffb52e')[i % 2], 22)
        neon(-7.2, 3.0, 'ring', '#25d0ff', FACE - .4); neon(7.4, 3.0, 'bowl', '#ff2f9a', FACE - .4)
    def roof():
        R = random.Random(3); roofs(R, ('#2f62ae', '#4650b4', '#2d72a8', '#5c48b0'), 0, 6)
        for i in range(14): slab((-13.5 + 2.05 * i, 5.75, ROOFZ + .62), (.95, .05, .42), ('#3a58b8', '#4a4cc0')[i % 2], r=.04, rot=(-14, 0, 0))
        rope((-14, 5.4, ROOFZ + 1.5), (0, 5.4, ROOFZ + 1.5), .6, .016, '#221f74', 16, ('#ff5a8a', '#ffb52e', '#35d8ff'), 2); rope((0, 5.4, ROOFZ + 1.5), (14, 5.4, ROOFZ + 1.5), .6, .016, '#221f74', 16, ('#ff5a8a', '#ffb52e', '#35d8ff'), 2)
    def street():
        for i in range(66): c = ('#4a5cae', '#5366b8', '#4557a4')[i % 3]; slab((-14.6 + .45 * i, -.7, -.12), (.21, 2.75, .1), c, r=.03, rough=.7)     # boardwalk
        slab((0, -3.45, -.16), (16, .1, .16), '#7c8ce0', r=.04); [cyl((-14 + 2.8 * i, -3.5, -.5), .16, .75, '#6473cc') for i in range(11)]; [cyl((-14 + 2.8 * i, -3.5, .28), .19, .05, '#e6487f') for i in range(11)]
        slab((0, -18, -1.0), (16, 14.4, .1), '#1c55b4', r=0, rough=.1); R = random.Random(2)
        for i in range(60): x, y = R.uniform(-14, 14), R.uniform(-5, -30); slab((x, y, -.88), (R.uniform(.3, 1.1), .07, .012), '#4fa0ea', r=0, emit=.25)
        for x, y in ((-11, -7), (-6.5, -10), (3, -8), (9, -11), (12.5, -7)): [cyl((x + dx, y + dy, -.86), .42, .02, '#1a9a94') for dx, dy in ((0, 0), (.75, 1.3), (-.6, 1.6))]; orb((x, y, -.7), (.18, .18, .16), '#ff6ab0', sub=2)
    def front():
        b = Skin(k=.1, vox=.06, rough=.5); b.tube([(-14.4, -5.5, -.5), (-13.2, -5.5, -1.1), (-10.8, -5.5, -1.1), (-9.4, -5.5, -.4)], [.12, .4, .4, .1], '#5a3cc8'); crate(-12.5, -5.5, -.85, '#2a7ad0', 1.2, '#ffb52e'); crate(-11.4, -5.5, -.85, '#d0357f', 1.2, '#5fd07a')
        for x in (12.9, 13.6, 14.2): rod((x, -5, -3), (x + .2, -5, 1.4 + (x - 13) * .5), .06, '#1d7f94'); orb((x + .2, -5, 1.6 + (x - 13) * .5), (.16, .16, .4), '#ff6ab0', sub=3)
    return locals()
def s_rooftops():
    def skyline(): towers(random.Random(21), ('#3a2a92', '#4a2c98', '#2e2c8e'), ('#ff9ad0', '#ffb52e', '#9fb8ff'), 4.5, 9.5, .3, y=24)
    def shops():
        R = random.Random(17)
        for i, (x, w, c) in enumerate(shopfronts(R, ('#553cb0', '#4046b4', '#7a3aa4', '#3c55b0'), 8)):
            a = i % 2
            for s in (-.75, .75): window(x + s, 2.85, .36, .46, R.random() < .4); slab((x + s, FACE - .04, 3.42), (.48, .08, .05), mix(c, '#ffffff', .25), r=.02)
            slab((x, FACE - .05, 2.2), (w - .2, .09, .06), mix(c, '#ffffff', .2), r=.02)
            if a: shutter_(x, .95, w - .42, .95, ('#4a58c0', '#7a48b8')[i % 4 > 1])
            else: slab((x, FACE - .04, .95), (w - .42, .05, .95), '#28217c', r=.03); slab((x + .35, FACE - .09, 1.1), (.55, .03, .5), '#a8487a', r=.02, emit=.25); slab((x - .75, FACE - .09, .85), (.36, .03, .82), '#4a3cb0', r=.02)
            ac(x + .9, 1.75, 2.35) if i % 3 == 0 else None; rod((x - w + .1, 1.8, 0), (x - w + .1, 1.8, 3.6), .05, '#6a5ad0')
        for i in range(5): rope((-14.6, 1.2 - .08 * i, 2.5 + .13 * i), (0, 1.2, 2.65 + .1 * i), .5 + .1 * i, .022, '#1c165c', 10); rope((0, 1.2, 2.65 + .1 * i), (14.6, 1.2, 2.5 + .13 * i), .55 + .08 * i, .022, '#1c165c', 10)
        neon(-9.1, 2.6, 'bolt', '#ffc21a', FACE - .45, .9); neon(1.8, 2.6, 'star', '#ff2f9a', FACE - .45, .9); neon(10.9, 2.6, 'ring', '#25d0ff', FACE - .45, .9)
    def roof():
        R = random.Random(13); roofs(R, ('#5a44b4', '#4450b8', '#7a42a8', '#4660b4'), 0, 8)
        for j, (x0, x1) in enumerate(((-12.5, -8), (2, 7))):                                                # washing line
            for x in (x0, x1): rod((x, 5.2, ROOFZ), (x, 5.2, ROOFZ + 1.7), .04, '#7c88e0')
            rope((x0, 5.2, ROOFZ + 1.6), (x1, 5.2, ROOFZ + 1.6), .15, .014, '#b8c4ff'); [slab((x0 + .7 + .85 * i, 5.2, ROOFZ + 1.15), (.3, .02, .36), ('#e0407f', '#35a8e0', '#ff6ab0', '#7a5ae0')[(i + j) % 4], r=.015) for i in range(4)]
        for x in (-5.5, 11.5):                                                                              # steep old roofs behind
            for i in range(9): slab((x - 1.6 + .4 * i, 6.4, ROOFZ + .95), (.18, .06, .95), ('#8a3f9c', '#7a3a98')[i % 2], r=.03, rot=(-24, 0, 0))
        for i in range(4): rope((-15, -6, 5.6 + .22 * i), (15, -6, 5.9 + .18 * i), .9 + .12 * i, .035, '#17124e', 16)   # wires: behind the characters
    def street(): road('#3c3a7c', '#5f58ac', '#8a80d8', marks=None); [orb((-13 + 3.7 * i, -2.2 - (i % 3), -.1), (.9, .9, .012), '#6a7af0', rough=.04, sub=3) for i in range(8)]
    def front():
        rod((13.9, -5, -4), (13.9, -5, 7.5), .16, '#2a2370'); slab((13.9, -5, 6.3), (1.2, .08, .08), '#2a2370'); [cyl((13.0 + .6 * i, -5, 6.5), .08, .12, '#8ea0f0') for i in range(4)]; cyl((14.0, -4.9, 4.6), .4, .5, '#4a58c0', metal=.2)
    return locals()
def s_railway():
    def skyline():
        R = random.Random(31); towers(R, ('#253a8e', '#2d3496', '#203084'), ('#ffb52e', '#7fd8ff'), 3, 6.8, .2)
        for x in (-11, -1, 10): [rod((x + s * 1.1, 20, -2), (x + s * .25, 20, 7.2), .07, '#3a4aa8') for s in (-1, 1)]; [rod((x - 1.5 + .2 * i, 20, 5.2 + i * .8), (x + 1.5 - .2 * i, 20, 5.2 + i * .8), .06, '#3a4aa8') for i in range(3)]
        for i in range(3): rope((-16, 20, 5.1 + .8 * i), (-11, 20, 5.1 + .8 * i), .3, .025, '#3a4aa8'); rope((-11, 20, 5.1 + .8 * i), (-1, 20, 5.1 + .8 * i), .7, .025, '#3a4aa8'); rope((-1, 20, 5.1 + .8 * i), (10, 20, 5.1 + .8 * i), .7, .025, '#3a4aa8'); rope((10, 20, 5.1 + .8 * i), (16, 20, 5.1 + .8 * i), .3, .025, '#3a4aa8')
    def shops():
        R = random.Random(6); slab((0, 3.8, 1.7), (15, 1.6, 1.75), '#3549a4', r=0)
        for i in range(9):
            x = -13.2 + 3.3 * i; slab((x, FACE - .02, 1.15), (1.05, .06, 1.15), '#1c2070', r=.02); cyl((x, FACE - .0, 2.3), 1.05, .06, '#1c2070', rot=(90, 0, 0)); lit = i % 4 == 1
            slab((x, FACE - .07, 1.2), (.9, .03, 1.0), '#a8407c' if lit else '#28409a', r=.02, emit=.25 if lit else .05); [slab((x + k * .45, FACE - .11, 1.2), (.03, .03, 1.1), '#4a5cc0', r=0) for k in (-1, 0, 1)]
            cyl((x + 1.65, 1.72, 1.7), .13, 1.7, '#e0407f', metal=.1); cyl((x + 1.65, 1.72, .12), .22, .12, '#7c8ce0'); cyl((x + 1.65, 1.72, 3.3), .24, .1, '#7c8ce0', r2=.34)
        for x in (-6.6, 6.6): slab((x, 1.25, .5), (1.1, .25, .06), '#25a0d0', r=.03); slab((x, 1.46, .82), (1.1, .04, .2), '#25a0d0', r=.03); [slab((x + s * .9, 1.25, .25), (.05, .2, .25), '#4a5cc0') for s in (-1, 1)]
        cyl((0, 1.55, 2.9), .62, .1, '#eef2ff', rot=(90, 0, 0), emit=.55); cyl((0, 1.62, 2.9), .72, .1, '#e0407f', rot=(90, 0, 0)); rod((0, 1.42, 2.9), (0, 1.42, 3.3), .035, K); rod((0, 1.42, 2.9), (.28, 1.42, 2.75), .035, K); lamp((0, .7, 2.9), '#cfe0ff', 26)
        for x, c in ((-9.9, '#ff3f5a'), (9.9, '#35e0a0')): slab((x, 1.5, 2.75), (.2, .14, .42), '#1c1850', r=.06); orb((x, 1.36, 2.95), (.12,) * 3, c, emit=2.4, sub=3); orb((x, 1.36, 2.58), (.12,) * 3, '#3a3a6a', sub=3); lamp((x, .8, 2.9), c, 26)
    def roof():
        for i in range(30): slab((-14.5 + i, 3.6, ROOFZ - .1), (.48, 1.95, .1), ('#3f58b4', '#4a50bc')[i % 2], r=.06); slab((-14.5 + i, 1.66, ROOFZ - .22), (.48, .05, .2), ('#e0407f', '#dfe4ff')[i % 2], r=.04)
        slab((0, 5.5, ROOFZ + .16), (15, .1, .26), '#2e3a92', r=.04); [cyl((x, 4.9, ROOFZ + .45), .3, .45, '#4a6ad0', r2=.2) or cyl((x, 4.9, ROOFZ + 1.0), .42, .07, '#e0407f', r2=.1) for x in (-12, -4, 4, 12)]; tank(8.2, 5.0, ROOFZ, 1.2, '#6a4be0'); aerial(-8, 5.2, ROOFZ, 1.6); aerial(0, 5.2, ROOFZ, 1.4)
    def street():
        slab((0, -.4, -.12), (16, 2.4, .12), '#4b5aa4', r=.02, rough=.5); slab((0, -2.72, -.1), (16, .14, .14), '#ffc928', r=.02, emit=.35); [slab((-14 + 2 * i, -.4, .002), (.014, 2.35, .006), '#36438a', r=0) for i in range(15)]; slab((0, -2.95, -.7), (16, .1, .6), '#2d3580', r=0)
        slab((0, -19, -1.5), (16, 16, .1), '#2a2f70', r=0, rough=.9); [slab((-14.4 + .85 * i, -6.2, -1.32), (.22, 1.7, .1), '#544aa8', r=.03) for i in range(35)]; [slab((0, y, -1.12), (16, .09, .12), '#a8b8f8', r=.02, metal=.4, rough=.2) for y in (-5.2, -7.3)]; [slab((-14.4 + .85 * i, -13.2, -1.32), (.22, 1.7, .1), '#544aa8', r=.03) for i in range(35)]; [slab((0, y, -1.12), (16, .09, .12), '#a8b8f8', r=.02, metal=.4, rough=.2) for y in (-12.2, -14.3)]
    def front():
        for x, s in ((-13.9, 1), (13.9, -1)): rod((x, -4, -4), (x, -4, 4.4), .12, '#2a2f86'); rod((x, -4, 4.3), (x + s * 1.1, -4, 4.6), .07, '#2a2f86'); cyl((x + s * 1.1, -4, 4.45), .34, .16, '#e0407f', r2=.1); orb((x + s * 1.1, -4, 4.28), (.17,) * 3, '#ffd24a', emit=2, sub=3)
        slab((-12.2, -4.6, -.55), (.62, .3, .42), '#7a48c8', r=.1); slab((-12.2, -4.6, -.05), (.2, .06, .07), '#ffb52e', r=.03); slab((-11.0, -4.6, -.7), (.42, .26, .3), '#d0357f', r=.08)
    return locals()
def s_mall():
    def skyline():                                                                                          # the atrium: more floors behind glass rails
        R = random.Random(41)
        for j in range(4):
            z = 1.2 + 3.1 * j; slab((0, 22, z), (16, 1.4, .22), '#4a48b4', r=.03); slab((0, 20.5, z + .55), (16, .04, .32), '#3f74c8', r=0, emit=.08); slab((0, 20.5, z + .92), (16, .07, .05), '#8f9cf0', r=.02)
            for i in range(10): x = -13.5 + 3 * i; slab((x, 23, z + 1.5), (1.3, .2, 1.1), ('#2c2c88', '#352a90')[i % 2], r=.03); slab((x, 22.75, z + 1.35), (1.1, .05, .8), R.choice(('#2a2470', '#2a2470', '#7a3fb0', '#2f6aa0')), r=.02, emit=.2); slab((x + 1.5, 22.6, z + 1.4), (.14, .14, 1.3), '#5a56c4', r=.03)
    def shops():
        R = random.Random(43)
        for i, (x, w, c) in enumerate(shopfronts(R, ('#4046b0', '#5a3cae', '#35509f', '#7238a0'), 7)):
            slab((x, FACE - .04, 2.75), (w - .25, .08, .42), '#241d78', r=.08); [rod((x - w + .5 + (2 * w - 1) * k / 6, FACE - .14, 2.6 + .28 * (k % 2)), (x - w + .5 + (2 * w - 1) * (k + 1) / 6, FACE - .14, 2.6 + .28 * ((k + 1) % 2)), .035, NEON[i % 4], emit=1.9 if i != 3 else .15) for k in range(6)]; lamp((x, 1.0, 2.7), NEON[i % 4], 20 if i != 3 else 1)
            if i in (1, 4): shutter_(x, 1.1, w - .35, 1.05, '#5a64c4')
            else:
                slab((x, FACE - .04, 1.1), (w - .35, .05, 1.08), '#1f1c6c', r=.02); slab((x, FACE - .09, 1.1), (w - .45, .03, .98), ('#3a5cc0', '#8a3f86')[i % 2], r=.01, emit=.2)
                if i != 3: [(cyl((x + q, 1.82, 1.02), .16, .34, ('#d8408a', '#e0a030', '#35a8e0')[(i + (q > 0)) % 3], r2=.2), orb((x + q, 1.82, 1.62), (.14, .13, .18), '#b9c4f4', sub=3), rod((x + q, 1.82, .1), (x + q, 1.82, .7), .05, '#b9c4f4')) for q in (-.7, .7)]
        n = 12                                                                                               # escalator in the middle
        for i in range(n): slab((-2.2 + i * .37, 1.25, .16 + i * .3), (.2, .5, .12), '#7f8cf0', r=.02); slab((-2.2 + i * .37, .76, .27 + i * .3), (.19, .02, .025), '#ffb52e', r=0, emit=.4)
        for y in (.7, 1.8): slab((-.16, y, 2.35), (2.75, .05, .34), '#3b63c4', r=.03, rot=(0, -39, 0), emit=.05); slab((-.3, y, 2.74), (2.8, .08, .06), '#e0407f', r=.04, rot=(0, -39, 0))
    def roof():
        for i in range(15): slab((-14 + 2 * i, 3.6, ROOFZ - .1), (.98, 1.95, .1), ('#5560bc', '#6a5cc0')[i % 2], r=.02, rough=.25)
        slab((0, 1.66, ROOFZ - .2), (15, .07, .24), '#8f9cf0', r=.04); slab((0, 1.6, ROOFZ - .2), (15, .03, .05), '#ff2f9a', r=.02, emit=1.6)
        slab((0, 5.6, ROOFZ + .45), (15, .04, .38), '#3f6ec4', r=0, emit=.06); slab((0, 5.6, ROOFZ + .86), (15, .07, .05), '#a8b4ff', r=.02); [plant(x, 5.0, ROOFZ, '#1a9a94', 1.5) for x in (-11, -3.4, 4.6, 12)]; [slab((x, 5.0, ROOFZ + .25), (.8, .25, .07), '#e0407f', r=.04) for x in (-7.2, 8.4)]
        for i, x in enumerate((-11.5, -5, 5.2, 11.6)): rod((x, -5, 11), (x, -5, 8.1 - .5 * (i % 2)), .02, '#8f9cf0'); slab((x, -5, 7.6 - .5 * (i % 2)), (.62, .05, .45), ('#e0407f', '#12b4d8', '#3a7ae0', '#8a4be0')[i], r=.12, rot=(0, (-6, 5, -4, 7)[i], 0)); orb((x - .2, -5.07, 7.72 - .5 * (i % 2)), (.09, .02, .09), W, sub=2); orb((x + .2, -5.07, 7.48 - .5 * (i % 2)), (.09, .02, .09), W, sub=2); rod((x - .2, -5.08, 7.42 - .5 * (i % 2)), (x + .2, -5.08, 7.78 - .5 * (i % 2)), .03, W)   # sale signs: behind the characters
    def street():
        slab((0, -16, -.3), (16, 18.2, .2), '#4a4ea8', r=0, rough=.16)
        for i in range(15):
            for j in range(9):
                if (i + j) % 2: slab((-14 + 2 * i, 1.2 - 2.1 * j, -.096), (.99, 1.04, .006), '#5c62c0', r=0, rough=.16)
        slab((0, 1.85, -.05), (16, .1, .08), '#8f9cf0', r=.02); [slab((-14 + 2 * i, -4.3, -.085), (.5, .06, .008), '#e0407f', r=0, emit=.2) for i in range(15)]
    def front():
        for x in (-13.3, 13.3): cyl((x, -4.6, -.75), .62, .5, '#d0357f', r2=.75); [rod((x, -4.6, -.3), (x + math.cos(a) * 1.1, -4.6, -.3 + 1.5 * math.sin(a) + .5), .13, '#158a94') for a in (.3, .7, 1.1, 1.57, 2.0, 2.4, 2.8)]
    return locals()
SCENES = dict(market=s_market, canal=s_canal, rooftops=s_rooftops, railway=s_railway, mall=s_mall); LAYERS = ('skyline', 'shops', 'roof', 'street', 'front')

def scene_main(S):
    for o in [o for o in S.collection.objects if o.type == 'LIGHT']: bpy.data.objects.remove(o)
    b = next(n for n in S.world.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = (.20, .22, .75, 1); b.inputs[1].default_value = .85
    d = bpy.data.lights.new('moon', 'SUN'); d.energy = 1.7; d.color = (.72, .76, 1); d.angle = .2; o = bpy.data.objects.new('moon', d); S.collection.objects.link(o); o.rotation_euler = Vector((-.45, -.9, 1)).to_track_quat('Z', 'Y').to_euler()
    ppu = PPU; R = S.render; R.resolution_x = round(SW * ppu); R.resolution_y = round(SH * ppu); cam = S.camera; cam.data.ortho_scale = max(R.resolution_x, R.resolution_y) / ppu
    up = Vector((0, math.sin(TILT), math.cos(TILT))); back = Vector((0, -math.cos(TILT), math.sin(TILT))); cam.location = up * (GROUND - SH / 2) + back * 60; cam.data.clip_end = 200; cam.rotation_euler = (math.pi / 2 - TILT, 0, 0)
    for name in arg('--scene').split(','):
        LIGHTS.clear(); OBJ.clear(); L = SCENES[name](); t0 = time.time(); L['shops'](); lights = list(LIGHTS); OBJ.clear()     # the shop lights also fall on the street and the roofs
        for c, col, e, r in lights: d = bpy.data.lights.new('p', 'POINT'); d.energy = e; d.color = rgb(col); d.shadow_soft_size = r; o = bpy.data.objects.new('p', d); S.collection.objects.link(o); o.location = c
        for layer in arg('--layer', ','.join(LAYERS)).split(','):
            OBJ.clear(); CUR[:] = [Matrix.Identity(4)]; L[layer](); root = bpy.data.objects.new('root', None); S.collection.objects.link(root)
            for q in list(OBJ): q.build(root)
            R.filepath = os.path.join(OUT, f'{name}-{layer}.png'); bpy.ops.render.render(write_still=True)
            for q in [q for q in S.collection.objects if q.type in ('MESH', 'EMPTY')]:
                me = q.data; bpy.data.objects.remove(q)
                if me: bpy.data.meshes.remove(me)
        for o in [o for o in S.collection.objects if o.type == 'LIGHT' and o.data.type == 'POINT']: bpy.data.objects.remove(o)
        print('SCENE', name, '%.0fs' % (time.time() - t0), flush=True)
