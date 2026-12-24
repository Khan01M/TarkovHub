// Планировка бункера: что в какой комнате стоит. Ширины — в единицах рисунка (высота комнаты 220).
import type { Station } from '../../api';

export type Slot = { id: string; w: number; dx?: number };
export type Room = { id: string; title: string; w: number; wall: 'concrete' | 'tile' | 'wood' | 'metal' | 'brick'; slots: Slot[]; half?: boolean };

export const GENERATOR = '5d3b396e33c48f02b81cd9f3';
export const ILLUMINATION = '5d494a205b56502f18c98a06';
export const SOLAR = '5d494a385b56502f18c98a0c';
export const CIRCLE = '667298e75ea6b4493c08f266';

const room = (id: string, title: string, wall: Room['wall'], slots: Slot[], half?: boolean): Room =>
  ({ id, title, wall, slots, half, w: slots.reduce((a, s) => a + s.w, 0) });

export const FLOORS: Room[][] = [
  [
    room('entry', 'Вход', 'concrete', [{ id: '5d484fb3654e7600681d9314', w: 125 }, { id: '5d494a315b56502f18c98a0a', w: 95 }, { id: '5d473c1e081959000e530190', w: 125 }]),
    room('power', 'Энергоблок', 'metal', [{ id: GENERATOR, w: 145, dx: 6 }, { id: '5d388e97081959000a123acf', w: 125 }, { id: ILLUMINATION, w: 115 }, { id: '5d494a445b56502f18c98a10', w: 105 }]),
    room('water', 'Вода', 'tile', [{ id: '5d484fba654e7600691aadf7', w: 170, dx: -6 }, { id: '5d484fc8654e760065037abf', w: 135 }]),
  ],
  [
    room('kitchen', 'Кухня', 'tile', [{ id: '5d484fd1654e76006732bf2e', w: 175, dx: -4 }, { id: '5d494a3f5b56502f18c98a0e', w: 125 }]),
    room('living', 'Жилая', 'wood', [{ id: '5d494a0e5b56502f18c98a02', w: 125 }, { id: '5d484fd6654e76051d3cc791', w: 190 }, { id: '5d494a295b56502f18c98a08', w: 125 }]),
    room('med', 'Медблок и связь', 'concrete', [{ id: '5d484fcd654e7668ec2ec322', w: 180, dx: -8 }, { id: '5d484fdf654e7600691aadf8', w: 150 }]),
  ],
  [
    room('workshop', 'Мастерская', 'metal', [{ id: '63db64cbf9963741dc0d741f', w: 125 }, { id: '5d484fda654e7600681d9315', w: 165, dx: 6 }, { id: '65e5bb1713227bb7690cea0a', w: 145 }]),
    room('range', 'Тир и зал', 'concrete', [{ id: '5d484fe3654e76006657e0ac', w: 150 }, { id: '6377a9b9a93bde8fa30eb79a', w: 155, dx: -4 }]),
    room('store', 'Склад', 'concrete', [{ id: '5d484fc0654e76006657e0ab', w: 125 }, { id: '5d494a175b56502f18c98a04', w: 115 }], true),
    room('behind', 'За стеной', 'brick', [{ id: '637b39f02e873739ec490215', w: 130 }, { id: CIRCLE, w: 145 }], true),
  ],
];
export const placed = new Set([SOLAR, ...FLOORS.flat().flatMap((r) => r.slots.map((s) => s.id))]);

/** Короткие имена для плиты: полные туда не помещаются. Полное — в панели и для чтения с экрана */
const SHORT: Record<string, string> = {
  '5d494a315b56502f18c98a0a': 'Фильтр', [SOLAR]: 'Солнечная батарея', '5d494a3f5b56502f18c98a0e': 'Самогонный аппарат', '5d494a445b56502f18c98a10': 'Биткоин-ферма',
  '5d494a295b56502f18c98a08': 'Уголок славы', '637b39f02e873739ec490215': 'Аварийная стена', '65e5bb1713227bb7690cea0a': 'Снаряжение', '63db64cbf9963741dc0d741f': 'Оружейный стенд',
};
export const shortName = (s: Station) => SHORT[s.id] || s.name;
