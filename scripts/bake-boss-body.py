# Собирает src/assets/boss-body.glb — тело для 3D-модели босса (src/components/Boss3D.tsx).
# Исходник: Superhero_Male_FullBody.gltf из «Universal Base Characters [Standard]» от Quaternius
# (https://quaternius.com/packs/universalbasecharacters.html, лицензия CC0 1.0). Архив в репозиторий не кладём.
# Запекает модель в статичную позу с опущенными руками и режет на 7 зон здоровья Tarkov по весам костей,
# грудь/живот — точно по плоскости. Выход — GLB: 7 мешей (POSITION int16, NORMAL int8 — KHR_mesh_quantization,
# сдвиг и масштаб в узлах; индексы uint16), без текстур и скелета.
# Нужен numpy. Запуск (как собрано сейчас):
#   python -I scripts/bake-boss-body.py "<папка>/Godot - UE/Superhero_Male_FullBody.gltf" src/assets/boss-body.glb 77 1.16
import json, struct, sys, os
import numpy as np

src, out = sys.argv[1], sys.argv[2]
ARM_DEG = float(sys.argv[3]) if len(sys.argv) > 3 else 68.0

g = json.load(open(src, encoding='utf-8-sig'))
binpath = os.path.join(os.path.dirname(src), g['buffers'][0]['uri'])
buf = open(binpath, 'rb').read()

CT = {5126: ('f', 4), 5121: ('B', 1), 5123: ('H', 2), 5125: ('I', 4)}
NC = {'SCALAR': 1, 'VEC2': 2, 'VEC3': 3, 'VEC4': 4, 'MAT4': 16}

def acc(i):
    a = g['accessors'][i]; bv = g['bufferViews'][a['bufferView']]
    fmt, size = CT[a['componentType']]; n = NC[a['type']]
    off = bv.get('byteOffset', 0) + a.get('byteOffset', 0)
    stride = bv.get('byteStride', size * n)
    dt = {'f': np.float32, 'B': np.uint8, 'H': np.uint16, 'I': np.uint32}[fmt]
    if stride == size * n:
        arr = np.frombuffer(buf, dt, a['count'] * n, off).reshape(a['count'], n)
    else:
        arr = np.stack([np.frombuffer(buf, dt, n, off + k * stride) for k in range(a['count'])])
    return arr.astype(np.float64) if fmt == 'f' else arr.astype(np.int64)

def quat_m(q):
    x, y, z, w = q
    return np.array([[1-2*(y*y+z*z), 2*(x*y-z*w), 2*(x*z+y*w)],
                     [2*(x*y+z*w), 1-2*(x*x+z*z), 2*(y*z-x*w)],
                     [2*(x*z-y*w), 2*(y*z+x*w), 1-2*(x*x+y*y)]])

def local(n):
    m = np.eye(4)
    if 'matrix' in n: return np.array(n['matrix']).reshape(4, 4).T
    r = quat_m(n.get('rotation', [0, 0, 0, 1])); s = np.array(n.get('scale', [1, 1, 1]))
    m[:3, :3] = r * s; m[:3, 3] = n.get('translation', [0, 0, 0]); return m

nodes = g['nodes']
parent = {}
for i, n in enumerate(nodes):
    for c in n.get('children', []): parent[c] = i
names = [n.get('name', '') for n in nodes]
idx = {nm: i for i, nm in enumerate(names)}

def rot_about(p, axis, ang):
    axis = np.array(axis, float); axis /= np.linalg.norm(axis)
    c, s = np.cos(ang), np.sin(ang); x, y, z = axis
    R = np.array([[c+x*x*(1-c), x*y*(1-c)-z*s, x*z*(1-c)+y*s],
                  [y*x*(1-c)+z*s, c+y*y*(1-c), y*z*(1-c)-x*s],
                  [z*x*(1-c)-y*s, z*y*(1-c)+x*s, c+z*z*(1-c)]])
    T = np.eye(4); T[:3, :3] = R; T[:3, 3] = p - R @ p; return T

rest = {}
def grest(i):
    if i in rest: return rest[i]
    m = local(nodes[i]); m = grest(parent[i]) @ m if i in parent else m
    rest[i] = m; return m
for i in range(len(nodes)): grest(i)

ua_l, ua_r = idx['upperarm_l'], idx['upperarm_r']
la_l, la_r = idx['lowerarm_l'], idx['lowerarm_r']
sl = rest[ua_l][:3, 3]; sr = rest[ua_r][:3, 3]
print('shoulder L', sl.round(3), 'R', sr.round(3))
sign_l = 1 if sl[0] > 0 else -1
A = np.radians(ARM_DEG)
# Плечо: опустить руку вниз (вращение в плоскости XY вокруг оси Z) и чуть вперёд
extra = {
    ua_l: lambda p: rot_about(p, [0, 0, 1], -sign_l * A) @ rot_about(p, [1, 0, 0], np.radians(-4)),
    ua_r: lambda p: rot_about(p, [0, 0, 1], sign_l * A) @ rot_about(p, [1, 0, 0], np.radians(-4)),
}
# Локоть: лёгкий сгиб вперёд — живее, чем палка
elbow = np.radians(12)
pose = {}
def gpose(i):
    if i in pose: return pose[i]
    m = local(nodes[i]); m = gpose(parent[i]) @ m if i in parent else m
    if i in extra: m = extra[i](m[:3, 3]) @ m
    if i in (la_l, la_r): m = rot_about(m[:3, 3], [1, 0, 0], -elbow) @ m
    pose[i] = m; return m
for i in range(len(nodes)): gpose(i)

skin = g['skins'][0]; joints = skin['joints']
ibm = acc(skin['inverseBindMatrices']).reshape(-1, 4, 4).transpose(0, 2, 1)
S = np.stack([pose[j] @ ibm[k] for k, j in enumerate(joints)])

def zone(name):
    n = name.lower()
    if n in ('head', 'neck_01'): return 'Head'
    if n in ('spine_03', 'spine_02') or n.startswith('clavicle'): return 'Chest'
    if n in ('spine_01', 'pelvis', 'root'): return 'Stomach'
    side = 'Left' if n.endswith('_l') else 'Right' if n.endswith('_r') else None
    if any(k in n for k in ('thigh', 'calf', 'foot', 'ball')): return side + 'Leg'
    if side: return side + 'Arm'
    return 'Chest'
JZ = [zone(names[j]) for j in joints]

body_mesh = next(i for i, n in enumerate(nodes) if n.get('mesh') is not None and n.get('skin') is not None
                 and g['meshes'][n['mesh']]['name'].startswith('Sphere'))
prim = g['meshes'][nodes[body_mesh]['mesh']]['primitives'][0]
P = acc(prim['attributes']['POSITION']); N = acc(prim['attributes']['NORMAL'])
J = acc(prim['attributes']['JOINTS_0']); W = acc(prim['attributes']['WEIGHTS_0'])
I = acc(prim['indices']).reshape(-1, 3)
W = W / W.sum(1, keepdims=True)

M = np.einsum('vk,vkij->vij', W, S[J])
P4 = np.concatenate([P, np.ones((len(P), 1))], 1)
Pp = np.einsum('vij,vj->vi', M, P4)[:, :3]
Np = np.einsum('vij,vj->vi', M[:, :3, :3], N)
Np /= np.linalg.norm(Np, axis=1, keepdims=True)

# Зона треугольника — по сумме весов костей его вершин (границы ровнее, чем по одной кости);
# грудь/живот делим горизонтальной плоскостью (после постановки на пол — Y_CS от пола)
PARTS = ['Head', 'Chest', 'Stomach', 'LeftArm', 'RightArm', 'LeftLeg', 'RightLeg']
ZI = {z: i for i, z in enumerate(PARTS)}
jz = np.array([ZI[z] for z in JZ])
Zw = np.zeros((len(P), len(PARTS)))
for k in range(4): np.add.at(Zw, (np.arange(len(P)), jz[J[:, k]]), W[:, k])
tri_w = Zw[I].sum(1)
tzi = tri_w.argmax(1)
floor = Pp[:, 1].min()
cy = Pp[I][:, :, 1].mean(1) - floor
Y_CS = float(sys.argv[4]) if len(sys.argv) > 4 else 1.16
torso = (tzi == ZI['Chest']) | (tzi == ZI['Stomach'])
tzi[torso & (cy >= Y_CS)] = ZI['Chest']
tzi[torso & (cy < Y_CS)] = ZI['Stomach']
tz = np.array(PARTS)[tzi]

# Ставим на пол и центрируем по X/Z
Pp[:, 1] -= Pp[:, 1].min()
Pp[:, 0] -= (Pp[:, 0].max() + Pp[:, 0].min()) / 2
Pp[:, 2] -= (Pp[:, 2].max() + Pp[:, 2].min()) / 2
print('bounds', Pp.min(0).round(3), Pp.max(0).round(3))

bin_parts = bytearray(); views = []; accs = []; meshes = []; gnodes = []
def push(data, target=None):
    while len(bin_parts) % 4: bin_parts.append(0)
    off = len(bin_parts); bin_parts.extend(data)
    v = {'buffer': 0, 'byteOffset': off, 'byteLength': len(data)}
    if target: v['target'] = target
    views.append(v); return len(views) - 1

# Торс режем точно по плоскости y = Y_CS: треугольник, пересекающий её, делится на куски
def clip(tri_p, tri_n, keep_above):
    d = tri_p[:, 1] - Y_CS
    if not keep_above: d = -d
    outp, outn = [], []
    for i in range(3):
        j = (i + 1) % 3
        if d[i] >= 0: outp.append(tri_p[i]); outn.append(tri_n[i])
        if (d[i] >= 0) != (d[j] >= 0):
            t = d[i] / (d[i] - d[j])
            outp.append(tri_p[i] + t * (tri_p[j] - tri_p[i]))
            nn = tri_n[i] + t * (tri_n[j] - tri_n[i]); outn.append(nn / np.linalg.norm(nn))
    tris = []
    for k in range(1, len(outp) - 1): tris.append(([outp[0], outp[k], outp[k + 1]], [outn[0], outn[k], outn[k + 1]]))
    return tris

def soup_for(part):
    if part not in ('Chest', 'Stomach'):
        tris = I[tz == part]; return Pp[tris], Np[tris]
    tris = I[torso]
    ps, ns = [], []
    for t in tris:
        for tp, tn in clip(Pp[t], Np[t], part == 'Chest'): ps.append(tp); ns.append(tn)
    return np.array(ps), np.array(ns)

# KHR_mesh_quantization: позиции — int16 на общей для всех зон сетке (стыки зон совпадают точно, без щелей),
# масштаб/сдвиг — в узле; нормали — int8. Вершинные атрибуты выровнены по 4 байта (byteStride 8 и 4).
QC = (Pp.max(0) + Pp.min(0)) / 2
QS = float((Pp.max(0) - Pp.min(0)).max() / 2) * 1.0001

def push_strided(arr, stride):
    v = push(arr.tobytes(), 34962); views[v]['byteStride'] = stride; return v

for part in PARTS:
    sp, sn = soup_for(part)
    flatp = sp.reshape(-1, 3); flatn = sn.reshape(-1, 3)
    key = np.round(flatp, 5)
    uniq, inv = np.unique(key, axis=0, return_inverse=True)
    inv = inv.ravel()
    pos = np.zeros((len(uniq), 3)); nor = np.zeros((len(uniq), 3))
    np.add.at(pos, inv, flatp); np.add.at(nor, inv, flatn)
    cnt = np.bincount(inv, minlength=len(uniq))[:, None]
    pos = (pos / cnt).astype(np.float32)
    nor = nor / np.linalg.norm(nor, axis=1, keepdims=True); nor = nor.astype(np.float32)
    ind = inv.astype(np.uint16)
    qp = np.round((pos - QC) / QS * 32767).astype(np.int16)
    qn = np.round(nor * 127).astype(np.int8)
    pv = push_strided(np.concatenate([qp, np.zeros((len(qp), 1), np.int16)], 1), 8)
    nv = push_strided(np.concatenate([qn, np.zeros((len(qn), 1), np.int8)], 1), 4)
    iv = push(ind.tobytes(), 34963)
    accs.append({'bufferView': pv, 'componentType': 5122, 'normalized': True, 'count': len(qp), 'type': 'VEC3',
                 'min': (qp.min(0) / 32767).tolist(), 'max': (qp.max(0) / 32767).tolist()})
    accs.append({'bufferView': nv, 'componentType': 5120, 'normalized': True, 'count': len(qn), 'type': 'VEC3'})
    accs.append({'bufferView': iv, 'componentType': 5123, 'count': len(ind), 'type': 'SCALAR'})
    k = len(accs)
    meshes.append({'name': part, 'primitives': [{'attributes': {'POSITION': k-3, 'NORMAL': k-2}, 'indices': k-1}]})
    gnodes.append({'name': part, 'mesh': len(meshes) - 1, 'translation': QC.tolist(), 'scale': [QS, QS, QS]})
    print(part, len(pos), 'verts', len(ind) // 3, 'tris')
while len(bin_parts) % 4: bin_parts.append(0)
doc = {'asset': {'version': '2.0', 'generator': 'TarkovHub bake.py',
                 'copyright': 'Base mesh: Universal Base Characters by Quaternius (CC0 1.0)'},
       'extensionsUsed': ['KHR_mesh_quantization'], 'extensionsRequired': ['KHR_mesh_quantization'],
       'scene': 0, 'scenes': [{'nodes': list(range(len(gnodes)))}], 'nodes': gnodes, 'meshes': meshes,
       'accessors': accs, 'bufferViews': views, 'buffers': [{'byteLength': len(bin_parts)}]}
js = json.dumps(doc, separators=(',', ':')).encode()
while len(js) % 4: js += b' '
glb = struct.pack('<III', 0x46546C67, 2, 12 + 8 + len(js) + 8 + len(bin_parts))
glb += struct.pack('<II', len(js), 0x4E4F534A) + js + struct.pack('<II', len(bin_parts), 0x004E4942) + bytes(bin_parts)
open(out, 'wb').write(glb)
print('wrote', out, len(glb), 'bytes')
