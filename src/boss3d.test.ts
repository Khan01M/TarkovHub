import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { parseGlb, gunKind } from './components/Boss3D';
import { PARTS } from './health';

const glb = () => { const b = readFileSync(new URL('./assets/boss-body.glb', import.meta.url)); return b.buffer.slice(b.byteOffset, b.byteOffset + b.byteLength); };

/** Треугольник: узел ×2, позиции int16 нормализованные с шагом 8 байт */
const tri = () => ({ asset: { version: '2.0' }, extensionsRequired: ['KHR_mesh_quantization'], scene: 0, scenes: [{ nodes: [0] }],
  nodes: [{ name: 'Tri', mesh: 0, scale: [2, 2, 2] }], meshes: [{ primitives: [{ attributes: { POSITION: 0 } }] as any[] }],
  buffers: [{ byteLength: 32 }], bufferViews: [{ buffer: 0, byteOffset: 0, byteLength: 24, byteStride: 8 }] as any[],
  accessors: [{ bufferView: 0, componentType: 5122, normalized: true, count: 3, type: 'VEC3' }] as any[] });
/** Собирает GLB из JSON и двоичного чанка */
function makeGlb(json: object, data: ArrayBufferView) {
  const js = new TextEncoder().encode(JSON.stringify(json));
  const pad = (n: number) => n + ((4 - (n % 4)) % 4);
  const jl = pad(js.length), bl = pad(data.byteLength);
  const out = new ArrayBuffer(12 + 8 + jl + 8 + bl), dv = new DataView(out), u8 = new Uint8Array(out);
  dv.setUint32(0, 0x46546c67, true); dv.setUint32(4, 2, true); dv.setUint32(8, out.byteLength, true);
  dv.setUint32(12, jl, true); dv.setUint32(16, 0x4e4f534a, true); u8.fill(0x20, 20, 20 + jl); u8.set(js, 20);
  dv.setUint32(20 + jl, bl, true); dv.setUint32(24 + jl, 0x004e4942, true);
  u8.set(new Uint8Array(data.buffer, data.byteOffset, data.byteLength), 28 + jl);
  return out;
}

describe('parseGlb — тело босса из встроенной модели', () => {
  it('находит все 7 частей с позициями, нормалями и индексами', () => {
    const geo = parseGlb(glb());
    for (const id of PARTS) {
      const g = geo[id];
      expect(g, id).toBeTruthy();
      expect(g.attributes.position.count).toBeGreaterThan(100);
      expect(g.attributes.normal.count).toBe(g.attributes.position.count);
      expect(g.index!.count % 3).toBe(0);
    }
  });

  it('габариты: стоит на полу, рост ~1.82 м, голова сверху, левая рука по +X', () => {
    const geo = parseGlb(glb());
    const box = (id: string) => { geo[id].computeBoundingBox(); return geo[id].boundingBox!; };
    expect(box('LeftLeg').min.y).toBeCloseTo(0, 1);
    expect(box('Head').max.y).toBeGreaterThan(1.75);
    expect(box('Head').max.y).toBeLessThan(1.9);
    expect(box('LeftArm').min.x).toBeGreaterThan(0);
    expect(box('RightArm').max.x).toBeLessThan(0);
    expect(box('Chest').min.y).toBeGreaterThan(box('Stomach').min.y);
  });

  it('понимает квантованные атрибуты и масштаб узла', () => {
    // Один треугольник: позиции int16 нормализованные (шаг 8 байт: 3 значения + выравнивание), узел масштабирован ×2
    const g = parseGlb(makeGlb(tri(), new Int16Array([0, 0, 0, 0, 0, 32767, 0, 0, 32767, 0, 0, 0]))).Tri;
    const p = g.attributes.position;
    expect(p.getY(1)).toBeCloseTo(2, 3);
    expect(p.getX(2)).toBeCloseTo(2, 3);
    expect(g.attributes.normal).toBeTruthy();
  });

  it('отказывается от неподдерживаемого сжатия', () => {
    const json = { ...tri(), extensionsRequired: ['EXT_meshopt_compression'] };
    expect(() => parseGlb(makeGlb(json, new Int16Array(12)))).toThrow(/EXT_meshopt_compression/);
  });

  it('кривые данные — понятная ошибка, а не чтение мусора', () => {
    const pos = new Int16Array(12);
    // Обрезанный файл: заявленная длина чанка больше буфера
    expect(() => parseGlb(makeGlb(tri(), pos).slice(0, 40))).toThrow(/длиннее/);
    // Accessor выходит за bufferView
    const long = tri(); long.accessors[0].count = 50;
    expect(() => parseGlb(makeGlb(long, pos))).toThrow(/выходит за bufferView/);
    // Неизвестный componentType
    const odd = tri(); odd.accessors[0].componentType = 9999;
    expect(() => parseGlb(makeGlb(odd, pos))).toThrow(/неизвестный тип/);
    // Цикл узлов
    const loop = tri(); (loop.nodes[0] as any).children = [0];
    expect(() => parseGlb(makeGlb(loop, pos))).toThrow(/цикл/);
    // Индекс за пределами вершин
    const idx = tri() as any;
    idx.bufferViews.push({ buffer: 0, byteOffset: 24, byteLength: 6 });
    idx.accessors.push({ bufferView: 1, componentType: 5123, count: 3, type: 'SCALAR' });
    idx.meshes[0].primitives[0].indices = 1;
    expect(() => parseGlb(makeGlb(idx, new Int16Array([...pos, 0, 1, 7, 0])))).toThrow(/индекс/);
  });
});

describe('gunKind — силуэт оружия по названию', () => {
  it.each([
    ['Автомат Калашникова АК-105 5.45x39', 'rifle'],
    ['Снайперская винтовка СВДС 7.62x54R', 'dmr'],
    ['Ручной пулемет РПК-16 5.45x39', 'mg'],
    ['Автоматический дробовик Сайга-12К', 'shotgun'],
    ['Самозарядное ружье MP-155 12к', 'pump'],
    ['Малогабаритный автомат СР-3М 9x39', 'smg'],
    ['Автомат АШ-12 12.7x55', 'ar'],
    ['Colt M4A1 5.56x45 assault rifle', 'ar'],
  ])('%s → %s', (name, kind) => expect(gunKind(name)).toBe(kind));
});
