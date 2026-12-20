"""The stalls. frame() builds the cart, awning and lights of one of the six looks (level 1, 10, 25, 50, 100, 200); every stall adds its
sign and its goods. Machines (claw, carousel, booth, karaoke) have their own shape. Everything on the counter side is the 'front' layer."""
COLS = (RED, GOLD, BLUE, PINK, VIO, ORA)
HALF = (.94, 1.1, 1.2, 1.24, 1.28, 1.3)                                         # half width of the counter per look
def parasol(c, R, h, cols, n=10):
    """striped umbrella with a scalloped rim"""
    for i in range(n):
        bm = bmesh.new(); a, b = (2 * math.pi * j / n for j in (i, i + 1)); m = (a + b) / 2
        p = [(0, 0, h), (math.cos(a) * R * .6, math.sin(a) * R * .6, h * .62), (math.cos(a) * R, math.sin(a) * R, 0), (math.cos(m) * R * 1.02, math.sin(m) * R * 1.02, -.14), (math.cos(b) * R, math.sin(b) * R, 0), (math.cos(b) * R * .6, math.sin(b) * R * .6, h * .62)]
        v = [bm.verts.new(q) for q in p]; bm.faces.new((v[0], v[1], v[5])); bm.faces.new((v[1], v[2], v[4], v[5])); bm.faces.new((v[2], v[3], v[4])); bm.transform(CUR[-1] @ Matrix.Translation(c)); me = bpy.data.meshes.new('u'); bm.to_mesh(me); bm.free(); Mesh(me, cols[i % 2], (.5, 0, .05, 0))
    orb((c[0], c[1], c[2] + h + .03), (.09,) * 3, GOLD)
def bulbs(a, b, n, size=.06, cols=('#fff0b0', '#ff8ad0', '#8ae9ff'), emit=2.4): [orb(tuple(a[j] + (b[j] - a[j]) * i / (n - 1) for j in range(3)), (size,) * 3, cols[i % len(cols)], emit=emit, sub=2) for i in range(n)]
def podium(t, acc):
    """raised floor of the three richest looks"""
    if t < 3: return
    slab((0, -.08, .06), (1.42, 1.3, .08), '#4a35c8', r=.06); slab((0, -1.385, .07), (1.36, .02, .035), acc, r=.01, emit=1.6)
    if t > 3: slab((0, -.06, .13), (1.36, 1.22, .05), '#5f46ea', r=.05); slab((0, -1.29, .14), (1.3, .02, .025), GOLD, r=.01, emit=.8)
    if t > 4: slab((0, -.4, .185), (1.1, .86, .02), '#ff3d7c', r=.01, rough=.8)
def flag(x, y, z, c, s=1): rod((x, y, z - .5), (x, y, z + .3), .022, GOLD); sheet_at((x + .02 * s, y, z + .28), [(0, 0), (.34 * s, -.1), (0, -.22)], c); orb((x, y, z + .33), (.045,) * 3, GOLD, sub=2)
def sheet_at(c, pts, col, emit=.1):
    with Face(c): sheet(pts, col, th=.02, emit=emit)
def lantern(x, y, z, c): rod((x, y, z), (x, y, z - .16), .012, W); orb((x, y, z - .3), (.13, .13, .16), c, emit=.9, sub=3); cyl((x, y, z - .15), .06, .02, GOLD); cyl((x, y, z - .46), .05, .02, GOLD)
def crownlights(t, z, acc, R=.62):
    """neon ring and star behind the sign"""
    if t >= 4: Skin(k=.01, vox=.03, emit=1.5).ring((0, .9, z), R, .04, acc, rot=(90, 0, 0))
    if t >= 5: Skin(k=.01, vox=.03, emit=1.2).ring((0, .95, z), R + .15, .035, GOLD, rot=(90, 0, 0)); [star((q * (R + .34), .9, z - .06), .17, '#ffe14a', emit=1)() for q in (-1, 1)]
def frame(t, cols, acc, sign, counter=True, sign_z=None):
    """returns the half width of the counter"""
    w = HALF[t]; podium(t, acc); n = (0, 5, 7, 7, 9, 9)[t]
    if t == 0: rod((0, .98, 0), (0, .98, 2.5), .045, W); parasol((0, .98, 2.45), 1.12, .5, cols); slab((0, .98, .06), (.3, .3, .06), STEEL, r=.04)
    else:
        for a in (-1, 1): rod((a * (w - .04), .75, 0), (a * (w - .04), .75, 2.6), .045, GOLD if t > 3 else W); rod((a * (w - .04), .08, 0), (a * (w - .04), .08, 2.3), .04, GOLD if t > 3 else W)
        stripes(0, .85, 2.62, w + .1, .9, cols, n, a=20, skirt=.12)
        if t > 1: bulbs((-w + .2, .02, 2.2), (w - .2, .02, 2.2), 6 if t < 4 else 8)
        if t > 2: rod((-w - .12, -.03, 2.5), (w + .12, -.03, 2.5), .04, GOLD); [lantern(q * (w + .02), -.1, 2.22, acc) for q in (-1, 1)]
        if t > 3: rod((-w - .1, .86, 2.72), (w + .1, .86, 2.72), .05, GOLD); [flag(q * (w - .05), .85, 3.0, acc, q) for q in (-1, 1)]
        if t > 4: [(cyl((q * (w + .03), .06, 1.15), .06, 1.0, acc, emit=.9), orb((q * (w + .03), .06, 2.3), (.1,) * 3, GOLD)) for q in (-1, 1)]
        lamp((0, -.3, 1.5), '#ffd98a', 26 if t < 4 else 34)
    z = (0, 2.78, 2.9, 2.94, 3.02, 3.06)[t]
    if t > 1:
        crownlights(t, z + .4, acc)
        with F((0, .5, z), roll=-24, zoom=(.7, .7, .78, .84, .88, .95)[t]): sign()
    if counter:
        with Front():
            slab((0, -.5, .42), (w, .38, .42), cols[0] if t else mix(cols[0], '#ffffff', .12), r=.07); slab((0, -.5, .86), (w + .07, .45, .05), W, r=.04)
            if t < 3: slab((0, -.9, .45), (w * .82, .03, .24), mix(cols[0], '#ffffff', .3), r=.05)
            else: slab((0, -.9, .45), (w * .86, .03, .27), acc, r=.05, emit=.5); [slab((w * (-.6 + .4 * i), -.94, .45), (.13, .015, .17), W, r=.04, emit=.5) for i in range(4)]
            if t > 3: slab((0, -.96, .86), (w + .09, .02, .055), GOLD, r=.01, metal=.3)
            if t > 4: bulbs((-w + .06, -.98, .72), (w - .06, -.98, .72), 11, .04, ('#ffe14a', '#ffffff'))
    return w
def row(n, w, f):
    """n things side by side on the counter"""
    for i in range(n): f((i - (n - 1) / 2) * 2 * w / max(n, 1), i)
def cup(x, y, z, c, s=1, straw=RED): cyl((x, y, z + .17 * s), .11 * s, .17 * s, c, r2=.14 * s); cyl((x, y, z + .36 * s), .145 * s, .025, W); rod((x, y, z + .3 * s), (x + .07 * s, y, z + .6 * s), .02 * s, straw)
def smoke(z=1.3): pass                                                            # drawn by the engine from fx.smoke
def jar(x, y, c, s=1, lid=GOLD): cyl((x, y, .91 + .24 * s), .2 * s, .24 * s, c, emit=.12, rough=.2); cyl((x, y, .91 + .5 * s), .21 * s, .035, lid)
def skewer(u, y0, y1, z, cs, r=.09, n=3): rod((u, y0, z), (u, y1, z), .016, GOLD); [orb((u, y0 + .24 + .17 * j, z + .02), (r,) * 3, cs[j % len(cs)], rough=.2, sub=3) for j in range(n)]
def tub(x, y, w, c, fill, n=6, r=.11): slab((x, y, .97), (w, .2, .06), c, r=.04); [orb((x - w * .72 + w * 1.44 * (i % ((n + 1) // 2)) / max(1, (n + 1) // 2 - 1), y - .08 + .16 * (i // ((n + 1) // 2)), 1.06), (r,) * 3, fill[i % len(fill)], sub=3, rough=.35) for i in range(n)]

# ---------------------------------------------------------------- signs: the picture that stands on the awning and is the stall's icon
def disc(c=RED): Skin(k=.02, rough=.3, emit=.25).disc((0, 0, .3), .62, .1, c, rot=(90, 0, 0))
def sg_meatball():
    disc(); rod((-.5, -.16, .02), (.5, -.16, .62), .035, GOLD)
    for i in range(3): orb((-.26 + .26 * i, -.2, .16 + .155 * i), (.2,) * 3, '#ff8a3c', rough=.2)
def glass(c, top=None, straw='#ff3d88'):
    cyl((0, 0, .3), .28, .34, c, r2=.4, emit=.15); cyl((0, 0, .68), .43, .05, W); rod((.05, 0, .7), (.22, 0, 1.1), .05, straw)
def sg_thaitea(): glass(ORA); [orb(((i % 4 - 1.5) * .12 + .05 * (i // 4), -.3 + .02 * abs(i % 4 - 1.5), .06 + .1 * (i // 4)), (.055,) * 3, '#5a1030', sub=3) for i in range(7)]; cyl((0, 0, .45), .36, .06, '#fff3f6', r2=.375)
def sg_smoothie(): glass('#ff4f7a', straw=AQUA); orb((-.3, -.1, .74), (.17, .12, .17), GOLD); cyl((.28, -.14, .78), .17, .04, ORA, rot=(90, 0, 0))
def sg_icecream(): cyl((0, 0, .2), .04, .36, GOLD, r2=.32); orb((0, 0, .68), (.36,) * 3, '#ff8fc4'); orb((.04, 0, 1.02), (.28,) * 3, W); orb((.04, 0, 1.3), (.09,) * 3, RED, emit=.3)
def sg_tee(): slab((0, 0, .34), (.34, .1, .38), RED, r=.07); [slab((q * .42, 0, .56), (.17, .1, .14), RED, r=.05, rot=(0, q * 28, 0)) for q in (-1, 1)]; star((0, -.14, .36), .2, '#ffe14a')()
def sg_balloon(): [orb((q * .34, .02 * abs(q), .42 + .16 * (q == 0)), (.28, .28, .34), c, rough=.12, emit=.2) for q, c in ((-1, RED), (1, BLUE), (0, GOLD))]; [rod((q * .3, 0, .1), (0, 0, -.2), .014, W) for q in (-1, 0, 1)]
def sg_roti():
    cyl((0, 0, .32), .56, .05, W, rot=(90, 0, 0)); g = Skin(k=.04, rough=.4); g.disc((0, -.08, .32), .46, .06, '#ffb52e', rot=(90, 0, 0)); [g.ell((math.cos(a) * .26, -.15, .32 + math.sin(a) * .26), (.09, .03, .06), '#ff8a1f', op='paint') for a in (0.3, 1.5, 2.6, 3.8, 5.1)]
    Skin(k=.02, vox=.02, rough=.3).tube([(-.32, -.17, .48), (-.12, -.17, .2), (.02, -.17, .5), (.18, -.17, .16), (.34, -.17, .42)], .045, W)
def sg_bag(): slab((0, 0, .35), (.44, .14, .34), PINK, r=.08); Skin(k=.02, rough=.4).tube([(-.22, 0, .66), (-.16, 0, .96), (.16, 0, .96), (.22, 0, .66)], .045, GOLD); star((0, -.18, .36), .19, '#ffe14a')()
def sg_claw(): slab((0, 0, .34), (.42, .3, .46), '#ff3d88', r=.08); slab((0, -.3, .42), (.32, .03, .26), '#dff3ff', r=.02, emit=.5); orb((0, -.34, .34), (.15, .08, .15), GOLD, rough=.7); [orb((q * .1, -.34, .5), (.05, .05, .06), GOLD) for q in (-1, 1)]; rod((0, 0, .8), (0, 0, 1.0), .03, STEEL); orb((0, 0, 1.04), (.09,) * 3, RED)
def horse(c, m, s=1):
    g = Skin(k=.06, rough=.35); g.ell((0, 0, 0), (.3, .15, .16), c); g.tube([(.2, 0, .08), (.34, 0, .34)], [.11, .09], c); g.ell((.42, 0, .36), (.15, .09, .09), c); [g.tube([(q * .17, e * .08, -.08), (q * .26, e * .08, -.32)], [.06, .045], c) for q in (-1, 1) for e in (-1, 1)]
    g.tube([(.2, 0, .36), (.06, 0, .16)], [.07, .05], m); g.ell((0, 0, .13), (.13, .16, .06), m); g.tube([(-.28, 0, .04), (-.45, 0, -.12)], [.06, .03], m)
def sg_carousel():
    rod((0, 0, -.1), (0, 0, 1.15), .035, GOLD)
    with F((0, 0, .5), zoom=1.35): horse(W, PINK)
def sg_photobooth(): slab((0, 0, .34), (.5, .16, .34), '#16307a', r=.08); cyl((0, -.2, .34), .22, .08, W, rot=(90, 0, 0)); cyl((0, -.27, .34), .15, .04, AQUA, rot=(90, 0, 0), emit=.6); slab((-.28, 0, .74), (.14, .1, .07), RED, r=.03); orb((.34, -.18, .56), (.06, .03, .06), '#ffe14a', emit=1)
def sg_karaoke():
    with F((0, 0, .3), roll=0): rod((-.28, 0, -.22), (.1, 0, .3), .09, VIO); orb((.22, 0, .46), (.27,) * 3, STEEL, rough=.3); rod((.06, -.02, .24), (.16, -.02, .38), .13, GOLD); star((-.36, -.1, .5), .15, '#ffe14a')()

# ---------------------------------------------------------------- goods
def st_meatball(t):
    w = frame(t, (RED, W), '#ff6a3c', sg_meatball)
    with Front():
        m = (4, 5, 7, 8, 9, 10)[t]; g = w * .7; slab((-.2, -.55, .98), (g, .28, .07), '#39406f', r=.03, metal=.4); slab((-.2, -.55, 1.04), (g - .06, .23, .02), '#ff7a1f', r=0, emit=1.2)
        for i in range(m): skewer(-.2 - g + .12 + (2 * g - .24) * i / (m - 1), -1.0, -.2, 1.12, ('#ff8a3c', '#f0642a') if i % 3 or t < 3 else (GOLD, '#ffe14a'))
        for i, c in enumerate((RED, GOLD)[:1 + (t > 0)]): cyl((w - .28 + .22 * i - .1, -.5, 1.08), .085, .16, c); cyl((w - .28 + .22 * i - .1, -.5, 1.29), .05, .06, c, r2=.015)
        lamp((-.2, -.6, 1.5), '#ff7a3a', 8)
def drinks(t, cols, acc, sign, cs, jarc=None):
    w = frame(t, cols, acc, sign)
    with Front():
        n = (3, 4, 5, 5, 6, 6)[t]; row(n, w * .78, lambda x, i: cup(x - .16, -.6, .91, cs[i % len(cs)], 1 if t < 4 else 1.08, COLS[i % 6])); jar(w - .25, -.42, cs[0], 1 if t else .8)
        if t > 2: row(n - 1, w * .7, lambda x, i: cup(x - .16, -.3, .91, cs[(i + 1) % len(cs)], .9, COLS[(i + 2) % 6]))
    return w
def st_thaitea(t): drinks(t, (ORA, W), '#ffb02e', sg_thaitea, (ORA, '#ffb02e'))
def st_smoothie(t):
    w = drinks(t, (VIO, W), '#ff5fb0', sg_smoothie, ('#ff5f7a', GOLD, VIO))
    with Front(): [orb((-w + .16 + .2 * i, -.28, 1.0), (.11,) * 3, (RED, ORA, GOLD)[i], sub=3) for i in range(3)] if t > 0 else None
def st_icecream(t):
    w = frame(t, (PINK, '#ffe3f2'), AQUA, sg_icecream)
    with Front():
        for i in range((2, 2, 3, 3, 4, 4)[t]): x = -w + .34 + .44 * i; cyl((x, -.36, 1.02), .19, .12, STEEL, metal=.3); orb((x, -.36, 1.12), (.17, .17, .1), ('#ff8fc4', W, '#8ad8ff', GOLD)[i], rough=.6)
        row((2, 3, 4, 5, 5, 6)[t], w * .8, lambda x, i: (cyl((x, -.74, 1.02), .03, .12, GOLD, r2=.1), orb((x, -.74, 1.2), (.12,) * 3, ('#ff8fc4', W, '#8ad8ff')[i % 3], sub=3), orb((x, -.74, 1.32), (.04,) * 3, RED, sub=2)))
def st_tee(t):
    w = frame(t, (BLUE, W), '#5f8bff', sg_tee)
    with Front():
        n = (3, 4, 5, 5, 6, 6)[t]; z = .0
        if t: rod((-w + .1, -.8, 1.66), (w - .1, -.8, 1.66), .03, GOLD); [rod((q * (w - .1), -.8, .9), (q * (w - .1), -.8, 1.68), .03, GOLD) for q in (-1, 1)]
        else: slab((0, -.5, .94), (.8, .34, .04), STEEL, r=.03)
        def shirt(x, i):
            c = (RED, GOLD, VIO, PINK, AQUA, ORA)[i]
            if t: slab((x, -.83, 1.36), (.14, .04, .22), c, r=.03); [slab((x + q * .15, -.83, 1.49), (.07, .04, .08), c, r=.02) for q in (-1, 1)]; t > 2 and star((x, -.9, 1.36), .08, W)()
            else: [slab((x * .9, -.5, 1.0 + .08 * j), (.2, .24, .035), COLS[(i + j) % 6], r=.02) for j in range(3)]
        row(n, w * .86, shirt)
        if t > 1: [slab((-w + .34 + .5 * i, -.34, .96 + .07 * j), (.19, .16, .03), COLS[(i + j * 2) % 6], r=.02) for i in range(2) for j in range(2)]
def st_balloon(t):
    w = frame(t, (PINK, W), '#ff4fa3', sg_balloon); rows = (1, 2, 2, 2, 3, 3)[t]; n = (5, 6, 7, 7, 8, 8)[t]; slab((0, .5, 1.1 + .16 * rows), (w * .86, .04, .16 + .17 * rows), '#3f2fc0', r=.04)
    for i in range(n * rows): orb((-w * .72 + 1.44 * w * (i % n) / (n - 1), .38, 1.14 + .32 * (i // n)), (.12, .1, .14), COLS[(i + i // n) % 6], rough=.15, emit=.15, sub=3)
    with Front():
        for i in range((2, 3, 3, 4, 4, 5)[t]): plush(-w + .32 + .46 * i, -.5, .91, COLS[(i + 2) % 6], .85 + .06 * t)
        for i in range(3): rod((w - .4 + .1 * i, -.82, .95), (w - .34 + .1 * i, -.5, .97), .02, COLS[i]); 
def plush(x, y, z, c, s=1): orb((x, y, z + .13 * s), (.15 * s, .13 * s, .14 * s), c, rough=.8, sub=3); orb((x, y - .02, z + .33 * s), (.13 * s,) * 3, c, rough=.8, sub=3); [orb((x + q * .1 * s, y, z + .44 * s), (.05 * s,) * 3, c, rough=.8, sub=2) for q in (-1, 1)]; [orb((x + q * .05 * s, y - .14 * s, z + .35 * s), (.02 * s,) * 3, K, sub=2) for q in (-1, 1)]
def st_roti(t):
    w = frame(t, (GOLD, RED), '#ff8a1f', sg_roti)
    with Front():
        for i in range(1 if t < 3 else 2): x = -w + .52 + .86 * i; cyl((x, -.5, .97), .42, .05, '#39406f', metal=.3); cyl((x, -.5, 1.03), .34, .02, '#ffb52e'); [orb((x + math.cos(a) * .18, -.5 + math.sin(a) * .18, 1.05), (.06, .05, .015), '#ff7a1f', sub=2) for a in (.4, 2, 3.4, 5)]
        x0 = w - .4
        for j in range(2 + t): cyl((x0, -.55, .95 + .07 * j), .24, .03, ('#ffb52e', '#ffd25a')[j % 2])
        if t > 1: cyl((x0 - .5 if t < 3 else 0.0, -.8, 1.05), .07, .14, W); cyl((x0 - .5 if t < 3 else 0.0, -.8, 1.21), .04, .04, RED, r2=.01)
def st_bag(t):
    w = frame(t, (AQUA, W), PINK, sg_bag)
    with Front():
        def bag(x, i, y=-.6, s=1): c = (PINK, VIO, GOLD, RED, BLUE, ORA)[i % 6]; slab((x, y, .91 + .18 * s), (.17 * s, .1, .18 * s), c, r=.05); Skin(k=.01, vox=.02).tube([(x - .09 * s, y, .91 + .34 * s), (x, y, .91 + .52 * s), (x + .09 * s, y, .91 + .34 * s)], .022, GOLD); t > 1 and star((x, y - .13, .91 + .18 * s), .08, W)()
        row((3, 4, 4, 5, 5, 6)[t], w * .9, bag)
        if t > 2: rod((-w + .1, -.2, 1.75), (w - .1, -.2, 1.75), .03, GOLD); row(4, w * .8, lambda x, i: slab((x, -.2, 1.5), (.13, .06, .15), (RED, GOLD, VIO, PINK)[i], r=.04))

# ---------------------------------------------------------------- machines
def side_trim(t, acc, z, R=.6):
    """arch, flags and neon for things without an awning"""
    podium(t, acc)
    if t > 3: [(rod((q * 1.3, .5, 0), (q * 1.3, .5, 2.7), .05, GOLD), flag(q * 1.3, .5, 3.0, acc, -q)) for q in (-1, 1)]
    if t > 4: crownlights(5, z, acc, R)
def cabinet(u, y, c, s=1, seed=0, lit=1):
    with F((u, y, 0), zoom=s):
        slab((0, 0, .42), (.6, .6, .42), c, r=.08); slab((0, 0, 2.02), (.62, .62, .2), c, r=.08); [rod((a * .54, b * .54, .8), (a * .54, b * .54, 1.85), .045, W) for a in (-1, 1) for b in (-1, 1)]
        slab((0, .52, 1.32), (.5, .02, .5), '#dff3ff', r=0, emit=.25); [orb((-.33 + .22 * (j % 4), -.35 + .22 * (j // 4), .98 + .1 * (j % 2)), (.15,) * 3, COLS[(j + seed) % 6], rough=.5, sub=3) for j in range(12)]
        rod((0, 0, 1.85), (0, 0, 1.55), .03, STEEL); [rod((0, 0, 1.55), (math.cos(a) * .14, math.sin(a) * .14, 1.36), .025, STEEL) for a in (0, 2.1, 4.2)]
        slab((0, -.64, .62), (.42, .05, .08), W, r=.03); orb((-.2, -.7, .72), (.06,) * 3, RED, emit=.5, sub=2); orb((.18, -.7, .7), (.06,) * 3, '#ffe14a', emit=.6, sub=2); star((0, -.66, 2.02), .2, '#ffe14a')()
    lamp((u, y - .3 * s, 1.6 * s), '#ff9ae0', 16 * s)
def st_claw(t):
    side_trim(t, '#ff3d88', 3.0)
    if t == 0: cabinet(0, .1, '#ff3d88', .82)
    elif t == 1: cabinet(0, .1, '#ff3d88', 1.05)
    elif t < 4: cabinet(-.68, 0, '#ff3d88', 1, 0); cabinet(.68, 0, VIO, 1, 3)
    else: cabinet(0, .45, GOLD, 1.12, 5); cabinet(-.84, -.1, '#ff3d88', .9, 0); cabinet(.84, -.1, VIO, .9, 3)
    if t == 3: slab((0, .2, 2.5), (1.0, .08, .2), '#16307a', r=.08); bulbs((-.8, .1, 2.5), (.8, .1, 2.5), 7, .06)
    if t > 3:
        with F((0, .5, 2.48), zoom=.9 + .25 * (t > 4)): plush(0, 0, 0, PINK, 1.2)
def st_carousel(t, turn=0):
    side_trim(t, GOLD, 3.2, .5) if t < 4 else podium(t, GOLD); R = (.86, 1.05, 1.22, 1.28, 1.3, 1.32)[t]; n = (3, 4, 5, 6, 6, 7)[t]; b = .1 + .08 * (t > 2) + .06 * (t > 3); c = '#ff3d66'
    cyl((0, 0, b + .12), R, .12, c); cyl((0, 0, b + .26), R * .95, .03, '#ffe14a'); cyl((0, 0, b + 1.1), R * .2, .9, W); top = b + 2.0
    with F((0, 0, top)):
        parasol((0, 0, .05), R * 1.06, .62, (c, W) if t < 4 else (c, GOLD), 12); cyl((0, 0, .0), R * 1.04, .05, '#ffe14a')
        for i in range(12): a = i * math.pi / 6; t > 0 and orb((math.cos(a) * R * 1.07, math.sin(a) * R * 1.07, -.08), (.065,) * 3, ('#fff0b0', '#8ae9ff', '#ff8ad0')[i % 3], emit=2.4, sub=2)
        if t > 3: cyl((0, 0, .75), R * .5, .06, '#ffe14a'); parasol((0, 0, .8), R * .55, .45, (VIO, GOLD), 10)
        if t > 4: star((0, -.05, 1.5), .26, '#ffe14a', emit=1.2)(); [flag(math.cos(a) * R, math.sin(a) * R, .35, COLS[i], 1) for i, a in enumerate((.3, 2.84, 3.6, 5.8))]
    for i in range(n):
        a = i * 2 * math.pi / n + .35 + turn; u, v = math.cos(a) * R * .7, math.sin(a) * R * .7; h = b + .6 + .13 * math.sin(a * 2 + turn * n); rod((u, v, b + .2), (u, v, top), .03, GOLD)
        with F((u, v, h), yaw=math.degrees(a) + 90, zoom=.78 + .05 * t): horse((W, '#8fd8ff', '#ffb3dc')[i % 3], COLS[i % 6])
    lamp((0, -.8, 1.6), '#ffd27a', 34)
def st_photobooth(t):
    side_trim(t, AQUA, 3.0); s = (.84, .95, 1, 1.04, 1.06, 1.08)[t]; c = '#1fb4e8'
    with F((0, .1, 0), zoom=s):
        slab((0, .2, 1.05), (1.1, .75, 1.05), c, r=.12); [slab((-.88 + .44 * i, .2, 2.1), (.12, .7, .02), W, r=.01) for i in range(5)] if t < 4 else None; slab((-.35, -.58, .95), (.5, .03, .85), '#16307a', r=.03); [slab((-.75 + .2 * i, -.63, 1.15), (.085, .04, .62), ('#ff3d66', '#ff6a88')[i % 2], r=.03) for i in range(5)]
        if t: [(slab((.62, -.58, 1.6 - .32 * i), (.24, .03, .13), W, r=.02, emit=.3), orb((.62, -.63, 1.6 - .32 * i), (.09, .02, .09), COLS[i], sub=2)) for i in range(4)]
        if t > 1: slab((0, -.5, 2.3), (.95, .1, .22), GOLD, r=.1, emit=.35); cyl((0, -.64, 2.3), .15, .05, '#1c1f5c', rot=(90, 0, 0)); cyl((0, -.7, 2.3), .08, .03, '#8ae9ff', rot=(90, 0, 0), emit=.8)
        if t > 2: bulbs((-1.02, -.6, .2), (-1.02, -.6, 1.95), 7, .055); bulbs((1.02, -.6, .2), (1.02, -.6, 1.95), 7, .055)
        if t > 3: slab((0, .2, 2.16), (1.14, .8, .07), GOLD, r=.04); [star((q * .62, -.62, 2.32), .16, W)() for q in (-1, 1)]
        if t > 1:
            with F((0, .25, 2.16 + .07 * (t > 3)), roll=-24, zoom=.8 + .04 * t): sg_photobooth()
    lamp((0, -1, 1.8), '#8ae9ff', 22)
def st_karaoke(t):
    side_trim(t, '#ff5fb0', 3.15); s = (.84, .95, 1, 1.02, 1.04, 1.06)[t]
    with F((0, .1, 0), zoom=s):
        slab((0, .2, 1.1), (1.1, .8, 1.1), '#7a3df0', r=.12); slab((0, -.6, 1.05), (.85, .03, .7), '#1a1650', r=.05); slab((0, -.64, 1.2), (.66, .02, .4), PINK, r=.02, emit=.7); [slab((-.42 + .21 * i, -.67, 1.0 + .06 * (i % 3)), (.06, .02, .1 + .07 * (i * 3 % 4)), '#ffe14a', r=.01, emit=.9) for i in range(5)]
        if t:
            with F((0, .2, 2.3), roll=-20, zoom=.95 + .06 * t): sg_karaoke()
        if t > 1: [(slab((q * .92, -.7, .42), (.18, .16, .4), '#1c1f5c', r=.05), cyl((q * .92, -.87, .3), .12, .02, '#5f78f0', rot=(90, 0, 0)), cyl((q * .92, -.87, .62), .08, .02, '#5f78f0', rot=(90, 0, 0))) for q in (-1, 1)]
        if t > 2: bulbs((-.95, -.62, 2.0), (.95, -.62, 2.0), 9, .055)
        if t > 3: slab((0, .2, 2.24), (1.14, .84, .06), GOLD, r=.04); [star((q * .8, -.5, 2.45), .15, '#ffe14a')() for q in (-1, 1)]
        slab((0, .0, 2.24), (.9, .5, .02), '#9a5cff', r=.01) if t < 4 else None
    lamp((0, -1.1, 1.4), '#ff6ad0', 26)

STALLS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('st_')}
SIGNS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('sg_')}
MACHINE = ('claw', 'carousel', 'photobooth', 'karaoke')
SBOX = (1.75, 2.7, 1.35, 4.1)
def set_stalls():
    ts = [int(v) for v in arg('--tiers', '0,1,2,3,4,5').split(',')]
    for u, f in STALLS.items():
        for t in ts: yield u, f'stall.{u}.{t}', lambda f=f, t=t: f(t), SBOX, dict(split=u not in MACHINE)
def set_signs():
    for u, f in SIGNS.items(): yield u, f'icon.stall.{u}', f, (.85, .85, .5, 1.45), dict(shadow=False, el=14, ppu=130, studio=True)
SETS['stalls'] = set_stalls; SETS['signs'] = set_signs
