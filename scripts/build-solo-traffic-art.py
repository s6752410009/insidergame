"""Solo "traffic" art, step 1 of 2: models and renders every 3D sprite top-down with Blender (Cycles, orthographic).

  Blender -b --factory-startup -P scripts/build-solo-traffic-art.py -- --out DIR --kenney DIR [--only prefix,prefix] [--cover FILE]

--kenney points at `models/` of https://github.com/KenneyNL/Starter-Kit-City-Builder (CC0). Everything else is modelled here.
Convention: 1 m = 32 px, +Y (image up) is forward, pivot = model origin = image centre. Step 2 (build-solo-traffic-art.js)
draws the road tiles and icons and packs the atlases.
"""
import bpy, math, os, random, sys
from mathutils import Vector, noise

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None):
    return argv[argv.index(name) + 1] if name in argv else default
OUT = arg('--out', '/tmp'); KENNEY = arg('--kenney', ''); ONLY = [p for p in (arg('--only') or '').split(',') if p]
COVER = arg('--cover')
PPM = 32
os.makedirs(OUT, exist_ok=True)

# ---------------------------------------------------------------- scene
bpy.ops.wm.read_factory_settings(use_empty=True)
S = bpy.context.scene
S.render.engine = 'CYCLES'
S.cycles.samples = 96
S.cycles.use_denoising = False
S.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'
S.cycles.filter_width = 1.25
S.cycles.max_bounces = 4
S.render.film_transparent = True
S.render.image_settings.file_format = 'PNG'
S.render.image_settings.color_mode = 'RGBA'
S.view_settings.view_transform = 'Standard'
try:
    prefs = bpy.context.preferences.addons['cycles'].preferences
    prefs.compute_device_type = 'METAL'; prefs.get_devices()
    for d in prefs.devices: d.use = True
    S.cycles.device = 'GPU'
except Exception as e:
    print('cpu render', e)
world = bpy.data.worlds.new('w'); S.world = world; world.use_nodes = True
BG = next(n for n in world.node_tree.nodes if n.type == 'BACKGROUND')
BG.inputs[0].default_value = (.86, .93, 1, 1)
cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); S.collection.objects.link(cam); S.camera = cam
cam.data.type = 'ORTHO'; cam.location = (0, 0, 60); cam.data.clip_end = 200
sun = bpy.data.objects.new('sun', bpy.data.lights.new('sun', 'SUN')); S.collection.objects.link(sun)

def light(kind):
    """top-left light. Vehicles rotate in game, so they get a high soft light; city props get a lower sun and a cast shadow."""
    if kind == 'vehicle':
        BG.inputs[1].default_value = .50; sun.data.energy = 2.1; sun.data.angle = .5; v = Vector((-.32, .42, 1))
    else:
        BG.inputs[1].default_value = .50; sun.data.energy = 2.3; sun.data.angle = .10; v = Vector((-.34, .4, 1))
    sun.rotation_euler = v.to_track_quat('Z', 'Y').to_euler()

# ---------------------------------------------------------------- materials
DARKEN = 1.0
MATS = {}
def lin(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def rgb(h): h = h.lstrip('#'); return [lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)]
def M(color, rough=.45, metal=0, emit=0):
    key = (color, rough, metal, emit, DARKEN)
    if key in MATS: return MATS[key]
    m = bpy.data.materials.new(str(key)); m.use_nodes = True
    b = next(n for n in m.node_tree.nodes if n.type == 'BSDF_PRINCIPLED')
    c = rgb(color)
    if DARKEN < 1:
        g = sum(c) / 3; c = [(x * .62 + g * .38) * DARKEN for x in c]; emit = 0; rough = .8
    b.inputs['Base Color'].default_value = (*c, 1); b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        b.inputs['Emission Color'].default_value = (*c, 1); b.inputs['Emission Strength'].default_value = emit
    MATS[key] = m; return m
def shade(h, k):
    h = h.lstrip('#'); v = [int(h[i:i + 2], 16) for i in (0, 2, 4)]
    v = [int(x + (255 - x) * k) if k > 0 else int(x * (1 + k)) for x in v]
    return '#%02x%02x%02x' % tuple(v)
GLASS = '#16263f'; TYRE = '#1c202a'; CHROME = '#c9d3e0'; LAMP = '#fff3b8'; TAIL = '#ff2036'; WHITE = '#f6f9ff'; INK = '#262d3d'; GOLD = '#ffc21a'
def glass(): return M(GLASS, .12)

# ---------------------------------------------------------------- geometry
OBJ = []
def add(me, mat, loc=(0, 0, 0), rz=0, smooth=True, sharp=.6):
    o = bpy.data.objects.new('o', me); S.collection.objects.link(o); o.location = loc; o.rotation_euler = (0, 0, rz)
    me.materials.append(mat)
    if smooth:
        for p in me.polygons: p.use_smooth = True
        try: me.set_sharp_from_angle(angle=sharp)
        except Exception: pass
    OBJ.append(o); return o
def ring(w, l, r, n, taper):
    """rounded rectangle outline; taper = front width / rear width - 1"""
    r = max(.002, min(r, w / 2 - .001, l / 2 - .001)); pts = []
    for cx, cy, a0 in ((1, 1, 0), (-1, 1, 1), (-1, -1, 2), (1, -1, 3)):
        for i in range(n + 1):
            a = (a0 + i / n) * math.pi / 2
            x = cx * (w / 2 - r) + r * math.cos(a); y = cy * (l / 2 - r) + r * math.sin(a)
            pts.append((x * (1 + taper * (y / l)), y))
    return pts
def slab(x, y, z, w, l, h, mat, r=.1, bev=.04, top=(1, 1), taper=0, rz=0, off=0):
    """rounded-rectangle block with bevelled top edge, optionally narrowing upward (top) or forward (taper)"""
    n = 5 if r < 1 else 18; rows = []; bev = min(bev, h * .95, w * .45, l * .45)
    steps = [(0, 0), (h - bev, 0)] + [(h - bev + bev * math.sin(t), bev * (1 - math.cos(t))) for t in (math.pi / 8, math.pi / 4, math.pi * 3 / 8, math.pi / 2)]
    for zz, d in steps:
        k = zz / h; sx = 1 + (top[0] - 1) * k; sy = 1 + (top[1] - 1) * k
        rows.append([(px, py + off * k, zz) for px, py in ring(max(.01, w * sx - 2 * d), max(.01, l * sy - 2 * d), max(.002, r - d), n, taper)])
    v = [p for row in rows for p in row]; N = len(rows[0]); f = [list(range(N))[::-1]]
    for i in range(len(rows) - 1):
        for j in range(N):
            k = (j + 1) % N; f.append((i * N + j, i * N + k, (i + 1) * N + k, (i + 1) * N + j))
    f.append(list(range((len(rows) - 1) * N, len(rows) * N)))
    me = bpy.data.meshes.new('slab'); me.from_pydata(v, [], f); me.update()
    return add(me, mat, (x, y, z), rz)
def ball(x, y, z, r, mat, s=(1, 1, 1), rz=0, sub=3, rough=0, seed=0):
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=r)
    for v in bm.verts:
        if rough: v.co *= 1 + rough * noise.noise(v.co * (2.2 / r) + Vector((seed * 7.1, seed * 3.3, 1)))
        v.co = Vector((v.co.x * s[0], v.co.y * s[1], v.co.z * s[2]))
    me = bpy.data.meshes.new('ball'); bm.to_mesh(me); bm.free()
    return add(me, mat, (x, y, z), rz, sharp=3)
def cyl(x, y, z, r, h, mat, r2=None, n=32, bev=.02):
    if r2 is None: return slab(x, y, z, 2 * r, 2 * r, h, mat, r=r, bev=bev)
    return slab(x, y, z, 2 * r, 2 * r, h, mat, r=r, bev=.001, top=(r2 / r, r2 / r))
def bar(a, b, t, mat, z=None):
    a = Vector(a); b = Vector(b); d = b - a
    o = slab(0, 0, 0, t, d.length, t, mat, r=t / 2.2, bev=t / 3)
    o.location = (a + b) / 2 - Vector((0, 0, t / 2)); o.rotation_euler = (math.atan2(d.z, math.hypot(d.x, d.y)), 0, math.atan2(-d.x, d.y)); return o
def poly(pts, z, h, mat):
    """flat extruded polygon for decals"""
    n = len(pts); a = sum(pts[i][0] * pts[(i + 1) % n][1] - pts[(i + 1) % n][0] * pts[i][1] for i in range(n))
    if a < 0: pts = pts[::-1]
    v = [(x, y, z) for x, y in pts] + [(x, y, z + h) for x, y in pts]
    f = [list(range(n))[::-1], list(range(n, 2 * n))] + [(i, (i + 1) % n, n + (i + 1) % n, n + i) for i in range(n)]
    me = bpy.data.meshes.new('p'); me.from_pydata(v, [], f); me.update(); return add(me, mat, smooth=False)
def gable(x, y, z, w, l, h, mat, mat2=None, rz=0, over=0):
    """pitched roof, ridge along y"""
    for s, m in ((-1, mat), (1, mat2 or mat)):
        v = [(0, -l / 2, h), (0, l / 2, h), (s * (w / 2 + over), l / 2, 0), (s * (w / 2 + over), -l / 2, 0)]
        me = bpy.data.meshes.new('g'); me.from_pydata(v, [], [(0, 1, 2, 3) if s < 0 else (3, 2, 1, 0)]); me.update(); add(me, m, (x, y, z), rz, smooth=False)
def text(s, x, y, z, size, mat, rz=0):
    cu = bpy.data.curves.new('t', 'FONT'); cu.body = s; cu.size = size; cu.align_x = 'CENTER'; cu.align_y = 'CENTER'; cu.extrude = .01; cu.offset = size * .03
    o = bpy.data.objects.new('t', cu); S.collection.objects.link(o); o.location = (x, y, z); o.rotation_euler = (0, 0, rz); cu.materials.append(mat); OBJ.append(o); return o
def star(x, y, z, r, mat, n=5, k=.45):
    return poly([(x + (r if i % 2 == 0 else r * k) * math.sin(i * math.pi / n), y + (r if i % 2 == 0 else r * k) * math.cos(i * math.pi / n)) for i in range(2 * n)], z, .05, mat)
def plus(x, y, z, s, mat):
    slab(x, y, z, s * .34, s, .04, mat, r=.02, bev=.01); slab(x, y, z, s, s * .34, .041, mat, r=.02, bev=.01)
def clear():
    for o in OBJ: bpy.data.objects.remove(o, do_unlink=True)
    OBJ.clear()
    for me in list(bpy.data.meshes):
        if not me.users: bpy.data.meshes.remove(me)

# ---------------------------------------------------------------- vehicles (forward = +Y)
def wheels(w, ys, l=.62):
    for y in ys:
        for s in (-1, 1): slab(s * (w / 2 - .06), y, 0, .24, l, .6, M(TYRE, .9), r=.06, bev=.05)
def lamps(w, l, z=.5, s=.36):
    for k in (-1, 1):
        slab(k * (w / 2 - s * .72), l / 2 - .12, z, s, .2, .12, M(LAMP, .3, 0, .55), r=.07)
        slab(k * (w / 2 - s * .72), -l / 2 + .09, z, s, .15, .12, M(TAIL, .4, 0, .35), r=.05)
def siren(y, z, w=1.1):
    slab(0, y, z, w, .3, .06, M(INK), r=.08)
    slab(-w / 4, y, z + .05, w * .42, .24, .12, M('#ff1f3d', .3, 0, .6), r=.08); slab(w / 4, y, z + .05, w * .42, .24, .12, M('#1f7bff', .3, 0, .7), r=.08)
def car(c, roof=None, w=1.9, l=4.0, sport=False, signs=None):
    b = M(c, .28); wheels(w, (l * .31, -l * .31))
    slab(0, 0, .22, w - .06, l, .52, b, r=.5, bev=.2, taper=-.06)
    slab(0, l * .31, .72, w - .52, l * .24, .05, M(shade(c, .16), .28), r=.16, bev=.04, taper=-.1)
    slab(0, -l * .435, .72, w - .5, l * .08, .03, M(shade(c, .12), .28), r=.08)
    cy = -.24; cl = l * (.55 if not sport else .46)
    slab(0, cy, .7, w - .24, cl, .46, glass(), r=.3, bev=.05, top=(.8, .68))
    slab(0, cy - .03, 1.14, w * .68, cl * .56, .09, M(roof or shade(c, .1), .3), r=.2, bev=.06)
    for s in (-1, 1):
        slab(s * (w / 2 + .02), .52, .72, .2, .16, .12, b, r=.06)
        bar((s * .70, cy + cl * .47, .74), (s * .60, cy + cl * .28, 1.18), .07, b); bar((s * .70, cy - cl * .47, .74), (s * .60, cy - cl * .32, 1.18), .07, b)
    slab(-.2, cy + cl * .385, .98, .5, .07, .02, M('#5f86b8', .2), r=.03, rz=.1)
    lamps(w - .06, l)
def f_taxi(c, c2):
    car(c, c2); slab(0, -.1, 1.22, .72, .26, .14, M('#fff27a', .3, 0, .5), r=.08)
    slab(0, 1.22, .77, 1.36, .22, .012, M(c2), r=.03)
def f_learner():
    car('#35b6ff', WHITE); slab(0, -.3, 1.22, .92, .92, .12, M('#ffffff'), r=.12); text('L', .02, -.3, 1.36, .92, M('#f0142f', .5, 0, .2))
    for s in (-1, 1): poly([(s * .25, 1.0), (s * .5, 1.0), (s * .3, 1.55), (s * .05, 1.55)], .775, .01, M('#f0142f'))
def f_police():
    car('#1d2c66', WHITE); slab(0, 1.24, .775, .9, .7, .012, M(WHITE), r=.06); star(0, 1.24, .79, .28, M(GOLD, .4))
    slab(0, -1.72, .75, 1.1, .2, .012, M(WHITE), r=.05); siren(-.12, 1.23)
def f_getaway():
    car('#23263a', '#23263a', sport=True)
    for s in (-1, 1): slab(s * .26, 1.22, .775, .2, 1.0, .012, M('#ff5a1f', .4, 0, .2), r=.02); slab(s * .26, -.27, 1.232, .2, 1.0, .012, M('#ff5a1f', .4, 0, .2), r=.02)
    slab(0, -1.82, .95, 1.85, .26, .07, M('#ff5a1f'), r=.06); slab(0, 1.92, .4, 1.2, .12, .1, M('#ff5a1f'), r=.04)
def f_broken():
    car('#8a93a8', '#a7b0c3'); slab(0, 1.25, .78, 1.3, 1.0, .01, M('#171a22', .9), r=.12); slab(0, 1.2, .78, .8, .62, .14, M('#59637a', .5, .5), r=.08)
    for x in (-.22, 0, .22): slab(x, 1.2, .92, .1, .5, .05, M(CHROME, .3, .6), r=.03)
    slab(0, .72, .8, 1.36, .14, .55, M('#b8c1d4'), r=.05)
    poly([(0, -2.62), (.34, -3.16), (-.34, -3.16)], 0, .06, M('#ff1f3d', .5, 0, .3)); poly([(0, -2.8), (.17, -3.07), (-.17, -3.07)], .06, .02, M(WHITE))
def rider(c, helm, y=-.12, z=.85):
    slab(0, y - .05, z - .25, .62, .46, .5, M(c, .6), r=.2, bev=.16)
    for s in (-1, 1):
        bar((s * .3, y + .05, z + .12), (s * .42, y + .58, z), .16, M(c, .6)); ball(s * .42, y + .62, z + .02, .085, M('#ffd2b0', .7))
        slab(s * .3, y - .1, .35, .2, .62, .25, M('#2c3a5c', .8), r=.08)
    ball(0, y + .08, z + .44, .27, M(helm, .22), s=(1, 1.12, 1)); slab(0, y + .3, z + .42, .36, .12, .1, glass(), r=.05)
def f_moto(c, shirt, helm):
    for y in (.92, -.9): slab(0, y, 0, .2, .66, .62, M(TYRE, .9), r=.09, bev=.07)
    slab(0, .78, .5, .42, .62, .3, M(c, .25), r=.18, bev=.1, taper=-.5); slab(0, -.1, .35, .4, 1.3, .35, M(c, .25), r=.16, bev=.1)
    slab(0, -.78, .62, .44, .62, .16, M(INK), r=.16, bev=.07); slab(0, .58, .82, 1.04, .1, .1, M(INK), r=.05)
    for s in (-1, 1): ball(s * .46, .74, .92, .09, M(CHROME, .2, .5))
    slab(0, 1.06, .68, .26, .14, .1, M(LAMP, .3, 0, .6), r=.05); slab(0, -1.12, .6, .28, .12, .1, M(TAIL, .4, 0, .4), r=.04)
    rider(shirt, helm)
def grow(k):
    for o in OBJ: o.scale = (k,) * 3; o.location *= k
def f_bike(c, shirt, helm): f_moto(c, shirt, helm); grow(1.16)
def f_delivery(c):
    f_moto(WHITE, c, c)
    slab(0, -.86, .78, 1.0, .9, .72, M(c, .4), r=.12, bev=.07); slab(0, -.86, 1.5, .84, .74, .012, M(shade(c, .2)), r=.08)
    poly([(.12, -.52), (-.24, -.92), (-.02, -.92), (-.12, -1.2), (.24, -.8), (.02, -.8)], 1.515, .012, M('#ffe23d', .5, 0, .3)); grow(1.16)
def f_tuktuk(c, c2):
    slab(0, 1.22, 0, .2, .62, .55, M(TYRE, .9), r=.08); wheels(1.62, (-1.0,), .6)
    slab(0, 1.0, .3, .9, 1.1, .45, M(c, .25), r=.36, bev=.16, taper=-.5); slab(0, -.45, .3, 1.5, 2.05, .45, M(c, .3), r=.2, bev=.1)
    slab(0, .86, .74, 1.2, .1, .1, M(INK), r=.05)
    slab(0, .62, .72, 1.24, .34, .75, glass(), r=.1, top=(1, .5), off=-.1)
    slab(0, -.5, 1.5, 1.56, 2.0, .14, M(c2, .4), r=.24, bev=.07); slab(0, -.5, 1.63, 1.32, 1.76, .05, M(c, .35), r=.18, bev=.04)
    for x in (-.38, 0, .38): slab(x, -.5, 1.675, .09, 1.6, .03, M(shade(c, .45)), r=.03)
    slab(0, .3, 1.64, .66, .22, .16, M('#fff27a', .3, 0, .5), r=.07)
    for s in (-1, 1): slab(s * .26, 1.5, .55, .2, .13, .12, M(LAMP, .3, 0, .6), r=.06); slab(s * .62, -1.5, .5, .24, .12, .12, M(TAIL, .4, 0, .4), r=.04); slab(s * .72, .72, 1.0, .2, .12, .12, M(CHROME, .2, .5), r=.05)
    slab(0, -1.55, .3, 1.3, .1, .16, M(CHROME, .2, .6), r=.04)
def cab(c, y, w, l=1.5, hood=.75, roof=None):
    """pickup/truck cab: hood at the front, windscreen, roof. y = front bumper"""
    slab(0, y - (hood + l) / 2, .3, w, hood + l, .55, M(c, .28), r=.34, bev=.17)
    if hood: slab(0, y - hood * .52, .84, w - .5, hood * .62, .05, M(shade(c, .16), .28), r=.12)
    slab(0, y - hood - l * .46, .84, w - .16, l * .92, .5, glass(), r=.2, top=(.86, .72), off=-.06)
    slab(0, y - hood - l * .54, 1.33, w * .78, l * .62, .09, M(roof or shade(c, .1), .3), r=.16, bev=.06)
    for s in (-1, 1): slab(s * (w / 2 + .06), y - hood - .18, .9, .22, .16, .14, M(c), r=.05)
def f_songthaew(c, stripe):
    L = 4.9; wheels(1.95, (1.55, -1.45)); cab(c, L / 2, 1.86, 1.15, .8)
    slab(0, -.98, .3, 1.9, 2.75, .5, M(c, .3), r=.14, bev=.06)
    slab(0, -.98, 1.45, 1.98, 2.85, .16, M(stripe, .4), r=.2, bev=.08); slab(0, -.98, 1.6, 1.66, 2.52, .06, M(c, .35), r=.14, bev=.05)
    for y in (-2.0, -1.5, -1.0, -.5, 0): slab(0, y, 1.655, 1.5, .1, .05, M(shade(c, .5)), r=.03)
    for s in (-1, 1): slab(s * .62, -.98, 1.71, .08, 2.45, .07, M(CHROME, .2, .5), r=.03)
    slab(-.22, -.35, 1.71, .55, .5, .3, M('#ffc21a'), r=.1, bev=.06); slab(.28, -.72, 1.71, .42, .62, .25, M('#2f7bff'), r=.1, bev=.06)
    slab(0, -2.5, .3, 1.3, .22, .08, M(CHROME, .3, .5), r=.04); lamps(1.86, 4.84)
def f_bus(c, c2):
    L = 8.8; W = 2.45; wheels(W, (2.7, -2.5), .9); slab(0, 0, .3, W, L, 1.6, M(c, .3), r=.34, bev=.16)
    slab(0, L / 2 - .36, 1.25, W - .22, .55, .75, glass(), r=.16, top=(.96, .4), off=-.16)
    slab(0, -.22, 1.9, W - .46, L - 1.15, .07, M(c2, .4), r=.2, bev=.05)
    for s in (-1, 1): slab(s * .78, -.22, 1.965, .12, L - 1.6, .02, M(c), r=.03); slab(s * (W / 2 + .05), L / 2 - .3, 1.3, .2, .4, .14, M(INK), r=.06)
    for y in (1.9, -2.2): slab(0, y, 1.96, 1.15, 1.25, .22, M('#d5deeb'), r=.12, bev=.06); cyl(0, y, 2.18, .36, .02, M('#5c6982')); cyl(0, y, 2.2, .12, .02, M('#d5deeb'))
    slab(0, -.15, 1.96, .8, .8, .08, M('#8fa3c0'), r=.08); slab(0, L / 2 - .78, 1.95, 1.3, .2, .12, M('#ffb31a', .4, 0, .5), r=.05); lamps(W, L + .04, 1.0, .4)
def f_truck(c, box):
    L = 7.2; W = 2.3; wheels(W, (2.6, -1.5, -2.5), .85); cab(c, L / 2, W - .1, 1.35, .3)
    slab(0, 1.85, 1.1, 1.7, .22, .5, M(c), r=.05); slab(0, -.2, .35, 1.5, 6.2, .3, M(INK), r=.05)
    slab(0, -1.05, .7, W + .06, 5.05, 1.75, M(box, .4), r=.1, bev=.05)
    for i in range(9): slab(0, -3.25 + i * .55, 2.45, W - .2, .12, .05, M(shade(box, .35)), r=.02)
    for s in (-1, 1): slab(s * (W / 2 - .1), -1.05, 2.45, .1, 4.95, .06, M(shade(box, -.25)), r=.02)
    lamps(W - .1, L, .6)
def van(c, l, w=2.05, roof=None):
    wheels(w, (l * .31, -l * .31)); slab(0, 0, .28, w, l, .6, M(c, .3), r=.36, bev=.16); slab(0, l / 2 - .95, .85, w - .14, .95, .62, glass(), r=.18, top=(.92, .35), off=-.22)
    slab(0, -.42, .85, w - .05, l - 1.2, .72, M(c, .3), r=.2, bev=.1); slab(0, l / 2 - .34, .88, w - .6, .34, .04, M(shade(c, .15)), r=.1)
    for s in (-1, 1): slab(s * (w / 2 + .06), l / 2 - .95, .9, .2, .16, .14, M(INK), r=.05)
    lamps(w, l + .02)
def f_ambulance():
    van(WHITE, 5.0)
    for s in (-1, 1): slab(s * .82, -.42, 1.565, .2, 3.5, .02, M('#f0142f'), r=.03)
    slab(0, 2.14, .925, 1.5, .16, .012, M('#f0142f'), r=.03); slab(0, -1.2, 1.565, 1.2, 1.2, .03, M('#1769ff'), r=.16); plus(0, -1.2, 1.6, .86, M('#ffffff', .4, 0, .3)); siren(.95, 1.56, 1.5)
def f_icecream():
    van('#ff8fc8', 4.6); slab(0, -.5, 1.56, 1.84, 2.9, .06, M(WHITE), r=.16)
    for s in (-1, 1):
        for i in range(7): slab(s * 1.08, -1.75 + i * .42, 1.3, .34, .42, .05, M('#ff3d8b' if i % 2 else WHITE), r=.02)
    # giant cone lying on the roof, pointing backwards
    poly([(-.48, -.62), (.48, -.62), (0, -1.98)], 1.64, .18, M('#ffab2e'))
    for k in (-.3, .02): poly([(k - .02, -.64), (k + .1, -.64), (k * .2 + .18, -1.35), (k * .2 + .08, -1.35)], 1.825, .012, M('#ff8412'))
    ball(-.28, -.42, 1.75, .42, M('#4fd0ff', .4)); ball(.3, -.4, 1.75, .42, M('#fff3fb', .4)); ball(0, -.08, 1.9, .42, M('#ff4d9d', .4)); ball(.02, .12, 2.2, .14, M('#f0142f', .2))
def f_tow():
    L = 5.6; W = 2.15; c = '#ffb800'; wheels(W, (1.75, -1.5), .75); cab(c, L / 2, W - .06, 1.25, .7)
    slab(0, -1.0, .4, W, 3.5, .5, M('#2d3650', .5), r=.12); slab(0, -1.0, .9, W - .35, 3.2, .03, M('#4a5674', .6, .3), r=.06)
    for s in (-1, 1):
        for i in range(6): slab(s * (W / 2 - .11), -2.42 + i * .56, .9, .2, .28, .07, M(c if i % 2 else INK), r=.02)
    for s in (-1, 1): bar((s * .5, .3, 1.0), (0, -2.35, 1.9), .2, M('#ff3b1f', .35))
    cyl(0, -2.35, 1.85, .2, .15, M(CHROME, .2, .6)); slab(0, -2.72, .9, .9, .2, .2, M('#ff3b1f'), r=.06); slab(0, .3, .95, 1.3, .36, .4, M(CHROME, .3, .4), r=.08)
    for s in (-.4, .4): slab(s, 1.0, 1.42, .42, .24, .14, M('#ff7a00', .3, 0, .7), r=.1)
    lamps(W - .06, L)
def flowers(w, l, z, cols, seed=1):
    R = random.Random(seed); n = int((w + l) * 2 / .34)
    for i in range(n):
        t = i / n * 2 * (w + l)
        x, y = (-w / 2 + t, l / 2) if t < w else (w / 2, l / 2 - (t - w)) if t < w + l else (w / 2 - (t - w - l), -l / 2) if t < 2 * w + l else (-w / 2, -l / 2 + t - 2 * w - l)
        ball(x, y, z, .17 + R.random() * .04, M(cols[i % len(cols)], .6), sub=2)
def f_float(kind):
    c, trim = {'lead': ('#e3173e', [GOLD, WHITE, '#ff5d8f']), 'swan': ('#6a35e8', ['#ff5db1', WHITE, '#ffd23d']), 'crown': ('#1769ff', ['#ffd23d', '#ff4d6d', WHITE])}[kind]
    L = 6.0; W = 2.35; wheels(W, (1.9, -1.9)); slab(0, 0, .25, W - .15, L, .5, M(c, .35), r=.4, bev=.12); slab(0, 0, .75, W - .5, L - .4, .06, M(shade(c, .18)), r=.3)
    flowers(W - .28, L - .25, .8, trim); slab(0, 2.45, .8, 1.5, .55, .5, glass(), r=.2, top=(.9, .6))
    if kind == 'lead':  # giant drum
        cyl(0, -.2, .8, .88, .7, M('#b30f2c')); cyl(0, -.2, 1.5, .88, .06, M(GOLD, .3, .2)); cyl(0, -.2, 1.56, .72, .05, M(WHITE)); star(0, -.2, 1.62, .4, M('#e3173e'))
        bar((-.9, .7, 1.7), (-.2, 0, 1.75), .1, M(GOLD)); bar((.9, .7, 1.7), (.25, .05, 1.75), .1, M(GOLD))
    elif kind == 'swan':
        ball(0, -.5, 1.1, .75, M(WHITE, .4), s=(.95, 1.5, .8))
        for s in (-1, 1): ball(s * .5, -.75, 1.4, .5, M('#e4e9ff', .4), s=(.62, 1.5, .5), rz=s * .2)
        bar((0, .4, 1.4), (0, 1.25, 1.9), .26, M(WHITE)); ball(0, 1.38, 1.95, .26, M(WHITE)); slab(0, 1.68, 1.85, .16, .34, .1, M('#ff8412'), r=.06); cyl(0, 1.34, 2.15, .17, .12, M(GOLD, .3, .3))
    else:
        for r, z, h in ((.92, .8, .3), (.66, 1.1, .3), (.42, 1.4, .35)): cyl(0, -.35, z, r, h, M(GOLD if z != 1.1 else '#ff4d6d', .3, .1))
        ball(0, -.35, 1.9, .24, M('#fff4c2', .3, 0, .4))
        for a in range(6): star(math.cos(a * 1.047) * .79, -.35 + math.sin(a * 1.047) * .79, 1.11, .14, M(WHITE))
    for s in (-1, 1): slab(s * .78, -2.2, .8, .3, .3, .6, M(trim[0]), r=.1); ball(s * .78, -2.2, 1.5, .2, M(trim[1]))
def f_elephant():
    g = '#9fb0cc'; m = M(g, .7)
    for x, y in ((-.55, .7), (.55, .7), (-.55, -1.0), (.55, -1.0)): cyl(x, y, 0, .28, .6, M(shade(g, -.15)))
    ball(0, -.25, 1.3, .95, m, s=(.92, 1.42, .8)); ball(0, 1.3, 1.5, .56, m, s=(1, 1.05, .9))
    for s in (-1, 1): ball(s * .72, 1.12, 1.45, .46, M(shade(g, .14), .7), s=(.95, .62, .28), rz=s * -.35); bar((s * .24, 1.72, 1.2), (s * .34, 2.1, 1.1), .1, M('#ffffff'))
    for i in range(6): ball(math.sin(i * .5) * .08, 1.76 + i * .17, 1.35 - i * .1, .21 - i * .018, m, sub=2)
    slab(0, -.35, 1.75, 1.36, 1.55, .36, M('#e3173e'), r=.2, bev=.2); slab(0, -.35, 2.1, .98, 1.15, .05, M(GOLD, .4), r=.12); slab(0, -.35, 2.14, .74, .9, .05, M('#6a35e8'), r=.1); star(0, -.35, 2.2, .26, M(GOLD))
    slab(0, 1.34, 1.95, .5, .46, .07, M('#e3173e'), r=.12); star(0, 1.34, 2.03, .17, M(GOLD)); bar((0, -1.55, 1.2), (.14, -1.95, .9), .08, m)
def person(x, y, c, hair, arms=0, z=0, skin='#ffcfa8', hat=None, step=0, pants='#2c3a5c', bag=None):
    k = 1.25
    for s in (-1, 1): slab(x + s * .13 * k, y + s * step * .17 * k, z, .18 * k, .3 * k, .5, M(pants, .8), r=.08)
    slab(x, y, z + .5, .58 * k, .34 * k, .55, M(c, .6), r=.16 * k, bev=.14)
    for s in (-1, 1):
        ay = (arms * .3 - s * step * .16) * k; bar((x + s * .3 * k, y, z + .9), (x + s * .33 * k, y + ay + .05, z + .8), .14 * k, M(c, .6)); ball(x + s * .33 * k, y + ay + .1 * k, z + .8, .075 * k, M(skin, .7), sub=2)
    if bag: slab(x, y - .24 * k, z + .55, .36 * k, .2 * k, .45, M(bag), r=.07, bev=.06)
    ball(x, y + .03, z + 1.28, .19 * k, M(skin, .7)); ball(x, y - .02, z + 1.33, .195 * k, M(hair, .6), s=(1.04, 1, 1))
    if hat: cyl(x, y + .02, z + 1.42, .27 * k, .03, M(hat)); ball(x, y, z + 1.45, .17 * k, M(hat), s=(1, 1, .7))
def f_marchers():
    cols = ['#e3173e', '#1769ff', '#ffb800']
    for i in range(3):
        for j in range(2):
            x = -.58 + j * 1.16; y = 1.3 - i * 1.3; person(x, y, cols[i], '#1f2433', 1, hat=WHITE, step=1 if (i + j) % 2 else -1, pants=WHITE)
            bar((x + .34, y + .35, 1.1), (x + .34, y + .3, 2.2), .07, M(GOLD))
            poly([(x + .3, y + .36), (x + .3, y - .02), (x - .28, y + .0), (x - .28, y + .34)], 2.2, .03, M(cols[(i + 1) % 3]))
def f_loco():
    W = 2.8; L = 9.6; slab(0, 0, .3, W, L, 1.9, M('#e3173e', .3), r=.6, bev=.25, taper=0); slab(0, 4.2, 1.95, W - .55, .8, .4, glass(), r=.35, top=(.94, .6), off=-.12)
    slab(0, -.5, 2.2, W - .6, L - 1.5, .1, M('#eef3fb'), r=.25)
    for s in (-1, 1): slab(s * 1.2, -.3, 2.12, .16, L - 1.6, .05, M(GOLD), r=.04); slab(s * .85, 4.62, 1.2, .42, .2, .2, M(LAMP, .3, 0, .8), r=.08)
    for y in (2.2, -.4, -3.0): slab(0, y, 2.28, 1.5, 1.6, .18, M('#8494b0'), r=.12); [slab(0, y - .5 + i * .25, 2.46, 1.2, .1, .03, M('#4f5d78'), r=.02) for i in range(5)]
    star(0, 3.4, 2.31, .26, M('#e3173e'))
def f_coach(tail=False):
    W = 2.8; L = 9.6; slab(0, 0, .3, W, L, 1.9, M('#e3173e', .3), r=.3, bev=.22); slab(0, 0, 2.2, W - .6, L - .6, .08, M('#eef3fb'), r=.22)
    for s in (-1, 1): slab(s * 1.2, 0, 2.12, .16, L - .6, .05, M(GOLD), r=.04)
    for y in (3.2, 0, -3.2): slab(0, y, 2.27, 1.4, 1.5, .2, M('#c4d0e2'), r=.14); cyl(0, y, 2.47, .46, .02, M('#5c6982')); cyl(0, y, 2.49, .14, .02, M('#c4d0e2'))
    for y in (1.6, -1.6): slab(0, y, 2.27, 1.9, .16, .05, M('#9fb0cc'), r=.04)
    if tail: [slab(s * .95, -4.72, 1.6, .4, .18, .3, M(TAIL, .4, 0, .6), r=.06) for s in (-1, 1)]
def hull(w, l, h, c, inner, bow=1.2, z=0):
    pts = []
    for s in (1, -1):
        seq = [(w * .36, -l / 2), (w / 2, -l / 2 + .3), (w / 2, l / 2 - bow * 2), (w * .4, l / 2 - bow), (w * .2, l / 2 - bow * .4), (.02, l / 2)]
        pts += [(s * x, y) for x, y in (seq if s > 0 else seq[::-1])]
    poly(pts, z, h, M(c, .35)); k = 1 - .34 / w; poly([(x * k, y * .965) for x, y in pts], z + h, .02, M(inner, .6))
def f_longtail():
    L = 9.0; hull(1.6, L, .6, '#1769ff', '#dfe8f6', 2.0)
    for y in (2.2, 1.4): slab(0, y, .63, 1.15, .3, .1, M('#ff5a1f'), r=.05)
    slab(0, -.9, 1.5, 1.62, 3.6, .12, M('#ffffff'), r=.14, bev=.06)
    for i in range(6): slab(0, -2.45 + i * .62, 1.62, 1.56, .31, .03, M('#f0142f'), r=.03)
    for y, c in ((3.9, '#ff4d9d'), (3.72, GOLD), (3.54, '#35b6ff')): ball(0, y, .8, .24, M(c), s=(1.1, .6, 1), sub=2)
    slab(0, -3.5, .7, .62, .7, .35, M('#3a4662', .4, .4), r=.1); bar((0, -3.6, .9), (.0, -5.0, .4), .09, M(CHROME, .3, .5)); person(.42, -3.2, '#ffb800', '#1f2433', 0, z=.5)
def f_barge():
    L = 9.6; hull(3.0, L, .9, '#26365f', '#5d6d90', 1.1)
    for i, c in enumerate(['#ff5a1f', '#1769ff', '#e3173e', '#ffb800']): 
        x = -.6 if i % 2 == 0 else .6; y = 1.9 - (i // 2) * 2.5
        slab(x, y, .95, 1.1, 2.3, .8, M(c, .4), r=.05, bev=.04); [slab(x, y - .9 + j * .36, 1.75, .95, .09, .04, M(shade(c, .35)), r=.02) for j in range(6)]
    slab(0, -3.3, .95, 2.2, 1.7, .9, M(WHITE), r=.2, bev=.1); slab(0, -2.6, 1.3, 1.9, .4, .6, glass(), r=.1); cyl(.5, -3.6, 1.85, .22, .5, M('#e3173e')); slab(-.4, -3.5, 1.85, .7, .6, .1, M('#9fb0cc'), r=.08)

VEH = {}
def V(name, size, fn, *a): VEH[name] = (size, fn, a)
for n, c in dict(red='#f0142f', blue='#1769ff', yellow='#ffc21a', white='#eef3fb', purple='#7a3df0', orange='#ff6a13', cyan='#12b5e8').items(): V('car_' + n, (1.9, 4.0), car, c)
V('taxi_pink', (1.9, 4.0), f_taxi, '#ff3d9a', WHITE); V('taxi_blue', (1.9, 4.0), f_taxi, '#1769ff', '#ffc21a')
V('moto_red', (1.22, 2.9), f_bike, '#f0142f', '#1769ff', WHITE); V('moto_blue', (1.22, 2.9), f_bike, '#1769ff', '#ffc21a', '#f0142f')
V('moto_yellow', (1.22, 2.9), f_bike, '#ffc21a', '#f0142f', '#1769ff'); V('moto_purple', (1.22, 2.9), f_bike, '#7a3df0', WHITE, '#ff6a13')
V('tuktuk_blue', (1.62, 3.2), f_tuktuk, '#1769ff', '#ffc21a'); V('tuktuk_red', (1.62, 3.2), f_tuktuk, '#f0142f', '#ffc21a')
V('tuktuk_purple', (1.62, 3.2), f_tuktuk, '#7a3df0', '#ff8fc8'); V('tuktuk_yellow', (1.62, 3.2), f_tuktuk, '#ffb800', '#1769ff')
V('songthaew_red', (1.98, 4.9), f_songthaew, '#f0142f', WHITE); V('songthaew_blue', (1.98, 4.9), f_songthaew, '#1769ff', '#ffc21a')
V('bus_red', (2.45, 8.8), f_bus, '#f0142f', '#eef3fb'); V('bus_blue', (2.45, 8.8), f_bus, '#1769ff', '#eef3fb')
V('truck_blue', (2.36, 7.2), f_truck, '#1769ff', '#dfe7f3'); V('truck_orange', (2.36, 7.2), f_truck, '#eef3fb', '#ff6a13')
V('ambulance', (2.05, 5.0), f_ambulance); V('police', (1.9, 4.0), f_police); V('getaway', (1.9, 4.0), f_getaway)
V('delivery_purple', (1.22, 3.0), f_delivery, '#7a3df0'); V('delivery_cyan', (1.22, 3.0), f_delivery, '#0aa5f5')
V('icecream', (2.05, 4.6), f_icecream); V('learner', (1.9, 4.0), f_learner); V('tow', (2.15, 5.6), f_tow); V('car_broken', (1.9, 4.0), f_broken)
V('parade_lead', (2.35, 6.0), f_float, 'lead'); V('parade_swan', (2.35, 6.0), f_float, 'swan'); V('parade_crown', (2.35, 6.0), f_float, 'crown')
V('parade_elephant', (1.9, 4.6), f_elephant); V('parade_marchers', (2.0, 4.0), f_marchers)
V('train_loco', (2.8, 9.6), f_loco); V('train_coach', (2.8, 9.6), f_coach); V('train_tail', (2.8, 9.6), f_coach, True)
V('boat_longtail', (1.6, 9.0), f_longtail); V('boat_barge', (3.0, 9.6), f_barge)
WRECK = dict(car='car_red', moto='moto_red', tuktuk='tuktuk_blue', songthaew='songthaew_red', bus='bus_red', truck='truck_blue', ambulance='ambulance', police='police', getaway='getaway', delivery='delivery_purple', icecream='icecream', learner='learner', taxi='taxi_pink', parade='parade_lead')
PED = {}
for n, kw in dict(a=dict(c='#f0142f', hair='#1f2433'), b=dict(c='#1769ff', hair='#3b2a4a', bag='#ffc21a'), c=dict(c='#ffc21a', hair='#1f2433', pants='#1769ff'), d=dict(c='#ff5db1', hair='#54306e', hat='#ffffff'),
                  e=dict(c='#eef3fb', hair='#1f2433', pants='#1b2f7a', bag='#f0142f'), fan=dict(c='#7a3df0', hair='#1f2433', hat='#ffc21a', arms=1)).items():
    for st, fr in ((1, '_1'), (-1, '_2')): PED['ped_' + n + fr] = dict(kw, step=st)
PED['officer'] = dict(c='#c9f019', hair='#1f2433', hat='#ffffff', arms=1.5, pants='#1d2c66')

def wreckify(size):
    """crush the front, shake every part, add scorch + debris; materials are already darkened by DARKEN"""
    global DARKEN
    R = random.Random(int(size[1] * 10)); w, l = size
    for o in OBJ:
        if o.type != 'MESH': continue
        for v in o.data.vertices:
            p = o.matrix_basis @ v.co; n = noise.noise_vector(Vector((p.x * 1.7, p.y * 1.7, p.z))) * .2
            if p.y > l * .18: n.y -= (p.y - l * .18) * .28 + .12 * abs(noise.noise(p * 3))
            v.co += n
        o.location.x += R.uniform(-.05, .05); o.rotation_euler.z += R.uniform(-1, 1) * (.09 if l < 5.2 else .03)
    DARKEN = 1.0
    top = 1.0 if l < 3.5 else 1.25 if l < 5.2 else 2.1
    for i in range(4): ball(R.uniform(-.2, .2) * w, l * (.16 + R.random() * .2), top - .28, .2 + w * .05, M('#15171d', 1), s=(1.2, 1, .5), rough=.4, seed=i, sub=3)
    for i in range(9):
        a = R.uniform(0, 6.28); slab(math.cos(a) * w * .62, math.sin(a) * l * .53, 0, .12 + R.random() * .2, .1 + R.random() * .12, .06, M(R.choice(['#8fa3c0', '#3a4256', '#bfe3ff', '#ff6a13'])), r=.02, rz=a * 2)
    if l > 3: cyl(w * .56, l * .40, 0, .27, .16, M(TYRE, .9)); cyl(w * .56, l * .40, .16, .12, .02, M(CHROME, .3, .5))

# ---------------------------------------------------------------- city
def rim(w, l, z, c, t=.22, h=.22):
    m = M(c, .7)
    for s in (-1, 1): slab(s * (w - t) / 2, 0, z, t, l, h, m, r=.03, bev=.03); slab(0, s * (l - t) / 2, z, w - 2 * t + .02, t, h, m, r=.005, bev=.03)
def block(w, l, h, wall, roof, x=0, y=0, z=0):
    slab(x, y, z, w, l, h, M(wall, .7), r=.12, bev=.03); slab(x, y, z + h - .02, w - .3, l - .3, .04, M(roof, .85), r=.06)
    i = len(OBJ); rim(w, l, z + h, shade(wall, .35)); [setattr(o, 'location', (o.location.x + x, o.location.y + y, o.location.z)) for o in OBJ[i:]]
def ac(x, y, z, s=.9):
    slab(x, y, z, s, s, .4, M('#e3eaf5', .5), r=.08); cyl(x, y, z + .4, s * .36, .02, M('#46536e')); cyl(x, y, z + .42, s * .1, .02, M('#e3eaf5'))
    for a in (0, math.pi / 2): slab(x, y, z + .415, s * .7, .05, .012, M('#a9b8d0'), r=.01, rz=a + .5)
def tank(x, y, z, c='#1f8bff', r=.5): cyl(x, y, z, r, .9, M(c, .3)); cyl(x, y, z + .9, r * .62, .08, M(shade(c, .3), .3)); cyl(x, y, z + .98, r * .2, .05, M(shade(c, -.2)))
def solar(x, y, z, nx=2, ny=3):
    for i in range(nx):
        for j in range(ny):
            px = x + (i - (nx - 1) / 2) * .95; py = y + (j - (ny - 1) / 2) * .66; slab(px, py, z + .1, .88, .58, .05, M('#e3eaf5'), r=.02); slab(px, py, z + .15, .8, .5, .012, M('#1642a8', .15), r=.01)
            for k in (-.2, 0, .2): slab(px + k, py, z + .163, .02, .5, .004, M('#6f9bff'), r=.005)
def skylight(x, y, z, w=1.6, l=1.0): slab(x, y, z, w, l, .2, M('#e3eaf5'), r=.05); slab(x, y, z + .2, w - .2, l - .2, .04, M('#49b4ff', .1), r=.03); slab(x - w * .16, y, z + .242, .14, l - .24, .006, M('#bfe6ff'), r=.02, rz=.25)
def stairbox(x, y, z, c='#c4d0e2'): slab(x, y, z, 1.3, 1.1, .9, M(c, .7), r=.06); slab(x, y, z + .9, 1.1, .9, .04, M(shade(c, -.2)), r=.04)
def helipad(x, y, z, r=1.5): cyl(x, y, z, r, .14, M('#3b4a6b')); cyl(x, y, z + .14, r * .88, .012, M(WHITE)); cyl(x, y, z + .152, r * .78, .012, M('#e3173e')); text('H', x, y, z + .18, r * 1.25, M('#ffffff'))
def umbrella(x, y, z, c, c2=WHITE, r=.62):
    for i in range(8):
        a, b = i * math.pi / 4, (i + 1) * math.pi / 4; me = bpy.data.meshes.new('u'); me.from_pydata([(0, 0, .36), (r * math.cos(a), r * math.sin(a), 0), (r * math.cos(b), r * math.sin(b), 0)], [], [(0, 1, 2)]); me.update(); add(me, M(c if i % 2 else c2, .7), (x, y, z), smooth=False)
    ball(x, y, z + .37, .07, M(GOLD), sub=2)
def bush(x, y, z, r, c, seed=0): ball(x, y, z, r, M(c, .85), s=(1, 1, .75), rough=.45, seed=seed)
def tree(c, r=1.2, seed=0, x=0, y=0):
    R = random.Random(seed); cyl(x, y, 0, .16, 1.0, M('#56627a')); ball(x, y, 1.5, r * .78, M(shade(c, -.12), .85), s=(1, 1, .7), rough=.4, seed=seed)
    for i in range(7): a = i * .9 + R.random() * .5; ball(x + math.cos(a) * r * .5, y + math.sin(a) * r * .5, 1.65 + R.random() * .25, r * (.42 + R.random() * .12), M(shade(c, R.choice([0, .1, .2])), .85), s=(1, 1, .7), rough=.4, seed=seed + i)
    ball(x - r * .12, y + r * .16, 2.2, r * .42, M(shade(c, .28), .85), s=(1, 1, .7), rough=.4, seed=seed + 9)
def palm(x=0, y=0, r=1.4, c='#17a35b'):
    cyl(x, y, 0, .14, 2.2, M('#8494b0'))
    for i in range(9):
        a = i * 2 * math.pi / 9; d = (math.cos(a), math.sin(a)); q = (-d[1], d[0]); col = M(shade(c, .18 if i % 2 else 0), .7)
        poly([(x, y), (x + d[0] * r * .4 + q[0] * .22, y + d[1] * r * .4 + q[1] * .22), (x + d[0] * r, y + d[1] * r), (x + d[0] * r * .4 - q[0] * .22, y + d[1] * r * .4 - q[1] * .22)], 2.2 + .05 * (i % 2), .03, col)
    ball(x, y, 2.3, .18, M(GOLD), sub=2)
def tower(wall, roof, setback, extra):
    block(6.4, 6.4, 1.2, wall, roof); block(6.4 * setback, 6.4 * setback, 1.0, shade(wall, .12), roof, 0, .3, 1.2); extra(2.24)
def glassroof(w, l, z, c='#2f8fe8'):
    slab(0, 0, z, w, l, .3, M(c, .12), r=.1)
    n = int(w / .7)
    for i in range(n + 1): slab(-w / 2 + i * w / n, 0, z + .3, .06, l, .03, M('#d9ebff'), r=.01)
    n = int(l / .7)
    for i in range(n + 1): slab(0, -l / 2 + i * l / n, z + .3, w, .06, .03, M('#d9ebff'), r=.01)
def shophouses(cols, seed, awn):
    R = random.Random(seed); n = len(cols); w = 6.4 / n
    for i, c in enumerate(cols):
        x = -3.2 + w * (i + .5); d = R.choice([4.9, 5.3, 5.6])
        slab(x, .5, 0, w - .04, d, 1.1, M('#dfe7f3', .7), r=.04); gable(x, .5 + .2, 1.1, w - .1, d - .5, .75, M(c, .6), M(shade(c, -.2), .6))
        slab(x, .7, 1.82, .13, d - .5, .08, M(shade(c, .45)), r=.03)
        if R.random() < .6: ac(x + w * .2, .5 - d / 2 + .9, 1.45, .55)
        for k in range(5): slab(x - (w - .1) / 2 + (w - .1) * (k + .5) / 5, .5 - d / 2 - .28, .8, (w - .1) / 5, .62, .04, M(awn[i % len(awn)] if k % 2 == 0 else WHITE), r=.01)
def warehouse(c, n=2):
    w = 6.4 / n
    for i in range(n):
        x = -3.2 + w * (i + .5); slab(x, 0, 0, w, 6.3, 1.0, M('#c4d0e2', .7), r=.05); gable(x, 0, 1.0, w - .06, 6.2, .7, M(c, .45), M(shade(c, -.18), .45))
        for k in range(15): 
            for s in (-1, 1): bar((x, -3 + k * .43, 1.73), (x + s * (w / 2 - .05), -3 + k * .43, 1.03), .05, M(shade(c, .22 if s < 0 else 0)))
        slab(x, 0, 1.7, .22, 6.2, .09, M(WHITE), r=.03)
        for y in (-1.8, 1.8): cyl(x, y, 1.75, .26, .3, M(CHROME, .3, .5))
def market(cols):
    slab(0, 0, 0, 6.6, 6.6, .05, M('#b7c4d9', .8), r=.1)
    for r in range(4):
        for c in range(4):
            k = cols[(r * 3 + c) % len(cols)]; x = -2.4 + c * 1.6; y = -2.4 + r * 1.6
            if (r + c) % 3 == 2: umbrella(x, y, 1.0, k, r=.72)
            else:
                gable(x, y, .95, 1.3, 1.3, .35, M(k, .6), M(shade(k, -.16), .6)); slab(x, y, 1.28, .16, 1.3, .04, M(WHITE), r=.02)
def temple():
    slab(0, 0, 0, 6.4, 6.4, .25, M('#eef3fb', .7), r=.15); rim(6.4, 6.4, .25, '#ffffff', .2, .18)
    for w, l, z, c in ((4.4, 5.4, .9, '#1b3fae'), (3.3, 4.3, 1.5, '#e3173e'), (2.1, 3.1, 2.1, '#ff6a13')):
        gable(0, 0, z - .06, w + .24, l + .24, .9, M(GOLD, .3, .1)); gable(0, 0, z, w, l, .95, M(c, .4), M(shade(c, -.2), .4))
    slab(0, 0, 3.03, .16, 3.3, .12, M(GOLD, .3, .2), r=.05)
    for s in (-1, 1): ball(0, s * 1.7, 3.15, .18, M(GOLD, .3, .2)); ball(s * 2.6, 2.6, .6, .36, M(GOLD, .3, .2)); ball(s * 2.6, -2.6, .6, .36, M(GOLD, .3, .2)); cyl(s * 2.6, 2.6, .9, .2, .8, M(GOLD, .3, .2), .03); cyl(s * 2.6, -2.6, .9, .2, .8, M(GOLD, .3, .2), .03)
def stadium():
    W = 14.6; L = 14.6; wall = M('#dfe7f3', .7); slab(0, 0, 0, W, L, .9, wall, r=5.4, bev=.1)
    for i, c in enumerate(['#ffffff', '#f0142f', '#ffffff', '#1769ff', '#1749c4']): slab(0, 0, .9 + .002 * i, W - .5 - i * .85, L - .5 - i * .85, .03 + i * .01, M(c if i else '#eef3fb', .7), r=5.2 - i * .3, bev=.01)
    slab(0, 0, .95, 9.4, 9.9, .06, M('#8fa3c0'), r=2.4, bev=.01)
    for i in range(8): slab(0, -3.85 + i * 1.1, 1.02, 6.6, 1.1, .01 , M('#22a95f' if i % 2 else '#2bbd6d', .9), r=.01, bev=.004)
    m = M('#ffffff'); z = 1.04
    for s in (-1, 1): slab(s * 3.1, 0, z, .08, 8.2, .01, m, r=.01, bev=.004); slab(0, s * 4.1, z, 6.28, .08, .01, m, r=.01, bev=.004); slab(0, s * 3.2, z, 2.8, .08, .01, m, r=.01, bev=.004); slab(1.4, s * 3.65, z, .08, .9, .01, m, r=.01, bev=.004); slab(-1.4, s * 3.65, z, .08, .9, .01, m, r=.01, bev=.004)
    slab(0, 0, z, 6.2, .08, .01, m, r=.01, bev=.004); cyl(0, 0, z, .95, .008, m, bev=.004); cyl(0, 0, z + .004, .87, .008, M('#2bbd6d', .9), bev=.004)
    for i in range(24):
        a = i * math.pi / 12; slab(math.cos(a) * 5.9, math.sin(a) * 5.9, 1.0, .1, 2.2, .03, M('#b7c4d9'), r=.02, rz=a + math.pi / 2)
    for x in (-1, 1):
        for y in (-1, 1): slab(x * 6.1, y * 6.1, 1.0, 1.5, .5, 1.6, M('#fff6c9', .4, 0, .8), r=.1, rz=-x * y * math.pi / 4)
def hospital(): block(6.4, 6.4, 1.5, '#eef3fb', '#b7c9e6'); slab(-1.3, 1.3, 1.5, 2.9, 2.9, .2, M('#1769ff'), r=.3); plus(-1.3, 1.3, 1.71, 2.1, M('#ffffff')); helipad(1.5, -1.4, 1.5, 1.25); ac(1.6, 1.9, 1.5); ac(2.4, .8, 1.5, .7); ac(-2.2, -1.6, 1.5); stairbox(-.8, -2.1, 1.5)
def school():
    slab(0, 0, 0, 6.6, 6.6, .04, M('#9db4dc', .8), r=.1); slab(0, 2.0, .04, 6.4, 2.2, 1.2, M('#eef3fb'), r=.05); gable(0, 2.0, 1.2, 2.2, 6.4, .7, M('#1f8bff', .5), M('#176fd6', .5), rz=math.pi / 2); slab(0, 2.0, 1.88, 6.4, .14, .06, M(WHITE), r=.03)
    slab(-2.2, -.9, .04, 1.9, 3.6, 1.2, M('#eef3fb'), r=.05); gable(-2.2, -.9, 1.2, 1.9, 3.6, .6, M('#1f8bff', .5), M('#176fd6', .5)); slab(1.1, -1.1, .05, 3.5, 2.6, .02, M('#ff5a3c', .8), r=.05, bev=.005)
    cyl(1.1, -1.1, .075, .62, .004, M(WHITE), bev=.002); cyl(1.1, -1.1, .08, .54, .004, M('#ff5a3c', .8), bev=.002); slab(1.1, -1.1, .08, .07, 2.5, .004, M(WHITE), r=.01, bev=.002); cyl(2.9, .45, 0, .12, 2, M(CHROME)); [slab(2.6, .45 - .1 + k * .1, 2, .6, .1, .02, M(c), r=.005) for k, c in enumerate(['#f0142f', '#1749c4', '#f0142f'])]
def pool(x, y, z, w=2.2, l=1.5): slab(x, y, z, w + .3, l + .3, .08, M(WHITE), r=.2); slab(x, y, z + .08, w, l, .012, M('#22c3ff', .1), r=.16); [slab(x - w * .2 + k * .5, y + .1 * k, z + .093, .3, .04, .004, M('#c9f3ff'), r=.015) for k in (-.6, .5, 1.3)]; [slab(x + w * .72, y - .4 + k * .5, z, .5, .26, .1, M('#ff5a1f'), r=.05) for k in (0, 1, 2)]
def mall():
    slab(0, 0, 0, 14.4, 6.4, 1.3, M('#dfe7f3', .7), r=.4); slab(0, 0, 1.3, 14.0, 6.0, .05, M('#8fa6cc', .8), r=.3); slab(0, 0, 1.35, 5.4, 4.2, .5, M('#eef3fb'), r=.8, bev=.1); glassroof(4.6, 3.4, 1.85)
    slab(-5.0, 1.3, 1.35, 2.8, 2.2, .25, M('#f0142f'), r=.2); star(-5.0, 1.3, 1.62, .85, M(WHITE)); solar(5.0, 1.3, 1.35, 3, 3)
    for x in (3.7, 4.9, 6.1): ac(x, -1.8, 1.35, .95)
    for x in (-6.1, -4.9, -3.7): ac(x, -1.6, 1.35, .95)
def station():
    slab(0, 0, 0, 14.4, 5.6, 1.0, M('#dfe7f3'), r=.2); gable(0, 0, 1.0, 5.6, 14.3, 1.1, M('#f0142f', .5), M('#c00f28', .5), rz=math.pi / 2); slab(0, 0, 2.06, 14.3, .22, .08, M(WHITE), r=.04)
    for x in range(-6, 7, 2): bar((x, 2.75, 1.06), (x, 0, 2.14), .1, M('#ff6b7d')); bar((x, -2.75, 1.06), (x, 0, 2.14), .1, M('#e3173e'))
    slab(0, 0, 1.6, 2.6, 2.6, 1.0, M(WHITE), r=.15); cyl(0, 0, 2.6, 1.0, .08, M(GOLD)); cyl(0, 0, 2.68, .86, .03, M('#ffffff')); bar((0, 0, 2.76), (0, .6, 2.76), .09, M(INK)); bar((0, 0, 2.76), (.42, -.1, 2.76), .09, M('#f0142f'))
def house(c, seed=0):
    slab(0, 0, 0, 6.6, 6.6, .05, M('#a9bddd', .85), r=.3); slab(-.5, .7, .05, 4.2, 3.8, 1.0, M(WHITE), r=.08); gable(-.5, .7, 1.05, 4.5, 4.1, 1.0, M(c, .55), M(shade(c, -.2), .55)); slab(-.5, .7, 2.0, .16, 4.1, .08, M(shade(c, .5)), r=.03)
    slab(1.9, -1.5, .05, 1.9, 2.6, .9, M(WHITE), r=.06); gable(1.9, -1.5, .95, 2.1, 2.7, .6, M(c, .55), M(shade(c, -.2), .55)); pool(-1.4, -2.2, .05, 2.0, 1.1); tree('#22b066', .85, 4 + seed, 2.4, 2.4)
def kenney(name, scale, rz=0):
    """import one CC0 Kenney City Builder model; parts join OBJ so clear() removes them"""
    before = set(bpy.data.objects); bpy.ops.import_scene.gltf(filepath=os.path.join(KENNEY, name + '.glb'))
    new = [o for o in bpy.data.objects if o not in before]; root = bpy.data.objects.new('k', None); S.collection.objects.link(root)
    for o in new:
        if o.parent is None: o.parent = root
    root.scale = (scale,) * 3; root.rotation_euler = (0, 0, rz); OBJ.extend(new + [root]); return new

CITY = {}
def C(name, canvas, size, fn): CITY[name] = (canvas, size, fn)
B = (6.4, 6.4); c9 = (9.4, 9.4)
reds = ['#f0142f', '#1769ff', '#ffb800']
# district 1 - old town
C('d1_shophouse_a', c9, B, lambda: shophouses(['#e23a4e', '#2f6fe0', '#5c7299', '#e23a4e'], 1, reds)); C('d1_shophouse_b', c9, B, lambda: shophouses(['#5c7299', '#7a5af0', '#2f8fe8'], 2, ['#ff5db1', '#1769ff'])); C('d1_house', c9, B, lambda: house('#e23a4e')); C('d1_flat', c9, B, lambda: (block(6.4, 6.4, 1.2, '#b9c8e0', '#7f93b8'), tank(-1.9, 1.9, 1.2), tank(-.7, 1.9, 1.2), ac(1.9, 1.9, 1.2), stairbox(1.6, -1.5, 1.2), slab(-1.4, -1.4, 1.2, 2.4, 2.0, .05, M('#ff5a3c', .8), r=.1), umbrella(-1.4, -1.4, 1.9, '#1769ff')))
# district 2 - stadium / night life
C('d2_tower_a', c9, B, lambda: tower('#8fa6cc', '#4d6391', .66, lambda z: (helipad(0, .3, z, 1.5), ac(-2.5, -2.5, 1.22, .8), ac(2.5, -2.5, 1.22, .8)))); C('d2_club', c9, B, lambda: (block(6.4, 6.4, 1.2, '#6a7bb0', '#3a4678'), slab(0, 1.0, 1.2, 4.6, 2.2, .2, M('#7a3df0', .4, 0, .3), r=.3), star(0, 1.0, 1.42, .95, M('#ffe23d', .4, 0, .4)), ac(-1.9, -1.8, 1.2), ac(0, -1.8, 1.2), ac(1.9, -1.8, 1.2))); C('d2_glass', c9, B, lambda: (block(6.4, 6.4, 1.2, '#dfe7f3', '#8fa6cc'), glassroof(4.4, 4.4, 1.3)))
# district 3 - riverside
C('d3_warehouse_a', c9, B, lambda: warehouse('#1f7be0')); C('d3_warehouse_b', c9, B, lambda: warehouse('#e2455a', 3)); C('d3_market', c9, B, lambda: market(['#f0142f', '#1769ff', '#ffc21a', '#ff5db1', '#12b5e8'])); C('d3_house', c9, B, lambda: house('#2f6fe0', 3))
# district 4 - festival
C('d4_temple', c9, B, temple); C('d4_shophouse', c9, B, lambda: shophouses(['#ff4d8d', '#7a5af0', '#ff4d8d'], 5, ['#7a3df0', '#f0142f'])); C('d4_hotel', c9, B, lambda: (block(6.4, 6.4, 1.2, '#eef3fb', '#9db4dc'), pool(-.9, 1.1, 1.2, 2.8, 1.9), umbrella(2.1, -1.2, 1.8, '#f0142f'), umbrella(.6, -1.6, 1.8, '#ffc21a'), stairbox(-1.9, -1.8, 1.2)))
# district 5 - central business district
C('d5_tower_a', c9, B, lambda: tower('#5f7fc0', '#33497d', .7, lambda z: (solar(0, .9, z, 3, 3), ac(-1.1, -.95, z, .9), ac(.2, -.95, z, .9), ac(1.4, -.95, z, .7)))); C('d5_tower_b', c9, B, lambda: tower('#e3eaf5', '#a9bddd', .62, lambda z: (skylight(0, 1.0, z, 2.6, 1.4), stairbox(-.8, -.7, z), tank(1.0, -.7, z, '#e3eaf5', .5)))); C('d5_tower_c', c9, B, lambda: (cyl(0, 0, 0, 3.2, 1.2, M('#8fb4ee', .4)), cyl(0, 0, 1.2, 2.7, .8, M('#2f6fe0', .15)), cyl(0, 0, 2.0, 2.3, .1, M('#dbe8fb')), [slab(math.cos(i * math.pi / 8) * 2.5, math.sin(i * math.pi / 8) * 2.5, 2.0, .07, .5, .02, M('#dbe8fb'), r=.02, rz=i * math.pi / 8 + math.pi / 2) for i in range(16)], helipad(0, 0, 2.1, 1.5)))
# landmarks
C('hospital', c9, B, hospital); C('school', c9, B, school); C('stadium', (17.6, 17.6), (14.6, 14.6), stadium); C('mall', (17.4, 9.4), (14.4, 6.4), mall); C('station', (17.4, 9.4), (14.4, 5.6), station)
# Kenney CC0 fountain
if KENNEY:
    C('park_fountain', c9, (7.4, 7.4), lambda: kenney('pavement-fountain', 7.4))
# props
P = (5.4, 5.4)
C('tree_a', P, (2.4, 2.4), lambda: tree('#1fa860', 1.2, 1)); C('tree_b', P, (2.0, 2.0), lambda: tree('#18966a', 1.0, 5)); C('tree_pink', P, (2.4, 2.4), lambda: tree('#ff6fb5', 1.2, 2)); C('tree_purple', P, (2.2, 2.2), lambda: tree('#8f5cf5', 1.1, 3)); C('tree_yellow', P, (2.2, 2.2), lambda: tree('#ffc930', 1.1, 8)); C('palm', P, (2.8, 2.8), palm); C('bush', P, (1.2, 1.2), lambda: (bush(-.25, 0, .3, .42, '#1fa860', 1), bush(.28, .06, .3, .4, '#33c178', 2), ball(.1, .2, .62, .09, M('#ff5db1'), sub=2), ball(-.3, -.1, .64, .09, M('#ffffff'), sub=2)))
C('planter', P, (1.8, .7), lambda: (slab(0, 0, 0, 1.8, .7, .4, M('#dfe7f3'), r=.12), [bush(-.55 + i * .37, 0, .45, .24, ['#1fa860', '#33c178'][i % 2], i) for i in range(4)], [ball(-.5 + i * .34, (-1) ** i * .1, .68, .09, M(['#f0142f', '#ffc21a', '#ff5db1', WHITE][i]), sub=2) for i in range(4)]))
C('umbrella_red', P, (1.4, 1.4), lambda: umbrella(0, 0, 1, '#f0142f', r=.75)); C('umbrella_blue', P, (1.4, 1.4), lambda: umbrella(0, 0, 1, '#1769ff', r=.75)); C('umbrella_yellow', P, (1.4, 1.4), lambda: umbrella(0, 0, 1, '#ffb800', r=.75))
C('cone', (2, 2), (.5, .5), lambda: (slab(0, 0, 0, .6, .6, .07, M('#ff5a1f'), r=.08), cyl(0, 0, .07, .23, .26, M('#ff5a1f', .4, 0, .1), .16), cyl(0, 0, .33, .16, .15, M(WHITE), .1), cyl(0, 0, .48, .1, .25, M('#ff5a1f'), .03)))
C('barricade', (4, 2), (2.2, .4), lambda: ([slab(-.9 + i * .3, 0, .6, .3, .26, .1, M('#f0142f' if i % 2 else WHITE), r=.01) for i in range(7)], [slab(s * .8, 0, 0, .12, .7, .4, M('#59637a'), r=.03) for s in (-1, 1)], [ball(s * .8, 0, .85, .13, M('#ffb31a', .3, 0, .8), sub=2) for s in (-1, 1)]))
C('lamp_post', P, (.4, 1.8), lambda: (cyl(0, -.8, 0, .16, .3, M('#59637a')), bar((0, -.8, 2.4), (0, .6, 2.6), .1, M('#8494b0')), slab(0, .7, 2.5, .34, .6, .1, M('#dfe7f3'), r=.1), slab(0, .7, 2.6, .2, .4, .02, M('#fff3b8', .4, 0, .5), r=.06)))
C('bus_shelter', (4, 6), (1.2, 3.4), lambda: (slab(0, 0, 1.4, 1.15, 3.4, .12, M('#1769ff', .3), r=.12), slab(0, 0, 1.52, .9, 3.1, .02, M('#5da0ff', .2), r=.08), [slab(0, -1.2 + i * .8, 1.54, 1.0, .07, .03, M(WHITE), r=.02) for i in range(4)]))
C('rail_barrier', (7, 2), (5.4, .3), lambda: ([slab(-2.4 + i * .55, 0, 1.0, .55, .22, .12, M('#f0142f' if i % 2 else WHITE), r=.02) for i in range(10)], slab(-2.85, 0, 0, .6, .6, .9, M('#3b4a6b'), r=.12), ball(-2.85, 0, 1.0, .18, M('#ff2036', .3, 0, .8), sub=2)))

# ---------------------------------------------------------------- render
def shoot(name, canvas, kind):
    light(kind); rx, ry = round(canvas[0] * PPM / 2) * 2, round(canvas[1] * PPM / 2) * 2
    S.render.resolution_x, S.render.resolution_y = rx, ry; cam.data.ortho_scale = max(rx, ry) / PPM
    S.render.filepath = os.path.join(OUT, name + '.png'); bpy.ops.render.render(write_still=True)
def want(n):
    """--only re-renders the named prefixes; a plain run resumes and skips files already in --out"""
    if COVER: return False
    return any(n.startswith(p) for p in ONLY) if ONLY else not any(os.path.exists(os.path.join(OUT, f'{k}~{n}.png')) for k in 'vpc')
def catcher():
    me = bpy.data.meshes.new('c'); me.from_pydata([(-40, -40, 0), (40, -40, 0), (40, 40, 0), (-40, 40, 0)], [], [(0, 1, 2, 3)]); o = add(me, M('#ffffff', 1), smooth=False); o.is_shadow_catcher = True
import json
meta = {}
for n, (size, fn, a) in VEH.items():
    meta['v/' + n] = size
    if want(n): fn(*a); shoot('v~' + n, (size[0] + 1.6, size[1] + (3 if n in ('car_broken', 'boat_longtail') else 1.6)), 'vehicle'); clear()
for n, src in WRECK.items():
    size, fn, a = VEH[src]; meta['v/wreck_' + n] = size
    if want('wreck_' + n): DARKEN = .55; fn(*a); wreckify(size); DARKEN = 1.0; shoot('v~wreck_' + n, (size[0] + 2, size[1] + 1.8), 'vehicle'); clear()
for n, kw in PED.items():
    meta['p/' + n] = (.75, .9)
    if want(n): person(0, 0, **kw); grow(1.15); shoot('p~' + n, (2, 2), 'vehicle'); clear()
for n, (canvas, size, fn) in CITY.items():
    meta['c/' + n] = size
    if want(n): fn(); catcher(); shoot('c~' + n, canvas, 'city'); clear()
json.dump(meta, open(os.path.join(OUT, 'sizes.json'), 'w'), indent=1)

if COVER: exec(compile(open(os.path.join(os.path.dirname(os.path.abspath(__file__)), 'build-solo-traffic-cover.py')).read(), 'cover', 'exec'))
