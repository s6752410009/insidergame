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
def turret(x, y, h, c):
    """corner tower of the richest look"""
    cyl((x, y, h / 2), .1, h / 2, W); cyl((x, y, h * .45), .115, .07, GOLD); cyl((x, y, h), .17, .06, GOLD); parasol((x, y, h + .1), .27, .5, (c, GOLD), 8); orb((x, y, h + .74), (.09,) * 3, '#fff0b0', emit=1.6, sub=2)
def crown(t, y, z, w, cols, acc, towers=True):
    """what changes the outline: look 5 (level 100) has a second, stepped roof with flags, look 6 (level 200) a round big top with a spire and two corner towers"""
    if t == 4:
        slab((0, y, z + .16), (w * .74, .3, .2), W, r=.03); slab((0, y - .31, z + .16), (w * .68, .015, .11), acc, r=.01, emit=.5); bulbs((-w * .6, y - .34, z + .16), (w * .6, y - .34, z + .16), 7, .045)
        stripes(0, y + .3, z + .74, w * .84, .66, (cols[1], cols[0]) if cols[1] != W else cols, 7, a=24, skirt=.1); rod((-w * .86, y - .33, z + .5), (w * .86, y - .33, z + .5), .04, GOLD); [flag(q * w * .8, y + .2, z + 1.1, acc, q) for q in (-1, 1)]
    if t == 5:
        y += .2; R = w * .7; second = W if cols[0] in (GOLD, '#ffc21a', ORA) else GOLD; cyl((0, y, z + .16), R * .9, .22, W); [orb((math.cos(a) * R * .93, y + math.sin(a) * R * .93, z + .16), (.06,) * 3, ('#fff0b0', '#ff8ad0', '#8ae9ff')[k % 3], emit=2.2, sub=2) for k, a in ((k, -.2 - k * .3) for k in range(10))]
        parasol((0, y, z + .42), R * 1.1, .92, (cols[0], second), 12); rod((0, y, z + 1.3), (0, y, z + 1.6), .035, GOLD); star((0, y - .02, z + 1.72), .24, '#ffe14a', emit=1)()
        if towers: [turret(q * (w + .06), .72, 2.75, acc) for q in (-1, 1)]
def frame(t, cols, acc, sign, counter=True, sign_z=None):
    """returns the half width of the counter"""
    w = HALF[t]; podium(t, acc); n = (0, 5, 7, 7, 9, 9)[t]
    if t == 0: rod((0, .98, 0), (0, .98, 2.5), .045, W); parasol((0, .98, 2.45), 1.12, .5, cols); slab((0, .98, .06), (.3, .3, .06), STEEL, r=.04)
    else:
        for a in (-1, 1): rod((a * (w - .04), .75, 0), (a * (w - .04), .75, 2.6), .045, GOLD if t > 3 else W); rod((a * (w - .04), .08, 0), (a * (w - .04), .08, 2.3), .04, GOLD if t > 3 else W)
        stripes(0, .85, 2.62, w + .1, .9, cols, n, a=20, skirt=.12)
        if t > 1: bulbs((-w + .2, .02, 2.2), (w - .2, .02, 2.2), 6 if t < 4 else 8)
        if t > 2: rod((-w - .12, -.03, 2.5), (w + .12, -.03, 2.5), .04, GOLD); [lantern(q * (w + .02), -.1, 2.22, acc) for q in (-1, 1)]
        if t > 3: rod((-w - .1, .86, 2.72), (w + .1, .86, 2.72), .05, GOLD); crown(t, .72, 2.6, w, cols, acc)
        if t > 4: [(cyl((q * (w + .03), .06, 1.15), .06, 1.0, acc, emit=.9), orb((q * (w + .03), .06, 2.3), (.1,) * 3, GOLD)) for q in (-1, 1)]
        lamp((0, -.3, 1.5), '#ffd98a', 26 if t < 4 else 34)
    z = (0, 2.78, 2.9, 2.94, 3.02, 3.06)[t]
    if t > 1:
        with F((0, .5, z) if t < 4 else (0, (-.0, -.36)[t - 4], 2.42), roll=-24, zoom=(.7, .7, .78, .84, .86, .95)[t]): sign()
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

TEAL = '#16c8c0'
def sg_somtam():
    g = Skin(k=.03, rough=.4); g.disc((0, 0, .24), .3, .26, VIO, r2=.44); g.disc((0, 0, .5), .36, .03, '#4a1fa8'); [orb((math.cos(i * 2.4) * .22, math.sin(i * 2.4) * .22, .56 + .04 * (i % 3)), (.13, .05, .05), (ORA, '#ffb02e', W)[i % 3], rot=(0, 0, i * 50), sub=3) for i in range(9)]; [orb((x, -.2, .62), (.12, .045, .045), RED, rot=(0, 20, x * 90), sub=3) for x in (-.18, .16)]; rod((.12, .1, .5), (.42, .1, 1.15), .07, GOLD); orb((.43, .1, 1.17), (.12,) * 3, GOLD)
def sg_massage(): # a foot and a star
    g = Skin(k=.07, rough=.45); g.ell((0, 0, .16), (.2, .13, .2), SKIN[0]); g.tube([(0, 0, .2), (.02, 0, .62)], [.16, .26], SKIN[0]); g.ell((-.16, -.02, .96), .13, SKIN[0], k=.02); [g.ell((.04 + .12 * i, -.02, .97 - .05 * i), .085 - .008 * i, SKIN[0], k=.02) for i in range(3)]; star((.46, -.1, .3), .16, '#ffe14a')(); star((-.4, -.1, .5), .12, AQUA)()
def sg_earring(): [(Skin(k=.01, rough=.2, metal=.3).ring((q * .3, 0, .86), .13, .035, GOLD, rot=(90, 0, 0)), orb((q * .3, 0, .6), (.1,) * 3, AQUA, rough=.1), star((q * .3, -.02, .3), .24, PINK, emit=.3)()) for q in (-1, 1)]
def bug(x, y, z, c, s=1):
    with F((x, y, z), zoom=s): g = Skin(k=.04, rough=.35); g.tube([(-.3, 0, 0), (.1, 0, .04)], [.1, .15], c); g.ell((.28, 0, .08), .15, c); [orb((.36, q * .08, .14), (.035,) * 3, K, sub=2) for q in (-1, 1)]; [rod((.34, q * .05, .2), (.5, q * .14, .4), .014, K) for q in (-1, 1)]; [rod((-.05, q * .1, .0), (-.2, q * .26, .16), .03, c) for q in (-1, 1)]
def sg_insects(): cyl((0, .0, .26), .34, .26, RED, r2=.46); cyl((0, 0, .5), .4, .02, '#8f1a4c'); bug(-.12, -.1, .64, GOLD, .8); bug(.16, .08, .78, ORA, .8)
def sg_padthai():
    disc_ = Skin(k=.02, rough=.3); disc_.disc((0, 0, .3), .6, .08, W, rot=(90, 0, 0)); g = Skin(k=.02, rough=.5, emit=.1); [g.ring((math.cos(a) * .18, -.1, .28 + math.sin(a) * .14), .16, .045, '#ff9a3c', rot=(90, 0, 0)) for a in (0, 1.2, 2.5, 3.8, 5)]
    [Skin(k=.02, rough=.35).tube([(x - .13, -.2, z), (x, -.22, z + .12), (x + .14, -.2, z)], [.08, .075, .03], '#ff6a5a') for x, z in ((-.14, .4), (.18, .3), (-.04, .14))]; rod((.3, -.2, .7), (.56, -.2, 1.1), .03, RED); rod((.2, -.2, .74), (.44, -.2, 1.14), .03, RED)
def sg_phonefix(): slab((0, 0, .44), (.3, .06, .5), K, r=.07); slab((0, -.065, .46), (.25, .01, .4), AQUA, r=.03, emit=.5); [rod((a, -.085, b), (c, -.085, d), .014, W) for a, b, c, d in ((-.2, .8, 0, .56), (0, .56, .2, .5), (0, .56, -.06, .3))]; rod((.12, -.2, .0), (.52, -.2, .5), .06, GOLD); rod((.52, -.2, .5), (.66, -.2, .68), .03, STEEL)
def coco(x, y, z, s=1, c=W):
    with F((x, y, z), zoom=s): cyl((0, 0, .2), .24, .2, '#dfe9ff', r2=.33); cyl((0, 0, .1), .262, .05, TEAL, r2=.285); cyl((0, 0, .47), .33, .07, '#dfe9ff', r2=.18); cyl((0, 0, .545), .13, .01, AQUA); rod((.02, 0, .5), (.16, 0, .9), .03, RED)
def sg_coconut(): coco(0, 0, 0, 1.4)
def jacket(x, y, z, c, s=1, trim=GOLD):
    with F((x, y, z), zoom=s): slab((0, 0, 0), (.2, .07, .26), c, r=.05); [slab((q * .25, 0, -.02), (.07, .065, .24), c, r=.04, rot=(0, q * -8, 0)) for q in (-1, 1)]; slab((0, -.075, 0), (.015, .01, .24), trim, r=.004); [slab((q * .1, -.075, -.1), (.055, .01, .05), trim, r=.008) for q in (-1, 1)]
def sg_vintage(): Skin(k=.01, vox=.02).tube([(0, 0, .86), (.08, 0, 1.0), (0, 0, 1.08), (-.07, 0, 1.0)], .03, STEEL); jacket(0, 0, .42, BLUE, 1.6)
def sg_mangorice(): cyl((0, 0, .06), .58, .06, PINK, r2=.62); Skin(k=.05, rough=.8).ell((.2, 0, .2), (.3, .26, .22), W); [orb((-.36 + .13 * i, -.14, .26), (.07, .24, .2), '#ffc21a', rot=(0, 24, 0), rough=.25) for i in range(4)]; [orb((.1 + .1 * i, -.2, .38 - .02 * i), (.025,) * 3, K, sub=2) for i in range(3)]
def sg_coffee(): cyl((0, 0, .32), .3, .32, W, r2=.4); Skin(k=.01, rough=.3).ring((.44, 0, .36), .16, .05, W, rot=(90, 0, 0)); cyl((0, 0, .64), .35, .012, '#7a3df0'); heart_at((0, -.36, .34), RED, .34); [Skin(k=.02, vox=.02, emit=.5).tube([(x, 0, .78), (x + .07, 0, .9), (x - .04, 0, 1.04), (x + .03, 0, 1.18)], [.035, .035, .03, .01], '#dfe6ff') for x in (-.12, .12)]
def sg_fortune(): cyl((0, 0, .06), .36, .08, GOLD, r2=.26); orb((0, 0, .56), (.42,) * 3, '#8a5cff', rough=.05, emit=.35); star((-.02, -.4, .58), .2, '#fff2a0', n=4, inner=.35, emit=1)(); [star((x, -.1, z), .11, '#ffe14a')() for x, z in ((-.52, .96), (.54, .9))]
def pan(x, y, z, s=1, n=7):
    with F((x, y, z), zoom=s): cyl((0, 0, .05), .52, .05, '#5a6498', r2=.58, metal=.4); cyl((0, 0, .09), .5, .015, '#ffb02e', emit=.2); Skin(k=.03, rough=.35, metal=.4).ell((0, 0, .1), (.36, .36, .22), '#7a86bd'); [slab((math.cos(a) * .2, math.sin(a) * .2, .28), (.1, .07, .02), ('#ff7a8a', '#ff9aa6')[i % 2], r=.01, rot=(0, 0, math.degrees(a))) for i, a in enumerate(2 * math.pi * k / n for k in range(n))]; [orb((math.cos(a) * .44, math.sin(a) * .44, .13), (.06,) * 3, (W, ORA, TEAL)[i % 3], sub=3) for i, a in enumerate(.7 * k for k in range(9))]
def sg_mookata():
    with F((0, 0, .2), roll=34, zoom=1.1): pan(0, 0, 0)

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
def side_trim(t, acc, z=0, R=0):
    """floor, and the towers of the richest look, for things without an awning"""
    podium(t, acc)
    if t > 4: [turret(q * 1.36, .95, 2.5, acc) for q in (-1, 1)]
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
        crown(t, .5, 2.5, 1.0, (PINK, W), VIO, False)
        with F((0, -.12, 2.42), zoom=1.15): plush(0, 0, 0, PINK, 1.2)
def st_carousel(t, turn=0):
    side_trim(t, GOLD, 3.2, .5) if t < 4 else side_trim(t, GOLD); R = (.86, 1.05, 1.22, 1.28, 1.3, 1.32)[t]; n = (3, 4, 5, 6, 6, 7)[t]; b = .1 + .08 * (t > 2) + .06 * (t > 3); c = '#ff3d66'
    cyl((0, 0, b + .12), R, .12, c); cyl((0, 0, b + .26), R * .95, .03, '#ffe14a'); cyl((0, 0, b + 1.1), R * .2, .9, W); top = b + 2.0
    with F((0, 0, top)):
        parasol((0, 0, .05), R * 1.06, .62, (c, W) if t < 4 else (c, GOLD), 12); cyl((0, 0, .0), R * 1.04, .05, '#ffe14a')
        for i in range(12): a = i * math.pi / 6; t > 0 and orb((math.cos(a) * R * 1.07, math.sin(a) * R * 1.07, -.08), (.065,) * 3, ('#fff0b0', '#8ae9ff', '#ff8ad0')[i % 3], emit=2.4, sub=2)
        if t > 3: cyl((0, 0, .75), R * .5, .06, '#ffe14a'); parasol((0, 0, .8), R * .55, .45, (VIO, GOLD), 10)
        if t > 4: cyl((0, 0, 1.22), R * .26, .12, W); parasol((0, 0, 1.36), R * .34, .42, (c, GOLD), 8); star((0, -.05, 2.0), .24, '#ffe14a', emit=1.2)()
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
            with F((0, .25 if t < 4 else -.2, 2.16 + .07 * (t > 3)), roll=-24, zoom=.8 + .04 * t): sg_photobooth()
        if t > 3: crown(t, .4, 2.2, 1.0, (c, W), PINK, False)
    lamp((0, -1, 1.8), '#8ae9ff', 22)
def st_karaoke(t):
    side_trim(t, '#ff5fb0', 3.15); s = (.84, .95, 1, 1.02, 1.04, 1.06)[t]
    with F((0, .1, 0), zoom=s):
        slab((0, .2, 1.1), (1.1, .8, 1.1), '#7a3df0', r=.12); slab((0, -.6, 1.05), (.85, .03, .7), '#1a1650', r=.05); slab((0, -.64, 1.2), (.66, .02, .4), PINK, r=.02, emit=.7); [slab((-.42 + .21 * i, -.67, 1.0 + .06 * (i % 3)), (.06, .02, .1 + .07 * (i * 3 % 4)), '#ffe14a', r=.01, emit=.9) for i in range(5)]
        if t:
            with F((0, .2 if t < 4 else -.2, 2.3), roll=-20, zoom=.95 + .06 * min(t, 3)): sg_karaoke()
        if t > 3: crown(t, .42, 2.26, 1.0, ('#7a3df0', W), PINK, False)
        if t > 1: [(slab((q * .92, -.7, .42), (.18, .16, .4), '#1c1f5c', r=.05), cyl((q * .92, -.87, .3), .12, .02, '#5f78f0', rot=(90, 0, 0)), cyl((q * .92, -.87, .62), .08, .02, '#5f78f0', rot=(90, 0, 0))) for q in (-1, 1)]
        if t > 2: bulbs((-.95, -.62, 2.0), (.95, -.62, 2.0), 9, .055)
        if t > 3: slab((0, .2, 2.24), (1.14, .84, .06), GOLD, r=.04); [star((q * .8, -.5, 2.45), .15, '#ffe14a')() for q in (-1, 1)]
        slab((0, .0, 2.24), (.9, .5, .02), '#9a5cff', r=.01) if t < 4 else None
    lamp((0, -1.1, 1.4), '#ff6ad0', 26)

def st_somtam(t):
    w = frame(t, (RED, '#ffd9e6'), ORA, sg_somtam)
    with Front():
        n = 1 + (t > 1) + (t > 3)
        for i in range(n):
            with F((-w + .42 + .62 * i, -.5, .91), zoom=.62): sg_somtam()
        row((2, 2, 2, 3, 3, 3)[t], .46, lambda x, i: (cyl((w - .5 + x * .9, -.66, .95), .16, .03, W), [orb((w - .5 + x * .9 + .06 * math.cos(k * 2), -.66 + .06 * math.sin(k * 2), 1.0), (.07, .05, .04), (ORA, '#ffb02e', RED)[k], sub=2) for k in range(3)]))
        if t > 0: row(3 + (t > 2), .4, lambda x, i: orb((w - .5 + x, -.26, 1.02), (.1, .1, .14), (ORA, RED, GOLD, ORA)[i], sub=3))
def st_insects(t):
    w = frame(t, (ORA, '#8f3cf0'), GOLD, sg_insects); n = (2, 3, 3, 4, 4, 4)[t]
    with Front():
        for i in range(n):
            x = (i - (n - 1) / 2) * 2 * w * .92 / n; slab((x, -.5, .95), (w * .84 / n, .34, .04), STEEL, r=.03, metal=.3); c = (GOLD, ORA, '#ff6a5a', VIO)[i]
            [bug(x + (k % 2 - .5) * w * .7 / n, -.72 + .2 * (k // 2), 1.04, c, .34) for k in range(4 if t < 3 else 6)]
        if t > 1: cyl((w - .2, -.2, 1.1), .12, .18, RED, r2=.16)
def st_padthai(t):
    w = frame(t, ('#ff5a3c', W), RED, sg_padthai); n = 1 + (t > 2)
    with Front():
        for i in range(n):
            x = -w + .55 + .95 * i; Skin(k=.02, rough=.3, metal=.4).disc((x, -.5, 1.0), .28, .08, '#4a5488', r2=.46); orb((x, -.5, .92), (.2, .2, .04), '#ff5a1f', emit=1.2); g = Skin(k=.02, rough=.5, emit=.12); [g.ring((x + math.cos(a) * .16, -.5 + math.sin(a) * .16, 1.1 + .02 * k), .13, .04, '#ff9a3c') for k, a in enumerate((0, 1.2, 2.5, 3.8, 5))]; [orb((x + q * .14, -.6, 1.17), (.1, .05, .05), '#ff6a5a', rot=(0, 0, q * 40), sub=3) for q in (-1, 1)]; rod((x + .3, -.6, 1.08), (x + .62, -.8, 1.3), .03, K)
        x0 = w - .3; [(slab((x0, -.5, .95 + .09 * j), (.2, .2, .035), (PINK, RED)[j % 2], r=.02)) for j in range(1 + t)]
def st_mangorice(t):
    w = frame(t, ('#ffc21a', W), '#ff8fc4', sg_mangorice)
    with Front():
        def plate(x, i): cyl((x, -.66, .94), .2, .025, PINK); orb((x + .07, -.66, 1.02), (.1, .1, .08), W, sub=3); [orb((x - .12 + .06 * k, -.72, 1.02), (.03, .1, .07), '#ffc21a', sub=3) for k in range(3)]
        row((2, 3, 4, 4, 5, 5)[t], w * .92, plate); row((2, 3, 4, 5, 5, 6)[t], w * .8, lambda x, i: Skin(k=.04, rough=.3).tube([(x - .06, -.26, 1.02), (x + .08, -.26, 1.1)], [.13, .09], ('#ffc21a', '#ff9d2e')[i % 2]))
        if t > 2: cyl((w - .2, -.3, 1.1), .17, .18, VIO, r2=.2); orb((w - .2, -.3, 1.28), (.17, .17, .1), W)
def st_mookata(t):
    w = frame(t, (RED, NAVY), ORA, sg_mookata); n = (1, 1, 2, 2, 2, 3)[t]
    with Front():
        for i in range(n): x = (i - (n - 1) / 2) * 1.7 * w / n - (.16 if n == 1 else 0); cyl((x, -.5, .96), .3 if n > 2 else .36, .06, '#ff5a1f', emit=.8); pan(x, -.5, 1.0, (1.0, .78, .62)[n - 1])
        if n == 1: [cyl((w - .26, -.66 + .34 * j, .96), .16, .03, W) or orb((w - .26, -.66 + .34 * j, 1.0), (.1, .1, .05), ('#ff7a8a', ORA)[j], sub=3) for j in range(2)]
        elif t > 3: [cyl((q * (w - .12), -.74, 1.0), .08, .1, (RED, GOLD)[q > 0]) for q in (-1, 1)]
def st_coconut(t):
    w = frame(t, (TEAL, W), AQUA, sg_coconut)
    with Front():
        row((3, 3, 4, 5, 5, 5)[t], w * .9, lambda x, i: coco(x, -.64, .91, .58 if t < 3 else .54))
        if t > 0: slab((0, -.28, .96), (w * .86, .16, .06), '#bfe6ff', r=.03); row((4, 4, 5, 6, 7, 7)[t], w * .8, lambda x, i: orb((x, -.28, 1.06), (.12,) * 3, ('#dfe9ff', TEAL)[i % 2], sub=3))
def st_coffee(t):
    w = frame(t, ('#5a3df0', W), '#ff8fc4', sg_coffee)
    with Front():
        x = -w + .46; slab((x, -.44, 1.2), (.36, .26, .28), RED if t < 3 else GOLD, r=.06, metal=.2); slab((x, -.72, 1.14), (.28, .03, .1), '#1c1f5c', r=.02); cyl((x, -.72, 1.0), .07, .07, W); [cyl((x - .2 + .2 * k, -.44, 1.52), .07, .05, W) for k in range(3)]; [orb((x - .2 + .12 * k, -.71, 1.36), (.03,) * 3, (AQUA, GOLD, PINK)[k], emit=.8, sub=2) for k in range(3)]
        n = (2, 3, 3, 4, 4, 5)[t]; [cup(-w + 1.08 + (2 * w - 1.28) * k / max(1, n - 1), -.66, .91, (W, PINK, AQUA)[k % 3], .9, VIO) for k in range(n)]
        if t > 1: [jar(w - .24 - .42 * k, -.28, (VIO, RED)[k], .7) for k in range(2)]
def st_earring(t):
    w = frame(t, (VIO, PINK), '#ffe14a', sg_earring)
    with Front():
        n = (2, 3, 3, 4, 4, 5)[t]
        for i in range(n):
            x = (i - (n - 1) / 2) * 2 * w * .9 / n; hw = w * .74 / n; slab((x, -.42, 1.2), (hw, .03, .28), (W, '#ffd9f0')[i % 2], r=.03); slab((x, -.4, .94), (hw * .7, .14, .03), VIO, r=.02); [(orb((x + (k % 2 - .5) * hw, -.47, 1.36 - .2 * (k // 2)), (.035,) * 3, GOLD, sub=2), orb((x + (k % 2 - .5) * hw, -.47, 1.27 - .2 * (k // 2)), (.06, .04, .06), COLS[(k + i) % 6], rough=.15, sub=3)) for k in range(4)]
        row((3, 3, 4, 5, 5, 6)[t], w * .84, lambda x, i: (slab((x, -.76, .94), (.13, .1, .03), COLS[(i + 1) % 6], r=.02), orb((x, -.76, 1.0), (.05,) * 3, '#ffe14a', rough=.1, sub=2)))
def st_vintage(t):
    w = frame(t, (BLUE, GOLD), ORA, sg_vintage); C = (BLUE, RED, VIO, ORA, PINK, TEAL)
    if t > 0: rod((-w + .12, .35, 2.02), (w - .12, .35, 2.02), .03, STEEL); row((2, 2, 3, 3, 4, 4)[t], w * .8, lambda x, i: jacket(x, .35, 1.7, C[(i + 2) % 6], .8) if abs(x) > .3 or t > 3 else None)
    with Front():
        row((2, 2, 3, 3, 3, 4)[t], w * .9, lambda x, i: [slab((x, -.5, .95 + .085 * j), (.24, .26, .038), C[(i * 2 + j) % 6], r=.025) for j in range(2 + (t + i) % 3)])
        if t > 1: cyl((w - .2, -.3, 1.06), .17, .05, NAVY); orb((w - .2, -.3, 1.14), (.13, .13, .12), NAVY); [slab((-w + .2 + .2 * k, -.8, .99), (.07, .13, .07), RED, r=.04) for k in range(2)]
def st_phonefix(t):
    w = frame(t, (NAVY, AQUA), AQUA, sg_phonefix)
    with Front():
        def ph(x, i): slab((x, -.66, 1.1), (.1, .03, .18), K, r=.02, rot=(-12, 0, 0)); slab((x, -.7, 1.1), (.08, .01, .15), COLS[i % 6], r=.01, emit=.5, rot=(-12, 0, 0))
        row((3, 4, 5, 5, 6, 6)[t], w * .92, ph); slab((-w + .46, -.32, .95), (.34, .2, .03), TEAL, r=.02); slab((-w + .46, -.32, 1.0), (.1, .17, .02), K, r=.01)
        if t > 0: rod((-w + .9, -.2, .9), (-w + .9, -.2, 1.5), .025, STEEL); rod((-w + .9, -.2, 1.5), (-w + .55, -.3, 1.62), .025, STEEL); cyl((-w + .55, -.3, 1.56), .05, .07, RED, r2=.0, rot=(180, 0, 0))
        if t > 1: slab((w - .42, -.26, 1.26), (.32, .04, .24), W, r=.03); slab((w - .42, -.31, 1.26), (.27, .01, .19), '#2f7bff', r=.01, emit=.6)
def st_fortune(t):
    w = frame(t, ('#5a2fe0', '#ffd25a'), '#ff8ad0', sg_fortune)
    with Front():
        s = .6 + .04 * t; slab((0, -.5, .93), (.5, .36, .02), RED, r=.02)
        with F((0, -.5, .95), zoom=s): cyl((0, 0, .06), .36, .08, GOLD, r2=.26); orb((0, 0, .5), (.4,) * 3, '#8a5cff', rough=.05, emit=.5); star((-.02, -.38, .5), .18, '#fff2a0', n=4, inner=.35, emit=1)()
        k = (1, 2, 2, 3, 3, 3)[t]; [slab((q * (.62 + .22 * j), -.68, .95), (.09, .14, .012), (PINK, AQUA, GOLD)[j], r=.01) for q in (-1, 1) for j in range(k)]; [slab((q * (.62 + .22 * j), -.68, .964), (.04, .07, .004), W, r=.002) for q in (-1, 1) for j in range(k)]
        if t > 1: [(cyl((q * (w - .18), -.3, 1.06), .07, .15, W), orb((q * (w - .18), -.3, 1.28), (.05, .05, .09), ORA, emit=2, sub=2)) for q in (-1, 1)]
def recliner(x, y, c, s=1):
    with F((x, y, 0), zoom=s): slab((0, .42, .8), (.42, .16, .55), c, r=.14, rot=(-18, 0, 0)); slab((0, -.06, .42), (.42, .46, .16), c, r=.12); [slab((q * .46, .02, .56), (.12, .44, .16), mix(c, '#ffffff', .25), r=.1) for q in (-1, 1)]; slab((0, .36, 1.22), (.26, .1, .14), W, r=.08, rot=(-18, 0, 0)); slab((0, -.82, .22), (.36, .24, .2), mix(c, '#ffffff', .25), r=.1); slab((0, -.84, .44), (.28, .2, .03), W, r=.03)
def st_massage(t):
    side_trim(t, PINK); n = (1, 1, 2, 2, 2, 3)[t]; w = HALF[max(t, 1)]; cols = (PINK, '#ffd9f0')
    for i in range(n): recliner((i - (n - 1) / 2) * (1.2, 1.2, .86)[n - 1], -.2, (VIO, BLUE, RED)[i], (1.1, .94, .72)[n - 1])
    if t == 0: rod((0, .98, 0), (0, .98, 2.5), .045, W); parasol((0, .98, 2.4), 1.12, .5, cols)
    else:
        [rod((q * (w - .04), .95, 0), (q * (w - .04), .95, 2.6), .045, GOLD if t > 3 else W) for q in (-1, 1)]; slab((0, 1.0, 1.35), (w - .06, .03, .95), '#4a2fc0', r=.03); stripes(0, 1.0, 2.75, w + .1, .6, cols, 7, a=20, skirt=.12)
        if t > 1: bulbs((-w + .2, .4, 2.36), (w - .2, .4, 2.36), 7)
        if t > 2: [lantern(q * w, .38, 2.3, '#ff8fc4') for q in (-1, 1)]
        if t > 3: crown(t, .9, 2.72, w, cols, VIO, False)
        if t > 1:
            with F((0, .72, 2.86) if t < 4 else (0, (.25, -.1)[t - 4], 2.56), roll=-24, zoom=.85): sg_massage()
    lamp((0, -.6, 1.8), '#ffb0e0', 24)

STALLS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('st_')}
SIGNS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('sg_')}
MACHINE = ('massage', 'claw', 'carousel', 'photobooth', 'karaoke')
SBOX = (1.75, 2.7, 1.35, 4.1)
def set_stalls():
    ts = [int(v) for v in arg('--tiers', '0,1,2,3,4,5').split(',')]
    for u, f in STALLS.items():
        for t in ts: yield u, f'stall.{u}.{t}', lambda f=f, t=t: f(t), SBOX, dict(split=u not in MACHINE)
def set_signs():
    for u, f in SIGNS.items(): yield u, f'icon.stall.{u}', f, (.85, .85, .5, 1.45), dict(shadow=False, el=14, ppu=130, studio=True)
SETS['stalls'] = set_stalls; SETS['signs'] = set_signs
