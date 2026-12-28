# 47 · the leaves' export (#609 stage 2b): one glTF binary of the six kinds, two sizes each, with their shape keys.
# Made with Blender 5.3.1, headless (leaf_model.py first):
#   blender --background --factory-startup --python tools/blender/47-tiger/leaf_export.py
#
# Writes out/47-tiger/model/leaves.glb and leaves.json (off main until stage 4, as the tiger's). Twelve nodes a variant
# (stage 4, #656: three; leaf_model.node_name), leaf_<kind> and leaf_<kind>_light (and _v1, _v2 after them), each at the origin in the leaf's own units (stem at 0, 1 long up +y in glTF, its
# front facing +z, the room's side); one material `leaf` and one texture, the sheet; four morph targets per mesh
# (push, gust, droop, curl) with their normals; the vertex attribute _STEM (0 at the stem, 1 at the tip). leaves.json:
# the scripts' hashes, Blender's version and export.py's glb_stats of the file, plus each node's triangles and the
# sheet's layout for stage 4 (`sheet`: where the green fronts are in glTF's UVs, and the russet and underside offsets).
import bpy, hashlib, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, KIND, log, run_alone
from leaf_model import MODEL, SHEET, FRONTS, node_name
import leaves
from export import glb_stats

PARTS = ['common.py', 'leaves.py', 'leaf_sim.py', 'leaf_model.py', 'leaf_export.py', 'export.py']


def node_triangles(path):
    data = open(path, 'rb').read()
    gj = json.loads(data[20:20 + struct.unpack_from('<I', data, 12)[0]])
    acc = gj['accessors']
    return {n['name']: sum(acc[p['indices']]['count'] // 3 for p in gj['meshes'][n['mesh']]['primitives'])
            for n in gj['nodes'] if 'mesh' in n}


def run():
    obs = [bpy.data.objects[node_name(k, v, light)] for k in KIND for v in range(leaves.VARIANTS) for light in (False, True)]
    keep = {o.name: o.location.copy() for o in obs}
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.location = (0, 0, 0); o.hide_viewport = False; o.hide_set(False); o.select_set(True)
        for k in o.data.shape_keys.key_blocks: k.value = 0.0
    bpy.context.view_layer.objects.active = obs[0]
    os.makedirs(MODEL, exist_ok=True)
    glb = os.path.join(MODEL, 'leaves.glb')
    # no tangents (review 1 of #691 asked): three draws leaf_nrm from the screen's derivatives without them; with them
    # the leaves' file is 319,160 bytes bigger quantized and the scene 237,979 bytes over its 12 MB (scene_size.mjs)
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=False,
                              export_attributes=True, export_morph=True, export_morph_normal=True,
                              export_morph_tangent=False, export_skins=False)
    for o in obs: o.location = keep[o.name]
    st = glb_stats(glb)
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/47-tiger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string,
            **st, 'nodeTriangles': node_triangles(glb),
            # the sheet in glTF's UVs (v down from the image's top: v' = 1 - v): where the green fronts are, and how a
            # leaf reads its russet copy (v' - 0.5) and its underside (u + 0.5); leaf_turntable.mjs checks the file
            # stage 4 (#656): the variants a kind has (the scene picks one by the leaf's seed: leaves.py's seed % variants)
            # and the moon let through a leaf (leaf_paint's translucency; glTF's transmission is not that, so the scene
            # adds it in the leaves' shader)
            'variants': leaves.VARIANTS, 'translucency': leaves.TRANSLUCENCY,
            # (the fronts' v: the whole height with FRONTS 'half', no russet copy; the bottom half's with 'quarter')
            'sheet': {'fronts': {'u': [0.0, SHEET['under_du']], 'v': [0.0 if FRONTS == 'half' else 1.0 - SHEET['russet_dv'], 1.0]},
                      'russetDv': -SHEET['russet_dv'] if SHEET['russet_dv'] else 0.0, 'undersideDu': SHEET['under_du']}}   # 0.0, never -0.0
    with open(os.path.join(MODEL, 'leaves.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True); f.write('\n')
    log('LEAVES', json.dumps({k: meta[k] for k in ('bytes', 'byteParts', 'triangles', 'attributes', 'shapeKeys', 'textures')}))


if __name__ == '__main__':
    run_alone(run)
