"""Things of ศึกปากซอย that are not characters: our food cart and its cannon, the haunted gate, minions, dishes and shots.
cart / gate looks: s0 fine, s1 damaged, s2 badly damaged. The cannon is drawn pointing straight ahead (0 degrees) and turns around its pivot."""
TURN = dict(cart=-16, gate=-58, cannon=-4, wall=-26, snack=-26)
def st(L): return int(L[1]) if L[:1] == 's' and L[1:].isdigit() else 0
def wheel(c, R, spin, rim='#ff1f3d', hub=GOLD, side=-1):
    with F(c, pit=-360 * spin):
        t = Skin(k=.02, vox=.034, rough=.45); t.disc((0, 0, 0), R, .12, '#1b1f4a', rot=(90, 0, 0), rd=.06); t.disc((0, side * .05, 0), R * .66, .11, rim, rot=(90, 0, 0)); t.disc((0, side * .09, 0), R * .2, .12, hub, rot=(90, 0, 0))
        for a in range(5): q = a * 1.257; t.ell((math.cos(q) * R * .43, side * .16, math.sin(q) * R * .43), (R * .1, .06, R * .1), W)
def awning(c, w, d, n, cols, sag=0, gone=()):
    """striped canopy with a scalloped edge; gone = stripes torn away"""
    with F(c, roll=0, pit=sag):
        for i in range(n):
            if i in gone: continue
            x = -w + (i + .5) * 2 * w / n; t = Skin(k=.02, vox=.036, rough=.55, emit=.06); col = cols[i % 2]; h = w / n
            t.box((x, -d * .5, .2), (h, d * .56, .05), col, rot=(20, 0, 0), r=.03); t.box((x, d * .5, .2), (h, d * .56, .05), col, rot=(-20, 0, 0), r=.03)
            t.ell((x, -d * 1.02, -.06), (h, .05, .2), col); t.box((x, -d * 1.02, .02), (h, .05, .09), col, r=.02)

def cart(P, L):
    n = st(L); r = '#f5142e'; b = Skin(k=.03, vox=.04, rough=.3, emit=.05); m = Skin(k=.02, vox=.034, rough=.22, metal=.3, emit=.08)
    with F((0, 0, P.bob), roll=0, pit=P.pit + (0, -1.5, -5)[n]):
        for x, R in ((-1.25, .52), (1.15, .52)):
            for s in (1, -1):
                if n == 2 and x > 0 and s < 0: wheel((x + .2, -1.02, .4), .5, .1); continue
                wheel((x, s * .86, R), R, P.spin, side=s)
        b.box((0, 0, 1.16), (1.95, .82, .56), r, r=.12); b.box((0, -.84, 1.2), (1.72, .05, .38), W, r=.05)
        for i in range(6): b.box((-1.42 + .57 * i, -.9, 1.2), (.2, .03, .27), (GOLD, '#1a6dff', '#ff3fa0')[i % 3], r=.04)
        b.box((0, 0, 1.78), (2.12, .98, .09), '#eaf0ff', r=.07); b.box((0, -1.0, 1.72), (2.1, .05, .06), GOLD, r=.04)
        for x in (-1.85, 1.0):
            for s in (-1, 1): m.tube([(x, s * .82, 1.8), (x, s * .82, 3.4)], .055, '#c9d6ff')
        aw = (r, '#ffffff'); awning((-.42, 0, 3.4), 1.75, .98, 7, aw, (0, 3, 8)[n], ((), (5,), (2, 5, 6))[n])
        # soup pot, skewers, sauces
        p = Skin(k=.03, vox=.034, rough=.2, metal=.3, emit=.06); p.disc((-1.2, -.1, 2.14), .46, .32, '#aebfff', rd=.1); p.ring((-1.2, -.1, 2.42), .44, .06, '#dfe7ff'); p.ell((-1.2, -.1, 2.42), (.4, .4, .07), '#ff8a1f')
        for q in (-1, 1): p.tube([(-1.2 + q * .42, -.1, 2.3), (-1.2 + q * .6, -.1, 2.34), (-1.2 + q * .42, -.1, 2.14)], .045, GOLD)
        for i in range(3): orb((-1.36 + .16 * i, -.22 + .1 * (i % 2), 2.48), (.1, .1, .09), ('#ffd21a', '#ff3f5f', '#33d17a')[i], rough=.3)
        for i in range(3):
            if n == 2 and i == 1: continue
            with F((-.46 + .26 * i, -.42, 1.9), pit=-8 + 8 * i): k = Skin(k=.02, rough=.35); k.tube([(0, 0, 0), (0, 0, .62)], .022, GOLD); [orb((0, 0, .26 + .15 * e), (.1, .1, .085), ('#ff5a2f', '#ffc21a', '#ff3f9a')[(i + e) % 3], rough=.3) for e in range(3)]
        for i, c in enumerate(('#ff2d3f', '#ffc21a')): b2 = Skin(k=.03, rough=.2, emit=.1); b2.disc((.42 + .25 * i, -.5, 2.06), .1, .2, c, rd=.04); b2.tube([(.42 + .25 * i, -.5, 2.24), (.42 + .25 * i, -.5, 2.4)], [.06, .03], W)
        # cannon mount
        m.disc((1.42, 0, 1.96), .46, .12, INDI); [m.tube([(1.42, s * .34, 2.0), (1.42, s * .3, 2.42)], [.14, .12], GOLD) for s in (-1, 1)]
        # neon sign: a chilli and bulbs
        with F((-.42, -.3, 4.16 if n < 2 else 4.0), pit=(0, 0, 0)[n], roll=0):
          with F(pit=(0, -4, -14)[n]):
            s = Skin(k=.03, vox=.036, rough=.4); s.box((0, 0, 0), (1.3, .09, .42), '#1b1560', r=.1); [s.tube([(x, 0, -.4), (x, .1, -.7)], .05, '#c9d6ff') for x in (-.9, .9)]
            on = lambda i: n < 2 and not (n == 1 and i % 3 == 1) or n == 2 and (i + int(P.t * 4)) % 4 == 0
            q = Skin(k=.04, vox=.03, emit=1.3 if n < 2 or P.t < .5 else .1); q.tube([(-.62, -.13, .2), (-.36, -.13, .1), (-.1, -.13, -.14), (.24, -.13, -.18)], [.07, .12, .1, .02], '#ff2640', n=6); q.tube([(-.62, -.13, .2), (-.74, -.13, .3)], [.05, .035], '#3dff8a')
            star((.66, -.16, .0), .24, GOLD, 5, .5, 0, 1.2 if on(0) else .05)()
            for i in range(9):
                x = -1.16 + .29 * i; lit = on(i) and (i + int(P.t * 2)) % 2 == 0
                for z in (-.34, .34): orb((x, -.11, z), (.055, .05, .055), ('#ff3fa0', GOLD, '#37d8ff')[i % 3], emit=1.5 if lit else .35 if n < 2 else .1, sub=2)
        for i, x in enumerate((-2.0, 1.1)):                                                                  # paper lamps
            if n == 2 and i: continue
            l = Skin(k=.02, vox=.032, rough=.5, emit=.9); l.ell((x + .05 * math.sin(P.t * 6.28), -.95, 3.02), (.2, .2, .23), ('#ff3f5f', '#ffb21a')[i]); m.disc((x, -.95, 3.26), .09, .03, GOLD); m.tube([(x, -.95, 3.28), (x, -.9, 3.46)], .015, GOLD)
        k = Skin(k=.01, vox=.026, rough=.8)
        if n:
            for pts in (((-.9, -.91, 1.62), (-.7, -.94, 1.42), (-.84, -.94, 1.24), (-.62, -.94, 1.0)), ((.7, -.94, 1.6), (.86, -.94, 1.36), (.7, -.94, 1.2))): k.tube(list(pts), .035, '#2a0a30', n=1)
            for sx in (-1, 1): k.box((.2, -.95, 1.14), (.3, .03, .075), '#ffd9ea', rot=(0, sx * 40, 0), r=.03)     # plaster
        if n == 2:
            for x, z, rr in ((-1.5, 1.1, .2), (1.35, 1.2, .24), (.12, 1.0, .15)): k.ell((x, -.93, z), (rr, .08, rr * 1.1), '#2a0a30')
            for i, (x, y, z, h) in enumerate(((1.2, -.5, 1.85, .7), (1.55, -.3, 1.85, .5), (-1.9, -.5, 1.85, .8))): flame((x, y, z), h * (1 + .25 * math.sin(P.t * 6.28 + i * 2)), .17, '#ff6a1a', '#ffe14a', -.12)
        v = P.t * 6.283; sm = Skin(k=.1, vox=.036, rough=.9, emit=.3, glass=.5); col = '#e6ecff' if n < 2 else '#7a70b8'
        for i in range(2 + n): f = (P.t + i / (2 + n)) % 1; sm.ell((-1.2 - .3 * f + .08 * math.sin(v + i), -.1, 2.62 + f * .62 if n < 2 else 2.7 + f * 1.4), (.12 + .16 * f + .05 * n) * (1 - .5 * f ** 4), col)

def cannon(P, L):
    """pivot = the axle at the origin; muzzle at x = +1.35"""
    m = Skin(k=.03, vox=.026, rough=.24, metal=.25, emit=.08); s = P.hold
    m.tube([(-.62 * s, 0, 0), (.1, 0, 0), (1.0 * s, 0, 0)], [.36, .4, .33], '#4a35e8', n=6); m.ell((-.66 * s, 0, 0), (.2, .36, .36), '#ff1f3d'); m.ell((-.9 * s, 0, 0), .12, GOLD)
    for x, r in ((-.4, .385), (.1, .405), (.55, .37)): m.ring((x * s, 0, 0), r, .06, GOLD, rot=(0, 90, 0))
    m.disc((1.16 * s, 0, 0), .4, .17, '#ff1f3d', rot=(0, 90, 0), r2=.48, rd=.06); m.ring((1.33 * s, 0, 0), .42, .075, GOLD, rot=(0, 90, 0)); orb((1.31 * s, 0, 0), (.06, .37, .37), '#1b0f45')
    for q in (-1, 1): m.disc((0, q * .42, 0), .16, .07, GOLD, rot=(90, 0, 0))
    star((.32, -.5, .0), .0001 if P.fx2 else .17, '#ffffff', 5, .5, 0, .6)()

def gate(P, L):
    """an alley mouth with teeth; the portal is its throat"""
    n = st(L); c = ('#5b35e8', '#5b35e8', '#5a2fc8')[n]; b = bskin(.14, rough=.4, emit=.12); m = bskin(.04, rough=.3, metal=.15, emit=.12); j = J(P, .5)
    with F((0, 0, P.bob), pit=P.pit):
        for s in (-1, 1):                                                                                    # pillars of stacked shophouse bricks
            for i in range(7): z = .36 + .62 * i; w = .62 + .05 * (i % 2); b.box((.02 * (i % 2), s * (1.62 + .05 * math.sin(i * 2) - .06 * i), z), (w, .46, .33), (c, '#7450ff')[i % 2], r=.13, k=.05)
            b.ell((.1, s * 1.7, .18), (.9, .72, .34), c)
            with F((.62, s * 1.45, 3.3), pit=P.arm): b.tube([(0, 0, 0), (.4, s * .2, -.3), (.62, s * .12, -.8)], [.24, .18, .14], c); [b.tube([(.62, s * .12 + e * .1, -.82), (.74, s * .12 + e * .16, -1.1)], [.08, .02], AQUA, k=.03) for e in (-1, 0, 1)]       # claws on the posts
        b.tube([(0, -1.5, 4.5), (0, -.9, 5.02), (0, 0, 5.2), (0, .9, 5.02), (0, 1.5, 4.5)], [.56, .6, .66, .6, .56], c, n=7); b.ell((.34, 0, 4.86), (.5, 1.2, .4), '#7450ff')
        for s in (-1, 1):
            if n == 2 and s > 0: b.tube([(0, s * 1.1, 5.2), (-.05, s * 1.4, 5.6)], [.28, .2], MAG); continue
            b.tube([(0, s * 1.1, 5.2), (-.05, s * 1.6, 5.75), (.1, s * 1.5, 6.4)], [.3, .22, .03], MAG)
        for i, y in enumerate((-.5, 0, .5)): b.cone((-.05, y, 5.6), (-.2, y * 1.2, 6.15 + .2 * (i == 1)), .2, MAG)
        # portal
        o = .55 + .45 * min(1, j * 2); col = (MAG, '#ff5a4a', '#ff8a1f')[n]
        orb((-.1, 0, 2.2), (.16, 1.36, 2.3 * o), '#1a0648', emit=.1); orb((-.02, 0, 2.2), (.12, 1.14, 2.0 * o), '#8a1fff', emit=.7); orb((.05, 0, 2.2), (.1, .82, 1.5 * o), col, emit=1.0); orb((.12, 0, 2.2), (.07, .42, .8 * o), '#ffd9ff', emit=1.2)
        k = Skin(k=.02, vox=.036, emit=1.1)
        for a0 in (0, 120, 240): k.tube([(.2, x, 2.2 + z * 1.7 * o) for x, _, z in spiral((0, 0), 1.05, .25, a0 - P.fx2 * 120, a0 + 190 - P.fx2 * 120, 7)], taper(.05, .015, 7), '#ffb3f6')
        for i in range(6): y = -1.0 + .4 * i; t = Skin(k=.01, vox=.034, rough=.25); t.cone((.42, y, 4.62 - .16 * abs(y)), (.5, y * .96, 3.95 - .1 * (i % 2) - .2 * (1 - o)), .2, '#eef3ff', tip=.015) if not (n == 2 and i in (1, 4)) else None
        for i in range(5): y = -.84 + .42 * i; t = Skin(k=.01, vox=.034, rough=.25); t.cone((.42, y, .0), (.46, y * .96, .62 + .1 * (i % 2) + .3 * (1 - o)), .19, '#eef3ff', tip=.015) if not (n and i == 3) else None
        with F((.52, 0, 5.02), pit=P.head - 6): geyes(P, (.2, .62, 0), .44, (LAMP, LAMP, HOT)[n], yaw=12, mood=(16, 20, 28)[n], half=(.5, .42, .32)[n])
        if n:
            q = bskin(.02, emit=1.1); q.vox = .036
            for pts in (((.66, -1.5, 3.1), (.7, -1.62, 2.7), (.7, -1.4, 2.4), (.7, -1.58, 2.0)), ((.72, 1.45, 1.7), (.7, 1.6, 1.3), (.72, 1.42, 1.0))) + ((((.74, -1.6, 1.4), (.74, -1.4, 1.0), (.72, -1.64, .7)), ((.7, .7, 4.5), (.72, 1.0, 4.2), (.7, 1.3, 4.2))) if n == 2 else ()): q.tube(list(pts), .05, LAMP, n=1)
        if n == 2:
            for i, (x, y, z, h) in enumerate(((0, -1.6, 4.5, .9), (0, 1.3, 5.2, .8), (.2, -.3, 5.5, .7))): flame((x, y, z), h * (1 + .2 * math.sin(i * 2 + P.fx2 * 6.28)), .26, HOT, LAMP, -.3)
            puffs([(.2, -1.9, 5.4 + .2 * math.sin(P.fx2 * 6.28), .3), (0, -2.0, 5.9, .22)], '#8a6bff', .4)()

# ---------------------------------------------------------------- minions
def kidgoat(P, L): goat(P, 'kid')
def tail_(P, L):
    c = '#c6ee1e'; o = '#ff4a2a'; g = Skin(k=.07); a = P.sway
    with F((0, 0, P.bob)):
        pts = [(0, 0, .16), (.02, 0, .5), (math.sin(math.radians(a)) * .5, 0, .92), (math.sin(math.radians(a)) * .9 - .1, 0, 1.3), (math.sin(math.radians(a)) * .7 - .5, 0, 1.46), (-.62 + math.sin(math.radians(a)) * .5, 0, 1.2)]
        g.tube(pts, [.36, .32, .25, .19, .13, .06], c, n=7)
        for i in (1, 2, 3): g.ell(pts[i], (.5, .5, .075), o, op='paint')
        b = Skin(k=.04, rough=.6); b.ell((0, 0, .18), (.42, .42, .2), W); b.ring((0, 0, .26), .38, .05, '#ff9cc4'); b.ell((.1, -.38, .22), (.1, .05, .07), '#ff4f7a', op='paint')
        for s in (-1, 1): b.tube([(.36, -.1, .26), (.56, -.1 + s * .16, .36 + .1 * s)], [.05, .09], W)
def wall_(P, L):
    r = '#f5182f'; b = Skin(k=.02, vox=.036, rough=.4)
    with F((0, 0, .1 + P.bob), pit=P.pit - 11):
        b.box((0, 0, .72), (1.0, .64, .34), r, r=.08); b.box((0, 0, .9), (.88, .52, .34), '#7a1030', op='sub', r=.05)
        for s in (-1, 1): b.box((0, s * .64, 1.02), (1.06, .07, .07), GOLD, r=.05)
        for i in range(4): b.ell((-.72 + .48 * i, -.66, .72), (.14, .12, .14), ('#ffd21a', W)[i % 2], op='paint', w=.015)
        awning((.1, .1, 1.5), .95, .62, 5, (r, '#ffd21a'), 16, (4,)); [b.tube([(x, .4, 1.0), (x * .9, .3, z)], .05, GOLD) for x, z in ((-.8, 1.3), (.7, 1.75))]
    with F((.72, -.95, .34), roll=66, yaw=12): q = Skin(k=.03, vox=.032, rough=.35); q.ring((0, 0, 0), .6, .085, '#7a3df0'); q.disc((0, 0, 0), .17, .1, GOLD); [q.tube([(0, 0, 0), (math.cos(a) * .54, math.sin(a) * .54, 0)], .05, GOLD) for a in (0, .8, 1.6, 2.4, 3.9, 4.7)]
    with F((-.86, -.72, .55), roll=90): q = Skin(k=.03, vox=.032, rough=.35); q.ring((0, 0, 0), .52, .085, '#7a3df0'); q.disc((0, 0, 0), .16, .1, GOLD); [q.tube([(0, 0, 0), (math.cos(a) * .48, math.sin(a) * .48, 0)], .05, GOLD) for a in (0, 1.05, 2.1, 3.14, 4.2, 5.2)]
    p = Skin(k=.02, rough=.5); [p.box(c, (.5, .07, .05), k, rot=(0, a, y), r=.02) for c, a, y, k in (((1.1, -.2, .35), 48, 10, r), ((-1.15, .1, .4), -52, -8, GOLD), ((.2, -.9, .1), 4, 30, '#ff5a6a'))]
def snack(P, L):
    b = Skin(k=.03, vox=.034, rough=.3, emit=.05)
    with F((0, 0, P.bob), pit=P.pit):
        for x in (-.62, .62):
            for s in (1, -1): wheel((x, s * .5, .3), .3, P.spin, '#ff3fa0', side=s)
        b.box((0, 0, .8), (1.05, .5, .34), '#1a8cff', r=.12); b.box((0, -.52, .82), (.9, .04, .2), W, r=.04); [b.ell((-.6 + .4 * i, -.56, .82), (.11, .04, .11), ('#ff3fa0', GOLD)[i % 2]) for i in range(4)]
        b.box((0, 0, 1.2), (1.14, .6, .07), '#eaf0ff', r=.05); po = Skin(k=.02, rough=.25, metal=.2); [po.tube([(x, s * .46, 1.2), (x, s * .46, 2.0)], .04, '#c9d6ff') for x in (-.9, .9) for s in (-1, 1)]
        awning((0, 0, 2.0), 1.12, .62, 6, ('#ff3fa0', W)); po.tube([(-.95, 0, 2.3), (-.95, 0, 3.0)], .035, GOLD)
        with F((-.95, 0, 2.82), yaw=20): po.tube([(-.04, 0, 0), (-.3, 0, .04 + P.sway / 200), (-.62, 0, -.02 - P.sway / 200)], [.16, .12, .02], '#ff1f3d')
        for i in range(3):                                                                                   # giant meatball skewers with a brave face
            x = -.5 + .5 * i; po.tube([(x, 0, 1.2), (x, 0, 1.98)], .025, GOLD); [orb((x, -.02, 1.36 + .22 * e), (.14, .14, .125), ('#ff6a2f', '#ffb21a', '#ff3f7a')[(i + e) % 3], rough=.25) for e in range(2)]
        with F((1.04, 0, .86)): eyes(P, (0, .22, .02), .17, yaw=10, lid='#1a8cff', mood=8, half=.8)

# ---------------------------------------------------------------- dishes: shell (spins in the air) and impact
def chilli_(c, k, pit, yaw=0):
    with F(c, pit=pit, yaw=yaw, zoom=k): s = Skin(k=.04, rough=.18, emit=.15); s.tube([(-.46, 0, .12), (-.1, 0, .1), (.26, 0, -.04), (.5, 0, -.26)], [.14, .2, .15, .02], '#ff1f2f', n=6); s.tube([(-.46, 0, .12), (-.66, 0, .26)], [.09, .045], '#2ee07a'); s.ell((-.48, 0, .13), (.1, .15, .13), '#2ee07a', k=.03); orb((-.06, -.14, .2), (.14, .05, .04), W, emit=.8, sub=2)
def dish_shell(kind, t):
    if kind == 'chilli': chilli_((0, 0, 0), 1, 20); chilli_((-.05, .1, .26), .8, -24, 30); flame((-.5, 0, .05), .62, .24, '#ff7a1a', '#ffe14a', -.4)
    elif kind == 'ice':
        s = Skin(k=.1, rough=.3, emit=.2); s.ell((0, 0, .12), (.44, .44, .4), '#dff6ff'); s.ell((.02, -.02, .3), (.4, .4, .26), '#ff4fa0', k=.04); s.tube([(.2, -.3, .3), (.24, -.4, .04)], [.1, .07], '#ff4fa0'); b = Skin(k=.03, rough=.2, emit=.1); b.ell((0, 0, 0), (.5, .5, .46), '#2f8cff', clip=((-1, -1, -1), (1, 1, 0))); b.ring((0, 0, 0), .48, .05, W); orb((0, 0, .62), (.1, .1, .1), '#ff1f3d')
    elif kind == 'sticky':
        s = Skin(k=.08, rough=.5, emit=.12); [s.ell((math.cos(a * 2.4) * .3 * (a % 3) / 2, math.sin(a * 2.4) * .3, -.1 + .14 * (a % 4)), (.26, .26, .22), W) for a in range(8)]; b = Skin(k=.03, rough=.5); b.ring((0, 0, -.1), .42, .07, '#ff3fa0', rot=(20, 10, 0)); b.ring((0, 0, .08), .42, .05, GOLD, rot=(20, 10, 0))
    elif kind == 'fishsauce':
        with F(pit=64): s = Skin(k=.05, rough=.12, emit=.3); s.disc((0, 0, -.1), .24, .42, '#ff9a14', rd=.08); s.tube([(0, 0, .3), (0, 0, .62)], [.14, .09], '#ff9a14'); s.disc((0, 0, .7), .11, .08, '#ff1f3d'); s.disc((0, 0, -.1), .25, .17, W, rd=.02, k=.01); fish(None, (.05, -.25, -.1), .3, 0, 0, '#2f7dff')
    elif kind == 'lime':
        s = Skin(k=.04, rough=.3, emit=.12); s.ell((0, 0, 0), (.46, .46, .46), '#5fe03a', clip=((-1, -.1, -1), (1, 1, 1))); s.disc((0, -.1, 0), .45, .05, '#e6ffd0', rot=(90, 0, 0)); [s.ell((math.cos(a * .785) * .23, -.15, math.sin(a * .785) * .23), (.15, .05, .075), '#a8f24a', rot=(0, a * 45, 0), k=.01) for a in range(8)]; [bubble(c, r) for c, r in (((-.5, -.2, .3), .14), ((-.62, -.1, -.05), .1), ((-.34, -.3, .56), .09))]
    else:
        s = Skin(k=.04, rough=.45, emit=.08); s.ell((0, 0, 0), (.46, .42, .42), '#a6e02a'); s.tube([(-.4, 0, .1), (-.66, 0, .2)], [.08, .06], '#3cb54a')
        for i in range(34): z = 1 - 2 * (i + .5) / 34; q = (1 - z * z) ** .5; a = i * 2.4; v = (math.cos(a) * q, math.sin(a) * q, z); s.cone((v[0] * .4, v[1] * .36, v[2] * .36), (v[0] * .64, v[1] * .58, v[2] * .58), .11, '#e6ee3a', k=.02)
def dish_hit(kind, i):
    """5 frames, centred on the ground point"""
    f = (.35, .75, 1, 1.12, 1.2)[i]; fade = (1, 1, .8, .5, .25)[i]
    ray = lambda r, n, z=.5, ph=0: [(math.cos(a * 6.283 / n + ph) * r, -.3, max(.08, z + math.sin(a * 6.283 / n + ph) * r * .8)) for a in range(n)]
    if kind == 'chilli':
        if i < 4: burst((0, -.2, .7), 1.25 * f * (1 - .2 * (i == 3)), 12 * i)()
        for k, (x, h) in enumerate(((-.8, .9), (-.35, 1.4), (.15, 1.7), (.6, 1.3), (1.0, .8))): flame((x * f, -.4, 0), h * (.5, .9, 1.1, .8, .45)[i], .26 * (.4 + .6 * fade), '#ff5a1a', '#ffe14a', .12 * (-1) ** k)
    elif kind == 'ice':
        s = Skin(k=.01, vox=.032, rough=.08, emit=.45)
        for k, (x, h, l) in enumerate(((-.95, .7, -.4), (-.5, 1.2, -.25), (0, 1.6, 0), (.5, 1.25, .25), (.95, .75, .4), (-.2, .8, -.5), (.3, .85, .5))): s.cone((x * f, -.2 - .1 * (k % 2), 0), (x * f + l * f, -.2, h * f * (.5 + .5 * fade)), .2 * (.3 + .7 * fade), ('#8fe6ff', '#dff8ff')[k % 2], tip=.01)
        bits([(*p, .09 * fade + .02) for p in ray(1.3 * f, 9, .7)], '#ff7ac0', .6)(); shock(1.3 * f, '#bff2ff', w=.08 * fade)()
    elif kind == 'sticky':
        s = Skin(k=.2, vox=.036, rough=.3, emit=.2); s.ell((0, -.2, .14), (.95 * f, .6, .22), W)
        for k in range(7): a = math.pi * k / 6; s.tube([(0, -.2, .1), (math.cos(a) * 1.0 * f, -.3, .1 + math.sin(a) * 1.15 * f * (.3 + .7 * fade))], [.22, .1], W); s.ell((math.cos(a) * 1.05 * f, -.3, .12 + math.sin(a) * 1.2 * f * (.3 + .7 * fade)), .15, W)
        s.ell((.1, -.6, .16), (.3, .2, .12), '#ff9ccf', op='paint')
    elif kind in ('fishsauce', 'lime'):
        c, l = (('#ff9a14', '#ffe14a'), ('#7af03a', '#d8ffe6'))[kind == 'lime']; s = Skin(k=.12, vox=.036, rough=.1, emit=.4); s.ell((0, -.2, .05), (1.15 * f, .7, .1), c)
        for k in range(6): a = .35 + k * .49; h = (1.5 if kind == 'lime' else 1.2) * f * (.25 + .75 * fade); s.tube([(math.cos(a) * .3, -.3, .05), (math.cos(a) * .75 * f, -.3, h * math.sin(a) * .7), (math.cos(a) * 1.1 * f, -.3, h * math.sin(a))], [.2, .14 * fade + .02, .05], (c, l)[k % 2])
        bits([(p[0], p[1], p[2], .1 * fade + .03) for p in ray(1.35 * f, 7, .8, .3)], l, .7)()
        if kind == 'lime': [bubble((x * f, -.5, .4 + z * f), r * (.4 + .6 * fade)) for x, z, r in ((-.7, .9, .2), (.2, 1.3, .24), (.8, .7, .17), (-.2, .5, .14))]
    else:
        s = Skin(k=.01, vox=.032, rough=.4, emit=.2); [s.cone((p[0] * .55, p[1], p[2] * .6 + .2), p, .13 * fade + .02, ('#e6ee3a', '#a6e02a')[k % 2], tip=.01) for k, p in enumerate(ray(1.3 * f, 12, .65))]
        if i < 2: star((0, -.4, .7), .8 * f, '#fff07a', 10, .6)()
        g = Skin(k=.03, vox=.034, rough=.7, emit=.5); [g.tube([(x + .12 * math.sin(i + z0 * 5), -.5, .3 + .42 * f * z0 * 3 + .1 * e) for z0, e in ((0, 0), (.33, 1), (.66, 0), (1, 1))], [.03, .09 * fade + .02, .08 * fade + .02, .02], '#d66bff', n=5) for x in (-.7, 0, .7)]   # the smell
def dishes(P, L): (dish_hit(P.kind, P.i) if P.impact else dish_shell(P.kind, P.t))
# ---------------------------------------------------------------- shots of both sides, and what the bosses drop
def shot(kind):
    g = Skin(k=.04, vox=.022, rough=.25, emit=.3)
    if kind == 'bean': [g.ell((x, 0, z), (.17, .12, .12), '#ff3f5f', rot=(0, a, 0)) or g.ell((x, -.1, z), (.12, .05, .02), '#ffd9e0', rot=(0, a, 0), op='paint') for x, z, a in ((0, 0, 20), (-.3, .14, -10), (-.26, -.16, 40))]
    elif kind == 'beat': waves((-.5, 0, 0), 0, 1, 3, .1, .2, (AQUA, MAG, LAMP))()
    elif kind == 'bubble': bubble((0, 0, 0), .34)
    elif kind == 'coconut': coconut((0, 0, 0), .9)
    elif kind == 'dropping': bomb((0, 0, 0), .8)
    elif kind == 'ember': ember((0, 0, 0), .34)(); trail((-.8, 0, .08), (-.2, 0, 0), 3, .12, '#ff8a1f')()
    elif kind == 'fish': fish(None, (0, 0, 0), .9)
    elif kind == 'fruit': fruit((0, 0, 0), 1)
    elif kind == 'receipt': [g.box((-.2 + .2 * i, 0, .06 * (-1) ** i), (.13, .02, .16), W, rot=(0, 24 * (-1) ** i, 0), r=.015) for i in range(4)]; [g.box((-.2 + .2 * i, -.03, .06 * (-1) ** i), (.08, .02, .02), VIO, rot=(0, 24 * (-1) ** i, 0), r=.01) for i in range(4)]
    elif kind == 'spark': star((0, 0, 0), .42, LAMP, 7, .4, 10, 1.2)(); star((0, -.1, 0), .24, '#ffffff', 7, .4, 30, 1.2)()
    elif kind == 'tongue': g.ell((0, 0, 0), .2, '#ff3f78'); g.tube([(0, 0, 0), (-.8, 0, 0)], [.11, .07], '#ff3f78')
    elif kind == 'venom': spurt((-.5, 0, 0), (.14, 0, 0), .2, '#c83cff', [(-.6, 0, .16, .08), (-.3, 0, -.2, .07)])()
    elif kind == 'void': voidball((0, 0, 0), .34)
    elif kind == 'web': net((0, 0, 0), .44)()
    elif kind == 'wisp': g.ell((0, 0, 0), (.22, .2, .2), AQUA); g.tube([(0, 0, 0), (-.34, 0, .06), (-.7, 0, -.02)], [.2, .12, .01], '#9a5bff'); [orb((.12, -.16 + .05 * s, .04 + .07 * s), (.04, .03, .05), INK, sub=2) for s in (-1, 1)]
    elif kind == 'weight':                                                                                   # เจ๊ตาชั่ง drops this; about 2.2 units tall
        k = Skin(k=.06, vox=.04, rough=.28, metal=.25, emit=.1); k.disc((0, 0, .7), .85, .7, INDI, r2=.66, rd=.14); k.ring((0, 0, .34), .84, .09, MAG); k.ring((0, 0, 1.62), .3, .12, '#8ea4ff', rot=(90, 0, 0)); star((.5, -.62, .84), .3, LAMP, 5, .5, 0, .8)()
    else:                                                                                                    # 'stock': falls when ผู้จัดการ locks a floor
        k = Skin(k=.03, vox=.034, rough=.5, emit=.08); k.box((0, 0, .5), (.55, .5, .46), MAG, r=.06); k.box((0, 0, .5), (.57, .52, .09), LAMP, r=.03); k.box((0, 0, .94), (.57, .52, .05), '#ff7ad8', r=.03); [k.tube([(0, 0, .98), (s * .3, 0, 1.24), (s * .04, 0, 1.0)], .06, LAMP) for s in (-1, 1)]
SHOTS = ['bean', 'beat', 'bubble', 'coconut', 'dropping', 'ember', 'fish', 'fruit', 'receipt', 'spark', 'tongue', 'venom', 'void', 'web', 'wisp', 'weight', 'stock']
def shots(P, L): shot(P.kind)

# ================================================================ poses
T_ = lambda n, **k: [D(t=i / n, fx2=i / n, **k) for i in range(n)]
def turned(u, d): return {a: [{'turn': TURN[u], **f} for f in l] for a, l in d.items()}
PROPS = {'cart': (cart, (2.6, 2.6, .5, 5.2)), 'cannon': (cannon, (1.3, 2.0, .9, .9)), 'gate': (gate, (2.7, 2.7, .7, 6.8)), 'kidgoat': (kidgoat, (1.1, 1.2, .3, 2.0)), 'tail': (tail_, (1.1, 1.1, .3, 1.9)), 'wall': (wall_, (1.9, 1.9, .8, 2.6)), 'snack': (snack, (1.6, 1.7, .4, 3.2)),
         'dishes': (dishes, (2.2, 2.2, .6, 2.6)), 'shots': (shots, (1.2, 1.2, 1.2, 2.2))}
UNITS.update(PROPS); LEFT.add('gate')
for i in range(3):
    PHASES[('cart', f's{i}')] = ['idle', 'walk', 'fire', 'hit']; PHASES[('gate', f's{i}')] = ['idle', 'open', 'roar', 'hit'] + (['death'] if i == 2 else []) + (['closed'] if i == 0 else [])
ANIM['cart'] = turned('cart', dict(idle=T_(4), walk=[D(t=i / 4, spin=i / 4 / 5, bob=.03 * (i % 2), pit=(.6, -.6)[i % 2]) for i in range(4)], fire=[D(t=0, pit=3, x=-.08), D(t=.25, pit=1, x=-.03)], hit=[D(t=0, x=-.1, pit=4, bob=.03), D(t=.5, x=.03, pit=-1.5)]))
ANIM['cannon'] = turned('cannon', dict(idle=[D()], fire=[D(hold=.88, draw=[star((1.7, -.1, 0), .5, '#ff8a1f', 9, .55, 0, 1.1), star((1.74, -.3, 0), .3, '#fff07a', 9, .55, 20, 1.2)]), D(hold=.78, draw=[star((1.85, -.1, 0), .36, '#ff8a1f', 9, .5, 14, 1.1), puffs([(1.6, -.2, .3, .16), (1.7, -.2, -.26, .14)], '#ffffff', .4)]), D(hold=1.06, draw=[puffs([(1.7, -.2, .34, .12)], '#ffffff', .4)])]))
ANIM['gate'] = turned('gate', dict(idle=[D(jaw=.5 + cyc(t, .06), fx2=t * 1, head=cyc(t, 3), arm=cyc(t, 6), t=t) for t in (0, .25, .5, .75)], open=[D(jaw=.3, sz=.98, arm=-6), D(jaw=.95, sz=1.02, arm=14, anger=1, fx2=.3, draw=[star((-.5, 1.2, 2.3), 2.0, MAG, 12, .7)]), D(jaw=.8, sz=1.0, arm=8, fx2=.6)],
    roar=[D(jaw=.2, pit=-4, anger=1, arm=-14, head=-8), D(jaw=.9, pit=5, anger=1, arm=40, head=10, fx2=.3, draw=[waves((1.4, -.8, 2.6), 8, .6, 3, .7, .5, (MAG, LAMP, W))]), D(jaw=1, pit=6, anger=1, arm=46, head=12, fx2=.6, draw=[waves((1.4, -.8, 2.6), 8, 1, 3, .7, .5, (MAG, LAMP, W))])], hit=[D(x=-.1, pit=3, blink=1, jaw=.7), D(x=.04, pit=-1, blink=1, jaw=.4)], closed=[D(jaw=-.35, blink=1)],
    death=[D(x=-.06, pit=4, ko=1, jaw=1, draw=[burst((.8, -1.4, 3.8), .9)]), D(x=.06, pit=-3, ko=1, jaw=.7, sz=.92, draw=[burst((.8, -1.4, 1.6), 1.0, 20), burst((.8, 1.2, 4.4), .7)]), D(ko=1, jaw=.2, sz=.6, sx=1.06, draw=[puffs([(-1.6, -1, .5, .7), (1.5, -1, .5, .7), (0, -1.5, .6, .7), (.3, -1, 2.4, .6)], SOUL, .5), burst((.2, -1.6, 2.2), 1.2, 8)]), D(ko=1, jaw=-.3, sz=.2, sx=1.08, draw=[puffs([(-1.4, -1, 1.1, .5), (1.3, -1, 1.2, .5), (0, -1.5, 1.6, .5)], SOUL, .5), star((1.2, -1.4, 2.6), .3, LAMP, 4, .3), star((-1.2, -1.4, 2.9), .26, W, 4, .3)])]))
def kid(l): return [{**{k: v for k, v in f.items() if k != 'draw'}, 'sx': f.get('sx', 1) * .56, 'sz': f.get('sz', 1) * .56, 'x': f.get('x', 0) * .6, 'z': f.get('z', 0) * .7} for f in l]
ANIM['kidgoat'] = {a: kid(ANIM['goat'][a]) for a in ('idle', 'walk', 'attack', 'hit', 'death')}; STILL['kidgoat'] = D(sx=.56, sz=.56)
wag = lambda n, a: [D(sway=cyc(i / n, a), bob=.04 * abs(math.sin(6.283 * i / n)), t=i / n) for i in range(n)]
ANIM['tail'] = dict(idle=wag(6, 34), hit=[D(sway=-50, sz=.84, sx=1.1), D(sway=30, sz=1.06)], death=[D(sway=-60, z=.2, sz=1.1), D(sway=40, sz=.6, sx=1.1), D(sway=10, sz=.3, sx=1.1, draw=[puffs([(-.4, -.3, .3, .2), (.4, -.4, .3, .22)])])])
ANIM['wall'] = turned('wall', dict(idle=[D()], hit=[D(x=-.06, pit=5, bob=.03), D(x=.03, pit=-2)], death=[D(pit=8, sz=.9, draw=[burst((.4, -1, 1.2), .6)]), D(sz=.55, sx=1.05, draw=[puffs([(-.9, -.6, .4, .4), (.8, -.8, .4, .4), (0, -.9, .8, .36)])]), D(sz=.2, sx=1.08, draw=[puffs([(-.9, -.6, .8, .26), (.8, -.8, .9, .26)])])]))
ANIM['snack'] = turned('snack', dict(idle=[D(sway=cyc(i / 4, 12), sz=1 + cyc(i / 4, .012)) for i in range(4)], walk=[D(spin=i / 6, bob=.045 * abs(math.sin(6.283 * i / 6)), pit=cyc(2 * i / 6, 1.6), sway=cyc(i / 6, 20)) for i in range(6)], hit=[D(x=-.1, pit=5, blink=1), D(x=.03, pit=-2, blink=1)], death=[D(z=.12, pit=10, blink=1), D(pit=-8, ko=1, sz=.9, draw=[burst((.3, -1, 1.2), .6)]), D(pit=-14, ko=1, sz=.72, sx=1.04, draw=[puffs([(-.9, -.7, .3, .36), (.9, -.7, .3, .36)]), dizzy(.2, 2.2, 0)]), D(pit=-12, ko=1, sz=.74, sx=1.03, draw=[dizzy(.2, 2.2, 1)])]))
for u in ('cart', 'cannon', 'gate', 'wall', 'snack'): STILL[u] = D(turn=TURN[u])
DISH = ['chilli', 'ice', 'sticky', 'fishsauce', 'lime', 'durian']
ANIM['dishes'] = {**{d: [D(kind=d, impact=0, turn=-30)] for d in DISH}, **{d + '-hit': [D(kind=d, impact=1, i=i, turn=0) for i in range(5)] for d in DISH}}; STILL['dishes'] = D(kind='durian', impact=0)
ANIM['shots'] = {k: [D(kind=k, turn=-30)] for k in SHOTS}; STILL['shots'] = D(kind='weight')
