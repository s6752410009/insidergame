"""The 6 bosses of ศึกปากซอย, modelled facing +X and mirrored like the enemies. The look is the phase: p1, p2, p3."""
def ph(L): return int(L[1]) if L[:1] == 'p' else 1
def bskin(k=.16, **m): return Skin(k=k, vox=.05, **{**dict(rough=.42, emit=.14), **m})
def flame(c, h, r, col, tip, lean=0, sk=None):
    s = sk or bskin(.08, emit=.9); s.tube([c, (c[0] - .1 + lean * .4, c[1], c[2] + h * .5), (c[0] + lean, c[1], c[2] + h)], [r, r * .7, .02], col); s.paint((c[0] + lean * .7, c[1], c[2] + h * .85), (r * 1.3, r * 1.3, h * .35), tip, w=.12)

# ---------------------------------------------------------------- เจ๊ตาชั่งหลอน: market auntie, half ghost and half scale
def b_scale(P, L):
    n = ph(L); c = ('#8a4dff', '#d62fff')[n - 1]; lo = ('#4f6bff', '#ff3f9a')[n - 1]; g = bskin(.22); m = bskin(.04, rough=.25, metal=.25, emit=.1); q = P.sway / 50
    with F((0, 0, 1.9 + P.bob), pit=P.pit):
        g.ell((0, 0, -.2), (1.25, 1.3, 1.3), c); g.ell((-.05, 0, .85), (.85, .95, .6), c)
        for i in range(9): a = i * .698 + .2; e = (math.cos(a) * 1.3 - q, math.sin(a) * 1.3, -1.72 + .1 * math.sin(a * 2 + P.fx2 * 6.283)); g.tube([(math.cos(a) * .9, math.sin(a) * .9, -.9), e], [.5, .26], c); g.paint(e, (.5, .5, .6), lo, w=.2)
        with F((1.22, -.16, -.16), yaw=-14, pit=8):                                                          # the dial in her apron
            m.disc((0, 0, 0), .78, .14, '#e9f3ff', rot=(0, 90, 0), rd=.06); m.ring((.12, 0, 0), .76, .09, MAG if n == 1 else LAMP, rot=(0, 90, 0))
            t = bskin(.02, emit=.2); t.vox = .034
            for i in range(9): a = math.radians(-40 + i * 32.5); t.tube([(.17, math.cos(a) * .52, math.sin(a) * .52), (.17, math.cos(a) * .64, math.sin(a) * .64)], .035, INDI)
            a = math.radians(90 + P.prop * 60 - (70 if n == 2 else 0)); t.tube([(.2, 0, 0), (.2, math.cos(a) * .52, math.sin(a) * .52)], [.07, .03], HOT); t.ell((.2, 0, 0), .11, HOT)
            if n == 2: t.tube([(.2, -.6, .4), (.2, -.36, .2), (.2, -.42, 0), (.2, -.2, -.2), (.2, -.3, -.5)], .03, INK, n=1)
        with F((.12 + P.hx, 0, 1.72 + P.hz), pit=P.head):                                                    # head, perm, hoops
            h = bskin(.12); hair = bskin(.1, rough=.6, emit=.08); skin = '#b9a2ff' if n == 1 else '#f3a0ff'
            h.ell((0, 0, 0), (.72, .76, .68), skin); h.ell((.2, 0, -.26), (.56, .66, .42), skin); dk = '#2b1a8a'
            for x, y, z, r in ((-.2, 0, .62, .5), (.12, -.36, .56, .32), (.12, .36, .56, .32), (-.3, -.56, .24, .36), (-.3, .56, .24, .36), (-.55, 0, .1, .42), (.3, 0, .64, .28)): hair.ell((x - q * .2, y, z), r, dk)
            if n == 1: hair.ell((-.22, 0, 1.14), .36, dk); hair.ring((-.22, 0, .9), .26, .07, MAG); m.tube([(-.22, -.55, 1.2), (-.22, .55, 1.0)], .045, AQUA)
            else:
                for i, (y, z) in enumerate(((-.5, 1.1), (-.2, 1.5), (.16, 1.55), (.5, 1.15), (0, 1.1))): hair.tube([(-.2, y * .6, .6), (-.4, y, z), (-.7 - q, y * 1.4, z + .3)], [.26, .16, .02], dk); hair.paint((-.65 - q, y * 1.4, z + .3), (.3, .3, .3), HOT, w=.1)
            for s in (-1, 1): m.ring((.02, s * .82, -.42 + .03 * math.sin(P.t * 6.28)), .17, .05, LAMP, rot=(70, 0, 0)); h.ell((.48, s * .46, -.2), (.16, .17, .1), MAG, op='paint')
            j = J(P, .35 if n == 1 else .8); l = bskin(.04, rough=.25); l.vox = .034; l.ell((.7, 0, -.34), (.14, .32, .11 + .16 * j), HOT); l.ell((.8, 0, -.34), (.12, .22, .03 + .15 * j), INK); fangs((.86, 0, -.27), .14, 3, .12, r=.05)
            geyes(P, (.55, .3, .04), .27, LAMP if n == 1 else HOT, mood=(14, 26)[n - 1], half=(.45, .4)[n - 1])
        tilt = P.arm * .62 + (0 if n == 1 else 12)
        with F((.1, 0, .98)):                                                                                # the beam is her arms
          with F(yaw=38):
            with F(pit=-tilt):
                g2 = bskin(.1); g2.tube([(-2.1, 0, .18), (-1.0, 0, .02), (0, 0, 0), (1.0, 0, .02), (2.1, 0, .18)], [.2, .26, .36, .26, .2], c); m.tube([(-2.2, -.02, .2), (-1.7, -.02, .14)], .24, LAMP); m.tube([(1.7, -.02, .14), (2.2, -.02, .2)], .24, LAMP)
                for s in (-1, 1): g2.ell((s * 2.3, 0, .22), (.27, .25, .25), skin)
                ends = [world((s * 2.3, 0, .1)) for s in (-1, 1)]
        for i, e in enumerate(ends):
            with Root():
                d = P.x * 0 + q * .3; z = e.z - 1.25; x = e.x - d
                for a in range(3): t = a * 2.094 + .5; m.tube([tuple(e), (x + math.cos(t) * .6, e.y + math.sin(t) * .6, z + .1)], .035, '#b9c8ff')
                m.ell((x, e.y, z + .12), (.72, .72, .42), '#8ea4ff' if n == 1 else LAMP, clip=((-1, -1, -1), (1, 1, 0))); m.ring((x, e.y, z + .1), .7, .06, '#d3dcff')
                if i == 0 and P.hold: k = bskin(.05, rough=.3, metal=.3); k.disc((x, e.y, z + .34), .4, .28, INDI, r2=.32, rd=.08); k.ring((x, e.y, z + .72), .15, .06, INDI, rot=(90, 0, 0)); k.ring((x, e.y, z + .2), .39, .05, MAG)
                if i == 1:
                    if n == 1: f = bskin(.1, emit=.3); f.ell((x, e.y, z + .36), (.3, .3, .34), AQUA); f.tube([(x, e.y, z + .5), (x - .1, e.y, z + .86), (x - .3, e.y, z + .84)], [.2, .1, .02], AQUA); [orb((x + .22, e.y - .2 + .1 * s - .06, z + .42), (.05, .06, .08), INK, sub=2) for s in (-1, 1)]
                    else: [coin((x - .3 + .2 * a, e.y - .2 + .1 * (a % 2), z + .3 + .16 * (a % 3)), 20 * a, 1.1)() for a in range(5)]

# ---------------------------------------------------------------- พญาเลนคลอง: the lord of the canal mud
def b_mud(P, L):
    n = ph(L); c = ('#5a4bd8', '#3d62e8', '#8a3fd8')[n - 1]; lt = ('#39c7d8', '#35e0ff', '#ff4fb4')[n - 1]; g = bskin(.3, rough=.16, emit=.12); w = P.sway / 60; j = J(P, (.35, .5, 1.1)[n - 1])
    for i in range(10):                                                                                      # pool of sludge
        a = i * .628; r = 1.75 + .2 * (i % 3) + .08 * math.sin(a * 2 + P.fx2 * 6.283); g.ell((math.cos(a) * r - .2, math.sin(a) * r * .8, .14), (.55, .5, .26), c)
    with F((0, 0, P.bob), pit=0):
        g.ell((-.2, 0, .6), (1.75, 1.45, .8), c)
        with F((-.3, 0, .8), pit=P.pit):
            g.tube([(0, 0, 0), (-.15, 0, 1.1), (.15 + P.hx, 0, 2.2 + P.hz)], [1.25, 1.15, 1.15], c)
            for i, (x, y, z, r) in enumerate(((-.9, -.75, 1.0, .36), (-.7, -.8, 1.9, .28), (.1, -1.1, .9, .3), (-1.1, .3, 1.6, .34), (-.4, -1.1, 1.4, .22))): g.ell((x, y, z), r, lt if i % 2 else c, k=.12)
            for i, (a, z) in enumerate(((-60, 1.5), (-25, 1.1), (30, 1.5), (-95, 1.2))): t = math.radians(a); p = (math.cos(t) * 1.12, math.sin(t) * 1.12, z); g.tube([p, (p[0] * 1.06, p[1] * 1.06, z - .5 - .16 * (i % 2))], [.2, .13], lt)     # drips
            with F((.3 + P.hx, 0, 2.5 + P.hz), pit=P.head):
                g.ell((.1, 0, .05), (1.2, 1.2, .95), c); g.ell((.55, 0, -.3 - .1 * j), (.95, 1.15, .5 + .1 * j), c); g.ell((.55, 0, .12), (.9, 1.08, .36), lt, k=.2)
                g.ell((1.36, 0, -.28 - .16 * j), (.8, .88, .1 + .36 * j), '#34105e', op='sub', k=.06); orb((1.05, 0, -.4 - .4 * j), (.5, .5, .1 + .05 * j), '#ff4f9c', rough=.2)
                if n == 3: orb((.75, 0, -.28 - .16 * j), (.2, .5, .34 * j), '#ffb01e', emit=1)
                for k in range(5 if n < 3 else 7): y = (-.6 + 1.2 * k / ((5 if n < 3 else 7) - 1)); x = 1.42 - .45 * y * y; t = Skin(k=.01, vox=.034, rough=.25); t.cone((x, y, -.2 + .1 * j), (x + .05, y, -.46 - .06 * n + .05 * j), .12, '#eef5ff', tip=.01); t.cone((x - .05, y * .9, -.42 - .46 * j), (x, y * .9, -.2 - .4 * j), .11, '#eef5ff', tip=.01)
                for s in (-1, 1):                                                                            # whiskers and fins
                    g.tube([(1.1, s * .95, .0), (1.5, s * 1.35, .25 + w), (1.55, s * 1.75, -.35 - w), (1.35, s * 1.9, -.8)], [.15, .1, .07, .03], lt, k=.06, n=7)
                    f = bskin(.05, emit=.3); [f.tube([(-.2, s * 1.0, .2), (-.5 - .2 * k, s * (1.5 + .15 * n - .12 * k), .6 - .42 * k + P.wing / 90)], [.2, .05], lt) for k in range(3)]
                    with F((.55, s * .52, .78)): g.tube([(0, 0, -.3), (0, 0, .05)], [.42, .38], c, k=.1)
                geyes(P, (.72, .52, .92), .36, (LAMP, AQUA, HOT)[n - 1], yaw=18, mood=(12, 18, 28)[n - 1], half=(.55, .5, .35)[n - 1])
                k = bskin(.04, rough=.5, emit=.06); k.ring((-.15, 0, 1.16), .52, .2, INK, rot=(8, -10, 0)); k.ring((-.15, 0, 1.2), .52, .08, '#5a66c8', rot=(8, -10, 0))                                     # old tyre for a crown
                for i, (x, y) in enumerate(((.25, -.35), (.36, .2), (-.2, -.55), (-.55, -.1), (-.2, .5))): h = .55 + .16 * (i % 2) + .12 * n; k.tube([(x, y, 1.2), (x * 1.2 - w, y * 1.2, 1.2 + h)], [.1, .03], (AQUA, MAG, LAMP)[i % 3]); orb((x * 1.2 - w, y * 1.2, 1.24 + h), (.13, .13, .15), (AQUA, MAG, LAMP)[i % 3], emit=.6, sub=3)
        for s, a in ((-1, P.arm), (1, P.arm2)):
            with F((.2, s * 1.35, 1.6), pit=a):
                h = bskin(.14, rough=.16); h.tube([(0, 0, 0), (.5, s * .45, -.5), (1.15, s * .3, -.75)], [.5, .36, .34], c, n=6); h.ell((1.4, s * .25, -.8), (.42, .42, .34), c)
                for e in (-1, 0, 1): h.tube([(1.6, s * .25 + e * .24, -.8), (1.95, s * .25 + e * .34, -1.05)], [.15, .06], lt, k=.05)
        if n >= 2:
            v = bskin(.14, rough=.08, emit=.35, glass=.35)
            for i in range(9): a = math.radians(-150 + i * 37); r = 2.05; h = .5 + .25 * math.sin(i * 2.1 + P.fx2 * 6.283); v.tube([(math.cos(a) * r - .2, math.sin(a) * r * .8, .1), (math.cos(a) * r * 1.03 - .2, math.sin(a) * r * .82, h), (math.cos(a) * r * .9 - .2, math.sin(a) * r * .74, h + .3)], [.34, .24, .06], '#35d8ff')

# ---------------------------------------------------------------- เจ้าแม่สายไฟ: the lady of tangled wires
def b_cable(P, L):
    n = ph(L); c = ('#3a2fb8', '#7a1fd0')[n - 1]; hot = (AQUA, LAMP)[n - 1]; g = bskin(.16, rough=.4); w = bskin(.04, rough=.35, emit=.12); w.vox = .04; gl = bskin(.02, emit=1.1); gl.vox = .036; q = P.sway / 45
    def wire(pts, r, col, lit=False):
        w.tube(pts, r, col, n=7)
        if lit: gl.tube([tuple(v - .06 * (i == 1) for i, v in enumerate(p)) for p in pts], [v * .55 for v in r] if hasattr(r, '__len__') else r * .55, hot, n=7)
    with F((0, 0, 2.3 + P.bob), pit=P.pit):
        g.tube([(0, 0, .6), (0, 0, -.3)], [.62, .42], c); g.ell((.05, 0, .75), (.66, .8, .5), c)
        for i in range(12):                                                                                  # skirt of cables
            a = i * .5236; r = 1.15 + .3 * (i % 3) / 2; s = math.sin(i * 1.7 + P.fx2 * 6.283) * .12; col = (VIO, '#2f57ff', MAG, INDI)[i % 4]
            wire([(math.cos(a) * .3, math.sin(a) * .3, -.1), (math.cos(a) * .85 - q * .4, math.sin(a) * .8, -.7), (math.cos(a) * r - q + s, math.sin(a) * r * .9, -1.6), (math.cos(a) * (r + .35) - q + s, math.sin(a) * (r + .3), -2.12)], [.17, .16, .14, .11], col, i % 4 == 2)
            if i % 2 == 0: p = (math.cos(a) * (r + .42) - q + s, math.sin(a) * (r + .36), -2.14); w.ell(p, (.2, .18, .16), '#dfe8ff')
        for z in (.1, .28, .46): w.ring((0, 0, z), .56 + .1 * z, .07, (MAG, hot, MAG)[int(z * 5) % 3])
        for s, a in ((-1, P.arm), (1, P.arm2)):                                                              # arms end in plugs
            with F((.08, s * .78, .82), pit=a):
                wire([(0, 0, 0), (.35, s * .5, -.35), (.95, s * .42, -.3), (1.35, s * .2, .1)], [.22, .17, .15, .14], VIO, n == 2); w.box((1.5, s * .12, .28), (.2, .2, .2), '#dfe8ff', rot=(0, 45, 0), r=.07)
                for e in (-1, 1): gl.tube([(1.6, s * .12 + e * .09, .4), (1.78, s * .12 + e * .09, .58)], .04, hot)
                if P.fx > .1: star((1.85, s * .12, .7), .3 * P.fx, hot, 7, .4, 30 * P.fx, 1.2)()
        with F((.16 + P.hx, 0, 1.86 + P.hz), pit=P.head, zoom=1.22):
            f = '#b7a6ff' if n == 1 else '#ffd0f4'; g.tube([(-.1, 0, -.7), (0, 0, -.3)], [.26, .3], c); h = bskin(.1); h.ell((0, 0, 0), (.6, .64, .7), f); h.ell((.16, 0, -.28), (.42, .48, .4), f)
            for i in range(11):                                                                              # hair that plugs itself in
                a = math.radians(-100 + i * 20); up = (.35, .95)[n - 1] * (1 + .3 * (i % 2)); y = math.sin(a); s = .12 * math.sin(i * 2 + P.fx2 * 6.283)
                wire([(-.1, y * .5, .35 + .25 * math.cos(a)), (-.4 - q * .3, y * 1.0, .6 + up * .6 * (1 if n == 2 else .6) + s), (-.75 - q * .7, y * (2.0 + .3 * (n - 1)), .2 + up * (1.2 if n == 2 else -.2) + s), (-.95 - q, y * (2.2 + .5 * (n - 1)), (-.75 if n == 1 else 1.15) + s + .3 * (i % 2))], [.17, .15, .13, .1], (INDI, VIO, '#2f57ff', MAG)[i % 4], i % 3 == 0)
            t = bskin(.04, rough=.3, metal=.2); t.box((-.06, 0, .98), (.42, .46, .34), '#6f86ff', r=.1); t.box((-.06, 0, .98), (.46, .5, .09), MAG, r=.04)                                                       # transformer hat
            for y in (-.28, 0, .28): t.tube([(-.06, y, 1.28), (-.06, y, 1.6)], [.1, .07], '#dfe8ff'); [t.ring((-.06, y, z), .1, .05, '#dfe8ff') for z in (1.36, 1.48)]; orb((-.06, y, 1.68), (.11, .11, .11), hot, emit=1.1, sub=3)
            gl.tube([(.42, -.1, 1.1), (.44, .04, 1.0), (.42, -.06, .96), (.42, .08, .82)], .045, hot, n=1)
            m = bskin(.03, rough=.3); m.vox = .032; j = J(P, (.25, .8)[n - 1]); m.ell((.5, 0, -.4), (.12, .3, .05 + .14 * j), INK); fangs((.61, 0, -.35), .17, 4, .1, r=.045)
            geyes(P, (.46, .25, .02), .23, hot, mood=(10, 24)[n - 1], half=(.5, .45)[n - 1])
        if n == 2:
            for i in range(5): a = i * 1.257 + P.fx2 * 2; star((math.cos(a) * 1.5, -.9, .3 + math.sin(a) * 1.6), .16, LAMP, 4, .3, 40 * i, 1.2)()

# ---------------------------------------------------------------- หัวรถจักรวิญญาณ: the ghost engine
def b_loco(P, L):
    n = ph(L); c = ('#8a35f0', '#6a2be0', '#b01fc8')[n - 1]; lit = (AQUA, '#ff9a1f', HOT)[n - 1]; m = bskin(.05, rough=.26, metal=.2, emit=.1); d = bskin(.05, rough=.35, emit=.06); g = bskin(.12, emit=.3)
    with F((0, 0, P.bob + (.28 if n == 3 else 0)), pit=P.pit + (9 if n == 3 else 0)):
        for i, x in enumerate((1.25, .2, -.85, -1.9)):
            for s in (-1, 1):
                if n == 3 and i == 1 and s < 0: continue
                R = .62 if i else .44
                with F((x, s * .92, R + (.0 if i else 0)), pit=-360 * P.spin):
                    d.disc((0, 0, 0), R, .12, INK, rot=(90, 0, 0)); m.ring((0, s * .1, 0), R * .86, .07, lit if n > 1 else '#8ea4ff', rot=(90, 0, 0)); m.disc((0, s * .12, 0), .16, .08, LAMP, rot=(90, 0, 0))
                    for a in range(4): t = a * .785; m.tube([(math.cos(t) * R * .8, s * .08, math.sin(t) * R * .8), (-math.cos(t) * R * .8, s * .08, -math.sin(t) * R * .8)], .05, '#8ea4ff')
        a = math.radians(-360 * P.spin)
        for s in (-1, 1): m.tube([(.2 + math.cos(a) * .3, s * 1.12, .62 + math.sin(a) * .3), (-1.9 + math.cos(a) * .3, s * 1.12, .62 + math.sin(a) * .3)], .09, MAG)
        m.box((-.4, 0, 1.12), (2.1, .86, .16), INDI, r=.06)
        m.disc((.3, 0, 2.12), .98, 1.4, c, rot=(0, 90, 0), rd=.14)                                           # boiler
        for x in (-.75, 0, .75): m.ring((x, 0, 2.12), .98, .07, (MAG, lit, lit)[n - 1], rot=(0, 90, 0))
        m.disc((1.72, 0, 2.12), .86, .1, '#6f7dff', rot=(0, 90, 0)); m.ring((1.78, 0, 2.12), .84, .09, '#c9d4ff', rot=(0, 90, 0))
        m.box((-1.85, 0, 2.35), (.72, .98, 1.3), c, r=.12); m.box((-1.85, 0, 3.72), (.95, 1.15, .13), MAG, r=.1)  # cab
        for s in (-1, 1):
            d.box((-1.85, s * .98, 2.9), (.42, .06, .4), INK, r=.08)
            with F((-1.8, s * .98, 2.84)): p = bskin(.06, emit=.5); p.ell((0, 0, 0), (.24, .1, .28), AQUA); [orb((.06 + .12 * e, s * .11, .05), (.045, .04, .07), INK, sub=2) for e in (-1, 1)]                # a passenger looks out
        m.tube([(.75, 0, 2.95), (.75, 0, 3.55)], [.24, .24], c); m.disc((.75, 0, 3.8), .28, .28, '#6f7dff', r2=.5, rd=.08); m.ring((.75, 0, 4.06), .46, .08, MAG); m.ell((-.2, 0, 3.1), (.32, .32, .3), LAMP)
        v = P.sway / 40; sm = bskin(.16, emit=.45, glass=.5, rough=.9)
        for x, z, r in ((.65, 4.35, .36), (.3 - v, 4.78, .5), (-.3 - v * 2, 5.12, .42), (-.9 - v * 3, 5.22, .26)): sm.ell((x, 0, z + .05 * math.sin(P.fx2 * 6.283 + x)), (r * 1.1, r * .9, r), ('#b79cff', '#ff6470', '#ff8ad0')[n - 1])
        j = J(P, (.35, .7, 1)[n - 1])                                                                        # the whole front is a furnace mouth, the eyes are headlamps on the boiler
        orb((1.86, 0, 2.1), (.1, .76, .42 + .36 * j), '#1a0838', sub=4); orb((1.9, 0, 1.98), (.1, .6, .2 + .28 * j), (VIO, '#ff7a1f', HOT)[n - 1], emit=.9); orb((1.94, 0, 1.86), (.1, .36, .1 + .18 * j), ('#37c8ff', LAMP, LAMP)[n - 1], emit=1.1)
        for k in range(6): y = -.6 + .24 * k; e = (1 - (y / .78) ** 2) ** .5; hh = (.42 + .36 * j) * e; t = Skin(k=.01, vox=.034, rough=.25); t.cone((1.98, y, 2.1 + hh), (2.02, y * .95, 2.1 + hh - .34), .13, '#eef5ff', tip=.01); t.cone((1.98, y * .9, 2.1 - hh), (2.02, y * .85, 2.1 - hh + .28), .115, '#eef5ff', tip=.01)
        with F((1.5, 0, 3.2), pit=P.head):
            for s in (-1, 1): m.disc((-.16, s * .56, .0), .36, .2, '#6f7dff', rot=(0, 90, 0)); m.tube([(-.2, s * .5, -.5), (-.16, s * .56, -.2)], .13, '#6f7dff'); m.ring((.06, s * .56, 0), .35, .07, MAG, rot=(0, 90, 0))
            geyes(P, (.08, .56, 0), .3, (AQUA, LAMP, HOT)[n - 1], yaw=4, mood=(16, 22, 30)[n - 1], half=(.5, .42, .3)[n - 1], tall=.95)
        for i in range(7): y = -.78 + .26 * i; d.tube([(1.9, y * .85, 1.15), (2.42 - .35 * abs(y), y * 1.15, .22)], [.1, .07], (LAMP, MAG)[i % 2])                     # cow-catcher, like a bottom jaw
        d.tube([(1.95, -.8, 1.15), (1.95, .8, 1.15)], .12, MAG)
        if n >= 2:
            k = bskin(.02, emit=1.1); k.vox = .036
            for pts in (((.5, -.98, 2.4), (.7, -1.0, 2.2), (.5, -1.0, 2.05), (.68, -.97, 1.8)), ((-.4, -.9, 2.6), (-.28, -1.0, 2.35), (-.46, -1.0, 2.1))): k.tube(list(pts), .05, lit, n=1)
            for x, s in ((.9, -1), (-.2, -1)) if P.fx > .1 else (): sm.tube([(x, s * 1.0, 2.5), (x + .1, s * 1.5, 2.7 + .1 * P.fx), (x + .1, s * (1.8 + .5 * P.fx), 3.0)], [.1, .22 + .1 * P.fx, .3 + .2 * P.fx], '#e9f3ff')
        if n == 3:
            for i, (x, z, h) in enumerate(((-.9, 3.0, .9), (-.3, 3.05, .7), (-2.3, 3.85, .9), (-1.6, 3.85, .7), (.1, 3.1, .5))): flame((x, 0, z), h * (1 + .15 * math.sin(i * 2 + P.fx2 * 6.28)), .26, HOT, LAMP, -.35)

# ---------------------------------------------------------------- ผู้จัดการห้างร้าง: the manager of the dead mall
def b_manager(P, L):
    n = ph(L); c = ('#2f4ae0', '#6a22d8')[n - 1]; f = ('#bfe6ff', '#e0b8ff')[n - 1]; g = bskin(.14); w = bskin(.05, rough=.4); q = P.sway / 50
    with F((0, 0, 2.5 + P.bob), pit=P.pit):
        g.tube([(0, 0, .75), (0, 0, -.1)], [.8, .56], c); g.box((-.02, 0, .86), (.5, 1.06, .4), c, r=.3)     # big shoulder pads
        for i in range(6):                                                                                   # lower half: an escalator that goes nowhere
            s = 1.06 - .04 * i; w.box((.1 - .18 * i - q * .06 * i, 0, -.42 - .33 * i), (.56 + .07 * i, .66 + .09 * i, .16), ('#7f93ff', '#5a6cf0')[i % 2], r=.05); w.box((.1 - .18 * i + .56 + .07 * i - q * .06 * i, 0, -.34 - .33 * i), (.05, .64 + .09 * i, .05), LAMP if n == 1 else HOT, r=.02)
        for s in (-1, 1): w.tube([(.3, s * .72, -.15), (-.3, s * 1.05, -1.2), (-.75 - q * .3, s * 1.2, -2.2)], [.12, .13, .14], INK if n == 1 else MAG, n=6)
        w.box((.5, 0, .72), (.1, .26, .44), W, rot=(0, -8, 0), r=.06)                                         # shirt, tie, badge
        for s in (-1, 1): g.tube([(.36, s * .42, 1.16), (.62, s * .22, .6), (.56, s * .04, .1)], [.17, .15, .08], mix(c, INK, .35), k=.04)
        tl = .6 + (.35 if n == 2 else 0); w.ell((.66, 0, 1.02), (.12, .12, .1), MAG); w.tube([(.68, 0, .95), (.74 + q * .3, 0, .95 - tl * .6), (.7 + q * .9, -.04, .95 - tl)], [.07, .13, .1], MAG)
        w.box((.6, -.52, .68), (.05, .2, .11), LAMP, rot=(0, -8, -14), r=.03); [orb((.66, -.6 + .08 * i, .68), (.02, .03, .02), INK, sub=2) for i in range(3)]
        for s, a in ((-1, P.arm - 26), (1, P.arm2 + 30)):
            with F((.02, s * 1.0, .95), pit=a):
                g.tube([(0, 0, 0), (.16, s * .4, -.62), (.82, s * .16, -.62)], [.34, .25, .22], c, n=6); w.ring((.84, s * .15, -.62), .19, .07, W, rot=(0, 80, 0)); w.ell((1.04, s * .12, -.6), (.22, .2, .2), f)
                for e in range(4): w.tube([(1.12, s * .12 + (e - 1.5) * .1, -.56), (1.36, s * .12 + (e - 1.5) * .13, -.5 + .06 * e), (1.5, s * .12 + (e - 1.5) * .13, -.62 + .06 * e)], [.08, .07, .05], f, k=.02)
                if s > 0 and P.hold:                                                                         # megaphone
                    h = bskin(.03, rough=.3); h.tube([(1.1, .12, -.36), (1.36, .12, -.2), (1.9, .12, .08)], [.12, .16, .42], HOT, n=1); h.ell((1.98, .12, .12), (.1, .36, .36), INK, rot=(0, 28, 0)); h.ring((1.93, .12, .1), .4, .06, W, rot=(0, 118, 0))
        if n == 2:                                                                                           # mannequin arms burst through the suit
            for s in (-1, 1):
                with F((-.1, s * .9, .5), pit=(P.arm2 if s < 0 else P.arm) * .7 + 30): w.tube([(0, 0, 0), (-.1, s * .7, .5), (.5, s * .95, 1.0)], [.17, .14, .12], '#f3f6ff', n=6); w.ell((-.1, s * .7, .5), .18, '#8ea4ff'); w.ell((.6, s * .97, 1.1), (.16, .14, .18), '#f3f6ff'); [w.tube([(.62, s * .97 + e * .1, 1.2), (.72, s * .97 + e * .16, 1.48)], [.06, .04], '#f3f6ff', k=.02) for e in (-1, 0, 1)]
        with F((.16 + P.hx, 0, 1.88 + P.hz), pit=P.head):
            g.tube([(-.1, 0, -.55), (0, 0, -.2)], [.28, .3], f); h = bskin(.1); h.ell((0, 0, .04), (.6, .6, .74), f); h.ell((.14, 0, -.36), (.46, .46, .36), f); h.ell((.62, 0, -.1), (.13, .1, .16), f, k=.06)
            k = bskin(.08, rough=.3, emit=.04)                                                               # slick comb-over
            k.ell((-.18, 0, .5), (.56, .62, .36), '#1d1470')
            for i in range(4): k.tube([(-.2, .55 - .1 * i, .62), (.1 + .06 * i, .1, .86 - .03 * i), (.2 + .05 * i, -.5 + .06 * i, .56 - .05 * i)] if n == 1 else [(-.1, .4 - .28 * i, .6), (-.1 - .1 * i, .6 - .42 * i, 1.1), (.1 - q, .8 - .56 * i, 1.4)], [.14, .13, .05 if n == 1 else .02], '#1d1470')
            for s in (-1, 1): w.ell((.52, s * .16, -.24), (.06, .2, .06), '#1d1470', rot=(s * 14, 0, 0))     # moustache
            j = J(P, (.15, .9)[n - 1]); w.ell((.54, 0, -.46), (.1, .26, .05 + .16 * j), INK); fangs((.62, 0, -.38), .16, 4, .1, r=.045)
            r = Skin(k=.02, vox=.034, rough=.7, emit=.15); l = .5 + .35 * (n - 1) + .7 * P.fx                 # receipt for a tongue
            pts = [(.56, 0, -.5), (.74, 0, -.62 - .2 * l), (.72 + q, 0, -.6 - l), (.82 + q, 0, -.7 - 1.5 * l)]
            sheet_pts = spline(pts, [0] * 4, 5)[0]
            for a, b in zip(sheet_pts, sheet_pts[1:]): mid = (a + b) / 2; d = b - a; r.box(tuple(mid), (np.linalg.norm(d) / 2 + .03, .15, .022), W, rot=(0, math.degrees(math.atan2(d[2], d[0])), 0), r=.018)
            for i in range(2, len(sheet_pts) - 1, 2): p = sheet_pts[i]; r.ell((p[0] + .03, 0, p[2]), (.06, .1, .03), '#7a5cff', op='paint', w=.012)
            geyes(P, (.48, .26, .1), .24, (LAMP, MAG)[n - 1], mood=(12, 26)[n - 1], half=(.42, .42)[n - 1])
            w.ring((.6, -.26, .1), .27, .04, LAMP, rot=(0, 84, -18))                                          # monocle

# ---------------------------------------------------------------- เจ้ากรมราตรี: the minister of night
def b_night(P, L):
    n = ph(L); c = ('#5a3cf5', '#6a30ee', '#5524cc')[n - 1]; rim = ('#5fd0ff', MAG, '#ff9a1f')[n - 1]; g = bskin(.2, rough=.5); m = bskin(.05, rough=.25, metal=.25, emit=.15); q = P.sway / 45; o = P.wing / 60 + (0, .35, .6)[n - 1]
    with F((0, 0, 2.6 + P.bob), pit=P.pit):
        g.tube([(0, 0, 1.0), (-.1, 0, 0), (-.28, 0, -1.2)], [.8, 1.0, 1.3], c)
        for i in range(11):
            a = i * .571 + .1; e = (math.cos(a) * 1.65 - .35 - q, math.sin(a) * 1.55, -2.4 + .14 * math.sin(a * 2 + P.fx2 * 6.283)); g.tube([(math.cos(a) * 1.1 - .28, math.sin(a) * 1.05, -1.5), e], [.5, .2], c); g.paint(e, (.5, .5, .5), rim, w=.2)
        for s in (-1, 1):                                                                                    # cloak opens like wings
            with F((-.1, s * .72, 1.15), yaw=s * 18, roll=s * (-30 + 62 * o)):
                cl = bskin(.12, rough=.5); cl.tube([(0, 0, 0), (.1, s * .9, -.1), (.1, s * 1.7, .12)], [.36, .26, .1], c)
                for i in range(4): e = (.0 - .1 * i - q * .3, s * (1.75 - .42 * i), -1.15 - .42 * i); cl.tube([(.05, s * (1.45 - .4 * i), .02), ((.05 + e[0]) / 2, (s * (1.45 - .4 * i) + e[1]) / 2, e[2] / 2), e], [.24, .34, .08], (c, mix(c, rim, .35))[i % 2]); cl.paint(e, (.4, .4, .4), rim, w=.15)
                for i in range(3):                                                                           # three flavours sewn into the lining; from phase 2 they are eyes
                    p = (.3, s * (1.35 - .42 * i), -.5 - .28 * i); col = (HOT, AQUA, LAMP)[i]
                    if n == 1: star(p, .17, col, 4, .35, 0, 1)()
                    else: orb(p, (.12, .23, .17), INK, sub=3); orb((p[0] + .07, p[1], p[2]), (.09, .16, .11 * (1 - .9 * P.blink)), col, emit=1, sub=3); orb((p[0] + .14, p[1], p[2]), (.04, .04, .08), INK, sub=2)
        if n == 3:                                                                                           # the hole in its chest
            with F((.78, -.1, .1), yaw=-12): v = 1 + .25 * P.fx; orb((0, 0, 0), (.16, .72 * v, .72 * v), '#07031f', rough=.9); k = bskin(.02, emit=1.1); k.vox = .036; k.ring((.08, 0, 0), .74 * v, .08, '#ff9a1f', rot=(0, 90, 0)); [k.tube([(.2, x, z) for x, _, z in spiral((0, 0), .62 * v, .1, a0 - P.fx2 * 360, a0 + 250 - P.fx2 * 360, 8)], taper(.06, .02, 8), col) for a0, col in ((0, MAG), (120, AQUA), (240, LAMP))]
        else:
            for i, z in enumerate((.5, .05, -.4)): orb((1.0 - .02 * i + (.0 if i else -.08), -.12, z), (.09, .12, .12), (HOT, AQUA, LAMP)[i], emit=.8, sub=3)
            m.tube([(.62, -.62, .95), (.98, -.1, .72), (.62, .5, .95)], .06, LAMP)
        for s, a in ((-1, P.arm - 24), (1, P.arm2 + 24)):
            with F((.2, s * .85, .9), pit=a):
                g2 = bskin(.1); g2.tube([(0, 0, 0), (.45, s * .4, -.5), (1.05, s * .2, -.35)], [.36, .3, .36], c, n=6); g2.paint((1.15, s * .18, -.32), (.2, .4, .4), rim); h = bskin(.05, rough=.3); h.ell((1.3, s * .15, -.28), (.24, .2, .2), '#9fb4ff')
                for e in range(4): h.tube([(1.42, s * .15 + (e - 1.5) * .11, -.24), (1.7, s * .15 + (e - 1.5) * .16, -.1 + .05 * e), (1.88, s * .15 + (e - 1.5) * .16, -.3 + .05 * e)], [.085, .07, .03], '#9fb4ff', k=.02)
        with F((.14 + P.hx, 0, 1.9 + P.hz), pit=P.head):
            cr = bskin(.06, rough=.4)                                                                        # tall collar
            for i in range(7): a = math.radians(70 + i * 36.7); cr.tube([(math.cos(a) * .5, math.sin(a) * .6, -.62), (math.cos(a) * .86 - .1, math.sin(a) * 1.0, .12 + .25 * (i % 2 == 0))], [.26, .07], c if i % 2 else rim)
            h = bskin(.12, rough=.6, emit=.05); h.ell((0, 0, 0), (.62, .62, .66), '#1b0f58'); h.ell((.12, 0, -.3), (.48, .48, .36), '#1b0f58')
            geyes(P, (.48, .28, .06), .29, (AQUA, LAMP, HOT)[n - 1], mood=(10, 18, 30)[n - 1], half=(.5, .5, .4)[n - 1], sock='#0b0430')
            j = J(P, (.2, .5, 1)[n - 1]); k = bskin(.02, emit=1); k.vox = .032
            k.tube([(.56 - .1 * abs(v) * 2, v * .34, -.36 + .16 * abs(v) * 2 - .06 * j * (1 - 2 * abs(v)) + .05 * (i % 2)) for i, v in enumerate((-.5, -.33, -.17, 0, .17, .33, .5))], .035 + .03 * j, (AQUA, LAMP, HOT)[n - 1], n=1)      # zigzag grin of light
            if n < 3:                                                                                        # official's hat: brim, tall crown, owl-like tufts
                m2 = bskin(.06, rough=.4); m2.disc((-.06, 0, .5), .86, .07, c, rot=(0, 6, 0), rd=.05); m2.ring((-.06, 0, .5), .84, .06, rim, rot=(0, 6, 0)); m2.disc((-.14, 0, .95), .56, .45, c, r2=.66, rd=.12); m2.ring((-.08, 0, .68), .57, .08, LAMP)
                for s in (-1, 1): m2.tube([(-.14, s * .5, 1.3), (-.16, s * .74, 1.62), (-.3, s * .72, 1.95)], [.2, .13, .02], rim)
                star((.56, -.12, .92), .24, LAMP if n == 1 else HOT, 4, .35, 0, 1)()
            else:
                for i, (y, hh) in enumerate(((-.46, .8), (-.22, 1.15), (.04, 1.4), (.28, 1.1), (.5, .75))): flame((-.1, y, .42), hh * (1 + .14 * math.sin(i * 2 + P.fx2 * 6.283)), .3, MAG, LAMP, -.35 - q)
                for s in (-1, 1): m.tube([(-.1, s * .5, .4), (-.1, s * .95, .7), (.1, s * 1.05, 1.25)], [.2, .14, .02], rim)

BOSSFN = {'scale': (b_scale, (3.1, 3.1, .7, 6.0), 2), 'mud': (b_mud, (2.9, 2.9, 1.2, 6.0), 3), 'cable': (b_cable, (3.3, 3.1, .9, 7.4), 2), 'loco': (b_loco, (3.4, 3.2, .9, 6.0), 3), 'manager': (b_manager, (2.4, 2.9, .9, 5.9), 2), 'night': (b_night, (3.2, 3.2, .9, 6.9), 3)}
UNITS.update({k: v[:2] for k, v in BOSSFN.items()}); LEFT |= set(BOSSFN)

# ================================================================ animation
# every move has 5 frames: 0-2 telegraph (2 holds and shakes while the engine's `cast` runs), 3-4 release.
# `stun` = thrown off balance, `phase` = the change, played with the look of the NEW phase. Only the last phase has `death`.
BMOVES = {'scale': (('weigh',), ('weigh', 'shortchange')), 'mud': (('dive',), ('dive', 'tidecall'), ('swallow', 'dive')), 'cable': (('live',), ('overload', 'live', 'spawn')),
          'loco': (('express',), ('steamvent', 'express'), ('passengers', 'express')), 'manager': (('escalate', 'surge'), ('lockdown', 'escalate', 'mannequin')), 'night': (('cloak', 'nightfall'), ('army', 'nightfall', 'cloak'), ('abyss', 'cloak', 'nightfall'))}
def bwisp(h=2.2):
    ring = lambda z, r, q, n=6: [(math.cos(i * 6.283 / n + z) * r, -.5 + .2 * (i % 2), z + .5 * math.sin(i * 2.1), q * (1 + .3 * (i % 2))) for i in range(n)]
    return [D(x=-.2, z=.1, lean=9, head=12, jaw=1, blink=1, sz=1.07, sx=.95, sway=-16, draw=[burst((.6, -1.4, 2.6), .9)]), D(x=-.3, lean=-7, ko=1, jaw=1, sz=.93, sx=1.06, sway=20, draw=[burst((-.8, -1.4, 1.8), .8, 20), burst((1.0, -1.4, 3.4), .6, 5)]),
            D(x=-.3, lean=6, ko=1, jaw=.9, sz=.74, sx=.8, z=.3, sway=-16, draw=[puffs(ring(.6, 1.5, .5), SOUL, .5), burst((.3, -1.5, 2.2), 1.0, 12)]), D(x=-.25, z=1.3, ko=1, jaw=.9, sz=.42, sx=.4, sway=20, draw=[puffs(ring(1.0, 1.3, .46), SOUL, .5), puffs(ring(2.2, .9, .34, 4), '#ff9ae0', .5)]),
            D(x=-.2, z=2.9, ko=1, sz=.17, sx=.16, draw=[puffs([(-.3, -.5, 2.4, .36), (.3, -.5, 1.9, .28), (-.1, -.5, 1.3, .2)], SOUL, .6)] + [star((math.cos(a) * 1.5, -.8, 2.4 + math.sin(a) * 1.2), .2, (LAMP, '#ffffff', AQUA)[i % 3], 4, .3) for i, a in enumerate((.3, 1.5, 2.7, 3.9, 5.2))])]
def big(a=1, fwd=-3, arms=None, hover=.05):
    arms = arms or (lambda t, k: {})
    return dict(idle=loop(lambda t: {**D(z=hover * (1 + math.sin(6.283 * t)), sz=1 + cyc(t, .014), sx=1 - cyc(t, .01), head=cyc(t, 3, -.12), sway=cyc(t, 9, .3), fx2=t, t=t), **arms(t, .5)}, 4),
        walk=loop(lambda t: {**D(z=hover * (1 + math.sin(6.283 * t)) * 1.6, pit=fwd + cyc(t, 2, .2), lean=cyc(t, 3.5 * a, .1), head=-fwd * .5 + cyc(t, 3, .4), sway=8 + cyc(t, 12, .4), sz=1 + cyc(2 * t, .02, .1), sx=1 - cyc(2 * t, .014, .1), fx2=t), **arms(t, 1)}, 6),
        hit=[D(x=-.12, lean=6, head=8, blink=1, jaw=.7, sz=.96, sx=1.03, sway=-14), D(x=-.05, lean=-2, blink=1, jaw=.3, sz=1.02, sx=.99, sway=10)],
        stun=[D(lean=9, pit=8, head=16, ko=1, jaw=.7, arm=-34, arm2=-34, sway=10, fx2=.2), D(lean=5, pit=10, head=22, ko=1, jaw=.6, arm=-40, arm2=-38, sway=-8, fx2=.6)],
        phase=[D(sz=.86, sx=1.08, pit=-8, head=-16, blink=1, arm=-20, arm2=-20, jaw=0), D(sz=.82, sx=1.1, x=.05, pit=-10, head=-18, blink=1, arm=-26, arm2=-26, jaw=0, draw=[star((-0.92, 1.18, 2.4), 2.2, '#ffffff', 10, .7)]), D(sz=1.1, sx=1.0, pit=9, head=18, jaw=1.2, anger=1, arm=46, arm2=46, fx=1, draw=[star((-0.99, 1.26, 2.5), 3.0, LAMP, 12, .72, 10), shock(2.4, '#ffffff', w=.12)]), D(sz=1.04, pit=6, head=12, jaw=1.1, anger=1, arm=34, arm2=34, fx=1, fx2=.5, draw=[shock(3.0, LAMP, w=.08)])],
        death=bwisp())
def move(a, b, c, d, e): return [a, b, c, d, e]
def badd(u, base, attack, **moves): ANIM[u] = {**base, 'attack': attack, **moves}

badd('scale', big(arms=lambda t, k: D(arm=cyc(t, 9 * k), prop=cyc(t, .5 * k, .2))), [
    D(arm=-12, prop=-.5, anger=.6), D(x=-.15, arm=-26, pit=5, prop=-1, anger=1, sz=.95), D(x=.2, arm=24, pit=-6, jaw=1, prop=.6, anger=1, sway=14), D(x=.3, arm=36, pit=-10, prop=1, anger=1, sz=.96, sx=1.03, sway=20, draw=[burst((2.6, -1.0, 1.2), .6), shock(1.0, '#ffffff', (2.2, -.4))]), D(x=.08, arm=6)],
    weigh=move(D(arm=-8, prop=-.4, head=8), D(arm=22, prop=.5, head=16, jaw=.6, anger=1, sz=1.03), D(arm=34, prop=1.1, head=20, jaw=1, anger=1, sz=1.04, x=.04, draw=[star((-0.86, 1.10, 2.2), 2.0, LAMP, 10, .75)]), D(arm=-36, hold=0, prop=-1, pit=-9, jaw=1, anger=1, sz=.94, sx=1.04, sway=18, draw=[shock(1.9, '#ffffff', w=.1)]), D(arm=-22, hold=0, prop=-.4, sway=8)),
    shortchange=move(D(head=10, blink=.6), D(arm=8, head=14, jaw=.8, blink=1, prop=1), D(arm=-8, head=14, jaw=1, blink=1, prop=-1, draw=[coin((1.4, -1.0, 4.0), 20, 1.5), coin((-.7, -1.0, 4.4), 60, 1.3)]), D(arm=14, pit=-6, jaw=1, anger=1, draw=[puffs([(1.8, -.8, .4, .5), (-1.6, -.9, .4, .46), (.3, -1.6, .3, .4)], SOUL, .5), coin((1.9, -1.0, 2.9), 50, 1.4), coin((-1.5, -1.0, 3.6), -20, 1.3)]), D(arm=4, jaw=.6, draw=[puffs([(2.0, -.8, .9, .36), (-1.7, -.9, .9, .32)], SOUL, .5)])))
badd('mud', big(.6, -3, lambda t, k: D(arm=cyc(t, 14 * k), arm2=cyc(t, 14 * k, .4), wing=cyc(t, 14), hx=cyc(t, .06 * k)), hover=0), [
    D(arm=30, pit=4, anger=.6), D(x=-.15, arm=84, arm2=20, pit=10, head=10, jaw=.8, anger=1, sz=1.03), D(x=.15, arm=30, pit=-8, jaw=1.1, anger=1, sway=14), D(x=.25, arm=-16, pit=-14, jaw=.4, anger=1, sz=.95, sx=1.04, sway=18, draw=[burst((3.0, -1.2, .8), .62), bits([(2.4, -1.4, 1.5, .16), (3.1, -1.2, 1.9, .13), (2.0, -1.5, 1.1, .12)], '#39c7d8')]), D(arm=4)],
    dive=move(D(sz=.92, sx=1.04, head=-10, jaw=0), D(z=.3, sz=1.1, sx=.95, pit=8, head=14, jaw=1, arm=60, arm2=60), D(sz=.5, sx=1.1, head=-20, blink=1, draw=[puffs([(-1.9, -1.0, .4, .5), (1.9, -1.0, .4, .5), (0, -1.8, .3, .46)], '#7fdfff', .4)]), D(z=.5, sz=1.14, sx=1.0, pit=12, head=18, jaw=1.4, arm=90, arm2=90, anger=1, draw=[rain([(-2.2, -1, 2.0), (2.2, -1, 2.4), (-1.6, -1, 3.2), (1.7, -1, 3.5), (2.7, -1, 1.3)], '#5fe4ff', 2), shock(2.5, '#bff6ff', w=.12)]), D(sz=.94, sx=1.05, jaw=.9, arm=20, arm2=20, draw=[shock(3.0, '#bff6ff', w=.08)])),
    tidecall=move(D(arm=40, arm2=40, head=8), D(arm=100, arm2=100, pit=8, head=18, jaw=1), D(arm=116, arm2=116, pit=10, head=22, jaw=1.2, fx2=.5, draw=[waves((1.6, -1.0, 3.4), 40, .8, 3, .5, .4, (AQUA, '#2f9dff', W))]), D(arm=10, arm2=10, pit=-10, jaw=1.2, anger=1, fx2=.25, sway=18, draw=[shock(2.4, '#5fe4ff', w=.16), shock(3.0, '#bff6ff', w=.1), rain([(-2.4, -1, 1.2), (2.6, -1, 1.5)], '#5fe4ff', 2)]), D(arm=14, arm2=14, jaw=.8, fx2=.7, draw=[shock(3.1, '#5fe4ff', w=.12)])),
    swallow=move(D(head=6, jaw=.8), D(x=-.2, pit=10, head=12, jaw=1.7, anger=1), D(x=-.24, pit=12, head=14, jaw=1.9, anger=1, sz=1.03, draw=[speed([(1.4, -1.2, 2.6, -1.0), (1.5, -1.2, 2.0, -1.2), (1.4, -1.2, 1.4, -.9)], AQUA)]), D(x=.4, pit=-16, head=-8, jaw=0, anger=1, sz=.95, sx=1.05, sway=20, draw=[burst((2.6, -1.2, 1.9), .6)]), D(x=.1, blink=1, jaw=.1, sx=1.06, sz=.98, head=6, draw=[plus((.2, -1.5, 5.0), .3, '#7dff9a'), plus((1.3, -1.5, 4.5), .2, '#7dff9a')])))
zap = lambda t, k: D(arm=cyc(t, 12 * k), arm2=cyc(t, 12 * k, .5), fx=max(0, cyc(t, .6)))
bolt = lambda a, b, n=5, col=LAMP, w=.07: (lambda: Skin(k=.01, vox=.036, emit=1.2).tube([(a[0] + (b[0] - a[0]) * i / n + (.2 if i % 2 else -.2) * (0 < i < n), a[1] + (b[1] - a[1]) * i / n, a[2] + (b[2] - a[2]) * i / n + (.16 if i % 2 else -.16) * (0 < i < n)) for i in range(n + 1)], w, col, n=1))
badd('cable', big(.7, -3, zap), [
    D(arm=10, arm2=10, fx=.6, anger=.6), D(x=-.12, arm=40, arm2=34, pit=6, fx=1.2, anger=1), D(x=.1, arm=-8, arm2=0, pit=-7, jaw=1, fx=1.6, anger=1, sway=14, draw=[bolt((2.0, -.9, 2.9), (2.9, -.9, 2.5), 4)]), D(x=.14, arm=-10, arm2=-4, pit=-8, jaw=.8, fx=1.2, anger=1, sway=18, draw=[bolt((2.0, -.9, 2.9), (3.6, -.9, 2.3), 6), star((3.7, -.9, 2.3), .4, AQUA, 7, .4)]), D(arm=4, fx=.3)],
    live=move(D(arm=30, arm2=30, fx=.8), D(arm=80, arm2=80, pit=6, head=10, fx=1.4, jaw=.6), D(arm=96, arm2=96, pit=8, head=14, fx=2, jaw=1, anger=1, draw=[bolt((-.6, -.9, 5.2), (.8, -.9, 5.2), 5)]), D(arm=-30, arm2=-30, pit=-10, jaw=1, fx=1.6, anger=1, sway=20, draw=[bolt((.5, -1.4, .3), (3.8, -1.0, .3), 9, LAMP, .1), bolt((.5, -1.5, .6), (3.4, -1.1, .55), 8, AQUA, .06), shock(1.9, LAMP)]), D(arm=-24, arm2=-24, fx=.8, draw=[bolt((1.0, -1.4, .3), (3.8, -1.0, .35), 7, AQUA)])),
    overload=move(D(arm=-20, arm2=-20, fx=.6, sz=.96), D(arm=20, arm2=20, fx=1.6, jaw=.8, draw=[star((-0.99, 1.26, 2.8), 2.2, LAMP, 12, .75)]), D(arm=50, arm2=50, fx=2.4, jaw=1.2, anger=1, sz=1.05, x=.04, draw=[star((-0.99, 1.26, 2.9), 3.0, LAMP, 12, .75, 12), star((-0.92, 1.18, 2.9), 2.2, '#ffffff', 12, .75, 4)]), D(arm=-10, arm2=-10, pit=-12, jaw=1.2, fx=2.4, anger=1, sway=24, draw=[bolt((2.0, -.9, 2.7), (3.9, -.9, 2.2), 6, LAMP, .16), bolt((2.0, -1.0, 2.9), (3.9, -1.0, 2.6), 6, '#ffffff', .07), star((3.6, -1.0, 2.4), .9, LAMP, 8, .5)]), D(arm=-30, arm2=-30, fx=0, head=-10, sz=.95, draw=[puffs([(1.4, -1.0, 4.6, .3), (.9, -1.0, 5.2, .24)])])),
    spawn=move(D(arm=20, arm2=40, fx=.6), D(arm=60, arm2=80, head=14, jaw=.8, fx=1.2), D(arm=70, arm2=96, head=18, jaw=1, fx=1.6, draw=[ember((1.8, -.8, 4.6), .34), ember((-1.4, -.8, 4.9), .3)]), D(arm=10, arm2=10, pit=-6, jaw=1, fx=1, anger=1, draw=[star((2.2, -.9, 4.4), .7, LAMP, 8, .5), star((-1.6, -.9, 4.8), .6, MAG, 8, .5)]), D(arm=4, jaw=.4, draw=[puffs([(2.3, -.9, 4.5, .36), (-1.7, -.9, 4.9, .32)], SOUL, .5)])))
rail = big(.3, 0, hover=0); rail['walk'] = loop(lambda t: D(spin=t / 2, bob=.05 * abs(math.sin(6.283 * 2 * t)), pit=cyc(2 * t, 1.2), sway=14 + cyc(t, 8), fx2=t, sz=1 + cyc(2 * t, .012), jaw=.5 + cyc(t, .2)), 6)
rail['idle'] = loop(lambda t: D(sz=1 + cyc(t, .016), sx=1 - cyc(t, .01), sway=cyc(t, 5), fx2=t, head=cyc(t, 4), jaw=.4 + cyc(t, .12)), 4)
badd('loco', rail, [
    D(x=-.1, spin=-.04, anger=.6), D(x=-.35, spin=-.14, pit=3, jaw=1.3, anger=1), D(x=.25, spin=.1, pit=-2, jaw=1.4, anger=1, sway=24), D(x=.5, spin=.2, pit=-4, jaw=0, anger=1, sz=.96, sx=1.02, sway=34, draw=[burst((3.1, -.8, 1.6), .8), puffs([(2.6, -1.3, .3, .34)])]), D(x=.15, spin=.06)],
    express=move(D(x=-.15, spin=-.1, jaw=.2), D(x=-.5, spin=-.3, pit=4, jaw=.3, anger=1, draw=[puffs([(-2.4, -1.0, .4, .5), (-2.9, -.6, .6, .4)])]), D(x=-.55, spin=-.1, pit=5, jaw=1, anger=1, fx=1, sz=1.03, draw=[puffs([(-2.4, -1.0, .5, .6), (-2.9, -.6, .8, .5)]), star((1.6, -1.3, 3.6), .6, LAMP, 8, .5)]), D(x=.4, spin=.3, pit=-2, jaw=1.4, anger=1, sway=50, draw=[speed([(-2.2, -1.2, 1.0, 1.4), (-2.2, -1.2, 2.0, 1.5), (-2.2, -1.2, 3.0, 1.2)]), puffs([(-2.5, -1.2, .4, .5)])]), D(x=.45, spin=.7, pit=1, jaw=1.2, anger=1, sway=44, draw=[speed([(-2.2, -1.2, 1.5, 1.5), (-2.2, -1.2, 2.5, 1.4), (-2.2, -1.2, .6, 1.1)]), puffs([(-2.7, -1.2, .6, .4)])])),
    steamvent=move(D(sz=.97, jaw=0, fx=.2), D(sz=1.03, sx=1.03, jaw=.4, fx=.5), D(sz=1.05, sx=1.05, x=.04, jaw=.6, anger=1, fx=.8), D(fx=1.6, jaw=1.2, anger=1, draw=[puffs([(2.3, -1.4, 1.0, .6), (-1.9, -1.4, 1.2, .64), (.4, -2.0, .8, .6), (1.4, -1.6, 2.4, .46), (-.9, -1.6, 2.7, .44)], '#eaf4ff', .5)]), D(fx=1.9, jaw=1, anger=1, draw=[puffs([(2.8, -1.4, 1.4, .56), (-2.3, -1.4, 1.6, .6), (.2, -2.0, 1.1, .56), (1.8, -1.6, 2.9, .4), (-1.2, -1.6, 3.2, .4)], '#eaf4ff', .5)])),
    passengers=move(D(sz=.97, jaw=.3), D(pit=4, jaw=.8, fx=.4), D(pit=5, jaw=1, fx=.6, x=.04, draw=[star((-1.2, -1.6, 3.0), .6, AQUA, 8, .5)]), D(jaw=1.2, anger=1, draw=[puffs([(-1.4, -1.6, 2.2, .5), (-.6, -1.8, 1.2, .46), (.6, -1.8, .5, .44), (-2.2, -1.6, .6, .5)], SOUL, .6)]), D(jaw=.7, draw=[puffs([(-1.4, -1.6, 1.4, .36), (.8, -1.8, .4, .4), (1.8, -1.6, .5, .34), (-2.6, -1.6, .5, .36)], SOUL, .6)])))
badd('manager', big(.8, -3, lambda t, k: D(arm=cyc(t, 8 * k), arm2=cyc(t, 12 * k, .3), fx=.1 + cyc(t, .1))), [
    D(arm2=14, head=4, anger=.6, fx=0), D(x=-.1, arm2=30, pit=5, head=10, jaw=.3, anger=1, fx=-.2), D(x=.1, pit=-8, jaw=1.1, anger=1, fx=.7, sway=26), D(x=.14, pit=-9, jaw=1.1, anger=1, fx=1.0, sway=40, draw=[lambda: [Skin(k=.02, vox=.034, rough=.6, emit=.3).box((2.4 + .5 * i, -.9, 3.2 - .3 * i), (.26, .04, .13), W, rot=(0, -24 + 30 * i, 0), r=.02) for i in range(3)]]), D(fx=.2)],
    escalate=move(D(arm=20, head=6), D(arm=64, arm2=30, pit=5, jaw=.7, anger=1), D(arm=82, arm2=40, pit=6, jaw=1, anger=1, x=.03, draw=[waves((1.7, -1.0, 4.6), 20, .8, 3, .4, .34, (HOT, LAMP, W))]), D(arm=-20, arm2=-10, pit=-9, jaw=1.1, anger=1, sway=18, draw=[lambda: [arrow_((2.7, -1.2, 2.8), .5, AQUA, 1), arrow_((3.4, -1.2, 2.0), .5, MAG, -1)]]), D(arm=-6, draw=[lambda: [arrow_((2.7, -1.2, 3.4), .42, AQUA, 1), arrow_((3.4, -1.2, 1.4), .42, MAG, -1)]])),
    surge=move(D(head=8, blink=.5), D(arm=50, head=12, jaw=.8, blink=1), D(arm=66, head=14, jaw=1, blink=1, draw=[coin((1.8, -1.2, 5.0), 20, 1.6)]), D(arm=70, jaw=1, anger=1, fx=.8, draw=[coin((1.6, -1.2, 5.2), 20, 1.8), coin((2.7, -1.2, 4.6), 60, 1.5), coin((-1.3, -1.2, 4.9), -30, 1.5), lambda: arrow_((2.6, -1.3, 3.5), .5, HOT, 1)]), D(arm=30, jaw=.6, fx=.4, draw=[lambda: arrow_((2.6, -1.3, 4.1), .44, HOT, 1)])),
    lockdown=move(D(arm=24, arm2=24), D(arm=90, arm2=70, pit=8, head=12, jaw=.8, anger=1), D(arm=100, arm2=80, pit=9, head=14, jaw=1.1, anger=1, x=.03, draw=[star((-0.92, 1.18, 2.6), 2.4, HOT, 10, .75)]), D(arm=-34, arm2=-30, pit=-12, jaw=1.1, anger=1, sz=.95, sway=22, draw=[lambda: shutter((3.0, -.6, 1.5)), shock(1.6, '#ffffff', (2.9, -.5), .1)]), D(arm=-20, arm2=-16, draw=[lambda: shutter((3.0, -.6, 1.2))])),
    mannequin=move(D(arm=10, head=6), D(arm=50, arm2=60, head=10, jaw=.7), D(arm=60, arm2=72, head=12, jaw=1, draw=[star((2.2, -1.2, 2.2), .4, AQUA, 4, .3)]), D(arm=0, pit=-5, jaw=1, anger=1, draw=[puffs([(2.2, -1.2, .6, .5), (2.9, -.9, .9, .4), (-1.6, -1.3, .6, .46)], SOUL, .5), star((2.4, -1.4, 2.4), .6, '#ffffff', 8, .5)]), D(jaw=.5, draw=[puffs([(2.3, -1.2, 1.2, .34), (-1.7, -1.3, 1.1, .32)], SOUL, .5)])))
def arrow_(c, r, col, up):
    with Face(c, 180 if up > 0 else 0): sheet([(x * r, y * r) for x, y in ((-.4, 1), (.4, 1), (.4, 0), (1, 0), (0, -1), (-1, 0), (-.4, 0))], col, th=.08, emit=1)
def shutter(c):
    with Face(c):
        s = bskin(.02, rough=.35, metal=.2, emit=.15)
        for i in range(6): s.box((0, -.75 + .3 * i, 0), (.85, .13, .07), ('#8ea4ff', '#6f7dff')[i % 2], r=.05)
        s.box((0, -.98, .02), (.95, .12, .1), MAG, r=.05)
badd('night', big(.7, -2, lambda t, k: D(arm=cyc(t, 8 * k), arm2=cyc(t, 10 * k, .4), wing=cyc(t, 12 * k))), [
    D(arm=20, arm2=10, wing=8, anger=.6), D(x=-.12, arm=70, arm2=40, pit=6, wing=18, anger=1), D(x=.12, arm=10, arm2=-10, pit=-7, jaw=1, wing=-6, anger=1, sway=16, draw=[lambda: voidball((2.5, -.8, 2.9), .34)]), D(x=.16, arm=-4, arm2=-14, pit=-8, jaw=.8, wing=-8, anger=1, sway=20, draw=[lambda: voidball((3.4, -.8, 2.5), .46)]), D(arm=4)],
    cloak=move(D(wing=-16, head=-8, blink=1), D(wing=-22, turn=-20, head=-10, blink=1, sway=20), D(wing=-26, turn=20, blink=1, sway=30, draw=[star((-1.6, -1, 3.6), .3, HOT, 4, .3), star((1.8, -1, 3.0), .3, AQUA, 4, .3), star((.4, -1.4, 1.0), .3, LAMP, 4, .3)]), D(wing=46, arm=50, arm2=50, pit=5, jaw=1, anger=1, draw=[star((-0.99, 1.26, 2.8), 2.9, ('#ffffff'), 12, .75), shock(2.4, AQUA)]), D(wing=30, arm=30, arm2=30, jaw=.6, draw=[shock(2.9, AQUA, w=.06)])),
    nightfall=move(D(arm=30, arm2=30, wing=10), D(arm=90, arm2=80, wing=40, pit=7, head=12, jaw=.8, anger=1), D(arm=104, arm2=96, wing=50, pit=9, head=14, jaw=1, anger=1, x=.03, draw=[lambda: voidball((1.0, -.9, 6.0), .6)]), D(arm=-40, arm2=-36, wing=-12, pit=-12, jaw=1, anger=1, sz=.95, sx=1.03, sway=24, draw=[shock(2.3, MAG, (1.2, 0), .14), shock(3.0, '#8a5bff', (1.0, 0), .12), puffs([(2.8, -1.0, .5, .6), (-1.8, -1.2, .5, .56), (1.0, -1.8, .4, .5)], '#7a4dff', .5)]), D(arm=-20, arm2=-20, draw=[shock(3.2, MAG, (.9, 0), .07), puffs([(3.1, -1.0, .9, .4), (-2.1, -1.2, .9, .4)], '#7a4dff', .5)])),
    army=move(D(arm=10, arm2=10, wing=-8), D(arm=60, arm2=60, wing=36, jaw=.8), D(arm=76, arm2=76, wing=50, jaw=1, anger=1, draw=[star((2.2, -1.2, 1.2), .4, AQUA, 4, .3), star((-1.8, -1.2, 1.2), .4, MAG, 4, .3)]), D(arm=10, arm2=10, wing=30, pit=-6, jaw=1, anger=1, draw=[lambda: [shadow_((2.6, -.9, 0), 1.1), shadow_((-2.1, -1.0, 0), .9), shadow_((3.4, -.2, 0), .8)]]), D(arm=0, wing=10, jaw=.6, draw=[lambda: [shadow_((2.7, -.9, 0), 1.2), shadow_((-2.2, -1.0, 0), 1.0), shadow_((3.6, -.2, 0), .9)]])),
    abyss=move(D(arm=40, arm2=40, wing=20, fx=.4), D(arm=70, arm2=70, wing=40, fx=1.2, fx2=.3, pit=5, jaw=.9, anger=1, draw=[speed([(1.6, -1.2, 2.7, -1.6), (1.4, -1.2, 1.5, -1.3), (1.4, -1.2, 3.9, -1.3)], '#ffb04a')]), D(arm=80, arm2=80, wing=50, fx=1.9, fx2=.7, pit=6, jaw=1.1, anger=1, draw=[speed([(1.8, -1.2, 2.1, -1.6), (1.6, -1.2, 3.3, -1.5), (1.5, -1.2, .9, -1.2)], '#ffb04a')]), D(arm=110, arm2=110, wing=56, fx=2.6, fx2=.9, pit=8, head=14, jaw=1.3, anger=1, sz=1.06, draw=[star((-0.59, 1.26, 2.7), 3.4, LAMP, 14, .75), star((-0.52, 1.18, 2.7), 2.6, HOT, 14, .75, 12), shock(3.0, LAMP, w=.14)]), D(arm=20, arm2=20, fx=.4, jaw=.6, draw=[shock(3.4, HOT, w=.08)])))
def voidball(c, r): orb(c, (r, r, r), '#12063a', rough=.3); k = Skin(k=.02, vox=.034, emit=1.1); k.ring(c, r * 1.25, .06, MAG, rot=(62, 0, 38)); k.ring(c, r * 1.1, .045, AQUA, rot=(110, 0, 30)); orb((c[0] + r * .3, c[1] - r * .8, c[2] + r * .4), (r * .2,) * 3, W, emit=1, sub=2)
def shadow_(c, h):
    s = Skin(k=.1, vox=.04, rough=.8, emit=.15); s.tube([(c[0], c[1], .1), (c[0], c[1], h)], [.34 * h, .4 * h], '#6a3cf0')
    for e in (-1, 1): s.tube([(c[0] + e * .18, c[1], h * 1.2), (c[0] + e * .26, c[1], h * 1.75)], [.14, .03], '#6a3cf0'); orb((c[0] + .3 * h * .8 + e * .12 - .1, c[1] - .34 * h, h * 1.05), (.08, .07, .09), AQUA, emit=1.1, sub=2)
for u, (f, b, n) in BOSSFN.items():
    for i in range(n): PHASES[(u, f'p{i + 1}')] = ['idle', 'walk', 'attack', *BMOVES[u][i], 'hit', 'stun'] + (['phase'] if i else []) + (['death'] if i == n - 1 else [])
