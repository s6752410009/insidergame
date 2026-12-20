"""The people of the market: one small body, dressed by a list. 28 customers (some come as a group), 24 staff, and their walks.
A person is dict(hair, hs=hair style, skin, top, bot, kind='' | 'dress' | 'skirt' | 'robe', hat, face, bag, item, k=size, apron, print)."""
SKIN = ('#ffc9a3', '#f2ab7c', '#d98a5c', '#ffd9bd', '#b96f4a')
H0 = '#2a2340'; H1 = '#3a2a7e'; H2 = '#1c2a5e'; H3 = '#ff5f9a'; H4 = '#e6ebff'; H5 = '#b9c2e6'
def P(**k): d = dict(hair=H0, hs='short', skin=SKIN[0], top=RED, bot=NAVY, kind='', hat=None, face=None, bag=None, item=None, k=1.0, apron=None, print=None, shoe=W, hatc=RED); d.update(k); return d

CUSTOMER = {
    'auntie': [P(hair=H2, hs='curl', top='#ff5fb0', bot=VIO, kind='robe', print=W, bag='basket')],
    'student': [P(top=W, bot=NAVY, hs='short', bag='pack', bagc=BLUE, k=.92), P(top=W, bot=NAVY, hs='pony', kind='skirt', bag='pack', bagc=PINK, k=.9), P(top=W, bot=NAVY, hs='spike', hair=H1, bag='cross', bagc=GOLD, k=.95, face='glasses')],
    'couple': [P(top=BLUE, hs='side', bot='#16307a'), P(top=PINK, kind='dress', hs='long', item='balloon')],
    'kidgang': [P(top=GOLD, bot=RED, hs='bowl', k=.72, item='balloon'), P(top=AQUA, kind='dress', hs='buns', k=.68, item='lolly')],
    'office': [P(top=W, bot='#39406f', kind='skirt', hs='bob', face='glasses', bag='tote', bagc=RED)],
    'foodie': [P(top=ORA, bot='#39406f', hs='side', face='glasses', k=1.05, item='note')],
    'fashionista': [P(top='#ff2e88', bot=W, kind='dress', hair=H3, hs='long', face='shade', bag='tote', bagc=GOLD)],
    'biker': [P(top='#39406f', bot='#1c2a5e', hat='helmet', hatc=RED, face='goggle', print=GOLD)],
    'grandpa': [P(hair=H4, hs='bald', top=BLUE, bot='#39406f', face='mous', item='cane', k=.95)],
    'backpacker': [P(hair='#ffb02e', hs='bun', skin=SKIN[3], top='#ff5f4a', bot='#4d72f2', bag='pack', bagc=VIO, big=1, face='beard')],
    'influencer': [P(hair='#ff9fd0', hs='pony', top=W, bot=PINK, kind='skirt', item='selfie')],
    'gamer': [P(hair=H1, hs='spike', top=VIO, bot='#1c2a5e', hat='phones', hatc=AQUA, print=AQUA, item='plush')],
    'singer': [P(hair=H2, hs='side', top=RED, bot=W, face='shade', item='mic', print=GOLD)],
    'nightnurse': [P(top=W, bot=W, kind='dress', hs='bun', hat='nurse', hatc=W, print=RED)],
    'taxidriver': [P(hair=H5, hs='short', top=BLUE, bot='#39406f', hat='cap', hatc=GOLD, face='mous', k=1.04)],
    'family': [P(top=RED, bot=NAVY, hs='short', k=1.05), P(hair=H4, hs='bun', top=VIO, kind='robe', print=W, k=.9, face='glasses'), P(top=GOLD, bot=BLUE, hs='bowl', k=.66, item='balloon')],
    'vip': [P(hair=H0, hs='curl', top='#7a2fe0', kind='dress', face='shade', bag='tote', bagc=GOLD, hat='wide', hatc='#5a1fb0')],
    'trainfan': [P(hair=H2, hs='short', top='#2f6bff', bot='#39406f', hat='officer', hatc=RED, item='camera', face='glasses')],
    'boatman': [P(skin=SKIN[2], top='#1f4fd8', bot=RED, hat='cone', hatc=GOLD, item='paddle')],
    'mallgirl': [P(top='#16307a', bot='#16307a', kind='skirt', hs='bun', print=PINK, item='cup')],
    'surfer': [P(hair='#ffcf4a', hs='spike', skin=SKIN[4], top=AQUA, bot=ORA, item='board')],
    'pilot': [P(top=W, bot='#1c2a5e', hat='officer', hatc='#1c2a5e', print=GOLD, item='case')],
    'raincoat': [P(top=GOLD, bot=BLUE, kind='robe', hat='hood', hatc=GOLD)],
    'celeb': [P(hair=H2, hs='long', top='#39406f', bot=W, hat='cap', hatc=W, face='mask', bag='tote', bagc=VIO)],
    'critic': [P(hair=H0, hs='side', top='#1c2a5e', bot='#1c2a5e', print=RED, face='glasses', item='note')],
    'festgoer': [P(hair=H3, hs='spike', top=GOLD, bot=VIO, hat='party', hatc=AQUA, print=RED, item='balloon')],
    'collector': [P(hair=H2, hs='bob', top=AQUA, bot=NAVY, bag='cross', bagc=PINK, item='book', print=GOLD)],
    'mayor': [P(hair=H5, hs='side', top=W, bot='#39406f', print='sash', face='glasses', k=1.06, item='bags')],
}
STAFF = {
    'jaew': P(hs='curl', hair=H2, top=RED, apron=W, item='spatula', k=1.04), 'mint': P(hs='buns', hair=H3, top=W, apron='#ff8fc4', item='cup'),
    'tong': P(hs='bald', hair=H5, top=GOLD, bot=NAVY, face='mous', item='calc', k=1.06), 'ploy': P(hs='long', hair='#ff7a5f', top=VIO, kind='dress', item='tape'),
    'chod': P(hat='helmet', hatc=GOLD, top=ORA, print=W, face='mous', hair=H5, item='hammer'), 'ton': P(hs='spike', top=W, bot=NAVY, item='mega', k=.92),
    'moo': P(hs='curl', hair='#e0306a', top='#ff2e88', kind='robe', print=GOLD, item='fan'), 'yam': P(hat='officer', hatc=NAVY, top='#4d72f2', bot='#1c2a5e', hair=H4, face='mous', item='torch'),
    'aor': P(hs='bob', top=W, bot=RED, kind='skirt', face='glasses', item='book'), 'nat': P(hat='helmet', hatc=PINK, top=PINK, bot='#39406f', bag='box', bagc=RED),
    'bo': P(hs='long', hair=H1, top=AQUA, bot='#1c2a5e', item='guitar'), 'sai': P(hs='bun', hair=H4, top='#c9b3ff', kind='robe', print=W, k=.92, item='towel'),
    'dej': P(hs='side', hair='#35c6ff', top='#1c2a5e', bot=W, hat='phones', hatc=RED, face='shade', item='mic', print=AQUA), 'keng': P(hat='cap', hatc=BLUE, top=BLUE, bot=BLUE, print=GOLD, item='wrench'),
    'fah': P(hs='pony', hair='#ff5f9a', top=GOLD, bot=W, kind='skirt', item='selfie'), 'dum': P(hs='short', skin=SKIN[4], top='#39406f', apron=RED, item='tongs', hat='band', hatc=RED, k=1.06),
    'noi': P(hair=H4, skin=SKIN[2], top=BLUE, bot=NAVY, hat='cone', hatc=GOLD, face='mous', item='paddle'), 'chai': P(hat='officer', hatc=RED, top=W, bot=NAVY, print=GOLD, item='flag'),
    'lin': P(hs='bun', hair=H0, top='#1c2a5e', bot='#1c2a5e', kind='skirt', print=GOLD, item='note'), 'tle': P(hs='spike', hair='#ffcf4a', skin=SKIN[4], top=ORA, bot=AQUA, print=W, item='cup'),
    'anna': P(hs='bob', hair='#ffb02e', skin=SKIN[3], top=VIO, bot=W, kind='skirt', hat='wide', hatc=W, item='flag'), 'pim': P(hs='long', hair=H2, top=BLUE, bot=NAVY, kind='skirt', face='glasses', item='calc'),
    'tam': P(hs='bowl', top=RED, bot=BLUE, k=.74, item='plush'), 'boss': P(hs='curl', hair='#8b2fd0', top=RED, kind='dress', face='shade', item='fan', print=GOLD, k=1.05),
}
KEEPER = {'food': P(hat='chef', hatc=W, top=W, apron=RED, item='spatula'), 'drink': P(hs='buns', hair=H1, top=GOLD, apron=ORA, item='cup'), 'fashion': P(hs='long', hair=H2, top=BLUE, kind='dress', item='tape'),
          'games': P(hat='cap', hatc=PINK, top=VIO, bot=W, print=GOLD, item='mega'), 'service': P(hs='bob', top=AQUA, bot=NAVY, apron=W, item='towel')}

def thing(n, p, c=None):
    """what is held in the near hand, at p"""
    x, y, z = p
    with F((x, y, z)):
        if n == 'balloon': rod((0, 0, 0), (0, 0, .75), .014, W); orb((0, 0, 1.0), (.24, .24, .29), RED, rough=.12, emit=.15)
        elif n == 'lolly': rod((0, 0, -.1), (.03, 0, .22), .018, W); orb((.04, 0, .32), (.12, .12, .12), PINK)
        elif n == 'cup': cyl((.03, 0, .08), .075, .13, ORA, r2=.1); cyl((.03, 0, .22), .11, .02, W); rod((.03, 0, .2), (.08, 0, .4), .018, RED)
        elif n == 'note': slab((.04, 0, .1), (.03, .13, .17), RED, r=.02); slab((.005, 0, .1), (.01, .11, .15), W, r=.005)
        elif n == 'book': slab((.04, 0, .1), (.05, .15, .19), VIO, r=.02); orb((.1, 0, .12), (.02, .07, .07), GOLD)
        elif n == 'cane': rod((.04, 0, .06), (.06, 0, -.5), .03, RED)
        elif n == 'selfie': a = -.34; rod((0, 0, 0), (.3, a, .55), .02, STEEL); slab((.33, a, .64), (.03, .09, .16), K, r=.02); slab((.295, a, .64), (.01, .07, .13), AQUA, r=.004, emit=.8); orb((.365, a + .04, .73), (.01, .025, .025), AQUA, emit=.6, sub=2)
        elif n == 'plush': orb((.08, 0, .06), (.17, .17, .17), PINK, rough=.8); orb((.1, 0, .28), (.14, .14, .13), PINK, rough=.8); [orb((.08, q * .11, .4), (.05, .05, .06), PINK, rough=.8) for q in (-1, 1)]; [orb((.22, q * .05, .3), (.02, .02, .03), K) for q in (-1, 1)]
        elif n == 'mic': rod((0, 0, -.05), (.05, 0, .16), .035, K); orb((.06, 0, .22), (.07,) * 3, STEEL)
        elif n == 'camera': slab((.08, .1, .12), (.07, .17, .11), K, r=.03); cyl((.17, .1, .12), .08, .05, STEEL, rot=(0, 90, 0))
        elif n == 'paddle': rod((0, 0, -.5), (0, 0, .75), .03, GOLD); slab((0, 0, .95), (.03, .12, .24), RED, r=.02)
        elif n == 'board': orb((-.05, -.06, .12), (.1, .07, .85), RED, rough=.25); orb((-.05, -.085, .12), (.04, .06, .8), W, rough=.25)
        elif n == 'case': slab((-.12, 0, -.3), (.2, .12, .24), RED, r=.05); rod((-.12, 0, -.05), (0, 0, .02), .02, STEEL)
        elif n == 'bags': [slab((.0, q * .09, -.2), (.13, .06, .16), c_, r=.02) for q, c_ in ((-1, PINK), (1, GOLD))]
        elif n == 'spatula': rod((0, 0, -.05), (.05, 0, .32), .022, K); slab((.07, 0, .44), (.02, .08, .12), STEEL, r=.01)
        elif n == 'calc': slab((.05, 0, .1), (.03, .12, .17), K, r=.02); slab((.085, 0, .19), (.01, .09, .05), AQUA, r=.003, emit=.6); [slab((.085, (j - 1) * .065, .08 - .06 * i), (.01, .022, .02), W, r=.003) for i in range(3) for j in range(3)]
        elif n == 'tape': cyl((.05, 0, .08), .11, .05, GOLD, rot=(90, 0, 0)); rod((.1, 0, .0), (.12, 0, -.3), .025, W)
        elif n == 'hammer': rod((0, 0, -.1), (.04, 0, .34), .03, RED); slab((.05, 0, .4), (.14, .06, .06), STEEL, r=.02)
        elif n == 'mega': cyl((.16, 0, .12), .06, .16, W, r2=.19, rot=(0, 90, 0)); cyl((.33, 0, .12), .2, .02, RED, rot=(0, 90, 0))
        elif n == 'fan': sheet([(0, 0), (-.26, .16), (-.18, .3), (0, .36), (.18, .3), (.26, .16)], RED) if 0 else [slab((.03, math.sin(a) * .2, .04 + math.cos(a) * .2), (.015, .05, .2), (RED, GOLD)[i % 2], r=.01, rot=(-math.degrees(a), 0, 0)) for i, a in enumerate((-.9, -.45, 0, .45, .9))]
        elif n == 'torch': cyl((.12, 0, .04), .05, .13, K, rot=(0, 90, 0)); cyl((.27, 0, .04), .06, .04, GOLD, r2=.08, rot=(0, 90, 0), emit=1.2)
        elif n == 'guitar': slab((.12, .16, -.02), (.06, .2, .16), RED, r=.06, rot=(18, 0, 0)); rod((.14, 0, .02), (.12, -.46, .22), .035, GOLD); cyl((.19, .16, -.02), .07, .01, K, rot=(0, 90, 0))
        elif n == 'towel': slab((.04, 0, .08), (.1, .14, .05), W, r=.04); slab((.04, 0, .16), (.1, .14, .04), PINK, r=.03)
        elif n == 'wrench': rod((0, 0, -.06), (.04, 0, .3), .03, STEEL); [slab((.05, q * .06, .4), (.025, .03, .08), STEEL, r=.01) for q in (-1, 1)]
        elif n == 'tongs': [rod((0, 0, 0), (.1, q * .05, .4), .02, STEEL) for q in (-1, 1)]; orb((.12, 0, .44), (.09,) * 3, ORA)
        elif n == 'flag': rod((0, 0, -.1), (.02, 0, .7), .018, W); slab((.02, .16, .58), (.012, .16, .11), RED, r=.005)
        elif n == 'stick': rod((0, 0, -.1), (.08, 0, .42), .018, GOLD); [orb((.02 + .026 * i, 0, .1 + .11 * i), (.075,) * 3, ORA, sub=3) for i in range(3)]

def body(d, t=0, walk=0, arm=0, far=0, glad=0, cheer=0, look=0, legs=True):
    """t = step of the walk 0..1; arm / far = how high the near and far hands are; glad = happy closed eyes"""
    s = math.sin(t * 6.2832) * walk; hop = abs(math.cos(t * 6.2832)) * .05 * walk + cheer; c, bt, hc, sk = d['top'], d['bot'], d['hair'], d['skin']; kd = d['kind']
    with F((0, 0, cheer), zoom=d['k']):
        g = Skin(k=.05, rough=.6)
        if legs:
            for q in (-1, 1): e = s * .2 * q; up = max(0, -math.cos(t * 6.2832) * q) * .07 * walk; g.tube([(0, q * .11, .46 + hop * .5), (e, q * .12, .1 + up)], [.105, .085], sk if kd in ('dress', 'skirt') else bt); g.ell((e + .05, q * .12, .06 + up), (.14, .09, .07), d['shoe'])
        b = hop if not cheer else 0
        with F((0, 0, b)):
            if kd == 'dress': g.tube([(0, 0, .86), (0, 0, .36)], [.17, .33], c)
            elif kd == 'robe': g.tube([(0, 0, .84), (0, 0, .4)], [.2, .28], c)
            elif kd == 'skirt': g.tube([(0, 0, .82), (0, 0, .6)], [.2, .205], c); g.tube([(0, 0, .56), (0, 0, .4)], [.2, .3], bt, k=.02)
            else: g.tube([(0, 0, .82), (0, 0, .5)], [.2, .215], c)
            if d['apron']: g.paint((.2, 0, .56), (.14, .2, .26), d['apron'], w=.012); g.ring((0, 0, .66), .2, .028, d['apron'])
            pr = d['print']
            if pr == 'sash': g.tube([(.15, .2, .88), (.24, 0, .68), (.17, -.2, .5)], .045, RED)
            elif pr and kd in ('robe',): [g.ell((math.cos(a) * .24, math.sin(a) * .24, z), .05, pr, op='paint', w=.01) for a, z in ((-.6, .74), (.1, .62), (.8, .75), (-.9, .5), (.6, .48), (1.8, .6), (2.9, .7), (3.5, .5), (4.4, .62))]
            elif pr: g.tube([(.2, 0, .84), (.245, 0, .56)], [.035, .045], pr, k=.01)
            for q in (-1, 1):
                a = arm if q < 0 else far; sw = -.14 * s * q * (1 - min(1, a)); h = (.1 + .2 * min(a, 1) + sw, q * (.34 - .05 * min(a, 1)), .54 + .5 * a); g.tube([(0, q * .2, .82), (.05 + sw * .4, q * .33, .7 + .12 * a), h], [.085, .075, .07], c); g.ell(h, .085, sk)
                if q < 0 and d['item']: thing(d['item'], (h[0] + .06, h[1], h[2] + .04))
            bg = d['bag']; bc = d.get('bagc', RED)
            if bg == 'pack': z = .12 * d.get('big', 0); g.box((-.27, 0, .7 + z), (.14, .2, .22 + z), bc, r=.08); [g.tube([(-.1, q * .14, .9), (.16, q * .15, .84), (.12, q * .16, .62)], .03, bc) for q in (-1, 1)]
            elif bg == 'cross': g.tube([(.1, .19, .9), (.22, -.05, .7), (.08, -.24, .5)], .03, bc); g.box((-.02, -.3, .44), (.13, .07, .1), bc, r=.04)
            elif bg == 'tote': slab((.0, .44, .36), (.17, .06, .15), bc, r=.04); rod((-.09, .42, .48), (0, .36, .6), .016, bc); rod((.09, .42, .48), (0, .36, .6), .016, bc)
            elif bg == 'basket': cyl((.04, .42, .36), .13, .1, AQUA, r2=.17); [orb((.04 + .08 * math.cos(a), .42 + .08 * math.sin(a), .48), (.07,) * 3, x) for a, x in ((0, RED), (2.1, ORA), (4.2, GOLD))]
            elif bg == 'box': slab((-.36, 0, .78), (.22, .26, .26), bc, r=.04); slab((-.36, -.265, .8), (.12, .01, .1), W, r=.005)
            with F((0, 0, 1.2), yaw=look, pit=8 * glad): head(d, sk, hc, glad)

def head(d, sk, hc, glad=0):
    h = Skin(k=.04, rough=.5); hs = d['hs']; hat = d['hat']; fc = d['face']; h.ell((0, 0, 0), (.36, .37, .35), sk)
    if hs != 'bald':
        h.ell((-.06, 0, .07), (.37, .4, .34), hc, k=.02, clip=((-9, -9, -.02), (.14, 9, 9))); h.ell((-.17, 0, 0), (.28, .375, .34), hc, k=.03)
        if hat not in ('helmet', 'hood'): h.ell((.13, 0, .23), (.235, .33, .12), hc, k=.05); h.ell((.2, -.12 if hs != 'side' else .14, .22), (.16, .17, .09), hc, k=.04)
    else: h.ell((-.2, 0, -.04), (.22, .385, .2), hc, k=.03)
    if hs == 'long': h.tube([(-.2, 0, 0), (-.26, 0, -.38)], [.3, .2], hc)
    elif hs == 'bob': h.tube([(-.16, 0, 0), (-.16, 0, -.2)], [.33, .3], hc)
    elif hs == 'buns': [h.ell((-.08, q * .3, .3), .15, hc) for q in (-1, 1)]
    elif hs == 'bun': h.ell((-.2, 0, .38), .17, hc)
    elif hs == 'pony': h.tube([(-.32, 0, .18), (-.54, 0, .1), (-.56, 0, -.26)], [.11, .13, .04], hc)
    elif hs == 'curl' and hat: [h.ell((-.12, q * .36, -.06 - .14 * j), .14, hc) for q in (-1, 1) for j in (0, 1)]
    elif hs == 'curl': [h.ell((-.06 + math.cos(a) * .2, math.sin(a) * .3, .22 + .1 * math.cos(a * 2)), .17, hc) for a in (0.6, 1.6, 2.6, 3.7, 4.7, 5.7)]; [h.ell((-.12, q * .34, -.02), .15, hc) for q in (-1, 1)]; h.ell((-.06, 0, .38), .18, hc)
    elif hs == 'spike' and hat not in ('helmet', 'cap'): [h.tube([(-.05 + .1 * i, q * .12, .25), (.0 + .13 * i, q * .2, .46)], [.12, .02], hc) for i in (-1, 0, 1) for q in (-1, 1)]
    elif hs == 'bowl': h.ell((.02, 0, .12), (.37, .4, .25), hc, clip=((-9, -9, -.02), (9, 9, 9)), k=.02)
    for q in (-1, 1):
        if fc in ('shade', 'goggle'): break
        if glad: Skin(k=.01, vox=.016).tube([(.33, q * .14 - .06, 0), (.35, q * .14, .04), (.33, q * .14 + .06, 0)], .017, K)
        else: orb((.325, q * .14, 0), (.04, .055, .075), K, sub=3); orb((.36, q * .14 - .015, .03), (.012, .02, .025), W, emit=1, sub=2)
    for q in (-1, 1): h.ell((.3, q * .22, -.11), (.06, .06, .04), '#ff8f9a', op='paint')
    if fc != 'mask':
        if glad: Skin(k=.01, vox=.018).ell((.335, 0, -.14), (.03, .075, .055), '#a8324a', clip=((-9, -9, -9), (9, 9, .02)))
        else: Skin(k=.01, vox=.016).tube([(.34, -.07, -.13), (.355, 0, -.155), (.34, .07, -.13)], .018, '#a8324a')
    if fc == 'shade': slab((.35, 0, .01), (.05, .27, .08), '#1a1c44', r=.03); slab((.4, -.12, .035), (.005, .05, .015), '#8fb0ff', r=.002, emit=.6)
    elif fc == 'goggle': [cyl((.34, q * .14, .02), .11, .04, STEEL, rot=(0, 90, 0)) or orb((.38, q * .14, .02), (.03, .085, .085), AQUA, rough=.05) for q in (-1, 1)]
    elif fc == 'glasses': m = Skin(k=.01, vox=.016, rough=.3); [m.ring((.37, q * .14, 0), .1, .016, RED, rot=(0, 90, 0)) for q in (-1, 1)]; m.tube([(.38, -.04, 0), (.38, .04, 0)], .015, RED)
    elif fc == 'mous': h.ell((.35, 0, -.085), (.04, .12, .03), hc, k=.01)
    elif fc == 'beard': h.ell((.2, 0, -.2), (.18, .24, .13), hc, k=.02)
    elif fc == 'mask': h.ell((.2, 0, -.14), (.19, .26, .12), W, k=.01)
    q = d['hatc']
    if hat == 'cap': h.ell((-.02, 0, .14), (.4, .42, .28), q, clip=((-9, -9, 0), (9, 9, 9))); h.ell((.36, 0, .17), (.22, .26, .035), q)
    elif hat == 'chef': h.disc((-.04, 0, .4), .27, .14, q); [h.ell((-.04 + math.cos(a) * .17, math.sin(a) * .17, .6), .18, q) for a in (0, 1.25, 2.5, 3.75, 5)]
    elif hat == 'helmet': h.ell((-.04, 0, .1), (.42, .44, .36), q, clip=((-9, -9, -.02), (9, 9, 9)), k=.01); h.ell((.2, 0, .26), (.2, .05, .16), W, op='paint')
    elif hat == 'officer': h.disc((-.02, 0, .32), .33, .1, q, r2=.43); h.ell((.32, 0, .24), (.18, .25, .03), K); orb((.37, 0, .34), (.03, .07, .07), GOLD, emit=.2)
    elif hat == 'nurse': h.box((-.02, 0, .4), (.16, .24, .1), q, r=.05); slab((.145, 0, .42), (.01, .07, .022), RED, r=.004); slab((.145, 0, .42), (.01, .022, .07), RED, r=.004)
    elif hat == 'cone': h.disc((-.02, 0, .38), .66, .2, q, r2=.04, rd=.02); h.ring((-.02, 0, .2), .64, .025, RED)
    elif hat == 'wide': h.disc((-.02, 0, .22), .62, .035, q); h.ell((-.02, 0, .24), (.34, .35, .24), q); h.ring((-.02, 0, .28), .34, .04, GOLD)
    elif hat == 'party': h.disc((-.02, 0, .55), .2, .25, q, r2=.02, rd=.01); h.ell((-.02, 0, .82), .07, RED); h.ring((-.02, 0, .46), .165, .03, RED)
    elif hat == 'hood': h.ell((-.07, 0, .06), (.44, .45, .43), q, clip=((-9, -9, -9), (.16, 9, 9)), k=.01); h.ell((-.1, 0, .5), (.08, .08, .08), q)
    elif hat == 'phones': m = Skin(k=.02, rough=.3); [m.tube([(-.03, math.cos(a) * .42, math.sin(a) * .42), (-.03, math.cos(a + .35) * .42, math.sin(a + .35) * .42)], .04, q) for a in (i * .35 + .0 for i in range(9))]; [m.disc((-.03, e * .41, -.02), .13, .06, q, rot=(90, 0, 0)) for e in (-1, 1)]
    elif hat == 'band': h.ring((-.02, 0, .17), .37, .045, q, flat=.6)

VIEW = {'side': -34, 'down': -90, 'up': 90}
def frames_customer(d):
    """(name, function) of every frame. side walks to the right; mirror it for the left"""
    up = d['item'] in ('balloon', 'selfie', 'lolly', 'flag'); a0 = .7 if d['item'] and d['item'] not in ('cane', 'case', 'bags', 'board') else 0
    def f(view, **k): return lambda: turned(VIEW[view], d, **k)
    for i in range(6): yield 'side', i, f('side', t=i / 6, walk=1, arm=a0)
    for v in ('up', 'down'):
        for i in range(4): yield v, i, f(v, t=(i + .5) / 4, walk=1, arm=a0)
    for i in range(2): yield 'wait', i, lambda i=i: turned(78 + 24 * i, d, arm=a0, look=(-14, 16)[i], t=0)
    for i in range(2): yield 'happy', i, f('down', arm=1.1, far=1.1, glad=1, cheer=.1 * i)
def frames_staff(d):
    def f(**k): return lambda: turned(-90, d, **k)
    for i in range(2): yield 'idle', i, f(arm=.45 + .08 * i, look=(-6, 8)[i])
    for i, (a, b) in enumerate(((.3, .5), (.75, .25), (1.1, .4), (.75, .6))): yield 'work', i, f(arm=a, far=b, look=(-8, 0, 8, 0)[i])
    for i in range(2): yield 'happy', i, f(arm=1.15, far=1.15, glad=1, cheer=.1 * i)
def turned(yaw, d, **k):
    with F(yaw=yaw): body(d, **k)
PBOX = (1.0, 1.0, .55, 2.1)
def set_people():
    for kind, src in (('customer', CUSTOMER), ('staff', {k: [v] for k, v in STAFF.items()}), ('keeper', {k: [v] for k, v in KEEPER.items()})):
        for u, l in src.items():
            for j, d in enumerate(l):
                for a, i, fn in (frames_customer if kind == 'customer' else frames_staff)(d): yield u, f'{kind}.{u}.{j}.{a}.{i}', fn, PBOX, dict(shadow=False)
def set_faces():
    """portraits: big, seen from a lower angle"""
    for kind, src in (('customer', CUSTOMER), ('staff', {k: [v] for k, v in STAFF.items()})):
        for u, l in src.items():
            def fn(l=l):
                n = len(l)
                for j, d in enumerate(l):
                    with F(((j - (n - 1) / 2) * .78, (.0, .25, -.2)[j], 0), yaw=-76): body(d, arm=-.1 if d['item'] == 'selfie' else .3 if d['item'] else .15, far=.1, look=0)
            yield u, f'face.{kind}.{u}', fn, (1.3 + .3 * len(l), 1.3 + .3 * len(l), .2, 2.9), dict(shadow=False, el=12, ppu=100, studio=True)
SETS['people'] = set_people; SETS['faces'] = set_faces
