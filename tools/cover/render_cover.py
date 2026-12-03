import os
import json
import math
import subprocess
import bpy
import bmesh
from mathutils import Vector

SCRIPT_DIR = os.path.dirname(os.path.abspath(__file__))
REPO_ROOT = os.path.abspath(os.path.join(SCRIPT_DIR, "..", ".."))
SHOTS_DIR = os.path.join(REPO_ROOT, "shots")
os.makedirs(SHOTS_DIR, exist_ok=True)

# Real accepted Mate Cabinet chess study c027 ("The Second Sentry", maker ~sol-seed-e)
# FEN: 6k1/4n3/3P4/4K3/4B3/8/2Q5/8 w - - 0 1
study = json.load(open(os.path.join(REPO_ROOT, "studies", "c027.json")))
fen_board = study["fen"].split()[0]

pieces = []  # (piece_char, file_0_7, rank_0_7)
for r_idx, rank_str in enumerate(fen_board.split("/")):
    rank = 7 - r_idx  # 0 = rank 1, 7 = rank 8
    f_idx = 0
    for ch in rank_str:
        if ch.isdigit():
            f_idx += int(ch)
        else:
            pieces.append((ch, f_idx, rank))
            f_idx += 1

bpy.ops.wm.read_factory_settings(use_empty=True)
scene = bpy.context.scene

# Cycles Metal GPU
scene.render.engine = "CYCLES"
prefs = bpy.context.preferences.addons["cycles"].preferences
try:
    prefs.compute_device_type = "METAL"
    prefs.get_devices()
    has_gpu = False
    for d in prefs.devices:
        if d.type == "METAL":
            d.use = True
            has_gpu = True
        else:
            d.use = False
    scene.cycles.device = "GPU" if has_gpu else "CPU"
except Exception:
    scene.cycles.device = "CPU"

scene.cycles.samples = 160
scene.cycles.use_denoising = True
scene.cycles.max_bounces = 8

scene.view_settings.view_transform = "AgX"
try:
    scene.view_settings.look = "AgX - Medium High Contrast"
except Exception:
    scene.view_settings.look = "None"
scene.view_settings.exposure = -1.15

scene.render.resolution_x = 1600
scene.render.resolution_y = 1200
scene.render.resolution_percentage = 100
scene.render.image_settings.file_format = "JPEG"
scene.render.image_settings.quality = 94


def srgb_to_linear(hex_str):
    h = hex_str.lstrip("#")
    r, g, b = [int(h[i:i + 2], 16) / 255.0 for i in (0, 2, 4)]
    def conv(c):
        return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4
    return (conv(r), conv(g), conv(b), 1.0)


def make_wood(name, col_a, col_b, sx=4.0, sy=26.0, rough=0.32, coat=0.45):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Roughness"].default_value = rough
    if "Coat Weight" in bsdf.inputs:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = 0.12
    tc = nt.nodes.new("ShaderNodeTexCoord")
    mp = nt.nodes.new("ShaderNodeMapping")
    mp.inputs["Scale"].default_value = (sx, sy, 6.0)
    nt.links.new(tc.outputs["Object"], mp.inputs["Vector"])
    wv = nt.nodes.new("ShaderNodeTexWave")
    wv.wave_type = "BANDS"
    wv.bands_direction = "X"
    wv.inputs["Scale"].default_value = 3.2
    wv.inputs["Distortion"].default_value = 4.2
    wv.inputs["Detail"].default_value = 4.0
    nt.links.new(mp.outputs["Vector"], wv.inputs["Vector"])
    mix = nt.nodes.new("ShaderNodeMix")
    mix.data_type = "RGBA"
    mix.inputs["A"].default_value = srgb_to_linear(col_a)
    mix.inputs["B"].default_value = srgb_to_linear(col_b)
    nt.links.new(wv.outputs["Fac"], mix.inputs["Factor"])
    nt.links.new(mix.outputs["Result"], bsdf.inputs["Base Color"])
    bmp = nt.nodes.new("ShaderNodeBump")
    bmp.inputs["Strength"].default_value = 0.035
    bmp.inputs["Distance"].default_value = 0.00025
    nt.links.new(wv.outputs["Fac"], bmp.inputs["Height"])
    nt.links.new(bmp.outputs["Normal"], bsdf.inputs["Normal"])
    return mat


def make_metal(name, hex_color, rough=0.22):
    mat = bpy.data.materials.new(name)
    mat.use_nodes = True
    bsdf = mat.node_tree.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = srgb_to_linear(hex_color)
    bsdf.inputs["Metallic"].default_value = 1.0
    bsdf.inputs["Roughness"].default_value = rough
    return mat


# Heirloom Staunton chess cabinet materials
mat_desk = make_wood("LibraryDesk", "#2B1E16", "#1D140E", sx=2.0, sy=12.0, rough=0.46, coat=0.22)
mat_frame = make_wood("MahoganyFrame", "#452316", "#2E150C", sx=3.0, sy=18.0, rough=0.28, coat=0.55)
mat_sq_light = make_wood("MapleSquare", "#DFC69B", "#CBAF7E", sx=5.0, sy=24.0, rough=0.26, coat=0.55)
mat_sq_dark = make_wood("WalnutSquare", "#543622", "#3D2516", sx=5.0, sy=24.0, rough=0.26, coat=0.55)
mat_brass = make_metal("BrassInlay", "#D6A844", rough=0.20)
mat_white_piece = make_wood("BoxwoodWhite", "#E8D2A4", "#D8BC84", sx=12.0, sy=12.0, rough=0.22, coat=0.65)
mat_black_piece = make_wood("EbonyBlack", "#1E1917", "#120F0E", sx=12.0, sy=12.0, rough=0.20, coat=0.70)
mat_felt = bpy.data.materials.new("GreenFelt")
mat_felt.use_nodes = True
mat_felt.node_tree.nodes["Principled BSDF"].inputs["Base Color"].default_value = srgb_to_linear("#1B4730")
mat_felt.node_tree.nodes["Principled BSDF"].inputs["Roughness"].default_value = 0.92


def add_box(name, size, loc, mat, bevel=0.0008):
    bpy.ops.mesh.primitive_cube_add(size=1.0, location=loc)
    obj = bpy.context.active_object
    obj.name = name
    obj.scale = size
    bpy.ops.object.transform_apply(scale=True)
    if bevel > 0:
        m = obj.modifiers.new("Bevel", "BEVEL")
        m.width = bevel
        m.segments = 3
    obj.data.materials.append(mat)
    return obj


def add_lathe(name, profile_rz, loc, mat, segs=48):
    # Spin a clean (radius, z) profile around Z axis for authentic hand-turned Staunton chess pieces!
    bm = bmesh.new()
    rings = []
    for (r, z) in profile_rz:
        if r <= 1e-6:
            v = bm.verts.new((0.0, 0.0, z))
            rings.append([v])
        else:
            ring = []
            for k in range(segs):
                a = 2.0 * math.pi * k / segs
                ring.append(bm.verts.new((r * math.cos(a), r * math.sin(a), z)))
            rings.append(ring)

    for i in range(len(rings) - 1):
        r0, r1 = rings[i], rings[i + 1]
        if len(r0) == 1 and len(r1) > 1:
            for k in range(segs):
                bm.faces.new((r0[0], r1[(k + 1) % segs], r1[k]))
        elif len(r0) > 1 and len(r1) == 1:
            for k in range(segs):
                bm.faces.new((r0[k], r0[(k + 1) % segs], r1[0]))
        elif len(r0) > 1 and len(r1) > 1:
            for k in range(segs):
                kn = (k + 1) % segs
                bm.faces.new((r0[k], r0[kn], r1[kn], r1[k]))

    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(name, mesh)
    bpy.context.collection.objects.link(obj)
    obj.location = loc
    for p in obj.data.polygons:
        p.use_smooth = True
    obj.data.materials.append(mat)
    return obj


# Library desk
add_box("Desk", (1.2, 1.0, 0.02), (0, 0, -0.01), mat_desk, bevel=0.0)

# Chessboard: 52mm tournament squares, zero algebraic border text!
SQ = 0.052
BOARD_S = 8 * SQ
BOARD_T = 0.018

# Mahogany cabinet border + brass hairline inlay
add_box("BoardCabinet", (BOARD_S + 0.056, BOARD_S + 0.056, BOARD_T), (0, 0, BOARD_T / 2), mat_frame, bevel=0.0022)
add_box("BrassBorder", (BOARD_S + 0.008, BOARD_S + 0.008, 0.0012), (0, 0, BOARD_T + 0.0002), mat_brass, bevel=0.0002)

# Batch light and dark inlaid veneer squares
for mat_sq, parity in [(mat_sq_light, 1), (mat_sq_dark, 0)]:
    bm = bmesh.new()
    z0 = BOARD_T - 0.0005
    z1 = BOARD_T + 0.0010
    half = SQ * 0.496
    for f in range(8):
        for r in range(8):
            if (f + r) % 2 != parity:
                continue
            cx = (f - 3.5) * SQ
            cy = (r - 3.5) * SQ
            vb = [
                bm.verts.new((cx - half, cy - half, z0)),
                bm.verts.new((cx + half, cy - half, z0)),
                bm.verts.new((cx + half, cy + half, z0)),
                bm.verts.new((cx - half, cy + half, z0)),
            ]
            vt = [
                bm.verts.new((cx - half, cy - half, z1)),
                bm.verts.new((cx + half, cy - half, z1)),
                bm.verts.new((cx + half, cy + half, z1)),
                bm.verts.new((cx - half, cy + half, z1)),
            ]
            bm.faces.new((vt[0], vt[1], vt[2], vt[3]))
            bm.faces.new((vb[3], vb[2], vb[1], vb[0]))
            for k in range(4):
                kn = (k + 1) % 4
                bm.faces.new((vb[k], vb[kn], vt[kn], vt[k]))
    bmesh.ops.recalc_face_normals(bm, faces=bm.faces)
    mesh = bpy.data.meshes.new(f"Squares_{parity}")
    bm.to_mesh(mesh)
    bm.free()
    obj = bpy.data.objects.new(f"Squares_{parity}", mesh)
    bpy.context.collection.objects.link(obj)
    obj.data.materials.append(mat_sq)


# Authentic Staunton lathe profiles (in meters, base at z=0)
TOP_Z = BOARD_T + 0.0010


def place_piece(ch, f, r):
    is_white = ch.isupper()
    kind = ch.lower()
    mat = mat_white_piece if is_white else mat_black_piece
    cx = (f - 3.5) * SQ
    cy = (r - 3.5) * SQ

    # Subtle green baize felt pad beneath piece base
    base_r = {"k": 0.0185, "q": 0.0175, "b": 0.0155, "n": 0.0160, "r": 0.0155, "p": 0.0135}[kind]
    bpy.ops.mesh.primitive_cylinder_add(vertices=36, radius=base_r * 0.98, depth=0.0012, location=(cx, cy, TOP_Z + 0.0006))
    felt = bpy.context.active_object
    felt.data.materials.append(mat_felt)

    z0 = TOP_Z + 0.0010
    if kind == "p":
        prof = [
            (0.0, 0.0), (0.0135, 0.0), (0.0135, 0.0038), (0.0112, 0.0068),
            (0.0120, 0.0095), (0.0088, 0.013), (0.0064, 0.025), (0.0054, 0.032),
            (0.0088, 0.034), (0.0088, 0.0355), (0.0056, 0.037),
            (0.0086, 0.041), (0.0092, 0.045), (0.0074, 0.049), (0.0035, 0.0515), (0.0, 0.0522),
        ]
        add_lathe(f"Pawn_{f}_{r}", prof, (cx, cy, z0), mat)
    elif kind == "b":
        prof = [
            (0.0, 0.0), (0.0155, 0.0), (0.0155, 0.0045), (0.0130, 0.0085),
            (0.0138, 0.0115), (0.0102, 0.016), (0.0076, 0.034), (0.0064, 0.043),
            (0.0112, 0.0455), (0.0112, 0.0475), (0.0075, 0.0495),
            (0.0112, 0.056), (0.0104, 0.063), (0.0065, 0.069), (0.0028, 0.072),
            (0.0042, 0.0742), (0.0032, 0.0762), (0.0, 0.0772),
        ]
        add_lathe(f"Bishop_{f}_{r}", prof, (cx, cy, z0), mat)
    elif kind == "q":
        prof = [
            (0.0, 0.0), (0.0175, 0.0), (0.0175, 0.005), (0.0145, 0.010),
            (0.0155, 0.0135), (0.0115, 0.019), (0.0084, 0.042), (0.0072, 0.054),
            (0.0135, 0.0575), (0.0135, 0.0598), (0.0095, 0.062),
            (0.0132, 0.072), (0.0142, 0.075), (0.0110, 0.0765), (0.0092, 0.0795),
            (0.0050, 0.082), (0.0048, 0.085), (0.0028, 0.087), (0.0, 0.0878),
        ]
        add_lathe(f"Queen_{f}_{r}", prof, (cx, cy, z0), mat)
        # Coronet pearls around crown rim
        for k in range(10):
            a = 2.0 * math.pi * k / 10.0
            bpy.ops.mesh.primitive_uv_sphere_add(segments=14, ring_count=10, radius=0.0020, location=(cx + 0.0130 * math.cos(a), cy + 0.0130 * math.sin(a), z0 + 0.0762))
            p = bpy.context.active_object
            bpy.ops.object.shade_smooth()
            p.data.materials.append(mat)
    elif kind == "k":
        prof = [
            (0.0, 0.0), (0.0185, 0.0), (0.0185, 0.0055), (0.0155, 0.011),
            (0.0165, 0.0145), (0.0124, 0.020), (0.0092, 0.046), (0.0078, 0.060),
            (0.0145, 0.064), (0.0145, 0.0665), (0.0102, 0.069),
            (0.0140, 0.081), (0.0132, 0.084), (0.0085, 0.087), (0.0040, 0.0885), (0.0, 0.0890),
        ]
        add_lathe(f"King_{f}_{r}", prof, (cx, cy, z0), mat)
        # Classic Staunton King cross finial on crown
        add_box(f"KingCrossV_{f}_{r}", (0.0034, 0.0034, 0.0135), (cx, cy, z0 + 0.0945), mat, bevel=0.0004)
        add_box(f"KingCrossH_{f}_{r}", (0.0105, 0.0032, 0.0034), (cx, cy, z0 + 0.0965), mat, bevel=0.0004)
    elif kind == "n":
        # Turned Staunton pedestal + sculpted equestrian horse head!
        prof = [
            (0.0, 0.0), (0.0160, 0.0), (0.0160, 0.0048), (0.0134, 0.0092),
            (0.0142, 0.0125), (0.0112, 0.0175), (0.0118, 0.021), (0.0, 0.0215),
        ]
        add_lathe(f"KnightBase_{f}_{r}", prof, (cx, cy, z0), mat)
        # Sculpted Staunton horse silhouette extruded with smooth bevel
        horse_2d = [
            (-0.0085, 0.019), (0.0090, 0.019), (0.0102, 0.030), (0.0075, 0.041),
            (0.0035, 0.049), (0.0095, 0.046), (0.0135, 0.040), (0.0145, 0.044),
            (0.0100, 0.053), (0.0045, 0.060), (0.0025, 0.066), (-0.0010, 0.062),
            (-0.0040, 0.065), (-0.0068, 0.058), (-0.0108, 0.047), (-0.0118, 0.034),
            (-0.0095, 0.024),
        ]
        cd = bpy.data.curves.new(f"KnightHead_{f}_{r}", type="CURVE")
        cd.dimensions = "2D"
        cd.fill_mode = "BOTH"
        cd.extrude = 0.0056
        cd.bevel_depth = 0.0022
        cd.bevel_resolution = 4
        sp = cd.splines.new("POLY")
        sp.points.add(len(horse_2d) - 1)
        for i, (hx, hz) in enumerate(horse_2d):
            sp.points[i].co = (hx, hz, 0.0, 1.0)
        sp.use_cyclic_u = True
        kobj = bpy.data.objects.new(f"KnightHead_{f}_{r}", cd)
        bpy.context.collection.objects.link(kobj)
        kobj.location = (cx, cy, z0)
        # Orient Black Knight cleanly in 3/4 profile toward the camera so horse head silhouette reads unmistakably
        kobj.rotation_euler = (math.pi / 2, 0.0, math.radians(-22 if not is_white else 55))
        kobj.data.materials.append(mat)


for (ch, f, r) in pieces:
    place_piece(ch, f, r)

# Warm study / wood-paneled chess library lighting
world = bpy.data.worlds.new("CabinetWorld")
scene.world = world
world.use_nodes = True
bg = world.node_tree.nodes["Background"]
bg.inputs["Color"].default_value = srgb_to_linear("#14100D")
bg.inputs["Strength"].default_value = 0.14


def add_area_light(name, loc, target, energy, sx, sy, color):
    ld = bpy.data.lights.new(name, type="AREA")
    ld.energy = energy
    ld.shape = "RECTANGLE"
    ld.size = sx
    ld.size_y = sy
    ld.color = color
    lo = bpy.data.objects.new(name, ld)
    bpy.context.collection.objects.link(lo)
    lo.location = loc
    lo.rotation_euler = (Vector(target) - Vector(loc)).to_track_quat("-Z", "Y").to_euler()
    return lo


# Warm green-shaded banker's study lamp key from front-left + cool library window rim from right-back
add_area_light("StudyKey", (-0.36, -0.26, 0.34), (0.04, 0.05, 0.05), 24.0, 0.34, 0.24, (1.0, 0.89, 0.72))
add_area_light("WindowRim", (0.42, 0.36, 0.26), (0.04, 0.05, 0.05), 14.0, 0.42, 0.20, (0.76, 0.88, 1.0))
add_area_light("SoftFill", (0.34, -0.32, 0.28), (0.04, 0.05, 0.05), 5.0, 0.36, 0.24, (0.94, 0.92, 0.88))

# Cinematic chess photography framing all 6 study pieces (c2 Q, e4 B, e5 K, d6 P vs e7 n, g8 k) cleanly with zero occlusion
cam_data = bpy.data.cameras.new("ChessCam")
cam_data.lens = 68.0
cam_data.dof.use_dof = True
cam_data.dof.aperture_fstop = 8.0
cam_obj = bpy.data.objects.new("ChessCam", cam_data)
bpy.context.collection.objects.link(cam_obj)
scene.camera = cam_obj

cam_pos = Vector((-0.215, -0.375, 0.245))
cam_target = Vector((0.025, 0.030, 0.052))
cam_obj.location = cam_pos
cam_obj.rotation_euler = (cam_target - cam_pos).to_track_quat("-Z", "Y").to_euler()
focus_pt = Vector((0.026, 0.026, 0.058))
cam_data.dof.focus_distance = (focus_pt - cam_pos).length

blend_path = os.path.join(SCRIPT_DIR, "cover.blend")
bpy.ops.wm.save_as_mainfile(filepath=blend_path, compress=True)

cover_path = os.path.join(SHOTS_DIR, "cover.jpg")
scene.render.filepath = cover_path
bpy.ops.render.render(write_still=True)

small_path = os.path.join(SHOTS_DIR, "cover-small.jpg")
subprocess.run(["sips", "-z", "600", "800", "-s", "format", "jpeg", "-s", "formatOptions", "90", cover_path, "--out", small_path], check=True)
print(f"Rendered {cover_path} and {small_path}")
