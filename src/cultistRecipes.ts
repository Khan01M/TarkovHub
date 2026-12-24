// Рецепты круга сектантов и списки сообщества, проверено 24.12.2026.
// Источники: вики (Hideout, rev. 370568) и cultistcircle.com; игра рецепты не публикует, в API tarkov.dev их нет.
// rel: A — две площадки сообщества, B — одна (или одна + эмулятор): перед дорогой жертвой помечать как непроверенное.
// Ключи — id предметов tarkov.dev, в комментарии normalizedName.

export type CircleRecipe = {
  /** Что положить: id предмета → количество, состав должен совпасть точно */
  in: Record<string, number>;
  /** Что выходит: для all — одна запись, для oneOf — варианты, для random — пусто (см. random и pool) */
  outputs: Record<string, number>[];
  kind: 'all' | 'oneOf' | 'random';
  random?: string;
  pool?: string[];
  sec: number;
  repeatable: boolean;
  rel: 'A' | 'B';
  /** Только в этих режимах; не задано — во всех */
  modes?: string[];
  quest?: string;
  note?: string;
};

export const CIRCLE_RECIPES: CircleRecipe[] = [
  // icebreaker-model-kit
  { in: { '6a3d38063357ef2b260d1891': 1 }, outputs: [{ '6a4ff1e23e95f68a650fcb13': 1 }], kind: 'all', sec: 21966, repeatable: true, rel: 'B' },
  // icebreaker-model
  { in: { '6a4ff1e23e95f68a650fcb13': 1 }, outputs: [{ '6a3d38063357ef2b260d1891': 1 }], kind: 'all', sec: 57966, repeatable: true, rel: 'B' },
  // black-division-operator-figurine
  { in: { '6ad9cd192b8132e9720f993a': 1 }, outputs: [{ '68947a4be4bf255d1b0ca746': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // wedge-figurine
  { in: { '6ad9cf0b5394c084310cac90': 1 }, outputs: [{ '69f07893e761ac1c200ae15b': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // black-division-team-leader-figurine
  { in: { '6ad9cce9e1f879d17605ca33': 1 }, outputs: [{ '689479a4a733b1602007e2eb': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // wedge-figurine + black-division-team-leader-figurine + black-division-operator-figurine
  { in: { '6ad9cf0b5394c084310cac90': 1, '6ad9cce9e1f879d17605ca33': 1, '6ad9cd192b8132e9720f993a': 1 }, outputs: [{ '617aa4dd8166f034d57de9c5': 4, '6a8c4c7999baf8bd5802f7fe': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // 5x bd-dogtag-ferrum
  { in: { '6a461aed7391ab085a093760': 5 }, outputs: [{ '6a3563dacdaebb512e0a009c': 1 }], kind: 'all', sec: 21355, repeatable: false, rel: 'B', modes: ['pvp-season'], note: 'cultistcircle 2026-10-28: только сезонный режим, в обычных PvP/PvE не работает; на вики 5 ч 56 мин; разовость не подтверждена' },
  // 5x ref-figurine
  { in: { '68f26063b2b53abd200b9553': 5 }, outputs: [], kind: 'random', random: 'случайный предмет Arena BattlePass', sec: 39960, repeatable: true, rel: 'A' },
  // pmc-origins-figurine
  { in: { '6841b6b674a3c16f5e03d653': 1 }, outputs: [{ '6841b6b674a3c16f5e03d653': 1 }], kind: 'all', sec: 3960, repeatable: true, rel: 'A' },
  // christmas-tree-ornament-silver + christmas-tree-ornament-red + christmas-tree-ornament-violet
  { in: { '5df8a72c86f77412640e2e83': 1, '5df8a6a186f77412640e2e80': 1, '5df8a77486f77412672a1e3f': 1 }, outputs: [{ '655c67ab0d37ca5135388f4b': 2 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // jaeger-figurine
  { in: { '68f25faa22c8979ee308f4da': 1 }, outputs: [{ '60db29ce99594040e04c4a27': 1, '635a758bfefc88a93f021b8a': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // lightkeeper-figurine
  { in: { '68f25fdf928cd23ddf0471fb': 1 }, outputs: [{ '64d0b40fbe2eed70e254e2d4': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // ragman-figurine
  { in: { '68f25f3a5d977110860c3350': 1 }, outputs: [{ '5ab8f85d86f7745cd93a1cf5': 1 }, { '5aa2b923e5b5b000137b7589': 1 }, { '5aa2b9aee5b5b00015693121': 1 }, { '5ab8f4ff86f77431c60d91ba': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A' },
  // btr-figurine
  { in: { '68f2608301fb9de974058be6': 1 }, outputs: [{ '5d0379a886f77420407aa271': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // hideout-cat-figurine
  { in: { '68f260d7b84c6e1f8a09cffd': 1 }, outputs: [{ '59e3658a86f7741776641ac4': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // duck-figurine
  { in: { '697cddb414e932098005748d': 1 }, outputs: [{ '69774bb0a247161ff1068335': 5 }], kind: 'all', sec: 3960, repeatable: false, rel: 'B', modes: ['regular'] },
  // 5x can-of-duck-pate
  { in: { '69774bb0a247161ff1068335': 5 }, outputs: [{ '697cddb414e932098005748d': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // labrys-research-notes
  { in: { '679b992329acd1f2f60985a5': 1 }, outputs: [{ '679b9819a2f2dd4da9023512': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // elvisvista-figurine
  { in: { '690c70a2a1461a01d605a1bd': 1 }, outputs: [{ '690c70a2a1461a01d605a1bd': 1, '572b7d8524597762b472f9d1': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // fence-figurine
  { in: { '68f25da3b84c6e1f8a09cffb': 1 }, outputs: [{ '68f25da3b84c6e1f8a09cffb': 3 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // mechanic-figurine
  { in: { '68f25f1201fb9de974058be4': 1 }, outputs: [{ '57347c77245977448d35f6e2': 2, '544fb5454bdc2df8738b456a': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // peacekeeper-figurine
  { in: { '68f25eef19a2b503d70dc291': 1 }, outputs: [{ '5ab8e4ed86f7742d8e50c7fa': 2 }, { '5ab8e4ed86f7742d8e50c7fa': 1, '5aa7d03ae5b5b00016327db5': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A', note: 'вики знает только 2x MF-UNTAR' },
  // prapor-figurine
  { in: { '68f25c64b2b53abd200b954f': 1 }, outputs: [{ '5bc9be8fd4351e00334cae6e': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // skier-figurine
  { in: { '68f25eba19a2b503d70dc28f': 1 }, outputs: [{ '5b4329075acfc400153b78ff': 1, '56742c324bdc2d150f8b456d': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // therapist-figurine
  { in: { '68f25ce9b2b53abd200b9551': 1 }, outputs: [{ '544fb45d4bdc2dee738b4568': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // walking-tank-figurine
  { in: { '68f26124b84c6e1f8a09cfff': 1 }, outputs: [], kind: 'random', random: '5 предметов из пула, возможны повторы', pool: ['59e7635f86f7742cbf2c1095', '5bfd297f0db834001a669119', '5bf3e03b0db834001d2c4a9c', '59e7643b86f7742cbf2c109a', '5645bc214bdc2d363b8b4571'], sec: 3960, repeatable: false, rel: 'A' },
  // mastichin-figurine
  { in: { '68f261f6928cd23ddf0471fd': 1 }, outputs: [{ '664d3ddfdda2e85aca370d75': 1, '675aaab74bca0b001d02f356': 1, '5e54f62086f774219b0f1937': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // 6-sten-140-m-military-battery
  { in: { '5d03794386f77420415576f5': 1 }, outputs: [{ '6939948dc2ceb9acd7082eb2': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // domontovich-ushanka-hat
  { in: { '6937f02dfd6488bb27024839': 1 }, outputs: [{ '63a39ce4cd6db0635c1975fa': 1, '620109578d82e67e7911abf2': 1, '5d403f9186f7743cac3f229b': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // nut-sack-balaclava
  { in: { '69398e94ca94fd2877039504': 1 }, outputs: [{ '5c06c6a80db834001b735491': 1, '60a7acf20c5cb24b01346648': 1, '59e7708286f7742cbd762753': 2, '60bf74184a63fc79b60c57f6': 1 }, { '5c06c6a80db834001b735491': 1, '60a7acf20c5cb24b01346648': 1, '59e7708286f7742cbd762753': 1, '5aa2b9ede5b5b000137b758b': 1, '60bf74184a63fc79b60c57f6': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A', note: 'второй вариант есть только на cultistcircle' },
  // christmas-tree-ornament-red
  { in: { '5df8a6a186f77412640e2e80': 1 }, outputs: [{ '5df8a72c86f77412640e2e83': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // christmas-tree-ornament-silver
  { in: { '5df8a72c86f77412640e2e83': 1 }, outputs: [{ '5df8a77486f77412672a1e3f': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // christmas-tree-ornament-violet
  { in: { '5df8a77486f77412672a1e3f': 1 }, outputs: [{ '5df8a6a186f77412640e2e80': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // tigzresq-splint
  { in: { '6937ecf8628ee476240c07cb': 1 }, outputs: [{ '62a09cfe4f842e1bd12da3e4': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // mazoni-golden-dumbbell
  { in: { '6937edb912d456a817083e82': 1 }, outputs: [{ '6937edb912d456a817083e82': 1 }], kind: 'all', sec: 3960, repeatable: true, rel: 'A' },
  // augmentin-antibiotic-pills
  { in: { '590c695186f7741e566b64a2': 1 }, outputs: [{ '5fca138c2a7b221b2852a5c6': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // pumpkin-with-sweets
  { in: { '634959225289190e5e773b3b': 1 }, outputs: [{ '59ef13ca86f77445fd0e2483': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // jack-o-lantern-tactical-pumpkin-helmet
  { in: { '59ef13ca86f77445fd0e2483': 1 }, outputs: [], kind: 'random', random: 'случайная еда и напитки', sec: 3960, repeatable: false, rel: 'B' },
  // wd-40-400ml
  { in: { '590c5c9f86f77477c91c36e7': 1 }, outputs: [{ '590c5bbd86f774785762df04': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // bottle-of-water-06l
  { in: { '5448fee04bdc2dbc018b4567': 1 }, outputs: [{ '5e2af47786f7746d404f3aaa': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // nailhead-figurine + xenoalien-figurine + pointy-guy-figurine + petya-crooker-figurine + count-bloodsucker-figurine
  { in: { '679b9cce4e4ed4b3b40ae5c5': 1, '679b9d55708cfcb2060b9ae3': 1, '679b9d6390622daf9708da76': 1, '679b9d43597ba2ed120c3d44': 1, '679b9d4b3374fb14f40efe6d': 1 }, outputs: [{ '67ea616a74f765cefd009fb7': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // nailhead-figurine
  { in: { '679b9cce4e4ed4b3b40ae5c5': 1 }, outputs: [{ '590c31c586f774245e3141b2': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // xenoalien-figurine
  { in: { '679b9d55708cfcb2060b9ae3': 1 }, outputs: [{ '590c346786f77423e50ed342': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // pointy-guy-figurine
  { in: { '679b9d6390622daf9708da76': 1 }, outputs: [{ '64d4b23dc1b37504b41ac2b6': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // petya-crooker-figurine
  { in: { '679b9d43597ba2ed120c3d44': 1 }, outputs: [{ '62a09e974f842e1bd12da3f0': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // count-bloodsucker-figurine
  { in: { '679b9d4b3374fb14f40efe6d': 1 }, outputs: [{ '5b4335ba86f7744d2837a264': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // secure-container-gamma-1
  { in: { '665ee77ccf2d642e98220bca': 1 }, outputs: [{ '5857a8bc2459772bad15db29': 1 }], kind: 'all', sec: 360, repeatable: false, rel: 'A' },
  // secure-container-kappa
  { in: { '5c093ca986f7740a1867ab12': 1 }, outputs: [{ '676008db84e242067d0dc4c9': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // cultist-figurine
  { in: { '655c669103999d3c810c025b': 1 }, outputs: [{ '635267ab3c89e2112001f826': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // 5x cultist-figurine
  { in: { '655c669103999d3c810c025b': 5 }, outputs: [{ '5fc64ea372b0dd78d51159dc': 1 }], kind: 'all', sec: 39960, repeatable: false, rel: 'A' },
  // killa-figurine
  { in: { '66572c82ad599021091c6118': 1 }, outputs: [{ '5c0e874186f7745dc7616606': 1, '5c0e842486f77443a74d2976': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // tagilla-figurine
  { in: { '66572cbdad599021091c611a': 1 }, outputs: [{ '60a7ad3a0c5cb24b0134664a': 1 }, { '60a7ad2a2198820d95707a2e': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A' },
  // reshala-figurine
  { in: { '66572be36a723f7f005a066e': 1 }, outputs: [{ '5b3b713c5acfc4330140bd8d': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // den-figurine
  { in: { '66572b8d80b1cd4b6a67847f': 1 }, outputs: [{ '5bc9b9ecd4351e3bac122519': 1 }, { '62a09dd4621468534a797ac7': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A' },
  // politician-mutkevich-figurine
  { in: { '655c66e40b2de553b618d4b8': 1 }, outputs: [{ '5d40407c86f774318526545a': 3 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // scav-figurine
  { in: { '655c673673a43e23e857aebd': 1 }, outputs: [{ '56e335e4d2720b6c058b456d': 1 }, { '572b7adb24597762ae139821': 1 }], kind: 'oneOf', sec: 3960, repeatable: false, rel: 'A' },
  // ryzhy-figurine
  { in: { '655c67782a1356436041c9c5': 1 }, outputs: [{ '5ed5166ad380ab312177c100': 1, '59e3577886f774176a362503': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // bear-operative-figurine
  { in: { '655c652d60d0ac437100fed7': 1 }, outputs: [{ '590c657e86f77412b013051d': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // usec-operative-figurine
  { in: { '655c663a6689c676ce57af85': 1 }, outputs: [{ '5c0e655586f774045612eeb2': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // mr-kermans-cat-hologram
  { in: { '6638a5474e92f038531e210e': 1 }, outputs: [{ '6638a5474e92f038531e210e': 1, '5c94bbff86f7747ee735c08f': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // ded-moroz-figurine
  { in: { '655c67ab0d37ca5135388f4b': 1 }, outputs: [{ '61b9e1aaef9a1b5d6a79899a': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A' },
  // relaxation-room-key
  { in: { '6582dbf0b8d7830efc45016f': 1 }, outputs: [{ '5d1b376e86f774252519444e': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A', note: 'SPT помечает повторяемым' },
  // dundukk-sport-sunglasses
  { in: { '5aa2b986e5b5b00014028f4c': 1 }, outputs: [{ '62a091170b9d3c46de5b6cf2': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A', note: 'SPT помечает повторяемым' },
  // soap
  { in: { '5c13cd2486f774072c757944': 1 }, outputs: [{ '62a0a098de7ac8199358053b': 1 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A', note: 'SPT помечает повторяемым' },
  // zarya-stun-grenade
  { in: { '5a0c27731526d80618476ac4': 1 }, outputs: [{ '5d1b392c86f77425243e98fe': 2 }], kind: 'all', sec: 3960, repeatable: false, rel: 'A', note: 'SPT помечает повторяемым' },
  // physical-bitcoin
  { in: { '59faff1d86f7746c51718c9c': 1 }, outputs: [{ '5e2aedd986f7746d404f3aa4': 2, '5c12620d86f7743f8b198b72': 2 }], kind: 'all', sec: 39960, repeatable: false, rel: 'A' },
  // ledx-skin-transilluminator
  { in: { '5c0530ee86f774697952d952': 1 }, outputs: [{ '6389c8c5dbfd5e4b95197e6b': 1 }], kind: 'all', sec: 39960, repeatable: false, rel: 'A' },
  // left-half-of-a-physical-bitcoin
  { in: { '68f11adfcd0babab2c0fb003': 1 }, outputs: [{ '68f119c6121d878a2303eee3': 1 }], kind: 'all', sec: 666, repeatable: true, rel: 'A' },
  // right-half-of-a-physical-bitcoin
  { in: { '68f119c6121d878a2303eee3': 1 }, outputs: [{ '68f11adfcd0babab2c0fb003': 1 }], kind: 'all', sec: 666, repeatable: true, rel: 'A' },
  // left-half-of-a-physical-bitcoin + right-half-of-a-physical-bitcoin
  { in: { '68f11adfcd0babab2c0fb003': 1, '68f119c6121d878a2303eee3': 1 }, outputs: [{ '59faff1d86f7746c51718c9c': 1 }], kind: 'all', sec: 666, repeatable: true, rel: 'A' },
  // secure-container-gamma-loui-peeton
  { in: { '68f117b8121d878a2303eee0': 1 }, outputs: [{ '68f117b8121d878a2303eee0': 1 }], kind: 'all', sec: 3960, repeatable: true, rel: 'A' },
  // programmers-diary-copy + expeditionary-fuel-tank + zibbo-lighter
  { in: { '6866665cdf54e1190902df55': 1, '5d1b371186f774253763a656': 1, '56742c2e4bdc2d95058b456d': 1 }, outputs: [{ '686666db646d47fec3018925': 1 }], kind: 'all', sec: 66, repeatable: false, rel: 'B', quest: 'Friend from Norvinsk' },
  // map-piece
  { in: { '686665484c6f39163e076c3d': 1 }, outputs: [{ '6866665cdf54e1190902df55': 1 }], kind: 'all', sec: 66, repeatable: false, rel: 'B', quest: 'Friend from Norvinsk' },
];

/** Круг не принимает (список cultistcircle.com). Не нашлись в tarkov.dev: Christmas gift; Small Christmas gift; Thumb drive with military data. */
export const NOT_ACCEPTED: ReadonlySet<string> = new Set([
  '62389aaba63f32501b1b444f', // 26x75mm-flare-cartridge-green
  '62389ba9a63f32501b1b4451', // 26x75mm-flare-cartridge-red
  '62389bc9423ed1685422dc57', // 26x75mm-flare-cartridge-white
  '62389be94d5d474bf712e709', // 26x75mm-flare-cartridge-yellow
  '635267f063651329f75a4ee8', // 26x75mm-flare-cartridge-acid-green
  '5d1b36a186f7742523398433', // metal-fuel-tank
  '5d1b371186f774253763a656', // expeditionary-fuel-tank
  '5449016a4bdc2d6f028b456f', // roubles
  '5696686a4bdc2da3298b456a', // dollars
  '569668774bdc2da2298b4568', // euros
  '5d235b4d86f7742e017bc88a', // gp-coin
  '666b11055a706400b717cfa5', // tripwire-installation-kit
  '61605e13ffa6e502ac5e7eef', // vortex-ranger-1500-rangefinder
  '62e910aaf957f2915e0a5e36', // digital-secure-dsp-radio-transmitter
  '6655e35b6bc645cb7b059912', // the-eye-mortar-strike-signaling-device
  '65ddcc9cfa85b9f17d0dfb07', // mark-of-the-unheard
  '66d9f7256916142b3b02276e', // radar-station-spare-parts
  '66d9f8744827a77e870ecaf1', // gary-zont-portable-electronic-warfare-device
  '64d0b40fbe2eed70e254e2d4', // sacred-amulet
  '5ac78a9b86f7741cca0bbd8d', // signal-jammer
  '66d9f7e7099cf6adcc07a369', // kosa-uav-electronic-jamming-device
  '6038d614d10cbf667352dd44', // hazard-4-takedown-sling-backpack-multicam
  '6034d103ca006d2dca39b3f0', // hazard-4-takedown-sling-backpack-black
  '5c0e774286f77468413cc5b2', // mystery-ranch-blackjack-50-backpack-multicam
  '59e763f286f7742ee57895da', // pilgrim-tourist-backpack
  '5ab8ebf186f7742d8b372e80', // sso-attack-2-raid-backpack-khaki
  '5df8a4d786f77412672a1e3b', // 6sh118-raid-backpack-emr
  '656e0436d44a1bb4220303a0', // mystery-ranch-satl-bridger-assault-pack-foliage
  '5f5e46b96bdad616ad46d613', // eberlestock-f4-terminator-load-bearing-backpack-tiger-stripe
  '6034d2d697633951dc245ea6', // eberlestock-g2-gunslinger-ii-backpack-dry-earth
  '67458730df3c1da90b0b052b', // 511-tactical-rush-100-backpack-black
  '61b9e1aaef9a1b5d6a79899a', // santas-bag
  '66d98233302686954b0c6f81', // rsp-30-reactive-signal-cartridge-blue
  '66d9f1abb16d9aacf5068468', // rsp-30-reactive-signal-cartridge-special-yellow
  '675ea3d6312c0a5c4e04e317', // rsp-30-reactive-signal-cartridge-firework
  '67409848d0b2f8eb9b034db9', // sealed-box
  '67408903268737ef6908d432', // contraband-box
  '6740987b89d5e1ddc603f4f0', // locked-case
  '67449b6c89d5e1ddc603f504', // case-key
  '679baa2c61f588ae2b062a24', // key-01
  '679baa4f59b8961f370dd683', // key-02
  '679baa5a59b8961f370dd685', // key-03
  '679baa9091966fe40408f149', // key-04
  '679b992329acd1f2f60985a5', // labrys-research-notes
  '679b946f90622daf9708da6d', // final-moment-poster
  '679b94734e9ca6b3d80586a7', // taurus-poster
  '679b9477708cfcb2060b9ade', // tark-souls-poster
  '679b944d597ba2ed120c3d3c', // last-breath-poster
  '64897ffc3656831810043165', // sealed-weapon-case
  '67d3ed3271c17ff82e0a5b0b', // key-case
  '6526909b539ee574cb624991', // audio-recorder
  '6900a54ae85e475e590c96be', // interchange-underground-utility-plan
  '67c031b79320f644db06f456', // blank-rfid-keycard
  '68e95f4fa4a577e907015787', // reshalas-bunkhouse-key
  '68e960db934bf7b02d005dab', // zmeisky-3-apartment-key
  '68e63b56ad8cba49190ea529', // rus-post-car-key
  '68e9654d72488961110dbf69', // rb-pkpts-key
  '67ee7680562d5057e60ccc3a', // terragroup-corporate-apartment-key
  '68e95d71a3d110355b03e529', // elektroniks-key
  '693bfb50d5c25889e701d444', // nut-can
  '6819f8df28294ec0730db6b4', // sz-1-explosive-charge
  '6ac4cfbc99bdd7779608792f', // scourges-smartphone
  '6ac4d528d8aa0d51df01995c', // precursor-container
  '6ad9d46e5301ed3de9046687', // mei-mei-poster
  '6acc4af5ada0d6309902b049', // infected-tissue-sample
]);

/** Никогда не выпадает за 6-часовой ритуал (cultistcircle.com) */
export const NEVER_SIX_HOUR: ReadonlySet<string> = new Set([
  '5c0530ee86f774697952d952', // ledx-skin-transilluminator
  '6389c7f115805221fb410466', // far-forward-gps-signal-amplifier-unit
  '6389c85357baa773a825b356', // advanced-current-converter
]);

/** basePrice из режима regular для предметов, у которых в pve стоит 0 (tarkov.dev, 24.12.2026).
 *  Все они не продаются на барахолке; ради них качать второй набор предметов (~1,8 МБ) не стоит. */
export const BASE_PRICE_FALLBACK: Record<string, number> = {
  '63a39ddda3a2b32b5f6e007a': 20000, // apartment-locked-room-safe-key
  '63a39e5b234195315d4020bf': 20000, // housing-office-second-floor-safe-key
  '63a39e6acd6db0635c1975fe': 20000, // housing-office-first-floor-safe-key
  '64897ffc3656831810043165': 100, // sealed-weapon-case
  '64898e9db18e646e992aba47': 100, // sealed-weapon-case-1
  '648990314b4d2b31b63a46fc': 100, // sealed-weapon-case-2
  '648996987063b903ff4b8561': 100, // sealed-weapon-case-3
  '6489981f7063b903ff4b8565': 100, // sealed-weapon-case-4
  '64899a35fc093676bb0f57e3': 100, // sealed-weapon-case-5
  '64899ec0a236de328b12db52': 100, // sealed-weapon-case-6
  '64899f4189de40533661a0c0': 100, // sealed-weapon-case-7
  '6489a0a4fc493c59d15fec05': 100, // sealed-weapon-case-8
  '6489a233a236de328b12db56': 100, // sealed-weapon-case-9
  '6489a344fc493c59d15fec0f': 100, // sealed-weapon-case-10
  '6489a7d87063b903ff4b85cc': 100, // sealed-weapon-case-11
  '6489a97645f9ca4ba51c4dd0': 100, // sealed-weapon-case-12
  '6489aa584b6fc03d00374e59': 100, // sealed-weapon-case-13
  '6489ab9645f9ca4ba51c4dd7': 100, // sealed-weapon-case-14
  '6489b2b131a2135f0d7d0fcb': 100, // sealed-weapon-case-15
  '6489b73cebac5a4a1b73cab7': 100, // sealed-weapon-case-16
  '6489b88bcf0cd80b7e749069': 100, // sealed-weapon-case-17
  '6489b91dd0c36c0a4925c4b4': 100, // sealed-weapon-case-18
  '6489b99eebac5a4a1b73cabc': 100, // sealed-weapon-case-19
  '6489ba157c07471efa3e03b4': 100, // sealed-weapon-case-20
  '6489ba92a74e43447b64d5e2': 100, // sealed-weapon-case-21
  '6489bbd6d0c36c0a4925c4b8': 100, // sealed-weapon-case-22
  '6489bd7b79295b4f753d486a': 100, // sealed-weapon-case-23
  '6489bed4a53c8c047c3dc361': 100, // sealed-weapon-case-24
  '6489bfa844d98e01bc4c420e': 100, // sealed-weapon-case-25
  '6489c03c8bc5233fdc78e788': 100, // sealed-weapon-case-26
  '6489c0508bc5233fdc78e78c': 100, // sealed-weapon-case-27
  '6489c0df7c07471efa3e03b8': 100, // sealed-weapon-case-28
  '6489c0f731a2135f0d7d0fd5': 100, // sealed-weapon-case-29
  '6489c12f8bc5233fdc78e790': 100, // sealed-weapon-case-30
  '6489c164a53c8c047c3dc365': 100, // sealed-weapon-case-31
  '6489c200cf0cd80b7e74906d': 100, // sealed-weapon-case-32
  '6489c2aad0c36c0a4925c4bc': 100, // sealed-weapon-case-33
  '6489c30331a2135f0d7d0fd9': 100, // sealed-weapon-case-34
  '6489c46eebac5a4a1b73cac0': 100, // sealed-weapon-case-35
  '6489c5cb44d98e01bc4c4212': 100, // sealed-weapon-case-36
  '6489c65cd0c36c0a4925c4c0': 100, // sealed-weapon-case-37
  '6489c753a74e43447b64d5e6': 100, // sealed-weapon-case-38
  '6489c80e7c07471efa3e03bc': 100, // sealed-weapon-case-39
  '6489c8a1a53c8c047c3dc369': 100, // sealed-weapon-case-40
  '6489c8dba53c8c047c3dc36d': 100, // sealed-weapon-case-41
  '6489c99f7c07471efa3e03c0': 100, // sealed-weapon-case-42
  '6489ca66d0c36c0a4925c4c4': 100, // sealed-weapon-case-43
  '6489cad98bc5233fdc78e794': 100, // sealed-weapon-case-44
  '6489cb4fa74e43447b64d5ea': 100, // sealed-weapon-case-45
  '6489cc4379295b4f753d486e': 100, // sealed-weapon-case-46
  '6489cca131a2135f0d7d0fdd': 100, // sealed-weapon-case-47
  '6489d812cf0cd80b7e749071': 100, // sealed-weapon-case-48
  '6489d89debac5a4a1b73caf7': 100, // sealed-weapon-case-49
  '6582dc63cafcd9485374dbc5': 19020, // unity-credit-bank-archive-room-key
  '660ea4ba5a58d057b009efab': 15387, // m60-762x51-lbt-100-round-feed-tray-pouch
  '68bedd43af253218c00ebbb2': 6700, // mirror-glasses-white
  '68bedd86191bb52a5605af8e': 6700, // mirror-glasses-green
  '68bedd9879c8186398098e69': 6700, // mirror-glasses-blue
  '68bede1d233f2c935b0eda02': 6700, // shutter-glasses-blue
  '68bede2876e02b9e340ef10f': 6700, // shutter-glasses-green
  '68bede2fd6da72c13f03db91': 6700, // shutter-glasses-red
  '68bee238a48c3c320808abc4': 50238, // devtas-samurai-menpo-mask-gold
  '68bee23f6b0736bebc012add': 50238, // devtas-samurai-menpo-mask-purple
  '6a144084b2b53cd4130fd5ee': 100, // wooden-gear-crate
  '6a15aa0d816d808b87018fba': 100, // wooden-gear-crate-1
  '6a15aa58f5fb928cb60b41d9': 100, // wooden-gear-crate-2
  '6a15ad908daf6b1a850fa222': 100, // wooden-gear-crate-3
  '6a15add404515c87fd0656cd': 100, // wooden-gear-crate-4
  '6a15ae0f0362c85e4a058dff': 100, // wooden-gear-crate-5
  '6a15ae38656ef6e01c0171ca': 100, // wooden-gear-crate-6
  '6a15ae56c32e3ce659049ab2': 100, // wooden-gear-crate-7
  '6a15aeacf5fb928cb60b41e1': 100, // wooden-gear-crate-8
  '6a15aee19da028489f0f46a8': 100, // wooden-gear-crate-9
  '6a15af4c0362c85e4a058e06': 100, // wooden-gear-crate-10
  '6a15af7604515c87fd0656d5': 100, // wooden-gear-crate-11
  '6a15afa4f5fb928cb60b41e6': 100, // wooden-gear-crate-12
  '6a15aff417b1c2a2ef025d6e': 100, // wooden-gear-crate-13
  '6a15b04b816d808b87018fca': 100, // wooden-gear-crate-14
  '6a15b07017b1c2a2ef025d73': 100, // wooden-gear-crate-15
  '6a15b09123501e13eb018e71': 100, // wooden-gear-crate-16
  '6a15b0be081d9789d702287c': 100, // wooden-gear-crate-17
  '6a39244f3f411d06e104675a': 100, // plastic-gear-crate
  '6a392584823c43df2b0a7a2a': 100, // plastic-gear-crate-1
  '6a392a4005ea1606a30c4eac': 100, // plastic-gear-crate-2
  '6a392ba9c338768a040044a9': 100, // plastic-gear-crate-3
  '6a392c429bd2051ce5035e4d': 100, // plastic-gear-crate-4
  '6a392cd0a762b13f4504d861': 100, // plastic-gear-crate-5
  '6a392dd1a762b13f4504d867': 100, // plastic-gear-crate-6
  '6a392eaf8ef83e72b9093970': 100, // plastic-gear-crate-7
  '6a392fe6c338768a040044b1': 100, // plastic-gear-crate-8
  '6a393eb48454de17830a2e06': 100, // plastic-gear-crate-9
  '6a393f7705ea1606a30c4eb8': 100, // plastic-gear-crate-10
  '6a3940136b6da6d9e409f397': 100, // plastic-gear-crate-11
  '6a565aede592c037e10a3c16': 25160, // direct-action-thunderbolt-compact-chest-rig-marauder
  '6a845cfd8d1432eeb8016ab9': 21100, // devtac-ronin-face-armor-plague
};
