# 44 · the export (#609 stage 1): experiments/assets/44/badger.glb and badger.json beside it.
# Made with Blender 5.3.1, headless:
#   blender --background --factory-startup --python tools/blender/44-badger/export.py      (this part alone)
#
# The file's root `badger_rider` goes under 44's node `roll`, at build size (44 scales it by RIDER_SCALE). Its
# children: `rocket` (rigid, four materials), `badger` (materials `fur` and `parts`, the eyes, teeth and claws; the shape keys as morph targets) and the
# empty `head` (HEAD_AT; the head bone in stage 2). No animation yet (stage 2), no armature yet (stage 2).
# Three textures: colour and normal map as JPEG, the packed occlusion/roughness/metal as PNG (no chroma bleed); tangents are written so three
# reads the normal map in the same space Blender baked it in. No compression add-on (Draco, KTX): each would need a
# decoder vendored.
# badger.json: the scripts' hashes, Blender's version, the file's size and counts, its nodes, materials, textures,
# bones, shape keys and actions (each action's length in beats); qa/runner/test/badger44-glb.test.mjs checks it
# against the file. Blender's output is not promised byte-identical between versions: nothing hashes the .glb.
import bpy, hashlib, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, ASSET, log, run_alone

PARTS = ['common.py', 'body.py', 'rocket.py', 'surfaces.py', 'export.py', 'build.py']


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
    return {'bytes': len(data), 'vertices': sum(acc[p['attributes']['POSITION']]['count'] for p in prims),
            'triangles': sum(acc[p['indices']]['count'] // 3 for p in prims), 'meshes': len(gj['meshes']),
            'nodes': {nodes[i]['name']: tree(i) for i in gj['scenes'][gj.get('scene', 0)]['nodes']},
            'materials': sorted(m['name'] for m in gj.get('materials', [])), 'textures': texs,
            'shapeKeys': morphs, 'bones': sorted(nodes[j]['name'] for s in gj.get('skins', []) for j in s['joints']),
            'animations': len(gj.get('animations', [])),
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
    kids = [bpy.data.objects[n] for n in ('rocket', 'badger', 'head')]
    for o in kids:
        o.parent = root; o.matrix_parent_inverse.identity()
    bpy.context.view_layer.update()
    os.makedirs(ASSET, exist_ok=True)
    glb = os.path.join(ASSET, 'badger.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for o in [root] + kids:
        o.hide_viewport = False; o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = root
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=True,
                              export_attributes=False, export_morph=True, export_morph_normal=False, export_morph_tangent=False,
                              export_skins=False)
    st = glb_stats(glb)
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/44-badger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string,
            **st, 'actions': {}}
    with open(os.path.join(ASSET, 'badger.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write('\n')
    log('BADGER', json.dumps({k: meta[k] for k in ('bytes', 'vertices', 'triangles', 'textures', 'shapeKeys')}))


if __name__ == '__main__':
    run_alone(run)
