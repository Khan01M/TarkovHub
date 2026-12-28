// Барахолка сезона «UNTAR Control»: торгует за евро и закрыта, пока игроки не выполнят общее задание Миротворца.
// tarkov.dev отдаёт её цены как есть, в евро, а у закрытой — последние замеры. Приводим к виду остальных режимов:
// рубли, и только свежие цены. Откроется — цены появятся сами.
const EURO = '569668774bdc2da2298b4568';
const FRESH_MS = 24 * 60 * 60 * 1000;
const FIELDS = ['avg24hPrice', 'low24hPrice', 'high24hPrice', 'lastLowPrice'] as const;
const seen = new WeakSet<object>(); // набор лежит в памяти и выдаётся много раз — пересчитываем один раз

/** Сколько рублей стоит евро у торговца */
export function euroRate(items: Record<string, any>): number | null {
  const o = (items[EURO]?.buyFromTrader || []).filter((x: any) => x.currency === 'RUB' && x.priceRUB > 0).map((x: any) => x.priceRUB);
  return o.length ? Math.min(...o) : null;
}

export function fixSeasonFlea(items: Record<string, any>, now = Date.now()) {
  if (!items || seen.has(items)) return;
  seen.add(items);
  const rate = euroRate(items);
  for (const it of Object.values(items)) {
    const fresh = rate != null && now - Date.parse(it.lastScan || '') < FRESH_MS;
    for (const f of FIELDS) if (it[f] != null) it[f] = fresh ? Math.round(it[f] * rate!) : null;
    if (!fresh) { it.lastOfferCount = null; it.changeLast48hPercent = null; }
  }
}
