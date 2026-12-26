# 44 · the export (#609 stages 1 and 2): experiments/assets/44/badger.glb and badger.json beside it.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/export.py      (this part alone)
#
# The file's root `badger_rider` goes under 44's node `roll`, at build size (44 scales it by RIDER_SCALE). Its
# children: `rocket` (rigid, four materials, not skinned) and the armature `badger_rig` (24 joints; the head bone's
# joint is the head's place) with `badger` skinned to it (materials `fur` and `parts`, the eyes, teeth and claws; four
# bones a vertex; the shape keys as morph targets). The controls (the seat, the IK targets and poles) are not written:
# the actions are sampled every frame onto the deforming bones (the IK and the pin baked in), one glTF animation per
# action, bones and morph weights together, 1 s a beat.
# Three textures: colour and normal map as JPEG, the packed occlusion/roughness/metal as PNG (no chroma bleed); tangents are written so three
# reads the normal map in the same space Blender baked it in. No compression add-on (Draco, KTX): each would need a
# decoder vendored.
# badger.json: the scripts' hashes, Blender's version, the file's size and counts, its nodes, materials, textures,
# bones, shape keys and actions (each action's length in beats); qa/runner/test/badger44-glb.test.mjs checks it
# against the file. Blender's output is not promised byte-identical between versions: nothing hashes the .glb.
import bpy, hashlib, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, ASSET, log, run_alone
import actions

PARTS = ['common.py', 'body.py', 'rocket.py', 'surfaces.py', 'rig.py', 'actions.py', 'export.py', 'build.py']


def glb_stats(path):
    data = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    gj = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen + 8
    acc = gj['accessors']
    prims = [p for m in gj['meshes'] for p in m['primitives']]
    nodes = gj['nodes']

    def tree(i):
        n = nodes[i]
        return {nodes[c]['name']: tree(c) for c in n.get('children', [])}
    texs = []
    for im in gj.get('images', []):
        bv = gj['bufferViews'][im['bufferView']]
        b = data[bin_off + bv.get('byteOffset', 0): bin_off + bv.get('byteOffset', 0) + bv['byteLength']]
        texs.append({'mime': im['mimeType'], 'bytes': len(b), 'size': image_size(b)})
    morphs = sorted({n for m in gj['meshes'] for n in m.get('extras', {}).get('targetNames', [])})
    # where the bytes go (review 1: the PR's figures must come from a script): each buffer view counted once, in the
    # first of these it serves: the images, the animations, the skin, the morph targets, the rest of the meshes; and
    # the JSON chunk
    def acc_views(i):
        a = acc[i]; out = [a['bufferView']] if 'bufferView' in a else []
        if 'sparse' in a: out += [a['sparse']['indices']['bufferView'], a['sparse']['values']['bufferView']]
        return out
    groups = {
        'images': [im['bufferView'] for im in gj.get('images', [])],
        'animations': [v for an in gj.get('animations', []) for sp in an['samplers'] for i in (sp['input'], sp['output']) for v in acc_views(i)],
        'skin': [v for p in prims for k in ('JOINTS_0', 'WEIGHTS_0') if k in p['attributes'] for v in acc_views(p['attributes'][k])]
                + [v for sk in gj.get('skins', []) if 'inverseBindMatrices' in sk for v in acc_views(sk['inverseBindMatrices'])],
        'morphTargets': [v for p in prims for t in p.get('targets', []) for i in t.values() for v in acc_views(i)],
        'meshes': [v for p in prims for i in list(p['attributes'].values()) + [p['indices']] for v in acc_views(i)],
    }
    seen, parts = set(), {'json': jlen}
    for g, vs in groups.items():
        mine = {v for v in vs if v not in seen}; seen |= mine
        parts[g] = sum(gj['bufferViews'][v]['byteLength'] for v in mine)
    return {'bytes': len(data), 'vertices': sum(acc[p['attributes']['POSITION']]['count'] for p in prims),
            'triangles': sum(acc[p['indices']]['count'] // 3 for p in prims), 'meshes': len(gj['meshes']),
            'nodes': {nodes[i]['name']: tree(i) for i in gj['scenes'][gj.get('scene', 0)]['nodes']},
            'materials': sorted(m['name'] for m in gj.get('materials', [])), 'textures': texs,
            'shapeKeys': morphs, 'bones': sorted(nodes[j]['name'] for s in gj.get('skins', []) for j in s['joints']),
            'animations': len(gj.get('animations', [])),
            'byteParts': parts,
            # the user's exception to "nothing on the badger glows" (26 Dec, "faint glow"): the band (through the
            # colour map, in `fur`) and the hull, as faint as the code-built rider's; nothing else
            'glow': {'why': "the user's exception (26 Dec): the band and the hull glow as faintly as the code-built rider's",
                     'materials': {m['name']: {'emissiveFactor': [round(v, 4) for v in m['emissiveFactor']],
                                               'emissiveTexture': emissive_map(gj, m)}
                                   for m in gj.get('materials', []) if any(v > 0 for v in m.get('emissiveFactor', []))}}}


def emissive_map(gj, m):
    """which image a material's glow goes through: 'colour' only when it is that material's own colour map"""
    if 'emissiveTexture' not in m: return None
    src = lambda t: gj['textures'][t['index']]['source']
    base = m.get('pbrMetallicRoughness', {}).get('baseColorTexture')
    return 'colour' if base and src(m['emissiveTexture']) == src(base) else f"image {src(m['emissiveTexture'])}"


def image_size(b):
    if b[:8] == b'\x89PNG\r\n\x1a\n':
        return list(struct.unpack('>II', b[16:24]))
    i = 2
    while i < len(b):
        if b[i] != 0xFF:
            i += 1
            continue
        mk = b[i + 1]
        if mk in (0xC0, 0xC1, 0xC2):
            h, w = struct.unpack('>HH', b[i + 5:i + 9])
            return [w, h]
        i += 2 + struct.unpack('>H', b[i + 2:i + 4])[0]
    return None


def run():
    root = bpy.data.objects.get('badger_rider')
    if root is None:
        root = bpy.data.objects.new('badger_rider', None)
        bpy.context.scene.collection.objects.link(root)
    root.location = (0, 0, 0); root.rotation_euler = (0, 0, 0); root.scale = (1, 1, 1)
    rig, ob = bpy.data.objects['badger_rig'], bpy.data.objects['badger']
    for o in (bpy.data.objects['rocket'], rig):
        o.parent = root; o.matrix_parent_inverse.identity()
    kids = [bpy.data.objects['rocket'], rig, ob]
    actions.rest(rig, ob.data.shape_keys)
    bpy.context.view_layer.update()
    os.makedirs(ASSET, exist_ok=True)
    glb = os.path.join(ASSET, 'badger.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for o in [root] + kids:
        o.hide_viewport = False; o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=True, export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                              export_frame_step=1, export_anim_slide_to_zero=True, export_optimize_animation_size=True,
                              export_def_bones=True, export_morph_animation=True, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=True,
                              export_attributes=False, export_morph=True, export_morph_normal=False, export_morph_tangent=False,
                              export_skins=True)
    st = glb_stats(glb)
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/44-badger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string,
            **st, 'actions': {n: {'beats': b, 'loop': loop} for n, (b, loop, _) in actions.ACTIONS.items()}}
    with open(os.path.join(ASSET, 'badger.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write('\n')
    log('BADGER', json.dumps({k: meta[k] for k in ('bytes', 'vertices', 'triangles', 'textures', 'shapeKeys')}))


if __name__ == '__main__':
    run_alone(run)
