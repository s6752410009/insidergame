"""ศึกปากซอย (solo "soi") character art, step 1 of 2: models, poses and renders every unit with Blender (Cycles).

  nice -n 15 Blender -b -t 2 --factory-startup -P scripts/build-solo-soi-art.py -- --out DIR [--units dog,cat] [--looks base] [--anims still] [--ppu 64]

Everything is modelled here by code. A character is a function of a pose (build-solo-soi-art.units.py) that lists signed-distance
shapes; they are blended into one smooth skin with colours per vertex, so limbs, trunks and tails stay seamless in every pose.
Units: +X is the facing direction, +Z up, -Y the side near the camera, ground at z=0. The world origin is the sprite pivot.
Step 2 (build-solo-soi-art.js) trims and packs the atlases and draws the previews.
"""
import bpy, bmesh, math, os, sys, time, json
import numpy as np
import openvdb
from mathutils import Vector, Matrix, Euler

argv = sys.argv[sys.argv.index('--') + 1:] if '--' in sys.argv else []
def arg(name, default=None): return argv[argv.index(name) + 1] if name in argv else default
OUT = arg('--out', '/tmp/soi-art'); PPU = float(arg('--ppu', 64)); os.makedirs(OUT, exist_ok=True)
HERE = os.path.dirname(os.path.abspath(__file__))

# ---------------------------------------------------------------- colour and materials
def lin(c): return c / 12.92 if c <= .04045 else ((c + .055) / 1.055) ** 2.4
def rgb(h): h = h.lstrip('#'); return np.array([lin(int(h[i:i + 2], 16) / 255) for i in (0, 2, 4)])
def mix(a, b, k):
    a, b = a.lstrip('#'), b.lstrip('#')
    return '#' + ''.join('%02x' % round(int(a[i:i + 2], 16) * (1 - k) + int(b[i:i + 2], 16) * k) for i in (0, 2, 4))
RECOL = {}                                                                      # colour swaps of the evolution look that is being built
MATS = {}
def material(rough=.45, metal=0, emit=0, glass=0):
    key = (rough, metal, emit, glass)
    if key in MATS: return MATS[key]
    m = bpy.data.materials.new(str(key)); m.use_nodes = True; nt = m.node_tree
    b = next(n for n in nt.nodes if n.type == 'BSDF_PRINCIPLED'); out = next(n for n in nt.nodes if n.type == 'OUTPUT_MATERIAL')
    a = nt.nodes.new('ShaderNodeVertexColor'); a.layer_name = 'col'
    nt.links.new(a.outputs['Color'], b.inputs['Base Color'])
    b.inputs['Roughness'].default_value = rough; b.inputs['Metallic'].default_value = metal
    if emit:
        nt.links.new(a.outputs['Color'], b.inputs['Emission Color']); b.inputs['Emission Strength'].default_value = emit
    if glass:  # clear plastic: see-through in the middle, bright at the rim
        t = nt.nodes.new('ShaderNodeBsdfTransparent'); x = nt.nodes.new('ShaderNodeMixShader'); w = nt.nodes.new('ShaderNodeLayerWeight')
        r = nt.nodes.new('ShaderNodeMapRange'); w.inputs['Blend'].default_value = .35
        r.inputs['To Min'].default_value = glass; r.inputs['To Max'].default_value = .92
        nt.links.new(w.outputs['Facing'], r.inputs['Value']); nt.links.new(r.outputs['Result'], x.inputs[0])
        nt.links.new(t.outputs[0], x.inputs[1]); nt.links.new(b.outputs[0], x.inputs[2]); nt.links.new(x.outputs[0], out.inputs['Surface'])
    MATS[key] = m; return m

# ---------------------------------------------------------------- joints: a stack of frames
CUR = [Matrix.Identity(4)]
class F:
    """with F((x,y,z), pit=nose up, yaw=turn to the far side, roll=): everything inside is relative to this joint. Degrees."""
    def __init__(s, loc=(0, 0, 0), pit=0, yaw=0, roll=0, zoom=1):
        s.m = Matrix.Translation(loc) @ Euler((math.radians(roll), math.radians(-pit), math.radians(yaw)), 'XYZ').to_matrix().to_4x4() @ Matrix.Scale(zoom, 4)
    def __enter__(s): CUR.append(CUR[-1] @ s.m); return s
    def __exit__(s, *a): CUR.pop()
def world(p): return CUR[-1] @ Vector(p)
class Root:
    def __enter__(s): CUR.append(Matrix.Identity(4))
    def __exit__(s, *a): CUR.pop()

# ---------------------------------------------------------------- smooth skin made of signed-distance shapes
OBJ = []
def spline(pts, rs, n):
    """Catmull-Rom through the points, so tails and trunks bend without kinks"""
    P = [np.array(p, float) for p in pts]; m = len(P) - 1; out = []; rr = []
    for i in range(m):
        a = P[i - 1] if i else 2 * P[0] - P[1]; b, c = P[i], P[i + 1]; d = P[i + 2] if i + 2 <= m else 2 * P[m] - P[m - 1]
        for j in range(n):
            t = j / n; out.append(.5 * (2 * b + (c - a) * t + (2 * a - 5 * b + 4 * c - d) * t * t + (3 * b - a - 3 * c + d) * t ** 3)); rr.append(rs[i] * (1 - t) + rs[i + 1] * t)
    out.append(P[m]); rr.append(rs[m]); return out, rr
class Skin:
    def __init__(s, k=.1, vox=.026, rough=.42, metal=0, emit=0, glass=0): s.k = k; s.vox = vox; s.mat = (rough, metal, emit, glass); s.prims = []; OBJ.append(s)
    def _add(s, fn, lo, hi, col, op, k, loc, rot, w=.022):
        M = CUR[-1] @ Matrix.Translation(loc) @ Euler([math.radians(a) for a in (rot[0], -rot[1], rot[2])], 'XYZ').to_matrix().to_4x4()
        c = [M @ Vector((x, y, z)) for x in (lo[0], hi[0]) for y in (lo[1], hi[1]) for z in (lo[2], hi[2])]
        s.prims.append(dict(fn=fn, inv=np.array(M.inverted()), lo=np.min([list(v) for v in c], 0), hi=np.max([list(v) for v in c], 0), col=rgb(RECOL.get(col, col)) if col else None, op=op, k=s.k if k is None else k, w=w))
    def ell(s, loc, r, col, rot=(0, 0, 0), k=None, op='add', clip=None, w=.022):
        """ellipsoid; rot = (roll, pitch up, yaw); clip = (min xyz, max xyz) keeps only that box of it"""
        if not hasattr(r, '__len__'): r = (r, r, r)
        R = [max(v, .012) for v in r]
        def fn(x, y, z):
            a = np.sqrt((x / R[0]) ** 2 + (y / R[1]) ** 2 + (z / R[2]) ** 2); b = np.sqrt((x / R[0] ** 2) ** 2 + (y / R[1] ** 2) ** 2 + (z / R[2] ** 2) ** 2)
            d = a * (a - 1) / np.maximum(b, 1e-6)
            if clip:
                for v, lo, hi in zip((x, y, z), *clip): d = np.maximum(d, np.maximum(lo - v, v - hi))
            return d
        s._add(fn, [-v for v in R], R, col, op, k, loc, rot, w)
    def box(s, loc, h, col, rot=(0, 0, 0), r=.05, k=None, op='add', w=.022):
        """rounded box, h = half sizes"""
        def fn(x, y, z):
            q = [np.abs(v) - (a - r) for v, a in zip((x, y, z), h)]
            return np.sqrt(sum(np.maximum(v, 0) ** 2 for v in q)) + np.minimum(np.maximum(np.maximum(q[0], q[1]), q[2]), 0) - r
        s._add(fn, [-v for v in h], h, col, op, k, loc, rot, w)
    def disc(s, loc, r, h, col, rot=(0, 0, 0), rd=.03, r2=None, k=None, op='add', w=.022):
        """rounded cylinder along local z, half height h, top radius r2"""
        r2 = r if r2 is None else r2; R = max(r, r2)
        def fn(x, y, z):
            rr = r + (r2 - r) * np.clip((z + h) / (2 * h), 0, 1); q0 = np.sqrt(x * x + y * y) - (rr - rd); q1 = np.abs(z) - (h - rd)
            return np.sqrt(np.maximum(q0, 0) ** 2 + np.maximum(q1, 0) ** 2) + np.minimum(np.maximum(q0, q1), 0) - rd
        s._add(fn, (-R, -R, -h), (R, R, h), col, op, k, loc, rot, w)
    def ring(s, loc, R, r, col, rot=(0, 0, 0), flat=1, k=None, op='add', w=.022):
        """torus around local z; flat < 1 makes a band"""
        def fn(x, y, z): return np.sqrt(((np.sqrt(x * x + y * y) - R) / flat) ** 2 + z * z) * min(1, flat) - r * min(1, flat)
        s._add(fn, (-R - r, -R - r, -r), (R + r, R + r, r), col, op, k, loc, rot, w)
    def tube(s, pts, rs, col, k=None, n=5, op='add', w=.022, raw=False):
        """tapered tube through the points"""
        if not hasattr(rs, '__len__'): rs = [rs] * len(pts)
        P, R = spline(pts, rs, n if len(pts) > 2 else 1)
        def fn(x, y, z):
            D = None
            for a, b, ra, rb in zip(P, P[1:], R, R[1:]):
                v = b - a; L = max(float(v @ v), 1e-9); px, py, pz = x - a[0], y - a[1], z - a[2]
                t = np.clip((px * v[0] + py * v[1] + pz * v[2]) / L, 0, 1)
                d = np.sqrt((px - t * v[0]) ** 2 + (py - t * v[1]) ** 2 + (pz - t * v[2]) ** 2) - (ra + (rb - ra) * t)
                D = d if D is None else np.minimum(D, d)
            return D
        lo = np.min([p - r for p, r in zip(P, R)], 0); hi = np.max([p + r for p, r in zip(P, R)], 0)
        if raw: CUR.append(Matrix.Identity(4))
        s._add(fn, lo, hi, col, op, k, (0, 0, 0), (0, 0, 0), w)
        if raw: CUR.pop()
    def cone(s, a, b, r, col, tip=.02, k=None, **kw): s.tube([a, b], [r, tip], col, k, **kw)
    def paint(s, loc, r, col, rot=(0, 0, 0), w=.022, **kw): s.ell(loc, r, col, rot, op='paint', w=w, **kw)
    def leg(s, hip, foot, d, r, col, paw=None, bend=.1, pawr=None, toe=.08, k=None):
        """two-bone limb: hip is in the current joint, foot is on the ground (x, y) moved by d = (forward, up)"""
        h = world(hip); t = Vector((foot[0] + d[0], foot[1], d[1] + r[1] * .85)); m = (h + t) / 2 + Vector((bend, 0, .02)); pr = pawr or r[1] * 1.2
        with Root():
            s.tube([h, m, t], [r[0], (r[0] + r[1]) / 2, r[1]], col, k, n=4)
            s.ell((t.x + toe, t.y, d[1] + pr * .72), (pr * 1.35, pr * 1.02, pr * .74), paw or col, k=.06)
            if paw: s.ell((t.x + toe * .4, t.y, d[1] + pr * .5), (pr * 1.5, pr * 1.25, pr * 1.0), paw, op='paint')
    # -- build
    @staticmethod
    def _loc(p, X, Y, Z):
        m = p['inv']; return [m[i, 0] * X + m[i, 1] * Y + m[i, 2] * Z + m[i, 3] for i in range(3)]
    def build(s, root):
        pr = s.prims; solid = [p for p in pr if p['op'] == 'add']
        if not solid: return
        v = s.vox; big = 4 * v
        lo = np.min([p['lo'] for p in solid], 0) - 3 * v; hi = np.max([p['hi'] for p in solid], 0) + 3 * v
        n = np.ceil((hi - lo) / v).astype(int) + 1; ax = [(lo[i] + v * np.arange(n[i])).astype(np.float32) for i in range(3)]
        D = np.full(n, 1.0, np.float32)
        for p in pr:
            if p['op'] == 'paint': continue
            pad = p['k'] + 3 * v; a = np.clip(np.floor((p['lo'] - pad - lo) / v).astype(int), 0, n); b = np.clip(np.ceil((p['hi'] + pad - lo) / v).astype(int) + 1, 0, n)
            if (b <= a).any(): continue
            sl = tuple(slice(a[i], b[i]) for i in range(3)); X, Y, Z = np.meshgrid(*[ax[i][sl[i]] for i in range(3)], indexing='ij', sparse=True)
            d = p['fn'](*s._loc(p, X, Y, Z)); D[sl] = s._mix(D[sl], d, p)
        g = openvdb.FloatGrid(big); g.copyFromArray(np.clip(D, -big, big).astype(np.float32)); pts, quads = g.convertToQuads(0.0)
        if not len(pts): return
        P = pts.astype(np.float32) * v + lo.astype(np.float32); C = np.tile(solid[0]['col'].astype(np.float32), (len(P), 1)); E = np.full(len(P), 1.0, np.float32)
        for p in pr:
            pad = p['k'] + .12; mk = np.where(((P >= p['lo'] - pad) & (P <= p['hi'] + pad)).all(1))[0]
            if not len(mk): continue
            d = p['fn'](*s._loc(p, P[mk, 0], P[mk, 1], P[mk, 2]))
            if p['col'] is not None:
                h = np.clip(.5 + ((-d) if p['op'] == 'paint' else (-d - E[mk]) if p['op'] == 'sub' else (E[mk] - d)) / (2 * p['w']), 0, 1); h = (h * h * (3 - 2 * h))[:, None]
                if p['op'] == 'sub': h = np.clip(.5 + (-d + .02) / (2 * p['w']), 0, 1)[:, None]
                C[mk] = C[mk] * (1 - h) + p['col'] * h
            if p['op'] != 'paint': E[mk] = s._mix(E[mk], d, p)
        me = bpy.data.meshes.new('skin'); q = quads[:, ::-1]
        me.vertices.add(len(P)); me.vertices.foreach_set('co', P.ravel()); me.loops.add(q.size); me.loops.foreach_set('vertex_index', q.ravel().astype(np.int32))
        me.polygons.add(len(q)); me.polygons.foreach_set('loop_start', np.arange(0, q.size, 4, dtype=np.int32)); me.polygons.foreach_set('use_smooth', np.ones(len(q), bool)); me.update()
        at = me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT'); at.data.foreach_set('color', np.hstack([C, np.ones((len(C), 1), np.float32)]).ravel())
        me.materials.append(material(*s.mat)); o = bpy.data.objects.new('skin', me); bpy.context.scene.collection.objects.link(o); o.parent = root
    @staticmethod
    def _mix(a, d, p):
        k = max(p['k'], 1e-4)
        if p['op'] == 'sub': d = -d; h = np.maximum(k - np.abs(a - d), 0) / k; return np.maximum(a, d) + h * h * k * .25
        h = np.maximum(k - np.abs(a - d), 0) / k; return np.minimum(a, d) - h * h * k * .25

# ---------------------------------------------------------------- crisp meshes: eyes, membranes
class Mesh:
    def __init__(s, me, col, mat): s.me = me; s.col = RECOL.get(col, col); s.mat = mat; OBJ.append(s)
    def build(s, root):
        at = s.me.color_attributes.new('col', 'FLOAT_COLOR', 'POINT'); n = len(s.me.vertices); at.data.foreach_set('color', np.tile(np.append(rgb(s.col), 1).astype(np.float32), n))
        s.me.materials.append(material(*s.mat)); o = bpy.data.objects.new('m', s.me); bpy.context.scene.collection.objects.link(o); o.parent = root
def orb(loc, r, col, rot=(0, 0, 0), cut=None, rough=.18, emit=0, sub=4):
    """smooth ellipsoid; cut = (angle, height) keeps the cap above a tilted line in its yz plane (eyelids)"""
    bm = bmesh.new(); bmesh.ops.create_icosphere(bm, subdivisions=sub, radius=1)
    if cut:
        a = math.radians(cut[0]); no = Vector((0, math.sin(a), math.cos(a))); bmesh.ops.bisect_plane(bm, geom=bm.verts[:] + bm.edges[:] + bm.faces[:], plane_co=no * cut[1], plane_no=no, clear_inner=True)
    M = CUR[-1] @ Matrix.Translation(loc) @ Euler([math.radians(v) for v in (rot[0], -rot[1], rot[2])], 'XYZ').to_matrix().to_4x4() @ Matrix.Diagonal((*r, 1))
    bm.transform(M)
    for f in bm.faces: f.smooth = True
    me = bpy.data.meshes.new('orb'); bm.to_mesh(me); bm.free(); Mesh(me, col, (rough, 0, emit, 0))
def sheet(pts, col, th=.03, rough=.5, emit=0, bow=0):
    """flat shape in the local xy plane (wings, fins, flags), bent downward by bow"""
    bm = bmesh.new(); c = sum((Vector((*p[:2], 0)) for p in pts), Vector()) / len(pts)
    vs = [bm.verts.new((p[0], p[1], p[2] if len(p) > 2 else 0)) for p in pts]; f = bm.faces.new(vs); bmesh.ops.triangulate(bm, faces=[f], quad_method='BEAUTY', ngon_method='EAR_CLIP')
    r = bmesh.ops.extrude_face_region(bm, geom=bm.faces[:]); up = [v for v in r['geom'] if isinstance(v, bmesh.types.BMVert)]; bmesh.ops.translate(bm, verts=up, vec=(0, 0, th))
    for v in bm.verts: v.co.z -= bow * (v.co.x ** 2 + v.co.y ** 2)
    bm.transform(CUR[-1]); bmesh.ops.recalc_face_normals(bm, faces=bm.faces[:]); me = bpy.data.meshes.new('sheet'); bm.to_mesh(me); bm.free(); Mesh(me, col, (rough, 0, emit, 0))

# ---------------------------------------------------------------- scene
def setup():
    bpy.ops.wm.read_factory_settings(use_empty=True); S = bpy.context.scene; R = S.render
    R.engine = 'CYCLES'; R.threads_mode = 'FIXED'; R.threads = 2; S.cycles.device = 'CPU'; S.cycles.samples = int(arg('--samples', 24)); S.cycles.use_denoising = True
    S.cycles.max_bounces = 4; S.cycles.transparent_max_bounces = 8; S.cycles.pixel_filter_type = 'BLACKMAN_HARRIS'; S.cycles.filter_width = 1.3
    R.film_transparent = True; R.image_settings.file_format = 'PNG'; R.image_settings.color_mode = 'RGBA'; S.view_settings.view_transform = 'Standard'; R.use_persistent_data = False
    w = bpy.data.worlds.new('w'); S.world = w; w.use_nodes = True; b = next(n for n in w.node_tree.nodes if n.type == 'BACKGROUND'); b.inputs[0].default_value = (.62, .72, 1, 1); b.inputs[1].default_value = .62
    def sun(v, e, c, a):
        d = bpy.data.lights.new('s', 'SUN'); d.energy = e; d.color = c; d.angle = a; o = bpy.data.objects.new('s', d); S.collection.objects.link(o); o.rotation_euler = Vector(v).to_track_quat('Z', 'Y').to_euler()
    sun((-.25, -.8, 1), 2.7, (1, .97, .94), .25); sun((.9, .75, .55), 2.6, (.75, .35, 1), .2); sun((-.9, .8, .5), 2.0, (.3, .6, 1), .2)
    cam = bpy.data.objects.new('cam', bpy.data.cameras.new('cam')); S.collection.objects.link(cam); S.camera = cam; cam.data.type = 'ORTHO'; cam.data.clip_end = 200
    return S
TILT = math.radians(11)
def shoot(S, fn, pose, look, path, box, ppu, flip=False):
    """box = (left, right, down, up) in world units around the pivot"""
    OBJ.clear(); CUR[:] = [Matrix.Identity(4)]; fn(pose, look); body = len(OBJ)
    for d in pose.draw: d()                                                     # effects stay put while the body moves
    still = bpy.data.objects.new('still', None); S.collection.objects.link(still); still.matrix_world = Matrix.Translation((pose.x + .25 if pose.x > .15 else 0, 0, 0)) @ Matrix.Rotation(math.radians(-38), 4, 'Z')   # impacts land in front of a lunging body
    root = bpy.data.objects.new('root', None); S.collection.objects.link(root)
    for i, o in enumerate(list(OBJ)): o.build(root if i < body else still)
    root.matrix_world = Matrix.Translation((pose.x, 0, pose.z)) @ Matrix.Rotation(math.radians(-pose.lean), 4, 'Y') @ Matrix.Rotation(math.radians(pose.turn), 4, 'Z') @ Matrix.Diagonal((pose.sx, pose.sx, pose.sz, 1))
    if flip:                                                                    # the other side walks to the left
        for o in (root, still): o.matrix_world = Matrix.Diagonal((-1, 1, 1, 1)) @ o.matrix_world
        box = (box[1], box[0], box[2], box[3])
    W, H = box[1] + box[0], box[3] + box[2]; R = S.render; R.resolution_x = round(W * ppu); R.resolution_y = round(H * ppu); R.resolution_percentage = 100
    cam = S.camera; cam.data.ortho_scale = max(R.resolution_x, R.resolution_y) / ppu
    up = Vector((0, math.sin(TILT), math.cos(TILT))); back = Vector((0, -math.cos(TILT), math.sin(TILT)))
    cam.location = Vector(((box[1] - box[0]) / 2, 0, 0)) + up * ((box[3] - box[2]) / 2) + back * 40; cam.rotation_euler = (math.pi / 2 - TILT, 0, 0)
    R.filepath = path; bpy.ops.render.render(write_still=True)
    for o in list(S.collection.objects):
        if o.type in ('MESH', 'EMPTY'):
            me = o.data; bpy.data.objects.remove(o)
            if me: bpy.data.meshes.remove(me)

class Pose:
    """neutral stance; animations change these numbers"""
    def __init__(s, **kw):
        s.x = s.z = s.lean = 0; s.turn = -38; s.sx = s.sz = 1                   # whole body
        s.bob = s.pit = s.head = s.hyaw = s.hx = s.hz = s.tail = s.sway = 0     # torso, head, tail, cloth
        s.feet = [(0, 0)] * 4                                                   # near front, far front, near back, far back (forward, up)
        s.arm = s.arm2 = s.wing = s.fx = s.blink = s.anger = s.prop = 0         # near arm, far arm, flap; skill effect, eyes and prop 0..1
        s.jaw = None                                                            # mouth 0..1, None = the model's own
        s.hold = 1; s.spin = s.fx2 = s.ko = 0                                   # thing in the hand, wheels, second effect, knocked out
        s.draw = []; s.t = 0; s.__dict__.update(kw)

for part in ('units', 'evos', 'enemies', 'bosses', 'props', 'scenes'): exec(compile(open(os.path.join(HERE, f'build-solo-soi-art.{part}.py')).read(), part, 'exec'))

if __name__ == '__main__':
    S = setup()
    if arg('--scene'): scene_main(S); sys.exit()
    EVOS = any(l in ('evo', 'A', 'B') for l in arg('--looks', '').split(','))   # bigger pictures for the bigger forms
    todo = arg('--units', ','.join(UNITS)).split(','); t0 = time.time(); times = {}
    for u in todo:
        fn, box = UNITS[u]
        for look in (arg('--looks') or (','.join(l for k, l in PHASES if k == u) if any(k == u for k, _ in PHASES) else 'base')).split(','):
            for anim in (PHASES.get((u, look), list(ANIM.get(u, {}))) if arg('--anims') == 'all' else arg('--anims', 'still').split(',')):
                frames = animate(u, anim); bx = tuple(v * 1.22 + .1 for v in box) if EVOS else box; b = bx if anim == 'still' else tuple(v + m for v, m in zip(bx, (1.4, 1.5, .4, 1.2)))   # room to move
                for i, pose in enumerate(frames):
                    if arg('--frames') and str(i) not in arg('--frames').split(','): continue
                    t = time.time(); shoot(S, dressed(u, look, fn), pose, look, os.path.join(OUT, f'{u}-{look}-{anim}-{i}.png'), b, PPU, u in LEFT); times.setdefault(u, []).append(time.time() - t)
        print('UNIT', u, 'frames', len(times[u]), 'sec/frame %.1f' % (sum(times[u]) / len(times[u])), flush=True)
    json.dump(dict(ppu=PPU, boxes={u: ((b[1] + .1, b[0] - .1, *b[2:]) if u in LEFT else tuple(v * 1.22 + .1 for v in b) if EVOS else b) for u, (_, b) in UNITS.items()}, room=(1.4, 1.5, .4, 1.2), fps=FPS), open(os.path.join(OUT, 'boxes.json'), 'w')); print('TOTAL %.0fs' % (time.time() - t0))
