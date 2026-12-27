# 47 · the jungle's export (#609 stage 2c): the still parts in one glTF binary, and the backdrop's picture.
# Made with Blender 5.3.1, headless (jungle_model.py first):
#   blender --background --factory-startup --python tools/blender/47-tiger/jungle_export.py
#
# Writes into out/47-tiger/model/ (off main until stage 4, as the tiger's and the leaves'):
#   jungle.glb    six nodes where stage 1 put them, in glTF's axes (three's): jungle_trunk_0..2, jungle_vines,
#                 jungle_ground (one material `forest`, its colour and normal maps) and jungle_owl (material
#                 `watcher`, colour and emission maps; morph targets blink_half, blink, look_l, look_r with their
#                 normals); tangents on every mesh whose material has a normal map
#   backdrop.jpg  backdrop.py's Cycles picture (packed in the .blend) as a JPEG, 2048x1152
#   jungle.json   the scripts' hashes, Blender's version, export.py's glb_stats of jungle.glb (each material's and each
#                 mesh's reads), each node's triangles, `lids` (the two lid keys, the rule that drives them and
#                 jungle_model.lid_curve's measure of how open the eye shows from open to shut),
#                 and `backdrop`: the picture's file, bytes and size, and the card it is drawn on (its centre's z in
#                 three, its width and height, and the gain, backdrop.py's CARD_GAIN: three draws it unlit at that)
import bpy, hashlib, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, log, run_alone, halfW, halfH
from export import glb_stats, image_size
from leaf_export import node_triangles
from jungle_model import MODEL
import backdrop

PARTS = ['common.py', 'forest.py', 'watchers.py', 'backdrop.py', 'jungle_model.py', 'jungle_export.py', 'export.py', 'leaf_export.py']
NODES = ['jungle_trunk_0', 'jungle_trunk_1', 'jungle_trunk_2', 'jungle_vines', 'jungle_ground', 'jungle_owl']
BACK_QUALITY = 90


def backdrop_jpg(path):
    """the packed picture, written as a JPEG (a copy: the .blend keeps its PNG)"""
    src = bpy.data.images['backdrop.png']
    im = src.copy(); im.name = 'backdrop_jpg'
    im.filepath_raw = path; im.file_format = 'JPEG'
    sc = bpy.context.scene; s = sc.render.image_settings; v = sc.view_settings
    # the Standard view, no look, no exposure: an sRGB picture written as it is (the factory AgX would change it)
    keep = (v.view_transform, v.look, v.exposure, v.gamma)
    fmt = (s.file_format, s.quality)   # put back after: the .blend is saved, and its renders are PNGs
    v.view_transform = 'Standard'; v.look = 'None'; v.exposure = 0.0; v.gamma = 1.0
    s.file_format = 'JPEG'; s.quality = BACK_QUALITY; s.color_management = 'FOLLOW_SCENE'
    im.save_render(path, scene=sc)
    v.view_transform, v.look, v.exposure, v.gamma = keep
    s.file_format, s.quality = fmt
    bpy.data.images.remove(im)


def run():
    obs = [bpy.data.objects[n] for n in NODES]
    bpy.ops.object.select_all(action='DESELECT')
    for o in obs:
        o.hide_viewport = False; o.hide_set(False); o.select_set(True)
        if o.data.shape_keys:
            for k in o.data.shape_keys.key_blocks: k.value = 0.0
    bpy.context.view_layer.objects.active = obs[0]
    os.makedirs(MODEL, exist_ok=True)
    glb = os.path.join(MODEL, 'jungle.glb')
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=False, export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=True,
                              export_attributes=False, export_morph=True, export_morph_normal=True,
                              export_morph_tangent=False, export_skins=False)
    st = glb_stats(glb)
    # every mesh whose material has a normal map carries its tangents (the exporter drops them silently when an n-gon
    # is left: 2a's review 1), checked a mesh at a time (review 1 of 2c: the union of all could hide one without)
    normal = {d['name'] for d in st['materialDetail'] if d['normalMap']}
    bare = [m['name'] for m in st['meshDetail'] if normal & set(m['materials']) and 'TANGENT' not in m['attributes']]
    if bare: raise RuntimeError(f'jungle.glb: no tangents on {bare}')
    jpg = os.path.join(MODEL, 'backdrop.jpg')
    backdrop_jpg(jpg)
    raw = open(jpg, 'rb').read()
    z = backdrop.CARD_Z
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/47-tiger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string,
            **st, 'nodeTriangles': node_triangles(glb),
            'lids': {'keys': ['blink_half', 'blink'], 'rule': 'jungle_model.lid_weights', 'curve': json.loads(bpy.data.objects['jungle_owl']['lid_curve'])},
            'backdrop': {'file': 'backdrop.jpg', 'bytes': len(raw), 'size': image_size(raw),
                         'card': {'z': z, 'width': 2 * halfW(z) * backdrop.WIDE, 'height': 2 * halfH(z) * backdrop.WIDE,
                                  'gain': backdrop.CARD_GAIN}}}
    with open(os.path.join(MODEL, 'jungle.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True); f.write('\n')
    log('JUNGLE', json.dumps({k: meta[k] for k in ('bytes', 'byteParts', 'triangles', 'nodeTriangles', 'materials', 'shapeKeys', 'textures', 'backdrop')}))


if __name__ == '__main__':
    run_alone(run)
