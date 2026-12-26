# tools/blender/42-cake.py: headless Blender factory for 42 Cake Three (#609, 26 Dec comment).
# Made and verified with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/42-cake.py
#
# Writes:
#   experiments/assets/42/cake.glb   (< 2 MB, glTF 2.0 binary, no animations, two 1024x1024 baked textures)
#   experiments/assets/42/cake.json  (script sha256, Blender version, vertex/triangle counts, nodes, texture sizes)
#
# The look is 35's / 42's (.claude/skills/webgl-scene/SKILL.md, section 1; header of experiments/42-cake-three.mjs):
#   reference  a beige buttercream party cake on a dark plate, a bakery advert at night: frosting rosettes and four
#              strawberries on top, two layers of strawberry jam and cream inside; with no knife it cracks itself to
#              the music, in half, quarters, 8ths and 16ths, and the pieces hop apart to show the inside, then jump
#              back together
#   palette    a dark plum room #160a22 (true black at the corners); the cake beige #d9b88f with jam red #c8102e and
#              strawberries #d90a1f; lights pink #ff4d9e (rim) and blue #4fa0ff (fill); the bokeh lights behind are
#              pink, blue and amber. The colour knob turns it to candlelight: amber rim #ffa040, ember fill #b03a2e
#   light      a warm key from above left with soft shadows, a pink rim light from behind that outlines the cake; the
#              bright things are the frosting's lit side, the jam's gloss and the bokeh
#   motion     within a beat: the cake (or each piece) hops and lands with a squash and a wobble; across a bar: the
#              cake cracking along its lines on the beats, the pieces hopping in turn; across the 20-bar cycle: whole,
#              halves, quarters, 8ths, 16ths, then whole again, with the camera turning once round the plate
#   kick       the landing squash and the rim light's glow on each kick, the bokeh lights flare on each section's
#              first beat. No beat: no hops; the music's own kicks wobble the cake, the cuts still follow the clock
#
# What Blender builds here:
#   - 16 closed wedges (wedge00..wedge15), matching 42's PHI0 = -pi/2 and pieceSpan(16, j), with bevelled cut edges,
#     hand-smoothed uneven buttercream (3D continuous noise so seams meet flush when closed), layered cut faces, and a
#     3D bulging glossy strawberry-jam meniscus along both fillings
#   - 16 piped 8-flute star-tip rosettes (rosette00..rosette15), each parented to its wedge
#   - 4 dimpled strawberries with 3D golden achenes and a sculpted 6-sepal green leaf cap (berry0..berry3), parented
#     to wedge01, wedge05, wedge09 and wedge13
#   - the glazed dark ceramic plate with a recessed well and 35's brushed-gold rim band (plate), its own node
#   - Cycles-baked ambient occlusion and soft overhead studio fold shading composited into two 1024x1024 textures
#     (CakeBaseColor sRGB and CakeORM linear Occlusion/Roughness/Metallic)

import hashlib
import json
import math
import struct
from pathlib import Path

import bmesh
import bpy
from mathutils import Vector

SCRIPT_PATH = Path(__file__).resolve()
REPO_ROOT = SCRIPT_PATH.parents[2]
OUT_DIR = REPO_ROOT / "experiments" / "assets" / "42"
GLB_PATH = OUT_DIR / "cake.glb"
JSON_PATH = OUT_DIR / "cake.json"

TEX_SIZE = 1024
MAX_GLB_BYTES = 2 * 1024 * 1024

# Model units, matching 35-strawberry-cake-math.mjs and 42-cake-three.mjs
R = 1.0
H = 0.9
ROUND = 0.072
SKIN = 0.046
BASE_Y = 0.05
PLATE_R = 1.9
PHI0 = -math.pi / 2.0

LAYERS = [
    (0.200, "sponge"),
    (0.235, "cream"),
    (0.320, "jam"),
    (0.355, "cream"),
    (0.520, "sponge"),
    (0.555, "cream"),
    (0.640, "jam"),
    (0.675, "cream"),
    (0.840, "sponge"),
    (H, "frost"),
]


# ---------------------------------------------------------------------------
# Deterministic math, noise, and colour helpers (no random state drift)
# ---------------------------------------------------------------------------

def clamp(x, lo=0.0, hi=1.0):
    return lo if x < lo else (hi if x > hi else x)


def smoothstep(a, b, x):
    t = clamp((x - a) / (b - a)) if b != a else 0.0
    return t * t * (3.0 - 2.0 * t)


def lerp(a, b, t):
    return a + (b - a) * t


def lerp3(a, b, t):
    return (
        a[0] + (b[0] - a[0]) * t,
        a[1] + (b[1] - a[1]) * t,
        a[2] + (b[2] - a[2]) * t,
    )


def srgb_to_lin(c):
    return c / 12.92 if c <= 0.04045 else ((c + 0.055) / 1.055) ** 2.4


def lin_to_srgb(c):
    c = clamp(c, 0.0, 1.0)
    return c * 12.92 if c <= 0.0031308 else 1.055 * (c ** (1.0 / 2.4)) - 0.055


def hex_lin(h):
    h = h.lstrip("#")
    return tuple(srgb_to_lin(int(h[i : i + 2], 16) / 255.0) for i in (0, 2, 4))


def hash3i(ix, iy, iz):
    n = (ix * 73856093) ^ (iy * 19349663) ^ (iz * 83492791)
    n &= 0xFFFFFFFF
    n ^= n >> 16
    n = (n * 0x7FEB352D) & 0xFFFFFFFF
    n ^= n >> 15
    n = (n * 0x846CA68B) & 0xFFFFFFFF
    n ^= n >> 16
    return n / 4294967295.0


def noise3(x, y, z):
    ix = math.floor(x)
    iy = math.floor(y)
    iz = math.floor(z)
    fx = x - ix
    fy = y - iy
    fz = z - iz
    ux = fx * fx * (3.0 - 2.0 * fx)
    uy = fy * fy * (3.0 - 2.0 * fy)
    uz = fz * fz * (3.0 - 2.0 * fz)
    c000 = hash3i(ix, iy, iz)
    c100 = hash3i(ix + 1, iy, iz)
    c010 = hash3i(ix, iy + 1, iz)
    c110 = hash3i(ix + 1, iy + 1, iz)
    c001 = hash3i(ix, iy, iz + 1)
    c101 = hash3i(ix + 1, iy, iz + 1)
    c011 = hash3i(ix, iy + 1, iz + 1)
    c111 = hash3i(ix + 1, iy + 1, iz + 1)
    x00 = lerp(c000, c100, ux)
    x10 = lerp(c010, c110, ux)
    x01 = lerp(c001, c101, ux)
    x11 = lerp(c011, c111, ux)
    y0 = lerp(x00, x10, uy)
    y1 = lerp(x01, x11, uy)
    return lerp(y0, y1, uz)


def fbm3(x, y, z, octaves=3):
    amp = 0.5
    tot = 0.0
    norm = 0.0
    for _ in range(octaves):
        tot += amp * noise3(x, y, z)
        norm += amp
        x *= 2.03
        y *= 2.03
        z *= 2.03
        amp *= 0.5
    return tot / norm


# Three.js coordinates (x right, y up, z towards viewer) -> Blender coordinates (x right, y away, z up).
# Blender's glTF exporter (export_yup=True) rotates -90 deg about +X: (x_bl, y_bl, z_bl) -> (x_bl, z_bl, -y_bl).
# Therefore to_bl(x, y, z) = (x, -z, y) exports to glTF as (x, y, z) and preserves right-handed outward winding.
def to_bl(x, y, z):
    return (x, -z, y)


def piece_span(n, k):
    w = 2.0 * math.pi / n
    return (PHI0 + k * w, PHI0 + (k + 1) * w)


# ---------------------------------------------------------------------------
# UV Atlas Tiles in [0, 1] x [0, 1] (every tile inset by >= 16 px gutter)
# ---------------------------------------------------------------------------
TILES = {
    "cut": (0.020, 0.480, 0.020, 0.480),
    "shell_plain": (0.520, 0.735, 0.020, 0.480),
    "shell_berry": (0.765, 0.980, 0.020, 0.480),
    "berry_skin": (0.020, 0.480, 0.665, 0.980),
    "calyx": (0.020, 0.295, 0.520, 0.630),
    "seed": (0.330, 0.480, 0.520, 0.630),
    "rosette": (0.520, 0.735, 0.520, 0.980),
    "plate": (0.765, 0.980, 0.520, 0.980),
}


def tile_uv(tile_name, u, v):
    u0, u1, v0, v1 = TILES[tile_name]
    return (lerp(u0, u1, clamp(u)), lerp(v0, v1, clamp(v)))


# ---------------------------------------------------------------------------
# Cake outer surface profile & organic hand-iced unevenness (3D continuous)
# ---------------------------------------------------------------------------

def base_outer_r(y):
    if y <= H - ROUND:
        # Gentle organic spatula swoosh and soft base settle (no regular corrugated horizontal ribs)
        tier = 0.0014 * math.sin(y * 13.0 + 0.5) * smoothstep(0.06, 0.25, y)
        foot = 0.0045 * math.exp(-max(0.0, y) / 0.045)
        return R + tier + foot
    dy = min(ROUND, max(0.0, y - (H - ROUND)))
    return (R - ROUND) + math.sqrt(max(0.0, ROUND * ROUND - dy * dy))


def cake_surface_point(r_param, y_param, angle, a0, a1, on_top=False):
    """
    Evaluates a point on the outer buttercream shell (side wall, rounded shoulder, or top face).
    Uses continuous 3D world-space noise so adjacent wedges meet flush as one whole cake when closed,
    with a delicate 1.6 mm micro-bevel right at the cut lip that catches rim highlights once cracked.
    """
    ca = math.cos(angle)
    sa = math.sin(angle)
    x0 = r_param * ca
    z0 = r_param * sa

    # Continuous 3D buttercream unevenness (smooth across angle = a0/a1 and gentle -> zero pinch at r = 0)
    n_side = fbm3(x0 * 2.6 + 1.7, y_param * 3.4 + 0.3, z0 * 2.6 - 1.1, octaves=3) - 0.5
    n_top = fbm3(x0 * 2.8 - 2.3, 4.7, z0 * 2.8 + 1.9, octaves=3) - 0.5
    swirl = 0.0020 * math.sin(r_param * 14.0 + 0.8) * smoothstep(0.16, 0.85, r_param)

    r = r_param + 0.0065 * n_side * smoothstep(0.08, 0.30, r_param) * (1.0 - 0.55 * float(on_top))
    y = y_param + (0.0058 * n_top + swirl) * smoothstep(0.55, H - 0.02, y_param) * smoothstep(0.08, 0.28, r_param)

    # Delicate micro-bevel right at the cut planes a = a0 and a = a1 (invisible when closed, glints when open)
    arc_dist = max(0.0, r_param * min(angle - a0, a1 - angle))
    bevel_w = 0.0065
    if arc_dist < bevel_w and r_param > 0.04:
        tb = 1.0 - arc_dist / bevel_w
        b = 1.0 - math.sqrt(max(0.0, 1.0 - tb * tb))
        taper = smoothstep(0.0, 0.05, y_param) * smoothstep(0.04, 0.16, r_param)
        if on_top:
            y -= 0.0016 * b * taper
            r -= 0.0006 * b * taper
        else:
            r -= 0.0016 * b * taper
            if y_param > H - ROUND:
                y -= 0.0010 * b * taper

    return (r * ca, max(0.0, y), r * sa)


def top_height_at(x, z):
    """Approximate top frosting height at (x, z) so rosettes and berries sit snugly in the frosting."""
    r = math.hypot(x, z)
    n_top = fbm3(x * 2.8 - 2.3, 4.7, z * 2.8 + 1.9, octaves=3) - 0.5
    swirl = 0.0020 * math.sin(r * 14.0 + 0.8) * smoothstep(0.16, 0.85, r)
    return H + (0.0058 * n_top + swirl) * smoothstep(0.08, 0.28, r)


# ---------------------------------------------------------------------------
# Mesh builders (bmesh -> single-sided outward-wound manifold meshes)
# ---------------------------------------------------------------------------

def signed_volume(bm):
    vol = 0.0
    for f in bm.faces:
        v0 = f.verts[0].co
        for i in range(1, len(f.verts) - 1):
            v1 = f.verts[i].co
            v2 = f.verts[i + 1].co
            vol += v0.dot(v1.cross(v2)) / 6.0
    return vol


def finalize_bmesh(bm, name, materials, sharp_angle_deg=58.0):
    bm.faces.ensure_lookup_table()
    bm.edges.ensure_lookup_table()
    bm.normal_update()
    vol = signed_volume(bm)
    if vol < 0:
        bmesh.ops.reverse_faces(bm, faces=bm.faces)
        bm.normal_update()
        vol = signed_volume(bm)
    assert vol > 1e-7, f"{name}: closed mesh signed volume must be positive, got {vol}"

    mesh = bpy.data.meshes.new(name)
    bm.to_mesh(mesh)
    mesh.shade_smooth()

    # Mark sharp creases on genuinely sharp corners AND between outer shell (material 0) and cut faces (materials 1/2),
    # or along the cut-plane boundary so cut-face normals never pull the top/outer frosting into visible seams when closed!
    if sharp_angle_deg is not None:
        thresh = math.radians(sharp_angle_deg)
        bm.edges.ensure_lookup_table()
        for idx, e in enumerate(bm.edges):
            if len(e.link_faces) == 2:
                f0, f1 = e.link_faces[0], e.link_faces[1]
                if (f0.material_index == 0) != (f1.material_index == 0):
                    mesh.edges[idx].use_edge_sharp = True
                    continue
                n0, n1 = f0.normal, f1.normal
                if n0.length > 0 and n1.length > 0 and n0.angle(n1, 0.0) > thresh:
                    mesh.edges[idx].use_edge_sharp = True

    for m in materials:
        mesh.materials.append(m)
    bm.free()
    return mesh


def make_wedge_mesh(j, materials, has_berry=False):
    """
    Closed 2-manifold wedge j (0..15) with 1-to-1 shared boundary vertices across shell, top, bottom, spine, and both cut faces.
    """
    a0, a1 = piece_span(16, j)
    span = a1 - a0
    shell_tile = "shell_berry" if has_berry else "shell_plain"

    u_angles = [0.0, 0.020, 0.050, 0.110, 0.28, 0.50, 0.72, 0.890, 0.950, 0.980, 1.0]
    angles = [a0 + u * span for u in u_angles]
    na = len(angles)

    y_stations = [0.0]
    layer_kinds = []
    jam_bands = []
    y_prev = 0.0
    for y_top, kind in LAYERS:
        rows = 5 if kind == "jam" else (2 if kind == "cream" else (3 if kind == "frost" else 4))
        for r_i in range(1, rows + 1):
            y_cur = lerp(y_prev, y_top, r_i / rows)
            y_stations.append(y_cur)
            layer_kinds.append(kind)
            jam_bands.append((y_prev, y_top) if kind == "jam" else None)
        y_prev = y_top
    ny = len(y_stations)

    # 6 intermediate top rings + apex (r = 0) -> 8 columns ic = 0..7 across each cut face!
    r_top_start = R - ROUND
    r_top_inner = [r_top_start * (1.0 - t) for t in [0.04, 0.17, 0.33, 0.50, 0.67, 0.84, 1.0]]  # 6 rings + 0.0

    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    def add_face(verts, uvs, mat_idx):
        f = bm.faces.new(verts)
        f.material_index = mat_idx
        for loop, uv in zip(f.loops, uvs):
            loop[uv_layer].uv = uv
        return f

    # Outer wall + shoulder [m: 0..ny-1][ia: 0..na-1]
    wall_verts = []
    wall_uv_v = []
    for y_st in y_stations:
        r_b = base_outer_r(y_st)
        on_sh = y_st > H - ROUND * 0.45
        wall_verts.append([bm.verts.new(to_bl(*cake_surface_point(r_b, y_st, ang, a0, a1, on_top=on_sh))) for ang in angles])
        wall_uv_v.append(0.54 * (y_st / H))

    # Top rings [kr: 0..5][ia: 0..na-1], from outer shoulder inward
    top_rings = []
    top_uv_v = []
    for kr, r_st in enumerate(r_top_inner[:-1]):
        top_rings.append([bm.verts.new(to_bl(*cake_surface_point(r_st, H, ang, a0, a1, on_top=True))) for ang in angles])
        top_uv_v.append(lerp(0.54, 0.97, (kr + 1) / len(r_top_inner)))

    apex_top = bm.verts.new(to_bl(*cake_surface_point(0.0, H, 0.5 * (a0 + a1), a0, a1, on_top=True)))
    apex_bot = bm.verts.new(to_bl(0.0, 0.0, 0.0))

    # Outer wall quads
    for m in range(ny - 1):
        v_lo, v_hi = wall_uv_v[m], wall_uv_v[m + 1]
        for ia in range(na - 1):
            u_lo, u_hi = u_angles[ia], u_angles[ia + 1]
            add_face(
                [wall_verts[m][ia], wall_verts[m + 1][ia], wall_verts[m + 1][ia + 1], wall_verts[m][ia + 1]],
                [
                    tile_uv(shell_tile, u_lo, v_lo),
                    tile_uv(shell_tile, u_lo, v_hi),
                    tile_uv(shell_tile, u_hi, v_hi),
                    tile_uv(shell_tile, u_hi, v_lo),
                ],
                0,
            )

    # Top deck quads + apex fan
    all_top_rows = [wall_verts[-1]] + top_rings
    all_top_v = [wall_uv_v[-1]] + top_uv_v
    for kr in range(len(all_top_rows) - 1):
        r_out, r_in = all_top_rows[kr], all_top_rows[kr + 1]
        v_lo, v_hi = all_top_v[kr], all_top_v[kr + 1]
        for ia in range(na - 1):
            u_lo, u_hi = u_angles[ia], u_angles[ia + 1]
            add_face(
                [r_out[ia], r_in[ia], r_in[ia + 1], r_out[ia + 1]],
                [
                    tile_uv(shell_tile, u_lo, v_lo),
                    tile_uv(shell_tile, u_lo, v_hi),
                    tile_uv(shell_tile, u_hi, v_hi),
                    tile_uv(shell_tile, u_hi, v_lo),
                ],
                0,
            )

    last_top = all_top_rows[-1]
    v_last = all_top_v[-1]
    for ia in range(na - 1):
        u_lo, u_hi = u_angles[ia], u_angles[ia + 1]
        add_face(
            [last_top[ia], apex_top, last_top[ia + 1]],
            [
                tile_uv(shell_tile, u_lo, v_last),
                tile_uv(shell_tile, 0.5 * (u_lo + u_hi), 0.995),
                tile_uv(shell_tile, u_hi, v_last),
            ],
            0,
        )

    # Shared central spine vertices for m = 0..ny-1 (m = 0 is apex_bot, m = ny-1 is apex_top)
    spine_verts = [apex_bot]
    for m in range(1, ny - 1):
        spine_verts.append(bm.verts.new(to_bl(0.0, y_stations[m], 0.0)))
    spine_verts.append(apex_top)

    # Bottom cap rings [ic: 1..6][ia: 0..na-1] at y = 0 so bottom cap shares edges 1-to-1 with both cut faces!
    # Column radii at y <= 0.84: ic=0 -> 0, ic=1..5 -> inner layer columns, ic=6 -> R - SKIN, ic=7 -> outer wall!
    r_skin_base = R - SKIN
    col_r_base = [0.0, 0.165, 0.330, 0.500, 0.670, 0.830, r_skin_base, R]
    nc = len(col_r_base)  # 8 columns: 0..7

    bot_rings = []  # for ic = 1..6, each a list of na verts at y = 0
    for ic in range(1, nc - 1):
        rr = col_r_base[ic]
        bot_rings.append([bm.verts.new(to_bl(rr * math.cos(ang), 0.0, rr * math.sin(ang))) for ang in angles])

    # Bottom cap faces (outward normal is -Y):
    # Fan around apex_bot to bot_rings[0], then quads out to wall_verts[0]
    all_bot_rows = bot_rings + [wall_verts[0]]
    for ia in range(na - 1):
        u_lo, u_hi = u_angles[ia], u_angles[ia + 1]
        add_face(
            [apex_bot, all_bot_rows[0][ia], all_bot_rows[0][ia + 1]],
            [
                tile_uv(shell_tile, 0.5 * (u_lo + u_hi), 0.01),
                tile_uv(shell_tile, u_lo, 0.02),
                tile_uv(shell_tile, u_hi, 0.02),
            ],
            0,
        )
    for kr in range(len(all_bot_rows) - 1):
        r_in, r_out = all_bot_rows[kr], all_bot_rows[kr + 1]
        for ia in range(na - 1):
            u_lo, u_hi = u_angles[ia], u_angles[ia + 1]
            add_face(
                [r_in[ia], r_out[ia], r_out[ia + 1], r_in[ia + 1]],
                [
                    tile_uv(shell_tile, u_lo, 0.02),
                    tile_uv(shell_tile, u_lo, 0.03),
                    tile_uv(shell_tile, u_hi, 0.03),
                    tile_uv(shell_tile, u_hi, 0.02),
                ],
                0,
            )

    # Check if station m (1..ny-2) is inside a jam band for 3D bulging jam meniscus
    def jam_bulge_at(y_val, u_r, x0, z0):
        for (ylo, yhi) in ((0.235, 0.320), (0.555, 0.640)):
            if ylo + 1e-5 < y_val < yhi - 1e-5:
                uj = (y_val - ylo) / (yhi - ylo)
                prof_y = math.sin(math.pi * uj) ** 0.72
                prof_r = math.sin(0.5 * math.pi * clamp(u_r / 0.14)) * math.sin(0.5 * math.pi * clamp((1.0 - u_r) / 0.09))
                wob = 0.86 + 0.28 * fbm3(x0 * 8.5 + 3.1, y_val * 14.0, z0 * 8.5 - 2.4, octaves=2)
                return 0.0125 * prof_y * prof_r * wob
        return 0.0

    def cream_bulge_at(y_val, u_r):
        for (ylo, yhi) in ((0.200, 0.235), (0.320, 0.355), (0.520, 0.555), (0.640, 0.675)):
            if ylo + 1e-5 < y_val < yhi - 1e-5:
                uc = (y_val - ylo) / (yhi - ylo)
                prof_r = math.sin(0.5 * math.pi * clamp(u_r / 0.14)) * math.sin(0.5 * math.pi * clamp((1.0 - u_r) / 0.09))
                return 0.0028 * math.sin(math.pi * uc) * prof_r
        return 0.0

    # Build each of the two cut faces:
    # side 0: angle a0, ia_side = 0, outward normal (+sin(a0), 0, -cos(a0)), flip = True
    # side 1: angle a1, ia_side = na - 1, outward normal (-sin(a1), 0, +cos(a1)), flip = False
    for ang, ia_side, nrm_x, nrm_z, flip in (
        (a0, 0, math.sin(a0), -math.cos(a0), True),
        (a1, na - 1, -math.sin(a1), math.cos(a1), False),
    ):
        ca = math.cos(ang)
        sa = math.sin(ang)
        # Grid of vertices [m: 0..ny-1][ic: 0..7] and logical UV coordinates [m][ic]
        grid = [[None] * nc for _ in range(ny)]
        uv_grid = [[(0.0, 0.0)] * nc for _ in range(ny)]

        for m in range(ny):
            y_log = y_stations[m]
            grid[m][0] = spine_verts[m]
            grid[m][nc - 1] = wall_verts[m][ia_side]
            uv_grid[m][0] = tile_uv("cut", 0.0, y_log / H)
            uv_grid[m][nc - 1] = tile_uv("cut", min(1.0, base_outer_r(y_log) / R), y_log / H)

        # Bottom row m = 0 uses bot_rings[ic - 1][ia_side]
        for ic in range(1, nc - 1):
            grid[0][ic] = bot_rings[ic - 1][ia_side]
            uv_grid[0][ic] = tile_uv("cut", col_r_base[ic] / R, 0.0)

        # Top row m = ny - 1 uses top_rings in reverse order (top_rings[5] is innermost, top_rings[0] is outermost)
        for ic in range(1, nc - 1):
            kr = (nc - 2) - ic  # ic=1 -> kr=5 (r~0.148), ..., ic=6 -> kr=0 (r~0.891)
            grid[ny - 1][ic] = top_rings[kr][ia_side]
            uv_grid[ny - 1][ic] = tile_uv("cut", r_top_inner[kr] / R, 1.0)

        # Interior cut-face vertices m = 1..ny-2, ic = 1..nc-2
        for m in range(1, ny - 1):
            y_log = y_stations[m]
            # Above y = 0.84 (the top frosting cap), smoothly blend column radii to top_rings' radii at y = H
            t_top = smoothstep(0.84, H, y_log)
            for ic in range(1, nc - 1):
                kr = (nc - 2) - ic
                r_col = lerp(col_r_base[ic], r_top_inner[kr], t_top)
                x0 = r_col * ca
                z0 = r_col * sa

                # Gentle hand-baked layer wave in 3D y (while UV keeps y_log so texture bands align with geometry!)
                u_r = clamp(r_col / r_skin_base)
                wave_taper = math.sin(math.pi * u_r) * smoothstep(0.03, 0.12, y_log) * (1.0 - smoothstep(0.80, 0.86, y_log))
                y_wave = 0.0055 * (fbm3(x0 * 4.6 + 1.1, y_log * 3.0, z0 * 4.6 - 0.7, octaves=2) - 0.5) * wave_taper
                y_pos = y_log + y_wave

                bulge = 0.0
                if ic < nc - 2 and y_log < 0.84:
                    bulge = jam_bulge_at(y_log, u_r, x0, z0) + cream_bulge_at(y_log, u_r)

                px = x0 + nrm_x * bulge
                pz = z0 + nrm_z * bulge
                grid[m][ic] = bm.verts.new(to_bl(px, y_pos, pz))
                uv_grid[m][ic] = tile_uv("cut", r_col / R, y_log / H)

        # Emit quads on the cut face
        for m in range(ny - 1):
            kind = layer_kinds[m]
            for ic in range(nc - 1):
                is_skin = (ic == nc - 2) or (kind == "frost")
                # Cut-face boundary: only top frosting above y=0.84 near top edge is Frosting? Keep ALL cut-face quads on
                # material 1 (CutCrumb) or 2 (Jam) so every edge between the outer frosting shell (mat 0) and the cut plane
                # is cleanly marked sharp (preventing cut-face normals from creasing the closed whole cake!).
                if is_skin:
                    mat_idx = 1
                elif kind == "jam":
                    mat_idx = 2  # Glossy clearcoat bulging jam
                else:
                    mat_idx = 1  # Porous sponge & whipped cream

                v00 = grid[m][ic]
                v10 = grid[m][ic + 1]
                v11 = grid[m + 1][ic + 1]
                v01 = grid[m + 1][ic]
                uv00 = uv_grid[m][ic]
                uv10 = uv_grid[m][ic + 1]
                uv11 = uv_grid[m + 1][ic + 1]
                uv01 = uv_grid[m + 1][ic]

                # Handle degenerate triangle if top-outer corner or apex collapses (here all 4 verts are distinct!)
                if flip:
                    add_face([v00, v01, v11, v10], [uv00, uv01, uv11, uv10], mat_idx)
                else:
                    add_face([v00, v10, v11, v01], [uv00, uv10, uv11, uv01], mat_idx)

    return finalize_bmesh(bm, f"wedge{j:02d}_mesh", materials, sharp_angle_deg=62.0)


def make_rosette_mesh(variant_idx, mat_frost):
    """
    Piped 8-flute open-star-nozzle buttercream rosette: crisp twisted star ridges, deep spiral flutes,
    peaked piped tip, welded 2-manifold geometry with per-loop seamless UVs.
    """
    n_phi = 48
    n_u = 20
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")
    phase = variant_idx * 0.42

    rings = []
    u_vals = [i / n_u for i in range(n_u)]  # n_u goes to apex
    for iu, u in enumerate(u_vals):
        row = []
        for ip in range(n_phi):
            phi = 2.0 * math.pi * ip / n_phi
            # 8-point star nozzle twisting 1.15 turns from wide base skirt to peaked swirl tip (no dark overhang undercut!)
            twist = 8.0 * phi + 8.2 * u + phase
            crest = (0.5 + 0.5 * math.cos(twist)) ** 1.75
            ridge_amp = 0.26 * (1.0 - 0.45 * (u ** 1.3)) * smoothstep(0.0, 0.08, u)
            # Base sits wide and snug on the cake (no deep mushroom undercut that traps black shadow)
            r_env = 0.086 * ((1.0 - 0.88 * (u ** 1.25)) ** 0.78) * (1.0 + 0.08 * math.sin(math.pi * min(1.0, u * 1.4)))
            wob = 1.0 + 0.03 * math.sin(3.0 * phi + variant_idx * 1.7) * (1.0 - u)
            r = max(0.002, r_env * (1.0 - 0.08 * smoothstep(0.0, 0.1, u) + ridge_amp * crest) * wob)
            y = -0.004 + 0.112 * (u ** 0.88) + 0.022 * (u ** 3.5) + 0.005 * crest * smoothstep(0.05, 0.65, u) * (1.0 - u)
            row.append(bm.verts.new(to_bl(r * math.cos(phi), y, r * math.sin(phi))))
        rings.append(row)

    apex_top = bm.verts.new(to_bl(0.003 * math.cos(phase), 0.136, 0.003 * math.sin(phase)))
    apex_bot = bm.verts.new(to_bl(0.0, -0.006, 0.0))

    def add_f(verts, uvs):
        f = bm.faces.new(verts)
        f.material_index = 0
        for lp, uv in zip(f.loops, uvs):
            lp[uv_layer].uv = uv

    # Side quads (outward normal: ip -> ip+1 goes from +X towards +Z, so (iu, ip) -> (iu+1, ip) -> (iu+1, ip+1) -> (iu, ip+1))
    for iu in range(len(rings) - 1):
        v0, v1 = u_vals[iu], u_vals[iu + 1]
        for ip in range(n_phi):
            ip_n = (ip + 1) % n_phi
            u0, u1 = ip / n_phi, (ip + 1) / n_phi
            add_f(
                [rings[iu][ip], rings[iu + 1][ip], rings[iu + 1][ip_n], rings[iu][ip_n]],
                [
                    tile_uv("rosette", u0, v0),
                    tile_uv("rosette", u0, v1),
                    tile_uv("rosette", u1, v1),
                    tile_uv("rosette", u1, v0),
                ],
            )

    # Top fan to piped tip
    v_last = u_vals[-1]
    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        u0, u1 = ip / n_phi, (ip + 1) / n_phi
        add_f(
            [rings[-1][ip], apex_top, rings[-1][ip_n]],
            [
                tile_uv("rosette", u0, v_last),
                tile_uv("rosette", 0.5 * (u0 + u1), 1.0),
                tile_uv("rosette", u1, v_last),
            ],
        )

    # Bottom cap (-Y normal)
    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        add_f(
            [apex_bot, rings[0][ip], rings[0][ip_n]],
            [
                tile_uv("rosette", 0.5, 0.0),
                tile_uv("rosette", ip / n_phi, 0.01),
                tile_uv("rosette", (ip + 1) / n_phi, 0.01),
            ],
        )

    return finalize_bmesh(bm, f"rosette_var{variant_idx}_mesh", [mat_frost], sharp_angle_deg=75.0)


def berry_radius_and_y(u, phi, variant_idx=0):
    """Plump heart-conical strawberry silhouette, tip up (u = 0 base nestled in calyx, u = 1 pointed tip)."""
    y = 0.012 + 0.218 * (u ** 0.90)
    # Full rounded cheek starting near its wide waist at u = 0 (no steep downward overhang that starves three.js lighting)
    shoulder = math.sin(math.pi * min(1.0, (u + 0.30) / 1.30)) ** 0.58
    taper = 1.0 - 0.54 * (u ** 1.50)
    asym = 1.0 + 0.030 * math.cos(3.0 * phi + variant_idx * 1.1) * math.sin(math.pi * u)
    r = max(0.003, 0.132 * shoulder * taper * asym)
    return r, y


# Precompute 56 Fibonacci-spiral achene (seed) sites on (u, phi)
SEED_SITES = []
for _s in range(56):
    _us = 0.12 + 0.77 * ((_s + 0.5) / 56.0) ** 0.88
    _ps = (_s * 2.399963229728653) % (2.0 * math.pi)
    SEED_SITES.append((_us, _ps))


def seed_dimple(u, phi):
    """Returns [0..1] indentation factor for sunken achene pits on the strawberry surface."""
    best = 0.0
    for us, ps in SEED_SITES:
        du = (u - us) / 0.046
        if abs(du) > 1.3:
            continue
        dp = ((phi - ps + math.pi) % (2.0 * math.pi)) - math.pi
        # Scale angular width by local circumference so pits stay teardrop-shaped near the tip
        ang_w = 0.11 / max(0.28, 1.0 - 0.65 * us)
        da = dp / ang_w
        d2 = du * du + da * da
        if d2 < 1.0:
            v = (1.0 - d2) ** 2
            if v > best:
                best = v
    return best


def make_strawberry_mesh(variant_idx, materials):
    """
    Single multi-material strawberry mesh (child node berry0..berry3):
      material 0: BerrySkin (dimpled glossy red berry flesh)
      material 1: BerryCalyx (6 sculpted 3D curled green sepals + crown collar)
      material 2: BerrySeed (68 3D teardrop golden achenes nestled in the dimples)
    Each disconnected closed shell is outward-wound and single-sided.
    """
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    def add_f(verts, uvs, mat_idx):
        f = bm.faces.new(verts)
        f.material_index = mat_idx
        for lp, uv in zip(f.loops, uvs):
            lp[uv_layer].uv = uv

    # --- Component 1: Dimpled Berry Body ---
    n_phi = 48
    n_u = 30
    u_vals = [i / n_u for i in range(n_u)]
    rings = []
    for u in u_vals:
        row = []
        for ip in range(n_phi):
            phi = 2.0 * math.pi * ip / n_phi
            r0, y0 = berry_radius_and_y(u, phi, variant_idx)
            dimp = seed_dimple(u, phi)
            r = r0 - 0.0068 * dimp
            y = y0 - 0.0022 * dimp
            row.append(bm.verts.new(to_bl(r * math.cos(phi), y, r * math.sin(phi))))
        rings.append(row)

    apex_top = bm.verts.new(to_bl(0.0, 0.233, 0.0))
    apex_bot = bm.verts.new(to_bl(0.0, 0.005, 0.0))

    for iu in range(len(rings) - 1):
        v0, v1 = u_vals[iu], u_vals[iu + 1]
        for ip in range(n_phi):
            ip_n = (ip + 1) % n_phi
            u0, u1 = ip / n_phi, (ip + 1) / n_phi
            add_f(
                [rings[iu][ip], rings[iu + 1][ip], rings[iu + 1][ip_n], rings[iu][ip_n]],
                [
                    tile_uv("berry_skin", u0, v0),
                    tile_uv("berry_skin", u0, v1),
                    tile_uv("berry_skin", u1, v1),
                    tile_uv("berry_skin", u1, v0),
                ],
                0,
            )

    v_last = u_vals[-1]
    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        u0, u1 = ip / n_phi, (ip + 1) / n_phi
        add_f(
            [rings[-1][ip], apex_top, rings[-1][ip_n]],
            [
                tile_uv("berry_skin", u0, v_last),
                tile_uv("berry_skin", 0.5 * (u0 + u1), 1.0),
                tile_uv("berry_skin", u1, v_last),
            ],
            0,
        )

    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        add_f(
            [apex_bot, rings[0][ip], rings[0][ip_n]],
            [
                tile_uv("berry_skin", 0.5, 0.0),
                tile_uv("berry_skin", ip / n_phi, 0.01),
                tile_uv("berry_skin", (ip + 1) / n_phi, 0.01),
            ],
            0,
        )

    # --- Component 2: 68 3D Teardrop Achenes (Seeds) nestled inside each dimple ---
    for us, ps in SEED_SITES:
        r0, y0 = berry_radius_and_y(us, ps, variant_idx)
        r1, y1 = berry_radius_and_y(min(0.99, us + 0.02), ps, variant_idx)
        # Local surface frame at the bottom of the dimple
        r_pit = r0 - 0.0052
        cx, cy, cz = r_pit * math.cos(ps), y0 - 0.0015, r_pit * math.sin(ps)
        # Tangent up along berry meridian
        tx, ty, tz = (r1 - r0) * math.cos(ps), (y1 - y0), (r1 - r0) * math.sin(ps)
        tl = math.sqrt(tx * tx + ty * ty + tz * tz) or 1.0
        tx, ty, tz = tx / tl, ty / tl, tz / tl
        # Tangent sideways
        sx, sy, sz = -math.sin(ps), 0.0, math.cos(ps)
        # Outward normal = s x t? Check: at ps=0, s=(0,0,1), t=(dr, dy, 0) -> t x s = (dy, -dr, 0) (outward +X!)
        nx = ty * sz - tz * sy
        ny_ = tz * sx - tx * sz
        nz = tx * sy - ty * sx

        # Small closed 3D teardrop (2 rings of 4 verts + 2 tips = 10 verts)
        s_len = 0.0065
        s_wid = 0.0029
        s_thk = 0.0025
        s_rings = []
        for sv, prof in ((-0.35, 0.86), (0.35, 0.74)):
            srow = []
            for sp in range(4):
                ang = 2.0 * math.pi * sp / 4.0
                ca_, sa_ = math.cos(ang), math.sin(ang)
                px = cx + tx * (sv * s_len) + sx * (ca_ * s_wid * prof) + nx * (sa_ * s_thk * prof)
                py = cy + ty * (sv * s_len) + sy * (ca_ * s_wid * prof) + ny_ * (sa_ * s_thk * prof)
                pz = cz + tz * (sv * s_len) + sz * (ca_ * s_wid * prof) + nz * (sa_ * s_thk * prof)
                srow.append(bm.verts.new(to_bl(px, py, pz)))
            s_rings.append(srow)
        bot_tip = bm.verts.new(to_bl(cx - tx * s_len * 0.85, cy - ty * s_len * 0.85, cz - tz * s_len * 0.85))
        top_tip = bm.verts.new(to_bl(cx + tx * s_len * 1.05, cy + ty * s_len * 1.05, cz + tz * s_len * 1.05))

        seed_faces = []
        for sp in range(4):
            sp_n = (sp + 1) % 4
            u0, u1 = sp / 4.0, (sp + 1) / 4.0
            f = bm.faces.new([bot_tip, s_rings[0][sp_n], s_rings[0][sp]])
            seed_faces.append((f, [(0.5, 0.05), (u1, 0.30), (u0, 0.30)]))
            f2 = bm.faces.new([s_rings[0][sp], s_rings[0][sp_n], s_rings[1][sp_n], s_rings[1][sp]])
            seed_faces.append((f2, [(u0, 0.30), (u1, 0.30), (u1, 0.72), (u0, 0.72)]))
            f3 = bm.faces.new([s_rings[1][sp], s_rings[1][sp_n], top_tip])
            seed_faces.append((f3, [(u0, 0.72), (u1, 0.72), (0.5, 0.98)]))

        # Verify positive volume on this seed component; flip if negative
        svol = 0.0
        for f, _ in seed_faces:
            v0 = f.verts[0].co
            for k in range(1, len(f.verts) - 1):
                svol += v0.dot(f.verts[k].co.cross(f.verts[k + 1].co)) / 6.0
        if svol < 0:
            bmesh.ops.reverse_faces(bm, faces=[f for f, _ in seed_faces])
        for f, uvs in seed_faces:
            f.material_index = 2
            # Re-assign UVs cleanly after any reverse
            for k, lp in enumerate(f.loops):
                lp[uv_layer].uv = tile_uv("seed", uvs[k % len(uvs)][0], uvs[k % len(uvs)][1])

    # --- Component 3: Sculpted 6-Sepal Green Leaf Cap (Calyx) ---
    n_sepals = 6
    for ks in range(n_sepals):
        base_a = (ks + 0.25 * (variant_idx % 2)) * (2.0 * math.pi / n_sepals) + 0.07 * math.sin(ks * 2.3 + variant_idx)
        leaf_len = 0.146 + 0.010 * math.cos(ks * 1.9 + variant_idx)
        leaf_wid = 0.044
        n_along = 8
        # Build a closed 3D leaf blade with real thickness, V-folded midrib crease, and upward-curled tip!
        # Cross-section at each station t in 0..n_along-1 (base to pointed tip): 6 vertices around the blade perimeter
        sec_rings = []
        sec_t = [i / n_along for i in range(n_along)]
        ca, sa = math.cos(base_a), math.sin(base_a)
        px_dir, pz_dir = -sa, ca

        for t in sec_t:
            r_mid = 0.022 + t * (leaf_len - 0.022)
            # Clear the uneven top buttercream cleanly, hugging the berry base and curling up at the sepal tip
            curl_y = 0.011 + 0.016 * math.sin(math.pi * min(1.0, t * 1.1)) + 0.026 * (max(0.0, t - 0.50) / 0.50) ** 2.0
            w = leaf_wid * (math.sin(math.pi * (0.12 + 0.88 * t)) ** 0.78) * (1.0 - 0.25 * t)
            th = 0.0042 * (1.0 - 0.65 * t)
            vee = 0.0048 * math.sin(math.pi * t)
            pts_local = [
                (0.0, th),
                (0.5 * w, th + 0.5 * vee),
                (w, vee),
                (0.0, -th),
                (-w, vee),
                (-0.5 * w, th + 0.5 * vee),
            ]
            sring = []
            for lat, dy in pts_local:
                wx = r_mid * ca + lat * px_dir
                wz = r_mid * sa + lat * pz_dir
                wy = max(0.006, curl_y + dy)
                sring.append(bm.verts.new(to_bl(wx, wy, wz)))
            sec_rings.append(sring)

        tip_y = 0.038
        tip_v = bm.verts.new(to_bl(leaf_len * ca, tip_y, leaf_len * sa))
        root_v = bm.verts.new(to_bl(0.010 * ca, 0.010, 0.010 * sa))

        leaf_faces = []
        u_sec = [0.5, 0.75, 1.0, 0.5, 0.0, 0.25]
        for ic in range(6):
            ic_n = (ic + 1) % 6
            f0 = bm.faces.new([root_v, sec_rings[0][ic_n], sec_rings[0][ic]])
            leaf_faces.append((f0, [(0.5, 0.0), (u_sec[ic_n], 0.05), (u_sec[ic], 0.05)]))
            for ia_ in range(len(sec_rings) - 1):
                v0, v1 = sec_t[ia_], sec_t[ia_ + 1]
                f1 = bm.faces.new([sec_rings[ia_][ic], sec_rings[ia_][ic_n], sec_rings[ia_ + 1][ic_n], sec_rings[ia_ + 1][ic]])
                leaf_faces.append((f1, [(u_sec[ic], v0), (u_sec[ic_n], v0), (u_sec[ic_n], v1), (u_sec[ic], v1)]))
            f2 = bm.faces.new([sec_rings[-1][ic], sec_rings[-1][ic_n], tip_v])
            leaf_faces.append((f2, [(u_sec[ic], sec_t[-1]), (u_sec[ic_n], sec_t[-1]), (0.5, 1.0)]))

        lvol = 0.0
        for f, _ in leaf_faces:
            v0 = f.verts[0].co
            for k in range(1, len(f.verts) - 1):
                lvol += v0.dot(f.verts[k].co.cross(f.verts[k + 1].co)) / 6.0
        if lvol < 0:
            bmesh.ops.reverse_faces(bm, faces=[f for f, _ in leaf_faces])
            for f, uvs in leaf_faces:
                uvs_rev = [uvs[0]] + list(reversed(uvs[1:]))
                f.material_index = 1
                for lp, uv in zip(f.loops, uvs_rev):
                    lp[uv_layer].uv = tile_uv("calyx", uv[0], uv[1])
        else:
            for f, uvs in leaf_faces:
                f.material_index = 1
                for lp, uv in zip(f.loops, uvs):
                    lp[uv_layer].uv = tile_uv("calyx", uv[0], uv[1])

    return finalize_bmesh(bm, f"berry_var{variant_idx}_mesh", materials, sharp_angle_deg=70.0)


def make_plate_mesh(mat_plate):
    """
    Sculpted dark glazed ceramic coupe plate (radius 1.9):
      - flat inner well at y = BASE_Y (0.05) for r <= 1.50 so every cake piece rests flush
      - gentle upward coupe rim rising to y = 0.076 at r = 1.86 with 35's gold inlay band at r = 1.79..1.845
      - rounded lip at r = 1.90 and smooth underside resting on foot ring at y = 0
    UV v maps radial profile s so the gold band and baked cake contact shadow are radially crisp.
    """
    # Profile stations (r, y, uv_v) from top center (0, BASE_Y) around outer lip to bottom center (0, 0.008)
    profile = [
        (0.18, BASE_Y, 0.06),
        (0.45, BASE_Y, 0.15),
        (0.75, BASE_Y, 0.25),
        (1.02, BASE_Y, 0.34),
        (1.26, BASE_Y, 0.42),
        (1.50, BASE_Y, 0.50),
        (1.66, 0.057, 0.56),
        (1.78, 0.067, 0.61),
        (1.815, 0.070, 0.635),  # gold band center
        (1.85, 0.073, 0.66),
        (1.89, 0.072, 0.70),
        (PLATE_R, 0.063, 0.74),
        (1.885, 0.048, 0.79),
        (1.74, 0.026, 0.85),
        (1.50, 0.002, 0.91),
        (1.42, 0.000, 0.94),
        (0.70, 0.008, 0.98),
    ]
    n_phi = 96
    bm = bmesh.new()
    uv_layer = bm.loops.layers.uv.new("UVMap")

    top_center = bm.verts.new(to_bl(0.0, BASE_Y, 0.0))
    bot_center = bm.verts.new(to_bl(0.0, 0.008, 0.0))

    rings = []
    for r_p, y_p, _ in profile:
        row = []
        for ip in range(n_phi):
            phi = 2.0 * math.pi * ip / n_phi
            row.append(bm.verts.new(to_bl(r_p * math.cos(phi), y_p, r_p * math.sin(phi))))
        rings.append(row)

    def add_f(verts, uvs):
        f = bm.faces.new(verts)
        f.material_index = 0
        for lp, uv in zip(f.loops, uvs):
            lp[uv_layer].uv = uv

    # Top center fan (+Y normal: center -> ring[0][ip+1] -> ring[0][ip]? Wait: ip goes +X -> +Z, so (cos, sin):
    # v1 = (1, 0, 0), v2 = (cos d, 0, sin d): v1 x v2 = (0, -sin d, 0) (-Y)! So +Y normal is center -> ip_n -> ip!)
    v_r0 = profile[0][2]
    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        u0, u1 = ip / n_phi, (ip + 1) / n_phi
        add_f(
            [top_center, rings[0][ip_n], rings[0][ip]],
            [
                tile_uv("plate", 0.5 * (u0 + u1), 0.0),
                tile_uv("plate", u1, v_r0),
                tile_uv("plate", u0, v_r0),
            ],
        )

    # Profile strips from top inner well -> outer lip -> underside
    for ir in range(len(profile) - 1):
        v0, v1 = profile[ir][2], profile[ir + 1][2]
        for ip in range(n_phi):
            ip_n = (ip + 1) % n_phi
            u0, u1 = ip / n_phi, (ip + 1) / n_phi
            add_f(
                [rings[ir][ip], rings[ir][ip_n], rings[ir + 1][ip_n], rings[ir + 1][ip]],
                [
                    tile_uv("plate", u0, v0),
                    tile_uv("plate", u1, v0),
                    tile_uv("plate", u1, v1),
                    tile_uv("plate", u0, v1),
                ],
            )

    # Bottom center fan (-Y normal)
    v_rl = profile[-1][2]
    for ip in range(n_phi):
        ip_n = (ip + 1) % n_phi
        u0, u1 = ip / n_phi, (ip + 1) / n_phi
        add_f(
            [bot_center, rings[-1][ip], rings[-1][ip_n]],
            [
                tile_uv("plate", 0.5 * (u0 + u1), 1.0),
                tile_uv("plate", u0, v_rl),
                tile_uv("plate", u1, v_rl),
            ],
        )

    return finalize_bmesh(bm, "plate_mesh", [mat_plate], sharp_angle_deg=65.0)


# ---------------------------------------------------------------------------
# Cycles Raytraced Baking + Two 1024x1024 Texture Compositors
# ---------------------------------------------------------------------------

def bake_cycles_maps(bake_targets, temp_occluders):
    """
    Runs Blender Cycles (CPU, deterministic) to bake:
      1. Ambient Occlusion (raytraced folds in rosettes, berry seed pits, under calyx leaves, cake-on-plate contact,
         and bulging jam meniscus on an open slice)
      2. Soft azimuthally-symmetric studio dome lighting (top-down softbox + warm bounce ring)
    Returns two flat lists of length TEX_SIZE * TEX_SIZE: (ao_map, light_map).
    """
    sc = bpy.context.scene
    sc.render.engine = "CYCLES"
    sc.cycles.device = "CPU"
    sc.cycles.seed = 1
    sc.cycles.use_denoising = False
    sc.render.bake.margin = 14
    sc.render.bake.margin_type = "EXTEND"

    # Soft studio world dome with warm upward bakery bounce so undersides never bake black (avoiding double-shadowing in three.js)
    world = bpy.data.worlds.new("BakeWorld")
    sc.world = world
    wnt = world.node_tree
    bg = wnt.nodes.get("Background")
    bg.inputs["Color"].default_value = (0.72, 0.68, 0.70, 1.0)
    bg.inputs["Strength"].default_value = 1.05
    world.light_settings.distance = 0.45

    # Overhead studio softbox (azimuthally neutral so baked shading works at every camera orbit angle!)
    key_data = bpy.data.lights.new("BakeOverhead", type="AREA")
    key_data.shape = "DISK"
    key_data.size = 2.8
    key_data.energy = 38.0
    key_data.color = (1.0, 0.97, 0.93)
    key_obj = bpy.data.objects.new("BakeOverhead", key_data)
    key_obj.location = (0.0, 0.0, 3.2)
    sc.collection.objects.link(key_obj)

    ao_img = bpy.data.images.new("RawCyclesAO", width=TEX_SIZE, height=TEX_SIZE, alpha=False, float_buffer=True, is_data=True)
    lit_img = bpy.data.images.new("RawCyclesLit", width=TEX_SIZE, height=TEX_SIZE, alpha=False, float_buffer=True, is_data=True)
    ao_img.pixels[:] = [1.0, 1.0, 1.0, 1.0] * (TEX_SIZE * TEX_SIZE)
    lit_img.pixels[:] = [0.85, 0.85, 0.85, 1.0] * (TEX_SIZE * TEX_SIZE)

    # Assign white clay bake material to all scene objects, with an active Image Texture node on bake targets
    clay_mat = bpy.data.materials.new("BakeClay")
    cnt = clay_mat.node_tree
    cbsdf = cnt.nodes["Principled BSDF"]
    cbsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    cbsdf.inputs["Roughness"].default_value = 0.85
    tex_node = cnt.nodes.new("ShaderNodeTexImage")
    cnt.nodes.active = tex_node

    # Swap material slots in-place per unique mesh so len(mesh.materials) never shrinks (preserving poly.material_index!)
    saved_mats = {}
    all_objs = [o for o in sc.objects if o.type == "MESH"]
    for o in all_objs:
        if o.data.name not in saved_mats:
            saved_mats[o.data.name] = list(o.data.materials)
            for si in range(len(o.data.materials)):
                o.data.materials[si] = clay_mat

    bpy.ops.object.select_all(action="DESELECT")
    for o in bake_targets:
        o.select_set(True)
    bpy.context.view_layer.objects.active = bake_targets[0]

    # Pass 1: Raytraced Ambient Occlusion
    sc.cycles.samples = 28
    tex_node.image = ao_img
    bpy.ops.object.bake(type="AO", use_clear=False)

    # Pass 2: Soft Studio Diffuse Direct + Indirect Bounce
    sc.cycles.samples = 24
    tex_node.image = lit_img
    bpy.ops.object.bake(type="DIFFUSE", pass_filter={"DIRECT", "INDIRECT"}, use_clear=False)

    ao_raw = list(ao_img.pixels[0::4])
    lit_raw = list(lit_img.pixels[0::4])

    # Restore real materials in-place on every unique mesh data block and clean up temporary bake objects
    restored_meshes = set()
    for o in all_objs:
        if o in temp_occluders:
            continue
        if o.data.name not in restored_meshes:
            restored_meshes.add(o.data.name)
            orig = saved_mats[o.data.name]
            for si in range(len(orig)):
                o.data.materials[si] = orig[si]

    for o in temp_occluders:
        m = o.data
        bpy.data.objects.remove(o, do_unlink=True)
        if m and m.users == 0:
            bpy.data.meshes.remove(m)

    bpy.data.objects.remove(key_obj, do_unlink=True)
    bpy.data.lights.remove(key_data)
    bpy.data.materials.remove(clay_mat)
    bpy.data.images.remove(ao_img)
    bpy.data.images.remove(lit_img)

    return ao_raw, lit_raw


def build_baked_textures(ao_raw, lit_raw):
    """
    Composites the Cycles-baked AO and soft studio fold lighting with procedural bakery detail into
    two 1024x1024 textures:
      1. CakeBaseColor (sRGB PNG/JPEG)
      2. CakeORM       (Linear Non-Color PNG: R = Cycles AO, G = Roughness, B = Metallic)
    """
    c_frost = hex_lin("#d9b88f")
    c_frost_warm = hex_lin("#bfa27a")  # warm subsurface fold tint in buttercream creases
    c_frost_hi = hex_lin("#e6caa3")
    c_sponge_hi = hex_lin("#f4e2bc")
    c_sponge_hole = hex_lin("#b69262")
    c_soak = hex_lin("#ea7076")
    c_cream = hex_lin("#fff4e4")
    c_jam_bright = hex_lin("#cc102e")
    c_jam_deep = hex_lin("#6e0312")
    c_jam_seed = hex_lin("#f6c15c")
    c_berry_crown = hex_lin("#f4c0ad")
    c_berry_mid = hex_lin("#de1226")
    c_berry_deep = hex_lin("#8a0310")
    c_leaf_dark = hex_lin("#215e19")
    c_leaf_mid = hex_lin("#398b26")
    c_leaf_vein = hex_lin("#68b842")
    c_seed_hi = hex_lin("#f3c352")
    c_seed_lo = hex_lin("#b5761c")
    c_plate = hex_lin("#3b2a35")
    c_plate_deep = hex_lin("#1c1119")
    c_gold = hex_lin("#ecc065")

    base_px = [0.0] * (TEX_SIZE * TEX_SIZE * 4)
    orm_px = [0.0] * (TEX_SIZE * TEX_SIZE * 4)

    # Pre-expand tile pixel bounds with a 12-px margin so mipmaps never sample black gutters
    pad = 12.0 / TEX_SIZE

    def in_tile(tname, u, v):
        u0, u1, v0, v1 = TILES[tname]
        if (u0 - pad) <= u <= (u1 + pad) and (v0 - pad) <= v <= (v1 + pad):
            lu = clamp((u - u0) / (u1 - u0))
            lv = clamp((v - v0) / (v1 - v0))
            return lu, lv
        return None

    for py in range(TEX_SIZE):
        v = (py + 0.5) / TEX_SIZE
        row_off = py * TEX_SIZE
        for px in range(TEX_SIZE):
            u = (px + 0.5) / TEX_SIZE
            idx = row_off + px
            ao = clamp(ao_raw[idx], 0.15, 1.0)
            lit = clamp(lit_raw[idx], 0.15, 1.35)
            # Normalized soft studio shade (~1.0 on open lit surfaces, dipping into folds)
            shade = clamp(0.45 + 0.58 * min(1.12, lit / 0.82) * (0.45 + 0.55 * ao), 0.36, 1.06)

            col = c_frost
            rough = 0.60
            metal = 0.0
            ao_out = ao

            tc = in_tile("cut", u, v)
            if tc is not None:
                r_frac, y_frac = tc
                rr = r_frac * R
                yy = y_frac * H
                # Outer frosting skin & top frosting cap on the cut face
                skin_t = max(
                    smoothstep(R - SKIN - 0.008, R - SKIN + 0.004, rr),
                    smoothstep(0.836, 0.846, yy),
                )
                # Fine aerated golden Victoria sponge crumb grain (no coarse blotches) + soft rosy jam soak
                n_fine = fbm3(rr * 92.0 + 3.7, yy * 92.0 - 1.9, 2.5, octaves=3)
                n_micro = noise3(rr * 210.0 + 1.1, yy * 210.0, 4.1)
                n_warm = fbm3(rr * 22.0 + 0.9, yy * 26.0 + 2.2, 6.0, octaves=2)
                pin_pores = smoothstep(0.36, 0.22, n_fine) * 0.52 + smoothstep(0.28, 0.16, n_micro) * 0.30
                grain = 0.95 + 0.09 * n_micro + 0.05 * (n_warm - 0.5)
                sponge = lerp3(c_sponge_hi, c_sponge_hole, clamp(pin_pores))
                sponge = (sponge[0] * grain, sponge[1] * grain, sponge[2] * grain)

                d_jam = min(abs(yy - 0.2775) - 0.0425, abs(yy - 0.5975) - 0.0425)
                soak = math.exp(-max(0.0, d_jam) / 0.019) * (0.65 + 0.35 * n_fine)
                sponge = lerp3(sponge, c_soak, clamp(soak * 0.26))

                # Cream bands: [0.200..0.235], [0.320..0.355], [0.520..0.555], [0.640..0.675]
                cream_m = max(
                    smoothstep(0.003, 0.0, abs(yy - 0.2175) - 0.0175),
                    smoothstep(0.003, 0.0, abs(yy - 0.3375) - 0.0175),
                    smoothstep(0.003, 0.0, abs(yy - 0.5375) - 0.0175),
                    smoothstep(0.003, 0.0, abs(yy - 0.6575) - 0.0175),
                )
                whip = 0.96 + 0.07 * fbm3(rr * 26.0, yy * 52.0, 7.2, octaves=2)
                cream_c = (c_cream[0] * whip, c_cream[1] * whip, c_cream[2] * whip)

                # Jam bands: [0.235..0.320], [0.555..0.640]
                jam_m = max(
                    smoothstep(0.003, 0.0, abs(yy - 0.2775) - 0.0425),
                    smoothstep(0.003, 0.0, abs(yy - 0.5975) - 0.0425),
                )
                chunk = smoothstep(0.48, 0.68, fbm3(rr * 28.0 + 5.1, yy * 54.0, 9.3, octaves=2))
                jam_c = lerp3(c_jam_bright, c_jam_deep, chunk * 0.72)
                jseed = smoothstep(0.84, 0.91, noise3(rr * 130.0 + 2.0, yy * 130.0, 11.7))
                jam_c = lerp3(jam_c, c_jam_seed, jseed * 0.75)

                inside_c = lerp3(sponge, cream_c, cream_m)
                inside_r = lerp(0.85 + 0.08 * pin_pores, 0.55, cream_m)
                inside_c = lerp3(inside_c, jam_c, jam_m)
                inside_r = lerp(inside_r, 0.16 + 0.08 * chunk, jam_m)

                col = lerp3(inside_c, c_frost, skin_t)
                rough = lerp(inside_r, 0.58, skin_t)
                cut_shade = lerp(0.84, 1.03, clamp(ao * 0.65 + 0.35 * shade))
                col = (col[0] * cut_shade, col[1] * cut_shade, col[2] * cut_shade)
            else:
                ts = in_tile("shell_plain", u, v) or in_tile("shell_berry", u, v)
                if ts is not None:
                    su, sv = ts
                    sw = fbm3(math.cos(su * 6.28318) * 2.5, sv * 9.0, math.sin(su * 6.28318) * 2.5, octaves=3)
                    base_f = lerp3(c_frost, c_frost_hi, clamp((sw - 0.45) * 0.55))
                    fold = lerp3(c_frost_warm, base_f, clamp((shade - 0.50) / 0.50))
                    s_mul = clamp(0.80 + 0.23 * shade, 0.72, 1.03)
                    col = (fold[0] * s_mul, fold[1] * s_mul, fold[2] * s_mul)
                    rough = clamp(0.56 + 0.12 * (sw - 0.5), 0.48, 0.68)
                else:
                    tr = in_tile("rosette", u, v)
                    if tr is not None:
                        ru, rv = tr
                        ca_, sa_ = math.cos(ru * 2.0 * math.pi), math.sin(ru * 2.0 * math.pi)
                        fine = fbm3(ca_ * 4.0 + 3.0, rv * 10.0, sa_ * 4.0 - 2.0, octaves=2)
                        base_r = lerp3(c_frost, c_frost_hi, clamp(0.28 * rv + 0.22 * (fine - 0.4)))
                        fold_t = clamp((shade - 0.48) / 0.52)
                        col = lerp3(c_frost_warm, base_r, fold_t)
                        # Soft warm fold shading in rosette flutes without crushing bases to black
                        s_mul = clamp(0.72 + 0.32 * shade, 0.66, 1.05)
                        col = (col[0] * s_mul, col[1] * s_mul, col[2] * s_mul)
                        rough = clamp(0.52 + 0.12 * (1.0 - fold_t), 0.46, 0.66)
                    else:
                        tb = in_tile("berry_skin", u, v)
                        if tb is not None:
                            bu, bv = tb
                            phi = bu * 2.0 * math.pi
                            ripe = smoothstep(0.01, 0.18, bv)
                            skin = lerp3(c_berry_crown, c_berry_mid, ripe)
                            ca_, sa_ = math.cos(phi), math.sin(phi)
                            mottle = fbm3(ca_ * 3.2 + 7.1, bv * 6.5, sa_ * 3.2 + 2.4, octaves=2)
                            skin = lerp3(skin, c_berry_deep, (0.18 + 0.26 * smoothstep(0.45, 0.95, bv)) * mottle)
                            dimp = seed_dimple(bv, phi)
                            skin = lerp3(skin, c_berry_deep, 0.42 * dimp)
                            # Keep lower berry cheek rich ruby rather than black (three.js key shadow adds real-time shadow)
                            b_mul = clamp(0.72 + 0.32 * shade, 0.65, 1.04)
                            col = (skin[0] * b_mul, skin[1] * b_mul, skin[2] * b_mul)
                            rough = clamp(0.20 + 0.13 * dimp + 0.06 * (1.0 - ripe), 0.15, 0.40)
                        else:
                            tl = in_tile("calyx", u, v)
                            if tl is not None:
                                lu, lv = tl
                                midrib = math.exp(-((lu - 0.5) / 0.075) ** 2) * (1.0 - 0.4 * lv)
                                herring = math.exp(-(math.sin((abs(lu - 0.5) * 14.0 - lv * 9.0)) ** 2) / 0.12) * 0.35
                                leaf = lerp3(c_leaf_dark, c_leaf_mid, smoothstep(0.05, 0.85, lv))
                                leaf = lerp3(leaf, c_leaf_vein, clamp(midrib * 0.75 + herring * 0.45))
                                l_mul = clamp(0.58 + 0.44 * shade, 0.46, 1.03)
                                col = (leaf[0] * l_mul, leaf[1] * l_mul, leaf[2] * l_mul)
                                rough = clamp(0.44 + 0.10 * midrib, 0.38, 0.58)
                            else:
                                tsd = in_tile("seed", u, v)
                                if tsd is not None:
                                    su, sv = tsd
                                    sc_ = lerp3(c_seed_lo, c_seed_hi, smoothstep(0.15, 0.85, sv))
                                    d_mul = clamp(0.65 + 0.38 * shade, 0.52, 1.04)
                                    col = (sc_[0] * d_mul, sc_[1] * d_mul, sc_[2] * d_mul)
                                    rough = 0.34
                                else:
                                    tp = in_tile("plate", u, v)
                                    if tp is not None:
                                        pu, pv = tp
                                        # Gold rim band around pv = 0.635 (profile station r = 1.79..1.845)
                                        gold = smoothstep(0.616, 0.625, pv) * smoothstep(0.654, 0.645, pv)
                                        ca_, sa_ = math.cos(pu * 2.0 * math.pi), math.sin(pu * 2.0 * math.pi)
                                        glaze_n = fbm3(ca_ * 4.5, pv * 8.0, sa_ * 4.5, octaves=2)
                                        p_col = lerp3(c_plate_deep, c_plate, 0.45 + 0.55 * shade * (0.88 + 0.24 * glaze_n))
                                        # Brushed gold ring
                                        brush = 0.92 + 0.16 * noise3(ca_ * 40.0, pv * 90.0, sa_ * 40.0)
                                        g_col = (c_gold[0] * brush, c_gold[1] * brush, c_gold[2] * brush)
                                        col = lerp3(p_col, g_col, gold)
                                        rough = lerp(0.24, 0.28, gold)
                                        metal = 0.88 * gold

            p4 = idx * 4
            base_px[p4] = lin_to_srgb(col[0])
            base_px[p4 + 1] = lin_to_srgb(col[1])
            base_px[p4 + 2] = lin_to_srgb(col[2])
            base_px[p4 + 3] = 1.0

            orm_px[p4] = clamp(ao_out)
            orm_px[p4 + 1] = clamp(rough)
            orm_px[p4 + 2] = clamp(metal)
            orm_px[p4 + 3] = 1.0

    img_base = bpy.data.images.new("CakeBaseColor", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    img_base.colorspace_settings.name = "sRGB"
    img_base.pixels[:] = base_px
    img_base.file_format = "JPEG"
    img_base.pack()

    img_orm = bpy.data.images.new("CakeORM", width=TEX_SIZE, height=TEX_SIZE, alpha=False)
    img_orm.colorspace_settings.name = "Non-Color"
    img_orm.pixels[:] = orm_px
    img_orm.file_format = "PNG"
    img_orm.pack()

    return img_base, img_orm


def make_gltf_material(name, img_base, img_orm, gltf_occ_group, *, sheen=0.0, sheen_rough=0.5, sheen_tint=(1.0, 0.3, 0.62), coat=0.0, coat_rough=0.12):
    mat = bpy.data.materials.new(name)
    mat.use_backface_culling = True  # single-sided FrontSide in glTF / three.js
    nt = mat.node_tree
    bsdf = nt.nodes["Principled BSDF"]
    bsdf.inputs["Base Color"].default_value = (1.0, 1.0, 1.0, 1.0)
    bsdf.inputs["Roughness"].default_value = 1.0
    bsdf.inputs["Metallic"].default_value = 1.0

    t_base = nt.nodes.new("ShaderNodeTexImage")
    t_base.image = img_base
    nt.links.new(t_base.outputs["Color"], bsdf.inputs["Base Color"])

    t_orm = nt.nodes.new("ShaderNodeTexImage")
    t_orm.image = img_orm
    sep = nt.nodes.new("ShaderNodeSeparateColor")
    nt.links.new(t_orm.outputs["Color"], sep.inputs["Color"])
    nt.links.new(sep.outputs["Green"], bsdf.inputs["Roughness"])
    nt.links.new(sep.outputs["Blue"], bsdf.inputs["Metallic"])

    occ_node = nt.nodes.new("ShaderNodeGroup")
    occ_node.node_tree = gltf_occ_group
    nt.links.new(sep.outputs["Red"], occ_node.inputs["Occlusion"])

    if sheen > 0.0:
        bsdf.inputs["Sheen Weight"].default_value = sheen
        bsdf.inputs["Sheen Roughness"].default_value = sheen_rough
        bsdf.inputs["Sheen Tint"].default_value = (*sheen_tint, 1.0)
    if coat > 0.0:
        bsdf.inputs["Coat Weight"].default_value = coat
        bsdf.inputs["Coat Roughness"].default_value = coat_rough

    return mat


# ---------------------------------------------------------------------------
# Parse exported GLB to build verified sidecar JSON
# ---------------------------------------------------------------------------

def png_or_jpeg_size(buf):
    if buf[:8] == b"\x89PNG\r\n\x1a\n":
        w, h = struct.unpack(">II", buf[16:24])
        return w, h
    if buf[:2] == b"\xff\xd8":
        i = 2
        while i < len(buf) - 9:
            if buf[i] != 0xFF:
                i += 1
                continue
            marker = buf[i + 1]
            if marker in (0xC0, 0xC1, 0xC2):
                h, w = struct.unpack(">HH", buf[i + 5 : i + 9])
                return w, h
            if marker in (0xD8, 0xD9):
                i += 2
            else:
                seg_len = struct.unpack(">H", buf[i + 2 : i + 4])[0]
                i += 2 + seg_len
    raise ValueError("Unknown image header in GLB bufferView")


def inspect_glb(glb_bytes):
    magic, version, total_len = struct.unpack("<III", glb_bytes[:12])
    assert magic == 0x46546C67 and version == 2 and total_len == len(glb_bytes)
    j_len, j_type = struct.unpack("<II", glb_bytes[12:20])
    assert j_type == 0x4E4F534A
    gltf = json.loads(glb_bytes[20 : 20 + j_len].decode("utf-8"))
    b_off = 20 + j_len
    b_len, b_type = struct.unpack("<II", glb_bytes[b_off : b_off + 8])
    assert b_type == 0x004E4942
    bin_chunk = glb_bytes[b_off + 8 : b_off + 8 + b_len]

    # Sum unique primitive vertices & triangles across the scene's mesh nodes (each node instance counted as drawn)
    nodes = gltf.get("nodes", [])
    meshes = gltf.get("meshes", [])
    accessors = gltf.get("accessors", [])
    buffer_views = gltf.get("bufferViews", [])

    def mesh_counts(mesh_idx):
        v_cnt = 0
        t_cnt = 0
        for prim in meshes[mesh_idx].get("primitives", []):
            pos_acc = accessors[prim["attributes"]["POSITION"]]
            v_cnt += pos_acc["count"]
            if "indices" in prim:
                t_cnt += accessors[prim["indices"]]["count"] // 3
            else:
                t_cnt += pos_acc["count"] // 3
        return v_cnt, t_cnt

    total_verts = 0
    total_tris = 0
    unique_mesh_verts = sum(mesh_counts(mi)[0] for mi in range(len(meshes)))
    node_names = []
    children_map = {}
    for nd in nodes:
        nm = nd.get("name", "")
        node_names.append(nm)
        if "mesh" in nd:
            vc, tc = mesh_counts(nd["mesh"])
            total_verts += vc
            total_tris += tc
        if "children" in nd:
            children_map[nm] = [nodes[c].get("name", "") for c in nd["children"]]

    textures_info = []
    images = gltf.get("images", [])
    for img in images:
        bv = buffer_views[img["bufferView"]]
        raw = bin_chunk[bv.get("byteOffset", 0) : bv.get("byteOffset", 0) + bv["byteLength"]]
        w, h = png_or_jpeg_size(raw)
        textures_info.append(
            {
                "name": img.get("name", ""),
                "mimeType": img.get("mimeType", ""),
                "width": w,
                "height": h,
                "byteLength": bv["byteLength"],
            }
        )

    return {
        "byteLength": len(glb_bytes),
        "vertexCount": total_verts,
        "uniqueMeshVertexCount": unique_mesh_verts,
        "triangleCount": total_tris,
        "meshCount": len(meshes),
        "materialCount": len(gltf.get("materials", [])),
        "animationCount": len(gltf.get("animations", [])),
        "nodeNames": sorted(node_names),
        "children": dict(sorted(children_map.items())),
        "textures": textures_info,
    }


def main():
    bpy.ops.wm.read_factory_settings(use_empty=True)
    OUT_DIR.mkdir(parents=True, exist_ok=True)

    # Placeholder materials during geometry assembly & Cycles baking; replaced with final baked PBR materials right after bake
    gltf_occ_group = bpy.data.node_groups.new("glTF Material Output", "ShaderNodeTree")
    gltf_occ_group.interface.new_socket("Occlusion", in_out="INPUT", socket_type="NodeSocketFloat")

    dummy_base = bpy.data.images.new("_DummyBase", width=4, height=4)
    dummy_orm = bpy.data.images.new("_DummyORM", width=4, height=4)
    m_frost = make_gltf_material("Frosting", dummy_base, dummy_orm, gltf_occ_group, sheen=0.25, sheen_rough=0.5, sheen_tint=hex_lin("#ff4d9e"))
    m_cut = make_gltf_material("CutCrumb", dummy_base, dummy_orm, gltf_occ_group)
    m_jam = make_gltf_material("Jam", dummy_base, dummy_orm, gltf_occ_group, coat=1.0, coat_rough=0.10)
    m_berry = make_gltf_material("BerrySkin", dummy_base, dummy_orm, gltf_occ_group, coat=1.0, coat_rough=0.08)
    m_calyx = make_gltf_material("BerryCalyx", dummy_base, dummy_orm, gltf_occ_group)
    m_seed = make_gltf_material("BerrySeed", dummy_base, dummy_orm, gltf_occ_group, coat=0.4, coat_rough=0.2)
    m_plate = make_gltf_material("Plate", dummy_base, dummy_orm, gltf_occ_group, coat=0.85, coat_rough=0.12)

    wedge_mats = [m_frost, m_cut, m_jam]
    berry_mats = [m_berry, m_calyx, m_seed]

    sc = bpy.context.scene

    # 1. Plate node (world origin; top well at y_three = BASE_Y = 0.05)
    plate_mesh = make_plate_mesh(m_plate)
    plate_obj = bpy.data.objects.new("plate", plate_mesh)
    sc.collection.objects.link(plate_obj)

    # 2. Shared high-detail rosette & strawberry mesh variations (2 rosette variations, 2 berry variations, rotated per seat)
    rosette_meshes = [make_rosette_mesh(v, m_frost) for v in range(2)]
    berry_meshes = [make_strawberry_mesh(q, berry_mats) for q in range(2)]

    # 3. 16 closed wedges (wedge00..wedge15)
    # Note: During the Cycles bake we place the wedges at z_bl = BASE_Y (resting on the plate at y_three = BASE_Y!) so
    # cake-to-plate contact AO is physically accurate, then reset wedge locations to (0, 0, 0) before glTF export so
    # 42-cake-three.mjs's stage group (group.position.y = BASE_Y) places them identically to code-built 42!
    berry_wedges = {4 * q + 1: q for q in range(4)}  # wedge01->0, wedge05->1, wedge09->2, wedge13->3
    wedge_objs = []
    rosette_objs = []
    berry_objs = []

    for j in range(16):
        has_b = j in berry_wedges
        w_mesh = make_wedge_mesh(j, wedge_mats, has_berry=has_b)
        w_obj = bpy.data.objects.new(f"wedge{j:02d}", w_mesh)
        w_obj.location = to_bl(0.0, BASE_Y, 0.0)
        sc.collection.objects.link(w_obj)
        wedge_objs.append(w_obj)

        a0, a1 = piece_span(16, j)
        a_mid = 0.5 * (a0 + a1)

        # Child rosette sitting on top of wedge j
        rx = 0.855 * math.cos(a_mid)
        rz = 0.855 * math.sin(a_mid)
        ry = top_height_at(rx, rz) - 0.004
        r_obj = bpy.data.objects.new(f"rosette{j:02d}", rosette_meshes[j % 2])
        r_obj.parent = w_obj
        r_obj.location = to_bl(rx, ry, rz)
        # Rotate about Three.js +Y (= Blender +Z!)
        r_obj.rotation_euler = (0.0, 0.0, -a_mid + 0.3 * j)
        sc.collection.objects.link(r_obj)
        rosette_objs.append(r_obj)

        # Child strawberry on wedge01, wedge05, wedge09, wedge13
        if has_b:
            q = berry_wedges[j]
            bx = 0.485 * math.cos(a_mid)
            bz = 0.485 * math.sin(a_mid)
            by = top_height_at(bx, bz) - 0.003
            b_obj = bpy.data.objects.new(f"berry{q}", berry_meshes[q % 2])
            b_obj.parent = w_obj
            b_obj.location = to_bl(bx, by, bz)
            # Gentle natural tilt matching 42's seeded berry tilt
            b_obj.rotation_euler = (
                0.10 * math.sin(q * 2.1),
                0.12 * math.cos(q * 1.7),
                q * 1.3,
            )
            sc.collection.objects.link(b_obj)
            berry_objs.append(b_obj)

    # 4. Temporary open-wedge cut-face proxy placed off to the side (x = 4.5) so Tile A ("cut") bakes open-air Cycles AO
    # around the 3D bulging jam meniscus instead of closed-seam darkness!
    open_cut_mesh = make_wedge_mesh(2, wedge_mats, has_berry=False)
    # Strip shell faces from the proxy so it only writes into Tile A ("cut"), never overwriting shell_plain!
    bm_cut = bmesh.new()
    bm_cut.from_mesh(open_cut_mesh)
    to_del = [f for f in bm_cut.faces if f.material_index == 0]
    bmesh.ops.delete(bm_cut, geom=to_del, context="FACES")
    bm_cut.to_mesh(open_cut_mesh)
    bm_cut.free()
    open_cut_obj = bpy.data.objects.new("_OpenCutBakeProxy", open_cut_mesh)
    open_cut_obj.location = to_bl(4.5, BASE_Y, 0.0)
    sc.collection.objects.link(open_cut_obj)

    # Strip cut faces from wedge00 and wedge01 during bake? Wait: wedge00 and wedge01 ALSO map their cut faces to Tile A!
    # If wedge00 or wedge01 are in `bake_targets`, their closed internal cut faces would also write black into Tile A!
    # So for the closed-cake shell bake we put a shell-only copy of wedge00 (for shell_plain) and wedge01 (for shell_berry)
    # in `bake_targets` while keeping wedge00..15 as full occluders! Zero UV overlap across all 8 tiles!
    def make_shell_only_proxy(src_obj, pname):
        pm = src_obj.data.copy()
        pm.name = pname + "_mesh"
        bm_p = bmesh.new()
        bm_p.from_mesh(pm)
        bmesh.ops.delete(bm_p, geom=[f for f in bm_p.faces if f.material_index != 0], context="FACES")
        bm_p.to_mesh(pm)
        bm_p.free()
        po = bpy.data.objects.new(pname, pm)
        po.location = src_obj.location.copy()
        sc.collection.objects.link(po)
        return po

    shell_plain_proxy = make_shell_only_proxy(wedge_objs[0], "_ShellPlainBakeProxy")
    shell_berry_proxy = make_shell_only_proxy(wedge_objs[1], "_ShellBerryBakeProxy")
    # Temporarily hide wedge00 & wedge01 from Cycles rays so they don't z-fight with their identical shell proxies
    wedge_objs[0].hide_render = True
    wedge_objs[1].hide_render = True

    bake_targets = [
        plate_obj,          # Tile: plate
        shell_plain_proxy,  # Tile: shell_plain
        shell_berry_proxy,  # Tile: shell_berry
        open_cut_obj,       # Tile: cut
        rosette_objs[0],    # Tile: rosette
        berry_objs[0],      # Tiles: berry_skin, calyx, seed
    ]
    temp_occluders = [open_cut_obj, shell_plain_proxy, shell_berry_proxy]

    ao_raw, lit_raw = bake_cycles_maps(bake_targets, temp_occluders)

    wedge_objs[0].hide_render = False
    wedge_objs[1].hide_render = False

    # Build the two final 1024x1024 packed textures and bind them to every material
    img_base, img_orm = build_baked_textures(ao_raw, lit_raw)
    for mat in (m_frost, m_cut, m_jam, m_berry, m_calyx, m_seed, m_plate):
        for node in mat.node_tree.nodes:
            if node.type == "TEX_IMAGE":
                if node.image == dummy_base:
                    node.image = img_base
                elif node.image == dummy_orm:
                    node.image = img_orm
    bpy.data.images.remove(dummy_base)
    bpy.data.images.remove(dummy_orm)

    # Reset wedge locations to (0, 0, 0) in cake space (42's stage group supplies BASE_Y = 0.05)
    for w_obj in wedge_objs:
        w_obj.location = (0.0, 0.0, 0.0)

    # Export glTF 2.0 binary (.glb), no Draco, no animations, +Y up
    bpy.ops.export_scene.gltf(
        filepath=str(GLB_PATH),
        export_format="GLB",
        export_yup=True,
        export_apply=False,
        export_texcoords=True,
        export_normals=True,
        export_materials="EXPORT",
        export_image_format="JPEG",
        export_image_quality=92,
        export_animations=False,
        export_draco_mesh_compression_enable=False,
    )

    glb_bytes = GLB_PATH.read_bytes()
    assert len(glb_bytes) <= MAX_GLB_BYTES, f"cake.glb is {len(glb_bytes)} bytes (> {MAX_GLB_BYTES})"

    info = inspect_glb(glb_bytes)
    blender_ver = bpy.app.version_string.split()[0]
    script_sha = hashlib.sha256(SCRIPT_PATH.read_bytes()).hexdigest()

    meta = {
        "version": 1,
        "script": "tools/blender/42-cake.py",
        "scriptSha256": script_sha,
        "blenderVersion": blender_ver,
        "byteLength": info["byteLength"],
        "maxBytes": MAX_GLB_BYTES,
        "vertexCount": info["vertexCount"],
        "uniqueMeshVertexCount": info["uniqueMeshVertexCount"],
        "triangleCount": info["triangleCount"],
        "meshCount": info["meshCount"],
        "materialCount": info["materialCount"],
        "animationCount": info["animationCount"],
        "nodes": {
            "plate": "plate",
            "wedges": [f"wedge{j:02d}" for j in range(16)],
            "rosettes": [f"rosette{j:02d}" for j in range(16)],
            "berries": [f"berry{q}" for q in range(4)],
            "all": info["nodeNames"],
            "children": info["children"],
        },
        "textures": [
            {"name": t["name"], "mimeType": t["mimeType"], "width": t["width"], "height": t["height"]}
            for t in info["textures"]
        ],
    }

    assert len(meta["textures"]) <= 2, f"Expected <= 2 textures, got {len(meta['textures'])}"
    for t in meta["textures"]:
        assert t["width"] == 1024 and t["height"] == 1024, f"Expected 1024x1024 texture, got {t}"
    assert meta["animationCount"] == 0, "Expected 0 animations in cake.glb"

    JSON_PATH.write_text(json.dumps(meta, indent=2) + "\n", encoding="utf-8")
    print(f"WROTE {GLB_PATH} ({info['byteLength'] / 1024:.1f} KB, {info['vertexCount']} drawn verts, {info['triangleCount']} tris, {len(info['textures'])} textures)")
    print(f"WROTE {JSON_PATH}")


if __name__ == "__main__":
    main()
