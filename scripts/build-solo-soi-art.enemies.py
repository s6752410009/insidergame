"""The 18 enemies of ศึกปากซอย: spirits and haunted junk. Same rules as build-solo-soi-art.units.py (modelled facing +X);
everything listed in FOES is mirrored by the engine, so the sprites face left. The other side reads at once by its cold violet,
ice-blue and magenta bodies, dark eye sockets with glowing eyes, and no scarf."""
VIO = '#7a45ff'; INDI = '#4a35e8'; ICE = '#43cfff'; MAG = '#ff3fc0'; INK = '#170b45'; LAMP = '#ffe43a'; HOT = '#ff3d7c'; AQUA = '#5cf2ff'; PALE = '#dcefff'

def geyes(P, c, r, col=LAMP, yaw=20, pit=4, mood=16, half=.5, tall=1.15, sock=INK, dot=True, look=0):
    """glowing eyes in dark sockets; mood > 0 fierce, < 0 worried; half = height of the upper cut (1 = round)"""
    mood += 10 * P.anger
    for s in (-1, 1):
        with F((c[0], s * c[1], c[2]), yaw=s * yaw, pit=pit):
            orb((0, 0, 0), (.42 * r, 1.12 * r, 1.14 * tall * r), sock, rough=.5)
            if P.ko:
                for q in (-1, 1): Skin(k=.01, vox=.02, rough=.4, emit=1.1).tube([(.34 * r, -.5 * r, -q * .55 * r), (.5 * r, 0, 0), (.34 * r, .5 * r, q * .55 * r)], max(.035, .16 * r), col)
                continue
            if P.blink > .8:
                Skin(k=.01, vox=.02, rough=.4, emit=1.1).tube([(.46 * r - .2 * r * v * v, v * r * .75, (-.22 + .42 * (1 - v * v)) * r) for v in (-1, -.5, 0, .5, 1)], [.03, .05, .05, .05, .03], col); continue
            orb((.2 * r, -s * .05 * r, 0), (.42 * r, .82 * r, .88 * tall * r), col, cut=(180 - s * mood, -half * (1 - P.blink)), emit=1.1, rough=.3)
            if dot: orb((.56 * r, -s * .12 * r + look * r, -.16 * r), (.12 * r, .2 * r, .3 * r), INK, rough=.3)

def ghost(P, g, c, r, h, col, low, n=7, w=0, curl=None, kk=None):
    """bell body with a wavy hem; c = centre of the head"""
    x, y, z = c; g.ell(c, (r, r, r * 1.04), col); g.tube([c, (x - .04, y, z - h * .55)], [r * .96, r * .92], col)
    for i in range(n):
        a = 2 * math.pi * i / n + .3; q = P.sway / 60 + w; b = (x - .04 + math.cos(a) * r * .62, y + math.sin(a) * r * .62, z - h * .55)
        e = (x - .1 + math.cos(a) * r * .82 - q, y + math.sin(a) * r * .82, z - h * (1.0 + .07 * (i % 2)) + .04 * math.sin(a * 2 + P.fx2 * 6.283)); g.tube([b, e], [r * .42, r * .25], col); g.paint((e[0], e[1], e[2] - .02), (r * .4, r * .4, h * .28), low, w=.12)
    if curl: g.tube([(x - .06, y, z + r * .6), (x - .12, y, z + r * 1.25), (x - .12 - curl * .5 - P.sway / 90, y, z + r * 1.6), (x - .12 - curl, y, z + r * 1.45)], [r * .62, r * .34, r * .18, .02], col)

def fangs(c, w, n=2, l=.12, col=W, up=1, r=.05):
    f = Skin(k=.01, vox=.02, rough=.25)
    for i in range(n): y = c[1] + (w * (2 * i / (n - 1) - 1) if n > 1 else 0); f.cone((c[0] - .16 * abs(y) ** 1.5, y, c[2]), (c[0] - .16 * abs(y) ** 1.5 + .02, y, c[2] - up * l), r, col, tip=.008)

# ================================================================ shades
def shade(P, L):
    g = Skin(k=.13, emit=.2)
    with F((0, 0, .78 + P.bob), pit=P.pit):
        ghost(P, g, (0, 0, 0), .5, .72, VIO, '#ff55d2', 6, curl=.42)
        for s in (-1, 1): g.tube([(.1, s * .42, -.18), (.34, s * .6, -.12 + .1 * s * P.arm / 10), (.5, s * .5, .0 + .1 * s * P.arm / 10)], [.15, .12, .09], VIO)
        mouth(P, g, (.46, 0, -.2), .12, INK, jaw=.5, tongue=False); fangs((.5, 0, -.14), .07, 2, .09, r=.035)
        geyes(P, (.44, .21, .08), .19, AQUA, mood=10, half=.62)

def runner(P, L):
    c = '#e238ff'; g = Skin(k=.12, emit=.16); sh = Skin(k=.05, rough=.3, emit=.1)
    with F((.05, 0, .88 + P.bob), pit=-30 + P.pit):
        g.ell((0, 0, 0), (.42, .32, .34), c)
        for i, (x, y) in enumerate(((-.06, -.2), (-.06, .2))):
            h = world((x, y, -.12)); f = P.feet[i]
            with Root():
                t = Vector((x * .4 + .06 + f[0], y, f[1] + .2)); g.tube([h, (h + t) / 2 + Vector((.16, 0, .05)), t], [.15, .1, .08], c, k=.06)
                sh.ell((t.x + .1, y, f[1] + .13), (.27, .15, .13), AQUA); sh.ell((t.x + .1, y, f[1] + .05), (.29, .17, .06), W); sh.ell((t.x - .04, y, f[1] + .24), (.13, .13, .1), AQUA)
        for s, a in ((-1, P.arm), (1, P.arm2)):
            with F((.06, s * .28, .12), pit=a): g.tube([(0, 0, 0), (-.24, s * .12, -.16), (-.02, s * .16, -.36)], [.11, .085, .1], c)
    with F((.5 + P.hx, 0, 1.36 + P.bob + P.hz), pit=P.head):
        g.ell((0, 0, 0), (.5, .46, .44), c); g.ell((.2, 0, -.08), (.38, .4, .32), c)
        for i, (y, z, l, r) in enumerate(((0, .24, 1.35, .25), (-.2, .06, 1.1, .2), (.2, .06, 1.15, .2), (0, -.12, 1.0, .2))):                          # speed flames
            w = P.sway / 60; e = (-.2 - l, y * 1.3, z + .2 + w * (1 + i % 2)); g.tube([(-.12, y, z), (-.2 - l * .5, y * 1.2, z + .02 - w * .5), e], [r, r * .7, .02], c); g.paint(e, (l * .62, .3, .34), VIO, w=.16)
        b = Skin(k=.02, rough=.3); b.ell((0, 0, .13), (.53, .49, .1), INK); mouth(P, g, (.52, 0, -.22), .15, INK, jaw=.35, tongue=False, rest='grin')
        geyes(P, (.4, .2, .1), .18, LAMP, mood=24, half=.4)

def brute(P, L):
    c = '#6f48ff'; l = '#a08fff'; g = Skin(k=.22, vox=.044, emit=.12)
    with F((0, 0, 1.5 + P.bob), pit=P.pit):
        g.ell((0, 0, -.2), (.78, .84, .8), c); g.ell((-.08, 0, .5), (.82, 1.06, .74), c)
        for i, (x, y, z, h) in enumerate(((-.4, -.6, .95, .62), (-.35, 0, 1.16, .8), (-.4, .6, .95, .62), (-.72, -.3, .6, .5), (-.72, .3, .6, .5))): g.tube([(x, y, z - .2), (x - .1, y, z + h * .4), (x - .3 - P.sway / 70, y, z + h)], [.28, .18, .02], c); g.paint((x - .25, y, z + h * .8), (.36, .3, h * .45), AQUA, w=.14)
        for i, (x, y) in enumerate(((.0, -.45), (.0, .45))): g.leg((x, y, -.6), (x + .02, y), P.feet[i], (.42, .34), c, None, bend=.06, toe=.08, pawr=.38)
        for s, a in ((-1, P.arm), (1, P.arm2)):
            with F((.05, s * .98, .62), pit=a):
                g.tube([(0, 0, 0), (.28, s * .22, -.62), (.5, s * .08, -1.18)], [.4, .3, .36], c, n=6); g.ell((.56, s * .06, -1.36), (.42, .38, .4), l, k=.1)
                for j in range(3): g.ell((.88, s * .06 + (j - 1) * .24, -1.4), (.15, .13, .2), l, k=.04)
        with F((.62 + P.hx, 0, .5 + P.hz), pit=P.head):
            h = Skin(k=.12, vox=.036, emit=.12); h.ell((0, 0, 0), (.48, .56, .46), l); h.ell((.18, 0, -.26), (.42, .56, .28), l)
            h.ell((.28, 0, .22), (.3, .52, .12), c, k=.06); mouth(P, h, (.52, 0, -.2), .32, INK, jaw=.4, tongue=False); fangs((.6, 0, -.32), .24, 2, .24, up=-1, r=.085)
            geyes(P, (.42, .23, .06), .17, HOT, yaw=14, mood=22, half=.35, tall=1)

def splitter(P, L):
    g = Skin(k=.1, emit=.16); gap = .5 + .5 * P.fx; cols = ((ICE, '#1d7dff'), (MAG, '#9a2bff'))
    with F((0, 0, .95 + P.bob), pit=P.pit, yaw=38):
        for i, s in enumerate((-1, 1)):
            q = s * gap; c, d = cols[i]
            with F((q, 0, .22 * (i == 0) + .05 * s * P.arm / 10), roll=0):
                g.tube([(0, 0, .12), (-q * .3 * (1 - P.fx), 0, -.42)], [.48, .42], c, k=.07); g.ell((0, 0, .18), (.5, .5, .5), c, k=.07); g.tube([(s * .04, 0, .55), (s * .14, 0, .86), (s * .42, 0, 1.02), (s * .56, 0, .86)], [.26, .15, .09, .02], c)
                for a in range(5):
                    t = a * 1.257 + .4; e = (-q * .3 + math.cos(t) * .34 - P.sway / 80, math.sin(t) * .34, -.82 - (.22 if i == 0 else 0) - .05 * (a % 2)); g.tube([(-q * .3 + math.cos(t) * .24, math.sin(t) * .24, -.4), e], [.24, .12], c, k=.06); g.paint(e, (.2, .2, .28), d, w=.1)
                g.tube([(s * .4, -.1, -.1), (s * .66, -.2, -.12 + .1 * s), (s * .74, -.2, .08 + .1 * s)], [.14, .11, .08], c)
                with F((0, 0, .18), yaw=-38 + s * 9, pit=P.head):
                    mouth(P, g, (.46, 0, -.18), .13, INK, jaw=(.2, .6)[i], tongue=False, rest=('flat', 'open')[i]); geyes(P, (.36, .19, .07), .17, (LAMP, AQUA)[i], mood=(18, -12)[i], half=(.4, .8)[i])
        if P.fx < .5:
            z = Skin(k=.01, vox=.022, emit=1)
            z.tube([(-.02, -.52, .4), (.08, -.56, .2), (-.06, -.56, .04), (.08, -.54, -.12), (-.05, -.5, -.3), (.03, -.46, -.46)], .035, W, n=1)                # the crack between the two

# ================================================================ haunted junk
def pot(P, L):
    c = '#3f7dff'; g = Skin(k=.04, vox=.03, rough=.24, metal=.25, emit=.06); s0 = Skin(k=.1, emit=.2)
    with F((0, 0, .86 + P.bob), pit=P.pit):
        for i, y in enumerate((-.3, .3)): s0.leg((.0, y, -.3), (.04, y), P.feet[i], (.18, .13), '#b23dff', None, bend=.06, toe=.12, pawr=.18)
        g.disc((0, 0, 0), .78, .5, c, rd=.2); g.ring((0, 0, .46), .78, .07, '#9cc4ff'); g.ring((0, 0, -.2), .785, .04, MAG); g.ring((0, 0, .18), .785, .04, MAG)
        for s in (-1, 1): g.tube([(.2, s * .72, .26), (.16, s * 1.04, .34), (-.16, s * 1.04, .34), (-.2, s * .72, .26)], .075, '#9cc4ff')
        s0.ell((0, 0, .42), (.7, .7, .4), INK); s0.ell((-.1, 0, .6), (.56, .58, .36), INK)
        for x, y, l in ((.66, -.42, .34), (.3, -.74, .5), (-.2, -.78, .3)): s0.tube([(x * .95, y * .95, .5), (x * 1.06, y * 1.06, .42), (x * 1.06, y * 1.06, .42 - l)], [.1, .1, .085], '#b23dff', k=.04)      # goo over the rim
        geyes(P, (.6, .26, .68), .22, LAMP, yaw=24, mood=18, half=.45)
        with F((-.5, 0, .72), pit=4 + P.prop * 40):                                                          # the lid is its visor and shield
            d = Skin(k=.04, vox=.03, rough=.22, metal=.25, emit=.06); d.ell((.54, 0, .28), (.86, .88, .42), '#7fb0ff', clip=((-1, -1, 0), (1, 1, 1))); d.ring((.54, 0, .28), .84, .07, '#bcd8ff'); d.ring((.54, 0, .5), .6, .03, MAG); d.ell((.54, 0, .74), (.17, .17, .13), MAG)
        v = P.sway / 60; puff = Skin(k=.06, vox=.034, rough=.9, emit=.3, glass=.4)
        for x, z, r in ((-.62 - v, .98, .13), (-.8 - v, 1.24, .17), (-.7 - 2 * v, 1.52, .11)): puff.ell((x, -.2, z), r, '#c9a8ff')

def umbrella(P, L):
    g = Skin(k=.1, emit=.2); m = Skin(k=.03, rough=.3, metal=.2)
    with F((0, 0, .98 + P.bob), pit=P.pit):
        m.tube([(.0, 0, .9), (-.06, 0, 0), (-.08, 0, -.62), (.02, 0, -.86), (.2, 0, -.84), (.26, 0, -.68)], .065, AQUA)
        ghost(P, g, (-.1, 0, .2), .36, .74, '#62c8ff', VIO, 6)
        for s in (-1, 1): g.tube([(-.1, s * .3, .16), (.12, s * .46, .2), (.3, s * .3, .4)], [.13, .1, .1], '#62c8ff')
        with F((.1, 0, .72), pit=-34 + P.prop):                                                               # torn canopy, tipped forward like a shield
            q = Skin(k=.03, vox=.036, rough=.4, emit=.14); R = 1.08 * (1 + .06 * P.fx)
            q.ell((0, 0, 0), (R, R, .78), '#8b34ff', clip=((-2, -2, -.05), (2, 2, 2))); q.ell((0, 0, -.16), (R * .95, R * .95, .74), INK, op='sub')
            for i in range(8):
                a = math.pi * (i + .5) / 4; q.ell((math.cos(a) * R * 1.02, math.sin(a) * R * 1.02, -.08), (.3, .34, .22) if i != 6 else (.44, .3, .36), None, rot=(0, 0, math.degrees(a)), op='sub', k=.02)
                b = math.pi * i / 4; q.tube([(math.cos(b) * R * math.sin(t), math.sin(b) * R * math.sin(t), .785 * math.cos(t)) for t in (.1, .5, .9, 1.3, 1.6)], [.05, .05, .045, .04, .045], MAG, k=.02)
            m.tube([(0, 0, .7), (0, 0, 1.0)], [.08, .03], AQUA); q.ell((.6, -.42, .44), (.2, .2, .2), ICE, op='paint')
            with F((.62, 0, .4), pit=34): geyes(P, (.08, .3, .0), .25, LAMP, yaw=26, mood=20, half=.4)
            with F((.93, 0, .12), pit=30): fangs((.04, 0, -.02), .26, 4, .17, r=.06)

def bomber(P, L):
    c = '#ff2f9a'; g = Skin(k=.05, vox=.028, rough=.26, emit=.12); m = Skin(k=.04, rough=.3, metal=.3)
    with F((0, 0, .98 + P.bob), pit=P.pit):
        for i, y in enumerate((-.24, .24)): m.leg((0, y, -.5), (.04, y), P.feet[i], (.13, .1), INDI, AQUA, bend=.07, toe=.12, pawr=.17)
        g.disc((0, 0, 0), .56, .64, c, rd=.28); g.disc((0, 0, -.36), .575, .1, AQUA, rd=.04); g.disc((0, 0, .34), .55, .035, '#b51cff', rd=.02)
        for s in (-1, 1):
            with F((.06, s * .52, .0), pit=P.arm * s): m.tube([(0, 0, 0), (.1, s * .24, -.12), (.32, s * .2, .02)], [.09, .075, .07], INDI); m.ell((.38, s * .18, .06), .13, AQUA)
        m.disc((0, 0, .7), .2, .1, '#8ea4ff'); m.ring((0, 0, .98), .34, .05, '#8ea4ff')
        for a in range(3): t = a * 2.094 + .5; m.tube([(math.cos(t) * .34, math.sin(t) * .34, .64), (math.cos(t) * .34, math.sin(t) * .34, .98)], .05, '#8ea4ff')
        m.tube([(0, 0, .74), (0, 0, 1.06)], .09, '#8ea4ff'); m.ring((0, 0, 1.12), .17, .05, LAMP); m.tube([(0, 0, .9), (-.2, 0, 1.0), (-.34, 0, 1.22), (-.28, 0, 1.4)], .045, INK)
        star((-.28, 0, 1.5), .24 + .12 * P.fx, '#ff8a1f', 8, .5, 20 * P.sway / 10)(); star((-.24, -.06, 1.5), .14 + .08 * P.fx, '#fff07a', 8, .5, 10, 1.2)()
        k = Skin(k=.01, vox=.022, emit=1)                                                                     # pressure cracks
        k.tube([(.16, -.56, -.2), (.06, -.58, -.06), (.16, -.57, .04), (.04, -.57, .2)], .028, LAMP, n=1)
        mouth(P, g, (.55, 0, -.16), .2, INK, jaw=.3, tongue=False, rest='grin'); geyes(P, (.46, .2, .14), .19, LAMP, yaw=22, mood=26, half=.3)

def trolley(P, L):
    m = Skin(k=.02, vox=.026, rough=.2, metal=.3, emit=.14); w = '#8fdcff'; g = Skin(k=.12, emit=.18)
    with F((0, 0, P.bob), pit=P.pit):
        B = [(-.72, .5, 1.5), (.98, .4, 1.3), (.84, .34, .72), (-.6, .42, .78)]                              # side outline: back top, front top, front low, back low
        for s in (-1, 1):
            p = [(x, s * y, z) for x, y, z in B]; m.tube(p + [p[0]], .045, w, n=1)
            for i in range(1, 6): t = i / 6; m.tube([tuple(a + (b - a) * t for a, b in zip(p[0], p[1])), tuple(a + (b - a) * t for a, b in zip(p[3], p[2]))], .024, w)
            for t in (.33, .67): m.tube([tuple(a + (b - a) * t for a, b in zip(p[0], p[3])), tuple(a + (b - a) * t for a, b in zip(p[1], p[2]))], .024, w)
            m.tube([(-.62, s * .42, .78), (-.74, s * .42, .4), (.8, s * .38, .4)], .05, INDI, n=1); m.tube([(-.72, s * .5, 1.5), (-1.06, s * .5, 1.7)], .05, w)
            for x in (-.62, .72):
                with F((x, s * .4, .18), pit=-360 * P.spin): t = Skin(k=.01, vox=.026, rough=.5); t.disc((0, 0, 0), .19, .07, INK, rot=(90, 0, 0)); t.disc((0, s * .02, 0), .1, .075, MAG, rot=(90, 0, 0)); t.box((0, s * .05, .05), (.02, .05, .04), W, r=.01)
        for x0, y0, z0 in ((.98, .4, 1.3), (.84, .34, .72)): m.tube([(x0, -y0, z0), (x0, y0, z0)], .045, w)
        for i in range(1, 6): y = -1 + i / 3; m.tube([(.98, y * .4, 1.3), (.84, y * .34, .72)], .024, w)
        m.tube([(-1.06, -.5, 1.7), (-1.06, .5, 1.7)], .075, MAG); m.box((.96, 0, .5), (.09, .42, .1), MAG, r=.05)
        c = '#9a3dff'; g.ell((.0, 0, 1.1), (.62, .36, .42), c)
        with F((.2 + P.hx, 0, 1.78 + P.hz), pit=P.head):
            g.tube([(-.1, 0, -.5), (0, 0, 0)], [.4, .42], c); g.ell((0, 0, .04), (.5, .5, .48), c); g.tube([(-.1, 0, .34), (-.3, 0, .66), (-.62 - P.sway / 70, 0, .72)], [.3, .16, .02], c); g.paint((-.6, 0, .74), (.34, .3, .3), MAG, w=.14)
            mouth(P, g, (.46, 0, -.16), .18, INK, jaw=.6, tongue=True); geyes(P, (.36, .2, .12), .18, AQUA, mood=18, half=.45)
        for s in (-1, 1): g.tube([(.2, s * .3, 1.5), (.62, s * .46, 1.5), (.96, s * .3, 1.36)], [.13, .11, .1], c); g.ell((1.0, s * .28, 1.32), (.14, .15, .12), c)

# ================================================================ drain people
def mole(P, L):
    c = '#a23dff'; g = Skin(k=.1, vox=.028, emit=.14); m = Skin(k=.04, vox=.03, rough=.24, metal=.25, emit=.08)
    with F((0, 0, .98 + P.bob), pit=P.pit):
        g.ell((.06, 0, 0), (.6, .56, .34), c); g.ell((-.4, 0, .06), (.4, .38, .32), c)
        for i, y in enumerate((-.42, -.14, .14, .42)):
            k = world((.46, y, .1)); f = P.feet[i]; l = (.86, 1.06, 1.06, .9)[i]
            with Root():
                e = Vector((l + f[0], y * 1.6, f[1] + .13)); mid = (k + e) / 2 + Vector((.16, 0, .42)); g.tube([k, mid, e], [.2, .165, .13], c, k=.05, n=5); g.ell((e.x + .1, e.y, e.z + .02), (.13, .1, .07), AQUA, rot=(0, -50, 0), k=.02)   # nail
        with F((-.12, -.46, 0), pit=P.arm): h = world((0, 0, 0)); g.tube([(0, 0, 0), (.0, -.36, .06), (.2, -.56, -.34)], [.2, .15, .12], c, k=.06); g.ell((.28, -.58, -.44), (.1, .09, .12), AQUA, k=.02)   # thumb
        with F((-.58, 0, .12), pit=P.tail * .5):                                                              # the pipe it lives in
            m.tube([(0, 0, 0), (-.22, 0, .06), (-.42, 0, .3), (-.44, 0, .8)], [.4, .4, .4, .4], INDI, n=6); m.ring((.02, 0, 0), .36, .12, '#7f9dff', rot=(0, 90, 0)); m.ring((-.44, 0, .84), .36, .12, '#7f9dff'); m.ell((-.44, 0, .92), (.3, .3, .06), INK)
            for a in range(6): q = a * 1.047; orb((-.44 + math.cos(q) * .44, math.sin(q) * .44, .95), (.06, .06, .05), MAG)
        for s in (-1, 1): g.tube([(.1, s * .2, .2), (.2, s * .24, .5)], [.2, .16], c, k=.06)
        geyes(P, (.3, .25, .62), .24, LAMP, yaw=18, mood=14, half=.55)

def slime(P, L):
    c = '#12c9f5'; g = Skin(k=.2, vox=.034, rough=.08, emit=.3, glass=.5)
    with F((0, 0, P.bob), pit=0):
        q = P.prop; g.ell((0, 0, .5), (.95 + q, .82, .56), c); g.ell((.1 + P.hx, 0, .84 + P.hz), (.68, .62, .56), c)
        for i in range(8): a = i * .785 + .2; r = 1.0 + .16 * (i % 2) + .07 * math.sin(a * 3 + P.fx2 * 6.283); g.ell((math.cos(a) * r, math.sin(a) * r * .88, .13), (.3, .26, .14 + .04 * (i % 2)), c)
        for x, y, z, r in ((-.4, -.6, .72, .1), (-.62, -.3, .9, .07), (.1, -.7, .4, .12)): orb((x, y, z), (r, r * .6, r), '#d8fbff', emit=.8, sub=2)
        b = Skin(k=.02, vox=.024, rough=.4, emit=.7)                                                          # a fish bone in its tummy
        with F((-.22, -.62, .4), yaw=14, pit=12): b.tube([(-.34, 0, 0), (.3, 0, 0)], .035, W); b.ell((.36, 0, 0), (.13, .06, .12), W); [b.tube([(x, 0, -h), (x + .05, 0, 0), (x, 0, h)], .026, W, n=1) for x, h in ((-.3, .15), (-.12, .13), (.04, .15))]
        with F((-.06 + P.hx, .0, 1.4 + P.hz), pit=16 + P.head * .6, roll=16):                                 # drain cover as a hat
            m = Skin(k=.015, vox=.026, rough=.3, metal=.3, emit=.08); m.disc((0, 0, 0), .56, .07, '#7a5cff', rd=.05); m.ring((0, 0, .04), .5, .06, '#a792ff')
            for i in range(-2, 3): m.box((i * .17, 0, .09), (.04, .34 - .07 * abs(i), .05), INK, r=.03)
        with F((.1 + P.hx, 0, .84 + P.hz), pit=P.head):
            s = Skin(k=.04, rough=.2, emit=.1); j = J(P, .5); s.ell((.72, 0, -.2), (.12, .3, .06 + .14 * j), INK); fangs((.86, 0, -.12), .16, 3, .1, r=.05)
            geyes(P, (.52, .25, .14), .22, MAG, yaw=22, mood=-4, half=.8)

def thief(P, L):
    c = '#48c4ff'; h0 = '#5a2be8'; g = Skin(k=.08, emit=.18); k = Skin(k=.1, rough=.5, emit=.1)
    with F((0, 0, .98 + P.bob), pit=-12 + P.pit):
        g.ell((0, 0, -.06), (.28, .28, .42), c); k.ell((-.06, 0, .12), (.34, .36, .4), h0); k.tube([(-.1, 0, .0), (-.28, 0, -.34), (-.46 - P.sway / 80, 0, -.52)], [.3, .24, .04], h0)
        for i, y in enumerate((-.16, .16)): g.leg((0, y, -.32), (.06, y), P.feet[i], (.12, .075), c, INK, bend=.14, toe=.14, pawr=.11)
        with F((.06, -.28, .22), pit=P.arm):                                                                 # long sticky fingers
            g.tube([(0, 0, 0), (.36, -.14, -.16), (.82, -.04, .08)], [.1, .075, .07], c); g.ell((.9, -.03, .12), (.13, .12, .1), INK)
            for i in range(4): a = (-34, -10, 12, 46)[i]; g.tube([(.94, -.03 + .05 * (i - 1.5), .13), (.94 + .26 * math.cos(math.radians(a)), -.03 + .1 * (i - 1.5), .13 + .26 * math.sin(math.radians(a))), (.94 + .42 * math.cos(math.radians(a - 22)), -.03 + .12 * (i - 1.5), .13 + .42 * math.sin(math.radians(a - 22)))], [.055, .05, .035], INK, k=.02)
        with F((-.04, .3, .22), pit=P.arm2): g.tube([(0, 0, 0), (-.06, .22, .2), (-.3, .08, .44)], [.1, .08, .08], c); g.ell((-.32, .04, .48), .12, INK)
        with F((-.5, .06, .36), pit=P.tail):                                                                 # loot bag
            b = Skin(k=.12, rough=.55, emit=.1); b.ell((-.22, 0, -.08), (.56, .5, .52), MAG); b.tube([(-.02, 0, .3), (.16, 0, .54)], [.2, .1], MAG); b.ring((.06, 0, .42), .13, .05, LAMP, rot=(0, 30, 0)); b.ell((.22, 0, .6), (.14, .18, .1), MAG, k=.05)
            with F((-.3, -.5, -.04), yaw=-14): co = Skin(k=.02, emit=.4); co.disc((0, 0, 0), .2, .04, LAMP, rot=(90, 0, 0)); co.ring((0, -.03, 0), .12, .04, '#ff9d00', rot=(90, 0, 0), flat=.5)
        with F((.2 + P.hx, 0, .72 + P.hz), pit=10 + P.head):
            g.ell((.04, 0, 0), (.42, .42, .4), c); k.ell((-.08, 0, .06), (.46, .48, .46), h0); k.ell((.3, 0, -.02), (.34, .34, .33), None, op='sub', k=.05); k.tube([(-.2, 0, .36), (-.5, 0, .56), (-.82 - P.sway / 60, 0, .42)], [.26, .14, .02], h0)
            g.ell((.2, 0, .04), (.36, .42, .14), INK, op='paint'); g.tube([(.4, 0, -.1), (.62, 0, -.14)], [.1, .07], c); mouth(P, g, (.4, 0, -.24), .13, INK, rest='grin'); geyes(P, (.36, .16, .05), .145, LAMP, yaw=16, mood=8, half=.35, tall=.9)

# ================================================================ things in the air
def lantern(P, L):
    c = '#ff3fae'; with_ = Skin(k=.04, vox=.03, rough=.5, emit=.75); m = Skin(k=.03, rough=.3, emit=.1)
    with F((0, 0, 1.45 + P.bob), pit=P.pit):
        with_.disc((0, 0, 0), .46, .62, c, r2=.7, rd=.16); with_.ell((0, 0, .5), (.62, .62, .4), c, k=.05); with_.paint((0, 0, .72), (1.2, 1.2, .56), '#9a2bff', w=.28); with_.paint((0, 0, -.5), (1, 1, .34), '#ff9a2e', w=.2)
        for z, r in ((-.56, .5), (-.18, .545), (.2, .6), (.56, .63)): m.ring((0, 0, z), r, .035, INDI if z > 0 else '#ff2f7a')
        fl = Skin(k=.08, emit=1.1); f = .9 + .12 * math.sin(P.fx2 * 6.283); fl.tube([(0, 0, -.74), (0, 0, -.9), (-.06 - P.sway / 70, 0, -1.3 * f)], [.17, .2, .02], '#37c8ff'); fl.ell((0, 0, -.84), (.1, .1, .14), W, k=.03)
        for a in range(3): t = a * 2.094 + .4; m.tube([(math.cos(t) * .45, math.sin(t) * .45, -.58), (0, 0, -.74)], .022, INDI)
        for s in (-1, 1):
            with F((.1, s * .58, -.1), pit=P.arm): with_.tube([(0, 0, 0), (.16, s * .22, -.1), (.36, s * .2, .02)], [.1, .085, .08], c)
        for i in range(3): m.tube([(-.36 - .02 * i, -.28 + .28 * i, -.56), (-.5 - P.sway / 90, -.3 + .3 * i, -.9), (-.72 - P.sway / 50, -.3 + .3 * i, -1.1 - .1 * (i % 2))], [.05, .045, .015], VIO)
        p = Skin(k=.02, vox=.024, rough=.6); p.box((.2, -.57, .34), (.14, .05, .14), AQUA, rot=(0, 12, 14), r=.03)                                    # patch
        mouth(P, with_, (.52, 0, -.22), .13, INK, jaw=.45, tongue=False); geyes(P, (.46, .24, .12), .2, LAMP, yaw=24, mood=-16, half=.7)

def moth(P, L):
    c = '#8f5bff'; g = Skin(k=.07, rough=.7, emit=.14)
    with F((0, 0, 1.0 + P.bob), pit=14 + P.pit):
        g.ell((-.06, 0, 0), (.34, .32, .34), c); g.tube([(-.2, 0, -.08), (-.44, 0, -.24), (-.6, 0, -.46)], [.26, .2, .06], '#5fd6ff')
        for a in range(8): t = a * .785; g.ell((.12, math.cos(t) * .3, .08 + math.sin(t) * .28), (.16, .12, .12), W, k=.04)                            # fluffy collar
        for s in (-1, 1):
            with F((-.04, s * .16, .16), roll=s * (46 + P.wing), yaw=(30 if s > 0 else -14)):
                for pts, z, col, sp in (([(.2, 0), (.5, .5), (.4, 1.06), (.02, 1.12), (-.3, .8), (-.26, .2)], 0, '#ff47c4', (.14, .74, .2)), ([(-.1, .04), (-.2, .6), (-.46, .84), (-.8, .66), (-.82, .3), (-.36, 0)], -.05, '#b13dff', (-.5, .48, .15))):
                    P2 = spline([(x, y, 0) for x, y in pts + pts[:1]], [0] * 7, 4)[0][:-1]
                    with F((0, 0, z)): sheet([(p[0], s * p[1]) for p in P2], col, th=.05, emit=.25); orb((sp[0], s * sp[1], .025), (sp[2], sp[2], .055), INK, sub=3); orb((sp[0], s * sp[1], .025), (sp[2] * .62, sp[2] * .62, .085), LAMP, emit=1, sub=3)
        with F((.3 + P.hx, 0, .26 + P.hz), pit=-8 + P.head):
            g.ell((0, 0, 0), (.34, .36, .33), c); mouth(P, g, (.32, 0, -.14), .1, INK, jaw=.5, tongue=False); f = Skin(k=.01, vox=.02, rough=.25); [f.box((.35, s * .05, -.16), (.03, .045, .08), W, r=.02) for s in (-1, 1)]
            for s in (-1, 1):
                a = Skin(k=.02, vox=.024, emit=.3); p = [(.06, s * .14, .28), (.2, s * .3, .56), (.46, s * .44, .7)]; a.tube(p, [.04, .035, .02], AQUA)
                for t in (.3, .55, .8): q = [p[1][i] + (p[2][i] - p[1][i]) * (t - .3) * 1.6 for i in range(3)]; a.tube([tuple(q), (q[0] - .08, q[1] + s * .04, q[2] + .14)], [.03, .012], AQUA); a.tube([tuple(q), (q[0] + .1, q[1], q[2] - .1)], [.03, .012], AQUA)
            geyes(P, (.22, .17, .05), .16, AQUA, yaw=28, mood=4, half=.9)

def kite(P, L):
    with F((0, 0, 1.75 + P.bob), pit=14 + P.pit, yaw=-24):
        with F((0, 0, 0), roll=90, yaw=90):                                                                  # local x = its left-right, y = up
            T, Bt, Lf, Rt = (0, 1.0), (0, -1.05), (-.86, .14), (.86, .14); f = .05 * math.sin(P.fx2 * 6.283)
            sheet([T, (0, .14), (.2, .13), (.34, .3), (.48, .12), Rt], '#25b8ff', th=.07, emit=.25); sheet([T, Lf, (0, .14)], '#8b3dff', th=.07, emit=.25)   # with a rip on one side
            sheet([(0, .14), Lf, (-.3, -.5), (-.36, -.34), (-.16, -.74), Bt], '#25b8ff', th=.07, emit=.25); sheet([(0, .14), Bt, Rt], MAG, th=.07, emit=.25)
            m = Skin(k=.02, vox=.026, rough=.35); m.tube([(0, 1.06, .05), (0, -1.1, .05)], .045, INDI); m.tube([(-.94, .14, .05), (0, .24, .05), (.94, .14, .05)], .045, INDI)
            for p in (T, Lf, Rt): m.ell((p[0], p[1], .05), .09, LAMP)
            p = Skin(k=.02, vox=.024, rough=.6, emit=.2); p.box((.4, -.22, .1), (.15, .15, .03), LAMP, rot=(0, 0, 20), r=.02)
        t = Skin(k=.03, vox=.03, rough=.5, emit=.25); w = P.sway / 40; pts = [(0, 0, -1.05), (-.2, 0, -1.22 + w * .4), (-.5, 0, -1.2 - w), (-.8, 0, -1.4 + w), (-1.15, 0, -1.32 - w)]; t.tube(pts, .03, AQUA)
        for i in (1, 2, 3, 4): x, y, z = pts[i]; [t.tube([(x, 0, z), (x + a, -.02, z + b)], [.03, .11], (MAG, LAMP)[i % 2]) for a, b in ((.1, .17), (-.1, -.17))]
        g = Skin(k=.05, rough=.4, emit=.1)                                                                   # hooks that carry people off
        for s in (-1, 1):
            with F((.06, s * .34, -.42), pit=P.arm):
                g.tube([(0, 0, 0), (.3, s * .06, -.1), (.46, s * .04, -.36)], [.07, .065, .08], INDI)
                for e in (-1, 0, 1): g.tube([(.46, s * .04, -.4), (.6, s * .04 + e * .13, -.54), (.48, s * .04 + e * .13, -.72)], [.055, .05, .015], PALE, k=.02)
        geyes(P, (.1, .27, .26), .23, LAMP, yaw=8, mood=20, half=.45); q = Skin(k=.01, vox=.022, emit=.1)
        q.tube([(.12, -.26, -.12), (.14, -.14, -.22), (.14, 0, -.14), (.14, .14, -.22), (.12, .26, -.12)], .04, INK, n=1); fangs((.14, 0, -.16), .13, 2, .13, r=.05)

# ================================================================ the eerie band
def medic(P, L):
    c = '#7a3dff'; g = Skin(k=.1, emit=.16); w = Skin(k=.09, rough=.55)
    with F((0, 0, .95 + P.bob), pit=P.pit):
        ghost(P, w, (0, 0, .1), .44, .86, '#e9f3ff', '#7fd0ff', 7)
        w.box((.42, 0, -.06), (.06, .05, .42), '#8fc6ff', r=.03, op='paint')
        for z in (.12, -.1): orb((.46, -.1, z), (.04, .05, .05), MAG)
        with F((.1, -.4, -.02), pit=P.arm - 16):                                                              # needle like a lance, glowing thread
            w.tube([(0, 0, 0), (.2, -.16, -.16), (.46, -.1, -.02)], [.17, .14, .13], '#e9f3ff'); g.ell((.56, -.1, .02), (.14, .13, .12), c)
            n = Skin(k=.02, vox=.026, rough=.15, metal=.35, emit=.1); n.tube([(-.42, -.1, -.46), (-.2, -.1, -.22), (1.2, -.1, .72)], [.05, .075, .024], '#cfe2ff', n=1); n.ring((-.46, -.1, -.5), .11, .035, '#cfe2ff', rot=(90, 0, 0))
            t = Skin(k=.01, vox=.026, emit=1); v = P.sway / 50; t.tube([(-.48, -.1, -.52), (-.8, -.2, -.2 + v), (-.66, -.3, .34), (-.98, -.2, .7 - v), (-.8, 0, 1.2)], [.035] * 4 + [.02], AQUA)
        with F((.08, .36, .2), pit=P.arm2): w.tube([(0, 0, 0), (.24, .12, -.1), (.42, .0, .1)], [.16, .13, .12], '#e9f3ff'); g.ell((.46, -.02, .2), (.13, .12, .12), c)
        with F((.08 + P.hx, 0, .66 + P.hz), pit=P.head):
            g.ell((0, 0, 0), (.5, .53, .48), c); g.tube([(-.2, 0, .3), (-.44, 0, .52), (-.7 - P.sway / 70, 0, .44)], [.24, .14, .02], c)
            m = Skin(k=.02, rough=.2, metal=.25, emit=.15); m.ring((0, 0, .2), .49, .05, AQUA, rot=(0, -8, 0)); m.disc((.5, 0, .42), .17, .04, PALE, rot=(0, 70, 0)); m.ring((.52, 0, .42), .16, .035, AQUA, rot=(0, 70, 0))
            q = Skin(k=.01, vox=.02, emit=.9); q.tube([(.45, -.2, -.22), (.5, 0, -.26), (.45, .2, -.22)], .025, AQUA)
            for y in (-.13, 0, .13): q.tube([(.5 - abs(y) * .3, y, -.31), (.5 - abs(y) * .3, y, -.18)], .022, AQUA)                                  # stitched mouth
            geyes(P, (.39, .22, .03), .165, AQUA, mood=-4, half=.7)

def drummer(P, L):
    c = '#9a35ff'; g = Skin(k=.11, emit=.16)
    with F((0, 0, 1.02 + P.bob), pit=P.pit):
        ghost(P, g, (-.1, 0, .1), .46, .92, c, '#ff6ad8', 7)
        with F((.52, 0, -.3), pit=22 + P.prop * 8):                                                           # fat drum on its belly
            d = Skin(k=.04, vox=.03, rough=.35, emit=.1); d.disc((0, 0, 0), .5, .38, '#2f6bff', rd=.06); d.ell((0, 0, 0), (.62, .62, .5), '#2f6bff', clip=((-1, -1, -.34), (1, 1, .34)))
            for z in (-.32, .32): d.ring((0, 0, z), .54, .07, MAG)
            for a in range(9): t = a * .698; orb((math.cos(t) * .6, math.sin(t) * .6, .24), (.05, .05, .06), LAMP); orb((math.cos(t) * .6, math.sin(t) * .6, -.24), (.05, .05, .06), LAMP)
            k = Skin(k=.02, vox=.028, rough=.5, emit=.5); k.disc((0, 0, .39 + .05 * P.prop), .5, .03, '#bff2ff'); k.ring((0, 0, .41 + .05 * P.prop), .2, .04, '#37b8ff', flat=.8)
        for s, a in ((-1, P.arm - 30), (1, P.arm2 + 26)):
            with F((.02, s * .46, .16), pit=a):
                g.tube([(0, 0, 0), (.22, s * .2, .06), (.36, s * .12, .28)], [.14, .12, .1], c); g.ell((.38, s * .1, .34), .13, c)
                t = Skin(k=.03, rough=.4, emit=.15); t.tube([(.2, s * .16, .28), (.86, s * .0, .62)], .05, AQUA); t.ell((.9, -s * .01, .64), .12, LAMP)
        with F((.02 + P.hx, 0, .66 + P.hz), pit=P.head):
            g.ell((0, 0, 0), (.5, .52, .47), c)
            for i, (y, h) in enumerate(((-.26, .4), (0, .56), (.26, .4))): g.tube([(-.08, y, .34), (-.16, y * 1.2, .34 + h * .6), (-.34 - P.sway / 70, y * 1.4, .34 + h)], [.18, .12, .02], c); g.paint((-.3, y * 1.4, .34 + h), (.24, .16, h * .5), MAG, w=.1)
            b = Skin(k=.02, rough=.5, emit=.2); b.ring((0, 0, .2), .48, .07, MAG, rot=(0, -6, 0), flat=.7); mouth(P, g, (.46, 0, -.2), .16, INK, jaw=.7); geyes(P, (.38, .2, .03), .165, LAMP, mood=12, half=.55)

def mirror(P, L):
    c = '#c23dff'
    with F((0, 0, 1.28 + P.bob), pit=8 + P.pit):
        with F((0, 0, 0), roll=90, yaw=90):
            fr = Skin(k=.05, vox=.03, rough=.28, metal=.15, emit=.12); n = 26; R = lambda t: (.68 * math.cos(t), .98 * math.sin(t) + .0, 0)
            fr.tube([R(2 * math.pi * i / n) for i in range(n + 1)], .12, c, n=1)
            for s in (-1, 1): fr.tube([(s * .3, .86, 0), (s * .52, 1.16, 0), (s * .4, 1.46, 0)], [.14, .1, .02], c); fr.tube([(s * .66, .3, 0), (s * .9, .42, 0), (s * .86, .64, 0), (s * .72, .6, 0)], [.1, .08, .06, .03], c); fr.tube([(s * .62, -.4, 0), (s * .86, -.46, 0), (s * .92, -.26, 0)], [.1, .08, .03], c)
            fr.ell((0, 1.08, .02), (.16, .2, .12), AQUA)
            orb((0, 0, -.02), (.66, .96, .07), '#2f5bff', emit=.45, rough=.06); sw = Skin(k=.02, vox=.026, emit=.8)
            for i, (r0, r1, a0) in enumerate(((.12, .58, 0), (.12, .58, 180))): sw.tube([(x, z, .06) for x, _, z in spiral((0, 0), r0, r1, a0 + P.fx2 * 360, a0 + 300 + P.fx2 * 360, 8)], taper(.05, .015, 8), '#6fe4ff')
            for s in (-1, 1): sw.tube([(-.4 + .16 * s, .5, .07), (-.24 + .16 * s, .7, .07)], [.02, .03], W)
        g = Skin(k=.07, emit=.2)
        for i, s in enumerate((-1, 1)):                                                                      # hands reach out of the glass
            with F((.06, s * .5, -.5), pit=(P.arm, P.arm2)[i] - 14):
                g.tube([(0, 0, 0), (.34, s * .14, -.06), (.62, s * .02, .14)], [.1, .1, .09], '#58d8ff'); g.ell((.68, 0, .2), (.12, .13, .13), '#58d8ff')
                for e in (-1, 0, 1): g.tube([(.7, e * .07, .26), (.84, e * .11, .4)], [.05, .035], '#58d8ff', k=.02)
            h = world((0, s * .34, -.9)); f = P.feet[i]
            with Root(): t = Vector((.06 + f[0], s * .36, f[1] + .1)); q = Skin(k=.04, rough=.28, emit=.1); q.tube([h, (h + t) / 2 + Vector((.1, s * .06, .02)), t], [.12, .1, .09], c); q.ell((t.x + .1, t.y, f[1] + .1), (.2, .14, .1), '#7a2bff')
        s = Skin(k=.02, vox=.024, emit=.1); j = J(P, .45); s.ell((.1, 0, -.34), (.06, .3, .07 + .16 * j), INK); fangs((.16, 0, -.28), .18, 4, .12, r=.05); fangs((.16, 0, -.44 - .1 * j), .1, 2, .08, up=-1, r=.045)
        geyes(P, (.08, .26, .14), .21, '#ff4fd0', yaw=6, mood=16, half=.5, sock='#150a48')

def weaver(P, L):
    c = '#5a50ff'; g = Skin(k=.09, rough=.5, emit=.1); lg = Skin(k=.05, vox=.026, rough=.35, emit=.12)
    with F((0, 0, 1.0 + P.bob), pit=P.pit):
        with F((-.62, 0, .22), pit=10 + P.tail * .5):
            g.ell((0, 0, .0), (.72, .62, .62), c); t = Skin(k=.01, vox=.024, emit=1)                           # glowing web on its back
            for a in range(8): q = a * .785 + .2; t.tube([(math.cos(q) * .735 * math.sin(u) - .0, math.sin(q) * .635 * math.sin(u), .635 * math.cos(u)) for u in (.06, .5, .95, 1.4, 1.75)], .019, AQUA)
            for u in (.42, .82, 1.24): t.tube([(math.cos(b * .785 + .2) * .735 * math.sin(u - .05 * 0), math.sin(b * .785 + .2) * .635 * math.sin(u), .635 * math.cos(u)) for b in range(9)], .019, AQUA, n=2)
            g.cone((-.62, 0, -.1), (-.96, 0, -.06), .14, MAG)
        g.ell((-.06, 0, 0), (.36, .34, .3), c)
        for i in range(8):
            s = -1 if i < 4 else 1; k = i % 4; f = P.feet[(k + (s > 0)) % 4]; a = math.radians((38, 8, -28, -62)[k]); h = world((-.06 + math.cos(a) * .2, s * .24, -.02))
            with Root():
                e = Vector((-.1 + math.sin(a) * 1.16 + f[0] * .8, s * (.62 + .42 * math.cos(a)), f[1] + .05)); m = (h + e) / 2 + Vector((0, s * .1, .66)); lg.tube([h, m, e], [.095, .085, .035], '#8466ff', n=5); lg.paint(e, (.2, .2, .3), MAG, w=.08)
        with F((.4 + P.hx, 0, .16 + P.hz), pit=P.head):
            g.ell((0, 0, 0), (.42, .46, .42), '#8466ff')
            for i in range(3): g.tube([(-.06 - .1 * i, 0, .34), (-.2 - .16 * i, 0, .62 - .07 * i)], [.11, .015], MAG, k=.04)
            mouth(P, g, (.38, 0, -.22), .12, INK, jaw=.35, tongue=False); fangs((.42, 0, -.2), .09, 2, .14, r=.045)
            geyes(P, (.33, .19, .02), .17, LAMP, mood=8, half=.75)
            for s in (-1, 1): orb((.3, s * .14, .29), (.04, .075, .075), INK, sub=3); orb((.325, s * .14, .29), (.04, .05, .05), LAMP, emit=1.1, sub=3)

FOES = {
    'shade': (shade, (1.1, 1.1, .35, 2.0)), 'runner': (runner, (1.9, 1.5, .35, 2.4)), 'brute': (brute, (1.9, 2.1, .5, 3.8)), 'splitter': (splitter, (1.5, 1.5, .4, 2.6)),
    'pot': (pot, (1.5, 1.4, .4, 2.6)), 'umbrella': (umbrella, (1.4, 1.8, .4, 2.9)), 'bomber': (bomber, (1.1, 1.2, .35, 2.9)), 'trolley': (trolley, (1.6, 1.6, .5, 2.8)),
    'mole': (mole, (1.6, 1.7, .5, 2.5)), 'slime': (slime, (1.6, 1.6, .6, 2.0)), 'thief': (thief, (1.6, 1.6, .35, 2.5)),
    'lantern': (lantern, (1.3, 1.3, .2, 2.6)), 'moth': (moth, (1.5, 1.4, .2, 2.4)), 'kite': (kite, (1.9, 1.4, .2, 3.1)),
    'medic': (medic, (1.6, 1.8, .4, 2.6)), 'drummer': (drummer, (1.3, 1.6, .4, 2.7)), 'mirror': (mirror, (1.4, 1.5, .4, 3.0)), 'weaver': (weaver, (1.8, 1.5, .5, 2.3)),
}
UNITS.update(FOES)
STILL = {'runner': D(feet=[(.34, .04), (-.3, .3)] * 2, arm=-44, arm2=40, sway=6), 'weaver': D(feet=[(.04, 0), (-.06, 0), (.05, 0), (-.04, 0)])}
LEFT = set(FOES)

# ================================================================ animation
SOUL = '#b48cff'
def wisp(h=1.0, k=1, col=SOUL):
    """a spirit's end: shock, squash, then it shrinks into smoke and drifts away"""
    return [D(x=-.15, z=.14 * k, lean=12, head=12, jaw=1, blink=1, sz=1.12, sx=.92, sway=-20, fx2=.2),
            D(x=-.22, ko=1, jaw=.8, sz=.78, sx=1.16, sway=20, fx2=.5, draw=[puffs([(-.7 * k, -.3, .14, .18 * k), (.7 * k, -.4, .14, .2 * k)], col, .5)]),
            D(x=-.2, z=.4 * h, ko=1, jaw=.8, sz=.66, sx=.6, sway=-18, fx2=.8, draw=[puffs([(-.55 * k, -.4, .24 * h, .26 * k), (.5 * k, -.5, .3 * h, .28 * k), (0, -.6, .16 * h, .24 * k), (-.1, -.2, .62 * h, .16 * k)], col, .5), star((.7 * k, -.5, 1.2 * h), .14, '#ffffff', 4, .3)]),
            D(x=-.16, z=1.05 * h, ko=1, sz=.3, sx=.27, sway=20, draw=[puffs([(-.2, -.4, .8 * h, .18 * k), (.22, -.4, .58 * h, .13 * k), (-.1, -.4, .36 * h, .09 * k)], col, .6), star((.55 * k, -.5, 1.45 * h), .13, '#ffffff', 4, .3), star((-.6 * k, -.5, 1.1 * h), .1, AQUA, 4, .3)])]

def floaty(a=1, bob=.07, fwd=-8, h=1.0, k=1, arms=None, extra=None):
    """hovers: the hem ripples, the body sways"""
    x = extra or (lambda t: {}); arms = arms or (lambda t, q: {})
    return dict(
        idle=loop(lambda t: {**D(z=.05 + cyc(t, .05 * a), sz=1 + cyc(t, .022), sx=1 - cyc(t, .016), head=cyc(t, 4, -.12), sway=cyc(t, 12, .3), fx2=t), **arms(t, .5), **x(t)}, 4),
        walk=loop(lambda t: {**D(z=.07 + cyc(t, bob), pit=fwd + cyc(t, 3, .2), head=-fwd * .5 + cyc(t, 4, .4), lean=cyc(t, 4, .25), sway=14 + cyc(t, 14, .4), sz=1 + cyc(t, .05, .1), sx=1 - cyc(t, .035, .1), fx2=t), **arms(t, 1), **x(t)}, 6),
        hit=[D(x=-.24, lean=15, head=14, blink=1, jaw=.7, sz=.86, sx=1.1, sway=-24, fx2=.3), D(x=-.1, lean=-5, blink=1, jaw=.3, sz=1.07, sx=.95, sway=18, fx2=.6)],
        death=wisp(h, k))

def lunge(hit, reach=.4, r=.34, *ex, **all_):
    """wind-up, coil, strike, impact, recover; ex = extra numbers per frame"""
    b = [D(x=-.1, pit=4, anger=.7, sz=.95, sx=1.04, sway=-6), D(x=-.24, pit=9, head=8, anger=1, sz=.89, sx=1.08, sway=-12), D(x=reach * .6, z=.1, pit=-9, jaw=1, anger=1, sz=1.07, sx=.97, sway=22),
         D(x=reach, pit=-13, head=-6, jaw=.2, anger=1, sz=.91, sx=1.07, sway=28, draw=[burst(hit, r)] if hit else []), D(x=reach * .3, sz=1.04, sx=.98, sway=4)]
    for i, e in enumerate(ex): b[i].update(e)
    return [{**all_, **q} for q in b]
def ember(c, r, col='#ff8a1f'): return lambda: (star(c, r, col, 8, .6, 10)(), star((c[0] + .08, c[1] - .12, c[2]), r * .6, '#fff07a', 8, .6, 30, 1.1)())
def trail(a, b, n, r, col): return bits([(a[0] + (b[0] - a[0]) * i / n, a[1] + (b[1] - a[1]) * i / n, a[2] + (b[2] - a[2]) * i / n + .06 * (i % 2), r * (.4 + .6 * i / n)) for i in range(n)], col, .9)

wave = lambda t, k: D(arm=cyc(t, 14 * k), arm2=cyc(t, 14 * k, .5))
add('shade', floaty(1.2, .09, h=.8, k=.8, arms=wave), lunge((1.25, -.5, .95), .42, .28, D(arm=-10), D(arm=-16), D(arm=14), D(arm=14)), [   # huddle: shivers close together
    D(sz=.86, sx=1.1, arm=12, blink=.3), D(sz=.82, sx=1.12, x=-.05, arm=14, blink=1, draw=[shock(.75, AQUA, w=.05)]), D(sz=.84, sx=1.1, x=.05, arm=14, blink=1, fx2=.4, draw=[shock(.95, AQUA, w=.05), star((.8, -.5, 1.3), .12, '#ffffff', 4, .3)]), D(sz=.82, sx=1.12, x=-.05, arm=14, blink=1, fx2=.8, draw=[shock(1.1, AQUA, w=.035)])])
run_arms = lambda t, k: D(arm=cyc(t, 62 * k), arm2=cyc(t, -62 * k))
add('runner', {**biped(1.2, .5, .42, .12, back=.5, shift=.7, top=1.7, waddle=2, arms=run_arms), 'death': wisp(1, .95, '#e58bff')}, lunge((1.45, -.5, 1.2), .5, .3, D(feet=[(.1, 0), (-.1, 0)] * 2, arm=-40, arm2=40), D(feet=[(-.1, .3), (-.1, 0)] * 2, arm=-60, arm2=50), D(feet=[(.6, .55), (-.2, 0)] * 2, arm=50, arm2=-50), D(feet=[(.55, .4), (-.24, 0)] * 2, arm=50, arm2=-60)), [   # clears the first one in the way
    D(bob=-.22, pit=-6, arm=50, arm2=50, sz=.88, sx=1.07, feet=[(.12, 0), (-.12, 0)] * 2, sway=-8, draw=[puffs([(-.5, -.4, .1, .14)])]), D(z=.55, pit=14, arm=-70, arm2=-60, sz=1.1, sx=.95, feet=[(.5, .3), (-.5, .1)] * 2, sway=24, draw=[speed([(-.5, -.4, .3, .5), (-.3, -.5, .0, .4)])]),
    D(z=.9, pit=0, arm=-80, arm2=-80, jaw=.8, feet=[(.6, .5), (-.6, .55)] * 2, sway=10, draw=[slash((0, 0, .1), 1.3, 130, 50, '#ffb3f4', .08)]), D(z=.1, bob=-.2, pit=-10, arm=30, arm2=30, sz=.9, sx=1.06, feet=[(.3, 0), (-.1, 0)] * 2, sway=-16, draw=[puffs([(.4, -.5, .1, .16), (-.4, -.4, .1, .14)])])])
add('brute', {**biped(.9, .28, .16, .06, back=.95, shift=1.2, top=2.6, waddle=5, arms=lambda t, k: D(arm=cyc(t, 16 * k), arm2=cyc(t, -16 * k))), 'death': wisp(1.7, 1.6)}, [   # overhead slam
    D(pit=5, arm=40, arm2=40, anger=1, sz=.98), D(x=-.14, pit=12, arm=120, arm2=110, head=10, jaw=.8, anger=1, sz=1.05, feet=[(.1, .1), (0, 0)] * 2), D(x=.14, pit=-10, arm=70, arm2=60, jaw=1, anger=1, sz=1.02, sway=20), D(x=.24, bob=-.12, pit=-22, arm=22, arm2=16, head=-6, jaw=.2, anger=1, sz=.92, sx=1.05, sway=30, draw=[burst((2.0, -.7, .6), .5), shock(.9, '#ffffff', (1.4, -.4)), puffs([(1.9, -1.0, .2, .26), (.9, -1.1, .14, .2)])]), D(x=.08, pit=-4, arm=10, arm2=8)], [   # backhand that sends them flying
    D(pit=3, arm=-30, anger=1, turn=-20), D(x=-.1, pit=6, arm=-64, anger=1, jaw=.4, turn=8, sz=.95), D(x=.2, pit=-8, arm=74, anger=1, jaw=1, turn=-62, sway=24, draw=[slash((1.2, -.8, 1.5), 1.35, -70, 60, '#d9c8ff', .22)]), D(x=.26, pit=-6, arm=98, anger=1, jaw=.7, turn=-74, sway=30, draw=[burst((2.0, -1.0, 2.0), .5), speed([(2.9, -1.0, 2.2, .7), (2.8, -1.0, 1.8, .6)])])])
add('splitter', floaty(1, .08, arms=wave), lunge((1.4, -.6, 1.0), .42, .32, D(arm=-14), D(arm=-20), D(arm=18), D(arm=18)), [
    D(sx=.92, sz=1.04, fx=0, blink=.2), D(sx=1.06, sz=.94, fx=.2, jaw=.9, blink=1), D(fx=.6, jaw=1, sz=1.04, draw=[star((0, -.8, 1.0), .4, '#ffffff', 8, .5), star((0, -.9, 1.0), .24, LAMP, 8, .5)]), D(fx=1, jaw=.7, sz=.97, draw=[star((0, -.8, 1.5), .16, '#ffffff', 4, .3), star((0, -.8, .6), .13, '#ffffff', 4, .3)])])
lidb = lambda t, k: D(prop=.05 + .12 * k * max(0, math.sin(6.283 * 2 * t)))
add('pot', {**biped(1, .2, .16, .07, back=.8, shift=.9, top=1.7, waddle=7, arms=lidb),
    'death': [D(x=-.16, z=.2, lean=16, prop=.9, blink=1, sz=1.05, feet=[(.16, .12), (.1, .05)] * 2), D(x=.2, z=.5, lean=58, prop=1.7, ko=1, feet=[(.22, .1), (-.06, .1)] * 2), D(x=.7, z=.72, lean=92, prop=2.2, ko=1, sz=.95, draw=[puffs([(-1.1, -.4, .12, .2), (.9, -.5, .12, .2)]), dizzy(-.7, 1.7, 0)]), D(x=.7, z=.74, lean=88, prop=2.1, ko=1, draw=[puffs([(-.9, -.4, 1.5, .2), (-.6, -.4, 1.9, .13)], SOUL, .5), dizzy(-.7, 1.7, 1)])]},
    lunge((1.5, -.5, .95), .42, .34, D(prop=.2), D(prop=.75), D(prop=.6, feet=[(.3, 0), (-.2, .06)] * 2), D(prop=-.06, feet=[(.2, 0), (-.2, 0)] * 2), D(prop=.1)), [   # ducks under the lid
    D(prop=.6, z=.04, sz=1.04), D(prop=-.1, sz=.86, sx=1.06, blink=1, draw=[star((.9, -.8, 1.5), .16, '#ffffff', 4, .3)]), D(prop=-.12, sz=.84, sx=1.07, blink=.5, draw=[shock(1.1, AQUA), star((1.0, -.8, 1.5), .22, '#ffffff', 4, .3)]), D(prop=-.12, sz=.86, sx=1.06, blink=.4, draw=[shock(1.3, AQUA, w=.04)])])
add('umbrella', floaty(1, .08, extra=lambda t: D(prop=cyc(t, 5, .2), fx=cyc(t, .5))), lunge((1.9, -.5, 1.4), .45, .34, D(prop=12), D(prop=20), D(prop=-22), D(prop=-30), D(prop=-6)), [   # opens wide: shots bounce off
    D(fx=-3, prop=10, sz=.95), D(fx=2, prop=-12, sz=1.05, jaw=1, draw=[slash((.9, -.6, 1.5), 1.2, 75, -75, AQUA, .1)]), D(fx=3, prop=-16, draw=[slash((.95, -.6, 1.5), 1.35, 78, -78, AQUA, .1), star((2.1, -.6, 2.1), .2, '#ffffff', 4, .3), star((2.2, -.6, 1.1), .16, LAMP, 4, .3)]), D(fx=2.6, prop=-14, draw=[slash((.95, -.6, 1.5), 1.45, 78, -78, AQUA, .06), star((2.35, -.6, 1.6), .18, '#ffffff', 4, .3)])])
tick = lambda t, k: D(fx=.5 + cyc(2 * t, .5), arm=cyc(t, 22 * k), sway=cyc(t, 10))
boomd = [D(sx=1.16, sz=1.1, fx=2, ko=1, jaw=1, draw=[star((.0, .3, 1.1), 1.35, '#ffe14a', 8, .7)]),
         D(sx=.01, sz=.01, fx=0, draw=[burst((0, -.2, 1.1), 1.5, 8), shock(1.5, '#ff8a1f', w=.1), bits([(math.cos(a) * 1.5, -.5, 1.1 + math.sin(a) * 1.3, .1 + .05 * (i % 2)) for i, a in enumerate((.3, 1.1, 2.0, 2.8, 3.9, 5.6))], '#ff2f9a', .6)]),
         D(sx=.01, sz=.01, draw=[puffs([(-.7, -.3, .8, .44), (.7, -.4, .9, .48), (0, -.5, 1.5, .5), (.1, -.6, .5, .5)], '#ff9ac8', .6), star((0, -.9, 1.1), .6, '#ffe14a', 8, .5, 20), shock(1.9, '#ff8a1f', w=.05)]),
         D(sx=.01, sz=.01, draw=[puffs([(-.9, -.3, 1.3, .28), (.8, -.4, 1.5, .3), (0, -.5, 2.0, .32), (.2, -.6, .9, .22)], '#c9a0ff', .4)])]
add('bomber', {**biped(1.2, .24, .2, .12, back=.6, shift=.8, top=1.5, waddle=7, arms=tick), 'death': boomd}, lunge((1.2, -.5, 1.0), .45, .32, D(fx=.4), D(fx=1), D(fx=1.4, feet=[(.3, .1), (-.2, 0)] * 2), D(fx=1), D()), [   # about to go off
    D(sx=1.05, sz=1.03, fx=1, anger=1, jaw=.4), D(sx=1.12, sz=1.1, x=.05, fx=1.6, anger=1, jaw=.8, draw=[star((0, .4, 1.05), 1.1, '#ff8a1f', 8, .75)]), D(sx=1.08, sz=1.05, x=-.05, fx=1.2, anger=1, jaw=.6), D(sx=1.18, sz=1.14, x=.04, fx=2.2, anger=1, jaw=1, draw=[star((0, .4, 1.1), 1.3, '#ffe14a', 8, .75, 20)])])
roll_ = lambda t: D(spin=t, bob=.04 * abs(math.sin(6.283 * 2 * t)), pit=cyc(2 * t, 2), head=cyc(t, 8, .3), hx=cyc(t, .05), sway=10 + cyc(t, 16))
add('trolley', {**floaty(), 'idle': loop(lambda t: D(hz=cyc(t, .04), head=cyc(t, 5, .2), sway=cyc(t, 12), jaw=.5 + cyc(t, .2)), 4), 'walk': loop(roll_, 6), 'hit': [D(x=-.24, pit=9, head=16, blink=1, jaw=.9, sway=-20, spin=-.1), D(x=-.1, pit=-4, head=-6, blink=1, sway=16)],
      'death': [D(x=-.14, z=.16, pit=20, head=16, jaw=1, blink=1, sway=-20), D(x=-.1, z=.5, lean=50, ko=1, jaw=1, spin=.3), D(x=.3, z=.95, lean=96, ko=1, jaw=.6, spin=.6, draw=[puffs([(-1.2, -.4, .14, .2), (1.0, -.5, .14, .22)]), dizzy(-1.2, 1.7, 0)]), D(x=.3, z=.92, lean=92, ko=1, jaw=.4, spin=.7, draw=[puffs([(-1.3, -.4, 1.5, .2), (-1.1, -.4, 1.95, .13)], SOUL, .5)])]},
    lunge((1.75, -.5, .9), .45, .38, D(spin=-.05, head=8), D(spin=-.14, head=14), D(spin=.2), D(spin=.3, pit=-5), D(spin=.2), jaw=.6), [   # backs up, then rams the whole line
    D(x=-.25, pit=5, spin=-.2, anger=1, jaw=.2, head=10), D(x=-.42, pit=8, spin=-.35, anger=1, jaw=.2, head=14, draw=[puffs([(-1.0, -.6, .12, .18), (-1.3, -.4, .16, .14)])]),
    D(x=.3, pit=-3, spin=.3, anger=1, jaw=1, head=-6, hx=.1, sway=40, draw=[speed([(-1.2, -.6, .5, 1.0), (-1.2, -.6, 1.1, .8), (-1.1, -.6, 1.7, .6)]), puffs([(-1.2, -.7, .14, .24)])]), D(x=.36, pit=3, spin=.7, anger=1, jaw=1, head=-4, hx=.1, sway=30, draw=[speed([(-1.3, -.6, .7, .9), (-1.2, -.6, 1.4, .9), (-1.1, -.6, .3, .6)]), puffs([(-1.4, -.6, .2, .2), (-1.0, -.8, .12, .18)])])])
def hole(k=1, eyes_=False):
    def d():
        m = Skin(k=.02, vox=.03, rough=.35, metal=.2, emit=.1); m.ring((0, 0, .05), .72 * k, .1, '#7f9dff'); m.disc((0, 0, .03), .7 * k, .04, INK)
        for a in range(8): q = a * .785; orb((math.cos(q) * .72 * k, math.sin(q) * .72 * k, .14), (.06, .06, .05), MAG)
        if eyes_: geyes(Pose(), (.1, .22, .34), .22, LAMP, yaw=12, mood=12, half=.5)
    return d
fing = lambda t, st, lf: trot(t, st, lf, (0, .3, .6, .85))
add('mole', {**quad(1, sprawl=.4, top=(.6, 1.9)), 'walk': loop(lambda t: D(feet=fing(t, .3, .26), bob=.03 + cyc(2 * t, .04), pit=cyc(t, 4), head=cyc(t, 4), tail=cyc(t, 14), arm=cyc(t, 16)), 6), 'idle': loop(lambda t: D(feet=[(0, max(0, .12 * math.sin(6.283 * (t - i * .12)))) for i in range(4)], bob=cyc(t, .025), tail=cyc(t, 8), arm=cyc(t, 8)), 4)}, [
    D(x=-.1, pit=10, feet=[(0, .3), (0, .35), (0, .3), (0, .2)], anger=1), D(x=-.2, pit=26, bob=.05, anger=1, feet=[(.1, .95), (.1, 1.05), (.1, 1.0), (.05, .8)], sz=1.04), D(x=.2, pit=4, anger=1, feet=[(.5, .5), (.55, .55), (.55, .5), (.5, .4)], sway=16), D(x=.36, bob=-.16, pit=-12, anger=1, sz=.92, sx=1.05, feet=[(.3, 0), (.36, 0), (.36, 0), (.3, 0)], draw=[burst((1.75, -.5, .5), .42), shock(.6, '#ffffff', (1.3, -.2))]), D(x=.1, pit=2, feet=[(.05, .05), (0, 0), (0, .1), (0, 0)])], [   # down the drain; the last frame is also how it looks under the street
    D(pit=-8, bob=-.1, feet=[(0, 0)] * 4, anger=1, draw=[hole(.8)]), D(z=.1, pit=-30, sz=.8, sx=.8, bob=-.1, feet=[(-.2, 0)] * 4, draw=[hole(1), puffs([(-.8, -.4, .2, .18), (.8, -.5, .2, .18)])]), D(pit=-40, sz=.5, sx=.5, draw=[hole(1), puffs([(-.7, -.4, .3, .22), (.75, -.5, .3, .22), (0, -.6, .45, .2)])]), D(sx=.01, sz=.01, draw=[hole(1, True)])])
add('slime', {**floaty(h=.8, k=1.2), 'idle': loop(lambda t: D(sz=1 + cyc(t, .06), sx=1 - cyc(t, .04), hz=cyc(t, .03, -.15), head=cyc(t, 4), fx2=t), 4), 'walk': loop(lambda t: D(sz=1 + cyc(t, .13), sx=1 - cyc(t, .09), hx=.1 + cyc(t, .12, .1), hz=cyc(t, .06, -.1), head=cyc(t, 6, .2), prop=cyc(t, .06, .5), fx2=t, jaw=.5 + cyc(t, .2)), 6), 'death': [
        D(z=.1, sz=1.15, sx=.9, blink=1, jaw=1), D(sz=.62, sx=1.16, ko=1, jaw=.6, fx2=.3), D(sz=.34, sx=1.28, ko=1, fx2=.5, draw=[bits([(-1.2, -.6, .7, .1), (1.1, -.7, .9, .12), (.3, -.8, 1.1, .09)], '#5fe4ff', .6)]), D(sz=.2, sx=1.32, ko=1, fx2=.7, draw=[puffs([(-.2, -.4, .8, .18), (.1, -.4, 1.2, .12)], SOUL, .5)])]},
    lunge((1.55, -.6, .9), .4, .34, D(hx=-.1, sz=.92), D(hx=-.22, sz=.8, sx=1.12), D(hx=.3, sz=1.12, sx=.94), D(hx=.36, sz=.86, sx=1.1)), [   # spreads a trail
    D(sz=.9, sx=1.05, jaw=.2), D(sz=1.12, sx=.93, hz=.08, jaw=1, blink=1), D(sz=.72, sx=1.16, prop=.12, jaw=.8, fx2=.4, draw=[spurt((-.9, -.3, .5), (-1.5, -.3, .25), .16, '#20d8ff', [(-1.3, -.5, .7, .1), (1.2, -.6, .7, .1), (.5, -.9, .8, .08)])]), D(sz=.8, sx=1.12, prop=.1, jaw=.5, fx2=.7, draw=[lambda: Skin(k=.1, vox=.03, rough=.08, emit=.4).ell((-1.45, -.3, .04), (.4, .34, .06), '#20d8ff'), plus((-.5, -.8, 1.3), .14, '#7dff9a'), plus((.5, -.8, 1.5), .11, '#7dff9a')])])
sneak = lambda t, k: D(arm=cyc(t, 12 * k), arm2=cyc(t, 8 * k), tail=cyc(2 * t, 8 * k))
add('thief', biped(1.2, .42, .34, .1, back=.5, shift=.8, top=1.7, waddle=3, arms=sneak), lunge((1.55, -.5, 1.2), .45, .28, D(arm=-20), D(arm=-40), D(arm=24, feet=[(.4, 0), (-.3, .05)] * 2), D(arm=16, feet=[(.34, 0), (-.34, 0)] * 2)), [   # grab the cash
    D(bob=-.1, arm=-24, pit=4, blink=.4, sz=.94), D(x=.3, arm=18, pit=-10, jaw=.8, feet=[(.4, 0), (-.3, .06)] * 2, sway=18, draw=[coin((1.6, -.5, 1.3), 20), coin((1.9, -.5, 1.0), 60, .85)]), D(x=.1, arm=70, pit=6, jaw=.6, tail=14, draw=[coin((.6, -.5, 2.2), 20), coin((.1, -.4, 2.45), -30, .9), star((1.0, -.6, 2.4), .14, '#ffffff', 4, .3)]), D(x=-.02, arm=110, pit=6, blink=1, tail=-10, draw=[coin((-.4, -.3, 2.2), 50), star((-.9, -.6, 1.9), .18, '#ffffff', 4, .3), star((.4, -.6, 2.4), .12, '#ffffff', 4, .3)])])
flick = lambda t, k: D(arm=cyc(t, 18 * k))
add('lantern', floaty(1.4, .1, h=1.2, arms=flick), [
    D(pit=6, jaw=.1, sz=.96, sx=1.03, fx2=.2), D(x=-.12, pit=12, jaw=0, sz=.9, sx=1.08, blink=.4, fx2=.6), D(x=.06, pit=-8, jaw=1.2, sz=1.06, fx2=.1, draw=[ember((1.2, -.4, 1.25), .22)]), D(x=.1, pit=-10, jaw=1, sz=1.02, fx2=.4, draw=[trail((1.1, -.4, 1.25), (1.7, -.4, 1.15), 3, .09, '#ffb02e'), ember((1.95, -.4, 1.1), .28)]), D(pit=-2, jaw=.4)], [
    D(pit=8, jaw=0, sz=.92, sx=1.06, blink=1, fx2=.2), D(z=.12, pit=12, jaw=.3, sz=1.08, sx=1.02, arm=50, draw=[star((0, .5, 1.6), 1.25, '#ff8a1f', 8, .7)]), D(pit=-10, jaw=1.3, arm=-20, draw=[ember((1.25, -.4, 1.3), .34), ember((1.1, -.4, 1.85), .18)]), D(pit=-12, jaw=1.2, arm=-20, draw=[trail((1.1, -.4, 1.3), (1.7, -.4, 1.1), 3, .1, '#ffb02e'), ember((2.0, -.4, 1.0), .4), ember((1.75, -.4, 1.75), .2), ember((1.6, -.4, .6), .16)])])
add('moth', {**flyer(34, .09, -6, 0, (.5, 1.5)), 'death': wisp(1.0, .7)}, [
    D(wing=26, pit=6, jaw=.1, anger=1, x=-.1), D(wing=36, pit=14, jaw=1, anger=1, x=-.2), D(wing=-20, pit=-6, jaw=1.2, anger=1, x=.24, sway=16), D(wing=-30, pit=-10, jaw=0, anger=1, x=.36, draw=[burst((1.2, -.5, 1.0), .28)]), D(wing=10, x=.08)], [   # nibbles a shield
    D(wing=20, jaw=1.2, hx=-.05), D(wing=-18, jaw=0, hx=.08, x=.12, blink=1, draw=[bits([(1.1, -.5, 1.2, .07), (1.25, -.5, .9, .06)], AQUA, .9)]), D(wing=24, jaw=1.2, hx=0, x=.08, draw=[bits([(1.2, -.5, 1.35, .06), (1.4, -.5, .8, .05), (1.0, -.5, .7, .06)], AQUA, .9)]), D(wing=-20, jaw=0, hx=.08, x=.12, blink=1, draw=[plus((.2, -.5, 1.9), .16, '#7dff9a'), bits([(1.2, -.5, 1.1, .07)], AQUA, .9)])])
claw = lambda t, k: D(arm=cyc(t, 16 * k))
add('kite', floaty(1.4, .12, -4, h=1.4, arms=claw), lunge((1.4, -.5, 1.1), .42, .32, D(arm=20), D(arm=44), D(arm=10), D(arm=-30)), [   # grabs and lifts
    D(z=.2, pit=10, arm=30), D(x=.2, z=-.2, pit=-16, arm=20, jaw=1, anger=1, sway=20, draw=[speed([(-.5, -.4, 2.6, .6), (-.2, -.4, 2.9, .5)])]), D(x=.24, z=-.1, pit=-8, arm=-24, anger=1, draw=[star((1.0, -.6, .55), .2, '#ffffff', 4, .3)]), D(x=.1, z=.35, pit=12, arm=-30, sway=-16, draw=[slash((.7, -.5, .9), .7, -130, -40, '#bff2ff', .1), slash((.7, -.5, .6), .6, -130, -40, '#bff2ff', .08)])])
sew = lambda t, k: D(arm=cyc(t, 10 * k), arm2=cyc(t, 12 * k, .3))
add('medic', floaty(1, .07, -5, arms=sew), lunge((1.75, -.5, 1.0), .34, .28, D(arm=14), D(arm=24), D(arm=2, draw=[speed([(1.4, -.5, .95, .5)])]), D(arm=-2)), [   # stitches a friend together
    D(arm=20, sz=.95, blink=.3), D(arm=70, sz=1.05, blink=1, draw=[plus((1.0, -.5, 2.2), .16, '#7dff9a')]), D(arm=30, jaw=.5, blink=1, draw=[slash((.9, -.6, 1.3), .9, 80, -60, AQUA, .06), plus((1.3, -.5, 2.0), .2, '#7dff9a'), plus((-.6, -.5, 2.0), .14, '#7dff9a')]), D(arm=64, blink=1, draw=[slash((.9, -.6, 1.3), .9, 80, -110, AQUA, .06), plus((1.45, -.5, 2.2), .16, '#7dff9a'), plus((-.75, -.5, 1.7), .18, '#7dff9a'), plus((.2, -.5, 2.45), .13, '#7dff9a')])])
beat = lambda t, k: D(arm=-6 + cyc(t, 26 * k), arm2=-14 + cyc(t, -26 * k), prop=cyc(2 * t, .5 * k))
ring_ = lambda f: waves((.9, -.5, .95), 30, f, 3, cols=(AQUA, MAG, LAMP))
add('drummer', floaty(1, .07, -3, arms=beat), [
    D(arm=40, arm2=30, anger=.6), D(x=-.08, arm=74, arm2=44, jaw=.3, pit=6, anger=1, sz=1.04), D(x=.08, arm=-12, arm2=-30, jaw=1, pit=-4, anger=1, prop=-1, sz=.96, draw=[ring_(.5)]), D(x=.1, arm=-6, arm2=-30, jaw=.9, pit=-4, anger=1, prop=.6, draw=[ring_(1)]), D(arm=14, arm2=0)], [   # drum roll
    D(arm=-14, arm2=50, jaw=.8, prop=-1, sz=.95, sx=1.03, draw=[ring_(.4), shock(.8, MAG)]), D(arm=70, arm2=-32, jaw=1, prop=1, z=.1, sz=1.05, draw=[ring_(.7), shock(1.15, MAG)]), D(arm=-14, arm2=50, jaw=.8, prop=-1, sz=.95, sx=1.03, draw=[ring_(.95), shock(1.5, MAG, w=.05)]), D(arm=70, arm2=-32, jaw=1, prop=1, z=.1, sz=1.05, draw=[ring_(1.1), shock(1.8, MAG, w=.04), star((-.7, -.5, 2.0), .16, LAMP, 4, .35)])])
reach_ = lambda t, k: D(arm=cyc(t, 16 * k), arm2=cyc(t, 16 * k, .4), fx2=t)
add('mirror', biped(1, .24, .2, .08, back=.4, shift=1.1, top=2.3, waddle=6, arms=reach_), lunge((1.5, -.5, 1.2), .42, .32, D(arm=-20, arm2=-20), D(arm=-40, arm2=-36), D(arm=20, arm2=24, feet=[(.3, .1), (-.2, 0)] * 2), D(arm=10, arm2=10)), [   # copies your priciest friend
    D(fx2=.2, sz=.96, blink=.5), D(turn=-70, fx2=.5, sx=.9, draw=[star((.4, -.9, 1.4), .4, AQUA, 4, .3)]), D(turn=-38, fx2=.8, jaw=1, sz=1.05, draw=[star((.4, -1.0, 1.4), .95, '#ffffff', 8, .45), star((.4, -1.1, 1.4), .6, AQUA, 8, .45, 20)]), D(fx2=1.1, jaw=.9, draw=[shock(1.1, AQUA), star((1.2, -.8, 2.3), .2, '#ffffff', 4, .3), star((-.7, -.8, 1.9), .16, '#ffffff', 4, .3), star((1.1, -.8, .6), .14, '#ffffff', 4, .3)])])
def net(c, r):
    def d():
        with Face(c):
            s = Skin(k=.01, vox=.028, emit=1)
            for a in range(8): q = a * .785; s.tube([(0, 0, 0), (math.cos(q) * r, math.sin(q) * r, 0)], .026, '#d6fbff')
            for w in (.45, .8): s.tube([(math.cos(a * .785) * r * w, math.sin(a * .785) * r * w, 0) for a in range(9)], .022, '#8ff0ff', n=1)
    return d
add('weaver', {**quad(1, .24, .26, .05, .45, (.5, 1.6), tail=.8), 'death': wisp(1.0, 1.1)}, [
    D(x=-.06, head=8, jaw=0, tail=8, anger=1), D(x=-.16, pit=10, head=10, bob=.06, tail=18, jaw=0, anger=1, sz=1.03), D(x=.08, pit=-6, head=-2, jaw=1, tail=-10, anger=1, draw=[net((1.25, -.5, 1.15), .22)]), D(x=.1, pit=-8, jaw=.8, tail=-14, anger=1, draw=[net((1.85, -.5, 1.1), .34), speed([(1.45, -.5, 1.1, .5)], '#8ff0ff')]), D(jaw=.2)], [   # big web
    D(pit=-6, bob=-.12, tail=12, sz=.94, sx=1.03, anger=1), D(pit=18, bob=.14, tail=24, head=6, anger=1, feet=[(.1, .4), (.1, .3), (0, 0), (0, 0)], draw=[net((.9, -.6, 1.9), .3)]), D(pit=-6, head=-4, jaw=1, anger=1, draw=[net((1.5, -.6, 1.3), .55)]), D(pit=-8, head=-6, jaw=.9, anger=1, draw=[net((2.0, -.6, 1.1), .85)])])
