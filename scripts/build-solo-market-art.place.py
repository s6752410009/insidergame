"""The places: floor tile, pads, lights, props and the scenery behind the last row. First place: fair, the temple fair at blue hour."""
FLOOR = {'fair': (('#4d72f2', '#587df8'), ('#8d7bff', '#9c8bff'), '#3f63e6')}
def floor(p):
    a, b, g = FLOOR[p]; slab((0, 0, -.3), (12, 14, .2), g, r=0, rough=.7)
    for i in range(-3, 5):
        for j in range(-5, 6): slab(((i - .5) * CW / 2, (j - .5) * CD / 3 , -.05), (CW / 4 - .03, CD / 6 - .03, .04), (b if j % 3 == 2 else a)[(i + j % 3) % 2], r=.05, rough=.6)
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
PROP = dict(pole=(pole, (.6, 1.6, .5, 3.2)), swag=(swag, (1.75, 1.75, .3, 3.2)), swagside=(swag_side, (.5, .5, 2.2, 4.7)), crates=(crates, (1.4, 2.0, .6, 1.2)), planter=(planter, (.7, 1.3, .5, 1.5)), bench=(bench, (1.0, 1.5, .5, 1.1)), bin=(bin_, (.5, 1.1, .5, 1.2)), table=(table, (1.4, 1.8, 1.0, 1.4)), speaker=(speaker, (.6, 1.4, .5, 1.5)))
BACKS = {'fair': back_fair}
def set_place():
    for p in FLOOR: yield p, f'place.{p}.floor', lambda p=p: floor(p), TBOX, dict(shadow=False)
    for p, f in BACKS.items(): yield p, f'place.{p}.back', f, (10.2, 10.2, .7, 9.6), dict(shadow=True)
def set_props():
    for k in PAD: yield k, f'pad.{k}', lambda k=k: pad(k), (1.6, 1.6, 1.3, 1.3), dict(shadow=False)
    yield 'next', 'pad.next', pad_next, (1.6, 1.6, 1.3, 1.3), dict(shadow=False)
    for k, (f, b) in PROP.items(): yield k, f'prop.{k}', f, b, dict(shadow=not k.startswith('swag'))
SETS['place'] = set_place; SETS['props'] = set_props
