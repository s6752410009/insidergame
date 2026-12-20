"""Interface icons and small effects, modelled like the rest of the market."""
def medal_(c, r=.5, d=.1, rim=None): cyl((0, 0, .45), r, d, rim or mix(c, '#ff7a00', .35), rot=(90, 0, 0)); cyl((0, -.03, .45), r * .84, d, c, rot=(90, 0, 0))
def plusmark(x, z, y=-.3, c=W, s=.2): slab((x, y, z), (s, .05, s * .3), c, r=.03, emit=.4); slab((x, y, z), (s * .3, .05, s), c, r=.03, emit=.4)
def bolt(c, s=1, z=.45, y=0):
    with Face((0, y, z), zoom=s): [sheet(q, c, th=.16, emit=.25) for q in ([(.16, .64), (-.36, -.12), (.12, -.12)], [(-.16, -.64), (.36, .12), (-.12, .12)])]
def heart(c, z=.45, s=1):
    with F((0, 0, z), zoom=s): g = Skin(k=.05, rough=.2, emit=.15); [g.tube([(q * .24, 0, .2), (q * .16, 0, -.02), (0, 0, -.42)], [.27, .25, .03], c) for q in (-1, 1)]
def ic_coin(turn=0):
    with F((0, 0, .45), yaw=turn):
        cyl((0, 0, 0), .52, .09, '#ff9d00', rot=(90, 0, 0), rough=.3); cyl((0, 0, 0), .44, .105, GOLD, rot=(90, 0, 0), rough=.25)
        for q in (-1, 1):
            with F((0, q * .1, 0)): slab((0, 0, .1), (.24, .03, .09), '#fff2a8', r=.03); slab((0, 0, -.09), (.2, .03, .12), '#fff2a8', r=.03)
def ic_coins():
    for i, (x, y, n) in enumerate(((-.3, .1, 3), (.28, .1, 5), (0, -.3, 2))): [cyl((x, y, .06 + .12 * j), .28, .05, (GOLD, '#ff9d00')[j % 2], rough=.25) for j in range(n)]
    with F((0, -.5, .05), zoom=.62): ic_coin(20)
def ic_ticket(): slab((0, 0, .45), (.62, .06, .34), PINK, r=.05, rot=(0, -18, 0)); slab((0, -.07, .45), (.5, .02, .24), '#ff8fd0', r=.02, rot=(0, -18, 0)); star((0, -.1, .45), .2, '#ffe14a')(); [orb((q * .6, -.02, .45 + q * .19), (.1, .09, .1), '#7aa0ff') for q in ()]
def ic_fame(): star((0, 0, .45), .64, GOLD, emit=.25)(); star((0, -.08, .45), .4, '#ffe97a', emit=.5)()
def ic_heart(): heart('#ff3d6e')
def ic_voice(): cyl((-.02, 0, .45), .13, .34, W, r2=.4, rot=(0, 90, 0)); cyl((.33, 0, .45), .43, .04, RED, rot=(0, 90, 0)); slab((-.42, 0, .45), (.12, .13, .13), RED, r=.04); slab((-.12, 0, .12), (.06, .06, .2), RED, r=.03); [rod((.5, -.1, .45 + q * .3), (.72, -.1, .45 + q * .42), .035, GOLD) for q in (-1, 0, 1)]
def ic_golden(): medal_(GOLD, .56); bolt('#ff3d55', .6, .45, -.16)
def ic_till(): slab((0, 0, .32), (.56, .4, .3), RED, r=.07); slab((0, 0, .66), (.6, .44, .08), '#ff7a8c', r=.06); slab((0, -.42, .36), (.14, .03, .14), GOLD, r=.04); slab((0, -.05, .76), (.2, .06, .02), '#7a1030', r=.01); cyl((0, -.05, .9), .2, .04, GOLD, rot=(90, 0, 0))
def ic_order(): slab((0, 0, .45), (.42, .05, .54), VIO, r=.06); slab((0, -.06, .42), (.35, .02, .44), W, r=.02); slab((0, -.08, .95), (.17, .06, .07), GOLD, r=.03); [(slab((.07, -.09, .66 - .22 * i), (.18, .01, .035), '#9fb0ea', r=.005), orb((-.2, -.09, .66 - .22 * i), (.06, .03, .06), (RED, GOLD, BLUE)[i])) for i in range(3)]
def ic_gift(): slab((0, 0, .34), (.46, .4, .32), '#ff3d88', r=.05); slab((0, 0, .7), (.52, .46, .09), '#ff6aa6', r=.05); slab((0, -.02, .4), (.09, .42, .4), GOLD, r=.02); g = Skin(k=.03, rough=.35); [g.ring((q * .18, 0, .9), .13, .055, GOLD, rot=(90, 0, 0)) for q in (-1, 1)]
def ic_race(): g = Skin(k=.04, rough=.2, metal=.3, emit=.12); g.disc((0, 0, .68), .2, .28, GOLD, r2=.4); g.tube([(0, 0, .4), (0, 0, .12)], [.09, .07], GOLD); g.disc((0, 0, .06), .3, .08, GOLD); [g.ring((q * .4, 0, .72), .16, .045, GOLD, rot=(90, 0, 0)) for q in (-1, 1)]; star((0, -.42, .7), .19, W)()
def gem(c, z=.42): cyl((0, 0, z - .18), .02, .32, c, r2=.56, seg=8, rough=.1, emit=.12); cyl((0, 0, z + .24), .56, .1, mix(c, W, .35), r2=.36, seg=8, rough=.1, emit=.15)
def ic_premium(): gem('#35b8ff')
def ic_skill(): gem(VIO); [star((x, -.5, z), r, '#fff2a0', n=4, inner=.35)() for x, z, r in ((.48, .95, .18), (-.5, .2, .13))]
def ic_quick(): bolt(GOLD)
def bust(x, y, c, h, s=1):
    with F((x, y, 0), zoom=s): g = Skin(k=.015, rough=.5); g.ell((0, 0, .1), (.34, .24, .3), c); g.ell((0, 0, .62), (.27, .26, .27), SKIN[0]); g.ell((0, .05, .7), (.29, .28, .25), h, clip=((-9, -9, -.02), (9, 9, 9)))
def ic_people(): bust(-.34, .2, BLUE, H1, .85); bust(.34, .2, GOLD, H2, .85); bust(0, -.2, RED, H0, 1)
def ic_staff(): bust(0, 0, RED, H0, 1.05); g = Skin(k=.04, rough=.6, emit=.1); g.disc((0, 0, .96), .24, .1, W); [g.ell((math.cos(a) * .15, math.sin(a) * .15, 1.12), .16, W) for a in (0, 1.25, 2.5, 3.75, 5)]
def ic_speed(): medal_(W, .5, .1, RED); cyl((0, 0, 1.04), .08, .08, RED); rod((0, -.16, .45), (0, -.16, .76), .035, K); rod((0, -.16, .45), (.2, -.16, .36), .035, RED); orb((0, -.18, .45), (.06,) * 3, K)
def ic_price():
    with F((0, 0, .45), pit=-35): slab((.08, 0, 0), (.46, .06, .3), GOLD, r=.06); cyl((-.28, -.07, 0), .07, .02, W, rot=(90, 0, 0)); slab((.16, -.07, .08), (.2, .01, .035), W, r=.005); slab((.16, -.07, -.08), (.14, .01, .035), W, r=.005)
def ic_storage(): slab((0, 0, .34), (.54, .42, .34), BLUE, r=.04); slab((0, -.01, .5), (.1, .43, .19), W, r=.01); [slab((q * .3, -.34, .74), (.25, .16, .02), '#7ad0ff', r=.01, rot=(-30, 0, 0)) for q in (-1, 1)]
def ic_expand(): [slab((x, 0, z), (.22, .07, .22), c, r=.05) for x, z, c in ((-.27, .72, BLUE), (.27, .72, BLUE), (-.27, .18, BLUE))]; slab((.27, -.02, .18), (.24, .08, .24), GOLD, r=.05, emit=.2); plusmark(.27, .18, -.12, W, .14)
def ic_layout(): [slab((x, 0, z), (.22, .07, .22), c, r=.05) for x, z, c in ((-.27, .72, RED), (.27, .72, GOLD), (-.27, .18, BLUE), (.27, .18, VIO))]
def ic_move(): slab((-.14, 0, .48), (.44, .3, .32), RED, r=.05); slab((.46, 0, .38), (.2, .28, .22), BLUE, r=.06); slab((.5, -.28, .46), (.12, .02, .1), '#dff3ff', r=.02); [cyl((x, -.3, .12), .14, .06, K, rot=(90, 0, 0)) or cyl((x, -.37, .12), .06, .02, W, rot=(90, 0, 0)) for x in (-.36, .4)]; star((-.14, -.32, .5), .18, '#ffe14a')()
def ic_lock(): slab((0, 0, .32), (.4, .2, .32), GOLD, r=.08); Skin(k=.02, rough=.25, metal=.3).tube([(-.22, 0, .58), (-.22, 0, .86), (0, 0, 1.04), (.22, 0, .86), (.22, 0, .58)], .07, STEEL); cyl((0, -.21, .36), .08, .02, K, rot=(90, 0, 0)); slab((0, -.21, .24), (.03, .02, .1), K, r=.01)
def ic_event(): g = Skin(k=.05, rough=.22, emit=.12); g.disc((0, 0, .5), .42, .3, GOLD, r2=.22, rd=.1); g.ell((0, 0, .78), .2, GOLD); g.disc((0, 0, .2), .5, .05, '#ff9d00'); orb((0, -.08, .08), (.12,) * 3, RED); orb((.38, -.2, .88), (.16,) * 3, RED, emit=.3)
def ic_album(): slab((0, .02, .45), (.46, .1, .52), VIO, r=.05); slab((.03, -.02, .45), (.42, .08, .47), W, r=.02); slab((0, -.1, .45), (.46, .03, .52), '#9a6bff', r=.04); heart_at((0, -.16, .46), RED, .42)
def heart_at(p, c, s):
    with F(p, zoom=s): heart(c, 0)
def ic_festival(): cyl((0, 0, .9), .1, .06, GOLD); orb((0, 0, .5), (.42, .42, .36), RED, emit=.3); [orb((math.cos(a) * .4, math.sin(a) * .4 - .02, .5), (.05, .05, .3), '#ff7a8c', sub=3) for a in (-2.4, -1.57, -.7)]; cyl((0, 0, .12), .12, .05, GOLD); rod((0, 0, .1), (0, 0, -.2), .04, GOLD)
def ic_hype(): g = Skin(k=.08, rough=.3, emit=.5); g.tube([(0, 0, .1), (.12, 0, .55), (-.08, 0, 1.1)], [.36, .3, .02], '#ff5a1f'); g.tube([(-.2, 0, .2), (-.3, 0, .75)], [.2, .02], '#ff5a1f'); g.tube([(.22, 0, .2), (.34, 0, .7)], [.2, .02], '#ff5a1f'); Skin(k=.05, emit=.9).tube([(0, -.3, .12), (0, -.2, .55)], [.2, .02], '#ffe14a')
ICONS = {k[3:]: v for k, v in list(globals().items()) if k.startswith('ic_')}
def set_icons():
    for u, f in ICONS.items(): yield u, f'icon.ui.{u}', f, (.85, .85, .4, 1.4), dict(shadow=False, el=14, ppu=120, studio=True)
def puff(): g = Skin(k=.1, rough=.9, emit=.5); [g.ell(p, r, W) for p, r in (((0, 0, 0), .3), ((.24, 0, .08), .22), ((-.22, 0, .06), .2), ((.05, 0, .24), .2))]
def set_fx():
    sm = dict(shadow=False, el=14, studio=True)
    for i in range(8): yield 'coin', f'fx.coin.{i}', lambda i=i: ic_coin(i * 22.5), (.7, .7, .3, 1.2), dict(sm, ppu=44)
    yield 'smoke', 'fx.smoke.0', puff, (.6, .6, .5, .7), dict(sm, ppu=70)
    yield 'spark', 'fx.spark.0', lambda: star((0, 0, 0), .5, '#fff2a0', n=4, inner=.3, emit=1)(), (.6, .6, .6, .6), dict(sm, ppu=44)
    yield 'star', 'fx.star.0', lambda: star((0, 0, 0), .5, GOLD, emit=.5)(), (.6, .6, .6, .6), dict(sm, ppu=44)
    yield 'heart', 'fx.heart.0', lambda: heart('#ff3d6e'), (.7, .7, .2, 1.1), dict(sm, ppu=40)
    def note(): g = Skin(k=.015, rough=.4, emit=.6); [g.ell((x, 0, 0), (.17, .1, .13), GOLD, rot=(0, 20, 0)) for x in (-.25, .3)]; g.tube([(-.11, 0, .02), (-.11, 0, .66), (.44, 0, .76), (.44, 0, .04)], .045, GOLD, n=1)
    yield 'note', 'fx.note.0', note, (.6, .7, .3, 1.0), dict(sm, ppu=44)
    def grump(): g = Skin(k=.02, rough=.3, emit=.4); g.tube([(0, 0, .5), (0, 0, -.05)], [.17, .09], RED); g.ell((0, 0, -.4), .13, RED)
    yield 'grump', 'fx.grump.0', grump, (.7, .7, .7, .7), dict(sm, ppu=40)
    def ball(i):
        c = COLS[i]; orb((0, 0, 0), (.16, .16, .16), c, emit=.4, sub=3)
    for i in range(6): yield 'confetti', f'fx.confetti.{i}', lambda i=i: slab((0, 0, 0), (.16, .02, .09), COLS[i], r=.01, emit=.3, rot=(20, 30 * i, 10)), (.25, .25, .25, .25), dict(sm, ppu=44)
SETS['icons'] = set_icons; SETS['fx'] = set_fx
