# 47 · the export (#609 stage 2a): the tiger as a glTF binary, and a json of what is in it. Made with Blender 5.3.1:
#   blender --background --factory-startup --python tools/blender/47-tiger/export.py    (model.py first)
#
# Writes out/47-tiger/model/tiger.glb and tiger.json (never committed: the brief keeps the files of stages 2 and 3 on a
# side branch, as the stills; main gets them once, with stage 4, in experiments/assets/47/). The file holds one node,
# `tiger` (model.py's light copy, in the tiger's units, y up as glTF wants: x ahead, its paws on y = 0), one material
# `tiger` (base colour and emission from the colour map, the emission at 0.78, roughness 0.75, the normal map), two
# JPEG textures, tangents (so three reads the normal map in the space Blender baked it in). No rig, no shape keys and
# no animation yet (stage 3). No compression add-on (Draco, KTX): each would need a decoder vendored.
# tiger.json: the scripts' hashes, Blender's version, the file's size and counts, its node, material, textures and
# where the bytes go; tools/blender/47-tiger/turntable.mjs reads the same file in three.js and checks it against
# this, and the budget (the brief's Budgets, as proposed on #609). Blender's output is not promised byte-identical
# between versions: nothing hashes the .glb.
import bpy, hashlib, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, log, run_alone
from model import MODEL

PARTS = ['common.py', 'tiger.py', 'stripes.py', 'model.py', 'export.py']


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


def glb_stats(path):
    """the file's own numbers, read from its bytes (the badger's export.py, cut to what a still mesh has)"""
    data = open(path, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    gj = json.loads(data[20:20 + jlen])
    bin_off = 20 + jlen + 8
    acc = gj['accessors']
    prims = [p for m in gj['meshes'] for p in m['primitives']]
    texs = []
    for im in gj.get('images', []):
        bv = gj['bufferViews'][im['bufferView']]
        b = data[bin_off + bv.get('byteOffset', 0): bin_off + bv.get('byteOffset', 0) + bv['byteLength']]
        texs.append({'name': im.get('name'), 'mime': im['mimeType'], 'bytes': len(b), 'size': image_size(b)})
    images = sum(t['bytes'] for t in texs)
    mats = gj.get('materials', [])
    # each material's own reads, and each mesh's attributes and materials (review 1 of 2c: the first material alone hid
    # the second's); the file-wide doubleSided is true if any material is, emissiveFactor and emissiveStrength only for
    # a file of one material (the tiger's, the leaves')
    detail = [{'name': x['name'], 'doubleSided': x.get('doubleSided', False),
               'emissiveFactor': [round(v, 4) for v in x.get('emissiveFactor', [0, 0, 0])],
               'emissiveStrength': x.get('extensions', {}).get('KHR_materials_emissive_strength', {}).get('emissiveStrength', 1.0),
               'normalMap': 'normalTexture' in x} for x in mats]
    per_mesh = [{'name': mm.get('name'), 'attributes': sorted({k for p in mm['primitives'] for k in p['attributes']}),
                 'materials': sorted({mats[p['material']]['name'] for p in mm['primitives'] if 'material' in p})} for mm in gj['meshes']]
    one = {'emissiveFactor': detail[0]['emissiveFactor'], 'emissiveStrength': detail[0]['emissiveStrength']} if len(detail) == 1 else {}
    return {'bytes': len(data), 'byteParts': {'json': jlen, 'images': images, 'meshes': len(data) - jlen - images - 28},
            'vertices': sum(acc[p['attributes']['POSITION']]['count'] for p in prims),
            'triangles': sum(acc[p['indices']]['count'] // 3 for p in prims), 'meshes': len(gj['meshes']),
            'attributes': sorted({k for p in prims for k in p['attributes']}),
            'nodes': [n['name'] for n in gj['nodes']], 'materials': [x['name'] for x in gj.get('materials', [])],
            'textures': texs, 'doubleSided': any(d['doubleSided'] for d in detail), **one,
            'materialDetail': detail, 'meshDetail': per_mesh,
            'bones': len(gj.get('skins', [{}])[0].get('joints', [])) if gj.get('skins') else 0,
            'shapeKeys': sorted({n for mm in gj['meshes'] for n in mm.get('extras', {}).get('targetNames', [])}),
            'animations': len(gj.get('animations', []))}


def run():
    ob = bpy.data.objects['tiger']
    os.makedirs(MODEL, exist_ok=True)
    glb = os.path.join(MODEL, 'tiger.glb')
    bpy.ops.object.select_all(action='DESELECT')
    ob.hide_viewport = False; ob.hide_set(False); ob.select_set(True); bpy.context.view_layer.objects.active = ob
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=True,
                              export_attributes=False, export_morph=False, export_skins=False)
    st = glb_stats(glb)
    if 'TANGENT' not in st['attributes']:   # the exporter drops them silently when an n-gon is left (review 1)
        raise RuntimeError(f'tiger.glb has no tangents: {st["attributes"]}')
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/47-tiger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string, **st}
    with open(os.path.join(MODEL, 'tiger.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write('\n')
    log('TIGER', json.dumps({k: meta[k] for k in ('bytes', 'vertices', 'triangles', 'textures', 'emissiveFactor', 'emissiveStrength')}))


if __name__ == '__main__':
    run_alone(run)
