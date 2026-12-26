# 47 · the far jungle, painted by Blender's renderer (#609 stage 1). Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/47-tiger/backdrop.py   (this part alone; leaves.py and forest.py first: their leaf kinds and bark)
#
# 47's camera stands still, so what is far away can be a picture. A scene of its own, `backdrop`, holds the far
# jungle: hundreds of plants (leaves.py's kinds, big and upright) and trunks scattered by geometry nodes from 8 to 30
# units behind the origin, real volumetric mist (thicker low down), and two moon shafts from spot lights through it.
# Cycles renders it from 47's camera at 2048x1152 with a field 1.25 times 47's, so the picture is wider than the
# frame and a slow drift never shows its edge; Blender's compositor gives it brush marks (the Kuwahara filter, the
# anisotropic kind), so it reads as paint and not as a photograph. It stays dark: black gaps are part of the look.
# The picture is saved to out/47-tiger/backdrop.png and packed into the .blend; the main scene shows it on a card
# (`backdrop_card`) just behind 47's deepest layer, sized to fill exactly the view it was rendered for.
# Left for later: the second, nearer picture with holes (only if one looks flat).
import bpy, math, os, sys, time
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import V, PAL, SEED, CAM, KIND, OUT_DIR, halfH, halfW, log, fresh_collection, link, node_group, material, run_alone, cycles, Nodes
from leaves import VARIANTS
from mathutils import Vector, Matrix

WIDE = 1.25            # the picture's field, a share of 47's (both ways)
PIC_W, PIC_H = 2048, 1152
BLACK_POINT = 0.001     # linear: a true-black floor only, about 3 sRGB levels (review 2: 0.016 zeroed 84 % of the
                        # picture and erased the mist and the shafts; the haze is cut where it starts instead)
CARD_GAIN = 0.22       # the picture's brightness on the card
CARD_Z = -6.0          # three's z of the card: behind 47's deepest layer (-5.0, its leaves to -5.04)
PNG = os.path.join(OUT_DIR, 'backdrop.png')


def far_scene():
    sc = bpy.data.scenes.get('backdrop')
    if sc: bpy.data.scenes.remove(sc)
    sc = bpy.data.scenes.new('backdrop')
    return sc


def scatter_tree(kinds_col):
    """points over the far floor, a plant of a random kind on each, upright with a lean, big; and trunks"""
    g = node_group('far_scatter')
    g.interface.new_socket('Geometry', in_out='OUTPUT', socket_type='NodeSocketGeometry')
    n = Nodes(g); gout = n.new('NodeGroupOutput')
    # the floor: three's x -30..30, z -8..-30 (Blender y 8..30), at the frame's lower edge there
    grid = n.new('GeometryNodeMeshGrid'); grid.inputs['Size X'].default_value = 60; grid.inputs['Size Y'].default_value = 22
    grid.inputs['Vertices X'].default_value = 60; grid.inputs['Vertices Y'].default_value = 22
    tr = n.new('GeometryNodeTransform'); tr.inputs['Translation'].default_value = (0, 19, -9.0)
    n.L(grid.outputs['Mesh'], tr.inputs['Geometry'])
    pts = n.new('GeometryNodeDistributePointsOnFaces', distribute_method='RANDOM')
    pts.inputs['Density'].default_value = 0.55; pts.inputs['Seed'].default_value = SEED + 20
    n.L(tr.outputs[0], pts.inputs['Mesh'])
    # each point lifted at random, so the plants climb the far wall of the frame
    lift = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR'); lift.inputs['Min'].default_value = (0, 0, 0)
    lift.inputs['Max'].default_value = (0, 0, 16.0); lift.inputs['Seed'].default_value = SEED + 21
    sp = n.new('GeometryNodeSetPosition'); n.L(pts.outputs['Points'], sp.inputs['Geometry']); n.L(lift.outputs['Value'], sp.inputs['Offset'])
    kinds = n.new('GeometryNodeCollectionInfo'); kinds.inputs['Separate Children'].default_value = True; kinds.inputs['Reset Children'].default_value = True
    kinds.inputs['Collection'].default_value = kinds_col
    inst = n.new('GeometryNodeInstanceOnPoints'); inst.inputs['Pick Instance'].default_value = True
    n.L(sp.outputs[0], inst.inputs['Points']); n.L(kinds.outputs[0], inst.inputs['Instance'])
    pick = n.new('FunctionNodeRandomValue', data_type='INT'); pick.inputs['Min'].default_value = 0; pick.inputs['Max'].default_value = len(KIND) * VARIANTS - 1
    pick.inputs['Seed'].default_value = SEED + 22; n.L(pick.outputs[0], inst.inputs['Instance Index'])
    rot = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR')
    rot.inputs['Min'].default_value = (-0.5, -1.3, -0.7); rot.inputs['Max'].default_value = (0.5, 1.3, 0.7); rot.inputs['Seed'].default_value = SEED + 23
    eul = n.new('FunctionNodeEulerToRotation'); n.L(rot.outputs['Value'], eul.inputs[0]); n.L(eul.outputs[0], inst.inputs['Rotation'])
    size = n.new('FunctionNodeRandomValue', data_type='FLOAT'); size.inputs['Min'].default_value = 2.0; size.inputs['Max'].default_value = 5.0
    size.inputs['Seed'].default_value = SEED + 24; n.L(size.outputs['Value'], inst.inputs['Scale'])
    real = n.new('GeometryNodeRealizeInstances'); n.L(inst.outputs[0], real.inputs[0])
    # trunks: tall tapering cylinders on a few of the floor's points
    tp = n.new('GeometryNodeDistributePointsOnFaces', distribute_method='RANDOM')
    tp.inputs['Density'].default_value = 0.018; tp.inputs['Seed'].default_value = SEED + 25; n.L(tr.outputs[0], tp.inputs['Mesh'])
    cone = n.new('GeometryNodeMeshCone'); cone.inputs['Vertices'].default_value = 12
    cone.inputs['Radius Bottom'].default_value = 0.7; cone.inputs['Radius Top'].default_value = 0.4; cone.inputs['Depth'].default_value = 34
    ctr = n.new('GeometryNodeTransform'); ctr.inputs['Translation'].default_value = (0, 0, 17); n.L(cone.outputs['Mesh'], ctr.inputs['Geometry'])
    tinst = n.new('GeometryNodeInstanceOnPoints'); n.L(tp.outputs['Points'], tinst.inputs['Points']); n.L(ctr.outputs[0], tinst.inputs['Instance'])
    tsz = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR'); tsz.inputs['Min'].default_value = (0.5, 0.5, 0.8); tsz.inputs['Max'].default_value = (1.6, 1.6, 1.0)
    tsz.inputs['Seed'].default_value = SEED + 26; n.L(tsz.outputs['Value'], tinst.inputs['Scale'])
    tlean = n.new('FunctionNodeRandomValue', data_type='FLOAT_VECTOR'); tlean.inputs['Min'].default_value = (-0.08, -0.08, 0); tlean.inputs['Max'].default_value = (0.08, 0.08, 0)
    tlean.inputs['Seed'].default_value = SEED + 27; te = n.new('FunctionNodeEulerToRotation'); n.L(tlean.outputs['Value'], te.inputs[0]); n.L(te.outputs[0], tinst.inputs['Rotation'])
    treal = n.new('GeometryNodeRealizeInstances'); n.L(tinst.outputs[0], treal.inputs[0])
    # forest.py's bark with no glow of its own: far off, only the moon and the shafts light it (review 3)
    from forest import dark_paint
    tm = n.new('GeometryNodeSetMaterial'); tm.inputs['Material'].default_value = dark_paint('far_bark', (0.014, 0.016, 0.012, 1.0), glow=0.0)
    n.L(treal.outputs[0], tm.inputs['Geometry'])
    j = n.new('GeometryNodeJoinGeometry'); n.L(real.outputs[0], j.inputs[0]); n.L(tm.outputs[0], j.inputs[0])
    n.L(j.outputs[0], gout.inputs[0])
    return g


def mist_paint():
    """the mist: a volume, thicker low down, broken by noise, faintly green"""
    m = material('far_mist'); n = Nodes(m.node_tree)
    out = n.new('ShaderNodeOutputMaterial')
    tc = n.new('ShaderNodeTexCoord'); x, y, z = n.xyz(tc.outputs['Generated'])
    noise = n.new('ShaderNodeTexNoise', noise_dimensions='3D'); noise.inputs['Scale'].default_value = 3.0; noise.inputs['Detail'].default_value = 3.0
    n.L(tc.outputs['Generated'], noise.inputs['Vector'])
    dens = n.op('MULTIPLY', n.op('MULTIPLY', n.maprange(z, 0.7, 0.05, 0.15, 1.0), n.maprange(noise.outputs['Fac'], 0.35, 0.7, 0.2, 1.0)), 0.16)
    vol = n.new('ShaderNodeVolumePrincipled'); vol.inputs['Color'].default_value = (0.55, 0.75, 0.7, 1)
    n.L(dens, vol.inputs['Density']); vol.inputs['Anisotropy'].default_value = 0.4
    n.L(vol.outputs[0], out.inputs['Volume'])
    return m


def compositor(sc):
    """Kuwahara brush marks over the render"""
    tree = node_group('far_paint', 'CompositorNodeTree')
    tree.interface.new_socket('Image', in_out='OUTPUT', socket_type='NodeSocketColor')
    rl = tree.nodes.new('CompositorNodeRLayers'); rl.scene = sc
    # a true-black floor first (BLACK_POINT), a few levels only: the haze itself is cut at its sources (run's lights and
    # the plants' glow), so the mist and the shafts stay
    cv = tree.nodes.new('CompositorNodeCurveRGB')
    cv.inputs['Black Level'].default_value = (BLACK_POINT, BLACK_POINT, BLACK_POINT, 1.0)
    kw = tree.nodes.new('CompositorNodeKuwahara')
    kw.inputs['Size'].default_value = 7
    kw.inputs['Type'].default_value = 'Anisotropic'
    out = tree.nodes.new('NodeGroupOutput')
    tree.links.new(rl.outputs['Image'], cv.inputs['Image']); tree.links.new(cv.outputs[0], kw.inputs['Image']); tree.links.new(kw.outputs[0], out.inputs[0])
    sc.compositing_node_group = tree
    sc.render.use_compositing = True


def render_far(sc):
    cycles(sc, 96, PIC_W, PIC_H)
    sc.render.dither_intensity = 0.0   # no noise added to the black
    sc.cycles.volume_step_rate = 4.0; sc.cycles.max_bounces = 8
    sc.view_settings.view_transform = 'Standard'; sc.view_settings.look = 'None'
    sc.render.image_settings.file_format = 'PNG'
    sc.render.filepath = PNG
    t = time.time()
    bpy.ops.render.render(write_still=True, scene=sc.name)
    log(f'backdrop rendered in {time.time() - t:.1f} s: {os.path.relpath(PNG)}')


def card(png):
    """the picture on a card in the main scene, just behind 47's deepest layer, filling the view it was rendered for"""
    col = fresh_collection('backdrop_card')
    img = bpy.data.images.get('backdrop.png')
    if img: bpy.data.images.remove(img)
    img = bpy.data.images.load(png); img.pack()
    m = material('backdrop_paint'); n = Nodes(m.node_tree)
    out = n.new('ShaderNodeOutputMaterial'); tex = n.new('ShaderNodeTexImage'); tex.image = img; tex.extension = 'EXTEND'
    # dimmed on the card (round 3: at full strength it filled every gap, 0.1 % of the frame at luma <= 8 where the brief
    # asks for 6.6 % or more)
    em = n.new('ShaderNodeEmission'); n.L(tex.outputs['Color'], em.inputs['Color']); em.inputs['Strength'].default_value = CARD_GAIN
    n.L(em.outputs[0], out.inputs['Surface'])
    bpy.ops.mesh.primitive_plane_add(size=1)
    ob = bpy.context.active_object; ob.name = 'backdrop_card'
    for c in ob.users_collection: c.objects.unlink(ob)
    col.objects.link(ob)
    ob.data.materials.append(m)
    ob.visible_shadow = False
    ob.matrix_world = Matrix.Translation(V(0, 0, CARD_Z)) @ Matrix.Rotation(math.radians(90), 4, 'X') @ Matrix.Diagonal((2 * halfW(CARD_Z) * WIDE, 2 * halfH(CARD_Z) * WIDE, 1, 1))
    return ob


def run():
    sc = far_scene()
    col = bpy.data.collections.new('far'); sc.collection.children.link(col)
    world = bpy.data.worlds.get('far_night') or bpy.data.worlds.new('far_night'); sc.world = world
    nt = world.node_tree; nt.nodes.clear()
    bg = nt.nodes.new('ShaderNodeBackground'); bg.inputs['Color'].default_value = (0, 0, 0, 1); bg.inputs['Strength'].default_value = 0.0
    wo = nt.nodes.new('ShaderNodeOutputWorld'); nt.links.new(bg.outputs[0], wo.inputs[0])
    # the plants: their colour rides in the object colour (leaves.py's leaf_paint): mid tone, green, their own glow
    # off (0.13 before review 2, 0.04 before review 3: in the gaps of the near leaves it was the floor of the drop and the look,
    # luma 3.7), so the moon's edges and the shafts light them
    me = bpy.data.meshes.new('far_plants'); plants = link(bpy.data.objects.new('far_plants', me), col)
    md = plants.modifiers.new('scatter', 'NODES'); md.node_group = scatter_tree(bpy.data.collections['leaf_kinds'])
    plants.color = (0.35, 0.0, 0.0, 0.75)
    # the mist: a box over the far floor
    mist_me = bpy.data.meshes.new('far_mist'); mist = link(bpy.data.objects.new('far_mist', mist_me), col)
    import bmesh
    bm = bmesh.new(); bmesh.ops.create_cube(bm, size=1.0); bm.to_mesh(mist_me); bm.free()
    mist.matrix_world = Matrix.Translation(Vector((0, 19, 0))) @ Matrix.Diagonal((70, 24, 20, 1))
    mist_me.materials.append(mist_paint())
    # the moon: one cool sun from above for the plants' edges (0.6 before review 3: their edges left the drop's gaps at
    # luma 1), and two shafts (spots) through the mist, six times as bright as before review 2, now that the mist is
    # dark everywhere else; shaft_b stands in front of the far plants (it was hidden behind them at y 22, review 3) and
    # falls where it did on screen
    for name, kind, loc, energy, spot in (('far_moon', 'SUN', (0, 10, 30), 0.3, None),
                                           ('shaft_a', 'SPOT', (-6, 16, 22), 240000, math.radians(9)),
                                           ('shaft_b', 'SPOT', (4.4, 10, 24), 180000, math.radians(7))):
        d = bpy.data.lights.new(name, kind); d.color = PAL['moon'][:3]; d.energy = energy
        if spot: d.spot_size = spot; d.spot_blend = 0.4; d.shadow_soft_size = 0.5
        else: d.angle = math.radians(3)
        o = link(bpy.data.objects.new(name, d), col); o.location = loc
        # the sun lights the plants' edges only: lighting the whole mist box is what lifted every gap (review 2), so the
        # mist glows only where a shaft crosses it
        if not spot: o.visible_volume_scatter = False
        aim = Vector((loc[0] * 0.8, loc[1], -6)) if spot else Vector((0.15, 9.65, 29))
        o.rotation_euler = (aim - Vector(loc)).to_track_quat('-Z', 'Y').to_euler()
    cam = bpy.data.objects.new('far_cam', bpy.data.cameras.new('far_cam')); col.objects.link(cam)
    cam.data.sensor_fit = 'VERTICAL'; cam.data.angle = 2 * math.atan(WIDE * math.tan(math.radians(CAM['FOV'] / 2)))
    cam.data.clip_end = 200; cam.location = V(0, 0, CAM['Z']); cam.rotation_euler = (math.radians(90), 0, 0)
    sc.camera = cam
    compositor(sc)
    os.makedirs(OUT_DIR, exist_ok=True)
    render_far(sc)
    card(PNG)


if __name__ == '__main__':
    run_alone(run)
