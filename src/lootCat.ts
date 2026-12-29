// Виды лута и их цвета на картах (2D и 3D). Цвета подобраны так, чтобы различаться и на светлой, и на тёмной карте.
export type LootCat = 'val' | 'key' | 'elec' | 'med' | 'gun' | 'info' | 'barter' | 'food' | 'other';

export const LOOT_CATS: Record<LootCat, { label: string; color: string }> = {
  val: { label: 'Ценности', color: '#ffd23f' },
  key: { label: 'Ключи', color: '#ff5fd2' },
  elec: { label: 'Электроника', color: '#35c9ff' },
  med: { label: 'Медицина', color: '#ff4b4b' },
  gun: { label: 'Оружие и снаряжение', color: '#ff9130' },
  info: { label: 'Документы и флешки', color: '#ffffff' },
  barter: { label: 'Инструменты и хозтовары', color: '#a98bff' },
  food: { label: 'Еда и напитки', color: '#5fe07a' },
  other: { label: 'Остальное', color: '#9aa39a' },
};
export const LOOT_CAT_IDS = Object.keys(LOOT_CATS) as LootCat[];

const GEAR = new Set(['gun', 'preset', 'mods', 'ammo', 'ammoBox', 'grenade', 'armor', 'helmet', 'rig', 'backpack', 'wearable', 'headphones', 'glasses', 'armorPlate', 'suppressor', 'pistolGrip']);

/** Вид предмета по категориям tarkov.dev: raw — запись из набора items, cats — его itemCategories */
export function itemCat(raw: { types?: string[]; categories?: string[] } | undefined, cats: Record<string, { normalizedName?: string }> | undefined): LootCat {
  if (!raw) return 'other';
  const t = raw.types || [];
  const n = new Set((raw.categories || []).map((c) => cats?.[c]?.normalizedName));
  if (t.includes('keys') || n.has('key')) return 'key';
  if (t.includes('meds') || t.includes('injectors') || n.has('meds') || n.has('medical-supplies')) return 'med';
  if (t.includes('provisions') || n.has('food-and-drink')) return 'food';
  if (n.has('electronics') || n.has('battery')) return 'elec';
  if (n.has('jewelry') || n.has('money')) return 'val';
  if (n.has('info')) return 'info';
  if (n.has('weapon') || t.some((x) => GEAR.has(x))) return 'gun';
  if (t.includes('barter')) return 'barter';
  return 'other';
}

/** Вид контейнера по русскому названию */
export function boxCat(name: string): LootCat {
  if (/сейф|кассов/i.test(name)) return 'val';
  if (/мед/i.test(name)) return 'med';
  if (/оруж/i.test(name)) return 'gun';
  if (/систем|техснаб/i.test(name)) return 'elec';
  return 'other';
}
