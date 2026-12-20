"""Pictures for windows and lists: events, duos, cards, stickers, specialisations; and what is put up in the market: festivals and projects.
All scenes are built from the game's own people and props."""
def man(d, x, y, yaw=-90, zoom=1, z=0, **k):
    with F((x, y, z), yaw=yaw, zoom=zoom): body(d, **k)
def who(n, **k): return {**(STAFF[n] if n in STAFF else CUSTOMER[n][0]), **k}
def base(c='#5b7cff', r=1.75): cyl((0, 0, -.1), r, .1, c, r2=r * .97); cyl((0, 0, .005), r * .9, .01, mix(c, W, .18))
def put(f, x, y, z=0, zoom=1, yaw=0):
    with F((x, y, z), zoom=zoom, yaw=yaw): f()
def cloud(x, y, z, s=1, c='#e6ebff'):
    with F((x, y, z), zoom=s): g = Skin(k=.1, rough=.9, emit=.2); [g.ell(p, r, c) for p, r in (((0, 0, 0), .42), ((.45, 0, -.06), .32), ((-.45, 0, -.08), .3), ((.1, 0, .22), .32))]
def drops(n, z0, z1, c=AQUA, w=1.5): [rod((-w + 2 * w * ((i * .618) % 1), -.3 + .6 * ((i * .37) % 1), z0 + (z1 - z0) * ((i * .773) % 1)), (-w + 2 * w * ((i * .618) % 1) - .06, -.3 + .6 * ((i * .37) % 1), z0 + (z1 - z0) * ((i * .773) % 1) + .24), .025, c, emit=.4) for i in range(n)]
def paper(x, y, z, c=W, rot=(0, 0, 0), s=1): slab((x, y, z), (.26 * s, .02, .34 * s), c, r=.02, rot=rot); [slab((x, y - .03, z + (.16 - .12 * k) * s), (.18 * s, .01, .02 * s), '#8fa4ef', r=.003, rot=rot) for k in range(4)]
def ministall(x, y, c=(RED, W), s=.62, goods=None):
    with F((x, y, 0), zoom=s): [rod((q, .4, 0), (q, .4, 2.2), .05, W) for q in (-1, 1)]; slab((0, -.3, .45), (1.1, .35, .45), c[0], r=.06); slab((0, -.3, .92), (1.18, .42, .05), W, r=.04); stripes(0, .5, 2.4, 1.2, .8, c, 7, a=20, skirt=.12); [orb((-.75 + .5 * i, -.35, 1.1), (.16,) * 3, COLS[i % 6], sub=3) for i in range(4)] if goods is None else goods()
def truck(c=BLUE, s=1):
    with F((0, 0, 0), zoom=s): slab((-.3, 0, .85), (.95, .5, .6), c, r=.08); slab((1.0, 0, .62), (.4, .48, .4), W, r=.1); slab((1.16, -.5, .8), (.18, .02, .16), AQUA, r=.04); [cyl((x, -.5, .22), .22, .08, K, rot=(90, 0, 0)) or cyl((x, -.59, .22), .1, .02, W, rot=(90, 0, 0)) for x in (-.8, .95)]; star((-.3, -.53, .88), .26, '#ffe14a')()
def bus(c=VIO): slab((0, 0, .95), (1.5, .52, .68), c, r=.14); slab((0, -.53, 1.16), (1.3, .02, .24), '#bfe8ff', r=.05, emit=.4); slab((0, -.53, .72), (1.46, .02, .06), GOLD, r=.01); [cyl((x, -.5, .24), .24, .08, K, rot=(90, 0, 0)) or cyl((x, -.59, .24), .11, .02, W, rot=(90, 0, 0)) for x in (-.9, .9)]; [orb((-1.05 + .42 * i, -.5, 1.16), (.13, .05, .13), SKIN[i % 3], sub=3) for i in range(6)]
def kitty(c=ORA, x=0, y=0, z=0, s=1, sleep=True):
    with F((x, y, z), zoom=s):
        g = Skin(k=.06, rough=.75); g.ell((0, 0, .26), (.5, .3, .26), c); g.ell((-.48, -.1, .36), (.27, .25, .23), c, k=.03); [g.tube([(-.48 + q * .15, -.1, .52), (-.48 + q * .19, -.1, .7)], [.09, .02], c, k=.02) for q in (-1, 1)]; g.tube([(.46, 0, .2), (.66, -.2, .12), (.4, -.36, .1)], [.09, .08, .06], c); [g.ell((.0 + .2 * i, -.02, .47), (.045, .2, .07), '#ff6a1f' if c == ORA else W, op='paint') for i in range(3)]
        if sleep: [Skin(k=.01, vox=.016).tube([(-.48 + q * .1 - .05, -.35, .37), (-.48 + q * .1, -.36, .34), (-.48 + q * .1 + .05, -.35, .37)], .014, K) for q in (-1, 1)]
        else: [orb((-.48 + q * .1, -.335, .38), (.04, .02, .05), K, sub=3) for q in (-1, 1)]
        orb((-.48, -.36, .29), (.03, .02, .02), PINK, sub=2)
def cake(x, y, z, s=1):
    with F((x, y, z), zoom=s): cyl((0, 0, .18), .42, .18, PINK); cyl((0, 0, .38), .43, .05, W); cyl((0, 0, .54), .26, .13, VIO); cyl((0, 0, .68), .27, .03, W); [(rod((a, 0, .7), (a, 0, .92), .025, AQUA), orb((a, 0, .98), (.03, .03, .05), '#ffe14a', emit=2, sub=2)) for a in (-.14, 0, .14)]
def turtle_(x, y, s=1):
    with F((x, y, 0), zoom=s): g = Skin(k=.04, rough=.5); g.ell((0, 0, .2), (.62, .5, .34), '#14a7c8', clip=((-9, -9, -.08), (9, 9, 9))); g.ell((-.72, -.05, .24), (.21, .18, .17), '#5fd8e8', k=.02); [g.tube([(a, b * .3, .12), (a - .25, b * .78, .06)], [.13, .07], '#5fd8e8', k=.02) for a in (-.3, .4) for b in (-1, 1)]; [orb((u, v, w_), (.14, .13, .06), '#0f86b8', sub=3) for u, v, w_ in ((0, -.2, .49), (-.3, -.1, .46), (.3, -.1, .46))]; [orb((-.8, -.05 + q * .12, .32), (.03,) * 3, K, sub=2) for q in (-1, 1)]
def books(x, y, z=0, n=4): [slab((x + .03 * (i % 2), y, z + .06 + .12 * i), (.3, .22, .05), COLS[i % 6], r=.02) for i in range(n)]
def cam(x, y, z, s=1, yaw=0):
    with F((x, y, 0), zoom=s, yaw=yaw): [rod((0, 0, 1.1), (math.cos(a) * .4, math.sin(a) * .4, 0), .035, STEEL) for a in (.5, 2.6, 4.7)]; slab((0, 0, 1.3), (.34, .2, .2), K, r=.04); cyl((-.42, 0, 1.3), .13, .12, STEEL, rot=(0, 90, 0)); [cyl((q * .16, 0, 1.62), .15, .05, '#39406f', rot=(90, 0, 0)) for q in (-1, 1)]
def bubble(x, z, c=W, w=.4):
    slab((x, -.5, z), (w, .04, .24), c, r=.16, emit=.2); orb((x - .12, -.5, z - .3), (.07, .04, .07), c, emit=.2, sub=3)
def drop3(x, z, c=W): [orb((x + .17 * q, -.56, z), (.055, .03, .055), c, sub=2) for q in (-1, 0, 1)]
TEAM = lambda *n: [man(who(v), (i - (len(n) - 1) / 2) * 1.05, .1 * (i % 2), glad=1, arm=1.1, far=1.1) for i, v in enumerate(n)]
EV = {
    'rain': lambda: (base('#4a66e0'), ministall(0, .5), cloud(-.8, .3, 2.5), cloud(.8, .2, 2.65, 1.1, '#c3ccf5'), drops(34, .3, 2.4), man(P(hat='hood', hatc=GOLD, top=GOLD, kind='robe'), -.95, -.6), man(who('mint'), .95, -.6)),
    'powercut': lambda: (base('#2b2f8a'), ministall(-.7, .5, ('#5560b8', '#8a94e0')), ministall(.8, .5, ('#5560b8', '#8a94e0')), man(who('yam'), 0, -.7, arm=.5), cyl((.02, -1.25, .95), .1, .01, '#fff2a0', emit=2), bolt('#ffe14a', .9, 2.5, -.2)),
    'wind': lambda: (base('#8f7bff'), man(P(hs='long', hair=H2, top=BLUE, bot=NAVY), -.5, 0, yaw=-40, arm=1.1, far=.8), put(gust, .4, -.5, 1.9, 1.2), put(gust, -.5, -.5, 2.5, 1), [slab((x, -.2, z), (.16, .02, .13), c, r=.03, rot=(20, a, 10)) for x, z, c, a in ((.6, 1.3, RED, 30), (1.1, 1.9, GOLD, -20), (1.2, .8, PINK, 50), (.1, 2.4, AQUA, 15))]),
    'heat': lambda: (base('#ff8a5c'), orb((.9, .6, 1.95), (.42,) * 3, '#ffd21a', emit=1.2), [rod((.9 + math.cos(a) * .62, .6, 1.95 + math.sin(a) * .54), (.9 + math.cos(a) * .86, .6, 1.95 + math.sin(a) * .74), .05, '#ffd21a', emit=1) for a in (i * math.pi / 5 for i in range(10))], man(P(top=AQUA, bot=W, item='fan'), -.45, 0, arm=.7), [orb((x, -.5, z), (.05, .04, .08), '#8fdcff', sub=2) for x, z in ((-.85, 1.5), (-.02, 1.35))], put(lambda: cup(0, 0, 0, RED, 1.9), .75, -.5)),
    'celeb': lambda: (base('#c04fff'), man(who('celeb'), 0, 0, glad=0, far=1.1), [star((x, -.2, z), .18, '#fff2a0', n=4, inner=.35, emit=1)() for x, z in ((-1, 2), (1.1, 1.7), (.8, 2.5))], man(CUSTOMER['student'][1], -1.1, -.6, yaw=-30, arm=1.1, far=1.1), man(CUSTOMER['student'][0], 1.1, -.6, yaw=-150, arm=1.1, far=1.1)),
    'viral': lambda: (base('#ff4fa3'), slab((0, 0, 1.35), (.72, .08, 1.2), K, r=.14), slab((0, -.09, 1.38), (.63, .01, 1.02), '#ff7ac0', r=.05, emit=.4), put(lambda: ministall(0, 0, (RED, W), .42), 0, -.25, .7), [heart_at((x, -.4, z), RED, s) for x, z, s in ((.95, 1.2, .5), (1.2, 1.9, .65), (.9, 2.5, .45))]),
    'critic': lambda: (base('#5b6cf0'), man(who('foodwriter') if 'foodwriter' in CUSTOMER else P(hair=H4, hs='side', top=ORA, face='glasses', item='note'), 0, 0, arm=.5), [star((-.5 + .5 * i, -.1, 2.4), .2, GOLD if i < 2 else '#8a94e0', emit=.3)() for i in range(3)], cyl((.95, -.4, .5), .46, .04, W), rod((.95, -.4, 0), (.95, -.4, .5), .06, STEEL), cyl((.95, -.4, .56), .3, .03, PINK), orb((.95, -.4, .66), (.2, .2, .12), ORA)),
    'busker': lambda: (base('#7a5cff'), man(who('bo'), 0, 0, arm=.4, far=.3), cyl((.0, -.95, .1), .26, .08, NAVY, r2=.34), [cyl((-.1 + .1 * i, -.95, .2), .07, .02, GOLD) for i in range(3)], [put(lambda: heart(PINK, 0), x, -.2, z, .22) for x, z in ((.9, 1.9), (-.95, 2.1))]),
    'lostchild': lambda: (base('#4f9cff'), man(who('tam', item='plush'), 0, -.2, arm=.5, zoom=1.25), bubble(.85, 2.15), man(P(top='#2f9cff', bot='#2f9cff', kind='dress', hs='long', hair=H0), .85, -.58, zoom=.22, z=1.95)),
    'wallet': lambda: (base('#5b7cff'), slab((0, 0, .5), (.8, .22, .5), RED, r=.12), slab((0, -.1, .72), (.82, .2, .3), '#ff6a80', r=.1), cyl((0, -.34, .66), .1, .04, GOLD, rot=(90, 0, 0)), [slab((-.3 + .28 * i, .06, 1.05), (.22, .02, .25), (AQUA, '#c3b0ff', AQUA)[i], r=.02, rot=(0, -8 + 8 * i, 0)) for i in range(3)], [cyl((x, -.8, .05), .16, .04, GOLD) for x in (-.9, .95, .6)]),
    'oldcouple': lambda: (base('#ff7ab0'), man(who('grandpa') if 'grandpa' in CUSTOMER else P(hs='bald', hair=H4, top=BLUE, face='mous'), -.45, 0, yaw=-70), man(P(hs='bun', hair=H4, top=VIO, kind='dress', face='glasses'), .45, 0, yaw=-110), heart_at((0, -.1, 2.25), RED, .7)),
    'student': lambda: (base('#4f9cff'), man(P(hs='side', hair=H0, top=W, bot=NAVY, print=BLUE, item='book', face='glasses'), 0, 0, arm=.6, far=.2), books(.95, -.3, 0, 5), paper(-1, -.2, .5)),
    'rival': lambda: (base('#6b5cff'), ministall(-.85, .3, (RED, W), .6), ministall(.85, .3, (NAVY, AQUA), .72), bolt('#ffe14a', .8, 1.2, -.6)),
    'inspector': lambda: (base('#4f8cff'), man(P(hs='side', hair=H0, top=W, bot=NAVY, print=BLUE, hat='officer', hatc=BLUE), 0, .1, arm=.45, far=.35), slab((0, -.62, .85), (.3, .03, .38), VIO, r=.03), slab((0, -.66, .84), (.25, .01, .31), W, r=.01), [slab((.04, -.68, 1.0 - .15 * i), (.14, .005, .025), '#8fa4ef', r=.002) for i in range(3)], [orb((-.16, -.68, 1.0 - .15 * i), (.035, .01, .035), RED, sub=2) for i in range(3)]),
    'landlord': lambda: (base('#ff9a3c'), man(P(hs='bald', hair=H4, top=VIO, bot=NAVY, face='mous', print=GOLD, k=1.08), -.2, 0, arm=.6, far=.2), Skin(k=.01, rough=.25).ring((.8, -.5, 1.5), .2, .05, GOLD, rot=(90, 0, 0)), rod((.8, -.5, 1.3), (.8, -.5, .7), .05, GOLD), [slab((.9, -.5, .75 + .16 * i), (.1, .04, .05), GOLD, r=.01) for i in range(2)]),
    'copycat': lambda: (base('#6b5cff'), ministall(-.8, .3, (RED, W), .62), ministall(.8, .3, ('#c86a8c', '#d8dcf5'), .62), man(P(hs='spike', hair=H1, top=NAVY, face='shade'), .8, -.75, zoom=.8), paper(.1, -.9, .6, s=.7)),
    'tour': lambda: (base('#4f9cff'), put(bus, 0, .4), man(who('anna'), -.9, -.8, zoom=.8, arm=1), man(CUSTOMER['tourist'][0] if 'tourist' in CUSTOMER else P(hat='cap', hatc=W, top=GOLD), .2, -.85, zoom=.8), man(P(hat='wide', hatc=W, top=PINK, kind='dress'), 1.0, -.8, zoom=.8)),
    'wedding': lambda: (base('#ff8fc4'), man(P(hs='bun', hair=H0, top=W, kind='dress'), .42, 0, yaw=-100, glad=1), man(P(hs='side', hair=H0, top=NAVY, bot=NAVY, print=W), -.42, 0, yaw=-80, glad=1), [put(ic_gift, x, -.8, 0, .5) for x in (-1.0, 1.0)], heart_at((0, 0, 2.2), RED, .55)),
    'bulk': lambda: (base('#5b7cff'), [(slab((-1.0 + .72 * i, .15, .18 + .4 * k), (.32, .32, .15), W, r=.04), slab((-1.0 + .72 * i, .15, .35 + .4 * k), (.34, .34, .045), (RED, GOLD, AQUA)[i], r=.03), orb((-1.0 + .72 * i, -.18, .18 + .4 * k), (.07, .02, .07), (RED, GOLD, AQUA)[i], sub=2)) for i in range(3) for k in range((4, 3, 2)[i])], man(who('nat', bag=None), .95, -.6, zoom=.85, arm=.8)),
    'supplier': lambda: (base('#ff9a3c'), put(lambda: truck(RED, .8), -.2, .75, .0), put(lambda: truck(BLUE, .8), .1, -.45)),
    'film': lambda: (base('#4a55c8'), cam(-.85, -.3, 0, 1, 180), man(who('jaew'), .6, .0, glad=1, arm=1), slab((.0, -.95, .35), (.36, .03, .24), NAVY, r=.02), [slab((-.22 + .22 * i, -.99, .62), (.09, .02, .05), (W, K)[i % 2], r=.01, rot=(0, 20, 0)) for i in range(3)]),
    'contest': lambda: (base('#ff5a3c'), slab((0, -.4, .7), (1.2, .4, .05), W, r=.04), man(P(hs='spike', top=BLUE, hair=H0), -.6, .3, arm=.8), man(P(hs='buns', top=GOLD, hair=H1), .6, .3, arm=.8), [put(lambda: sg_somtam(), x, -.45, .75, .5) for x in (-.6, .6)], [orb((x, -.1, 1.9 + .0), (.05, .04, .08), '#8fdcff', sub=2) for x in (-.95, .98)], put(ic_hype, 0, 0, 1.7, .6)),
    'birthday': lambda: (base('#ff5fb0'), man(who('mint'), -.85, .2, glad=1, far=1.1, arm=1.1), man(who('tam'), .85, .2, glad=1, arm=1.1, far=1.1), cake(0, -.45, .0, 1.35)),
    'quarrel': lambda: (base('#7a5cff'), man(who('dej'), -.75, 0, yaw=-50, arm=.9), man(who('sai'), .75, 0, yaw=-130, arm=.3, far=.9), put(lambda: ic_voice(), -.1, -.2, 1.9, .5), bubble(.95, 2.25, '#ffd9e6', .36), drop3(.95, 2.25, RED)),
    'cat': lambda: (base('#5b7cff'), slab((0, 0, .4), (1.2, .5, .4), RED, r=.08), slab((0, 0, .84), (1.3, .58, .05), W, r=.04), kitty(ORA, .1, -.05, .88, 1.15), cup(-1.0, -.2, .88, AQUA, 1)),
    'grandma': lambda: (base('#ff8f5c'), man(P(hs='bun', hair=H4, top=VIO, kind='dress', apron=W, face='glasses', item='spatula'), -.3, 0, arm=.7), cyl((.8, -.4, .36), .42, .3, STEEL, metal=.3), cyl((.8, -.4, .67), .38, .02, ORA), [orb((.7 + .12 * i, -.4, .95 + .24 * i), (.13,) * 3, W, emit=.3, sub=3) for i in range(3)]),
    'gamble': lambda: (base('#5a3fd8'), man(P(hat='wide', hatc=VIO, hs='bob', hair=H1, top='#39406f', face='shade'), -.3, .2, arm=.5), put(ic_gift, .75, -.5, 0, 1.0), put(lambda: ic_gift(), -.95, -.7, 0, .6)),
    'influencerask': lambda: (base('#ff5fb0'), man(CUSTOMER['influencer'][0], 0, 0, arm=.0, far=.8), [heart_at((x, -.2, z), RED, .32) for x, z in ((.9, 2.1), (1.15, 1.6))], cyl((1.0, -.4, .5), .44, .04, W), rod((1.0, -.4, 0), (1.0, -.4, .5), .06, STEEL), cyl((1.0, -.4, .56), .3, .03, AQUA), orb((1.0, -.4, .66), (.2, .2, .12), GOLD)),
    'charity': lambda: (base('#4fa8ff'), slab((0, 0, .45), (.8, .5, .45), BLUE, r=.06), slab((0, -.5, .45), (.3, .02, .26), W, r=.04), heart_at((0, -.56, .45), RED, .42), [slab((-.4 + .27 * i, 0, 1.05 + .06 * (i % 2)), (.1, .24, .3), COLS[i], r=.02, rot=(0, -6 + 5 * i, 0)) for i in range(4)]),
    'repair': lambda: (base('#4fa8ff'), slab((-.3, .1, 1.0), (.65, .45, 1.0), W, r=.1), slab((-.3, -.36, 1.2), (.52, .02, .62), '#9fe4ff', r=.04, emit=.4), [slab((-.3, -.46, .8 + .5 * k), (.5, .08, .025), STEEL, r=.01) for k in range(2)], [cup(-.64 + .34 * i, -.5, .82 + .5 * k, COLS[(i + k) % 6], .75) for i in range(3) for k in range(2)], man(who('keng'), .85, -.4, arm=.8)),
    'traindelay': lambda: (base('#5468b8', 1.9), slab((0, .3, 1.1), (1.75, .5, .8), RED, r=.18), slab((0, -.21, .62), (1.75, .02, .07), GOLD, r=.01), [(slab((-1.1 + 1.1 * i, -.21, 1.3), (.36, .03, .34), '#1c2a6e', r=.06), man((P(hs='bun', hair=H0, top=PINK), P(hs='side', hair=H2, top=GOLD), P(hs='curl', hair=H1, top=AQUA))[i], -1.1 + 1.1 * i, -.18, zoom=.62, z=.72, far=1.1, legs=False)) for i in range(3)]),
    'boatjam': lambda: (base('#2b8df0', 1.9), [put(lambda i=i: rowboat((RED, GOLD, VIO)[i], 1), x, y, .05, .72, yaw) for i, (x, y, yaw) in enumerate(((-.72, .4, 70), (.72, .5, 110), (0, -.65, 92)))], man(who('noi', hat='cone'), -.4, .4, zoom=.7, z=.2)),
    'rooftopparty': lambda: (base('#4a3fc8'), [tower_(x, 1.3, .4, h, c, i) for i, (x, h, c) in enumerate(((-1.2, 1.7, BLUE), (-.3, 2.2, VIO), (.6, 1.6, '#3f6fe0'), (1.3, 1.95, '#5a3fc8')))], TEAM('lin', 'dej'), bulbs((-1.6, -.1, 2.35), (1.6, -.1, 2.35), 11, .07, BULB)),
    'turtle': lambda: (base('#e3c4f4'), turtle_(.1, 0, 1.35), [orb((x, y, .03), (.1, .08, .05), c, sub=2) for x, y, c in ((-1.2, -.7, PINK), (1.2, -.6, AQUA), (.9, -.95, GOLD))]),
    'delay': lambda: (base('#8fb2f5'), slab((0, .5, 2.0), (1.4, .1, .55), '#16235e', r=.06), [slab((-.4, .39, 2.3 - .26 * k), (.75, .01, .06), ('#ffe14a', '#ff6a80')[k % 2], r=.01, emit=.8) for k in range(3)], [orb((.9, .39, 2.3 - .26 * k), (.08, .02, .08), RED, emit=1, sub=2) for k in range(3)], man(who('officer') if 'officer' in CUSTOMER else P(top=W, bot=NAVY), -.6, -.3), slab((.6, -.5, .45), (.3, .2, .4), VIO, r=.08), rod((.6, -.4, .85), (.6, -.4, 1.25), .03, STEEL)),
    'walletback': lambda: (base('#ff7ab0'), [man(CUSTOMER['family'][i], (-.75, .0, .75)[i], (.1, .3, -.1)[i], glad=1, far=1.1, arm=1) for i in range(3)], slab((0, -.95, .2), (.3, .1, .2), RED, r=.06)),
    'tourdeal': lambda: (base('#4f9cff'), put(bus, 0, .7, 0, .85), paper(0, -.6, .75, s=1.5), rod((.3, -.8, .5), (.75, -.9, 1.2), .05, GOLD), star((-.12, -.7, .42), .12, RED)()),
    'kittens': lambda: (base('#ff9a5c'), slab((0, 0, .32), (1.15, .6, .32), BLUE, r=.05), slab((0, 0, .62), (1.05, .5, .03), NAVY, r=.02), [kitty(c, x, -.05, .55, .62, False) for x, c in ((-.5, ORA), (.05, '#ffd25a'), (.65, W))], kitty('#8a94e0', .2, -.95, 0, .6)),
    'criticreturn': lambda: (base('#ffb02e'), man(P(hair=H4, hs='side', top=ORA, face='glasses', item='note'), -.5, 0, glad=1, arm=.6), man(P(hair=H0, hs='bob', top=NAVY, bot=NAVY, print=RED), .5, .1, glad=1, far=1), [star((-.6 + .3 * i, -.1, 2.35), .16, GOLD, emit=.4)() for i in range(5)]),
    'weddingback': lambda: (base('#ff8fc4'), TEAM('jaew', 'ploy'), cake(0, -.8, 0, 1.0), heart_at((0, 0, 2.3), RED, .5)),
    'graduate': lambda: (base('#4f7cff'), man(P(hs='side', hair=H0, top=NAVY, kind='robe', print=GOLD, face='glasses'), 0, 0, glad=1, arm=1.1, far=.3), slab((0, 0, 1.78), (.42, .42, .03), NAVY, r=.02), rod((.36, -.36, 1.78), (.4, -.4, 1.45), .02, GOLD), cyl((-.45, -.5, 1.4), .06, .26, W, rot=(0, 70, 0)), [put(ic_gift, .95, -.5, 0, .5)]),
    'firstshop': lambda: (base('#ff6a5c'), ministall(0, .3, (AQUA, W), .85), man(P(hs='side', hair=H0, top=W, bot=NAVY, apron=BLUE, face='glasses'), 0, -.75, glad=1, arm=1, far=1, zoom=.85), bulbs((-1.1, -.2, 2.2), (1.1, -.2, 2.2), 9, .06, BULB)),
    'letter': lambda: (base('#7a8cff'), slab((0, 0, .9), (1.05, .05, .7), W, r=.04), [rod((q * 1.0, -.07, 1.55), (0, -.07, .85), .03, '#9fb0ea') for q in (-1, 1)], heart_at((0, -.14, .9), RED, .5), slab((.75, -.12, 1.4), (.17, .01, .2), PINK, r=.01)),
    'library': lambda: (base('#4f9cff'), slab((0, .5, 1.0), (1.35, .3, 1.0), '#5f78f0', r=.05), [slab((-1.05 + .23 * i, .18, .5 + .62 * k), (.085, .1, .22), COLS[(i * 2 + k) % 6], r=.015) for i in range(10) for k in range(3) if not (k == 0 and 2 < i < 7)], man(CUSTOMER['kidgang'][0], -.4, -.6, glad=1, arm=1), man(CUSTOMER['kidgang'][1], .5, -.6, glad=1, far=1)),
    'truce': lambda: (base('#5bc0ff'), man(who('boss'), -.55, 0, yaw=-70, glad=1), man(P(hs='spike', hair=H1, top=NAVY), .55, 0, yaw=-110, glad=1, arm=1), rod((.2, -.35, .9), (.2, -.35, 2.4), .035, GOLD), slab((.6, -.35, 2.1), (.4, .02, .26), W, r=.03)),
}
def set_events():
    for u, f in EV.items(): yield u, f'event.{u}', f, (2.0, 2.0, .7, 3.1), dict(shadow=False, el=18, ppu=64, studio=True)
DU = {'lunch': ('jaew', 'mint', RED), 'bargain': ('tong', 'ploy', BLUE), 'cheer': ('ton', 'tam', PINK), 'gossip': ('moo', 'boss', VIO), 'vault': ('yam', 'pim', NAVY), 'rider': ('nat', 'chod', AQUA), 'school': ('aor', 'anna', '#5b7cff'), 'band': ('bo', 'dej', VIO), 'spa': ('sai', 'lin', PINK), 'fixers': ('chai', 'keng', ORA), 'clip': ('fah', 'tle', '#ff6ab0'), 'charcoal': ('dum', 'noi', '#ff6a3c')}
def set_duos():
    for u, (a, b, c) in DU.items():
        def fn(a=a, b=b, c=c): cyl((0, .5, .95), .98, .08, GOLD, rot=(90, 0, 0)); cyl((0, .45, .95), .88, .08, c, rot=(90, 0, 0)); [man(who(n), q * .36, -.05, yaw=-90 + q * 12, glad=1, arm=.3, far=.2, zoom=.92) for n, q in ((a, -1), (b, 1))]
        yield u, f'duo.{u}', fn, (1.15, 1.15, .2, 2.1), dict(shadow=False, el=8, ppu=56, studio=True)
def book_(c): slab((0, 0, .5), (.46, .1, .6), c, r=.05); slab((.04, -.02, .5), (.43, .09, .55), W, r=.02); slab((0, -.1, .5), (.46, .03, .6), c, r=.04)
CARD = {
    'lights': lambda: (rope((-.85, 0, 1.0), (.85, 0, 1.0), .5, .025, NAVY, n=8, bulbs=BULB, size=.13), rope((-.85, .2, .55), (.85, .2, .55), .4, .025, NAVY, n=7, bulbs=BULB[::-1], size=.12)),
    'menu': lambda: (slab((-.3, 0, .5), (.32, .04, .5), RED, r=.04, rot=(0, 0, 14)), slab((.3, 0, .5), (.32, .04, .5), BLUE, r=.04, rot=(0, 0, -14)), [(orb((q * .3, -.12, .72), (.14, .03, .14), GOLD, sub=3), [slab((q * .3, -.1, .42 - .13 * k), (.19, .02, .03), W, r=.008) for k in range(3)]) for q in (-1, 1)]),
    'tables': lambda: [(slab((0, 0, .2 + .3 * k), (.72 - .04 * k, .4, .05), (BLUE, RED, GOLD)[k], r=.04), [rod((q * .5, -.2, .2 + .3 * k), (q * .3, -.2, .04 + .3 * k), .03, STEEL) for q in (-1, 1)]) for k in range(3)],
    'mega': lambda: ic_voice(), 'map': lambda: ([slab((-.48 + .32 * i, 0, .5), (.165, .02, .46), (W, '#d5deff')[i % 2], r=.01, rot=(0, 0, (14, -14)[i % 2])) for i in range(4)], [slab((x, -.1, z), (.1, .02, .08), c, r=.015) for x, z, c in ((-.45, .7, RED), (-.1, .72, GOLD), (.28, .68, BLUE), (-.4, .32, VIO), (.3, .3, PINK))], orb((.02, -.16, .62), (.12, .1, .12), RED), cyl((.02, -.16, .42), .0, .14, RED, r2=.09)),
    'cctv': lambda: (slab((0, 0, .72), (.5, .26, .2), W, r=.08, rot=(0, 14, 0)), cyl((-.52, 0, .86), .17, .06, K, rot=(0, 90, 0)), orb((-.58, 0, .87), (.04, .1, .1), AQUA, emit=.6), orb((-.1, -.28, .86), (.05,) * 3, RED, emit=1.5, sub=2), rod((.2, 0, .5), (.4, 0, .14), .07, STEEL), slab((.46, 0, .1), (.12, .22, .16), STEEL, r=.03)),
    'safe': lambda: (slab((0, 0, .5), (.56, .42, .5), RED, r=.08), slab((0, -.42, .5), (.45, .03, .4), '#ff6a80', r=.05), cyl((.05, -.48, .5), .17, .04, GOLD, rot=(90, 0, 0)), [rod((.05, -.54, .5), (.05 + math.cos(a) * .24, -.54, .5 + math.sin(a) * .24), .03, GOLD) for a in (.5, 2.6, 4.7)], [cyl((.75, -.2, .06 + .11 * k), .15, .045, GOLD) for k in range(3)]),
    'fan': lambda: (Skin(k=.01, rough=.3).ring((0, 0, .72), .5, .04, BLUE, rot=(90, 0, 0)), [orb((math.cos(a) * .24, -.02, .72 + math.sin(a) * .24), (.25, .04, .13), AQUA, rot=(0, -math.degrees(a), 0), sub=3) for a in (0, 2.1, 4.2)], orb((0, -.1, .72), (.1,) * 3, RED), rod((0, .1, .3), (0, .1, 0), .06, W), cyl((0, 0, -.02), .34, .05, BLUE)),
    'uniform': lambda: (sg_tee(), slab((0, -.16, .08), (.22, .02, .03), W, r=.01)),
    'foodlic': lambda: (Skin(k=.04, rough=.3, metal=.3).disc((0, 0, .34), .5, .26, STEEL, r2=.54), cyl((0, 0, .62), .56, .04, '#8fa0e0'), orb((0, 0, .72), (.1,) * 3, RED), star((0, -.55, .34), .2, '#ffe14a')(), [rod((q * .5, 0, .46), (q * .72, 0, .46), .05, RED) for q in (-1, 1)]),
    'drinklic': lambda: [(slab((x, y, z), (.24,) * 3, c, r=.06, rough=.08, emit=.25, rot=(0, 0, a))) for x, y, z, c, a in ((-.3, 0, .24, '#8fdcff', 10), (.28, 0, .24, '#b5e8ff', -14), (0, -.1, .7, '#9fe4ff', 24))],
    'fashionlic': lambda: [(cyl((x, 0, z), .19, .52, c, rot=(0, 90, 0)), cyl((x, 0, z), .07, .56, W, rot=(0, 90, 0))) for x, z, c in ((0, .18, BLUE), (0, .52, RED), (0, .86, GOLD))],
    'gameslic': lambda: (slab((0, 0, .26), (.6, .36, .26), VIO, r=.05), [plush(-.32 + .32 * i, 0, .42, (PINK, GOLD, AQUA)[i], 1.1) for i in range(3)], star((0, -.38, .26), .17, '#ffe14a')()),
    'servicelic': lambda: (put(lambda: thing('wrench', (0, 0, 0)), -.3, 0, .1, 1.9, 90), put(lambda: thing('hammer', (0, 0, 0)), .3, 0, .15, 1.9, 90), star((0, -.15, .2), .22, GOLD)()),
    'deal': lambda: (paper(0, 0, .55, s=1.6), heart_at((.2, -.1, .2), RED, .34), rod((.3, -.2, .5), (.7, -.2, 1.1), .05, BLUE)),
    'news': lambda: (slab((0, 0, .6), (.72, .06, .48), ORA, r=.05), slab((0, -.05, .6), (.64, .02, .4), '#ffe3f2', r=.02), [slab((x, -.1, z), (.2, .01, .14), c, r=.01, rot=(0, a, 0)) for x, z, c, a in ((-.36, .76, AQUA, 6), (.1, .78, GOLD, -5), (-.3, .42, PINK, -6), (.3, .44, W, 4))], [rod((q * .6, .06, .12), (q * .6, .06, -.16), .05, ORA) for q in (-1, 1)]),
    'ticketbook': lambda: ([slab((.06 * k, .1 * (2 - k), .4 + .13 * k), (.6, .03, .3), (VIO, PINK, RED)[2 - k], r=.04, rot=(0, -10, 0)) for k in range(3)], star((.1, -.1, .66), .18, '#ffe14a')()),
    'gong': lambda: ([rod((q * .72, 0, -.05), (q * .72, 0, 1.2), .06, RED) for q in (-1, 1)], rod((-.82, 0, 1.2), (.82, 0, 1.2), .06, RED), cyl((0, 0, .6), .48, .05, GOLD, rot=(90, 0, 0), metal=.3, rough=.25), orb((0, -.06, .6), (.16, .08, .16), '#ffe14a'), rod((.5, -.3, .1), (.75, -.3, .62), .035, W), orb((.48, -.3, .08), (.11,) * 3, RED)),
}
def set_cards():
    for u, f in CARD.items(): yield u, f'card.{u}', f, (.95, .95, .35, 1.4), dict(shadow=False, el=14, ppu=100, studio=True)
def set_stickers():
    for u, l in CUSTOMER.items():
        def fn(l=l):
            n = len(l); cyl((0, .7, .95), 1.12, .04, W, rot=(90, 0, 0)); cyl((0, .66, .95), 1.02, .04, COLS[sum(map(ord, u)) % 6], rot=(90, 0, 0))
            for j, d in enumerate(l): man(d, (j - (n - 1) / 2) * .62, (0, .2, -.15)[j], yaw=-84, glad=1, arm=.2 if d['item'] == 'selfie' else 1.0 if not d['item'] else .35, far=1.05, zoom=.9 if n > 1 else 1.05)
        yield u, f'sticker.{u}', fn, (1.2, 1.2, .25, 2.15), dict(shadow=False, el=8, ppu=66, studio=True)
def set_spec():
    for u, f in SIGNS.items():
        for k in (1, 2):
            def fn(f=f, k=k, u_=u):
                kind = SPEC[u_][k - 1]; c = (VIO, GOLD) if kind == 'premium' else (BLUE if u_ in ('tee', 'meatball', 'insects', 'bag', 'claw', 'smoothie') else RED, W); cyl((0, .4, .42), .78, .06, c[1], rot=(90, 0, 0)); cyl((0, .36, .42), .68, .06, c[0], rot=(90, 0, 0)); put(f, 0, 0, .02, .84)
                if kind == 'premium': [star((x, -.5, z), r, '#ffe14a', emit=.6)() for x, z, r in ((-.3, 1.2, .16), (0, 1.3, .21), (.3, 1.2, .16))]
                else: put(lambda: bolt('#ffe14a', .5, 0), .52, -.6, 1.0)
            yield u, f'spec.{u}-{k}', fn, (.85, .85, .45, 1.6), dict(shadow=False, el=12, ppu=46, studio=True)
SPEC = {k: ('premium', 'quick') for k in SIGNS}; SPEC.update({k: ('quick', 'premium') for k in ('thaitea', 'insects', 'claw', 'phonefix')})

# ---------------------------------------------------------------- festivals: an arch for the entrance, something for both sides, a garland for one cell and a floor sticker
def arch_(c1, c2, top, n=9):
    for q in (-1, 1): cyl((q * 2.0, 0, 1.3), .16, 1.3, c1); [cyl((q * 2.0, 0, .3 + .55 * k), .17, .08, c2) for k in range(5)]; orb((q * 2.0, 0, 2.7), (.22,) * 3, c2, emit=.3)
    for k in range(n): a, b = (math.pi * j / n for j in (k, k + 1)); m = (a + b) / 2; slab((-math.cos(m) * 2.0, 0, 2.6 + math.sin(m) * .75), (.3, .12, .16), (c1, c2)[k % 2], r=.05, rot=(0, -math.degrees(math.atan2(math.cos(m) * .75, math.sin(m) * 2.0)), 0))
    with F((0, -.1, 3.2)): top()
def fest_side(f): return f
def garl(f, n=6): rope((-CW / 2, 0, 3.5), (CW / 2, 0, 3.5), .42, .02, W, n=n); [put(f, -CW / 2 + CW * (i + .5) / n, -.04, 3.5 - .42 * 4 * ((i + .5) / n) * (1 - (i + .5) / n) - .16, 1) for i in range(n)]
def flower(c=PINK, s=1): [orb((math.cos(a) * .13 * s, 0, math.sin(a) * .13 * s), (.1 * s, .05, .1 * s), c, sub=3) for a in (.3 + 1.257 * k for k in range(5))]; orb((0, -.05, 0), (.07 * s,) * 3, '#ffe14a', sub=3)
def jasmine(): Skin(k=.02, rough=.6).ring((0, 0, .5), .42, .12, W, rot=(90, 0, 0)); orb((0, 0, .02), (.12,) * 3, RED); [orb((0, 0, -.16 - .14 * k), (.07,) * 3, (W, W, RED)[k], sub=3) for k in range(3)]
def pumpkin(s=1):
    with F((0, 0, 0), zoom=s): [orb((math.cos(a) * .2, math.sin(a) * .2, .34), (.26, .26, .34), ORA, sub=3) for a in (1.05 * k for k in range(6))]; rod((0, 0, .62), (.06, 0, .84), .06, VIO); [orb((q * .17, -.42, .42), (.07, .05, .08), '#ffe14a', emit=1.4, sub=2) for q in (-1, 1)]; slab((0, -.44, .22), (.17, .04, .035), '#ffe14a', r=.02, emit=1.4)
def ghost(s=1):
    with F((0, 0, 0), zoom=s): g = Skin(k=.08, rough=.6, emit=.35); g.tube([(0, 0, .2), (0, 0, .85)], [.36, .32], W); [g.ell((math.cos(a) * .26, math.sin(a) * .26, .06), .13, W) for a in (1.05 * k for k in range(6))]; [orb((q * .12, -.31, .88), (.05, .03, .08), K, sub=3) for q in (-1, 1)]; orb((0, -.32, .7), (.06, .03, .05), '#ff8fc4', sub=3)
def krathong(s=1):
    with F((0, 0, 0), zoom=s): [orb((math.cos(a) * .42, math.sin(a) * .42, .14), (.24, .16, .12), (PINK, '#ff9fd8')[k % 2], rot=(0, 0, math.degrees(a)), sub=3) for k, a in enumerate(.628 * k for k in range(10))]; cyl((0, 0, .14), .36, .12, '#16a8c8'); [orb((math.cos(a) * .2, math.sin(a) * .2, .32), (.1,) * 3, (GOLD, W)[k % 2], sub=3) for k, a in enumerate(1.05 * k for k in range(6))]; rod((0, 0, .3), (0, 0, .78), .05, W); orb((0, 0, .9), (.06, .06, .12), '#ffb02e', emit=2.5, sub=3)
def gun(): slab((0, 0, .4), (.5, .16, .2), AQUA, r=.08); slab((-.22, 0, .12), (.11, .12, .2), PINK, r=.05); cyl((.1, 0, .72), .2, .18, '#8fdcff'); cyl((.6, 0, .42), .06, .12, ORA, rot=(0, 90, 0)); [orb((.85 + .16 * i, 0, .46 + .05 * i), (.06,) * 3, '#8fdcff', sub=2) for i in range(3)]
def pail(): cyl((0, 0, .3), .34, .3, BLUE, r2=.44); orb((0, 0, .56), (.4, .4, .08), '#8fdcff'); [orb((x, 0, z), (.07, .06, .1), '#8fdcff', sub=2) for x, z in ((-.3, .86), (.1, .98), (.35, .8))]
def cracker(): [cyl((0, -.0, 1.7 - .2 * k), .09, .085, RED, rot=(0, 60 * (-1) ** k, 0)) for k in range(8)]; rod((0, 0, 1.9), (0, 0, .2), .03, GOLD)
def redlamp(): orb((0, 0, .62), (.46, .46, .4), RED, emit=.35); [cyl((0, 0, z), .2, .05, GOLD) for z in (1.02, .22)]; rod((0, 0, .2), (0, 0, -.1), .05, GOLD)
def rocket(): cyl((0, 0, .9), .13, .42, RED); cyl((0, 0, 1.45), .17, .16, GOLD, r2=.0); rod((0, .05, 0), (0, .05, .8), .035, W); [star((x, -.1, z), .13, c, emit=.8)() for x, z, c in ((-.36, 1.5, GOLD), (.36, 1.3, AQUA), (.3, 1.75, PINK))]
def toy(): [slab((x, 0, z), (.22, .2, .2), c, r=.05) for x, z, c in ((-.26, .2, RED), (.26, .2, BLUE), (0, .62, GOLD))]; plush(0, 0, .82, PINK, 1.1)
def beachball(): [orb((0, 0, .42), (.42,) * 3, W, rough=.2), [orb((math.cos(a) * .06, math.sin(a) * .06, .42), (.385, .385, .385), c, rough=.2) for a, c in ((-1.0, RED), (1.2, GOLD), (3.3, BLUE))]]
def cup_tea(): sg_coffee()
def tie(): slab((0, 0, 1.0), (.12, .06, .1), BLUE, r=.03); Skin(k=.02, rough=.5).tube([(0, 0, .9), (0, 0, .35), (0, 0, .12)], [.09, .19, .03], BLUE); [slab((0, -.18, .7 - .2 * k), (.13, .02, .03), GOLD, r=.01, rot=(0, 24, 0)) for k in range(2)]
def veggie(): rod((0, 0, 0), (0, 0, 1.9), .04, RED); sheet_at((.04, 0, 1.85), [(0, 0), (.72, -.22), (0, -.6)], '#ffd21a', emit=.3); g = Skin(k=.05, rough=.5); g.tube([(-.4, -.1, .4), (-.4, -.1, .05)], [.15, .03], ORA); g.ell((.36, -.1, .22), (.22, .2, .2), RED)
FEST = { # colours of the arch, its crest, side piece, garland piece
    'newyear': (VIO, GOLD, lambda: star((0, 0, .5), .5, GOLD)(), rocket, lambda: star((0, 0, 0), .16, '#ffe14a')()), 'kidsday': (BLUE, GOLD, lambda: sg_balloon(), toy, lambda: orb((0, 0, 0), (.13, .1, .16), COLS[int(CUR[-1].translation.x * 7) % 6], sub=3)),
    'chinesenewyear': (RED, GOLD, redlamp, cracker, lambda: put(redlamp, 0, 0, -.2, .3)), 'valentine': (PINK, W, lambda: heart('#ff3d6e'), lambda: (heart('#ff3d6e', .5), heart_at((.35, -.2, .9), PINK, .5)), lambda: heart_at((0, 0, 0), '#ff3d6e', .3)),
    'songkran': (AQUA, PINK, gun, pail, lambda: flower(PINK, 1.1)), 'holiday': (AQUA, GOLD, beachball, beachball, lambda: slab((0, 0, 0), (.13, .02, .11), COLS[int(CUR[-1].translation.x * 7) % 6], r=.02)),
    'vegfest': ('#ffd21a', RED, lambda: star((0, 0, .5), .48, RED)(), veggie, lambda: sheet_at((-.14, 0, .14), [(0, 0), (.28, 0), (.14, -.34)], '#ffd21a', emit=.3)), 'halloween': (ORA, VIO, lambda: pumpkin(1.1), ghost, lambda: put(pumpkin, 0, 0, -.16, .3)),
    'loykrathong': (VIO, PINK, krathong, krathong, lambda: (orb((0, 0, 0), (.13, .13, .17), '#ffe9a0', emit=1.2, sub=3))), 'mothersday': ('#8fb8ff', W, jasmine, jasmine, lambda: flower(W, 1.1)), 'fathersday': (BLUE, GOLD, lambda: flower('#ffc21a', 3), tie, lambda: flower('#ffc21a', 1.1)),
}
def set_festivals():
    for u, (a, b, top, side, g) in FEST.items():
        yield u, f'fest.{u}.arch', lambda a=a, b=b, t=top: arch_(a, b, t), (2.5, 3.0, .5, 4.0), dict(shadow=True)
        yield u, f'fest.{u}.side', lambda f=side, z=1.5 if u in ('fathersday', 'chinesenewyear', 'newyear') else 1.25: put(f, 0, 0, 0, z), (1.5, 2.6, .9, 2.7), dict(shadow=True)
        yield u, f'fest.{u}.swag', lambda g=g: garl(g), (1.75, 1.75, .3, 3.2), dict(shadow=False)
PROJ = {
    'stage': lambda: (slab((0, 0, .2), (1.35, .8, .2), VIO, r=.06), slab((0, -.82, .2), (1.28, .02, .1), PINK, r=.01, emit=.6), [rod((q * 1.25, .6, .3), (q * 1.25, .6, 2.1), .06, GOLD) for q in (-1, 1)], stripes(0, .7, 2.2, 1.35, .7, (RED, W), 9, a=18, skirt=.12), slab((0, .68, 1.2), (1.2, .04, .75), '#3a1fa8', r=.04), star((0, .5, .95), .34, '#ffe14a')(), rod((0, -.2, .4), (0, -.2, 1.1), .03, STEEL), orb((0, -.2, 1.16), (.08,) * 3, STEEL)),
    'bench': lambda: (slab((0, 0, .38), (1.4, .28, .06), BLUE, r=.04), slab((0, .28, .74), (1.4, .06, .2), BLUE, r=.04), [slab((q * 1.1, 0, .18), (.06, .24, .18), W, r=.02) for q in (-1, 0, 1)], [put(planter, q * 1.75, 0, 0, .9) for q in (-1, 1)]),
    'arch': lambda: (arch_(RED, GOLD, lambda: star((0, 0, .5), .46, GOLD)()), bulbs((-1.9, -.2, 2.6), (1.9, -.2, 2.6), 13, .08, BULB)),
    'playground': lambda: (slab((0, 0, .02), (1.5, 1.1, .03), '#8f7bff', r=.2), [rod((x, y, 0), (x, y, 1.5), .06, GOLD) for x in (-1.0, -.4) for y in (.1, .7)], slab((-.7, .4, 1.0), (.36, .36, .05), BLUE, r=.03), parasol((-.7, .4, 1.55), .62, .45, (GOLD, VIO), 8), Skin(k=.01, rough=.25).tube([(-.4, .3, 1.02), (.2, .1, .62), (.8, -.1, .2), (1.15, -.2, .14)], [.2, .2, .2, .18], RED, flat=.35) if 0 else slab((.3, .1, .56), (.78, .24, .04), RED, r=.04, rot=(0, 34, 0)), slab((.3, -.14, .64), (.78, .03, .1), '#ff7a8c', r=.02, rot=(0, 34, 0)), [rod((-.98 + .15 * 0, .1, .25 * k), (-.98, .7, .25 * k), .03, W) for k in range(1, 5)], [orb((x, -.7, .16), (.16,) * 3, c) for x, c in ((-.9, PINK), (-.4, AQUA))]),
    'mural': lambda: (slab((0, 0, .85), (1.7, .12, .85), W, r=.04), slab((0, -.13, .5), (1.6, .01, .42), '#6ea0ff', r=.01), orb((1.0, -.13, 1.3), (.26, .03, .26), GOLD), [orb((x, -.14, z), (r_, .03, r_ * .7), c) for x, z, r_, c in ((-1.1, .75, .34, PINK), (-.4, .6, .42, VIO), (.5, .68, .38, AQUA))], star((-.6, -.15, 1.35), .2, RED)(), heart_at((.2, -.15, 1.25), RED, .36), [(cyl((x, -.6, .14), .14, .14, c), cyl((x, -.6, .28), .12, .01, mix(c, W, .4))) for x, c in ((-1.0, RED), (-.6, GOLD), (1.1, BLUE))]),
    'tower': lambda: (slab((0, 0, .14), (.62, .62, .14), '#a9b4ff', r=.05), slab((0, 0, 1.25), (.4, .4, 1.1), BLUE, r=.05), slab((0, 0, 2.45), (.52, .52, .36), W, r=.05), cyl((0, -.6, 2.4), .42, .05, GOLD, rot=(66, 0, 0)), cyl((0, -.64, 2.42), .36, .05, '#fff2a0', rot=(66, 0, 0), emit=.8), rod((0, -.71, 2.43), (0, -.61, 2.67), .03, K), rod((0, -.71, 2.43), (.17, -.73, 2.38), .03, K), parasol((0, .12, 2.95), .58, .8, (RED, GOLD), 8), star((0, 0, 3.8), .15, '#ffe14a')(), [slab((0, -.42, .7 + .6 * k), (.13, .02, .18), '#ffe58a', r=.04, emit=.7) for k in range(2)]),
}
def set_projects():
    for u, f in PROJ.items(): yield u, f'proj.{u}', f, (2.5, 3.0, .9, 3.9 if u in ('arch', 'tower') else 2.8), dict(shadow=True)
SETS.update(events=set_events, duos=set_duos, cards=set_cards, stickers=set_stickers, spec=set_spec, festivals=set_festivals, projects=set_projects)
