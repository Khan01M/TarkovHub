/// <reference types="vite/client" />
// 3D-модель босса на three.js: «рентген»-тело с подписями здоровья по частям и снаряжение поверх него.
// Тело — реалистичная модель (Quaternius Universal Base Characters, CC0), встроена в чанк (src/assets/boss-body.glb):
// в EXE сайт открывается из file://, там загрузка по адресу не работает. 7 мешей названы как PartId.
// Снаряжение строится процедурно и привязано к габаритам частей тела, а не к числам «на глаз».
// Модель медленно вращается (если в системе не включено «уменьшить движение»), её можно крутить мышью или пальцем.
// При наведении на часть тела или предмет снаряжения появляется подсказка.
import { useEffect, useRef, useState } from 'react';
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoundedBoxGeometry } from 'three/addons/geometries/RoundedBoxGeometry.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import bodyGlb from '../assets/boss-body.glb?url&inline'; // ?url: .glb нет в списке ассетов Vite, inline — data:-URL в чанке
import { PARTS, PART_RU, PartId, Health, hpOf, ratio, PMC } from '../health';

export type GearPiece = { slot: string; name: string };

// Где подпись части тела стоит на экране относительно центра части (сдвиг в метрах вбок в плоскости экрана).
// Грудь и живот вынесены в стороны: грудь — над подписью левой руки (оружие в левой руке висит ниже),
// живот — со стороны правой руки, между рукой и ногой (кобура ниже и ближе к телу). От подписи к части — выноска.
const LABEL_SIDE: Record<PartId, number> = { Head: 0.42, Chest: 0.47, Stomach: -0.48, LeftArm: 0.36, RightArm: -0.36, LeftLeg: 0.32, RightLeg: -0.32 };
const LABEL_UP: Partial<Record<PartId, number>> = { Head: 0.03, Chest: 0.06, Stomach: -0.12 };

const SLOT_RU: Record<string, string> = {
  FirstPrimaryWeapon: 'Основное оружие', SecondPrimaryWeapon: 'Второе оружие', Holster: 'Пистолет', Scabbard: 'Нож',
  Headwear: 'Головной убор', FaceCover: 'Маска', Earpiece: 'Наушники', Eyewear: 'Очки',
  ArmorVest: 'Бронежилет', TacticalVest: 'Разгрузка', Backpack: 'Рюкзак',
};

/** Вид оружия по названию — от него зависит силуэт (ствол, магазин, приклад, прицел) */
export type GunKind = 'rifle' | 'ar' | 'dmr' | 'smg' | 'mg' | 'shotgun' | 'pump';
export function gunKind(name: string): GunKind {
  const n = name.toLowerCase();
  if (/saiga[- ]1[22]|сайга[- ]1[22]|aa-12|vepr|вепрь|молот|molot|дробовик|shotgun/.test(n)) return 'shotgun';
  if (/ружь|mp-1[35][35]|мр-1[35][35]|m870|m590|ks-23|кс-23|toz|тоз|mp-43|мр-43|mp-18|мр-18|kba|beretta|m3 super/.test(n)) return 'pump';
  if (/rpk|рпк|pkm|пкм|pkp|пкп|rpd|рпд|m60|ultimax/.test(n)) return 'mg';
  if (/svd|свд|sv-98|св-98|vss|всс|vsk|вск|mosin|мосин|m700|t-5000|dvl|sr-25|rsass|m1a|sks|скс|ок?п-?sks|ркш|m82|axmc|g28|mk-18|sr-1|mcmillan/.test(n)) return 'dmr';
  if (/pp-|пп-|mp5|mp7|mp9|vector|ump|kedr|кедр|saiga-9|сайга-9|p90|mpx|stm|кипарис|ср-3|sr-3|ср-2|sr-2|9а-91|9a-91|pp19|пп19|uzi|mp-40/.test(n)) return 'smg';
  if (/m4a1|hk ?416|ar-15|mdr|scar|mcx|tx-15|m16|adar|sa-58|g36|aug|famas|ash-12|аш-12|rfb|asval|as val|ас вал/.test(n)) return 'ar';
  return 'rifle';
}

// --- Мелкие строители геометрии -------------------------------------------------------------------------------------

type V3 = [number, number, number];
const rbox = (w: number, h: number, d: number, r = 0.008, seg = 3) => new RoundedBoxGeometry(w, h, d, seg, Math.min(r, w / 2.01, h / 2.01, d / 2.01));
const shp = (pts: number[][]) => { const s = new THREE.Shape(); s.moveTo(pts[0][0], pts[0][1]); for (const p of pts.slice(1)) s.lineTo(p[0], p[1]); s.closePath(); return s; };
const ext = (s: THREE.Shape, depth: number, bevel = 0.003) => {
  const g = new THREE.ExtrudeGeometry(s, { depth, bevelEnabled: bevel > 0, bevelThickness: bevel, bevelSize: bevel, bevelSegments: 2, curveSegments: 10 });
  g.translate(0, 0, -depth / 2);
  return g;
};
/** Цилиндр вдоль оси X */
const cylX = (r: number, len: number, seg = 16, r2 = r) => new THREE.CylinderGeometry(r2, r, len, seg).rotateZ(-Math.PI / 2);

/** Лента (ремень, лямка) вдоль кривой: плоская сторона прилегает к телу (наружу смотрит out(p)) */
function ribbon(pts: V3[], width: number, thick: number, out: (p: THREE.Vector3) => THREE.Vector3 = bodyOut, seg = 28) {
  const curve = new THREE.CatmullRomCurve3(pts.map((p) => new THREE.Vector3(...p)));
  const pos: number[] = [], idx: number[] = [];
  const p = new THREE.Vector3(), t = new THREE.Vector3(), s = new THREE.Vector3(), n = new THREE.Vector3();
  for (let i = 0; i <= seg; i++) {
    curve.getPointAt(i / seg, p); curve.getTangentAt(i / seg, t);
    s.crossVectors(t, out(p)).normalize(); n.crossVectors(s, t).normalize();
    for (const [a, b] of [[-1, -1], [1, -1], [1, 1], [-1, 1]]) {
      pos.push(p.x + (s.x * a * width + n.x * b * thick) / 2, p.y + (s.y * a * width + n.y * b * thick) / 2, p.z + (s.z * a * width + n.z * b * thick) / 2);
    }
  }
  for (let i = 0; i < seg; i++) for (let k = 0; k < 4; k++) {
    const a = i * 4 + k, b = i * 4 + ((k + 1) % 4);
    idx.push(a, b, a + 4, b, b + 4, a + 4);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}
/** «Наружу от тела»: на плечах — вверх, на груди и спине — от оси корпуса */
function bodyOut(p: THREE.Vector3) { return new THREE.Vector3(p.x, Math.max(0, p.y - 1.42) * 4, p.z).normalize(); }

/** Купол шлема: сфера, нижняя кромка которой зависит от направления (edge — полярный угол кромки по азимуту) */
function capGeometry(edge: (az: number) => number, segA = 64, segP = 18) {
  const pos: number[] = [], idx: number[] = [];
  for (let i = 0; i <= segA; i++) {
    const az = Math.PI + (i / segA) * Math.PI * 2, pm = edge(az);
    for (let j = 0; j <= segP; j++) {
      const ph = (j / segP) * pm;
      pos.push(Math.sin(az) * Math.sin(ph), Math.cos(ph), Math.cos(az) * Math.sin(ph));
    }
  }
  for (let i = 0; i < segA; i++) for (let j = 0; j < segP; j++) {
    const a = i * (segP + 1) + j, b = a + segP + 1;
    idx.push(a, a + 1, b, b, a + 1, b + 1);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); g.setIndex(idx); g.computeVertexNormals();
  return g;
}

/** Оболочка «по форме тела»: треугольники меша, прошедшие фильтр, сдвинутые наружу по нормали */
function conform(src: THREE.BufferGeometry, keep: (x: number, y: number, z: number) => boolean, off: number) {
  const g = src.index ? src.toNonIndexed() : src.clone();
  const P = g.attributes.position, N = g.attributes.normal;
  const pos: number[] = [], nor: number[] = [];
  for (let i = 0; i < P.count; i += 3) {
    let ok = true;
    for (let k = 0; k < 3 && ok; k++) ok = keep(P.getX(i + k), P.getY(i + k), P.getZ(i + k));
    if (!ok) continue;
    for (let k = 0; k < 3; k++) {
      pos.push(P.getX(i + k) + N.getX(i + k) * off, P.getY(i + k) + N.getY(i + k) * off, P.getZ(i + k) + N.getZ(i + k) * off);
      nor.push(N.getX(i + k), N.getY(i + k), N.getZ(i + k));
    }
  }
  g.dispose();
  const r = new THREE.BufferGeometry();
  r.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3)); r.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  return r;
}

// --- Материалы --------------------------------------------------------------------------------------------------------

const hashOf = (s: string) => { let h = 7; for (const c of s) h = (h * 31 + c.charCodeAt(0)) | 0; return Math.abs(h); };
const FABRIC = { olive: 0x4a5133, coyote: 0x8a7553, ranger: 0x3c4430, khaki: 0x7a6c4e, black: 0x232425, tan: 0x9c8a66, multicam: 0x6f6a4c };
function mats(seed: string) {
  const h = hashOf(seed);
  const tone = (hex: number, k: number) => { const c = new THREE.Color(hex); c.offsetHSL(0, 0, (((h >> k) % 9) - 4) * 0.006); return c; };
  const std = (hex: number, roughness: number, metalness = 0, k = 0) => new THREE.MeshStandardMaterial({ color: tone(hex, k), roughness, metalness });
  return {
    fabric: (hex: number, k = 0) => std(hex, 0.92, 0, k),
    strap: (hex: number) => { const m = std(hex, 0.95); m.side = THREE.DoubleSide; return m; },
    polymer: () => std(0x2a2b2d, 0.5, 0.05),
    rubber: () => std(0x1a1b1b, 0.78),
    steel: () => std(0x3d4148, 0.32, 0.85),
    bright: () => std(0x8a8f98, 0.26, 0.9),
    wood: () => std(0x5a3a26, 0.62, 0, 3),
    plum: () => std(0x4a2620, 0.5, 0.05),
    lens: () => new THREE.MeshStandardMaterial({ color: 0x0d1a22, roughness: 0.08, metalness: 0.9, emissive: 0x08202a, emissiveIntensity: 0.6 }),
    paint: (hex: number) => std(hex, 0.62, 0.15, 2),
    pick: <T,>(list: T[]) => list[h % list.length],
    h,
  };
}
type Mats = ReturnType<typeof mats>;

// --- Привязка к телу --------------------------------------------------------------------------------------------------

type Body = { box: Record<PartId, THREE.Box3>; geo: Record<PartId, THREE.BufferGeometry> };
type Ctx = { b: Body; has: (slot: string) => boolean; m: Mats; name: string; plate?: boolean };
/** Разгрузка, которая на деле — чехол для бронеплит: рисуем бронежилет вместе с подсумками */
const PLATE_RE = /бронеплит|plate carrier|чехол|avs|jpc|cpc|tv-1|6б|бронеж|armor|броне/i;
const CAP_RE = /кепк|cap\b|бейсболк|шапк|beanie|панам|boonie|ushanka|ушанк|берет|beret|hat\b|шляп|бандан|bandana|капюшон|hood/i;

/** Ключевые точки тела из габаритов частей */
function anchors(b: Body) {
  const hb = b.box.Head, cb = b.box.Chest, sb = b.box.Stomach, rl = b.box.RightLeg, rh = b.box.RightArm;
  const top = hb.max.y;
  return {
    top, skullY: top - 0.105, skullZ: (hb.min.z + hb.max.z) / 2 - 0.002, headW: (hb.max.x - hb.min.x) / 2,
    chestFront: cb.max.z, chestBack: cb.min.z, chestTop: cb.max.y, waist: sb.max.y, hips: sb.min.y, bellyFront: sb.max.z,
    thighX: (rl.min.x + rl.max.x) / 2, thighOut: rl.min.x, thighTop: rl.max.y,
    hand: new THREE.Vector3(rh.min.x + 0.045, rh.min.y + 0.06, 0.05),
    handL: new THREE.Vector3(b.box.LeftArm.max.x - 0.045, b.box.LeftArm.min.y + 0.06, 0.05),
  };
}

function add(g: THREE.Object3D, geo: THREE.BufferGeometry, mat: THREE.Material, p: V3 = [0, 0, 0], r: V3 = [0, 0, 0]) {
  const m = new THREE.Mesh(geo, mat); m.position.set(...p); m.rotation.set(...r); g.add(m); return m;
}

// --- Снаряжение -------------------------------------------------------------------------------------------------------

/** Кепка, шапка, панама — мягкий головной убор по форме головы */
function makeCap(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const n = c.name.toLowerCase();
  const cloth = m.fabric(/boss|black|черн/.test(n) ? 0x1f2021 : m.pick([FABRIC.olive, FABRIC.coyote, FABRIC.black, FABRIC.multicam]));
  cloth.side = THREE.DoubleSide;
  const beanie = /шапк|beanie|ushanka|ушанк/.test(n), boonie = /панам|boonie|шляп|hat\b/.test(n);
  const edge = beanie ? () => 0.56 * Math.PI : () => 0.47 * Math.PI;
  const R = 0.118, crown = new THREE.Group();
  crown.position.set(0, a.skullY + 0.004, a.skullZ - 0.004); crown.scale.set(R * 0.92, R * (beanie ? 0.98 : 0.86), R * 1.02); g.add(crown);
  add(crown, capGeometry(edge, 48, 14), cloth);
  if (beanie) {
    const band = add(g, new THREE.CylinderGeometry(1, 1, 0.035, 40, 1, true), m.fabric(new THREE.Color(cloth.color).multiplyScalar(0.85).getHex()), [0, a.skullY - 0.035, a.skullZ - 0.004]);
    band.scale.set(R * 0.92 + 0.004, 1, R * 1.02 + 0.004); (band.material as THREE.Material).side = THREE.DoubleSide;
  } else if (boonie) {
    const brim = add(g, new THREE.CylinderGeometry(1, 1.05, 0.006, 40, 1, true), cloth, [0, a.skullY - 0.0, a.skullZ - 0.004]);
    brim.scale.set(0.17, 1, 0.18);
    add(g, new THREE.RingGeometry(R * 0.9, 0.17, 40).rotateX(-Math.PI / 2).scale(1, 1, 1.06), cloth, [0, a.skullY + 0.003, a.skullZ - 0.004]);
  } else {
    // Козырёк кепки — полукруг, слегка изогнут вниз
    const brim = new THREE.CircleGeometry(1, 32, 0, Math.PI).rotateX(-Math.PI / 2);
    const P = brim.attributes.position;
    for (let i = 0; i < P.count; i++) P.setY(i, -0.12 * P.getZ(i) * P.getZ(i) - 0.04 * Math.abs(P.getX(i)));
    brim.computeVertexNormals();
    const b = add(g, brim, cloth, [0, a.skullY + 0.004, a.skullZ + R * 0.85]);
    b.scale.set(0.1, 0.4, 0.075); b.rotation.x = 0.12;
    add(g, new THREE.SphereGeometry(0.009, 10, 6), cloth, [0, a.skullY + R * 0.86 + 0.004, a.skullZ - 0.004]); // пуговка
    add(g, rbox(0.05, 0.022, 0.004, 0.002), m.fabric(0xc9c2b0), [0, a.skullY + 0.05, a.skullZ + R * 0.98], [-0.42, 0, 0]); // нашивка спереди
  }
  return g;
}

function makeHelmet(c: Ctx) {
  const n = c.name.toLowerCase();
  if (CAP_RE.test(n)) return makeCap(c);
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const steelHelm = /altyn|алтын|maska|маска|ssh|сш-|ratnik|ратник|k6|к6|lshz|лшз|zsh|зш|ulach|улач|kiver|кивер|tagilla|тагилл|kolpak|колпак/.test(n);
  const color = steelHelm ? m.pick([0x4d5440, 0x575d48, 0x3e4535]) : m.pick([0x7b6c50, 0x8a7b5c, 0x3a3d33, 0x55593f, 0x2a2b2c]);
  const shell = m.paint(color); shell.side = THREE.DoubleSide;
  const front = 0.395 * Math.PI, side = (steelHelm ? 0.5 : 0.475) * Math.PI, back = 0.63 * Math.PI;
  const edge = (az: number) => { const k = Math.cos(az); return k > 0 ? side + (front - side) * Math.pow(k, 1.4) : side + (back - side) * Math.pow(-k, 1.2); };
  const R = 0.127, sx = 0.94, sy = 0.92;
  const hel = new THREE.Group(); hel.position.set(0, a.skullY, a.skullZ); hel.scale.set(R * sx, R * sy, R); g.add(hel);
  add(hel, capGeometry(edge), shell);
  // Кромка — резиновый кант по нижнему краю
  const rim: THREE.Vector3[] = [];
  for (let i = 0; i < 96; i++) { const az = (i / 96) * Math.PI * 2, ph = edge(az); rim.push(new THREE.Vector3(Math.sin(az) * Math.sin(ph), Math.cos(ph), Math.cos(az) * Math.sin(ph))); }
  const rimGeo = new THREE.TubeGeometry(new THREE.CatmullRomCurve3(rim, true), 128, 0.05, 6, true);
  add(hel, rimGeo, m.rubber());
  // Точка на поверхности купола (в метрах, в системе группы g)
  const at = (az: number, ph: number, lift = 0): V3 => [
    Math.sin(az) * Math.sin(ph) * R * sx * (1 + lift), a.skullY + Math.cos(ph) * R * sy * (1 + lift), a.skullZ + Math.cos(az) * Math.sin(ph) * R * (1 + lift)];
  const rail = m.polymer();
  for (const s of [-1, 1]) {
    // Боковые рельсы: три сегмента, повторяют изгиб купола
    for (const [az, len] of [[0.42, 0.045], [0.75, 0.05], [1.08, 0.045]] as const) {
      const azs = s > 0 ? Math.PI / 2 - (az - 0.75) * 1.0 : -Math.PI / 2 + (az - 0.75) * 1.0;
      const p = at(azs, 0.415 * Math.PI, 0.05);
      add(g, rbox(len, 0.022, 0.012, 0.004), rail, p, [0, azs - Math.PI / 2 * s + (s > 0 ? 0 : Math.PI), -s * 0.16]);
    }
    // Винты крепления подвеса
    add(g, cylX(0.007, 0.006, 10), m.bright(), at(s * Math.PI / 2, 0.44 * Math.PI, 0.1), [0, 0, 0]);
  }
  if (!steelHelm) {
    // Площадка ПНВ спереди
    const p = at(0, 0.27 * Math.PI, 0.06);
    add(g, rbox(0.058, 0.04, 0.014, 0.005), m.polymer(), p, [-0.27 * Math.PI - 0.1, 0, 0]);
    const p2 = at(0, 0.27 * Math.PI, 0.16);
    add(g, rbox(0.03, 0.022, 0.012, 0.003), m.steel(), p2, [-0.27 * Math.PI - 0.1, 0, 0]);
    // Липучки под шевроны сверху и сзади
    add(g, rbox(0.06, 0.004, 0.08, 0.002), m.fabric(FABRIC.olive), at(0, 0.02, 0.015), [0, 0, 0]);
    add(g, rbox(0.07, 0.04, 0.005, 0.002), m.fabric(FABRIC.olive), at(Math.PI, 0.42 * Math.PI, 0.02), [0.42 * Math.PI - Math.PI / 2, 0, 0]);
  } else {
    // Тяжёлый шлем: ушные вырезы закрыты, сверху — козырёк под забрало
    const p = at(0, 0.36 * Math.PI, 0.04);
    add(g, rbox(0.17, 0.012, 0.03, 0.005), m.steel(), p, [-0.2, 0, 0]);
    for (const s of [-1, 1]) add(g, cylX(0.012, 0.012, 14), m.bright(), at(s * Math.PI / 2, 0.38 * Math.PI, 0.08));
    if (/маска-1|maska-1|алтын|altyn|рысь|rys|вулкан|vulkan|к1с|k1s/.test(n) && !c.has('FaceCover')) {
      // Бронезабрало: верхняя и нижняя части сферы, между ними — смотровая щель
      const vz = new THREE.Group(); vz.position.set(0, a.skullY, a.skullZ); vz.scale.set(0.95, 1.25, 1.02); g.add(vz);
      const vm = m.paint(color); vm.side = THREE.DoubleSide;
      const r = 0.148, ph0 = Math.PI / 2 - 1.05;
      add(vz, new THREE.SphereGeometry(r, 40, 10, ph0, 2.1, 0.36 * Math.PI, 0.135 * Math.PI), vm);
      add(vz, new THREE.SphereGeometry(r, 40, 12, ph0, 2.1, 0.54 * Math.PI, 0.15 * Math.PI), vm);
      add(vz, new THREE.SphereGeometry(r - 0.004, 40, 3, ph0 + 0.2, 1.7, 0.495 * Math.PI, 0.045 * Math.PI), m.lens());
      for (const s of [-1, 1]) add(g, cylX(0.014, 0.016, 14), m.bright(), [s * (r * 0.95 + 0.006), a.skullY + 0.03, a.skullZ - 0.005]);
    }
  }
  return g;
}

function makeEarpiece(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const helmet = c.has('Headwear');
  if (/беруш|earplug|tep-|plug/.test(c.name.toLowerCase())) {
    // Активные беруши: корпус в ушной раковине
    for (const s of [-1, 1]) {
      add(g, new THREE.SphereGeometry(0.016, 14, 10), m.paint(0x6d5d45), [s * (a.headW + 0.004), a.skullY - 0.03, a.skullZ - 0.012]);
      add(g, rbox(0.012, 0.024, 0.02, 0.005), m.polymer(), [s * (a.headW + 0.014), a.skullY - 0.03, a.skullZ - 0.012]);
    }
    return g;
  }
  const shellMat = m.paint(m.pick([0x4a4f3a, 0x2a2b2c, 0x6d6450])), pad = m.rubber();
  const cupProfile = [[0, 0], [0.043, 0], [0.046, 0.008], [0.044, 0.028], [0.034, 0.042], [0, 0.046]].map(([x, y]) => new THREE.Vector2(x, y));
  const cupGeo = new THREE.LatheGeometry(cupProfile, 28);
  const cy = a.skullY - (helmet ? 0.04 : 0.028), cz = a.skullZ - 0.012, cx = a.headW + (helmet ? 0.017 : 0.006);
  for (const s of [-1, 1]) {
    add(g, cupGeo, shellMat, [s * (cx + 0.012), cy, cz], [0, 0, -s * Math.PI / 2]);
    add(g, new THREE.TorusGeometry(0.036, 0.011, 10, 28), pad, [s * (cx + 0.008), cy, cz], [0, Math.PI / 2, 0]);
    add(g, cylX(0.009, 0.01, 12), m.polymer(), [s * (cx + 0.06), cy + 0.012, cz + 0.01]); // кнопка громкости
    if (helmet) add(g, rbox(0.012, 0.06, 0.02, 0.004), m.polymer(), [s * (cx + 0.03), cy + 0.05, cz], [0, 0, s * 0.25]); // адаптер на рельсу
  }
  if (!helmet) {
    // Оголовье поверх головы
    const band = new THREE.TorusGeometry(1, 0.014, 8, 40, Math.PI);
    const rx = cx + 0.03, ry = a.top + 0.02 - cy;
    const t = add(g, band, m.polymer(), [0, cy, cz]); t.scale.set(rx, ry, 1.2);
    (t.geometry as THREE.BufferGeometry).scale(1, 1, 0.012 / 0.014);
  } else {
    // Затылочное оголовье под шлемом
    const t = add(g, new THREE.TorusGeometry(1, 0.012, 8, 40, Math.PI), m.polymer(), [0, cy - 0.02, cz], [Math.PI / 2, 0, 0]);
    t.scale.set(cx + 0.02, 0.105, 1);
    t.rotation.set(-Math.PI / 2, 0, 0);
  }
  // Микрофон на левой чашке
  add(g, ribbon([[cx + 0.04, cy - 0.02, cz + 0.02], [cx + 0.03, cy - 0.06, cz + 0.08], [0.05, cy - 0.08, a.skullZ + 0.12]], 0.006, 0.006, () => new THREE.Vector3(1, 0, 0), 12), m.polymer());
  add(g, new THREE.SphereGeometry(0.011, 12, 8), m.fabric(FABRIC.black), [0.045, cy - 0.08, a.skullZ + 0.122]);
  return g;
}

function makeFaceCover(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const n = c.name.toLowerCase();
  const head = c.b.geo.Head;
  const eyeY = a.skullY - 0.008;
  if (/welding|сварщ|сварочн|gorilla|горилл|ubey|убей/.test(n)) {
    // Маска сварщика: выпуклый щиток от лба до подбородка, тёмное окно, шарниры и оголовье
    const sh = new THREE.Group(); sh.position.set(0, a.skullY - 0.01, a.skullZ - 0.01); sh.scale.set(0.98, 1.3, 1.08); g.add(sh);
    const pm = m.paint(m.pick([0x4a4b3e, 0x5a4a32, 0x3b3f37])); pm.side = THREE.DoubleSide;
    add(sh, new THREE.SphereGeometry(0.15, 40, 16, Math.PI / 2 - 1.15, 2.3, 0.3 * Math.PI, 0.42 * Math.PI), pm);
    const win = add(g, rbox(0.11, 0.04, 0.01, 0.004), m.lens(), [0, eyeY + 0.004, a.skullZ - 0.01 + 0.155]);
    win.rotation.x = -0.05;
    add(g, rbox(0.13, 0.055, 0.008, 0.006), m.polymer(), [0, eyeY + 0.004, a.skullZ - 0.01 + 0.15]);
    for (const s of [-1, 1]) add(g, cylX(0.016, 0.014, 14), m.polymer(), [s * (0.15 * 0.98 * Math.sin(1.15) + 0.006), a.skullY - 0.0, a.skullZ - 0.01]);
    const band = add(g, new THREE.TorusGeometry(1, 0.01, 6, 40, Math.PI), m.polymer(), [0, a.skullY + 0.01, a.skullZ - 0.01], [-Math.PI / 2, 0, Math.PI]);
    band.scale.set(a.headW + 0.02, 0.11, 1);
    return g;
  }
  if (/balaclava|балаклав|shemagh|шемаг|bandana|бандан|scarf|шарф|neck|снуд/.test(n)) {
    const full = /balaclava|балаклав/.test(n);
    const eye = (x: number, y: number, z: number) => z > 0.02 && Math.abs(y - eyeY) < 0.024 && Math.abs(x) < 0.075;
    add(g, conform(head, (x, y, z) => full ? !eye(x, y, z) && y > a.skullY - 0.18 : y < eyeY - 0.03 && y > a.skullY - 0.18, 0.006),
      m.fabric(m.pick([FABRIC.black, FABRIC.olive, FABRIC.coyote, 0x2f3437])));
    return g;
  }
  // Защитная маска: пластина по лицу с прорезями для глаз
  const eye = (x: number, y: number) => Math.abs(y - eyeY) < 0.018 && Math.abs(x) > 0.008 && Math.abs(x) < 0.06;
  add(g, conform(head, (x, y, z) => z > 0.02 && y > a.skullY - 0.16 && y < a.top - 0.035 && !eye(x, y), 0.012), m.paint(m.pick([0x2a2c2e, 0x4b4f42, 0x6b6250])));
  return g;
}

function makeEyewear(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const y = a.skullY - 0.006, r = 0.118, cz = a.skullZ - 0.006;
  const lens = new THREE.CylinderGeometry(r, r, 0.036, 32, 1, true, -0.78, 1.56);
  const lm = m.lens(); lm.side = THREE.DoubleSide; lm.color.setHex(m.pick([0x0d1a22, 0x1d1a0c, 0x101010]));
  add(g, lens, lm, [0, y, cz]);
  const frame = m.polymer();
  // Верхняя дуга оправы и перемычка
  const arc = new THREE.TorusGeometry(r + 0.002, 0.004, 6, 32, 1.6);
  add(g, arc, frame, [0, y + 0.018, cz], [Math.PI / 2, 0, Math.PI / 2 - 0.8]);
  add(g, rbox(0.016, 0.012, 0.01, 0.004), frame, [0, y - 0.012, cz + r]);
  // Дужки к ушам
  for (const s of [-1, 1]) add(g, rbox(0.006, 0.01, 0.11, 0.003), frame, [s * (a.headW + 0.004), y + 0.012, cz + 0.03], [0, s * 0.06, 0]);
  return g;
}

/** Лямки бронежилета/разгрузки через плечо */
function shoulderStrap(x: number, front: number, back: number, lift: number, frontY: number, backY: number): V3[] {
  return [[x, frontY, front], [x, 1.43 + lift, 0.125 + lift], [x, 1.478 + lift, 0.08 + lift / 2], [x, 1.53 + lift, 0.04], [x, 1.555 + lift, 0],
    [x, 1.592 + lift, -0.06], [x, 1.575 + lift, -0.10], [x, 1.52 + lift, -0.145 - lift / 2], [x, backY, back]];
}

function makeArmor(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const col = m.pick([FABRIC.coyote, FABRIC.olive, FABRIC.khaki, FABRIC.multicam, FABRIC.ranger]);
  const cloth = m.fabric(col), dark = m.fabric(new THREE.Color(col).multiplyScalar(0.75).getHex(), 2), web = m.strap(new THREE.Color(col).multiplyScalar(0.82).getHex());
  const T = 0.046, fz = a.chestFront + 0.012 + T / 2, bz = a.chestBack - 0.012 - T / 2;
  const top = a.chestTop - 0.11, bot = a.waist - 0.06, h = top - bot, cy = (top + bot) / 2;
  add(g, rbox(0.29, h, T, 0.02, 4), cloth, [0, cy, fz], [-0.05, 0, 0]);
  add(g, rbox(0.3, h + 0.03, T, 0.02, 4), cloth, [0, cy + 0.02, bz], [0.04, 0, 0]);
  // Внутренние плиты чуть выступают по краю чехла
  add(g, rbox(0.25, h - 0.04, 0.012, 0.03), dark, [0, cy + 0.01, fz + T / 2 - 0.001], [-0.05, 0, 0]);
  // MOLLE-стропы спереди и сзади
  for (let i = 0; i < 4; i++) {
    const y = bot + 0.03 + i * 0.03;
    add(g, rbox(0.27, 0.011, 0.005, 0.002), web, [0, y, fz + T / 2 + 0.003 + (y - cy) * 0.05], [-0.05, 0, 0]);
    add(g, rbox(0.28, 0.011, 0.005, 0.002), web, [0, y + 0.03, bz - T / 2 - 0.003 + (y - cy) * 0.04], [0.04, 0, 0]);
  }
  // Ручка эвакуации сзади
  const handle = add(g, new THREE.TorusGeometry(0.035, 0.008, 8, 16, Math.PI), web, [0, top + 0.02, bz - 0.006], [0, 0, 0]);
  handle.scale.set(1.4, 0.8, 1);
  // Камербанд — лента вокруг пояса
  const cb = add(g, new THREE.CylinderGeometry(1, 1, 0.15, 40, 1, true), m.fabric(col, 4), [0, a.waist + 0.005, -0.004]);
  cb.scale.set(0.176, 1, 0.198); (cb.material as THREE.Material).side = THREE.DoubleSide;
  for (const s of [-1, 1]) {
    for (const dy of [-0.04, 0.0, 0.04]) {
      const st = add(g, new THREE.CylinderGeometry(1, 1, 0.012, 40, 1, true, s > 0 ? 0.6 : Math.PI + 0.6, Math.PI - 1.2), web, [0, a.waist + 0.005 + dy, -0.004]);
      st.scale.set(0.181, 1, 0.203);
    }
    add(g, ribbon(shoulderStrap(s * 0.105, fz - 0.005, bz + 0.005, 0.014, top - 0.01, top + 0.0), 0.052, 0.012), web);
    // Плечевые накладки
    add(g, ribbon(shoulderStrap(s * 0.105, 0.1, -0.1, 0.026, 1.47, 1.5).slice(2, 7), 0.06, 0.016), m.fabric(col));
  }
  // Подсумок-«админка» на груди и шеврон
  if (!c.has('TacticalVest')) add(g, rbox(0.15, 0.08, 0.025, 0.008), m.fabric(col, 5), [0, top - 0.06, fz + T / 2 + 0.012], [-0.05, 0, 0]);
  return g;
}

/** Изогнутый магазин АК в профиль (вдоль -Y, ширина ~0.05) */
function magShape(len = 0.2, curve = 0.06, w = 0.05) {
  const s = new THREE.Shape();
  s.moveTo(0, 0); s.lineTo(w, 0);
  s.quadraticCurveTo(w + curve * 0.3, -len * 0.55, w + curve, -len);
  s.lineTo(curve, -len - 0.012);
  s.quadraticCurveTo(curve * 0.3, -len * 0.5, 0, 0);
  return s;
}

function makeTacticalVest(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const armor = c.has('ArmorVest');
  if (c.plate) g.add(makeArmor(c));
  const col = m.pick([FABRIC.coyote, FABRIC.olive, FABRIC.khaki, FABRIC.multicam, FABRIC.ranger]);
  const pouch = m.fabric(col), pouch2 = m.fabric(col, 6), web = m.strap(new THREE.Color(col).multiplyScalar(0.8).getHex());
  const base = armor ? a.chestFront + 0.012 + 0.046 + 0.004 : a.bellyFront + 0.012;
  const rowY = armor ? a.waist + 0.03 : a.waist + 0.0;
  if (!armor) {
    // Основа разгрузки, лямки и пояс
    add(g, rbox(0.28, 0.16, 0.02, 0.01), pouch2, [0, rowY, base]);
    for (const s of [-1, 1]) add(g, ribbon(shoulderStrap(s * 0.1, base, a.chestBack - 0.01, 0.006, rowY + 0.06, rowY + 0.05), 0.045, 0.01), web);
    const belt = add(g, new THREE.CylinderGeometry(1, 1, 0.04, 40, 1, true), web, [0, rowY - 0.06, -0.004]); belt.scale.set(0.172, 1, base + 0.004);
  }
  // Ряд подсумков с торчащими магазинами
  const magMat = c.m.pick([m.plum(), m.polymer(), m.paint(0x3b3a33)]);
  const zf = base + 0.023;
  for (const x of [-0.084, 0, 0.084]) {
    add(g, rbox(0.074, 0.12, 0.046, 0.01), pouch, [x, rowY, zf]);
    add(g, rbox(0.074, 0.016, 0.004, 0.003), web, [x, rowY + 0.03, zf + 0.024]);
    for (const dx of [-0.017, 0.017]) {
      const mag = add(g, ext(magShape(0.14, 0.045, 0.03), 0.026, 0.002), magMat, [x + dx - 0.006, rowY + 0.115, zf - 0.006], [0, -Math.PI / 2, 0]);
      mag.scale.set(1, 1, 1);
    }
  }
  // Рация на левой стороне груди с антенной
  const rx = 0.09, ry = armor ? a.chestTop - 0.2 : rowY + 0.11, rz = (armor ? base : a.chestFront + 0.01) + 0.02;
  add(g, rbox(0.06, 0.09, 0.04, 0.008), pouch2, [rx, ry, rz]);
  add(g, rbox(0.05, 0.05, 0.032, 0.006), m.polymer(), [rx, ry + 0.06, rz]);
  add(g, new THREE.CylinderGeometry(0.004, 0.006, 0.17, 8), m.rubber(), [rx + 0.012, ry + 0.17, rz], [0, 0, -0.08]);
  add(g, new THREE.CylinderGeometry(0.006, 0.006, 0.012, 12), m.bright(), [rx - 0.01, ry + 0.09, rz]);
  // Аптечка справа с красным крестом
  const mx = -0.09;
  add(g, rbox(0.075, 0.075, 0.04, 0.012), pouch2, [mx, ry, rz]);
  const red = m.fabric(0x8e2a22);
  add(g, rbox(0.032, 0.01, 0.004, 0.002), red, [mx, ry, rz + 0.021]);
  add(g, rbox(0.01, 0.032, 0.004, 0.002), red, [mx, ry, rz + 0.021]);
  // Сброс на правом бедре сзади
  const dump = add(g, new THREE.SphereGeometry(1, 18, 14), m.fabric(col, 7), [-0.17, a.hips + 0.07, -0.05]);
  dump.scale.set(0.045, 0.075, 0.075);
  add(g, rbox(0.06, 0.02, 0.09, 0.006), web, [-0.168, a.hips + 0.135, -0.05]);
  // Гранатный подсумок слева
  add(g, rbox(0.05, 0.075, 0.045, 0.014), pouch2, [0.16, rowY - 0.005, armor ? 0.15 : 0.11]);
  return g;
}

function makeBackpack(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const col = m.pick([FABRIC.olive, FABRIC.coyote, FABRIC.ranger, FABRIC.khaki, FABRIC.black]);
  const main = m.fabric(col), dark = m.fabric(new THREE.Color(col).multiplyScalar(0.78).getHex(), 3), web = m.strap(new THREE.Color(col).multiplyScalar(0.7).getHex());
  const zb = (c.has('ArmorVest') ? a.chestBack - 0.012 - 0.046 : a.chestBack) - 0.012;
  const D = 0.17, W = 0.31, H = 0.44, cy = a.chestTop - 0.1 - H / 2 + 0.03, cz = zb - D / 2;
  add(g, rbox(W, H, D, 0.05, 4), main, [0, cy, cz]);
  add(g, rbox(W - 0.01, 0.07, D + 0.01, 0.03), dark, [0, cy + H / 2 - 0.01, cz - 0.004], [0.08, 0, 0]); // клапан
  add(g, rbox(0.22, 0.2, 0.05, 0.022), dark, [0, cy - 0.08, zb - D - 0.018]); // передний карман
  add(g, rbox(0.16, 0.012, 0.004, 0.003), web, [0, cy + 0.005, zb - D - 0.045]);
  for (const s of [-1, 1]) {
    add(g, rbox(0.055, 0.21, 0.11, 0.022), dark, [s * (W / 2 + 0.02), cy - 0.08, cz]); // боковые карманы
    add(g, rbox(0.004, 0.3, 0.012, 0.002), web, [s * 0.07, cy + 0.02, zb - D - 0.002]); // стяжки
  }
  for (const dy of [0.06, 0.13]) add(g, rbox(W + 0.006, 0.014, 0.004, 0.003), web, [0, cy + dy, zb - D - 0.002]);
  const grab = add(g, new THREE.TorusGeometry(0.03, 0.007, 8, 16, Math.PI), web, [0, cy + H / 2 + 0.025, zb - 0.02]);
  grab.rotation.set(0, Math.PI / 2, 0);
  // Лямки через плечи, грудная перемычка
  const front = (c.has('ArmorVest') ? a.chestFront + 0.012 + 0.046 : a.chestFront) + 0.012;
  const lift = c.has('ArmorVest') ? 0.04 : 0.012;
  for (const s of [-1, 1]) {
    const pts = shoulderStrap(s * 0.135, front, zb - 0.01, lift, a.chestTop - 0.25, cy + H / 2 - 0.08);
    pts[0] = [s * 0.13, a.chestTop - 0.29, front + 0.004];
    add(g, ribbon(pts, 0.05, 0.016), dark);
  }
  add(g, rbox(0.25, 0.018, 0.008, 0.003), web, [0, a.chestTop - 0.2, front + 0.016]);
  add(g, rbox(0.03, 0.028, 0.012, 0.004), m.polymer(), [0, a.chestTop - 0.2, front + 0.022]);
  return g;
}

/** Длинноствольное оружие в профиль: дуло по +X, верх по +Y, начало координат у спускового крючка */
function makeGun(name: string, m: Mats) {
  const kind = gunKind(name), g = new THREE.Group();
  const steel = m.steel(), dark = m.polymer(), bright = m.bright(), rub = m.rubber();
  const furn = kind === 'rifle' || kind === 'dmr' || kind === 'mg' ? m.pick([m.wood(), m.plum(), dark]) : dark;
  const ak = kind === 'rifle' || kind === 'mg' || kind === 'dmr' || kind === 'shotgun';
  const rec = kind === 'smg' ? 0.22 : kind === 'pump' ? 0.25 : 0.31; // длина ствольной коробки
  const r0 = -0.14, r1 = r0 + rec;
  const L = { rifle: 0.415, ar: 0.37, dmr: 0.62, smg: 0.15, mg: 0.59, shotgun: 0.43, pump: 0.5 }[kind];
  const bR = kind === 'shotgun' || kind === 'pump' ? 0.0135 : kind === 'mg' || kind === 'dmr' ? 0.012 : 0.0105;
  const mz = r1 + L;
  const side = (x: number, y: number, geo: () => THREE.BufferGeometry, mat: THREE.Material, z = 0.021) => { for (const s of [-1, 1]) add(g, geo(), mat, [x, y, s * z]); };

  // Ствольная коробка: профиль, крышка, колодка прицела или планка, окно выброса, заклёпки
  if (kind === 'pump') {
    add(g, rbox(rec, 0.066, 0.04, 0.012, 4), steel, [r0 + rec / 2, 0.0, 0]);
    side(r0 + rec * 0.6, 0.01, () => rbox(0.07, 0.018, 0.004, 0.003), rub);
  } else {
    add(g, ext(shp([[r0, -0.034], [r1, -0.034], [r1, 0.026], [r0 + 0.012, 0.026], [r0, 0.016]]), 0.038, 0.003), steel);
    add(g, rbox(rec - 0.05, 0.02, 0.036, 0.009, 4), steel, [r0 + (rec - 0.05) / 2 + 0.006, 0.034, 0]);
    if (ak) add(g, ext(shp([[r1 - 0.05, 0.026], [r1, 0.026], [r1, 0.05], [r1 - 0.032, 0.05]]), 0.028, 0.003), steel);
    else add(g, rbox(rec + 0.02, 0.012, 0.024, 0.002), dark, [r0 + rec / 2, 0.05, 0]);
    side(r0 + rec * 0.58, 0.012, () => rbox(0.075, 0.016, 0.004, 0.002), rub);
    for (const x of [r0 + 0.03, r1 - 0.03, r1 - 0.12]) side(x, -0.022, () => new THREE.CylinderGeometry(0.0032, 0.0032, 0.004, 8).rotateX(Math.PI / 2), bright, 0.0215);
    if (ak) side(r0 + rec * 0.64, -0.002, () => rbox(0.11, 0.011, 0.004, 0.003).rotateZ(-0.07), steel, 0.023);
    add(g, cylX(0.006, 0.07, 8).rotateY(Math.PI / 2), bright, [r0 + rec * 0.78, 0.018, 0]);
  }
  // Пистолетная рукоять, спусковая скоба и крючок
  if (kind !== 'pump') add(g, ext(shp([[-0.012, -0.033], [0.018, -0.033], [-0.012, -0.145], [-0.052, -0.138]]), 0.028, 0.006), kind === 'rifle' || kind === 'mg' ? furn : dark);
  add(g, new THREE.TorusGeometry(0.024, 0.0032, 6, 18, Math.PI), steel, [0.042, -0.034, 0], [0, 0, Math.PI]);
  add(g, rbox(0.005, 0.022, 0.006, 0.002), steel, [0.036, -0.045, 0], [0, 0, 0.3]);
  // Магазин
  const magMat = kind === 'rifle' || kind === 'mg' ? m.pick([m.plum(), dark, m.paint(0x56301e)]) : dark;
  const MAG: Partial<Record<GunKind, [number, number, number]>> = {
    rifle: [0.2, 0.085, 0.055], mg: [0.27, 0.13, 0.055], ar: [0.18, 0.03, 0.046], smg: [0.16, 0.012, 0.034], dmr: [0.1, 0.025, 0.055], shotgun: [0.12, 0.035, 0.075],
  };
  if (MAG[kind]) {
    const [len, curve, w] = MAG[kind];
    add(g, ext(magShape(len, curve, w), 0.026, 0.003), magMat, [0.072, -0.031, 0]);
    if (kind === 'rifle' || kind === 'mg') for (const k of [0.3, 0.6]) side(0.072 + w / 2 + curve * k * k + 0.004, -0.031 - len * k, () => rbox(w * 0.8, 0.006, 0.004, 0.002), magMat, 0.016);
  }
  // Цевьё, газовая трубка и газовый блок
  const hg = kind === 'smg' ? 0.12 : kind === 'dmr' ? 0.24 : 0.2;
  if (kind === 'pump') {
    add(g, cylX(0.012, L * 0.85, 14), steel, [r1 + L * 0.425, -0.024, 0]);
    add(g, rbox(0.15, 0.042, 0.05, 0.016, 4), dark, [r1 + 0.13, -0.024, 0]);
    for (let i = 0; i < 5; i++) add(g, rbox(0.006, 0.044, 0.052, 0.002), rub, [r1 + 0.08 + i * 0.025, -0.024, 0]);
  } else if (ak) {
    add(g, ext(shp([[r1, -0.031], [r1 + hg, -0.026], [r1 + hg + 0.004, 0.012], [r1, 0.014]]), 0.046, 0.006), furn);
    for (let i = 0; i < 3; i++) side(r1 + 0.05 + i * 0.05, -0.008, () => rbox(0.03, 0.008, 0.004, 0.003), rub, 0.026);
    add(g, rbox(hg * 0.72, 0.024, 0.04, 0.011), furn, [r1 + hg * 0.38, 0.033, 0]);
    add(g, cylX(0.0095, hg * 0.32, 12), steel, [r1 + hg * 0.86, 0.033, 0]);
    add(g, ext(shp([[0, -0.013], [0.035, -0.013], [0.035, 0.044], [0.008, 0.046]]), 0.028, 0.003), steel, [r1 + hg + 0.01, 0, 0]);
  } else {
    add(g, rbox(hg, 0.058, 0.05, 0.01, 4), dark, [r1 + hg / 2 + 0.005, 0.006, 0]);
    add(g, rbox(hg, 0.01, 0.024, 0.002), steel, [r1 + hg / 2 + 0.005, 0.04, 0]);
    for (let i = 0; i < 3; i++) side(r1 + 0.04 + i * 0.05, 0.006, () => rbox(0.028, 0.014, 0.004, 0.003), rub, 0.026);
  }
  // Ствол, сошки, мушка, ДТК
  add(g, cylX(bR, L + 0.02, 14), steel, [r1 + L / 2, 0.0, 0]);
  if (kind === 'mg') side(r1 + hg + 0.16, -0.022, () => cylX(0.0045, 0.22, 8), steel, 0.012);
  if (kind !== 'pump') add(g, ext(shp([[0, -0.012], [0.032, -0.012], [0.026, 0.048], [0.01, 0.048]]), 0.02, 0.002), steel, [mz - 0.06, 0, 0]);
  if (kind === 'shotgun' || kind === 'pump') add(g, cylX(bR + 0.004, 0.04, 16), steel, [mz + 0.02, 0, 0]);
  else {
    add(g, cylX(0.0155, 0.078, 16), steel, [mz + 0.039, 0, 0]);
    for (let i = 0; i < 3; i++) add(g, rbox(0.011, 0.005, 0.034, 0.002), rub, [mz + 0.022 + i * 0.019, 0.012, 0]);
  }
  // Приклад
  if (kind === 'smg') {
    for (const y of [0.014, -0.028]) add(g, cylX(0.005, 0.2, 8), steel, [r0 - 0.1, y, 0]);
    add(g, rbox(0.016, 0.1, 0.032, 0.006), dark, [r0 - 0.205, -0.02, 0]);
  } else if (kind === 'ar') {
    add(g, cylX(0.015, 0.2, 14), dark, [r0 - 0.09, 0.008, 0]);
    add(g, ext(shp([[r0 - 0.12, 0.028], [r0 - 0.25, 0.03], [r0 - 0.256, -0.09], [r0 - 0.22, -0.093], [r0 - 0.12, -0.012]]), 0.04, 0.006), dark);
  } else if (kind === 'dmr') {
    const st = shp([[r0, 0.02], [r0 - 0.27, 0.004], [r0 - 0.276, -0.12], [r0 - 0.2, -0.116], [r0 - 0.07, -0.062], [r0, -0.032]]);
    st.holes.push(shp([[r0 - 0.07, -0.004], [r0 - 0.2, -0.014], [r0 - 0.2, -0.074], [r0 - 0.085, -0.04]]) as unknown as THREE.Path);
    add(g, ext(st, 0.036, 0.005), furn);
  } else if (kind === 'pump') {
    add(g, ext(shp([[r0, 0.02], [r0 - 0.3, -0.004], [r0 - 0.304, -0.125], [r0 - 0.27, -0.13], [r0 - 0.07, -0.06], [r0, -0.03]]), 0.032, 0.005), m.pick([m.wood(), dark]));
  } else {
    add(g, ext(shp([[r0, 0.024], [r0 - 0.25, 0.008], [r0 - 0.256, -0.104], [r0 - 0.22, -0.11], [r0, -0.031]]), 0.036, 0.005), kind === 'shotgun' ? dark : furn);
  }
  if (kind !== 'smg') add(g, rbox(0.012, 0.12, 0.04, 0.004), rub, [kind === 'pump' ? r0 - 0.305 : kind === 'dmr' ? r0 - 0.278 : r0 - 0.257, kind === 'pump' ? -0.066 : -0.05, 0]);
  // Прицел: оптика у СВД/РПК, коллиматор у остальных, у помпы — только мушка
  if (kind === 'dmr') {
    add(g, rbox(0.08, 0.03, 0.03, 0.005), dark, [r0 + rec * 0.45, 0.06, 0]);
    add(g, cylX(0.0135, 0.25, 18), dark, [r0 + rec * 0.45, 0.095, 0]);
    add(g, new THREE.CylinderGeometry(0.023, 0.0135, 0.06, 18).rotateZ(-Math.PI / 2), dark, [r0 + rec * 0.45 + 0.15, 0.095, 0]);
    add(g, cylX(0.02, 0.05, 18), rub, [r0 + rec * 0.45 - 0.14, 0.095, 0]);
    add(g, new THREE.CylinderGeometry(0.011, 0.011, 0.026, 12), dark, [r0 + rec * 0.45, 0.118, 0]);
    add(g, cylX(0.011, 0.026, 12).rotateY(Math.PI / 2), dark, [r0 + rec * 0.45, 0.095, 0.02]);
    add(g, new THREE.CircleGeometry(0.02, 18).rotateY(Math.PI / 2), m.lens(), [r0 + rec * 0.45 + 0.181, 0.095, 0]);
  } else if (kind !== 'pump') {
    const y = ak ? 0.064 : 0.062, x = r0 + rec * 0.5;
    add(g, rbox(0.06, 0.02, 0.03, 0.004), dark, [x, y - 0.012, 0]);
    add(g, rbox(0.055, 0.04, 0.032, 0.01, 4), dark, [x, y + 0.016, 0]);
    add(g, new THREE.CircleGeometry(0.012, 18).rotateY(Math.PI / 2), m.lens(), [x + 0.0285, y + 0.018, 0]);
  }
  return g;
}

function makePrimary(c: Ctx) {
  const a = anchors(c.b), g = new THREE.Group();
  const gun = makeGun(c.name, c.m);
  const bb = new THREE.Box3().setFromObject(gun);
  // В опущенной левой руке за рукоять: дуло вниз и к ногам, магазин наружу (силуэт читается на фоне).
  // Длинное оружие держим положе, чтобы дуло не упиралось в пол.
  const grip = new THREE.Vector3(-0.025, -0.09, 0);
  const phi = Math.asin(Math.min(0.97, (a.handL.y - 0.1) / (bb.max.x - grip.x)));
  gun.rotation.set(0, Math.PI, phi, 'ZYX');
  grip.applyEuler(gun.rotation);
  gun.position.set(a.handL.x - grip.x - 0.02, a.handL.y - grip.y, a.handL.z + 0.075);
  g.add(gun);
  // Ремень: от приклада через левое плечо и по спине к правому боку
  gun.updateMatrix();
  const butt = new THREE.Vector3(-0.38, -0.02, 0.02).applyMatrix4(gun.matrix);
  const front = (c.has('ArmorVest') ? a.chestFront + 0.06 : a.chestFront) + (c.has('TacticalVest') ? 0.05 : 0.012);
  const back = (c.has('ArmorVest') ? a.chestBack - 0.06 : a.chestBack) - (c.has('Backpack') ? 0.18 : 0.012);
  add(g, ribbon([[butt.x, butt.y, butt.z], [0.17, a.chestTop - 0.2, front - 0.02], [0.15, a.chestTop - 0.08, front - 0.03], [0.14, 1.6 + (c.has('Backpack') ? 0.03 : 0), -0.02],
    [0.06, a.chestTop - 0.15, back], [-0.12, a.waist, back + 0.03], [-0.17, a.hips + 0.05, -0.04]], 0.032, 0.006), c.m.strap(0x2a2c26));
  return g;
}

function makeSecondary(c: Ctx) {
  const a = anchors(c.b), g = new THREE.Group();
  const gun = makeGun(c.name, c.m);
  const back = (c.has('ArmorVest') ? a.chestBack - 0.058 : a.chestBack) - (c.has('Backpack') ? 0.2 : 0.012) - 0.03;
  gun.position.set(0.0, a.waist + 0.12, back);
  gun.rotation.set(0, Math.PI, 0.78);
  g.add(gun);
  // Ремень через грудь
  const front = (c.has('ArmorVest') ? a.chestFront + 0.058 : a.chestFront) + (c.has('TacticalVest') ? 0.05 : 0.01);
  add(g, ribbon([[-0.14, a.chestTop - 0.05, back + 0.02], [-0.12, 1.6, -0.03], [-0.1, a.chestTop - 0.13, front], [0.12, a.waist + 0.02, front - 0.01], [0.18, a.waist - 0.02, 0.0], [0.15, a.waist, back + 0.02]], 0.03, 0.006), c.m.strap(0x2a2c26));
  return g;
}

function makePistol(m: Mats) {
  const g = new THREE.Group();
  add(g, ext(shp([[0, 0], [0.175, 0], [0.175, 0.03], [0.005, 0.03]]), 0.026, 0.003), m.steel());
  add(g, ext(shp([[0.01, -0.016], [0.15, -0.016], [0.15, 0.0], [0.01, 0.0]]), 0.024, 0.002), m.polymer());
  add(g, ext(shp([[-0.002, -0.006], [0.036, -0.006], [0.012, -0.115], [-0.032, -0.108]]), 0.03, 0.005), m.pick([m.polymer(), m.wood(), m.rubber()]));
  return g;
}

function makeHolster(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const x = a.thighOut - 0.03, top = a.thighTop - 0.16, z = -0.005;
  const p = makePistol(m);
  p.position.set(x, top, z); p.rotation.set(0, -Math.PI / 2, -Math.PI / 2); g.add(p);
  const hol = add(g, ext(shp([[0.02, -0.024], [0.2, -0.024], [0.205, 0.036], [0.03, 0.045], [0.0, 0.02]]), 0.04, 0.007), m.polymer(), [x, top, z], [0, -Math.PI / 2, -Math.PI / 2]);
  hol.scale.set(1, 1, 1);
  // Платформа на бедро и ремешки
  const web = m.strap(m.pick([0x1d1e1b, 0x26291f, 0x2c2822]));
  add(g, rbox(0.012, 0.2, 0.07, 0.006), m.fabric(0x2a2b26), [a.thighOut - 0.008, top - 0.1, z + 0.005]);
  // Ремешки — лентами вплотную к бедру: сечение ноги на этой высоте берём из самого меша
  for (const dy of [-0.06, -0.15]) {
    const y = top + dy, P = c.b.geo.RightLeg.attributes.position;
    let x0 = 9, x1 = -9, z0 = 9, z1 = -9;
    for (let i = 0; i < P.count; i++) {
      if (Math.abs(P.getY(i) - y) > 0.025) continue;
      x0 = Math.min(x0, P.getX(i)); x1 = Math.max(x1, P.getX(i)); z0 = Math.min(z0, P.getZ(i)); z1 = Math.max(z1, P.getZ(i));
    }
    if (x0 > x1) continue;
    const t = add(g, new THREE.CylinderGeometry(1, 1, 0.02, 40, 1, true), web, [(x0 + x1) / 2, y, (z0 + z1) / 2]);
    t.scale.set((x1 - x0) / 2 + 0.004, 1, (z1 - z0) / 2 + 0.004);
  }
  add(g, ribbon([[a.thighOut - 0.008, top + 0.0, z], [a.thighOut - 0.004, a.thighTop + 0.0, 0.0], [-0.16, a.hips + 0.08, 0.02]], 0.03, 0.006, () => new THREE.Vector3(-1, 0, 0), 10), web);
  return g;
}

function makeScabbard(c: Ctx) {
  const a = anchors(c.b), m = c.m, g = new THREE.Group();
  const n = c.name.toLowerCase();
  if (/кувалд|sledge|молот|hammer|топор|axe|tomahawk|томагавк|тесак|cleaver|machete|мачете/.test(n)) {
    // Ударное оружие в правой руке: рукоять вертикально через кисть
    const axe = /топор|axe|tomahawk|томагавк|тесак|cleaver|machete|мачете/.test(n);
    const h = a.hand, len = axe ? 0.45 : 0.78;
    add(g, new THREE.CylinderGeometry(0.015, 0.017, len, 12), axe ? m.polymer() : m.wood(), [h.x, h.y - len / 2 + 0.12, h.z]);
    const hy = h.y - len + 0.14;
    if (axe) add(g, ext(shp([[0, 0.03], [0.1, 0.06], [0.11, -0.06], [0, -0.02]]), 0.008, 0.002), m.steel(), [h.x, hy, h.z + 0.01], [0, -Math.PI / 2, 0]);
    else add(g, rbox(0.085, 0.085, 0.22, 0.012), m.steel(), [h.x, hy, h.z]);
    return g;
  }
  // Нож в ножнах на разгрузке (рукоятью вниз) или на поясе
  const onVest = c.has('ArmorVest') || c.has('TacticalVest');
  const k = new THREE.Group();
  add(k, ext(shp([[-0.019, 0], [0.019, 0], [0.013, -0.17], [0, -0.195], [-0.013, -0.17]]), 0.016, 0.004), m.polymer());
  add(k, rbox(0.05, 0.012, 0.02, 0.004), m.steel(), [0, 0.006, 0]);
  add(k, rbox(0.026, 0.1, 0.022, 0.01), m.pick([m.rubber(), m.wood(), m.paint(0x5d5440)]), [0, 0.06, 0]);
  if (onVest) {
    const z = (c.has('ArmorVest') ? a.chestFront + 0.06 : a.bellyFront + 0.03) + 0.012;
    k.position.set(0.13, a.chestTop - 0.2, z); k.rotation.set(0, 0, Math.PI - 0.5);
  } else {
    k.position.set(0.16, a.hips + 0.02, 0.06); k.rotation.set(0, 0.6, 0.15);
  }
  g.add(k);
  return g;
}

const own = (o: object, k: string) => Object.prototype.hasOwnProperty.call(o, k);
const BUILDERS: Record<string, (c: Ctx) => THREE.Object3D> = {
  Headwear: makeHelmet, Earpiece: makeEarpiece, FaceCover: makeFaceCover, Eyewear: makeEyewear,
  ArmorVest: makeArmor, TacticalVest: makeTacticalVest, Backpack: makeBackpack,
  FirstPrimaryWeapon: makePrimary, SecondPrimaryWeapon: makeSecondary, Holster: makeHolster, Scabbard: makeScabbard,
};

// --- «Рентген»-материал тела ------------------------------------------------------------------------------------------

const XRAY_VERT = `varying vec3 vN; varying vec3 vV;
void main() { vec4 mv = modelViewMatrix * vec4(position, 1.0); vN = normalize(normalMatrix * normal); vV = -mv.xyz; gl_Position = projectionMatrix * mv; }`;
const XRAY_FRAG = `uniform vec3 uBase; uniform vec3 uRim; uniform float uOpacity; uniform float uGlow;
varying vec3 vN; varying vec3 vV;
void main() {
  vec3 n = normalize(vN); vec3 v = normalize(vV);
  float f = 1.0 - clamp(dot(n, v), 0.0, 1.0);
  float rim = pow(f, 2.6);
  float d = max(dot(n, normalize(vec3(0.45, 0.75, 0.5))), 0.0);
  vec3 col = uBase * (0.28 + 0.6 * d) + uRim * rim * (1.3 + uGlow);
  gl_FragColor = vec4(col, (0.13 + 0.1 * d + rim * 0.8 + uGlow * 0.12) * uOpacity);
  #include <colorspace_fragment>
}`;
const BODY_BASE = 0x5d9fd6, BODY_RIM = 0xa9e1ff, HOVER_BASE = 0xd9772f, HOVER_RIM = 0xffb36b;

function xrayMaterial() {
  return new THREE.ShaderMaterial({
    vertexShader: XRAY_VERT, fragmentShader: XRAY_FRAG, transparent: true, depthWrite: false, depthFunc: THREE.LessEqualDepth,
    uniforms: { uBase: { value: new THREE.Color(BODY_BASE) }, uRim: { value: new THREE.Color(BODY_RIM) }, uOpacity: { value: 0 }, uGlow: { value: 0 } },
  });
}

/**
 * Минимальный разбор GLB вместо GLTFLoader (−60 КБ в чанке): только геометрия — позиции, нормали, индексы
 * и трансформации узлов. Понимает квантование (KHR_mesh_quantization: целые нормализованные атрибуты).
 * Возвращает геометрии в мировых координатах по именам узлов.
 */
export function parseGlb(buf: ArrayBuffer): Record<string, THREE.BufferGeometry> {
  const bad = (msg: string): never => { throw new Error('GLB: ' + msg); };
  if (buf.byteLength < 20) bad('слишком короткий');
  const dv = new DataView(buf);
  if (dv.getUint32(0, true) !== 0x46546c67) bad('не GLB');
  let json: any = null, bin: DataView | null = null;
  for (let off = 12; off + 8 <= buf.byteLength;) {
    const len = dv.getUint32(off, true), type = dv.getUint32(off + 4, true);
    if (off + 8 + len > buf.byteLength) bad('чанк длиннее файла');
    if (type === 0x4e4f534a) json = JSON.parse(new TextDecoder().decode(new Uint8Array(buf, off + 8, len)));
    else if (type === 0x004e4942) bin = new DataView(buf, off + 8, len);
    off += 8 + len;
  }
  if (!json || !bin) bad('нет данных');
  const unknown = (json.extensionsRequired || []).filter((e: string) => e !== 'KHR_mesh_quantization');
  if (unknown.length) bad('не поддерживается: ' + unknown.join(', '));
  const B = bin!;
  const SIZE: Record<string, number> = { SCALAR: 1, VEC2: 2, VEC3: 3, VEC4: 4 };
  const READ: Record<number, [number, (o: number) => number, number]> = {
    5120: [1, (o) => B.getInt8(o), 127], 5121: [1, (o) => B.getUint8(o), 255], 5122: [2, (o) => B.getInt16(o, true), 32767],
    5123: [2, (o) => B.getUint16(o, true), 65535], 5125: [4, (o) => B.getUint32(o, true), 0], 5126: [4, (o) => B.getFloat32(o, true), 0],
  };
  // Читает accessor в out (Float32Array для атрибутов, Uint32Array для индексов), не выходя за bufferView
  const read = <T extends Float32Array | Uint32Array>(i: number, make: (n: number) => T, comps?: number): T => {
    const a = json.accessors?.[i], bv = a && json.bufferViews?.[a.bufferView];
    if (!a || !bv) bad(`нет accessor ${i}`);
    const n = SIZE[a.type], rd = READ[a.componentType];
    if (!n || !rd) bad(`неизвестный тип accessor ${i}: ${a.type}/${a.componentType}`);
    const [bytes, get, max] = rd, k = comps || n;
    if (k > n) bad(`accessor ${i}: мало компонент`);
    const stride = bv.byteStride || n * bytes, start = (bv.byteOffset || 0) + (a.byteOffset || 0);
    const count = a.count | 0, viewEnd = Math.min((bv.byteOffset || 0) + (bv.byteLength || 0), B.byteLength);
    if (count < 0 || (count > 0 && start + (count - 1) * stride + n * bytes > viewEnd)) bad(`accessor ${i} выходит за bufferView`);
    const out = make(count * k);
    for (let e = 0; e < count; e++) for (let c = 0; c < k; c++) {
      const v = get(start + e * stride + c * bytes);
      out[e * k + c] = a.normalized && max ? Math.max(v / max, -1) : v;
    }
    return out;
  };
  const f32 = (n: number) => new Float32Array(n), u32 = (n: number) => new Uint32Array(n);
  const result: Record<string, THREE.BufferGeometry> = {};
  const seen = new Set<number>();
  const walk = (ni: number, parent: THREE.Matrix4) => {
    if (seen.has(ni)) bad(`узел ${ni} встречается дважды (цикл)`);
    seen.add(ni);
    const node = json.nodes?.[ni], local = new THREE.Matrix4();
    if (!node) bad(`нет узла ${ni}`);
    if (node.matrix) local.fromArray(node.matrix);
    else local.compose(new THREE.Vector3(...(node.translation || [0, 0, 0])), new THREE.Quaternion(...(node.rotation || [0, 0, 0, 1])), new THREE.Vector3(...(node.scale || [1, 1, 1])));
    const world = parent.clone().multiply(local);
    if (node.mesh !== undefined) {
      const prim = json.meshes?.[node.mesh]?.primitives?.[0], g = new THREE.BufferGeometry();
      if (!prim) bad(`нет меша ${node.mesh}`);
      const pos = read(prim.attributes.POSITION, f32, 3), verts = pos.length / 3;
      g.setAttribute('position', new THREE.BufferAttribute(pos, 3));
      if (prim.attributes.NORMAL !== undefined) {
        const nor = read(prim.attributes.NORMAL, f32, 3);
        if (nor.length !== pos.length) bad('число нормалей не совпадает с вершинами');
        g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
      }
      if (prim.indices !== undefined) {
        const idx = read(prim.indices, u32, 1);
        for (let i = 0; i < idx.length; i++) if (idx[i] >= verts) bad('индекс за пределами вершин');
        g.setIndex(new THREE.BufferAttribute(idx, 1));
      }
      g.applyMatrix4(world);
      if (!g.attributes.normal) g.computeVertexNormals(); // нормали applyMatrix4 сам приводит к единичной длине
      result[node.name || json.meshes[node.mesh].name || `mesh${ni}`] = g;
    }
    for (const c of node.children || []) walk(c, world);
  };
  for (const ni of json.scenes?.[json.scene || 0]?.nodes || []) walk(ni, new THREE.Matrix4());
  return result;
}

function decodeGlb(dataUrl: string) {
  const s = atob(dataUrl.slice(dataUrl.indexOf(',') + 1));
  const out = new Uint8Array(s.length);
  for (let i = 0; i < s.length; i++) out[i] = s.charCodeAt(i);
  return out.buffer;
}

const reducedMotion = () => { try { return matchMedia('(prefers-reduced-motion: reduce)').matches; } catch { return false; } };

export default function Boss3D({ name, health, gear = [] }: { name: string; health: Health; gear?: GearPiece[] }) {
  const wrapRef = useRef<HTMLDivElement>(null);
  const labelRefs = useRef<Record<string, HTMLDivElement | null>>({});
  const leaderRefs = useRef<Record<string, SVGLineElement | null>>({});
  const dotRefs = useRef<Record<string, SVGCircleElement | null>>({});
  const apiRef = useRef<{ setBoss: (h: Health, gear: GearPiece[]) => void; showGear: (v: boolean) => void } | null>(null);
  const [hover, setHover] = useState<string | null>(null);
  const [state, setState] = useState<'load' | 'ok' | 'error' | 'nogl'>('load');
  const [gearOn, setGearOn] = useState(true);

  useEffect(() => {
    const wrap = wrapRef.current!;
    let renderer: THREE.WebGLRenderer;
    try {
      renderer = new THREE.WebGLRenderer({ antialias: true, alpha: true });
    } catch {
      setState('nogl');
      return;
    }
    let alive = true;
    renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 2));
    renderer.toneMapping = THREE.NeutralToneMapping; renderer.toneMappingExposure = 1.15;
    renderer.domElement.className = 'boss3d-canvas';
    wrap.prepend(renderer.domElement);

    const scene = new THREE.Scene();
    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    const envTex = pmrem.fromScene(room, 0.04).texture;
    room.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
    scene.environment = envTex; scene.environmentIntensity = 0.9;
    const camera = new THREE.PerspectiveCamera(30, 1, 0.1, 50);
    camera.position.set(0, 1.45, 5);

    // Свет: ключевой тёплый, заполняющий холодный, два контровых сзади
    scene.add(new THREE.HemisphereLight(0xcfe2ff, 0x1a1c1e, 0.5));
    const key = new THREE.DirectionalLight(0xfff0dc, 2.6); key.position.set(2.5, 4, 3); scene.add(key);
    const fill = new THREE.DirectionalLight(0x9fc4ff, 0.7); fill.position.set(-3, 1.5, 2); scene.add(fill);
    const rimL = new THREE.DirectionalLight(0xa8d8ff, 2.2); rimL.position.set(-2, 3, -4); scene.add(rimL);
    const rimR = new THREE.DirectionalLight(0xffe2c0, 1.2); rimR.position.set(3, 2, -3); scene.add(rimR);

    // Пол: мягкая тень, слабое свечение и тонкое кольцо
    const disc = (r: number, alpha: number, color: number, power: number) => new THREE.Mesh(new THREE.CircleGeometry(r, 64), new THREE.ShaderMaterial({
      transparent: true, depthWrite: false,
      uniforms: { uC: { value: new THREE.Color(color) }, uA: { value: alpha } },
      vertexShader: 'varying vec2 vUv; void main() { vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }',
      fragmentShader: `uniform vec3 uC; uniform float uA; varying vec2 vUv; void main() { float r = length(vUv - 0.5) * 2.0; gl_FragColor = vec4(uC, uA * pow(clamp(1.0 - r, 0.0, 1.0), ${power.toFixed(1)})); }`,
    }));
    const glow = disc(1.1, 0.16, 0x7fc4ff, 1.5); glow.rotation.x = -Math.PI / 2; glow.position.y = 0.004; scene.add(glow);
    const shadow = disc(0.5, 0.75, 0x000000, 1.2); shadow.rotation.x = -Math.PI / 2; shadow.position.y = 0.008; scene.add(shadow);
    const ring = new THREE.Mesh(new THREE.RingGeometry(0.845, 0.855, 96), new THREE.MeshBasicMaterial({ color: 0x9fd2ff, transparent: true, opacity: 0.35, side: THREE.DoubleSide, depthWrite: false }));
    ring.rotation.x = -Math.PI / 2; ring.position.y = 0.012; scene.add(ring);

    const body = new THREE.Group(); scene.add(body);
    const meshes: Partial<Record<PartId, THREE.Mesh>> = {};
    const centers: Partial<Record<PartId, THREE.Vector3>> = {};
    let bodyData: Body | null = null;

    const gearGroup = new THREE.Group(); scene.add(gearGroup);
    let gearMats: THREE.MeshStandardMaterial[] = [];
    let pending: GearPiece[] = [];
    const setGear = (pieces: GearPiece[]) => {
      pending = pieces;
      gearGroup.children.slice().forEach((c) => { gearGroup.remove(c); c.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); }); });
      gearMats = [];
      if (!bodyData) return;
      const slots = new Set(pieces.map((p) => p.slot));
      const plate = !slots.has('ArmorVest') && pieces.some((p) => p.slot === 'TacticalVest' && PLATE_RE.test(p.name));
      if (plate) slots.add('ArmorVest');
      for (const p of pieces) {
        // Слот приходит из данных: ищем только собственные ключи (не 'constructor', '__proto__')
        if (!own(BUILDERS, p.slot)) continue;
        let obj: THREE.Object3D;
        try {
          obj = BUILDERS[p.slot]({ b: bodyData, has: (s) => slots.has(s), m: mats(p.slot + p.name), name: String(p.name), plate: plate && p.slot === 'TacticalVest' });
        } catch (e) { console.warn('Boss3D: не удалось построить', p.slot, e); continue; }
        const id = `${own(SLOT_RU, p.slot) ? SLOT_RU[p.slot] : p.slot}: ${p.name}`;
        obj.traverse((o: any) => {
          o.userData = { kind: 'gear', id };
          if (o.material) { o.material.userData.id = id; o.material.userData.em = o.material.emissive.clone(); gearMats.push(o.material); }
        });
        gearGroup.add(obj);
      }
    };

    const controls = new OrbitControls(camera, renderer.domElement);
    controls.target.set(0, 0.95, 0);
    controls.enablePan = false; controls.enableZoom = false; controls.enableDamping = true;
    controls.minPolarAngle = 0.6; controls.maxPolarAngle = 1.9;
    controls.autoRotate = !reducedMotion(); controls.autoRotateSpeed = 1.4;

    let animStart = performance.now();
    apiRef.current = {
      setBoss: (_h, pieces) => { animStart = performance.now(); setGear(pieces); },
      showGear: (v) => { gearGroup.visible = v; },
    };

    // Тело встроено в чанк base64-строкой: разбираем без сети (в EXE file:// и CSP connect-src)
    // Разбор — после первого кадра, чтобы на слабых телефонах успел показаться спиннер
    const parseTimer = setTimeout(() => {
      if (!alive) return;
      let geo: Body['geo'];
      try {
        const all = parseGlb(decodeGlb(bodyGlb));
        if (PARTS.some((id) => !all[id])) throw new Error('В модели нет нужных частей');
        geo = {} as Body['geo'];
        for (const id of PARTS) geo[id] = all[id];
        for (const k of Object.keys(all)) if (!geo[k as PartId]) all[k].dispose();
      } catch { setState('error'); return; }
      try {
        const box = {} as Body['box'];
        for (const id of PARTS) { geo[id].computeBoundingBox(); box[id] = geo[id].boundingBox!.clone(); }
        // Сначала тело пишет только глубину, затем один прозрачный проход: видна лишь ближняя поверхность, без каши
        const prepass = new THREE.MeshBasicMaterial({ colorWrite: false, transparent: true });
        for (const id of PARTS) {
          const pre = new THREE.Mesh(geo[id], prepass); pre.renderOrder = 1; pre.raycast = () => {}; body.add(pre);
          const m = new THREE.Mesh(geo[id], xrayMaterial()); m.renderOrder = 2; m.userData = { kind: 'part', id }; body.add(m);
          meshes[id] = m; centers[id] = box[id].getCenter(new THREE.Vector3());
        }
        prepass.depthWrite = true;
        bodyData = { box, geo };
        animStart = performance.now();
        setGear(pending);
        setState('ok');
      } catch (e) { console.warn('Boss3D:', e); setState('error'); }
    }, 30);

    const resize = () => {
      const w = wrap.clientWidth, hgt = wrap.clientHeight;
      renderer.setSize(w, hgt, false);
      camera.aspect = w / Math.max(1, hgt);
      camera.updateProjectionMatrix();
      // На широкой рамке модель ближе; на узкой — дальше, чтобы подписи сбоку помещались
      camera.position.sub(controls.target).setLength(camera.aspect < 0.95 ? 4.5 : 4.1).add(controls.target);
    };
    const ro = new ResizeObserver(resize); ro.observe(wrap); resize();

    const ray = new THREE.Raycaster(); const ptr = new THREE.Vector2();
    let hovered: string | null = null;
    const onMove = (e: PointerEvent) => {
      const rect = renderer.domElement.getBoundingClientRect();
      ptr.set(((e.clientX - rect.left) / rect.width) * 2 - 1, -((e.clientY - rect.top) / rect.height) * 2 + 1);
      ray.setFromCamera(ptr, camera);
      const targets = [...(gearGroup.visible ? [gearGroup] : []), body];
      const hit = ray.intersectObjects(targets, true).find((h) => (h.object as any).isMesh && h.object.userData.id);
      const id = (hit?.object.userData.id as string) || null;
      if (id !== hovered) { hovered = id; setHover(id); }
    };
    const onLeave = () => { hovered = null; setHover(null); };
    renderer.domElement.addEventListener('pointermove', onMove);
    renderer.domElement.addEventListener('pointerleave', onLeave);

    const still = reducedMotion();
    const v = new THREE.Vector3(), right = new THREE.Vector3();
    const pairSide = { Arm: 1, Leg: 1 };
    const hoverEm = new THREE.Color(0x8a4a1d);
    const tick = (now: number) => {
      const t = Math.min(1, (now - animStart) / 900);
      const ease = 1 - Math.pow(1 - t, 3);
      // Появление: тело «проявляется», снаряжение опускается на место
      for (const id of PARTS) {
        const m = meshes[id];
        if (!m) continue;
        const u = (m.material as THREE.ShaderMaterial).uniforms, isHover = hovered === id;
        u.uOpacity.value = ease;
        u.uBase.value.setHex(isHover ? HOVER_BASE : BODY_BASE);
        u.uRim.value.setHex(isHover ? HOVER_RIM : BODY_RIM);
        u.uGlow.value = isHover ? 1 : still ? 0 : Math.sin(now / 700) * 0.12;
      }
      gearGroup.position.y = (1 - ease) * 0.4;
      for (const mat of gearMats) {
        const fading = ease < 1;
        if (mat.transparent !== fading) { mat.transparent = fading; mat.needsUpdate = true; }
        mat.opacity = ease;
        mat.emissive.copy(hovered && mat.userData.id === hovered ? hoverEm : mat.userData.em);
      }
      controls.update();
      renderer.render(scene, camera);
      const w = wrap.clientWidth, hgt = wrap.clientHeight;
      right.setFromMatrixColumn(camera.matrixWorld, 0);
      // Подписи пары (руки, ноги) расходятся в стороны по тому, какая часть сейчас правее на экране
      for (const k of ['Arm', 'Leg'] as const) {
        const l = centers[`Left${k}`], r = centers[`Right${k}`];
        if (!l || !r) continue;
        const d = v.copy(l).sub(r).dot(right);
        if (Math.abs(d) > 0.04) pairSide[k] += (Math.sign(d) - pairSide[k]) * 0.2;
      }
      for (const id of PARTS) {
        const el = labelRefs.current[id], c = centers[id], line = leaderRefs.current[id], dot = dotRefs.current[id];
        if (!el || !c) continue;
        // Подпись — сбоку от части тела в плоскости экрана; грудь и живот идут за руками (сторона левой/правой руки)
        const pair = id.endsWith('Leg') ? pairSide.Leg : id === 'Head' ? 1 : pairSide.Arm;
        v.copy(c).addScaledVector(right, LABEL_SIDE[id] * pair);
        v.y += LABEL_UP[id] || 0;
        v.project(camera);
        const lx = ((v.x + 1) / 2) * w, ly = ((1 - v.y) / 2) * hgt;
        el.style.transform = `translate(-50%, -50%) translate(${lx}px, ${ly}px)`;
        const op = String(Math.min(1, ease * 1.3));
        el.style.opacity = op;
        if (line && dot) {
          v.copy(c).project(camera);
          const px = ((v.x + 1) / 2) * w, py = ((1 - v.y) / 2) * hgt;
          line.setAttribute('x1', lx.toFixed(1)); line.setAttribute('y1', ly.toFixed(1));
          line.setAttribute('x2', px.toFixed(1)); line.setAttribute('y2', py.toFixed(1));
          dot.setAttribute('cx', px.toFixed(1)); dot.setAttribute('cy', py.toFixed(1));
          line.style.opacity = dot.style.opacity = op;
        }
      }
      raf = requestAnimationFrame(tick);
    };
    let raf = requestAnimationFrame(tick);

    return () => {
      alive = false;
      clearTimeout(parseTimer);
      cancelAnimationFrame(raf);
      ro.disconnect();
      renderer.domElement.removeEventListener('pointermove', onMove);
      renderer.domElement.removeEventListener('pointerleave', onLeave);
      controls.dispose();
      scene.traverse((o: any) => { o.geometry?.dispose?.(); o.material?.dispose?.(); });
      envTex.dispose(); pmrem.dispose();
      renderer.dispose();
      renderer.domElement.remove();
      apiRef.current = null;
    };
  }, []);

  useEffect(() => { apiRef.current?.setBoss(health, gear); }, [health, gear]);
  useEffect(() => { apiRef.current?.showGear(gearOn); }, [gearOn]);

  if (state === 'nogl') return <div className="state small">3D недоступно на этом устройстве (WebGL выключен).</div>;

  const hoverPart = (PARTS as string[]).includes(hover || '') ? (hover as PartId) : null;

  return (
    <div className="boss3d" ref={wrapRef} aria-label={`3D-модель: ${name}`}>
      {state === 'load' && <div className="state small boss3d-load"><span className="spinner" /> Загружаю 3D…</div>}
      {state === 'error' && <div className="state small boss3d-load">Не удалось загрузить 3D-модель. Обновите страницу.</div>}
      <svg className="boss3d-leaders" aria-hidden="true">
        {PARTS.map((id) => (
          <g key={id} className={hover === id ? 'on' : ''}>
            <line ref={(el) => { leaderRefs.current[id] = el; }} style={{ opacity: 0 }} />
            <circle r="2.5" ref={(el) => { dotRefs.current[id] = el; }} style={{ opacity: 0 }} />
          </g>
        ))}
      </svg>
      {PARTS.map((id) => (
        <div key={id} className={`hp-plate ${hover === id ? 'on' : ''}`} ref={(el) => { labelRefs.current[id] = el; }} style={{ opacity: 0 }}>
          <div className="hp-plate-name">{PART_RU[id]}</div>
          <div className="hp-plate-bar"><span>{hpOf(health, id)}/{hpOf(health, id)}</span></div>
        </div>
      ))}
      {hover && (
        <div className="boss3d-tip">
          {hoverPart
            ? <><b>{PART_RU[hoverPart]}</b>: {hpOf(health, hoverPart)} HP · у ЧВК {PMC[hoverPart]} · ×{ratio(health, hoverPart).toFixed(1)}</>
            : <>{hover}</>}
        </div>
      )}
      {gear.length > 0 && state === 'ok' && (
        <button className="btn ghost small boss3d-toggle" onClick={() => setGearOn(!gearOn)}>{gearOn ? 'Скрыть снаряжение' : 'Показать снаряжение'}</button>
      )}
      <div className="boss3d-hint small muted">Крутите мышью или пальцем · наведите на часть тела или снаряжение</div>
    </div>
  );
}
