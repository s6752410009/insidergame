"""Cover scene (perspective, dusk) built from the sprite models. Run through build-solo-traffic-art.py --cover FILE.png [--cover-scale 50]."""
R = random.Random(4)
def put(fn, *a, at=(0, 0), rz=0, k=1):
    OBJ.clear(); fn(*a); bpy.context.view_layer.update(); root = bpy.data.objects.new('r', None); S.collection.objects.link(root)
    for o in OBJ: o.parent = root
    root.location = (*at, .02); root.rotation_euler = (0, 0, math.radians(rz)); root.scale = (k,) * 3; OBJ.clear()
ROAD = M('#39435f', .55); PAVE = M('#8e9cc4', .8); LINE = M('#f4f7fd', .6, 0, .12); YEL = M('#ffc928', .6, 0, .15); H = 2.9
slab(0, 0, -.3, 160, 160, .3, ROAD, r=.1)
for sx in (-1, 1):
    for sy in (-1, 1): slab(sx * (H + 25), sy * (H + 25), -.02, 50, 50, .2, M('#e6ebf8', .7), r=1.2, bev=.05); slab(sx * (H + 25), sy * (H + 25), 0, 49.6, 49.6, .2, PAVE, r=1.1, bev=.03)
for k in range(4):
    c, s = round(math.cos(k * math.pi / 2)), round(math.sin(k * math.pi / 2)); rot = k * math.pi / 2
    def mark(x, y, w, l, m): slab(x * c - y * s, x * s + y * c, .0, w, l, .012, m, r=.02, bev=.003, rz=rot)
    mark(-H / 2, -H - 2.6, H - .4, .34, LINE)
    for i in range(6): mark(-H + .5 + i * .95, -H - 1.2, .5, 1.5, LINE)
    for i in range(14): mark(0, -H - 4 - i * 2.2, .16, 1.2, YEL)
def building(x, y, w, l, h, c, lit):
    slab(x, y, 0, w, l, h, M(c, .5), r=.15, bev=.05); slab(x, y, h, w + .2, l + .2, .25, M(shade(c, .35), .6), r=.15); ac(x - w * .2, y, h + .25, 1.2)
    for z in range(int((h - 1) / 1.5)):
        for i in range(int(w / 1.25)):
            on = R.random() < .55; m = M(lit if on else '#20305e', .2, 0, 1.5 if on else 0); slab(x - w / 2 + .75 + i * 1.25, y - l / 2 - .01, 1.2 + z * 1.5, .75, .06, .9, m, r=.02)
        for i in range(int(l / 1.25)):
            for s in (-1, 1):
                on = R.random() < .5; m = M(lit if on else '#20305e', .2, 0, 1.5 if on else 0); slab(x + s * (w / 2 + .01), y - l / 2 + .75 + i * 1.25, 1.2 + z * 1.5, .06, .75, .9, m, r=.02)
for x, y, w, l, h, c, lit in [(-8.5, 9, 7, 8, 6.5, '#5f7fd0', '#ffd98a'), (-16.5, 9.5, 7, 8, 9, '#8f7cf0', '#ffe9b0'), (9, 9.5, 8, 8, 7.5, '#6f8fe0', '#ffd98a'), (18, 9.5, 8, 8, 11, '#4d63b8', '#9fe0ff'), (-9, 19, 8, 8, 11, '#7a93d8', '#9fe0ff'), (9, 20, 8, 8, 12, '#8f9fe8', '#ffe9b0'), (-19, 20, 9, 8, 14, '#4d63b8', '#ffd98a'), (20, 21, 9, 8, 15, '#7a6be0', '#ffd98a'), (-27, 10, 8, 8, 8, '#4d63b8', '#ffd98a'), (28, 10, 8, 8, 8, '#8f7cf0', '#ffd98a'), (-9, 31, 9, 9, 13, '#5f6fd0', '#ffd98a'), (9, 32, 9, 9, 12, '#5f7fd0', '#9fe0ff')]: building(x, y, w, l, h, c, lit)
for i in range(6):  # shop awnings
    for side in (-1, 1): slab(side * (5.6 + i * 1.05), 4.75, 1.7, 1.05, 1.3, .1, M('#ff3350' if i % 2 else '#ffffff', .6), r=.02)
for x, y, c in [(-4.6, 4.4, '#ff6fb5'), (4.6, 4.2, '#8f5cf5'), (12.5, 3.9, '#ff6fb5'), (-12.4, 4.0, '#8f5cf5'), (-5, -5.2, '#ff6fb5')]: put(tree, c, 1.15, 3, at=(x, y), k=1)
def signal(x, y, on, rz, k=1):
    def f():
        cyl(0, 0, 0, .14, 4.4, M('#2b3552', .4, .3)); slab(0, 0, 3.0, 1.0, .7, 2.9, M('#1d2540', .4), r=.25, bev=.12)
        for i, c in enumerate(['#1fe07a', '#ffb91f', '#ff2640']):
            lit = on == i; ball(0, -.36, 3.55 + i * .88, .34, M(c if lit else '#39456a', .3, 0, 3.2 if lit else 0), s=(1, .35, 1)); slab(0, -.5, 3.86 + i * .88, .84, .5, .07, M('#131a30'), r=.2)
    put(f, at=(x, y), rz=rz, k=k)
signal(-3.7, 3.6, 2, 12, .95); signal(4.0, 3.7, 0, -8, .95); signal(5.35, -5.1, 0, 0, 1.0)
# traffic keeps left: driving towards +Y uses x<0; driving towards +X uses y>0
put(f_tuktuk, '#1769ff', '#ffc21a', at=(1.45, -5.0), rz=180, k=1.2); put(f_bus, '#f0142f', '#eef3fb', at=(-6.2, 1.45), rz=-90); put(f_taxi, '#ff3d9a', WHITE, at=(1.45, 1.9), rz=180, k=1.05)
put(car, '#ffc21a', at=(7.6, -1.5), rz=90); put(f_delivery, '#7a3df0', at=(-1.3, -6.2), rz=0, k=1.15); put(car, '#12b5e8', at=(-1.45, 7.6), rz=0); put(f_songthaew, '#f0142f', WHITE, at=(1.45, 10.2), rz=180)
put(f_ambulance, at=(13.3, -1.5), rz=90); put(car, '#7a3df0', at=(-1.45, 13.5), rz=0); put(car, '#ff6a13', at=(9.5, 1.5), rz=-90); put(f_moto, '#f0142f', '#1769ff', WHITE, at=(-6.5, -1.5), rz=90, k=1.15)
for i, (c, h) in enumerate([('#f0142f', '#1f2433'), ('#ffc21a', '#1f2433'), ('#ff5db1', '#54306e')]): put(lambda c=c, h=h: person(0, 0, c, h, step=(-1) ** i), at=(4.3 + i * .95, 4.0 - i * .25), rz=90, k=1.15)
def lamp(x, y, z, col, e, r=.3): d = bpy.data.lights.new('l', 'POINT'); d.energy = e; d.color = col; d.shadow_soft_size = r; o = bpy.data.objects.new('l', d); S.collection.objects.link(o); o.location = (x, y, z)
for x, y, a in [(1.45, -8.1, -90), (-1.45, 10.3, 90), (1.45, -2.1, -90), (4.9, -1.5, 180), (-1.0, 1.45, 0)]:  # headlight pools on the road
    d = bpy.data.lights.new('s', 'SPOT'); d.energy = 420; d.color = (1, .9, .62); d.spot_size = 1.1; d.spot_blend = .8; o = bpy.data.objects.new('s', d); S.collection.objects.link(o); o.location = (x, y, .9); o.rotation_euler = (math.radians(74), 0, math.radians(a - 90))
lamp(4.0, 2.6, 4.2, (.1, 1, .45), 160); lamp(-3.6, 2.5, 5.2, (1, .12, .16), 160); lamp(5.2, -6.2, 3.8, (.1, 1, .45), 60)
for x in (-11, 11): lamp(x, 4.2, 2.6, (1, .72, .4), 420, 1)
BG.inputs[0].default_value = (.20, .20, .62, 1); BG.inputs[1].default_value = .62; sun.data.energy = 2.3; sun.data.color = (.86, .84, 1); sun.data.angle = .12; sun.rotation_euler = Vector((-.5, -.55, 1)).to_track_quat('Z', 'Y').to_euler()
cam.data.type = 'PERSP'; cam.data.lens = 44; cam.location = (2.4, -23.5, 13.6); cam.rotation_euler = (Vector((.5, .6, .9)) - cam.location).to_track_quat('-Z', 'Y').to_euler()
S.render.film_transparent = False; S.cycles.samples = 36; S.render.resolution_x, S.render.resolution_y = 1280, 720; S.render.resolution_percentage = int(arg('--cover-scale', '100'))
S.render.image_settings.color_mode = 'RGB'; S.render.filepath = os.path.abspath(COVER); bpy.ops.render.render(write_still=True)
