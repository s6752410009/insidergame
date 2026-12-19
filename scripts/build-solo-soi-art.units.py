"""The 24 characters of ศึกปากซอย. Loaded by build-solo-soi-art.py. Every function takes a Pose and a look (base, evo, A, B)."""
W = '#ffffff'; K = '#151a3a'; GOLD = '#ffc21a'; RED = '#f0142f'; PINK = '#ff8fb8'; STEEL = '#b9c8ea'; HOOF = '#2a2f5c'
# clan colour = the neckerchief every member wears
CLAN = dict(market='#ff1f3d', temple='#ffc400', canal='#14d2ff', rooftop='#ff3fb0', night='#b06bff')

def J(P, d): return d if P.jaw is None else P.jaw
def eyes(P, c, r, yaw=20, pit=4, iris=K, lid=None, mood=0, half=1.0, look=0, white=W, glow=0):
    """pair of big eyes at (x, half gap, z) in the head joint; lid colour with mood > 0 = fierce, < 0 = gentle; half = how open"""
    mood += 16 * P.anger; half -= .18 * P.anger
    for s in (-1, 1):
        with F((c[0], s * c[1], c[2]), yaw=s * yaw, pit=pit):
            if P.blink > .8:                                                                                  # closed: a happy curve
                Skin(k=.01, vox=.02, rough=.4).tube([(.36 * r - .2 * r * abs(v) ** 2, v * r * .8, (-.3 + .42 * (1 - v * v)) * r) for v in (-1, -.5, 0, .5, 1)], [.04, .05, .05, .05, .04], K); continue
            ly = -s * .10 * r + look * r
            orb((0, 0, 0), (.5 * r, r, 1.14 * r), white, emit=glow)
            orb((.27 * r, ly, 0), (.29 * r, .70 * r, .82 * r), iris, rough=.1)
            if iris != K: orb((.40 * r, ly, 0), (.2 * r, .42 * r, .54 * r), K, rough=.1)
            orb((.56 * r, ly - .24 * r, .32 * r), (.1 * r, .21 * r, .23 * r), W, emit=1); orb((.56 * r, ly + .2 * r, -.3 * r), (.07 * r, .1 * r, .11 * r), W, emit=1)
            h = half * (1 - P.blink) - .95 * P.blink
            if lid and h < .99: orb((-.02 * r, 0, 0), (.70 * r, 1.1 * r, 1.24 * r), lid, cut=(-s * mood, h), rough=.42)

def scarf(P, c, R, clan, pit=0, r=.1, yaw=200, n=1.0):
    """neckerchief: rolled band, knot and two tails that stream back"""
    g = Skin(k=.04, rough=.6, emit=.12); col = CLAN[clan]; dk = mix(col, '#5a1a8a', .25)
    with F(c, pit=pit):
        g.ring((0, 0, 0), R, r, col, flat=.75)
        with F((math.cos(math.radians(yaw)) * R, math.sin(math.radians(yaw)) * R, 0), yaw=yaw):
            g.ell((.05, 0, 0), (.11, .12, .12), col)
            for i, (a, z) in enumerate(((14, .06), (-14, -.16))):
                w = P.sway * (1 if i else .7)
                with F((.08, 0, 0), yaw=a, pit=-18 + 16 * (1 - i) + w): g.tube([(0, 0, 0), (.2 * n, 0, z * .3), (.46 * n, 0, z + .04 * w / 10)], [.05, .085, .11], dk if i else col)

def spiral(c, r0, r1, a0, a1, n=7, y=0, dy=0):
    """points of a spiral in the xz plane"""
    return [(c[0] + (r0 + (r1 - r0) * i / (n - 1)) * math.cos(math.radians(a0 + (a1 - a0) * i / (n - 1))), y + dy * i / (n - 1), c[1] + (r0 + (r1 - r0) * i / (n - 1)) * math.sin(math.radians(a0 + (a1 - a0) * i / (n - 1)))) for i in range(n)]
def taper(a, b, n): return [a + (b - a) * i / (n - 1) for i in range(n)]

def mouth(P, g, c, w, col=K, jaw=0, tongue=True):
    """open smiling mouth cut into the skin"""
    j = J(P, jaw)
    if j > .05:
        g.ell((c[0], c[1], c[2] - .06 * j), (.3, w, .05 + .16 * j), '#7a1238', op='sub', k=.03, w=.02)
        if tongue: orb((c[0] - .14, c[1], c[2] - .06 - .12 * j), (.2, w * .7, .05 + .04 * j), '#ff5d86', rough=.3)

# ================================================================ market
def dog(P, L):
    o = '#ff7a12'; d = '#f25a00'; g = Skin(k=.12)
    with F((0, 0, .92 + P.bob), pit=P.pit):
        g.ell((-.02, 0, 0), (.66, .43, .44), o); g.ell((.34, 0, .1), (.42, .42, .48), o); g.paint((.5, 0, -.16), (.42, .36, .5), W)
        with F((-.56, 0, .2), pit=P.tail):
            pts = spiral((.02, .42), .42, .2, 262, 20, 8); g.tube(pts, [.15, .19, .23, .25, .24, .21, .17, .1], o, k=.06); g.paint(pts[-1], (.3, .3, .26), W)
        for i, (x, y) in enumerate(((.4, -.27), (.4, .27), (-.45, -.27), (-.45, .27))):
            g.leg((x, y, -.12), (x + (.06 if i < 2 else -.04), y * 1.05), P.feet[i], (.21, .145), o, W, bend=.05 if i < 2 else -.14)
        scarf(P, (.44, 0, .42), .36, 'market', pit=-24)
        with F((.56 + P.hx, 0, .84 + P.hz), pit=P.head, yaw=-6 + P.hyaw):
            h = Skin(k=.1); h.ell((0, 0, 0), (.6, .64, .58), o); h.ell((.2, 0, -.16), (.5, .6, .4), o)
            h.paint((.42, 0, -.3), (.42, .5, .3), W); h.ell((.56, 0, -.14), (.32, .27, .21), W)
            for s in (-1, 1):
                h.tube([(-.1, s * .36, .34), (-.14, s * .46, .66), (-.1, s * .48, .9)], [.24, .16, .05], o); h.ell((-.0, s * .45, .62), (.09, .1, .2), PINK, rot=(-s * 8, 0, 0), op='paint')
                h.ell((.5, s * .24, .36), (.12, .1, .05), W, rot=(s * 14, 0, 0), op='paint')
            mouth(P, h, (.66, 0, -.28), .17, jaw=.42)
            orb((.86, 0, -.03), (.1, .13, .1), K)
            if P.fx > .02:                                                                                     # howl
                q = Skin(k=.01, rough=.4, emit=.9)
                for i in range(3):
                    n = (P.fx * 1.15 - .3 * i); R2 = .34 + .62 * n
                    if n > 0: q.tube([(.78 + math.cos(math.radians(e)) * R2, 0, -.3 + math.sin(math.radians(e)) * R2) for e in (-38, -19, 0, 19, 38)], [.02, .05 - .02 * n, .06 - .02 * n, .05 - .02 * n, .02], ('#ffd21a', '#ff8a1f', '#ff3f6e')[i])
            eyes(P, (.44, .28, .12), .215, lid=d, mood=4, half=.86)

def squirrel(P, L):
    c = '#ff74ac'; lt = '#ffe6f0'; g = Skin(k=.09); t = Skin(k=.1, rough=.6)
    with F((-.28, 0, .3 + P.bob), pit=P.tail):
        pts = [(.05, 0, 0), (-.3, 0, .12), (-.56, 0, .55), (-.5, 0, 1.15), (-.22, 0, 1.6), (-.42, 0, 1.92), (-.68, 0, 1.78)]
        t.tube(pts, [.14, .27, .38, .44, .38, .24, .08], c, n=12); t.paint((-.5, 0, 1.95), (.5, .5, .42), W)
        for x, z in ((-.62, .5), (-.6, 1.2)): t.ell((x, 0, z), (.2, .1, .2), c)
    with F((0, 0, .58 + P.bob), pit=P.pit):
        g.ell((0, 0, 0), (.34, .34, .42), c); g.paint((.26, 0, -.02), (.26, .26, .36), lt)
        for i, (x, y) in enumerate(((.02, -.2), (.02, .2))): g.leg((x - .06, y, -.14), (x + .06, y), P.feet[i], (.18, .1), c, '#ffd9dc', bend=.14, toe=.1)
        scarf(P, (.06, 0, .36), .25, 'market', pit=-8, r=.085, n=.7)
        # coin held up in front
        with F((.24, -.1, .12), pit=P.arm):
            g.tube([(-.06, -.2, .02), (.12, -.22, -.04), (.34, -.12, .06)], [.1, .085, .08], c); g.tube([(-.06, .3, .02), (.12, .32, -.04), (.34, .16, .06)], [.1, .085, .08], c)
            co = Skin(k=.02, rough=.22, metal=.25, emit=.18)
            with F((.5, 0, .16), pit=8, yaw=-38): co.disc((0, 0, 0), .29, .055, GOLD, rot=(0, 90, 0)); co.ring((.05, 0, 0), .2, .03, '#ff9d00', rot=(0, 90, 0)); co.box((.06, 0, 0), (.03, .035, .12), '#ff9d00', r=.02)
        with F((.1 + P.hx, 0, .72 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.44, .47, .42), c); h.ell((.2, 0, -.12), (.32, .38, .26), c)
            h.ell((.24, 0, .06), (.4, .6, .15), '#3a1d7a', op='paint')                                       # bandit mask
            h.paint((.4, 0, -.2), (.24, .34, .16), lt); h.ell((.46, 0, -.1), (.12, .13, .1), lt); orb((.57, 0, -.06), (.06, .075, .055), K)
            for s in (-1, 1): h.tube([(-.1, s * .28, .26), (-.14, s * .34, .5), (-.14, s * .36, .72)], [.15, .11, .03], c); h.ell((-.04, s * .33, .46), (.06, .07, .13), PINK, op='paint')
            h.box((.5, 0, -.25), (.03, .06, .07), W, r=.02, k=.01)
            eyes(P, (.32, .21, .06), .18, lid='#3a1d7a', mood=12, half=.78)

def buffalo(P, L):
    c = '#5069ea'; d = '#3a4cc0'; g = Skin(k=.16, vox=.038)
    with F((-.1, 0, 1.18 + P.bob), pit=P.pit):
        g.ell((-.25, 0, 0), (.98, .66, .66), c); g.ell((.45, 0, .18), (.72, .68, .76), c)
        g.tube([(-1.15, 0, .2), (-1.42, 0, .05), (-1.46 + P.tail * .01, 0, -.4)], [.09, .06, .05], c); g.ell((-1.46 + P.tail * .012, 0, -.5), (.1, .1, .17), K)
        for i, (x, y) in enumerate(((.5, -.4), (.5, .4), (-.85, -.4), (-.85, .4))): g.leg((x, y, -.2), (x + (.04 if i < 2 else -.02), y), P.feet[i], (.34, .21), c, HOOF, bend=.05 if i < 2 else -.12, toe=.04, pawr=.24)
        scarf(P, (.92, 0, .22), .56, 'market', pit=-62, r=.12)
        with F((1.24 + P.hx, 0, .22 + P.hz), pit=-12 + P.head, yaw=-12 + P.hyaw):
            h = Skin(k=.12, vox=.034); h.ell((0, 0, .05), (.55, .58, .56), c); h.ell((.42, 0, -.24), (.46, .46, .36), '#8ea0ff'); h.ell((.2, 0, .0), (.4, .5, .4), c)
            for s in (-1, 1):
                h.tube([(-.1, s * .5, .14), (-.18, s * .8, .12), (-.2, s * 1.0, .02)], [.1, .15, .05], c); h.ell((-.12, s * .8, .12), (.1, .16, .09), PINK, op='paint')
                orb((.83, s * .17, -.14), (.06, .09, .07), K)
            mouth(P, h, (.8, 0, -.44), .2, tongue=False)
            m = Skin(k=.03, rough=.25, metal=.35)
            for s in (-1, 1): m.tube([(-.02, s * .3, .46), (-.1, s * .76, .56), (-.06, s * 1.06, .88), (.06, s * 1.0, 1.26), (.2, s * .7, 1.5)], [.19, .19, .16, .1, .02], STEEL); m.ring((-.07, s * .62, .56), .2, .05, GOLD, rot=(90 - s * 10, 0, 0))
            m.ell((.1, 0, .32), (.5, .42, .36), STEEL, clip=((-.1, -.42, -.2), (.5, .42, .36))); m.ell((.56, 0, .36), (.05, .06, .06), GOLD)   # iron forehead plate
            m.ring((.9, 0, -.34), .14, .04, GOLD, rot=(0, 78, 0))
            eyes(P, (.46, .3, .06), .2, yaw=24, lid=d, mood=24, half=.45)

def goat(P, L):
    c = '#f4f1ff'; d = '#cfc6ff'; g = Skin(k=.12); w = Skin(k=.12)
    with F((-.06, 0, .98 + P.bob), pit=P.pit):
        g.ell((0, 0, 0), (.68, .44, .46), c); g.ell((.36, 0, .1), (.42, .42, .5), c)
        g.tube([(-.62, 0, .2), (-.8, 0, .4), (-.94, 0, .42)], [.12, .13, .05], c)
        for i, (x, y) in enumerate(((.4, -.25), (.4, .25), (-.42, -.25), (-.42, .25))): g.leg((x, y, -.14), (x + (.06 if i < 2 else -.04), y), P.feet[i], (.18, .11), c, '#7a3df0', bend=.05 if i < 2 else -.13, toe=.03, pawr=.14)
        scarf(P, (.5, 0, .34), .34, 'market', pit=-38)
        with F((.74 + P.hx, 0, .72 + P.hz), pit=-10 + P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.1); h.ell((0, 0, 0), (.46, .47, .46), c); h.ell((.36, 0, -.18), (.36, .3, .28), c); h.paint((.7, 0, -.1), (.12, .14, .1), PINK)
            h.tube([(.36, 0, -.38), (.4, 0, -.62), (.3, 0, -.86)], [.14, .11, .02], d)
            for s in (-1, 1):
                h.tube([(-.02, s * .38, .08), (-.1, s * .64, .04), (-.16, s * .8, -.1)], [.1, .13, .05], c); h.ell((-.04, s * .64, .06), (.07, .14, .08), PINK, op='paint')
                orb((.69, s * .09, -.1), (.03, .045, .035), '#c0387a')
            mouth(P, h, (.66, 0, -.3), .11, jaw=.15, tongue=False)
            m = Skin(k=.02, rough=.3, metal=.2)
            for s in (-1, 1):
                with F((-.08, s * .3, .16), roll=-s * 8): m.tube(spiral((-.12, .06), .34, .25, 66, 400, 10, dy=s * .26), taper(.17, .05, 10), GOLD)
            eyes(P, (.32, .25, .08), .165, yaw=24, iris='#ff8a00', lid=d, mood=20, half=.6)

def macaque(P, L):
    c = '#4f7bff'; f = '#ffc9bd'; g = Skin(k=.1)
    with F((0, 0, .84 + P.bob), pit=P.pit):
        g.ell((0, 0, 0), (.4, .4, .5), c); g.paint((.3, 0, -.04), (.28, .3, .42), f)
        g.tube([(-.28, 0, -.22), (-.62, 0, -.3), (-.92, 0, .05), (-.86, 0, .5), (-1.1, 0, .78), (-1.34, 0, .6)], [.1, .09, .085, .08, .08, .07], c, n=6)
        for i, (x, y) in enumerate(((.02, -.24), (.02, .24))): g.leg((x, y, -.2), (x + .06, y * 1.1), P.feet[i], (.2, .125), c, f, bend=.12, toe=.12)
        scarf(P, (.06, 0, .42), .3, 'market', pit=-6)
        with F((-.02, -.36, .26), pit=P.arm):                                                                # throwing arm with the coconut
            g.tube([(0, 0, 0), (-.34, -.14, .2), (-.42, -.1, .62)], [.15, .12, .11], c); g.ell((-.42, -.08, .7), (.15, .14, .13), f, k=.04)
            n = Skin(k=.03, rough=.5); n.ell((-.44, -.02, 1.08), (.36, .36, .35), '#23c45a')
            with F((-.44, -.02, 1.08), pit=30, roll=25): n.ell((0, 0, .34), (.17, .17, .07), W); n.ell((0, 0, .4), (.07, .07, .04), '#7fe0ff'); n.paint((0, 0, -.3), (.2, .2, .12), '#139a45')
        with F((.04, .36, .24), pit=P.arm2): g.tube([(0, 0, 0), (.3, .1, -.12), (.6, .02, .1)], [.14, .115, .1], c); g.ell((.66, 0, .14), (.13, .12, .12), f, k=.04)
        with F((.12 + P.hx, 0, .88 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.52, .56, .52), c)
            for s in (-1, 1): h.ell((.26, s * .18, .08), (.3, .28, .27), f, k=.05); h.ell((-.06, s * .58, .04), (.1, .2, .22), c); h.ell((.02, s * .61, .04), (.08, .14, .15), PINK, op='paint')
            h.ell((.34, 0, -.2), (.32, .36, .25), f, k=.06)
            for i in range(4): h.tube([(.2 - .16 * i, 0, .44 - .03 * i * i), (.12 - .2 * i, 0, .78 - .06 * i * i)], [.14, .02], '#2f52d8', k=.05)   # crest
            for s in (-1, 1): orb((.66, s * .05, -.1), (.02, .028, .022), '#b0386a')
            mouth(P, h, (.62, 0, -.3), .18, jaw=.55)
            eyes(P, (.45, .2, .1), .185, yaw=14, lid=c, mood=14, half=.8)

# ================================================================ temple
def rooster(P, L):
    c = '#fbfaff'; r = '#ff1f3d'; y = '#ffb300'; g = Skin(k=.12)
    with F((0, 0, .92 + P.bob), pit=8 + P.pit):
        g.ell((0, 0, 0), (.52, .44, .46), c); g.ell((.26, 0, .16), (.36, .38, .42), c); g.ell((-.42, 0, .16), (.34, .28, .28), c)
        for i, (a, n, col) in enumerate(((172, 1.0, '#7a3df0'), (155, 1.2, '#1f6bff'), (138, 1.3, r), (120, 1.22, y), (103, 1.0, '#1f6bff'))):   # sickle tail
            for s in ((-1, 1) if i % 2 else (0,)):
                t = Skin(k=.03, rough=.35)
                with F((-.5, s * .12, .22), yaw=s * 12, pit=P.tail):
                    q = math.radians(a); p = lambda d, e: (math.cos(q + e) * d, 0, math.sin(q + e) * d); t.tube([(0, 0, 0), p(n * .5, -.18), p(n * .85, 0), p(n, .42)], [.09, .15, .14, .04], col)
        for s in (-1, 1):
            with F((.06, s * .4, .16), roll=s * (P.wing)):
                w = Skin(k=.05); w.ell((-.06, s * .04, -.1), (.32, .09, .24), '#1f6bff')
                for i in range(3): w.ell((-.26 - .05 * i, s * .07, -.06 - .13 * i), (.26, .06, .09), ('#1f6bff', '#7a3df0', r)[i], rot=(0, 12, 0))
        for i, (x, yy) in enumerate(((.04, -.2), (.04, .2))):
            q = Skin(k=.04); h = world((x, yy, -.3)); f = P.feet[i]
            g.ell((x, yy, -.32), (.2, .17, .2), c)
            with Root():
                a = Vector((x + .06 + f[0], yy, f[1] + .07)); q.tube([h, (h + a) / 2 + Vector((-.08, 0, 0)), a], .06, y)
                for e in (-32, 0, 32): q.tube([a, a + Vector((math.cos(math.radians(e)) * .27, math.sin(math.radians(e)) * .27, -.02))], [.06, .05], y)
                q.tube([a, a + Vector((-.16, 0, .0))], [.05, .04], y)
        g.tube([(.28, 0, .2), (.4, 0, .6), (.44, 0, .9)], [.34, .27, .27], c)
        scarf(P, (.4, 0, .52), .3, 'temple', pit=-12)
        b = Skin(k=.02, rough=.25, metal=.3, emit=.1)                                                        # festival bell
        with F((.72, -.06, .26), pit=-10 + P.sway): b.ell((0, 0, 0), (.17, .17, .19), y, clip=((-.2, -.2, -.1), (.2, .2, .2))); b.ring((0, 0, -.1), .155, .035, '#ff8a00'); b.ell((0, 0, -.15), .05, r)
        with F((.48 + P.hx, 0, 1.08 + P.hz), pit=8 + P.head, yaw=-6 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.38, .38, .38), c); j = J(P, .45)
            for i, (x, z, s) in enumerate(((.24, .4, .15), (.04, .5, .19), (-.18, .44, .17), (-.34, .26, .13))): h.ell((x, 0, z), (s * .9, .085, s * 1.25), r, rot=(0, 10 - 14 * i, 0), k=.05)
            bk = Skin(k=.03, rough=.3)
            with F((.28, 0, -.0), pit=14 * j): bk.tube([(0, 0, .03), (.26, 0, .04), (.48, 0, -.05)], [.15, .11, .02], y)
            with F((.28, 0, -.06), pit=-26 * j): bk.tube([(0, 0, -.02), (.34, 0, -.02)], [.11, .025], '#ff8a00')
            for s in (-1, 1): h.tube([(.3, s * .08, -.18), (.34, s * .1, -.42)], [.08, .12], r, k=.03); h.ell((.2, s * .34, -.02), (.16, .08, .16), '#ff6a7e', op='paint')
            eyes(P, (.23, .23, .1), .17, yaw=34)

def elephant(P, L):
    c = '#7d9bf2'; d = '#5f7de0'; g = Skin(k=.2, vox=.045)
    with F((-.25, 0, 1.5 + P.bob), pit=P.pit):
        g.ell((-.1, 0, .06), (1.12, .84, .88), c); g.ell((.5, 0, .1), (.8, .8, .86), c)
        g.tube([(-1.16, 0, .3), (-1.38, 0, .1), (-1.42 + .01 * P.tail, 0, -.34)], [.09, .065, .05], c); g.ell((-1.42 + .012 * P.tail, 0, -.42), (.08, .08, .14), '#3a4fb0')
        for i, (x, y) in enumerate(((.62, -.46), (.62, .46), (-.72, -.46), (-.72, .46))):
            g.leg((x, y, -.3), (x, y), P.feet[i], (.42, .32), c, None, bend=.04 if i < 2 else -.06, toe=.02, pawr=.35)
            with Root():
                for e in (-34, 0, 34): orb((x - .25 + P.feet[i][0] + .02 + math.cos(math.radians(e)) * .44, y + math.sin(math.radians(e)) * .32, P.feet[i][1] + .12), (.07, .1, .1), '#f1f4ff', rough=.4)
        # festival cloth, saddle and tassels
        b = Skin(k=.03, vox=.036, rough=.5); b.ell((-.12, 0, .07), (1.17, .92, .95), RED, clip=((-.62, -1, -.36), (.62, 1, 1)))
        for x in (-.62, .62): b.paint((x, 0, 0), (.1, 2, 2), GOLD)
        b.paint((0, 0, -.36), (2, 2, .13), GOLD)
        for s in (-1, 1): b.ell((0, s * .86, .06), (.27, .3, .27), GOLD, op='paint'); b.ell((0, s * .88, .06), (.15, .3, .15), '#ff2e88', op='paint')
        for s in (-1, 1):
            for i in range(5): orb((-.56 + .28 * i, s * .86, -.36), (.065, .06, .1), GOLD, rough=.35)
        b.box((0, 0, 1.0), (.42, .36, .1), '#7a3df0', r=.09); b.box((0, 0, 1.12), (.3, .26, .08), GOLD, r=.07)
        scarf(P, (.98, 0, .42), .66, 'temple', pit=-66, r=.12)
        with F((1.2 + P.hx, 0, .78 + P.hz), pit=P.head, yaw=-12 + P.hyaw):
            h = Skin(k=.16, vox=.038); h.ell((0, 0, 0), (.72, .74, .74), c); h.ell((.22, 0, -.2), (.6, .62, .5), c)
            for s in (-1, 1): h.ell((-.06, s * .3, .42), (.4, .34, .34), c)
            a = P.prop                                                                                        # 0 = raised trunk, 1 = reaching forward and down
            up = [(.5, 0, -.12), (.98, 0, -.36), (1.36, 0, -.24), (1.52, 0, .2), (1.46, 0, .62), (1.68, 0, .86)]; dn = [(.5, 0, -.12), (.96, 0, -.36), (1.2, 0, -.8), (1.3, 0, -1.2), (1.5, 0, -1.42), (1.74, 0, -1.3)]
            h.tube([tuple(u * (1 - a) + v * a for u, v in zip(p, q)) for p, q in zip(up, dn)], [.36, .28, .23, .19, .165, .18], c, n=7)
            e = [u * (1 - a) + v * a for u, v in zip((1.76, 0, .94), (1.86, 0, -1.26))]; h.ell(e, (.09, .1, .1), '#ff8fb8', op='paint')
            for s in (-1, 1):
                with F((-.1, s * .58, .16), yaw=s * (42 + P.wing), roll=s * 8):
                    q = Skin(k=.08, vox=.036); q.ell((-.1, s * .34, -.06), (.15, .56, .66), c); q.ell((-.1, s * .26, -.4), (.12, .36, .34), c); q.ell((.06, s * .36, -.08), (.07, .4, .48), PINK, op='paint')
                iv = Skin(k=.02, rough=.3); iv.tube([(.52, s * .36, -.34), (.82, s * .44, -.52), (1.12, s * .44, -.42)], [.12, .1, .03], '#f4f7ff'); iv.ring((.62, s * .39, -.4), .11, .04, GOLD, rot=(0, 60, 0))
            t = Skin(k=.04, vox=.034, rough=.35, metal=.2)                                                    # head dress
            t.ell((-.02, 0, .12), (.78, .7, .82), RED, clip=((-.3, -.34, .3), (.8, .34, 1))); t.paint((.6, 0, .4), (.5, .5, .1), GOLD, rot=(0, -40, 0)); t.ell((.44, 0, .74), (.12, .16, .16), '#ff2e88'); t.tube([(.1, 0, .9), (.08, 0, 1.2)], [.16, .02], GOLD)
            mouth(P, h, (.6, 0, -.66), .24, jaw=.3)
            eyes(P, (.55, .38, .12), .235, yaw=26, lid=d, mood=6, half=.72)

# ================================================================ canal
def monitor(P, L):
    c = '#2f6df6'; y = '#ffc21a'; lt = '#a9d4ff'; g = Skin(k=.14, vox=.033)
    with F((-.1, 0, .62 + P.bob), pit=P.pit):
        g.ell((0, 0, 0), (.95, .48, .38), c); g.ell((.5, 0, .08), (.5, .44, .38), c); g.paint((.1, 0, -.34), (1.3, .5, .24), lt)
        with F((-.78, 0, .04), pit=P.tail, yaw=P.sway * .5):                                                  # whip tail with gold rings
            pts = [(.1, 0, 0), (-.5, 0, -.1), (-1.0, 0, .12), (-1.22, 0, .6), (-1.02, 0, 1.06), (-.62, 0, 1.2), (-.42, 0, .96)]
            g.tube(pts, [.33, .28, .22, .18, .14, .1, .05], c, n=6)
            for q in ((-.35, -.1), (-.86, .02), (-1.2, .42), (-1.14, .88), (-.8, 1.18)): g.paint((q[0], 0, q[1]), (.085, .5, .085) if 0 else (.1, .5, .1), y)
        for i, (x, yy) in enumerate(((.5, -.44), (.5, .44), (-.52, -.44), (-.52, .44))):
            g.leg((x, yy * .8, -.06), (x + .1, yy * 1.3), P.feet[i], (.22, .145), c, None, bend=-.08, toe=.1, pawr=.19)
            with Root():
                for e in (-28, 0, 28): k = Skin(k=.01, rough=.3); b = Vector((x + P.feet[i][0] + .26, yy * 1.3, P.feet[i][1] + .1)); u = Vector((math.cos(math.radians(e)), math.sin(math.radians(e)), 0)); k.tube([b + u * .08, b + u * .28 - Vector((0, 0, .06))], [.06, .015], W)
        for i in range(6):                                                                                    # gold spots along the back
            for s in (-1, 1): g.ell((-.66 + .27 * i, s * .27, .3 - .03 * abs(i - 3)), (.1, .09, .12), y, op='paint')
        for i in range(8): g.tube([(-.75 + .2 * i, 0, .3), (-.8 + .2 * i, 0, .5 - .02 * abs(i - 4))], [.09, .02], y, k=.04)
        scarf(P, (.84, 0, .22), .36, 'canal', pit=-42)
        with F((1.12 + P.hx, 0, .5 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.1); h.ell((0, 0, .06), (.5, .46, .38), c); h.ell((.42, 0, -.04), (.5, .36, .22), c); j = J(P, .35)
            with F((.1, 0, -.12), pit=-20 * j): h.ell((.34, 0, -.08), (.52, .34, .13), lt, k=.03); orb((.4, 0, .02), (.4, .25, .06), '#ff5d86')
            for s in (-1, 1): h.ell((.1, s * .4, .02), (.36, .12, .09), y, op='paint'); orb((.86, s * .1, .06), (.03, .035, .03), K); h.ell((.12, s * .24, .28), (.22, .18, .16), c)
            t = Skin(k=.02); q = .5 + .5 * P.fx; t.tube([(.6, 0, -.14), (.95, 0, -.12), (1.1 + .2 * q, 0, -.06)], [.05, .045, .04], '#ff3f78')
            for s in (-1, 1): t.tube([(1.1 + .2 * q, 0, -.06), (1.3 + .2 * q, s * .1, .04)], [.04, .015], '#ff3f78')
            eyes(P, (.2, .29, .28), .2, yaw=42, iris='#ff9d00', lid='#1f4fd0', mood=10, half=.7)

def turtle(P, L):
    c = '#ffc21f'; sh = '#6a3df5'; lt = '#fff6d8'; rim = '#ff4fa3'; g = Skin(k=.1)
    with F((0, 0, .82 + P.bob), pit=P.pit):
        g.ell((.04, 0, -.06), (.42, .46, .5), c); g.paint((.4, 0, -.06), (.26, .38, .46), lt)
        s1 = Skin(k=.05, rough=.3); s1.ell((-.2, 0, .04), (.62, .7, .78), sh, rot=(0, 8, 0), clip=((-.7, -1, -1), (.12, 1, 1)))
        for a, b in ((0, 0), (0, 52), (0, -52), (58, 26), (58, -26), (-58, 26), (-58, -26), (90, 70), (-90, 70)):
            q = math.radians(a); e = math.radians(b); s1.ell((-.2 - .58 * math.cos(q) * math.cos(e), .66 * math.sin(q) * math.cos(e) * .98, .04 + .74 * math.sin(e)), .17, '#9d7bff', op='paint')
        s1.ring((-.06, 0, .04), .74, .085, rim, rot=(0, 82, 0), k=.04)
        g.tube([(-.5, 0, -.46), (-.72, 0, -.56)], [.1, .03], c)
        for i, (x, y) in enumerate(((.0, -.28), (.0, .28))): g.leg((x, y, -.3), (x + .08, y * 1.1), P.feet[i], (.24, .18), c, None, bend=.06, toe=.08, pawr=.2)
        scarf(P, (.16, 0, .42), .34, 'canal', pit=-10)
        with F((.2, .42, .16), pit=P.arm2): g.tube([(0, 0, 0), (.22, .1, -.2), (.44, .06, -.3)], [.15, .13, .14], c)
        with F((.2, -.42, .1), pit=P.arm):                                                                   # shield arm
            g.tube([(0, 0, 0), (.26, -.12, -.04), (.5, -.04, .0)], [.15, .13, .13], c)
            with F((.66, -.02, -.14), yaw=-16, pit=4):
                m = Skin(k=.03, rough=.28); m.ell((0, 0, 0), (.15, .52, .58), '#2f6dff'); m.ring((-.02, 0, 0), .53, .075, GOLD, rot=(0, 90, 0))
                m.disc((.12, 0, 0), .16, .08, GOLD, rot=(0, 90, 0), rd=.06)
                for a in range(6): m.ell((.06, math.cos(a * math.pi / 3) * .33, math.sin(a * math.pi / 3) * .35), (.2, .11, .11), W, op='paint')
        with F((.3 + P.hx, 0, .8 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.tube([(-.16, 0, -.36), (0, 0, 0)], [.26, .3], c); h.ell((.04, 0, .06), (.46, .48, .44), c); h.ell((.28, 0, -.1), (.28, .36, .24), c); h.paint((.34, 0, -.24), (.34, .36, .16), lt)
            mouth(P, h, (.52, 0, -.2), .18, jaw=.18); h.ell((.5, 0, -.06), (.14, .2, .11), c, k=.08)
            for q in (-1, 1): orb((.63, q * .06, -.03), (.02, .03, .025), '#b0480a')
            for x, y, z, q in ((.0, -.2, .44, .1), (-.2, -.34, .28, .11), (-.12, .1, .5, .12), (-.28, -.4, .02, .08), (.18, .12, .46, .08)): h.ell((x, y, z), (q, q, q), '#ff8a1f', op='paint')
            eyes(P, (.34, .22, .12), .18, yaw=20, lid='#ff8a1f', mood=16, half=.62)

def otter(P, L):
    c = '#c22f86'; lt = '#ffd3e8'; g = Skin(k=.1)
    with F((0, 0, .9 + P.bob), pit=P.pit):
        g.ell((0, 0, -.1), (.38, .4, .56), c); g.ell((.02, 0, .2), (.33, .36, .4), c); g.paint((.32, 0, -.02), (.26, .29, .54), lt)
        g.tube([(-.24, 0, -.46), (-.6, 0, -.6), (-1.0, 0, -.4 + P.tail * .01), (-1.22, 0, -.02 + P.tail * .015)], [.2, .17, .12, .05], c)
        for i, (x, y) in enumerate(((.02, -.22), (.02, .22))): g.leg((x, y, -.36), (x + .08, y * 1.2), P.feet[i], (.18, .125), c, '#8f1d66', bend=.08, toe=.12)
        bx = Skin(k=.02, rough=.35)                                                                           # delivery box on the back
        with F((-.5, 0, .16), pit=6): bx.box((0, 0, 0), (.24, .42, .42), '#14b8ff', r=.07); bx.box((0, 0, .38), (.27, .45, .08), W, r=.05); bx.box((0, -.42, -.04), (.05, .04, .18), W, r=.02, k=.01); bx.box((0, -.42, -.04), (.16, .04, .06), W, r=.02, k=.01)
        scarf(P, (.06, 0, .48), .29, 'canal', pit=-4, yaw=230, n=.7)
        with F((.06, -.34, .26), pit=P.arm):                                                                  # fish held overhead
            g.tube([(0, 0, 0), (-.06, -.24, .46), (.1, -.1, 1.08)], [.125, .105, .1], c); fish(P, (.16, .3, 1.26), 1.25, 6, 26)
        with F((.06, .34, .26), pit=P.arm): g.tube([(0, 0, 0), (.04, .24, .46), (.4, .0, 1.08)], [.125, .105, .1], c)
        with F((.14 + P.hx, 0, .84 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.45, .48, .41), c); h.ell((.24, 0, -.1), (.28, .36, .25), lt)
            for s in (-1, 1):
                h.ell((-.06, s * .42, .22), (.08, .13, .13), c); h.ell((.0, s * .43, .22), (.05, .08, .08), PINK, op='paint')
                for i in (-1, 0, 1): t = Skin(k=.01, vox=.02); t.tube([(.4, s * .24, -.12), (.42, s * .54, -.12 + i * .1)], [.018, .012], W)
            orb((.5, 0, .02), (.07, .11, .08), K); mouth(P, h, (.5, 0, -.18), .14, jaw=.5)
            eyes(P, (.33, .22, .12), .175, yaw=20, lid=c, mood=-12, half=.86)

def fish(P, c, s, pit=0, yaw=0, col='#4fd4ff'):
    with F(c, pit=pit, yaw=yaw):
        f = Skin(k=.06 * s, rough=.22, metal=.1, emit=.06); f.ell((0, 0, 0), (.5 * s, .17 * s, .26 * s), col); f.paint((.05 * s, 0, -.2 * s), (.5 * s, .3 * s, .18 * s), W); f.paint((.46 * s, 0, .02), (.2 * s, .4, .4 * s), '#ff9d1f')
        for a in (38, -38): f.tube([(-.42 * s, 0, 0), (-.78 * s, 0, math.sin(math.radians(a)) * .46 * s)], [.06 * s, .09 * s], '#ff7a1f')
        f.tube([(.12 * s, 0, .2 * s), (-.16 * s, 0, .4 * s)], [.07 * s, .03 * s], '#ff7a1f')
        for q in (-1, 1): orb((.3 * s, q * .13 * s, .07 * s), (.075 * s, .045 * s, .08 * s), W); orb((.315 * s, q * .155 * s, .07 * s), (.045 * s, .035 * s, .05 * s), K)

def frog(P, L):
    c = '#43d93b'; lt = '#e6ffd0'; d = '#1fae3a'; g = Skin(k=.12)
    with F((0, 0, .52 + P.bob), pit=P.pit):
        g.ell((-.06, 0, 0), (.56, .54, .46), c); g.ell((.2, 0, .04), (.42, .46, .42), c); g.paint((.4, 0, -.12), (.4, .46, .4), lt)
        for i, s in enumerate((-1, 1)):
            f = P.feet[i + 2]; g.ell((-.22, s * .5, -.18), (.36, .22, .28), c, rot=(0, -18, 0)); h = world((-.08, s * .6, -.3))
            with Root():
                t = Vector((.02 + f[0], s * .66, f[1] + .08)); g.tube([h, t], [.15, .1], c)
                for e in (-34, 0, 34): b = t + Vector((math.cos(math.radians(e)) * .34, math.sin(math.radians(e)) * .3, 0)); g.tube([t, b], [.075, .06], c, k=.05); g.ell(b, .085, '#ffb02e', k=.03)
        for i, (x, y) in enumerate(((.4, -.34),)): g.leg((x - .04, y, -.06), (x + .12, y), P.feet[0], (.14, .1), c, None, bend=.04, pawr=.13)
        for s in (-1, 1): g.ell((-.2, s * .3, .34), (.13, .11, .12), d, op='paint')
        scarf(P, (.16, 0, .4), .42, 'canal', pit=-14, n=.8)
        with F((.26, .4, .1), pit=P.arm):                                                                     # umbrella held high
            g.tube([(0, 0, 0), (.18, .16, .12), (.2, .12, .4)], [.14, .1, .1], c); g.ell((.2, .12, .44), .12, c)
            with F((.2, .12, .24), pit=10 + P.prop, roll=-6):
                u = Skin(k=.02, vox=.032, rough=.4); Skin(k=.02, rough=.4).tube([(0, 0, -.2), (0, 0, 1.3)], .05, GOLD)
                u.ell((0, 0, 1.06), (1.02, 1.02, .6), '#ff3f8e', clip=((-2, -2, .1), (2, 2, 2))); u.ell((0, 0, .98), (.99, .99, .58), '#ff3f8e', op='sub', k=.01)
                for a in range(8): q = math.radians(a * 45); u.ell((math.cos(q) * .78, math.sin(q) * .78, 1.3), (.2, .2, .4), W if a % 2 else '#ff3f8e', op='paint')
                u.ring((0, 0, 1.17), 1.0, .04, GOLD); u.ell((0, 0, 1.7), .085, GOLD)
            for x, y, z in ((.95, -.5, .75), (-.45, -.9, .85), (1.2, .1, 1.15)):                            # drops
                z = z - (P.t * .5) % .5; o = Skin(k=.02, vox=.02, rough=.15, emit=.35); o.tube([(x, y, z), (x, y, z + .2)], [.085, .01], '#3fc8ff')
        with F((.18 + P.hx, 0, .72 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.1); h.ell((0, 0, 0), (.52, .62, .38), c); h.paint((.34, 0, -.24), (.46, .62, .22), lt)
            for s in (-1, 1): h.ell((.12, s * .34, .34), (.25, .25, .26), c); h.ell((.42, s * .44, -.06), (.12, .1, .07), '#ff9db8', op='paint')
            mouth(P, h, (.52, 0, -.12), .32, jaw=.35)
            eyes(P, (.26, .34, .38), .2, yaw=14, lid=d, mood=-8, half=.8)

def betta(P, L):
    """a fighting fish that hops around in its knotted water bag"""
    r = '#ff1f4b'; b = '#4a35ff'
    with F((0, 0, P.bob), pit=P.pit):
        bag = Skin(k=.1, vox=.036, rough=.12, emit=.15, glass=.001); bag.ell((0, 0, .86), (.92, .66, .8), '#9fe6ff'); bag.ell((0, 0, .3), (.8, .6, .28), '#9fe6ff', k=.3); bag.tube([(0, 0, 1.5), (0, 0, 1.94)], [.36, .12], '#9fe6ff', k=.16)
        for s in (-1, 1): bag.ell((s * .62, -.1, .16), (.24, .3, .15), '#9fe6ff', k=.16)
        t = Skin(k=.05, rough=.3, emit=.1)
        for a, y, n in ((-52, .04, .42), (-28, -.12, .5), (-4, .1, .54), (20, -.1, .5), (46, .05, .4)):           # gathered plastic above the knot
            q = math.radians(a + P.sway * .6); t.tube([(0, 0, 1.94), (math.sin(q) * n * .5, y * .6, 1.94 + math.cos(q) * n * .5), (math.sin(q) * n, y, 1.94 + math.cos(q) * n)], [.09, .1, .12], '#cdf3ff')
        scarf(P, (0, 0, 1.92), .13, 'canal', r=.1, n=1.15)
        wl = Skin(k=.02, vox=.04, rough=.1, emit=.2, glass=.04); wl.ell((0, 0, .8), (.85, .6, .7), '#2fb4ff', clip=((-1, -1, -1), (1, 1, .42)))
        with F((.16 + P.hx, 0, .86 + P.hz), pit=4 + P.head, yaw=-4 + P.hyaw):
            f = Skin(k=.07, rough=.3, emit=.5); f.ell((.08, 0, 0), (.54, .28, .38), r); f.ell((.38, 0, -.02), (.28, .25, .3), r); w = P.sway * .012
            fl = 1 + .25 * P.fx
            def fin(x, z, a, n, c1, c2, k=5, sp=90):
                q = Skin(k=.05, rough=.35, emit=.6)
                for i in range(k):
                    e = math.radians(a + (i / (k - 1) - .5) * sp); L2 = n * fl * (1 - .12 * abs(i - (k - 1) / 2)); ex = (x + math.cos(e) * L2, w * L2 * 4 * (1 if i % 2 else -1) * .3, z + math.sin(e) * L2)
                    q.tube([(x, 0, z), ((x + ex[0]) / 2, .02, (z + ex[2]) / 2), ex], [.07, .115, .05], c1); q.paint(ex, (n * .42, .3, n * .42), c2, w=.08)
            fin(-.3, 0, 180, .6, r, b, 7, 140); fin(.0, .22, 116, .56, r, b, 6, 90); fin(-.02, -.22, 246, .56, r, b, 6, 84)
            for s in (-1, 1): f.ell((.1, s * .24, -.06), (.17, .05, .12), GOLD, rot=(0, 20, s * 20))
            mouth(P, f, (.62, 0, -.1), .1, jaw=.35, tongue=False)
            eyes(P, (.43, .2, .1), .17, yaw=34, lid='#c40d36', mood=22, half=.6, glow=.3)

# ================================================================ rooftop
def wing(P, root, s, flap, span, col, tip, n=6, a0=8, a1=78, chord=.13, band=None, pit=0):
    """feathered wing fanned out from the shoulder; s = -1 near side, 1 far side; flap in degrees above level"""
    with F(root, pit=pit, roll=s * flap):
        w = Skin(k=.05, rough=.38)
        w.tube([(0, 0, 0), (.08, s * span * .28, .02), (.02, s * span * .6, 0)], [.13, .11, .07], col)
        for i in range(n):
            q = i / (n - 1); a = a0 + (a1 - a0) * q; L2 = span * (1.0 - .42 * q ** 1.3) * (1 if i else .94); e = math.radians(a); b = span * .3 * (1 - q)
            c = (-math.sin(e) * L2 / 2, s * (b + math.cos(e) * (L2 - b) / 2), -.012 * i); w.ell(c, (chord * span, L2 / 2, .05), col, rot=(0, 0, s * a))
            t = (-math.sin(e) * L2 * .98, s * (b + math.cos(e) * (L2 - b) * .98), 0); w.paint(t, (.26 * span, .26 * span, .2), tip)
            if band: w.paint((t[0] * .66, t[1] * .7, 0), (.1 * span, .1 * span, .2), band)
        w.ell((-.1 * span, s * .2 * span, .03), (.26 * span, .26 * span, .07), col)

def cat(P, L):
    c = '#9a5cff'; d = '#6a34e0'; g = Skin(k=.11)
    with F((-.05, 0, .86 + P.bob), pit=-9 + P.pit):
        g.ell((-.06, 0, .02), (.62, .36, .36), c); g.ell((-.42, 0, .08), (.36, .36, .38), c); g.ell((.34, 0, .0), (.36, .34, .36), c); g.paint((.5, 0, -.2), (.34, .28, .26), W)
        with F((-.68, 0, .22), pit=P.tail):
            pts = [(0, 0, 0), (-.34, 0, .2), (-.42, 0, .62), (-.2, 0, .98), (-.22, 0, 1.38), (-.52, 0, 1.6), (-.82, 0, 1.46)]
            g.tube(pts, [.14, .13, .125, .125, .13, .13, .09], c, n=7); g.paint(pts[-1], (.32, .3, .32), W)
            for q in ((-.36, .42), (-.22, 1.1)): g.paint((q[0], 0, q[1]), (.4, .4, .07), d)
        for i, (x, y) in enumerate(((.36, -.23), (.36, .23), (-.46, -.23), (-.46, .23))):
            f = P.feet[i]; g.leg((x, y, -.08), (x + (.16 if i < 2 else -.06) + (.12 if i == 1 else 0), y * 1.05), f, (.17, .115), c, W, bend=.04 if i < 2 else -.16)
        for x in (-.4, -.12, .14): g.ell((x, 0, .32), (.06, .4, .16), d, op='paint')
        scarf(P, (.5, 0, .24), .3, 'rooftop', pit=-44)
        with F((.62 + P.hx, 0, .56 + P.hz), pit=9 + P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.54, .62, .5), c); h.ell((.2, 0, -.12), (.4, .5, .34), c)
            for s in (-1, 1):
                h.tube([(-.04, s * .34, .24), (-.06, s * .46, .54), (-.04, s * .52, .8)], [.25, .15, .03], c); h.ell((.07, s * .44, .5), (.09, .09, .18), PINK, rot=(-s * 12, 0, 0), op='paint'); h.ell((.46, s * .1, -.18), (.16, .15, .12), W, k=.04)
                for i in (-1, 1): Skin(k=.01, vox=.02).tube([(.48, s * .24, -.16), (.46, s * .68, -.14 + i * .07)], [.02, .012], W)
                h.ell((.46, s * .15, .36), (.2, .06, .05), d, rot=(0, 0, 0), op='paint')
            orb((.62, 0, -.07), (.05, .07, .05), '#ff4d94')
            for s in (-1, 1): Skin(k=.01, vox=.022).tube([(.55, s * .09, -.26), (.56, s * .09, -.38)], [.035, .01], W)
            eyes(P, (.4, .26, .08), .21, yaw=24, iris='#ffc800', lid=d, mood=20, half=.6)

def pigeon(P, L):
    """three birds in a wedge; the leader carries the white bomb"""
    def bird(at, sc, ph, lead):
        c, d = ('#7fa4ff', '#4a63e0') if lead else (('#b6c6ff', '#6f7ff0') if ph == 1 else ('#8f8bff', '#5a4be0'))
        with F(at, pit=8 + P.pit):
            g = Skin(k=.08 * sc); k = sc
            g.ell((0, 0, 0), (.48 * k, .32 * k, .34 * k), c); g.ell((.22 * k, 0, .06 * k), (.32 * k, .3 * k, .32 * k), c)
            for i in (-1, 0, 1): g.tube([(-.36 * k, 0, .02), (-.86 * k, i * .18 * k, .06 * k)], [.13 * k, .1 * k], d if i else c)
            g.tube([(.28 * k, 0, .12 * k), (.42 * k, 0, .46 * k)], [.24 * k, .2 * k], '#ff5fc0'); flap = 58 + P.wing * (1 if ph != 2 else -1)
            for s in (-1, 1): wing(P, (.1 * k, s * .22 * k, .16 * k), s, flap, .95 * k, c, d, n=5, band=W)
            scarf(P, (.36 * k, 0, .26 * k), .23 * k, 'rooftop', pit=-16, r=.07 * k + .015, n=.62)
            if lead:
                b = Skin(k=.03, rough=.25); b.ell((.06, 0, -.62), (.3, .3, .3), '#ffffff'); b.disc((.06, 0, -.34), .1, .06, '#c9d6ff'); b.tube([(.06, 0, -.3), (.14, -.1, -.22), (.26, -.2, -.26)], .035, '#ff3fb0'); orb((.3, -.24, -.27), (.09, .09, .09), '#ffb41f', emit=2.5); orb((.3, -.27, -.27), (.05, .05, .05), '#fff6b0', emit=3)
                for s in (-1, 1): Skin(k=.02, vox=.024).tube([(.02, s * .12, -.2), (.06, s * .14, -.42)], [.045, .045], '#ff6a3c')
            with F((.46 * k, 0, .58 * k), pit=P.head, yaw=-4):
                h = Skin(k=.05 * k); h.ell((0, 0, 0), (.29 * k, .3 * k, .28 * k), c); h.tube([(.22 * k, 0, -.03 * k), (.5 * k, 0, -.1 * k)], [.1 * k, .02], '#ffb300'); h.ell((.28 * k, 0, .05 * k), (.07 * k, .1 * k, .06 * k), W)
                eyes(P, (.13 * k, .17 * k, .06 * k), .13 * k, yaw=36, iris='#ff5a1f', lid=d, mood=16, half=.7)
    z = P.bob
    bird((.42, -.12, 1.02 + z), 1.0, 0, True); bird((-1.08, -.5, 1.0 - z), .74, 1, False); bird((-.72, .75, 2.0 + z * .5), .74, 2, False)

def gecko(P, L):
    c = '#c6ee1e'; o = '#ff4a2a'; lt = '#f6ffc4'; g = Skin(k=.1)
    with F((-.06, 0, .66 + P.bob), pit=26 + P.pit):
        g.ell((0, 0, 0), (.66, .34, .28), c); g.ell((.36, 0, .04), (.34, .34, .28), c); g.paint((.1, 0, -.24), (.8, .4, .18), lt)
        with F((-.52, 0, 0), pit=P.tail):
            pts = [(0, 0, 0), (-.4, 0, .0), (-.78, 0, .28), (-.8, 0, .74), (-.5, 0, .92), (-.3, 0, .7)]; g.tube(pts, [.22, .23, .2, .14, .09, .05], c, n=6)
            for q in ((-.3, -.02), (-.62, .12), (-.86, .5), (-.68, .88)): g.paint((q[0], 0, q[1]), (.07, .4, .4) if q[0] > -.5 else (.12, .4, .09), o)
        for i in range(4):
            for s in (-1, 1): g.ell((-.42 + .24 * i, s * .22, .16), (.075, .075, .09), o, op='paint')
        pads = [((.36, -.28, -.04), (.62, -.66, None), 0), ((.36, .26, .0), (1.3, .5, 1.5 + P.arm * .01), 1), ((-.36, -.26, -.06), (-.34, -.72, None), 0), ((-.36, .26, -.06), (-.4, .62, None), 0)]
        for i, (hip, t, up) in enumerate(pads):
            h = world(hip); f = P.feet[i]
            with Root():
                t = Vector((t[0] + f[0], t[1], (t[2] if up else .09) + f[1])); g.tube([h, (h + t) / 2 + Vector((-.05, 0, .12)), t], [.14, .1, .085], c, n=4)
                for e in (-70, -24, 24, 70):                                                                  # sticky toe pads
                    q = math.radians(e); v = Vector((.12 * math.cos(q), math.sin(q) * .26, math.cos(q) * .26)) if up else Vector((math.cos(q) * .28, math.sin(q) * .24, -.03)); g.tube([t, t + v], [.06, .05], c, k=.04); g.ell(t + v, .1, '#ff7ab8' if up else c, k=.03)
        scarf(P, (.6, 0, .12), .29, 'rooftop', pit=-58, r=.09)
        with F((.86 + P.hx, 0, .2 + P.hz), pit=-24 + P.head, yaw=-10 + P.hyaw):
            h = Skin(k=.1); h.ell((0, 0, 0), (.48, .54, .36), c); h.ell((.24, 0, -.08), (.4, .46, .26), c); h.paint((.3, 0, -.28), (.5, .5, .17), lt)
            for s in (-1, 1): h.ell((.08, s * .34, .24), (.25, .22, .24), c); h.ell((-.2, s * .22, .28), (.08, .08, .08), o, op='paint')
            h.ell((-.16, 0, .34), (.08, .07, .08), o, op='paint'); mouth(P, h, (.56, 0, -.12), .28, jaw=.42, tongue=False)
            t = Skin(k=.04, rough=.2); q = .34 + 1.6 * P.fx; t.tube([(.34, 0, -.2), (.52 + q * .5, 0, -.2), (.54 + q, 0, -.1)], [.1, .075, .075], '#ff3f78'); t.ell((.56 + q, 0, -.06), .12, '#ff3f78')
            eyes(P, (.2, .35, .28), .21, yaw=22, iris='#ff6a00', lid=c, mood=4, half=.82)

def mynah(P, L):
    c = '#4b2fd6'; d = '#6f54ff'; o = '#ff8a1f'; g = Skin(k=.1)
    with F((0, 0, .86 + P.bob), pit=24 + P.pit):
        g.ell((0, 0, 0), (.48, .4, .42), c); g.ell((.22, 0, .12), (.36, .36, .38), c); g.paint((.36, 0, -.08), (.3, .26, .36), d)
        for i in (-1, 0, 1): g.tube([(-.36, 0, .0), (-.86, i * .14, -.04 + P.tail * .01)], [.15, .1], c if i else d); g.paint((-.92, i * .14, -.04), (.14, .14, .2), W)
        for s in (-1, 1):
            if s < 0: continue
            wing(P, (.0, s * .3, .14), s, -62 + P.wing, .7, c, d, n=4, band=W)
        for i, (x, yy) in enumerate(((.04, -.17), (.04, .17))):
            q = Skin(k=.04); h = world((x, yy, -.28)); f = P.feet[i]
            with Root():
                a = Vector((x + .1 + f[0], yy, f[1] + .06)); q.tube([h, a], .055, o)
                for e in (-32, 0, 32): q.tube([a, a + Vector((math.cos(math.radians(e)) * .22, math.sin(math.radians(e)) * .22, -.01))], [.055, .045], o)
                q.tube([a, a + Vector((-.14, 0, 0))], [.05, .04], o)
        g.tube([(.22, 0, .22), (.3, 0, .56)], [.3, .26], c); scarf(P, (.28, 0, .42), .28, 'rooftop', pit=-30)
        with F((.1, -.3, .12), pit=-24 + P.arm):                                                              # wing-hand with a stage mask on a stick
            w = Skin(k=.05, rough=.38); w.tube([(0, 0, 0), (.4, -.18, -.14), (1.0, -.06, -.1)], [.18, .16, .1], c); w.ell((.3, -.22, -.14), (.32, .07, .17), d); w.paint((.2, -.28, -.26), (.2, .2, .08), W)
            for i in range(3): w.tube([(.94, -.06, -.1), (1.12, -.1 + .06 * i, -.02 - .08 * i)], [.08, .055], d)
            m = Skin(k=.03, rough=.3); m.tube([(1.1, -.06, -.34), (1.16, -.06, .28)], .045, GOLD)
            with F((1.2, -.06, .6), yaw=-30):
                f = Skin(k=.05, rough=.28, emit=.1); f.ell((0, 0, 0), (.14, .36, .37), '#ffffff'); f.ell((-.14, 0, 0), (.14, .44, .46), '#ffffff', op='sub')
                for s in (-1, 1): f.tube([(0, s * .22, .24), (0, s * .31, .5)], [.12, .03], '#ffffff'); f.paint((.12, s * .15, .07), (.12, .085, .065), '#ff2e88', w=.015); f.paint((.12, s * .23, -.09), (.12, .07, .05), PINK)
                f.ell((.1, 0, -.1), (.16, .19, .15), '#ff2e88', op='paint', clip=((-1, -1, -1), (1, 1, -.02)), w=.015)
        with F((.36 + P.hx, 0, .86 + P.hz), pit=-16 + P.head, yaw=-4 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.42, .43, .41), c); j = J(P, .5)
            for i in range(3): h.tube([(.16 - .16 * i, 0, .34 - .03 * i), (.02 - .24 * i, 0, .66 - .09 * i)], [.11, .02], c)
            b = Skin(k=.03, rough=.28)
            with F((.32, 0, .0), pit=10 * j): b.tube([(0, 0, 0), (.3, 0, .02), (.54, 0, -.07)], [.14, .1, .02], o); b.paint((.6, 0, -.06), (.2, .2, .2), '#ffd21a')
            with F((.32, 0, -.06), pit=-24 * j): b.tube([(0, 0, -.02), (.4, 0, -.02)], [.1, .025], '#ff6a13')
            for s in (-1, 1): h.tube([(.16, s * .36, -.1), (-.06, s * .42, -.12), (-.26, s * .36, .02)], [.07, .09, .07], '#ffd400', k=.03); h.ell((-.02, s * .43, -.26), (.07, .05, .12), '#ffd400', k=.03)
            eyes(P, (.23, .24, .1), .17, yaw=34, lid=d, mood=-6, half=.85)

# ================================================================ temple (cont.)
def cobra(P, L):
    c = '#f01f5a'; y = '#ffd23a'; pot = '#2f5bff'; g = Skin(k=.1)
    with F((0, 0, P.z * 0)):
        with F((0, 0, P.prop), pit=P.pit * .4):
            p = Skin(k=.06, rough=.22); p.ell((0, 0, .5), (.66, .66, .5), pot); p.disc((0, 0, .07), .4, .07, pot); p.disc((0, 0, .98), .42, .12, pot); p.ring((0, 0, 1.1), .42, .09, GOLD, k=.02)
            p.disc((0, 0, 1.16), .34, .1, '#16226e', op='sub', k=.01)
            p.paint((0, 0, .78), (2, 2, .045), GOLD, w=.015); p.paint((0, 0, .22), (2, 2, .045), GOLD, w=.015)
            for i in range(10): q = i * math.pi / 5; p.ell((math.cos(q) * .64, math.sin(q) * .64, .5), (.2, .2, .15), '#ffffff' if i % 2 else '#ff3f8e', op='paint', w=.015)
        with F((0, 0, 1.1 + P.bob), pit=P.pit):
            pts = [(-.02, 0, -.3), (-.1, 0, .12), (-.16, 0, .5), (.02, 0, .86), (.22 + P.hx, 0, 1.1 + P.hz)]; g.tube(pts, [.24, .23, .21, .2, .2], c, n=6)
            for i in range(5): g.ell((.12 - .04 * i + (.1 if i > 3 else 0), 0, .02 + .16 * i), (.14, .15, .06), y, op='paint')
            with F((-.0 + P.hx * .6, 0, .78 + P.hz * .6), pit=8 + P.head * .5):                              # spread hood
                o = 1 + .18 * P.fx; h2 = Skin(k=.1); h2.ell((-.02, 0, .04), (.13, .62 * o, .56), c); h2.ell((.0, 0, .3), (.14, .46 * o, .34), c); h2.paint((.14, 0, 0), (.14, .42 * o, .42), y); h2.paint((.16, 0, 0), (.16, .14, .5), '#ff8a1f')
                for s in (-1, 1): h2.paint((-.14, s * .3, .06), (.12, .16, .2), '#ffffff')
            scarf(P, (-.14, 0, .28), .24, 'temple', pit=4)
            with F((.28 + P.hx, 0, 1.2 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
                h = Skin(k=.08); h.ell((0, 0, 0), (.42, .4, .31), c); h.ell((.24, 0, -.05), (.34, .33, .2), c); j = J(P, .55)
                with F((.06, 0, -.12), pit=-24 * j): h.ell((.24, 0, -.04), (.36, .28, .09), y, k=.03); orb((.26, 0, .03), (.28, .2, .05), '#7a1238')
                for s in (-1, 1): Skin(k=.01, vox=.022).tube([(.46, s * .15, -.12), (.48, s * .15, -.34)], [.05, .012], W); orb((.55, s * .08, .02), (.025, .03, .025), K)
                t = Skin(k=.02, vox=.024); t.tube([(.3, 0, -.16), (.64, 0, -.16), (.78, 0, -.1)], [.04, .04, .035], '#ff5d86'); [t.tube([(.78, 0, -.1), (.94, s * .09, .0)], [.035, .012], '#ff5d86') for s in (-1, 1)]
                v = Skin(k=.02, vox=.022, rough=.15, emit=.5); v.tube([(.52, -.15, -.6), (.52, -.15, -.42)], [.07, .01], '#c83cff')
                eyes(P, (.2, .24, .13), .17, yaw=30, iris='#ffd000', lid='#b80f45', mood=26, half=.5)

def hornbill(P, L):
    n = '#2d4bff'; y = '#ffc800'; o = '#ff7a12'; g = Skin(k=.1)
    with F((0, 0, 1.0 + P.bob), pit=10 + P.pit):
        g.ell((0, 0, 0), (.62, .4, .42), '#f7f9ff'); g.ell((.28, 0, .1), (.4, .38, .42), '#f7f9ff'); g.paint((-.1, 0, .36), (.8, .5, .3), n)
        for i in (-1, 0, 1): g.tube([(-.5, 0, .02), (-1.28, i * .2, .0 + P.tail * .012)], [.15, .12], W); g.paint((-1.06, i * .18, .0), (.12, .14, .3), n)
        for s in (-1, 1): wing(P, (.14, s * .28, .2), s, 46 + P.wing, 1.35, n, W, n=6, band=W)
        for s in (-1, 1): g.tube([(-.04, s * .14, -.34), (.06, s * .14, -.5)], [.07, .06], o)
        f = Skin(k=.03, rough=.22); f.ell((.1, 0, -.7), (.24, .24, .23), '#ff1f5a'); f.tube([(.1, 0, -.5), (.06, 0, -.38)], [.03, .03], '#3cc83c'); f.ell((.2, -.06, -.48), (.13, .06, .04), '#43d93b', rot=(0, 20, -20))
        g.tube([(.36, 0, .16), (.6, 0, .6)], [.31, .26], y); scarf(P, (.46, 0, .36), .31, 'temple', pit=-28)
        with F((.66 + P.hx, 0, .78 + P.hz), pit=-8 + P.head, yaw=-6 + P.hyaw):
            h = Skin(k=.07); h.ell((0, 0, 0), (.4, .39, .38), y); h.ell((.18, 0, .02), (.32, .42, .22), '#2a2360', op='paint'); j = J(P, .3); b = Skin(k=.06, rough=.24)
            with F((.28, 0, .0), pit=10 * j): b.tube([(0, 0, 0), (.45, 0, .06), (.84, 0, -.06), (1.08, 0, -.34)], [.2, .17, .12, .02], y); b.paint((1.1, 0, -.3), (.4, .3, .3), o)
            with F((.28, 0, -.1), pit=-20 * j): b.tube([(0, 0, -.02), (.4, 0, .02), (.74, 0, -.14)], [.13, .1, .02], '#ffe27a')
            b.tube([(-.1, 0, .34), (.2, 0, .46), (.56, 0, .42), (.74, 0, .5)], [.15, .2, .16, .04], o); b.paint((.2, 0, .3), (.8, .4, .06), '#ff1f3d')                  # casque
            eyes(P, (.2, .25, .08), .16, yaw=34, iris='#ff2e3a', lid='#2a2360', mood=8, half=.75)

def oxcart(P, L):
    c = '#ffd0e2'; d = '#ff9cc4'; r = '#f5182f'; g = Skin(k=.13, vox=.038)
    with F((1.25, 0, 0)):
        with F((0, 0, .98 + P.bob), pit=P.pit):
            g.ell((0, 0, 0), (.7, .44, .46), c); g.ell((.3, 0, .1), (.44, .44, .48), c); g.ell((.16, 0, .44), (.26, .2, .22), c)
            for i, (x, y) in enumerate(((.4, -.27), (.4, .27), (-.45, -.27), (-.45, .27))):
                h = world((x, y, -.14)); g.leg((x, y, -.14), (h.x + (.05 if i < 2 else -.03), y), P.feet[i], (.2, .13), c, HOOF, bend=.04 if i < 2 else -.1, toe=.03, pawr=.16)
            scarf(P, (.52, 0, .28), .37, 'temple', pit=-48)
            with F((.74 + P.hx, 0, .54 + P.hz), pit=-12 + P.head, yaw=-10 + P.hyaw):
                h = Skin(k=.1); h.ell((0, 0, 0), (.42, .43, .42), c); h.ell((.34, 0, -.2), (.33, .33, .26), d); m = Skin(k=.02, rough=.28, metal=.2)
                for s in (-1, 1):
                    h.tube([(-.04, s * .36, .1), (-.1, s * .62, .06), (-.14, s * .76, -.06)], [.1, .13, .05], c); orb((.62, s * .12, -.14), (.04, .06, .05), '#a0205e'); m.tube([(-.02, s * .22, .34), (-.06, s * .42, .56), (.04, s * .36, .86)], [.11, .09, .02], GOLD)
                h.ell((.36, 0, .16), (.16, .16, .16), '#ff2e88', op='paint'); mouth(P, h, (.6, 0, -.32), .12, jaw=.15, tongue=False); eyes(P, (.32, .24, .08), .16, yaw=24, lid=d, mood=4, half=.78)
        w = Skin(k=.02, rough=.35); w.box((.12, 0, 1.5), (.07, .56, .07), GOLD, r=.06)
        for s in (-1, 1): w.tube([(.1, s * .5, 1.46), (-.8, s * .52, 1.02), (-1.5, s * .52, .96)], .06, GOLD)
    with F((-.95, 0, P.prop)):
        b = Skin(k=.02, vox=.036, rough=.38); b.box((0, 0, 1.04), (1.0, .64, .3), r, r=.08); b.box((0, 0, 1.2), (.9, .54, .34), '#7a1030', op='sub', r=.05)
        for s in (-1, 1): b.box((0, s * .64, 1.32), (1.06, .07, .07), GOLD, r=.05); b.box((0, s * .64, .78), (1.04, .07, .06), GOLD, r=.05)
        for i in range(4): b.ell((-.72 + .48 * i, -.68, 1.06), (.14, .12, .14), ('#ffd21a', '#ffffff')[i % 2], op='paint', w=.015)
        for x in (-.55, 0, .55): b.ell((x, 0, 1.2), (.24, .46, .18), '#7a3df0', k=.02)                       # three seats
        t = Skin(k=.02, vox=.032, rough=.5); po = Skin(k=.02, rough=.35)
        for x in (-.86, .86):
            for s in (-1, 1): po.tube([(x, s * .56, 1.3), (x, s * .56, 2.2)], .05, GOLD)
        t.ell((0, 0, 2.02), (3.2, .84, .66), r, clip=((-1.12, -2, .04), (1.12, 2, 2))); t.ell((0, 0, 1.94), (3.2, .78, .62), r, op='sub', k=.01)
        for i in range(5): t.paint((-.9 + .45 * i, 0, 2.4), (.115, 2, 2), '#ffd21a', w=.015)
        for s in (-1, 1): t.box((0, s * .82, 2.08), (1.16, .05, .05), GOLD, r=.04)
        for i in range(6): orb((-1.0 + .4 * i, -.84, 1.94), (.07, .07, .11), '#ff2e88', rough=.3)
        for s in (-1, 1):                                                                                    # spoked wheel
            with F((-.05, s * .86, .72), pit=-P.fx * 360, roll=90):
                q = Skin(k=.03, vox=.034, rough=.35); q.ring((0, 0, 0), .63, .085, '#7a3df0'); q.ring((0, 0, 0), .53, .05, GOLD); q.disc((0, 0, 0), .18, .12, GOLD)
                for i in range(8): a = i * math.pi / 4; q.tube([(0, 0, 0), (math.cos(a) * .56, math.sin(a) * .56, 0)], .05, GOLD)

# ================================================================ night
def crow(P, L):
    c = '#4553c8'; d = '#7d8bff'; g = Skin(k=.09)
    with F((0, 0, .9 + P.bob), pit=14 + P.pit):
        g.ell((0, 0, 0), (.56, .36, .38), c); g.ell((.24, 0, .08), (.38, .35, .38), c)
        for i in range(5): g.tube([(-.4, 0, .04), (-1.0 + .06 * abs(i - 2), (i - 2) * .17, -.04 + P.tail * .012)], [.13, .06], c if i % 2 else d)
        for s in (-1, 1): wing(P, (.1, s * .26, .18), s, 52 + P.wing, 1.4, c, d, n=7, a0=-6, a1=74, chord=.095)
        for s in (-1, 1):
            g.tube([(-.04, s * .14, -.3), (.04, s * .16, -.52)], [.08, .05], '#ffb300')
            for e in (-30, 0, 30): g.tube([(.04, s * .16, -.52), (.2, s * .16 + math.sin(math.radians(e)) * .16, -.64)], [.045, .02], '#ffb300', k=.02)
        for i in range(5): g.tube([(.34 + .03 * i, -.2 + .1 * i, .2), (.42 + .03 * i, -.26 + .13 * i, -.04)], [.1, .02], d, k=.03)
        scarf(P, (.4, 0, .34), .3, 'night', pit=-30)
        with F((.52 + P.hx, 0, .6 + P.hz), pit=-8 + P.head, yaw=-6 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.43, .42, .4), c); b = Skin(k=.03, rough=.25)
            for i in range(3): h.tube([(-.2 - .05 * i, 0, .26 - .12 * i), (-.5 - .05 * i, 0, .44 - .2 * i)], [.12, .02], c)
            with F((.3, 0, .0), pit=8): b.tube([(0, 0, .02), (.34, 0, .04), (.62, 0, -.1)], [.16, .12, .02], '#ffb300')
            with F((.3, 0, -.08), pit=-12): b.tube([(0, 0, -.02), (.5, 0, -.04)], [.11, .03], '#ff8a00')
            gem(P, (.66, 0, -.2), .25, '#24e0ff'); eyes(P, (.23, .25, .09), .17, yaw=32, iris='#ffe100', lid='#2c3596', mood=26, half=.5)

def gem(P, c, r, col):
    with F(c, yaw=18, roll=10):
        bm = bmesh.new(); bmesh.ops.create_cone(bm, cap_ends=True, segments=8, radius1=.02 * r, radius2=r, depth=r * 1.2); bmesh.ops.translate(bm, verts=bm.verts[:], vec=(0, 0, -r * .6)); b2 = bmesh.new(); bmesh.ops.create_cone(b2, cap_ends=True, segments=8, radius1=r, radius2=r * .6, depth=r * .4); bmesh.ops.translate(b2, verts=b2.verts[:], vec=(0, 0, r * .2))
        for b, k in ((bm, col), (b2, mix(col, '#ffffff', .5))): b.transform(CUR[-1]); me = bpy.data.meshes.new('gem'); b.to_mesh(me); b.free(); Mesh(me, k, (.08, 0, .45, 0))

def mongoose(P, L):
    c = '#ffb01f'; d = '#ff7a12'; lt = '#fff0c9' if 0 else '#ffe9f2'; v = '#3a1d7a'; g = Skin(k=.1)
    with F((-.1, 0, .66 + P.bob), pit=14 + P.pit):
        g.tube([(-.66, 0, .04), (-.2, 0, .1), (.3, 0, .0), (.7, 0, .12)], [.32, .3, .31, .28], c); g.paint((.3, 0, -.26), (.8, .3, .2), lt)
        for i in range(5): g.ell((-.66 + .22 * i, 0, .3), (.06, .34, .2), d, op='paint')
        with F((-.9, 0, .06), pit=P.tail): g.tube([(0, 0, 0), (-.4, 0, .0), (-.84, 0, .18), (-1.3, 0, .62)], [.2, .23, .18, .03], c, n=6); g.paint((-1.24, 0, .56), (.4, .3, .4), v)
        for i, (x, y) in enumerate(((.56, -.24), (.56, .24), (-.62, -.24), (-.62, .24))):
            f = P.feet[i]; up = .5 if i == 0 else 0; h = world((x, y, -.06)); bx = h.x + (.2 if i < 2 else 0) + (.3 if i == 0 else 0); g.leg((x, y, -.06), (bx, y * 1.1), (f[0], f[1] + up), (.17, .12), c, v, bend=.05 if i < 2 else -.13)
            with Root():                                                                                     # digging claws
                k = Skin(k=.01, vox=.024, rough=.25)
                for e in (-1, 0, 1): b = Vector((bx + f[0] + .2, y * 1.1 + e * .09, f[1] + up + .1)); k.tube([b, b + Vector((.2, e * .02, .02)), b + Vector((.33, e * .03, -.07))], [.05, .045, .012], '#eef2ff')
        scarf(P, (.76, 0, .22), .28, 'night', pit=-50)
        with F((1.0 + P.hx, 0, .4 + P.hz), pit=-12 + P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.46, .44, .4), c); h.tube([(.16, 0, -.08), (.52, 0, -.12)], [.29, .17], c); h.ell((.22, 0, .06), (.5, .6, .15), v, op='paint'); h.paint((.44, 0, -.26), (.4, .3, .14), lt)
            for s in (-1, 1): h.ell((-.14, s * .37, .18), (.1, .15, .15), c); h.ell((-.08, s * .4, .18), (.07, .1, .1), PINK, op='paint')
            orb((.69, 0, -.06), (.07, .09, .07), K); mouth(P, h, (.58, 0, -.24), .12, jaw=.4)
            t = Skin(k=.02, rough=.3); t.ell((-.04, 0, .1), (.47, .46, .42), '#ff2e58', clip=((-1, -1, .14), (1, 1, 1)), rot=(0, 8, 0)); t.ring((-.02, 0, .25), .41, .045, W, rot=(0, 8, 0))   # miner's lamp
            t.disc((.4, 0, .4), .15, .09, '#4a5aa8', rot=(0, 72, 0)); orb((.5, 0, .43), (.06, .13, .13), '#fff27a', emit=2.5)
            eyes(P, (.32, .23, .04), .17, yaw=28, iris='#ff2e3a', lid=v, mood=24, half=.55)

def bat(P, L):
    c = '#ff5a2b'; m = '#7a3cf0'; b = '#4b22b8'; g = Skin(k=.09)
    with F((0, 0, 1.0 + P.bob), pit=-4 + P.pit):
        g.ell((0, 0, -.08), (.36, .38, .48), c); g.ell((.14, 0, .06), (.3, .34, .34), c); g.paint((.3, 0, -.04), (.2, .24, .34), '#ffd0c9')
        for s in (-1, 1):
            with F((-.1, s * .26, .12), yaw=-42 if s < 0 else -26):
              with F(roll=s * (24 + P.wing)):
               with F(pit=90):
                A = [(.1, 0), (.46, .46), (.42, 1.0), (-.1, 1.62)]; B = [(-.26, 1.2), (-.7, 1.14), (-.5, .8), (-.82, .56), (-.5, .36), (-.4, .04)]
                sheet([(x, s * y) for x, y in A + B], m, th=.035, rough=.4)
                k = Skin(k=.03); k.tube([(.08, 0, 0), (.46, s * .46, 0), (.42, s * 1.0, 0), (-.1, s * 1.62, 0)], [.09, .075, .055, .025], b)
                for e in ((-.7, 1.14), (-.82, .56)): k.tube([(.44, s * .7, 0), (e[0], s * e[1], 0)], [.05, .02], b)
                k.tube([(.46, s * .46, 0), (.66, s * .42, 0)], [.055, .015], W)
        for s in (-1, 1): g.tube([(0, s * .14, -.46), (.06, s * .16, -.66)], [.09, .07], c); g.ell((.1, s * .16, -.7), (.12, .08, .06), b, k=.03)
        scarf(P, (.06, 0, .32), .28, 'night', pit=-6, n=.8)
        with F((.14 + P.hx, 0, .66 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.46, .5, .43), c); h.ell((.34, 0, -.1), (.3, .26, .2), '#ffd0c9')
            for s in (-1, 1): h.tube([(-.06, s * .32, .24), (-.08, s * .48, .58), (-.06, s * .5, .94)], [.2, .2, .03], c); h.ell((.06, s * .46, .56), (.1, .12, .26), b, rot=(-s * 12, 0, 0), op='paint')
            orb((.63, 0, -.02), (.07, .11, .08), K); mouth(P, h, (.56, 0, -.24), .17, jaw=.5)
            for s in (-1, 1): Skin(k=.01, vox=.022).tube([(.56, s * .11, -.18), (.58, s * .11, -.36)], [.045, .01], W)
            eyes(P, (.33, .24, .1), .19, yaw=22, iris='#ffd400', lid='#c93410', mood=20, half=.62)

def pangolin(P, L):
    c = '#8fa6ff'; a = '#5a74ee'; b = '#3f56d0'; f = '#ffc9dc'; g = Skin(k=.1)
    with F((0, 0, .9 + P.bob), pit=P.pit):
        sp = [(-1.42, 0, -.62 + P.tail * .012), (-1.0, 0, -.6 + P.tail * .006), (-.58, 0, -.32), (-.3, 0, .06), (.0, 0, .36), (.34, 0, .5)]; rs = [.07, .2, .36, .48, .46, .34]
        g.tube(sp, rs, b, n=6); g.ell((.16, 0, -.02), (.34, .36, .46), f)
        sk = Skin(k=.012, vox=.026, rough=.28, metal=.12); Q, R = spline(sp, rs, 4)                         # overlapping scale plates, tail to neck
        for i in range(1, len(Q)):
            v = Vector(Q[i] - Q[i - 1]).normalized(); pitch = math.degrees(math.atan2(v.z, v.x)); m = max(2, round(R[i] * 7))
            for j in range(m + 1):
                t = -104 + 208 * (j + (.5 if i % 2 else 0)) / m
                if t > 108: continue
                with F(tuple(Q[i]), pit=pitch):
                    with F((0, 0, 0), roll=t): q = .1 + .13 * R[i]; sk.box((-.05, 0, R[i] + .015), (q, q, .028), (a, c)[i % 2], rot=(0, 17, 45), r=.026)
        for i, (x, y) in enumerate(((.02, -.26), (.02, .26))): g.leg((x, y, -.3), (x + .1, y * 1.1), P.feet[i], (.22, .16), b, f, bend=.1, toe=.1)
        for s in (-1, 1):
            with F((.3, s * .3, .18), pit=P.arm if s < 0 else P.arm2):
                g.tube([(0, 0, 0), (.22, s * .06, -.16), (.42, 0, -.08)], [.14, .12, .1], b); k = Skin(k=.01, vox=.024, rough=.25)
                for e in (-1, 0, 1): k.tube([(.46, e * .07, -.06), (.64, e * .08, -.04), (.72, e * .08, -.18)], [.05, .045, .012], W)
        scarf(P, (.42, 0, .5), .33, 'night', pit=-40)
        with F((.56 + P.hx, 0, .74 + P.hz), pit=-6 + P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.4, .4, .37), f); h.tube([(.12, 0, -.06), (.56, 0, -.2), (.78, 0, -.2)], [.28, .14, .1], f); orb((.87, 0, -.18), (.05, .08, .06), '#ff4d7a')
            q = Skin(k=.012, vox=.026, rough=.28, metal=.12); q.ell((-.04, 0, .05), (.43, .43, .39), b, clip=((-1, -1, .06), (.26, 1, 1)))
            for i in range(3):                                                                                # one row of plates over the crown
                with F((-.04, 0, .05), pit=-20 + 42 * i): q.box((-.03, 0, .39), (.15, .15, .03), (c, a)[i % 2], rot=(0, 14, 45), r=.028)
            h.ell((.1, -.4, -.06), (.08, .05, .08), '#ff9dbc', op='paint'); eyes(P, (.27, .23, .04), .155, yaw=30, lid=a, mood=16, half=.6)

def civet(P, L):
    c = '#b3abff'; v = '#33266e'; lt = '#f1edff'; g = Skin(k=.1)
    with F((0, 0, .86 + P.bob), pit=P.pit):
        g.ell((0, 0, -.06), (.38, .38, .5), c); g.ell((.04, 0, .2), (.33, .35, .36), c); g.paint((.32, 0, -.04), (.24, .25, .44), lt)
        with F((-.26, 0, -.3), pit=P.tail):
            pts = [(0, 0, 0), (-.42, 0, -.06), (-.82, 0, .2), (-.88, 0, .72), (-.6, 0, 1.1), (-.8, 0, 1.42)]; g.tube(pts, [.15, .17, .19, .19, .17, .08], c, n=6)
            Q, _ = spline(pts, [0] * 6, 2)
            for i in range(2, 11, 2): t = Q[min(i + 1, 10)] - Q[i - 1]; g.paint(tuple(Q[i]), (.085, .4, .3), v, rot=(0, math.degrees(math.atan2(t[2], t[0])), 0), w=.02)
        for x, y, z in ((-.2, -.3, .16), (-.3, -.2, -.1), (-.06, -.36, -.06), (-.16, -.3, -.3), (.08, -.35, .2)):
            g.ell((x, y, z), (.09, .12, .09), v, op='paint')
        for i, (x, y) in enumerate(((.02, -.22), (.02, .22))): g.leg((x, y, -.32), (x + .08, y * 1.15), P.feet[i], (.18, .12), c, v, bend=.1, toe=.1)
        scarf(P, (.06, 0, .42), .29, 'night', pit=-6)
        with F((.1, 0, .04), pit=P.arm):                                                                     # big steaming cup
            for s in (-1, 1): g.tube([(-.04, s * .32, .02), (.28, s * .36, -.14), (.58, s * .24, -.06)], [.12, .1, .1], c); g.ell((.62, s * .22, -.04), (.11, .1, .1), v, k=.03)
            with F((.8, 0, .0), pit=P.prop):
                u = Skin(k=.02, vox=.026, rough=.2); u.disc((0, 0, 0), .22, .28, RED, r2=.34, rd=.05); u.paint((0, 0, .0), (1, 1, .07), W, w=.012); u.disc((0, 0, .3), .28, .1, '#5a1030', op='sub', k=.01); u.ring((.36, -.16, 0), .15, .05, RED, rot=(90, 0, -24))
                u.ring((0, 0, .27), .315, .04, W); orb((0, 0, .2), (.27, .27, .03), '#8f2a52', rough=.1)
                o = Skin(k=.04, vox=.026, rough=.8, emit=.5)
                for x, y, n in ((.1, -.1, .5), (.26, .1, .75)): o.tube([(x + .06 * math.sin(P.t * 6.283 + i * 1.9 + y * 9), y, .36 + n * i / 4) for i in range(5)], [.03, .055, .06, .045, .01], '#e9e4ff')
        with F((.1 + P.hx, 0, .8 + P.hz), pit=P.head, yaw=-8 + P.hyaw):
            h = Skin(k=.08); h.ell((0, 0, 0), (.45, .48, .41), c); h.tube([(.18, 0, -.1), (.46, 0, -.14)], [.27, .16], lt); h.ell((.26, 0, .07), (.42, .6, .16), v, op='paint'); h.ell((.4, 0, .28), (.3, .07, .34), lt, op='paint')
            for s in (-1, 1): h.tube([(-.08, s * .32, .24), (-.1, s * .42, .5)], [.17, .09], c); h.ell((-.0, s * .39, .42), (.08, .08, .12), PINK, op='paint')
            orb((.61, 0, -.08), (.07, .1, .075), K); mouth(P, h, (.52, 0, -.24), .12, jaw=.3)
            eyes(P, (.33, .23, .06), .18, yaw=22, iris='#ff8a00', lid=v, mood=-6, half=.95)

UNITS = {  # function, box (left, right, down, up) around the pivot, world units
    'dog': (dog, (1.5, 1.6, .4, 2.9)), 'squirrel': (squirrel, (1.3, 1.2, .35, 2.5)), 'buffalo': (buffalo, (1.9, 2.2, .6, 3.2)), 'goat': (goat, (1.5, 1.7, .4, 2.7)), 'macaque': (macaque, (1.6, 1.3, .4, 2.9)),
    'rooster': (rooster, (1.6, 1.3, .4, 3.0)), 'elephant': (elephant, (2.2, 2.7, .6, 3.9)),
    'monitor': (monitor, (2.2, 2.2, .6, 2.4)), 'turtle': (turtle, (1.4, 1.5, .4, 2.5)), 'otter': (otter, (1.6, 1.4, .4, 3.0)), 'frog': (frog, (1.5, 2.0, .5, 3.0)), 
    'cat': (cat, (1.6, 1.5, .4, 3.3)), 'pigeon': (pigeon, (2.2, 1.7, .25, 3.3)), 'gecko': (gecko, (1.7, 2.0, .4, 2.5)), 'mynah': (mynah, (1.5, 2.0, .4, 2.8)),
    'cobra': (cobra, (1.1, 1.4, .4, 3.0)), 'hornbill': (hornbill, (1.8, 2.1, .2, 3.1)), 'oxcart': (oxcart, (2.3, 2.6, .7, 3.4)),
    'crow': (crow, (1.8, 1.6, .2, 3.0)), 'mongoose': (mongoose, (2.2, 1.9, .5, 2.2)), 'bat': (bat, (1.9, 1.9, .2, 3.0)), 'pangolin': (pangolin, (1.7, 1.5, .5, 2.4)), 'civet': (civet, (1.6, 1.5, .4, 2.9)),
    'betta': (betta, (1.3, 1.3, .4, 2.8)),
}
# ================================================================ animation
FPS = dict(idle=6, walk=10, attack=10, skill=8, hit=10, death=8)
def trot(t, stride=.32, lift=.22, pairs=(0, .5, .5, 0)):
    """feet for a four-legged trot: diagonal pairs, flat on the ground while the body passes over them"""
    out = []
    for ph in pairs:
        u = (t + ph) % 1; out.append((stride * (1 - 4 * u), 0) if u < .5 else (stride * (-1 + 4 * (u - .5)), lift * math.sin((u - .5) * 2 * math.pi)))
    return out
def cyc(t, a=1, ph=0): return a * math.sin(2 * math.pi * (t + ph))
def dog_idle(t): return dict(bob=cyc(t, .022), sz=1 + cyc(t, .012), sx=1 - cyc(t, .008), head=cyc(t, 2.5, -.12), hz=cyc(t, .02, -.1), tail=cyc(t, 14, .1), sway=cyc(t, 7, .3), jaw=.45 + cyc(t, .1))
def dog_walk(t): return dict(feet=trot(t), bob=.03 + abs(math.sin(2 * math.pi * t)) * .085, pit=cyc(2 * t, 3.5, .1), head=cyc(2 * t, -5, .02), hz=cyc(2 * t, .03, -.15), tail=cyc(2 * t, 13, .2), sway=cyc(2 * t, 12, .4), sz=1 + cyc(2 * t, .02), sx=1 - cyc(2 * t, .012), jaw=.55)
ANIM = {
    'dog': {
        'idle': [dog_idle(i / 4) for i in range(4)],
        'walk': [dog_walk(i / 6) for i in range(6)],
        'attack': [
            dict(x=-.16, bob=-.13, pit=-9, head=10, tail=26, hx=-.08, jaw=.1, anger=.6, sz=.93, sx=1.05, feet=[(.1, 0), (.08, 0), (.06, 0), (.04, 0)], sway=-6),       # crouch
            dict(x=-.3, bob=-.24, pit=-6, head=14, tail=38, hx=-.14, jaw=0, anger=1, sz=.88, sx=1.09, feet=[(.2, 0), (.16, 0), (.14, 0), (.1, 0)], sway=-10),         # coiled
            dict(x=.3, z=.14, bob=.06, pit=13, head=-2, tail=-24, hx=.12, jaw=1, anger=1, sz=1.05, sx=1.02, feet=[(.42, .34), (.34, .42), (-.34, .04), (-.42, .08)], sway=20),   # leap, mouth wide open
            dict(x=.56, bob=-.08, pit=-8, head=-12, tail=-10, hx=.16, jaw=0, anger=1, sz=.9, sx=1.08, feet=[(.16, 0), (.06, 0), (-.16, .0), (-.24, .06)], sway=26),   # bite lands
            dict(x=.2, bob=.02, pit=2, head=5, tail=16, hx=.02, jaw=.3, sz=1.03, sx=.98, feet=[(-.04, 0), (.08, .06), (.04, 0), (-.04, 0)], sway=6)],
        'skill': [
            dict(bob=-.1, pit=-5, head=-14, jaw=0, blink=.3, tail=-16, sz=.94, sx=1.04, sway=-5),
            dict(bob=.04, pit=8, head=30, jaw=.7, blink=1, tail=12, hz=.06, hx=-.08, sz=1.03, fx=.34, sway=8),
            dict(bob=.06, pit=11, head=42, jaw=1, blink=1, tail=24, hz=.1, hx=-.12, sz=1.06, sx=.98, fx=.68, sway=14),
            dict(bob=.05, pit=10, head=38, jaw=.9, blink=1, tail=16, hz=.08, hx=-.1, sz=1.04, sx=.99, fx=1, sway=10)],
    },
}
def animate(u, anim):
    if anim == 'still': return [Pose()]
    f = ANIM.get(u, {}).get(anim, []); return [Pose(t=i / len(f), **k) for i, k in enumerate(f)]
