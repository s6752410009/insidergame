"""Evolution looks (evo, A, B) of the 24 units. The base models stay as they are: a form recolours them, makes them bigger and
dresses them. Head items hang on the joint that draws the eyes, body items on the joint that ties the neckerchief."""
HEAD = {  # half sizes of the skull (x, y, z) in the head joint
    'dog': (.6, .64, .58), 'squirrel': (.44, .47, .42), 'buffalo': (.55, .58, .61), 'goat': (.46, .47, .46), 'macaque': (.52, .56, .52), 'rooster': (.38, .38, .38), 'elephant': (.72, .74, .78),
    'monitor': (.5, .46, .44), 'turtle': (.48, .48, .5), 'otter': (.45, .48, .41), 'frog': (.52, .62, .42), 'betta': (.5, .28, .38), 'cat': (.54, .62, .5), 'pigeon': (.29, .3, .28), 'gecko': (.48, .54, .38),
    'mynah': (.42, .43, .41), 'cobra': (.42, .4, .31), 'hornbill': (.4, .39, .38), 'oxcart': (.42, .43, .42), 'crow': (.43, .42, .4), 'mongoose': (.46, .44, .4), 'bat': (.46, .5, .43), 'pangolin': (.4, .4, .37), 'civet': (.45, .48, .41)}
BACK = {  # where things are carried, in the body joint: (x, z, on top or behind)
    'dog': (-.12, .42, 1), 'squirrel': (-.3, .3, 0), 'buffalo': (-.4, .62, 1), 'goat': (-.12, .44, 1), 'macaque': (-.36, .14, 0), 'rooster': (-.12, .42, 1), 'elephant': (-.1, 1.16, 1), 'monitor': (-.1, .36, 1),
    'turtle': (-.82, .1, 0), 'otter': (-.72, .2, 0), 'frog': (-.48, .26, 0), 'betta': (-.5, .9, 0), 'cat': (-.14, .34, 1), 'pigeon': (-.08, .3, 1), 'gecko': (-.12, .3, 1), 'mynah': (-.3, .3, 0), 'cobra': (-.3, .3, 0),
    'hornbill': (-.16, .38, 1), 'oxcart': (-.14, .44, 1), 'crow': (-.2, .34, 1), 'mongoose': (-.1, .34, 1), 'bat': (-.34, .08, 0), 'pangolin': (-.3, .4, 0), 'civet': (-.36, .12, 0)}
NOW = None
class At: pass
def at(y, z, H): return math.sqrt(max(.05, 1 - (y / H.y) ** 2 - (z / H.z) ** 2)) * H.x                        # front of the skull at (y, z)
def girth(z, H): return math.sqrt(max(.08, 1 - (z / H.z) ** 2)) * max(H.x, H.y)
def metal(col=.3): return Skin(k=.02, rough=.24, metal=col, emit=.1)

# ---------------------------------------------------------------- on the head
def crown(col=GOLD, gem='#ff2e88', n=7, k=1):
    def d(P, H):
        m = metal(); z = H.z * .74; R = girth(z, H) * .95 * k; m.ring((-.04, 0, z), R, .055 * H.s * 2, col, flat=.6)
        for i in range(n): a = i * 2 * math.pi / n; p = (-.04 + math.cos(a) * R, math.sin(a) * R, z); m.tube([p, (p[0] * 1.12, p[1] * 1.14, z + H.s * 1.05 * k)], [.17 * H.s * 2 * .7, .035], col); orb((p[0] * 1.12, p[1] * 1.14, z + H.s * 1.12 * k), (.1 * H.s * 2 * .7,) * 3, gem, emit=.5, sub=3)
    return d
def halo(col='#ffe14a', n=12, r=1.75, rays=True):
    def d(P, H):
        g = Skin(k=.01, vox=.03, rough=.4, emit=1.0)
        with F((-H.x * .95, 0, H.z * .35)):
            R = H.y * r; g.ring((0, 0, 0), R, .05, col, rot=(0, 90, 0))
            for i in range(n if rays else 0): a = 2 * math.pi * (i / n + P.t / n); q = 1.34 if i % 2 else 1.2; g.tube([(0, math.cos(a) * R * 1.07, math.sin(a) * R * 1.07), (0, math.cos(a) * R * q, math.sin(a) * R * q)], [.07, .015], col)
    return d
def band(col, tails=True, badge=None, k=1):
    def d(P, H):
        g = Skin(k=.03, rough=.55, emit=.12); z = H.top; R = girth(z, H) + .02; g.ring((H.ox, 0, z), R, .085 * H.s * 2 * k, col, flat=.5)
        if badge: metal().ell((R + H.ox + .02, 0, z), (.05, .17 * H.s * 2, .1 * H.s * 2), badge)
        if tails:
            g.ell((H.ox - R, 0, z), .09, col)
            for s, a in ((-1, 16), (1, -14)):
                with F((H.ox - R, 0, z), yaw=180 + s * 16, pit=-12 - a + P.sway): g.tube([(0, 0, 0), (.24, 0, .03), (.5, 0, -.02 + .004 * P.sway)], [.05, .08, .1], col)
    return d
def mask(col, glow=0):
    """robber's mask: a band at eye height"""
    def d(P, H): g = Skin(k=.04, rough=.5, emit=glow); g.ring((0, 0, H.ez), girth(H.ez, H) - .01, .17 * H.s * 2, col, flat=.34)
    return d
def rims(col=GOLD, lens=None):
    """round glasses around the eyes"""
    def d(P, H):
        m = metal()
        for s in (-1, 1):
            with F((H.ex, s * H.ey, H.ez), yaw=s * H.eyaw, pit=H.epit): m.ring((H.r * .5, 0, 0), H.r * 1.3, .045 * H.s * 2, col, rot=(0, 90, 0))
        m.tube([(H.ex + H.r * .7, -H.ey * .35, H.ez), (H.ex + H.r * .78, H.ey * .35, H.ez)], .03, col)
    return d
def goggles(col='#2a2f6a', lens='#3fe0ff', rim=GOLD):
    """pushed up on the forehead"""
    def d(P, H):
        z = H.top + .05; g = Skin(k=.03, rough=.5); R = girth(z, H) + .01; g.ring((0, 0, z), R, .07 * H.s * 2, col, flat=.5); m = metal()
        for s in (-1, 1):
            y = s * H.y * .4
            with F((at(y, z, H) + .04, y, z + .02), yaw=s * 22, pit=24): m.disc((0, 0, 0), H.s * .42, .07, rim, rot=(0, 90, 0)); orb((.07, 0, 0), (.05, H.s * .31, H.s * .31), lens, rough=.06, emit=.35)
    return d
def helmet(col, trim=GOLD, crest=None, visor=None, spikes=0):
    def d(P, H):
        m = Skin(k=.03, rough=.22, metal=.3, emit=.06); z = H.top - .04; m.ell((-.03, 0, 0), (H.x * 1.1, H.y * 1.1, H.z * 1.16), col, clip=((-9, -9, z), (9, 9, 9))); m.ring((-.03, 0, z), girth(z, H) * 1.08, .05 * H.s * 2, trim, flat=.8)
        if crest:
            for i in range(6): a = math.radians(40 + 24 * i); m.tube([(math.cos(a) * H.x * 1.05, 0, math.sin(a) * H.z * 1.1), (math.cos(a) * H.x * 1.5 - .1, 0, math.sin(a) * H.z * 1.75)], [.12 * H.s * 2, .04], crest, k=.06)
        for i in range(spikes): a = math.radians(30 + 120 * i / max(1, spikes - 1)); m.tube([(math.cos(a) * H.x, 0, math.sin(a) * H.z * 1.1), (math.cos(a) * H.x * 1.5, 0, math.sin(a) * H.z * 1.8)], [.11 * H.s * 2, .01], trim)
    return d
def cap(col, brim=None, badge=None, back=False, tall=0):
    """visor cap; tall > 0 = officer's hat"""
    def d(P, H):
        g = Skin(k=.04, rough=.5); z = H.top; R = girth(z, H); g.ell((-.04, 0, 0), (H.x * 1.07, H.y * 1.07, H.z * 1.2), col, clip=((-9, -9, z - .03), (9, 9, 9))); b = -1 if back else 1
        if tall: g.disc((-.06, 0, z + H.s * .85), H.s * 1.0, H.s * .22, col, r2=H.s * 1.28, rd=.06); g.ring((-.06, 0, z + H.s * .52), H.s * 1.02, .045, GOLD)
        g.ell((b * R * 1.05, 0, z), (H.s * .75, H.y * .8, .055), brim or mix(col, '#1a1a5a', .45), rot=(0, -10 * b, 0), k=.02)
        if badge: metal().disc((at(0, z + H.s * .3, H) * 1.12 + (H.s * .2 if tall else 0), 0, z + H.s * (.75 if tall else .3)), H.s * .28, .05, badge, rot=(0, 78, 0))
    return d
def chef(col=W, tie=RED):
    def d(P, H):
        g = Skin(k=.1, rough=.6, emit=.1); z = H.top; R = girth(z, H) * .86; g.disc((-.06, 0, z + H.s * .38), R, H.s * .42, col, rd=.05)
        for i in range(6): a = i * math.pi / 3; g.ell((-.06 + math.cos(a) * R * .72, math.sin(a) * R * .72, z + H.s * 1.02), H.s * .55, col)
        g.ell((-.06, 0, z + H.s * 1.2), H.s * .6, col); Skin(k=.02, rough=.5).ring((-.06, 0, z + H.s * .1), R + .01, .06 * H.s * 2, tie, flat=.5)
    return d
def cone_hat(col, rim=GOLD):
    def d(P, H):
        g = Skin(k=.03, rough=.45); z = H.z * .72; R = H.y * 1.75; g.disc((-.05, 0, z + H.s * .5), R, H.s * .5, col, r2=.06, rd=.03); g.ring((-.05, 0, z + .02), R - .02, .05, rim); g.ring((-.05, 0, z + H.s * .52), R * .5, .03, rim); g.ell((-.05, 0, z + H.s * 1.05), .08, rim)
    return d
def horns(col=GOLD, n=1.0, up=.75, r=.17, glow=0):
    def d(P, H):
        m = Skin(k=.02, rough=.28, metal=.25, emit=glow)
        for s in (-1, 1): m.tube([(0, s * H.y * .5, H.z * .72), (-.04, s * H.y * (.5 + .45 * n), H.z * (.72 + .5 * n)), (.12 * n, s * H.y * (.5 + .2 * n), H.z * (.72 + (up + .55) * n))], [r * H.s * 2, r * H.s * 1.5, .015], col)
    return d
def mohawk(cols, n=5, h=.7, glow=.5):
    """crest of flames or feathers over the skull"""
    def d(P, H):
        g = Skin(k=.06, rough=.4, emit=glow)
        for i in range(n):
            a = math.radians(50 + 105 * i / (n - 1)); L2 = H.s * h * 2 * (1 - .12 * abs(i - 1.5)) * (1 + .1 * math.sin(6.28 * (P.t * 2 + i * .3))); p = (math.cos(a) * H.x * .9, 0, math.sin(a) * H.z * .95)
            e = (p[0] + math.cos(a) * L2 * .7 - .25 * L2, 0, p[2] + math.sin(a) * L2); g.tube([p, ((p[0] + e[0]) / 2 + .05, 0, (p[2] + e[2]) / 2), e], [.17 * H.s * 2, .14 * H.s * 2, .02], cols[0]); g.paint(e, (L2 * .5,) * 3, cols[-1], w=.1)
    return d
def phones(col='#ff2e88', pad='#1c1f52', mic=False):
    def d(P, H):
        m = Skin(k=.02, rough=.3)
        for i in range(9): a, b = (math.radians(12 + 156 * j / 9) for j in (i, i + 1)); m.tube([(-.04, math.cos(a) * H.y * 1.1, math.sin(a) * H.z * 1.22), (-.04, math.cos(b) * H.y * 1.1, math.sin(b) * H.z * 1.22)], .055 * H.s * 2, col)
        for s in (-1, 1): m.disc((-.04, s * H.y * 1.06, .02), H.s * .55, .1, col, rot=(90, 0, 0)); m.disc((-.04, s * H.y * 1.2, .02), H.s * .34, .05, GOLD, rot=(90, 0, 0))
        if mic: m.tube([(-.02, -H.y * 1.08, -.08), (H.x * .8, -H.y * .95, -H.z * .55), (H.x * 1.1, -H.y * .6, -H.z * .6)], .03, pad); m.ell((H.x * 1.12, -H.y * .55, -H.z * .6), .085 * H.s * 2, pad)
    return d
def flowers(cols=('#ff5fc0', '#ffd21a', W), n=9):
    def d(P, H):
        z = H.top + .02; R = girth(z, H) + .02
        for i in range(n):
            a = 2 * math.pi * i / n
            with F((math.cos(a) * R, math.sin(a) * R, z), yaw=math.degrees(a)):
                g = Skin(k=.03, rough=.5, emit=.15); [g.ell((.03, math.cos(q) * .085, math.sin(q) * .085), (.04, .06, .06), cols[i % 2]) for q in (0, 1.26, 2.51, 3.77, 5.03)]; g.ell((.06, 0, 0), .045, cols[-1] if i % 2 else GOLD)
    return d
def plume(cols, n=3, h=1.0):
    def d(P, H):
        for i in range(n):
            g = Skin(k=.05, rough=.4, emit=.15); a = math.radians(100 + 22 * i - P.sway * .4); L2 = H.s * 2 * h * (1 - .12 * i); p = (-.02 - .08 * i, 0, H.z * .85)
            e = (p[0] + math.cos(a) * L2, 0, p[2] + math.sin(a) * L2); g.tube([p, ((p[0] + e[0]) / 2 + .06, 0, (p[2] + e[2]) / 2), e], [.04, .11, .13], cols[i % len(cols)]); g.ell((e[0] - .04, 0, e[2]), .07, GOLD, op='paint')
    return d
def orbit(col='#7fe9ff', n=3, kind='flame', r=2.0):
    """small spirit flames, notes or bubbles that circle the head"""
    def d(P, H):
        for i in range(n):
            a = 2 * math.pi * (i / n + P.t); c = (math.cos(a) * H.y * r * .7, math.sin(a) * H.y * r * .8, H.z * (1.15 + .25 * math.sin(a * 2)))
            if kind == 'bubble': bubble(c, .15 + .04 * (i % 3))
            elif kind == 'note': g = Skin(k=.015, vox=.022, rough=.4, emit=.8); g.ell(c, (.1, .05, .08), col); g.tube([(c[0] + .08, c[1], c[2]), (c[0] + .08, c[1], c[2] + .34), (c[0] + .24, c[1], c[2] + .24)], [.026, .026, .03], col)
            else: g = Skin(k=.05, vox=.024, rough=.4, emit=1.0); g.ell(c, .11, col); g.tube([c, (c[0] - .08, c[1], c[2] + .16), (c[0] - .03, c[1], c[2] + .32)], [.1, .07, .01], col); orb((c[0] + .09, c[1] - .03, c[2]), (.05, .05, .06), W, emit=1, sub=2)
    return d
def scar(col='#ffe1ea'):
    def d(P, H):
        y = -H.ey; z = H.ez + H.r * 1.2; g = Skin(k=.01, vox=.02, emit=.2)
        g.tube([(at(y, z, H) + .03, y - .05, z + .1), (at(y, z, H) + .05, y + .05, z - .04)], .025, col); g.tube([(at(y, z, H) + .03, y + .08, z + .06), (at(y, z, H) + .05, y - .08, z - .0)], .022, col)
    return d

# ---------------------------------------------------------------- on the body
def cape(col, lining=None, n=1.0):
    """flies behind the shoulders"""
    def d(P, B):
        q = B.s * 2 * n; x0, z0 = B.c[0] - B.R * .55, (max(B.c[2], B.z) if B.top else B.c[2]) + .04
        for c, e in ((col, 0), (lining or mix(col, '#1a1a5a', .4), .07)):
            g = Skin(k=.08, vox=.034, rough=.55, emit=.08)
            for j in range(-2, 3):
                w = (P.sway * .012 + .05 * math.sin(6.28 * (P.t + j * .13))) * q; y = j * .17 * q
                pts = [(x0, y * .8, z0 - e), (B.x - .55 * q, y * 1.5, B.z + .34 * q - e + w * .5), (B.x - 1.35 * q, y * 2.1, B.z + .3 * q - e + w)] if B.top else [(x0, y * .8, z0 - e * .3), (B.x - .5 * q - e * .4, y * 1.5, B.z - .1 * q + w * .5), (B.x - 1.1 * q - e * .4, y * 2.2, B.z - .75 * q + w)]
                g.tube(pts, [.07 * q, .12 * q, .14 * q], c)
    return d
def studs(col=STEEL, strap='#2a1f5c', n=9, h=.2):
    def d(P, B):
        g = Skin(k=.02, rough=.3); m = metal()
        with F(B.c, pit=B.pit):
            g.ring((0, 0, .02), B.R + .05, B.r * 1.05, strap, flat=.8)
            for i in range(n): a = 2 * math.pi * i / n; m.tube([(math.cos(a) * (B.R + .08), math.sin(a) * (B.R + .08), .02), (math.cos(a) * (B.R + .12 + h), math.sin(a) * (B.R + .12 + h), .03)], [.085, .01], col)
    return d
def beads(cols, n=12, r=.1):
    def d(P, B):
        with F(B.c, pit=B.pit - 8): [orb((math.cos(a) * (B.R + .07), math.sin(a) * (B.R + .07), -.07 - .1 * max(0, math.cos(a))), (r,) * 3, cols[i % len(cols)], rough=.25, emit=.1, sub=3) for i, a in ((i, 2 * math.pi * i / n) for i in range(n))]
    return d
def mane(col, tip, n=13, h=.34, glow=.1):
    def d(P, B):
        g = Skin(k=.07, vox=.03, rough=.5, emit=glow)
        with F(B.c, pit=B.pit):
            g.ring((0, 0, 0), B.R * .92, .15, col)
            for i in range(n): a = 2 * math.pi * (i + .5) / n; q = h * (1 + .25 * (i % 2)); e = (math.cos(a) * (B.R + q) - .1, math.sin(a) * (B.R + q), -.1 - .06 * (i % 2)); g.tube([(math.cos(a) * B.R * .9, math.sin(a) * B.R * .9, 0), e], [.15, .02], col); g.paint(e, (h * .55,) * 3, tip, w=.07)
    return d
def medal(col=GOLD, gem='#ff2e88', k=1):
    def d(P, B):
        with F(B.c, pit=B.pit): p = world((B.R + .1, 0, -.02))
        with F(tuple(CUR[-1].inverted() @ p)):
            with F((.04, 0, -.2 * k), pit=8 + P.sway * .5): m = metal(); m.disc((0, 0, 0), .2 * k, .05, col, rot=(0, 90, 0)); m.ell((.06, 0, 0), (.04, .11 * k, .11 * k), gem)
    return d
def bib(col=W, dot=RED):
    def d(P, B):
        with F(B.c, pit=B.pit * .4): g = Skin(k=.04, rough=.6, emit=.08); g.ell((B.R * .82, 0, -.2), (.12, B.R * .95, .34), col, rot=(0, 10, 0)); [g.ell((B.R * .95, y, z), (.12, .07, .07), dot, op='paint') for y, z in ((-.14, -.12), (.14, -.12), (0, -.3))]
    return d
def bowtie(col=RED):
    def d(P, B):
        with F(B.c, pit=B.pit):
            g = Skin(k=.03, rough=.5); x = B.R + .12; g.ell((x, 0, 0), .08, GOLD)
            for s in (-1, 1): g.ell((x - .02, s * .2, 0), (.07, .16, .14), col)
    return d
def on_back(B): q = B.s * 2.7; return F((B.x, 0, B.z + .24 * q) if B.top else (B.x - .2 * q, 0, B.z), zoom=q)
def pack(col='#ff2e88', flap=GOLD, fill=None):
    """rucksack; fill = colour of the things that stick out"""
    def d(P, B):
        with on_back(B):
            g = Skin(k=.03, rough=.5); g.box((0, 0, 0), (.24, .36, .34), col, r=.1); g.box((-.04, 0, .26), (.27, .38, .1), flap, r=.08); g.box((-.24, 0, -.12), (.06, .22, .14), mix(col, '#ffffff', .25), r=.05)
            if fill: [orb((.02 + .12 * (i % 2), -.24 + .16 * i, .44 + .05 * (i % 2)), (.12,) * 3, fill, rough=.3, sub=3) for i in range(4)]
    return d
def tank(col='#18b8ff', cap_='#ffd21a', n=2, jet=None):
    """bottles or rockets; jet = flame colour"""
    def d(P, B):
        with on_back(B):
            for y in ((-.2, .2) if n == 2 else (0,)):
                q = 1 if n == 2 else 1.5
                with F((0, y, 0), pit=-84 if jet else 0):
                    m = Skin(k=.02, rough=.22, metal=.25, emit=.05); m.tube([(0, 0, -.28), (0, 0, .24)], .17 * q, col); m.ring((0, 0, .1), .165 * q, .035, W); m.disc((0, 0, .46), .07 * q, .06, cap_); m.ell((0, 0, .4), (.13 * q, .13 * q, .1), cap_)
                    if jet: f = Skin(k=.06, rough=.4, emit=1.0); L2 = .5 + .14 * math.sin(6.28 * (P.t * 3 + y)); f.tube([(0, 0, -.4), (0, 0, -.5 - L2)], [.16 * q, .01], jet); f.paint((0, 0, -.45), (.2, .2, .18), '#fff6b0', w=.1)
    return d
def flags(col, n=2, glyph=W):
    """festival pennants on poles"""
    def d(P, B):
        with on_back(B):
            for i in range(n):
                y = (i - (n - 1) / 2) * .5
                with F((0, y, -.1), roll=-y * 40, pit=-14): m = metal(); m.tube([(0, 0, -.1), (0, 0, 1.25)], .035, GOLD); m.ell((0, 0, 1.28), .07, GOLD); g = Skin(k=.03, vox=.03, rough=.6, emit=.12); w = P.sway * .01; g.tube([(-.04, 0, 1.0), (-.36, .05 + w, .98), (-.66, w * 2, .96)], [.18, .15, .03], col); g.ell((-.2, 0, 1.0), (.07, .3, .07), glyph, op='paint')
    return d
def wings(col, tip, n=.8):
    def d(P, B):
        g = Skin(k=.05, rough=.35, emit=.25)
        for s in (-1, 1):
            for i in range(4): a = math.radians(150 - 24 * i + 8 * math.sin(6.28 * P.t)); L2 = B.s * 2 * n * (1 - .14 * i); p = (B.x, s * .16, B.z); e = (p[0] + math.cos(a) * L2, s * (.2 + L2 * .5), p[2] + math.sin(a) * L2); g.tube([p, e], [.08, .1 * B.s * 2], col); g.paint(e, (L2 * .42,) * 3, tip, w=.06)
    return d
def spines(col, tip=None, n=6, h=.42):
    """a row of spikes along the back, or a fan behind it"""
    def d(P, B):
        g = Skin(k=.04, rough=.3, metal=.15, emit=.08)
        for i in range(n):
            for s in (-1, 1):
                if B.top: p = (B.x + (i / (n - 1) - .5) * B.s * 2.6, s * .12, B.z - .06); e = (p[0] - .14, s * .3, B.z + h * B.s * 2 * (1 - .12 * abs(i - n / 2)))
                else: a = math.radians(95 + 95 * i / (n - 1)); p = (B.x + .1 + math.cos(a) * .1, s * .16, B.z + math.sin(a) * .34 * B.s * 2); e = (p[0] + math.cos(a) * h * B.s * 2, s * .42, p[2] + math.sin(a) * h * B.s * 2)
                g.tube([p, e], [.11 * B.s * 2, .012], col); tip and g.paint(e, (.14 * B.s * 2,) * 3, tip, w=.05)
    return d
def anchor(col='#c9d6ff'):
    def d(P, B):
        with on_back(B):
            with F((-.1, 0, .1), roll=14): m = metal(.4); m.tube([(0, 0, -.6), (0, 0, .5)], .075, col); m.ring((0, 0, .64), .14, .05, col, rot=(0, 90, 0)); m.box((0, 0, .34), (.06, .28, .06), GOLD, r=.04); m.tube([(0, -.5, -.2), (0, -.36, -.52), (0, 0, -.64), (0, .36, -.52), (0, .5, -.2)], [.02, .09, .1, .09, .02], col)
    return d
def horn(col=GOLD):
    """a brass trumpet or loudspeaker that points forward over the back"""
    def d(P, B):
        with on_back(B):
            with F((0, 0, .22), pit=24): m = metal(.4); m.tube([(-.6, 0, 0), (.1, 0, 0), (.42, 0, 0)], [.06, .1, .2], col); m.disc((.52, 0, 0), .2, .16, col, rot=(0, 90, 0), r2=.48, rd=.03); m.disc((.64, 0, 0), .3, .06, '#ff2e88', rot=(0, 90, 0), r2=.4); m.ring((-.2, 0, -.02), .16, .045, col, rot=(90, 0, 0))
    return d
def drums(col='#ff2e88', glow='#ffe14a'):
    """a ring of small thunder drums behind the shoulders"""
    def d(P, B):
        with F((B.x - .2, 0, B.z + .35)):
            R = B.s * 1.9; m = metal(); m.ring((0, 0, 0), R, .04, GOLD, rot=(0, 90, 0))
            for i in range(7): a = math.radians(-20 + 220 * i / 6); g = Skin(k=.02, rough=.35); p = (0, math.cos(a) * R, math.sin(a) * R); g.disc(p, .19, .1, col, rot=(0, 90, 0)); g.ell((p[0] + .08, p[1], p[2]), (.06, .13, .13), glow, op='paint'); g.ell((p[0] - .08, p[1], p[2]), (.06, .13, .13), glow, op='paint')
    return d
def drips(col='#8dff3c'):
    def d(P, B):
        g = Skin(k=.06, rough=.12, emit=.45)
        with F(B.c, pit=B.pit):
            g.ring((0, 0, .0), B.R + .04, .1, col)
            for i in range(8): a = 2 * math.pi * i / 8; q = .16 + .16 * (i % 3); g.tube([(math.cos(a) * (B.R + .06), math.sin(a) * (B.R + .06), 0), (math.cos(a) * (B.R + .1), math.sin(a) * (B.R + .1), -q)], [.07, .06], col)
    return d
def plates(col, trim=GOLD):
    """shoulder armour"""
    def d(P, B):
        m = Skin(k=.03, rough=.25, metal=.35, emit=.06)
        with F(B.c, pit=B.pit * .5):
            for s in (-1, 1): m.ell((-.1, s * (B.R + .2), .0), (.4 * B.s * 2, .26 * B.s * 2, .34 * B.s * 2), col, rot=(s * -24, 0, 0)); m.tube([(-.08, s * (B.R + .26), .14), (-.14, s * (B.R + .5), .46)], [.13, .012], trim)
    return d

def big(k, item, p=(0, 0, 0)):
    """the same item k times as large, moved by p"""
    def d(P, J):
        with F(p, zoom=k): item(P, J)
    return d
def ring_halo(col=GOLD, c=(-.1, 0, 1.0), R=.42):
    """a small ring that floats above the head"""
    def d(P, H): Skin(k=.01, vox=.026, rough=.35, emit=.9).ring((c[0], c[1], c[2] + .03 * math.sin(6.28 * P.t)), R, .07, col, rot=(0, -16, 0))
    return d
def parcel(col, tape, k=1.0):
    """a courier's box that hangs from the neck"""
    def d(P, B):
        q = k * B.s * 2.7; c = (B.c[0] + B.R * 1.9, -.06, B.c[2] - B.R * 2.0); Skin(k=.01, vox=.024).tube([(B.c[0] + B.R, 0, B.c[2]), (c[0], c[1], c[2] + .36 * q)], .035, tape)
        with F(c, pit=P.sway * .6, yaw=-24, zoom=q):
            g = Skin(k=.02, rough=.5, emit=.1); g.box((0, 0, 0), (.44, .4, .36), col, r=.06); g.box((0, 0, 0), (.1, .42, .38), tape, r=.04); g.box((0, 0, 0), (.46, .1, .38), tape, r=.04)
            for q in (-1, 1): g.ell((q * .15, 0, .46), (.17, .09, .11), tape, rot=(0, q * 24, 0))
    return d
def glue(col='#ffd21a', tip=RED, label=W):
    """a fat glue bottle that leans back and drips"""
    def d(P, B):
        with F((B.x - .1, 0, B.z + .42), pit=-34):
            m = Skin(k=.04, rough=.25, emit=.08); m.disc((0, 0, 0), .34, .42, col, rd=.1); m.disc((0, 0, .52), .3, .12, col, r2=.15, rd=.05); m.ring((0, 0, .0), .345, .13, label, flat=.12); m.tube([(0, 0, .62), (0, 0, 1.06)], [.17, .05], tip)
            g = Skin(k=.06, rough=.1, emit=.3); g.ell((0, 0, 1.1), .1, W); g.tube([(0, -.2, .5), (0, -.36, .3), (0, -.38, .05)], [.1, .08, .1], W); g.tube([(-.2, -.16, .5), (-.3, -.22, .2)], [.09, .08], W)
    return d
def frill(col, rib, R=.95):
    """the wide collar of a frilled lizard, open behind the head"""
    def d(P, B):
        g = Skin(k=.05, vox=.032, rough=.4, emit=.15); n = 11; q = R * (1 + .05 * math.sin(6.28 * P.t)); e = [(math.radians(-115 + 230 * i / (n - 1))) for i in range(n)]
        with F((B.c[0] - .12, 0, B.c[2] + .05), pit=-30):
            t = [(-.18, math.sin(a) * q, math.cos(a) * q) for a in e]
            for a, b in zip(t, t[1:]): m = tuple((u + v) / 2 * .93 for u, v in zip(a, b)); g.tube([(0, 0, 0), m], [.16, .2], col)
            for v in t: g.tube([(.07, 0, 0), (v[0] + .08, v[1] * 1.0, v[2] * 1.0), (v[0] + .04, v[1] * 1.2, v[2] * 1.2)], [.05, .07, .02], rib)
    return d

# ---------------------------------------------------------------- the 72 forms: recolour, size, head items, body items
def form(zoom, recolour, head=(), body=()): return dict(zoom=zoom, map=dict(zip(recolour.split()[::2], recolour.split()[1::2])), head=head, body=body)
NAVY = '#27318f'; AQ = '#35e6ff'; ICE = '#dfeaff'; HOT = '#ff3f6e'; VIO = '#8b4dff'; ORA = '#ff8a1f'; LIME = '#b6ff3c'
FORM = {
 'dog': (form(1.08, '#ff7a12 #ff3b1f #f25a00 #c8142e', [scar()], [studs()]),
         form(1.2, '#ff7a12 #8fa6ff #f25a00 #5468e0', [crown()], [mane('#5468e0', '#dfe6ff', h=.4)]),
         form(1.16, '#ff7a12 #ffb400 #f25a00 #e07800', [cap(NAVY, badge=GOLD, tall=1)], [medal(k=1.2), plates(NAVY)])),
 'squirrel': (form(1.08, '#ff74ac #ff5a3c #ffe6f0 #ffe9b8'.replace('#ffe9b8', '#ffe3ea'), [band('#ffd21a')], [beads(('#ffb52e', '#7a3df0'), n=9, r=.12)]),
              form(1.14, '#ff74ac #ff9a1f #3a1d7a #b3201f', [goggles()], [studs(GOLD, '#e0203a', 10)]),
              form(1.14, '#ff74ac #8a5cff #3a1d7a #15123f #ffe6f0 #d9ccff', [cap('#1c1a52', badge=HOT)], [cape('#1c1a52', HOT)])),
 'buffalo': (form(1.07, '#5069ea #c2349a #3a4cc0 #8f1f7c #8ea0ff #ff9fd8', [mohawk(('#ff5a1f', '#ffe14a'))], [studs('#ffd21a')]),
             form(1.15, '#5069ea #4b57b8 #3a4cc0 #2c3488 #b9c8ea #ffc21a', [horns('#ffffff', .8)], [plates('#e0203a'), spines(GOLD, W)]),
             form(1.13, '#5069ea #16a6c8 #3a4cc0 #0d7c9e #8ea0ff #a5efff', [cone_hat('#ff4f9a')], [beads((RED, GOLD, W), r=.13), flags('#ff4f9a')])),
 'goat': (form(1.08, '#f4f1ff #ffc9e6 #cfc6ff #ff8fc4 #7a3df0 #e0307f', [band('#7a3df0')], [bib()]),
          form(1.15, '#f4f1ff #ffffff #cfc6ff #ffb3dc #7a3df0 #ff4fa3', [flowers()], [beads(('#ff5fc0', GOLD)), cape('#ff5fc0', '#ffd6ee', .8)]),
          form(1.14, '#f4f1ff #7cc4ff #cfc6ff #3f7ff0 #7a3df0 #1c2a8a', [helmet('#e0203a', crest=GOLD)], [plates('#e0203a')])),
 'macaque': (form(1.08, '#ffae12 #ff6a3c #ff3d2e #35e6ff', [rims('#35e6ff')], [beads(('#35e6ff', '#ff4fa3', GOLD))]),
             form(1.14, '#ffae12 #5f8bff #ffd3cf #ffe0ec #ff3d2e #2a4be0', [cap('#e0203a', back=True)], [medal(GOLD, RED, 1.3), pack('#ff2e88', W, '#23c45a')]),
             form(1.3, '#ffae12 #8b4dff #ffd3cf #ffc4ea #ff3d2e #ffd21a', [helmet('#23b45a', W, spikes=0)], [studs(GOLD, '#4b1fa0')])),
 'rooster': (form(1.08, '#fbfaff #ffb52e #7a3df0 #ff3f1f', [halo()], [medal()]),
             form(1.13, '#fbfaff #ff9fd0 #1f6bff #8b4dff #7a3df0 #4b2fd6', [phones('#35e6ff', mic=True), orbit('#ffe14a', 3, 'note')], []),
             form(1.17, '#fbfaff #4a3fd0 #1f6bff #e0203a #7a3df0 #ff8a1f', [band(RED, badge=GOLD, k=1.5)], [big(1.25, plates(GOLD, RED), (0, 0, -.1))])),
 'elephant': (form(1.06, '#7d9bf2 #9a7dff #5f7de0 #6a4be0 #7a3df0 #e0203a', [crown(k=.8)], [horn()]),
              form(1.1, '#7d9bf2 #2fc3ee #5f7de0 #1692c4 #f0142f #2a4be0', [goggles(rim=W)], [tank('#2a7bff', W, 2)]),
              form(1.15, '#7d9bf2 #6f78b8 #5f7de0 #4b548f #f0142f #7a1fa0', [helmet('#c9d6ff', RED, spikes=4)], [spines('#c9d6ff', RED, 5, .34), plates('#c9d6ff', RED)])),
 'monitor': (form(1.08, '#2f6df6 #ffb81f #ffc21a #e0203a #a9d4ff #ffe9f2 #1f4fd0 #e08a00', [horns(W, .7)], [plates(GOLD, RED)]),
             form(1.16, '#2f6df6 #ff4f7a #a9d4ff #ffd6e2 #1f4fd0 #c41f4c', [chef()], [bib(W, '#2f6df6')]),
             form(1.15, '#2f6df6 #7a2fd0 #ffc21a #b6ff3c #a9d4ff #d9b8ff #1f4fd0 #4b1fa0', [crown('#b6ff3c', '#ff2e88')], [drips()])),
 'turtle': (form(1.08, '#ffc21f #4fd8ff #6a3df5 #ff5fa8 #9d7bff #ffb0d8 #fff6d8 #e6fbff #ff4fa3 #ffffff #ff8a1f #1c9bd0', [orbit(n=5, kind='bubble')], []),
            form(1.15, '#ffc21f #ff6a4c #6a3df5 #b3142e #9d7bff #ff5a3c #ff4fa3 #ffc21a #ff8a1f #b3142e', [horns(W, .7)], [spines(W, '#ffd21a', 6, .5), studs(W)]),
            form(1.15, '#ffc21f #ffd9a0'.replace('#ffd9a0', '#ff9fc4') + ' #6a3df5 #1f3fb8 #9d7bff #5f8bff #ff8a1f #e0508a', [cap(W, brim=NAVY, badge=GOLD, tall=1)], [anchor()])),
 'otter': (form(1.08, '#c22f86 #7a6bff #8f1d66 #4b3fc0 #ffd3e8 #e6e2ff', [cap(W, brim=RED, badge=RED)], [medal(W, RED)]),
           form(1.15, '#c22f86 #e8482f #8f1d66 #a8201f #ffd3e8 #ffe0dc', [chef()], [bib(W, GOLD), bowtie(GOLD)]),
           form(1.13, '#c22f86 #18b4d8 #8f1d66 #0f7fa8 #ffd3e8 #d6fbff', [goggles('#ff4f9a', '#fff27a', W), orbit(n=3, kind='bubble')], [])),
 'frog': (form(1.08, '#43d93b #ff9a1f #1fae3a #e0641f #e6ffd0 #fff0f4', [band(RED, badge=STEEL)], [medal()]),
          form(1.14, '#43d93b #3fc8ff #1fae3a #1c86e0 #e6ffd0 #f0fbff', [ring_halo(GOLD, (-.06, 0, .9), .4), flowers((W, '#ff8fd0', GOLD))], [cape('#ffffff', '#8fe0ff', .7)]),
          form(1.15, '#43d93b #8b4dff #1fae3a #5a22c8 #e6ffd0 #efe0ff', [horns('#ffe14a', .8, glow=.5)], [drums('#2a2f9c')])),
 'betta': (form(1.06, '#ff2a3c #8b4dff #ff9000 #35e6ff #c40d36 #4b1fa0', [horns('#35e6ff', 1.0, glow=.4)], [drips(AQ)]),
           form(1.13, '#ff2a3c #ffb81f #ff9000 #ff2e6a #c40d36 #d07800 #ffc21a #ffffff', [crown(k=1.5)], [beads((GOLD, RED), n=8)]),
           form(1.15, '#ff2a3c #2a6bff #ff9000 #ff4fd0 #c40d36 #1838b0', [mohawk(('#2a6bff', '#ff4fd0'), 6, 1.3)], [wings('#2a6bff', '#ff4fd0', 1.0)])),
 'cat': (form(1.08, '#9a5cff #ff5fc0 #6a34e0 #c41f8c', [orbit(AQ, 4)], [beads((GOLD,), n=8)]),
         form(1.14, '#9a5cff #e8283f #6a34e0 #8f0f2c', [band(K, badge=STEEL), scar()], [studs(W, K)]),
         form(1.12, '#9a5cff #3a3f9c #6a34e0 #1a1c5a', [mask(AQ, .5)], [cape('#20225f', AQ)])),
 'pigeon': (form(1.05, '#7fa4ff #ff8f5a #4a63e0 #e0482f #b6c6ff #ffb48f #6f7ff0 #ff6a4c #8f8bff #ff7a9a #5a4be0 #d0306a', [big(1.45, mohawk(('#ffe14a', '#ffffff'), 5, 1.1), (-.02, 0, -.04))], [mane('#ffd21a', '#ffffff', n=11, h=.3, glow=.3)]),
            form(1.1, '#7fa4ff #eef2ff #4a63e0 #27318f #b6c6ff #eef2ff #6f7ff0 #27318f #8f8bff #dfe6ff #5a4be0 #3a46b8', [big(1.22, helmet('#e0203a', GOLD, crest='#ffc21a'), (-.02, 0, .0))], [medal(GOLD, RED, .7)]),
            form(1.1, '#7fa4ff #b88cff #4a63e0 #7a3df0 #b6c6ff #d8c0ff #6f7ff0 #9a6bff #8f8bff #ff9fe0 #5a4be0 #e04fb0', [big(1.25, cap(RED, badge=W))], [parcel('#ffc21a', RED, 1.0)])),
 'gecko': (form(1.08, '#c6ee1e #ff7a3c #ff4a2a #ffe14a #f6ffc4 #ffe6ea', [big(1.12, band(W, badge=RED, k=1.6))], [studs(GOLD, RED, 8, .3)]),
           form(1.14, '#c6ee1e #ff6ac0 #ff4a2a #ffffff #f6ffc4 #ffe0f2', [cap('#2a6bff', badge=GOLD)], [glue('#ffd21a', '#2a6bff')]),
           form(1.14, '#c6ee1e #29cfe0 #ff4a2a #7a2fff #f6ffc4 #e0fbff', [], [frill('#ff3f9a', '#ffd21a')])),
 'mynah': (form(1.08, '#4b2fd6 #e0306a #6f54ff #ff6a9a', [rims(GOLD), plume((GOLD, AQ))], [bowtie(GOLD)]),
           form(1.13, '#4b2fd6 #1f86e8 #6f54ff #5fc4ff', [phones('#ff4f9a', mic=True), orbit('#ffe14a', 3, 'note')], []),
           form(1.14, '#4b2fd6 #2a2f7a #6f54ff #35e6ff #ff8a1f #b6f6ff', [horns('#b6f6ff', .9, glow=.3), orbit(AQ, 3)], [cape('#3a2f9c', AQ, .9)])),
 'cobra': (form(1.08, '#f01f5a #a02fe0 #ffd23a #ff8fe0 #b80f45 #5f14a0 #2f5bff #ff2e88', [crown(k=.9)], [drips('#e04bff')]),
           form(1.14, '#f01f5a #ffc21a #ffd23a #fff4a8 #b80f45 #e08a00 #2f5bff #6a2fe0 #ff8a1f #6a2fe0', [horns('#ffffff', .8, glow=.3)], [beads(('#8b4dff', W), r=.11)]),
           form(1.14, '#f01f5a #17b8a8 #ffd23a #c8ff5a #b80f45 #0c7a80 #2f5bff #4b2fa0', [rims(LIME)], [drips(LIME)])),
 'hornbill': (form(1.08, '#2d4bff #c4203f #2a2360 #5f1030', [helmet('#c9d6ff', GOLD)], [plates('#c9d6ff')]),
              form(1.15, '#2d4bff #12a8c8 #2a2360 #0c5a78', [halo(rays=False), crown(k=.9)], [cape('#12a8c8', GOLD, .8), beads((GOLD, W), n=10)]),
              form(1.14, '#f7f9ff #6a4dff #2d4bff #ff2e8a #ff7a12 #ff2e6a #2a2360 #2a1280', [big(1.15, goggles('#1c2470', rim=W))], [big(1.9, tank('#ff2e3a', W, 1, jet='#ff8a1f'), (.1, 0, -.27))])),
 'oxcart': (form(1.06, '#ffd0e2 #c9b3ff #ff9cc4 #8f6bff', [flowers((GOLD, '#ff5fc0', W))], [pack('#ff8a1f', RED, '#ff4f6a')]),
            form(1.1, '#ffd0e2 #9fb4e8 #ff9cc4 #5f74c0 #f5182f #4b5fc8', [helmet('#c9d6ff', GOLD, spikes=3)], [plates('#c9d6ff')]),
            form(1.1, '#ffd0e2 #ff8fd0 #ff9cc4 #f04fa8 #f5182f #8b2fe0', [cone_hat(GOLD, '#ff2e88')], [beads((AQ, '#ff4fa3', GOLD)), flags('#8b2fe0')])),
 'crow': (form(1.08, '#4553c8 #b01f9c #7d8bff #ff5fc0 #2c3596 #5a0f68', [halo('#ff3f6e', 10)], []),
          form(1.15, '#4553c8 #2a2f7a #7d8bff #6f78d8 #2c3596 #15183f', [cap('#b3142e', badge=GOLD, tall=1)], [plates(GOLD, RED), cape('#b3142e', GOLD, .8)]),
          form(1.14, '#4553c8 #1a8fe0 #7d8bff #8fe9ff #2c3596 #0f4f90', [mohawk(('#35e6ff', '#ffffff'), 5, .9), mask('#ffe14a', .3)], [wings('#35e6ff', W, .8)])),
 'mongoose': (form(1.08, '#ffb01f #ff4a2a #ff7a12 #b3142e #3a1d7a #5a0f2c', [], [mane('#ff8a1f', '#ffe14a', h=.36, glow=.5)]),
              form(1.13, '#ffb01f #5fa0ff #ff7a12 #2a5fe0 #3a1d7a #1a2470', [band(W, badge=RED)], [plates('#2a3aa8', GOLD)]),
              form(1.13, '#ffb01f #ffe02e #ff7a12 #ff5fa0', [goggles(HOT, AQ, W)], [tank(HOT, W, 2, jet=AQ)])),
 'bat': (form(1.08, '#ff5a2b #ff4fa3 #7a3cf0 #2a6bff #4b22b8 #183a9c #c93410 #c41f6a', [phones(GOLD)], [medal()]),
         form(1.17, '#ff5a2b #d81f78 #7a3cf0 #9a4bff #4b22b8 #ffc21a #c93410 #8f0f58', [crown(k=.85)], [bib(W, RED), cape('#6a2fe0', GOLD, .8)]),
         form(1.13, '#ff5a2b #8fb0ff #7a3cf0 #b6f6ff #4b22b8 #4f8fe0 #c93410 #4f6fd0', [mask('#1c2a7a'), orbit(AQ, 3)], [])),
 'pangolin': (form(1.08, '#e2eaff #ffd85a #b4c3e8 #ffb01f #8794c4 #e07a1f', [], [medal(W, RED), plates(GOLD, RED)]),
              form(1.14, '#e2eaff #ff8a9c #b4c3e8 #ff3f5f #8794c4 #d01f4c', [helmet('#e8304f', W)], [flags('#ffd21a', 1)]),
              form(1.15, '#e2eaff #a98cff #b4c3e8 #7a4be8 #8794c4 #4b2aa8', [horns(AQ, .8, glow=.4)], [spines(AQ, W, 7, .5)])),
 'civet': (form(1.08, '#b3abff #ff8fb0 #33266e #8f1a4c', [goggles('#8f1a4c', GOLD, W)], [tank('#ffffff', RED, 2)]),
           form(1.13, '#b3abff #5fb4ff #33266e #15307a', [rims(GOLD), band(RED, tails=False)], [bowtie(RED), cape(RED, W, .7)]),
           form(1.13, '#b3abff #d08cff #33266e #4b1f8f', [cap('#1f2a8a', badge=GOLD)], [bib('#1f2a8a', GOLD), medal()])),
}
FORMS = {(u, l): q for u, t in FORM.items() for l, q in zip(('evo', 'A', 'B'), t)}

_eyes, _scarf = eyes, scarf
def eyes(P, c, r, yaw=20, pit=4, **k):
    _eyes(P, c, r, yaw, pit, **k)
    if NOW:
        H = At(); u = NOW[0]; q = 1
        if u == 'pigeon': q = r / .13
        H.x, H.y, H.z = (v * q for v in HEAD[u]); H.s = (H.x + H.y + H.z) / 6; H.ex, H.ey, H.ez = c; H.r = r; H.eyaw, H.epit = yaw, pit; H.ox = 0; H.top = min(c[2] + r * 1.12, H.z * .72)
        keep = dict(RECOL); RECOL.clear()
        for d in FORMS[NOW]['head']: d(P, H)
        RECOL.update(keep)
def scarf(P, c, R, clan, pit=0, r=.1, yaw=200, n=1.0):
    _scarf(P, c, R, clan, pit, r, yaw, n)
    if NOW:
        B = At(); u = NOW[0]; q = R / .23 if u == 'pigeon' else 1; B.c, B.R, B.r, B.pit = c, R, r, pit; B.x, B.z, B.top = BACK[u]; B.x *= q; B.z *= q; B.s = sum(HEAD[u]) / 6 * q
        keep = dict(RECOL); RECOL.clear()
        for d in FORMS[NOW]['body']: d(P, B)
        RECOL.update(keep)
def dressed(u, look, fn):
    """the model function of one evolution look"""
    f = FORMS.get((u, look))
    if not f: return fn
    def d(P, L):
        global NOW
        P.sx *= f['zoom']; P.sz *= f['zoom']; NOW = (u, look); RECOL.update(f['map'])
        try: fn(P, 'base')
        finally: NOW = None; RECOL.clear()
    return d
