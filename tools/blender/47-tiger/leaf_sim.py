# 47 · the leaves' movement from a cloth simulation (#609, the brief's section 3: "the part code does worst"). Used by
# leaf_model.py; not a part run on its own.
#
# A blade (one surface, before its thickness) is given to Blender's cloth four times, each from rest and pushed by one
# thing; the frame it settles in becomes a shape key (Apply as Shape Key; the modifier goes, the next run adds its own):
#   push   a steady push from the room (the blade's -y side) to its back: bent back, as a kick will push it
#   gust   a steady push across it (+x), a little from the room: rolled to one side
#   droop  a steady push down at half the strength: heavy with rain, the tip down
#   curl   no push: the blade's edges shrink (cloth's shrink, by a vertex group that grows with |ls|), so it cups and
#          its tip rolls
# Each push is the scene's gravity turned that way (RUN, in g; one MASS for all), so it is the same on every point.
# The blade is held by a soft spring to its rest shape (cloth's pin group, HOLD): 1 at the stem (to PIN_TO along it),
# then along the midrib from HOLD['rib'] down to HOLD['tip'] at the tip, less towards the edges. The scene will set
# each leaf's mix from its spring, the gust and the rain (stage 4). Fixed settings, no randomness: the same blade gives
# the same keys.
import bpy
from mathutils import Vector

KEYS = ['push', 'gust', 'droop', 'curl']
FRAMES = 36          # each run's length at 24 frames a second; the key is the last frame (settled by then)
PIN_TO = 0.07        # the pin's reach along the leaf (a share of its length)
# per key: a steady push on every point (the scene's gravity turned that way, in g, in the blade's frame), the mass,
# the edges' shrink. Blender's wind field pushed a blade by its facing and area, so the narrow kinds hardly moved and
# the round one flapped (the first try); a push on every point is the same for every kind
RUN = {
    'push':  {'push': (0.0, 1.0, 0.15), 'g': 1.0, 'shrink': 0.0},
    'gust':  {'push': (1.0, 0.35, 0.0), 'g': 0.8, 'shrink': 0.0},
    'droop': {'push': (0.0, 0.0, -1.0), 'g': 0.5, 'shrink': 0.0},
    'curl':  {'push': None, 'g': 0.0, 'shrink': 0.07},
}
MASS = 0.08


# the blade's hold (cloth's pin group, a goal spring to the rest shape): 1 at the stem, then along the midrib
# HOLD['rib'] falling to HOLD['tip'] at the tip, and less towards the edges (|ls| 1) by HOLD['edge_free'];
# HOLD['stiffness'] is the spring's. A leaf is held by its midrib; a blade pinned at its stem alone hung like a rag
# (the first try)
HOLD = {'rib': 0.3, 'tip': 0.05, 'edge_free': 0.6, 'stiffness': 8.0}


def groups(ob):
    """the hold and the edges' shrink, from the blade's own lu and ls"""
    me = ob.data
    lu = [0.0] * len(me.vertices); me.attributes['lu'].data.foreach_get('value', lu)
    ls = [0.0] * len(me.vertices); me.attributes['ls'].data.foreach_get('value', ls)
    for name in ('pin', 'edge'):
        if name in ob.vertex_groups: ob.vertex_groups.remove(ob.vertex_groups[name])
    pin, edge = ob.vertex_groups.new(name='pin'), ob.vertex_groups.new(name='edge')
    for i, (u, s) in enumerate(zip(lu, ls)):
        a = min(1.0, abs(s))
        stem = max(0.0, min(1.0, (PIN_TO - u) / (PIN_TO * 0.5)))
        rib = HOLD['rib'] + (HOLD['tip'] - HOLD['rib']) * max(0.0, min(1.0, u))
        w = max(stem, rib * (1 - HOLD['edge_free'] * a))
        pin.add([i], w, 'REPLACE')
        e = a ** 2 * min(1.0, u / 0.3)
        if e > 0: edge.add([i], e, 'REPLACE')


# the blade's cloth: stiff along and across, and stiff to bend (a leaf, not a rag: at 0.6 every run crumpled it)
CLOTH = {'quality': 10, 'air': 3.0, 'tension': 80.0, 'shear': 40.0, 'bending': 5.0, 'damping': 5.0, 'bend_damping': 2.0}


def cloth(ob, run):
    md = ob.modifiers.new('cloth', 'CLOTH'); s = md.settings; C = CLOTH
    s.quality = C['quality']; s.mass = MASS; s.air_damping = C['air']
    s.tension_stiffness = s.compression_stiffness = C['tension']; s.shear_stiffness = C['shear']; s.bending_stiffness = C['bending']
    s.tension_damping = s.compression_damping = C['damping']; s.bending_damping = C['bend_damping']
    # the linear bending model: the angular one (Blender's default) does not keep the blade's curved rest shape, and a
    # run with no force moved the cupped round leaf by 0.17 of its length (the linear, by nothing)
    s.bending_model = 'LINEAR'
    s.vertex_group_mass = 'pin'; s.pin_stiffness = HOLD['stiffness']
    s.shrink_min = run['shrink']; s.vertex_group_shrink = 'edge' if run['shrink'] else ''
    md.collision_settings.use_collision = False; md.collision_settings.use_self_collision = False
    md.point_cache.frame_start = 1; md.point_cache.frame_end = FRAMES
    return md


def shape_keys(ob):
    """the blade's four keys from four runs; → the names in order"""
    sc = bpy.context.scene
    sc.frame_start, sc.frame_end = 1, FRAMES
    groups(ob)
    if ob.data.shape_keys is None: ob.shape_key_add(name='Basis', from_mix=False)
    for name in KEYS:
        run = RUN[name]
        md = cloth(ob, run)
        # the push as the scene's gravity, turned from the blade's frame into the world's; none for the curl (the cloth's
        # own gravity weight at 0 still let every blade fall: the first try)
        sc.use_gravity = run['push'] is not None
        if run['push']: sc.gravity = (ob.matrix_world.to_3x3() @ Vector(run['push'])).normalized() * 9.81 * run['g']
        for fr in range(1, FRAMES + 1): sc.frame_set(fr)
        bpy.context.view_layer.objects.active = ob
        for o in bpy.context.view_layer.objects: o.select_set(o is ob)
        bpy.ops.object.modifier_apply_as_shapekey(keep_modifier=False, modifier=md.name, report=False)
        ob.data.shape_keys.key_blocks[-1].name = name
        sc.frame_set(1)
    sc.use_gravity = True; sc.gravity = (0.0, 0.0, -9.81)
    for name in ('pin', 'edge'): ob.vertex_groups.remove(ob.vertex_groups[name])
    return KEYS
