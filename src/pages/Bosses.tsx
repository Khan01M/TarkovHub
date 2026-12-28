import { Component, lazy, ReactNode, Suspense, useEffect, useMemo, useState } from 'react';
import { PARTS, PART_RU, PMC, PMC_TOTAL, hpOf, ratio, colorFor, total } from '../health';
import { useData, State, Search, norm, Img } from '../ui';
import { num, rub, loadMaps, loadItems } from '../api';
import RefEmpty from '../components/RefEmpty';
import GoonTracker from '../components/now/GoonTracker';
import { loadQuestData } from '../questdata';
import PageHeader, { plural } from '../components/PageHeader';
import { useSession, K, saveScroll, takeScroll, useRestoreScroll } from '../storage';
import { Icon } from '../icons';
import { capList } from '../raid';

// three.js тяжёлый — грузим его только на странице босса (а на телефоне — только по кнопке)
const Boss3D = lazy(() => import('../components/Boss3D'));
const SMALL_SCREEN = '(max-width: 640px), (pointer: coarse)';
const SCROLL_ID = 'bosses';

/** Портрет или постер босса; картинка не загрузилась (или её нет) — заглушка с черепом вместо чёрного квадрата */
function Portrait({ src, alt, big }: { src?: string; alt: string; big?: boolean }) {
  const [failed, setFailed] = useState(false);
  useEffect(() => setFailed(false), [src]);
  if (src && !failed) return <img className={big ? undefined : 'portrait'} src={src} alt={alt} loading="lazy" onError={() => setFailed(true)} />;
  return <div className={big ? 'portrait ph big r3-portrait-ph' : 'portrait ph r3-portrait-ph'} role="img" aria-label={alt}><Icon name="bosses" size={big ? 64 : 32} /></div>;
}

// Без сети файл с 3D может не загрузиться (если раньше его не открывали) — тогда падает только этот блок,
// а остальная страница босса (здоровье, снаряжение, охрана) остаётся
class Boss3DBoundary extends Component<{ children: ReactNode }, { failed: boolean }> {
  state = { failed: false };
  static getDerivedStateFromError() { return { failed: true }; }
  componentDidCatch(e: unknown) { console.warn('3D-модель босса:', e); }
  render() {
    if (!this.state.failed) return this.props.children;
    return (
      <div className="boss3d"><div className="state small">
        {navigator.onLine === false ? '3D-модель недоступна без сети' : '3D-модель не загрузилась — обновите страницу'}
      </div></div>
    );
  }
}


// Короткие подсказки по главным боссам (ключ — часть normalizedName)
const NOTES: Record<string, string> = {
  reshala: 'Таможня: общежития и заправка. Охрана из 4 человек, сам Решала часто сидит в укрытии. Носит золотой ТТ.',
  killa: 'Развязка: центр ТЦ (ИДЕЯ, KIBA, ОЛИ). Тяжёлая броня и шлем — нужны бронебойные патроны или стрельба по ногам. Агрессивно идёт в лоб с подавлением.',
  glukhar: 'Резерв: казармы и здание штаба. Большая охрана (до 6), реагирует на шум. Опасен в ближнем бою.',
  shturman: 'Лес: лесопилка. Предпочитает дальнюю дистанцию, охрана из 2 человек. Держите дистанцию и укрытия.',
  sanitar: 'Берег: санаторий, причал, коттеджи. Лечит себя и охрану, использует стимуляторы. Ключ от личного сейфа часто у него.',
  tagilla: 'Завод: ходит с кувалдой и дробовиком, очень агрессивен. В ближнем бою не стойте на месте.',
  kaban: 'Улицы Таркова: автосервис Лексос. Пулемёты, турели и снайперы на крышах вокруг. Подход только через укрытия.',
  kollontay: 'Улицы Таркова. Дубинка и автомат, охрана из полицейских.',
  knight: 'Группа «Гонщиков»: Рыцарь, Птичий Глаз и Большая Труба. Бродят по нескольким картам — где именно, смотрите ниже в «Где искать». Работают слаженно — не воюйте в открытую.',
  birdeye: 'Снайпер группы Рыцаря. Использует камуфляж и дальние позиции.',
  'big-pipe': 'Гранатомётчик группы Рыцаря. Опасен подствольными гранатами на средней дистанции.',
  zryachiy: 'Маяк: остров. Снайпер с ПСО, атакует всех на подходе к острову. Подход по воде без экипировки — не вариант.',
  partisan: 'Партизан: ходит по Лесу, Таможне, Берегу, Маяку. Ставит растяжки и бьёт из засады — смотрите под ноги на тропах.',
  povodyr: '«Конец пути»: жилой блок бункера, уровень «03». Бывший спецназовец ГРУ с дробовиком и глушителем, ходит тихо — его выдаёт свист. С ним 2 Ведомых и фантомы. Как попасть в бункер — в гайде «Конец пути».',
  untar: 'Миротворцы ООН, только в режиме «Сезон». К ЧВК нейтральны, Диких и культистов атакуют сразу. Не стреляйте в них, не входите в опечатанные зоны и берите рацию UNTAR.',
  cultist: 'Культисты: ночью (Лес, Берег, Таможня, Ночной завод). Отравленные ножи, бесшумно подходят. Держите при себе антидот и обезболивающее.',
};
const NOTE_KEYS: Record<string, string> = { birdeye: 'birdeye', 'big-pipe': 'big-pipe', 'cultist-priest': 'cultist',
  'untar-patrolman': 'untar', 'untar-qrf': 'untar', 'untar-security': 'untar', 'untar-sniper': 'untar' };

// «Тактика боя»: общие советы по основным боссам. Снаряжение на странице берётся из данных tarkov.dev и меняется с патчами.
const TACTICS: Record<string, string[]> = {
  reshala: [
    'Охрана держится рядом с Решалой и идёт на шум. Сначала по одному выбивайте охранников из укрытий.',
    'Сам Решала обычно прячется за охраной и редко идёт первым — не бегите сразу к нему.',
    'В коридорах общежитий бой идёт в упор: берите гранаты и не заходите в узкие проходы без поддержки.',
  ],
  killa: [
    'Тяжёлая броня и шлем: берите бронебойные патроны или цельтесь в руки и ноги.',
    'Агрессивно сближается, стреляет на подавление и бросает гранаты. Меняйте позицию, не сидите в одной точке.',
    'В ТЦ используйте колонны и витрины, держите дистанцию — в упор он опаснее всего.',
  ],
  glukhar: [
    'Самая большая охрана из всех боссов. Выбирайте место, где противники будут выходить по одному.',
    'Быстро реагирует на шум — подходите тихо и не стреляйте без нужды по дороге.',
    'Охрана делится на штурмовиков, разведчиков и охрану: не ждите, что все пойдут в одну сторону.',
  ],
  shturman: [
    'Любит дальнюю дистанцию и укрытия лесопилки — берите оптику и пользуйтесь рельефом.',
    'Охрана из двух человек: сначала разберитесь с ними, потом с самим Штурманом.',
    'Не выходите на открытые места вокруг лесопилки — простреливаются с нескольких точек.',
  ],
  sanitar: [
    'Лечится и колет стимуляторы — добивайте быстро, иначе он восстановится.',
    'Может появиться в разных зонах Берега: слушайте стрельбу и ориентируйтесь по ней.',
    'Охрана тоже лечится — не давайте никому из группы уйти за укрытие раненым.',
  ],
  tagilla: [
    'Идёт на сближение с кувалдой. Стреляйте в ноги и отступайте между укрытиями, не давайте подойти вплотную.',
    'Сварочная маска частично закрывает голову — по ней пули могут не пройти.',
    'В цехах Завода работайте от углов и дверных проёмов, слушайте шаги.',
  ],
  kaban: [
    'Территорию прикрывают пулемёты и снайперы на крышах — сначала снимите поддержку.',
    'Сам Кабан сидит в укрытии со станковым оружием: не выходите на открытые места напротив.',
    'Охрана активно перемещается — следите за флангами.',
  ],
  kollontay: [
    'Охрана из полицейских, сам Колонтай в ближнем бою использует дубинку.',
    'В зданиях много коридоров и углов: гранаты и контроль углов сильно помогают.',
  ],
  knight: [
    'Трое действуют вместе: штурмовик (Рыцарь), снайпер (Птичий Глаз) и гранатомётчик (Большая Труба).',
    'Не принимайте бой на открытой местности. Постарайтесь разделить их и бить по одному.',
    'Группа ходит по нескольким картам — свежие отчёты игроков о её маршруте есть на tarkov.dev.',
  ],
  birdeye: ['Снайпер группы Рыцаря: держится на дальних позициях в маскировке. Двигайтесь от укрытия к укрытию.'],
  'big-pipe': ['Гранатомётчик группы Рыцаря: опасен на средней дистанции. Не стойте кучей и меняйте позицию после выстрела.'],
  zryachiy: [
    'Стреляет по всем, кто подходит к острову Маяка, издалека и точно.',
    'Не задерживайтесь на открытых участках дороги к острову. Атаковать его — большой риск.',
  ],
  povodyr: [
    'Слушайте свист: он значит, что Поводырь рядом. Сам он подходит скрытно, поэтому прикрывайте спину.',
    'Фантомы рассыпаются от попадания и за убийство не считаются — не тратьте на них весь магазин.',
    'Ведомые держатся за укрытиями: выбивайте их гранатами и не стойте в длинных коридорах.',
  ],
  untar: [
    'Лучший бой с ними — не начинать его: опустите ствол, отойдите от зоны и слушайте предупреждения.',
    'Попали в одного — врагами до конца рейда станут все, и часть выходов закроется.',
    'Отряды быстрого реагирования ходят по трое: не принимайте бой на открытом месте.',
  ],
  cultist: [
    'Активны ночью, подходят бесшумно, удары ножом отравляют.',
    'Держите при себе антидот и обезболивающее, внимательно слушайте шаги.',
  ],
};
const tacticsFor = (n: string) => TACTICS[NOTE_KEYS[n] || n];

// Постоянное место босса. На время ивентов tarkov.dev может показывать другие карты
// (например, на Хэллоуин Завод занимают заражённые) — тогда постоянная карта показывается отдельно.
const HOME_MAP: Record<string, string> = {
  reshala: 'Таможня', killa: 'Развязка', glukhar: 'Резерв', shturman: 'Лес', sanitar: 'Берег',
  tagilla: 'Завод', kaban: 'Улицы Таркова', kollontay: 'Улицы Таркова', zryachiy: 'Маяк', povodyr: 'Конец пути',
};
const missingHome = (b: any) => { const h = HOME_MAP[b.normalizedName]; return h && !b.spawns.some((s: any) => s.map === h) ? h : null; };

const SLOT_RU: Record<string, string> = {
  FirstPrimaryWeapon: 'Основное оружие', SecondPrimaryWeapon: 'Второе оружие', Holster: 'Пистолет', Scabbard: 'Нож',
  Headwear: 'Головной убор', FaceCover: 'Маска', Earpiece: 'Наушники', Eyewear: 'Очки',
  ArmorVest: 'Бронежилет', TacticalVest: 'Разгрузка', Backpack: 'Рюкзак',
};
const WEAPON_SLOTS = ['FirstPrimaryWeapon', 'SecondPrimaryWeapon', 'Holster', 'Scabbard'];

// Маршрут: #/bosses — список, #/bosses/<имя> — страница босса
// Битый hash (например, %E0%A4%A) — считаем, что босс не выбран
const routeBoss = () => { try { return decodeURIComponent(location.hash.replace(/^#\/?/, '').split('/')[1] || ''); } catch { return ''; } };
const noteFor = (n: string) => NOTES[NOTE_KEYS[n] || n];
// Порядок: сначала основные боссы (с подсказками), потом остальные по шансу
const MAIN = Object.keys(NOTES);


const rank = (b: any) => { const i = MAIN.indexOf(NOTE_KEYS[b.normalizedName] || b.normalizedName); return i < 0 ? 99 : i; };


function useBosses() {
  const { data, error, loading } = useData(loadMaps);
  const bosses = useMemo(() => {
    if (!data) return [];
    const spawns: Record<string, any[]> = {};
    const add = (key: string, map: string, s: any) => {
      const list = (spawns[key] ||= []);
      // на одной карте босс может быть описан несколько раз — оставляем самый вероятный вариант
      const prev = list.find((x) => x.map === map);
      if (prev && prev.chance >= s.chance) return;
      if (prev) list.splice(list.indexOf(prev), 1);
      list.push({ map, ...s });
    };
    // охрана, у которой есть своя страница босса (Птичий Глаз, Большая Труба), — с картами и шансом главаря
    const own = new Set((data.bosses || []).map((x: any) => x.normalizedName));
    for (const m of data.maps || []) for (const b of m.bosses || []) {
      const key = b.normalizedName; if (!key) continue;
      const escorts = b.escorts || [];
      add(key, m.name, { chance: b.spawnChance, locs: b.spawnLocations || [], escorts });
      for (const e of escorts) if (e.normalizedName && e.normalizedName !== key && own.has(e.normalizedName)) {
        add(e.normalizedName, m.name, { chance: b.spawnChance, locs: b.spawnLocations || [], escorts: [{ name: b.name, count: 1 }, ...escorts.filter((x: any) => x !== e)] });
      }
    }
    return (data.bosses || [])
      .map((b: any) => ({ ...b, spawns: (spawns[b.normalizedName] || []).sort((x, y) => y.chance - x.chance), note: noteFor(b.normalizedName) }))
      .filter((b: any) => b.spawns.length > 0 || b.note)
      .sort((a: any, b: any) => rank(a) - rank(b) || (b.spawns[0]?.chance || 0) - (a.spawns[0]?.chance || 0));
  }, [data]);
  return { bosses, error, loading };
}

export default function Bosses() {
  const [slug, setSlug] = useState(routeBoss);
  useEffect(() => { const f = () => setSlug(routeBoss()); addEventListener('hashchange', f); return () => removeEventListener('hashchange', f); }, []);
  // Ушли из раздела — забываем прокрутку списка (переход список ↔ босс не размонтирует этот компонент)
  useEffect(() => () => { takeScroll(SCROLL_ID); }, []);
  const { bosses, error, loading } = useBosses();
  const boss = slug ? bosses.find((b: any) => b.normalizedName === slug) : null;
  // Максимум по каждой части тела среди всех боссов — чтобы полосы можно было сравнивать между страницами
  const maxHp = useMemo(() => {
    const m: Record<string, number> = {};
    for (const id of PARTS) m[id] = Math.max(PMC[id], ...bosses.map((x: any) => hpOf(x.health || [], id)));
    return m;
  }, [bosses]);
  if (slug && boss) return <BossPage boss={boss} maxHp={maxHp} />;
  return <BossList bosses={bosses} error={error} loading={loading || (!!slug && !boss && !error && !bosses.length)} />;
}

function BossList({ bosses, error, loading }: { bosses: any[]; error: string | null; loading: boolean }) {
  const [q, setQ] = useSession(K.bosses.q, '');
  const nq = norm(q);
  const list = bosses.filter((b: any) => !nq || norm(b.name).includes(nq) || b.spawns.some((s: any) => norm(s.map).includes(nq)));
  // Кочевники — сверху списка; не загрузились — список работает без них
  const quests = useData(loadQuestData);
  // Вернулись со страницы босса — на то же место списка (BossPage сам прокручивает себя наверх).
  // Ждём и блок Кочевников: появившись позже, он сдвинул бы список
  useRestoreScroll(SCROLL_ID, !loading && !quests.loading && bosses.length > 0);
  return (
    <section className="ref-page rr-bosses">
      <PageHeader route="bosses" sub="Где появляются, с какой охраной и как с ними справиться." />
      {quests.data && <GoonTracker data={quests.data} />}
      <div className="toolbar rr-find"><Search value={q} onChange={setQ} placeholder="Имя босса или карта…" /></div>
      <div className="tip ref-boss-tip rr-brief">
        <b>Новичку:</b> босс крепче обычного бойца и почти всегда ходит с охраной. Полоса у карты — шанс, что босс будет в рейде.
        Услышали стрельбу в его районе — лучше обойти и не идти туда в одиночку.
      </div>
      <State loading={loading} error={error} />
      {!loading && !error && bosses.length > 0 && list.length === 0 && (
        <RefEmpty text={`По запросу «${q}» боссов нет`} hint="Ищите по имени (Решала, Килла) или по карте (Таможня, Развязка)." onReset={() => setQ('')} />
      )}
      <div className="cards ref-boss-list rr-dossiers">
        {list.map((b: any, i: number) => {
          const hp = total(b.health || []);
          const guards = (b.spawns[0]?.escorts || []).reduce((n: number, e: any) => n + (e.count || 0), 0);
          const home = missingHome(b);
          return (
            <a key={b.normalizedName} href={`#/bosses/${encodeURIComponent(b.normalizedName)}`} className="card boss boss-link rr-dossier"
              style={{ '--i': Math.min(i, 14) } as React.CSSProperties} onClick={() => saveScroll(SCROLL_ID)}>
              <div className="row-main">
                <Portrait src={b.imagePortraitLink} alt={b.name} />
                <div className="grow">
                  <div className="title rr-dossier-name">{b.name}<span className="bs-go rr-go" aria-hidden="true" /></div>
                  <div className="rr-dossier-stats small">
                    {hp > 0 && <span><b className="rr-num">{num(hp)}</b> HP</span>}
                    {guards > 0 && <span>охрана <b className="rr-num">до {guards}</b></span>}
                  </div>
                </div>
              </div>
              {(b.spawns[0] || home) && (
                <ul className="rr-odds small" aria-label="Карты и шанс, что босс будет в рейде">
                  {home && <li className="rr-odds-home"><span>{home}</span><span className="muted">обычно здесь</span></li>}
                  {b.spawns.slice(0, 3).map((s: any) => {
                    const p = Math.round(s.chance * 100);
                    return (
                      <li key={s.map}>
                        <span className="rr-odds-map">{s.map}</span>
                        <span className="rr-meter" aria-hidden="true"><i style={{ width: `${p}%` }} /></span>
                        <b className="rr-num">{p}%</b>
                      </li>
                    );
                  })}
                  {b.spawns.length > 3 && <li className="rr-odds-more muted">ещё {b.spawns.length - 3} {plural(b.spawns.length - 3, ['карта', 'карты', 'карт'])}</li>}
                </ul>
              )}
            </a>
          );
        })}
      </div>
    </section>
  );
}

function BossPage({ boss: b, maxHp }: { boss: any; maxHp: Record<string, number> }) {
  const { data: itemsData } = useData(loadItems);
  const items = useMemo(() => {
    const m = new Map<string, any>();
    for (const it of itemsData?.items || []) m.set(it.id, it);
    return m;
  }, [itemsData]);
  useEffect(() => { window.scrollTo(0, 0); }, [b.normalizedName]);
  // На телефоне three.js не грузим сразу: 3D — по кнопке (решение принимается один раз при открытии страницы)
  const [show3d, setShow3d] = useState(() => !window.matchMedia?.(SMALL_SCREEN).matches);

  // Для 3D: самый частый предмет в слоте, если он встречается хотя бы в четверти наборов
  const gear3d = useMemo(() => (b.gear || [])
    .filter((g: any) => g.items[0]?.share >= 0.25)
    .map((g: any) => ({ slot: g.slot, name: items.get(g.items[0].id)?.name || SLOT_RU[g.slot] || g.slot })), [b, items]);

  const weapons = (b.gear || []).filter((g: any) => WEAPON_SLOTS.includes(g.slot));
  const armor = (b.gear || []).filter((g: any) => !WEAPON_SLOTS.includes(g.slot));
  const tactics = tacticsFor(b.normalizedName);
  const hp = total(b.health || []);
  const guards = (b.spawns[0]?.escorts || []).reduce((n: number, e: any) => n + (e.count || 0), 0);
  // Пилюли заголовка: не больше трёх карт, остальные — «ещё N» (все карты есть в «Где искать»)
  const mapPills = capList([
    ...(missingHome(b) ? [`${missingHome(b)} (обычно)`] : []),
    ...b.spawns.map((s: any) => <>{s.map}: шанс <b>{Math.round(s.chance * 100)}%</b></>),
  ], 3);

  const GearBlock = ({ groups }: { groups: any[] }) => (
    <div className="gear-list">
      {groups.map((g: any) => (
        <div key={g.slot} className="gear-slot">
          <div className="gear-slot-name">{SLOT_RU[g.slot] || g.slot}</div>
          {g.items.map((x: any) => {
            const it = items.get(x.id);
            return (
              <div key={x.id} className="gear-item">
                <Img src={it?.iconLink} alt="" size={40} />
                <span className="grow">{it?.name || '…'}</span>
                <span className="muted small" title="В какой доле наборов встречается">{Math.round(x.share * 100)}%</span>
              </div>
            );
          })}
        </div>
      ))}
    </div>
  );

  return (
    // Порядок блоков на телефоне задаётся в r3-raid.css (order у классов r3-b-*): «Где искать» и тактика — наверх
    <section className="boss-page r3-boss rr-boss">
      <PageHeader route="bosses" back={{ href: '#/bosses', label: 'Все боссы' }} title={b.name}
        meta={[
          hp > 0 ? <><b className="accent">{num(hp)} HP</b> · в {(hp / PMC_TOTAL).toFixed(1).replace('.', ',')} раза больше ЧВК</> : null,
          ...mapPills.shown,
          mapPills.rest > 0 ? `ещё ${mapPills.rest}` : null,
        ]} />

      <div className="boss-hero">
        <div className="card boss-poster r3-b-poster">
          <Portrait src={b.imagePosterLink} alt={b.name} big />
          {guards > 0 && <span className="r6-stamp rr-stamp rr-poster-stamp" title="Охрана на самой вероятной карте">Охрана {guards}</span>}
        </div>
        <div className="card boss-hero-3d r3-b-3d">
          {!(b.health?.length > 0) ? <div className="state">Данных о здоровье нет</div>
            : show3d ? (
              <Boss3DBoundary>
                <Suspense fallback={<div className="boss3d"><div className="state small"><span className="spinner" /> Загружаю 3D…</div></div>}>
                  <Boss3D name={b.name} health={b.health} gear={gear3d} />
                </Suspense>
              </Boss3DBoundary>
            ) : (
              <div className="r3-3d-off">
                <button type="button" className="btn ghost" onClick={() => setShow3d(true)}>Показать 3D</button>
                <span className="muted small">3D-модель с подписями здоровья. Загружается отдельно — может занять время на мобильной сети.</span>
              </div>
            )}
        </div>
      </div>

      {b.health?.length > 0 && (
        <div className="card r3-b-hp">
          <h3>Здоровье по частям тела</h3>
          <p className="muted small">Полная полоса — самый живучий босс по этой части тела.</p>
          <div className="hp-bars rr-hp">
            {PARTS.map((id) => {
              const v = hpOf(b.health, id);
              const max = maxHp[id] || Math.max(v, PMC[id]);
              return (
                <div key={id} className="hp-row">
                  <span className="hp-name">{PART_RU[id]}</span>
                  <div className="hp-track">
                    <i className="hp-fill" style={{ width: `${(v / max) * 100}%`, background: colorFor(ratio(b.health, id)) }} />
                    <i className="hp-pmc" style={{ left: `${(PMC[id] / max) * 100}%` }} title={`ЧВК: ${PMC[id]}`} />
                  </div>
                  <b className="hp-val rr-num">{v}</b>
                </div>
              );
            })}
          </div>
          <div className="hp-legend small muted">
            Цвет — во сколько раз крепче обычного ЧВК:
            <span><i style={{ background: colorFor(1) }} />как ЧВК</span>
            <span><i style={{ background: colorFor(2) }} />×2</span>
            <span><i style={{ background: colorFor(3) }} />×3</span>
            <span><i style={{ background: colorFor(4) }} />×4+</span>
            <span><i className="pmc-mark" />уровень ЧВК</span>
          </div>
        </div>
      )}

      <div className="boss-cols">
        <div className="card r3-b-weapons">
          <h3>Вооружение</h3>
          {weapons.length ? <GearBlock groups={weapons} /> : <div className="muted small">Нет данных</div>}
        </div>
        <div className="card r3-b-armor">
          <h3>Броня и снаряжение</h3>
          {armor.length ? <GearBlock groups={armor} /> : <div className="muted small">Нет данных</div>}
        </div>
      </div>
      <p className="muted small r3-b-gearnote">Процент — в какой доле наборов снаряжения босса встречается предмет. Набор выбирается случайно при появлении.</p>

      <div className="boss-cols">
        <div className="card r3-b-tac">
          <div className="r3-b-tactics">
            <h3>Тактика боя</h3>
            {b.note && <p className="note rr-fieldnote">{b.note}</p>}
            {tactics ? <ul className="tactics rr-tactics">{tactics.map((t, i) => <li key={i}>{t}</li>)}</ul> : !b.note && <div className="muted small">Советов пока нет.</div>}
          </div>
          <div className="r3-b-where">
            <h4>Где искать</h4>
            <div className="muted small">Процент — шанс, что босс будет в рейде на этой карте. «Точки» — где именно он появляется.</div>
            {missingHome(b) && (
              <div className="alert info small">Постоянное место — <b>{missingHome(b)}</b>. Сейчас tarkov.dev его не показывает: скорее всего, идёт ивент и босса временно заменили. Ниже — карты по текущим данным.</div>
            )}
            {b.spawns.map((s: any, i: number) => (
              <div key={i} className="spawn" style={{ '--i': Math.min(i, 8) } as React.CSSProperties}>
                <div className="kv"><span>{s.map}</span><b className="rr-num">{Math.round((s.chance || 0) * 100)}%</b></div>
                <div className="bar rr-meter"><i style={{ width: `${Math.round((s.chance || 0) * 100)}%` }} /></div>
                {s.locs.length > 0 && <div className="muted small">Точки: {s.locs.map((l: any) => `${l.name}${l.chance ? ` (${Math.round(l.chance * 100)}%)` : ''}`).join(', ')}</div>}
                {s.escorts.length > 0 && <div className="muted small">Охрана: {s.escorts.map((e: any) => `${e.name}${e.count ? ` ×${e.count}` : ''}`).join(', ')}</div>}
              </div>
            ))}
          </div>
        </div>
        <div className="card r3-b-loot">
          <h3>Лут</h3>
          {b.loot?.length ? (
            <div className="loot-grid">
              {b.loot.map((x: any) => {
                const it = items.get(x.id);
                return (
                  <div key={x.id} className="loot-item" title={it?.name}>
                    <Img src={it?.iconLink} alt="" size={48} />
                    <div className="small loot-name">{it?.shortName || it?.name || '…'}</div>
                    <div className="small"><b>{x.chance >= 1 ? Math.round(x.chance) : x.chance.toFixed(1)}%</b>{it?.avg24hPrice ? <span className="muted"> · {rub(it.avg24hPrice)}</span> : null}</div>
                  </div>
                );
              })}
            </div>
          ) : <div className="muted small">Нет данных</div>}
          <p className="muted small">Шанс найти предмет у босса (карманы и рюкзак).</p>
        </div>
      </div>
    </section>
  );
}
