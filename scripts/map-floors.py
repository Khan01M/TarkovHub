"""
Собирает src/mapFloorsData.ts — этажи карт из открытого maps.json tarkov.dev
(https://github.com/the-hideout/tarkov-dev, src/data/maps.json).

У каждого этажа там высоты (игровая y) и, если нужно, прямоугольники зданий (x, z), где этот этаж есть.
По ним src/mapFloors.ts решает, на каком этаже точка.

Запуск: python scripts/map-floors.py путь/к/maps.json
"""
import json
import re
import sys

# Карты, для которых у нас есть картинка (src/mapImages.ts)
KEYS = ['customs', 'factory', 'ground-zero', 'interchange', 'reserve', 'shoreline',
        'streets-of-tarkov', 'the-lab', 'icebreaker']

GROUND = {'factory': '1 этаж', 'the-lab': '1 уровень', 'icebreaker': '0 · Лазарет'}
UNDER = {
    'customs': 'Подвалы', 'shoreline': 'Подвалы', 'streets-of-tarkov': 'Подземный уровень',
    'ground-zero': 'Подземный гараж', 'factory': 'Подвал и туннели', 'reserve': 'Бункеры',
    'the-lab': 'Технический уровень',
}
# Палубы Ледокола: номер стоит в скобках в конце названия — «Cabins (5)», «Engine Room (-3)»
DECKS = {
    'Helipad': 'Вертолётная площадка', 'Gym/Canteen': 'Спортзал и столовая', 'Archives': 'Архив',
    'Conference Room': 'Конференц-зал', 'Cabins': 'Каюты', "Officers' Deck": 'Офицерская палуба',
    'Stairs (blocked)': 'Лестницы (закрыты)', 'Bridge': 'Мостик', 'Bridge Roof': 'Крыша мостика',
    'Engine Room': 'Машинное отделение', 'Fuel Pumps': 'Топливные насосы', 'Storage/Security': 'Склад и охрана',
}
UNDER_NAMES = {'Underground', 'Garage', 'Tunnels', 'Bunkers', 'Technical'}


def ru(key: str, name: str) -> tuple[str, str]:
    """Название этажа по-русски и короткая метка для значка на булавке."""
    if key == 'icebreaker':
        m = re.match(r'^(.+) \((-?\d+)\)$', name)
        if not m or m.group(1) not in DECKS:
            raise SystemExit(f'{key}: неизвестная палуба «{name}» — добавьте перевод')
        short = m.group(2).replace('-', '−')
        return f'{short} · {DECKS[m.group(1)]}', short
    if name in UNDER_NAMES:
        return UNDER[key], '−1'
    if name == 'Second Level':
        return '2 уровень', '2'
    m = re.match(r'^(\d)(st|nd|rd|th) Floor$', name)
    if not m:
        raise SystemExit(f'{key}: неизвестный этаж «{name}» — добавьте перевод')
    return f'{m.group(1)} этаж', m.group(1)


def num(v):
    return int(v) if float(v).is_integer() else float(v)


def main(path: str) -> None:
    data = json.load(open(path, encoding='utf-8-sig'))
    maps = {m['key']: m for g in data for m in g['maps']}
    out = {}
    for key in KEYS:
        m = maps[key]
        floors = []
        for layer in m.get('layers') or []:
            name, short = ru(key, layer['name'])
            f = {'name': name, 'short': short}
            if layer.get('svgLayer'):
                f['id'] = layer['svgLayer']
                f['svg'] = True
            elif key in ('the-lab', 'icebreaker'):
                # Плитки: id — папка уровня (…/labs_v4/2nd/{z}/…)
                f['id'] = layer['tilePath'].rstrip('/').split('/')[-4]
                f['url'] = layer['tilePath']
            else:
                f['id'] = 'f:' + re.sub(r'[^a-z0-9]+', '-', layer['name'].lower()).strip('-')
            ext = []
            for e in layer.get('extents') or []:
                x = {'h': [num(e['height'][0]), num(e['height'][1])]}
                if e.get('bounds'):
                    x['b'] = [[num(b[0][0]), num(b[0][1]), num(b[1][0]), num(b[1][1])] for b in e['bounds']]
                ext.append(x)
            f['ext'] = ext
            floors.append(f)
        out[key] = {'ground': GROUND.get(key, '1 этаж и улица'), 'floors': floors}

    # Компактно: карта — блок, этаж — строка
    j = lambda v: json.dumps(v, ensure_ascii=False, separators=(',', ':'))
    body = '{\n' + ',\n'.join(
        f'  {j(k)}: {{ ground: {j(v["ground"])}, floors: [\n' + ',\n'.join('    ' + j(f) for f in v['floors']) + '\n  ] }'
        for k, v in out.items()
    ) + ',\n}'
    ts = (
        '// Создан scripts/map-floors.py из maps.json tarkov.dev — руками не править, пересобрать скриптом.\n'
        '// h — высоты [от, до) в метрах игры (y); b — прямоугольники [x1, z1, x2, z2], где этот этаж есть.\n'
        "import type { MapFloors } from './mapFloors';\n\n"
        f'export const FLOORS: Record<string, MapFloors> = {body};\n'
    )
    open('src/mapFloorsData.ts', 'w', encoding='utf-8', newline='\n').write(ts)
    print('src/mapFloorsData.ts:', ', '.join(f'{k} {len(v["floors"])}' for k, v in out.items()))


if __name__ == '__main__':
    main(sys.argv[1])
