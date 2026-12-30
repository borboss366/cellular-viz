# 47 · the export (#609 stages 2a and 3): the tiger as a glTF binary, and a json of what is in it. Made with Blender
# 5.3.1:
#   blender --background --factory-startup --python tools/blender/47-tiger/export.py    (model.py, rig.py, actions.py first)
#
# Writes out/47-tiger/model/tiger.glb and tiger.json (never committed: the brief keeps the files of stages 2 and 3 on a
# side branch, as the stills; main gets them once, with stage 4, in experiments/assets/47/). The file holds the mesh
# `tiger` (model.py's light copy, cut for the mouth by rig.py, in the tiger's units, y up as glTF wants: x ahead, its
# paws on y = 0) skinned to `tiger_rig`'s 30 deforming bones (no controls), its five face keys, and actions.py's nine
# actions, one animation each, sampled at 24 frames a beat (1 s a beat in the file). Four materials: `tiger` (base
# colour and emission from the colour map, the emission at 0.78, roughness 0.75, the normal map) and the mouth's
# flat `tiger_cavity`, `tiger_tongue`, `tiger_teeth`, all single-sided; two JPEG textures, tangents (so three reads the
# normal map in the space Blender baked it in). After Blender's exporter, own_channels() keeps in each animation only
# its own bones (and the face keys' weights only where the action has them), sets each channel's first sample to its
# last, checks that an action that is not a loop ends at rest, and packs the binary again (the sparse shape keys'
# views kept). No compression add-on (Draco, KTX): each would need a decoder vendored.
# tiger.json: the scripts' hashes, Blender's version, the file's size and counts, its nodes, materials, textures,
# actions (beats, loop, proposal, bones) and where the bytes go; tools/blender/47-tiger/turntable.mjs reads the same file in three.js and checks it against
# this, and the budget (the brief's Budgets, as proposed on #609). Blender's output is not promised byte-identical
# between versions: nothing hashes the .glb.
import bpy, hashlib, json, os, struct, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from common import HERE, log, run_alone
from model import MODEL

PARTS = ['common.py', 'tiger.py', 'stripes.py', 'model.py', 'rig.py', 'actions.py', 'export.py']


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
               'normalMap': 'normalTexture' in x,
               # the finish (#682, #666): an emission map and the wet coat, named only where a material has them
               **({'emissiveMap': True} if 'emissiveTexture' in x else {}),
               **({'clearcoat': {k: round(x['extensions']['KHR_materials_clearcoat'].get(k, 0.0), 4) for k in ('clearcoatFactor', 'clearcoatRoughnessFactor')}}
                  if 'KHR_materials_clearcoat' in x.get('extensions', {}) else {})} for x in mats]
    per_mesh = [{'name': mm.get('name'), 'attributes': sorted({k for p in mm['primitives'] for k in p['attributes']}),
                 'materials': sorted({mats[p['material']]['name'] for p in mm['primitives'] if 'material' in p})} for mm in gj['meshes']]
    one = {'emissiveFactor': detail[0]['emissiveFactor'], 'emissiveStrength': detail[0]['emissiveStrength']} if len(detail) == 1 else {}
    return {'bytes': len(data), 'byteParts': {'json': jlen, 'images': images, 'meshes': len(data) - jlen - images - 28},
            'vertices': sum(acc[p['attributes']['POSITION']]['count'] for p in prims),
            'triangles': sum(acc[p['indices']]['count'] // 3 for p in prims if p.get('mode', 4) == 4), 'meshes': len(gj['meshes']),
            # the whiskers' loose edges (#682): glTF LINES, two indices a segment, no triangles
            **({'lines': sum(acc[p['indices']]['count'] // 2 for p in prims if p.get('mode', 4) == 1)} if any(p.get('mode', 4) == 1 for p in prims) else {}),
            'attributes': sorted({k for p in prims for k in p['attributes']}),
            'nodes': [n['name'] for n in gj['nodes']], 'materials': [x['name'] for x in gj.get('materials', [])],
            'textures': texs, 'doubleSided': any(d['doubleSided'] for d in detail), **one,
            'materialDetail': detail, 'meshDetail': per_mesh,
            'bones': len(gj.get('skins', [{}])[0].get('joints', [])) if gj.get('skins') else 0,
            'shapeKeys': sorted({n for mm in gj['meshes'] for n in mm.get('extras', {}).get('targetNames', [])}),
            'animations': len(gj.get('animations', []))}


def own_channels(glb):
    """each animation keeps only the channels its action moves (actions.ACTIONS' own bones; the face keys' weights when
    it keys one), so a clip the scene lays over another (look over the walk, breathe while it stands) holds no other
    bone at rest; the file is written again without the samplers and the bytes nothing reads any more"""
    import actions
    data = open(glb, 'rb').read()
    jlen = struct.unpack_from('<I', data, 12)[0]
    gj = json.loads(data[20:20 + jlen]); blen = struct.unpack_from('<I', data, 20 + jlen)[0]
    binary = data[28 + jlen: 28 + jlen + blen]
    names = {i: n.get('name') for i, n in enumerate(gj['nodes'])}
    for an in gj.get('animations', []):
        beats, loop, fn, own = actions.ACTIONS[an['name']]
        keys = actions.LOOK_KEYS.get(an['name'], [])
        keep = []
        for ch in an['channels']:
            t = ch['target']; node = names.get(t.get('node'))
            if t['path'] == 'weights': ok = bool(keys)
            else: ok = own is None or node in own
            if ok: keep.append(ch)
        used = sorted({c['sampler'] for c in keep})
        remap = {o: i for i, o in enumerate(used)}
        an['samplers'] = [an['samplers'][o] for o in used]
        for c in keep: c['sampler'] = remap[c['sampler']]
        an['channels'] = keep
    # Blender's exporter samples the first frame of each NLA track before the IK has caught up (it held frame 1's pose,
    # or the track before's: paws.mjs found the walk_flat's paws 0.0156 off at t = 0): a loop's first sample is set to
    # its last, the same pose by construction; an action that is not a loop must start at rest, which is checked
    binary = bytearray(binary)
    REST = {'translation': [0, 0, 0], 'rotation': [0, 0, 0, 1], 'scale': [1, 1, 1]}
    worst_rest, worst_at = 0.0, None
    for an in gj.get('animations', []):
        loop = actions.ACTIONS[an['name']][1]
        for ch in an['channels']:
            sm = an['samplers'][ch['sampler']]; a = gj['accessors'][sm['output']]
            if 'sparse' in a: raise RuntimeError(f"{an['name']}: a sparse animation output; the first sample cannot be set in place")
            bv = gj['bufferViews'][a['bufferView']]
            off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
            total = a['count'] * {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
            path = ch['target']['path']
            row = len(gj['meshes'][0]['extras']['targetNames']) if path == 'weights' else {'SCALAR': 1, 'VEC3': 3, 'VEC4': 4}[a['type']]
            last = struct.unpack_from(f'<{row}f', binary, off + (total - row) * 4)
            if not loop:
                rest = [0.0] * row if path == 'weights' else gj['nodes'][ch['target']['node']].get(path, REST[path])
                d = max(abs(x - y) for x, y in zip(last, rest))
                if path == 'rotation': d = min(d, max(abs(x + y) for x, y in zip(last, rest)))   # q and -q: one turn
                if d > worst_rest: worst_rest, worst_at = d, (an['name'], gj['nodes'][ch['target']['node']].get('name'), path)
            struct.pack_into(f'<{row}f', binary, off, *last)
    log(f'export: each first sample set to its last (the same pose for a loop; the others end {worst_rest:.5f} from rest at most, {worst_at})')
    if worst_rest > 1e-3: raise RuntimeError(f'an action that is not a loop ends {worst_rest} from rest')
    binary = bytes(binary)
    # the accessors and buffer views still read, the binary packed again in their order
    used_acc = set()
    for m in gj['meshes']:
        for p in m['primitives']:
            used_acc.update(p['attributes'].values()); used_acc.add(p['indices'])
            for tg in p.get('targets', []): used_acc.update(tg.values())
    for sk in gj.get('skins', []):
        if 'inverseBindMatrices' in sk: used_acc.add(sk['inverseBindMatrices'])
    for an in gj.get('animations', []):
        for sm in an['samplers']: used_acc.update((sm['input'], sm['output']))
    acc_map = {o: i for i, o in enumerate(sorted(used_acc))}
    gj['accessors'] = [gj['accessors'][o] for o in sorted(used_acc)]
    # the shape keys are sparse accessors: their indices and values are buffer views too (left out, three could not read
    # the file: turntable.mjs found it, 28 Dec)
    sparse = [a['sparse'] for a in gj['accessors'] if 'sparse' in a]
    used_bv = ({a['bufferView'] for a in gj['accessors'] if 'bufferView' in a} | {im['bufferView'] for im in gj.get('images', [])}
               | {sp[k]['bufferView'] for sp in sparse for k in ('indices', 'values')})
    bv_map, out = {}, bytearray()
    for o in sorted(used_bv):
        bv = gj['bufferViews'][o]; start = bv.get('byteOffset', 0)
        while len(out) % 4: out.append(0)
        chunk = binary[start: start + bv['byteLength']]
        bv['byteOffset'] = len(out); out += chunk; bv_map[o] = len(bv_map)
    gj['bufferViews'] = [gj['bufferViews'][o] for o in sorted(used_bv)]
    for a in gj['accessors']:
        if 'bufferView' in a: a['bufferView'] = bv_map[a['bufferView']]
    for sp in sparse:
        for k in ('indices', 'values'): sp[k]['bufferView'] = bv_map[sp[k]['bufferView']]
    for im in gj.get('images', []): im['bufferView'] = bv_map[im['bufferView']]
    for m in gj['meshes']:
        for p in m['primitives']:
            p['attributes'] = {k: acc_map[v] for k, v in p['attributes'].items()}; p['indices'] = acc_map[p['indices']]
            if 'targets' in p: p['targets'] = [{k: acc_map[v] for k, v in tg.items()} for tg in p['targets']]
    for sk in gj.get('skins', []):
        if 'inverseBindMatrices' in sk: sk['inverseBindMatrices'] = acc_map[sk['inverseBindMatrices']]
    for an in gj.get('animations', []):
        for sm in an['samplers']: sm['input'] = acc_map[sm['input']]; sm['output'] = acc_map[sm['output']]
    while len(out) % 4: out.append(0)
    gj['buffers'] = [{'byteLength': len(out)}]
    js = json.dumps(gj, separators=(',', ':')).encode()
    js += b' ' * ((4 - len(js) % 4) % 4)
    body = struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(out), 0x004E4942) + bytes(out)
    with open(glb, 'wb') as f: f.write(struct.pack('<III', 0x46546C67, 2, 12 + len(body)) + body)
    log(f'export: own channels, {len(data)} -> {12 + len(body)} bytes')


def run():
    ob = bpy.data.objects['tiger']
    rig = bpy.data.objects.get('tiger_rig')
    os.makedirs(MODEL, exist_ok=True)
    glb = os.path.join(MODEL, 'tiger.glb')
    bpy.ops.object.select_all(action='DESELECT')
    for o in (ob, rig, bpy.data.objects.get('tiger_whiskers')):
        if o: o.hide_viewport = False; o.hide_set(False); o.select_set(True)
    bpy.context.view_layer.objects.active = ob
    bpy.context.scene.render.fps = 24; bpy.context.scene.render.fps_base = 1.0   # 1 s a beat in the file
    if rig:
        import actions
        actions.rest(rig, ob.data.shape_keys)
        for idb in (rig, ob.data.shape_keys):
            idb.animation_data.action = None
            for tr in idb.animation_data.nla_tracks: tr.mute = False
    # stage 3 (rig.py, actions.py): the skin, the face keys and one animation per NLA track, sampled every frame (the
    # IK baked into the bones' turns); only the deforming bones
    bpy.ops.export_scene.gltf(filepath=glb, export_format='GLB', use_selection=True, export_apply=False, export_yup=True,
                              export_animations=bool(rig), export_animation_mode='NLA_TRACKS', export_force_sampling=True,
                              export_frame_step=1, export_anim_slide_to_zero=True, export_optimize_animation_size=False,
                              export_def_bones=True, export_morph_animation=True,
                              export_cameras=False, export_lights=False, export_extras=False,
                              export_materials='EXPORT', export_image_format='AUTO', export_image_quality=92,
                              export_vertex_color='NONE', export_texcoords=True, export_normals=True, export_tangents=True,
                              export_attributes=False, export_morph=bool(rig), export_morph_normal=False,
                              export_morph_tangent=False, export_skins=bool(rig),
                              use_mesh_edges=True)   # the whiskers' loose edges as LINES (#682)
    if rig: own_channels(glb)
    st = glb_stats(glb)
    if 'TANGENT' not in st['attributes']:   # the exporter drops them silently when an n-gon is left (review 1)
        raise RuntimeError(f'tiger.glb has no tangents: {st["attributes"]}')
    hashes = {p: hashlib.sha256(open(os.path.join(HERE, p), 'rb').read()).hexdigest() for p in PARTS}
    meta = {'scripts': {f'tools/blender/47-tiger/{p}': h for p, h in hashes.items()}, 'blender': bpy.app.version_string, **st}
    if rig:
        import actions
        meta['actions'] = {n: {'beats': b, 'loop': lp, 'proposal': n in actions.PROPOSALS, 'bones': own or 'all'}
                           for n, (b, lp, fn, own) in actions.ACTIONS.items()}
        meta['fpb'] = actions.FPB
        # the head's frame in the file's own coordinates (the mesh's, y up), so a check can read the mouth's parts in
        # it: f ahead, u up, s to the near side, unit vectors; a point's (f, u, s) is (p - origin) . axis / HB; the lips'
        # plane is u = lips (paws.mjs's mouth check, review 1 of #683)
        import rig as R_
        to_head, hc, fx, ux, sx = R_.head_axes()
        inv = ob.matrix_world.inverted(); rot = inv.to_3x3()
        gl = lambda v: [round(v[0], 6), round(v[2], 6), round(-v[1], 6)]
        meta['mouth'] = {'origin': gl(inv @ hc), 'f': gl((rot @ fx).normalized()), 'u': gl((rot @ ux).normalized()),
                         's': gl((rot @ sx).normalized()), 'HB': R_.HB, 'lips': R_.MOUTH['u']}
    with open(os.path.join(MODEL, 'tiger.json'), 'w') as f:
        json.dump(meta, f, indent=1, sort_keys=True)
        f.write('\n')
    log('TIGER', json.dumps({k: meta.get(k) for k in ('bytes', 'vertices', 'triangles', 'textures', 'materials', 'bones', 'shapeKeys', 'animations')}))


if __name__ == '__main__':
    run_alone(run)
