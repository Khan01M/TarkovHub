import { useState } from 'react';
import { Img } from '../../ui';
import { wikiUrl } from '../../wiki';
import { rub } from '../../api';
import type { QuestData, QuestTask, Gunsmith } from '../../questdata';

// ---------- Оружейник ----------
/** bare — без своей рамки и заголовка: раскрывает страница, здесь только содержимое */
export default function Gunsmiths({ data, current, bare }: { data: QuestData; current: QuestTask[]; bare?: boolean }) {
  const [showAll, setShowAll] = useState(false);
  const curIds = new Set(current.map((t) => t.id));
  const names = new Map(data.tasks.map((t) => [t.id, t]));
  const list = data.gunsmith.filter((g) => showAll || curIds.has(g.taskId));
  // Свёрнут по умолчанию: в заголовке — итог по взятым частям
  const [open, setOpen] = useState(false);
  const taken = data.gunsmith.filter((g) => curIds.has(g.taskId));
  const takenNames = taken.map((g) => names.get(g.taskId)?.name.replace(/^Оружейник\.?\s*/, '')).filter(Boolean);
  const sum = taken.length ? `сейчас ${taken.length}: ${takenNames.join(', ')}` : 'сейчас нет взятых частей';
  const body = (
    <>
      <div className="ov-head">
        <button className={showAll ? 'chip on' : 'chip'} aria-pressed={showAll} onClick={() => setShowAll(!showAll)}>{showAll ? 'Показаны все части' : 'Показать все части'}</button>
      </div>
      {!showAll && list.length === 0 && <div className="muted small">Сейчас у вас нет взятых частей «Оружейника». Нажмите «Показать все части», чтобы посмотреть любую сборку.</div>}
      <div className="gs-list">
        {list.map((g, i) => <GunsmithCard key={g.taskId + g.weapon} g={g} data={data} task={names.get(g.taskId)} initiallyOpen={i === 0} />)}
      </div>
    </>
  );
  if (bare) return body;
  return (
    <div className="card ov-block">
      <h3 className="ov-fold-h">
        <button className="ov-fold" onClick={() => setOpen(!open)} aria-expanded={open}>
          <span className="ov-fold-title">Оружейник</span>
          <span className="grow muted small ov-fold-sum">{sum}</span>
          <span className="ov-fold-act">{open ? 'Скрыть' : 'Показать'} <span aria-hidden="true">{open ? '▾' : '▸'}</span></span>
        </button>
      </h3>
      {open && body}
    </div>
  );
}

function ItemLine({ id, data, note }: { id: string; data: QuestData; note?: string }) {
  const it = data.items[id];
  if (!it) return null;
  return (
    <div className="gs-item">
      <Img src={it.icon} alt="" size={44} />
      <div className="grow">
        <div>{it.name}</div>
        {it.sellers.length > 0
          ? <div className="muted small">{it.sellers.slice(0, 3).join(' · ')}</div>
          : <div className="muted small">У торговцев нет{it.price ? ', только барахолка' : ''}</div>}
        {note && <div className="small gs-note">{note}</div>}
      </div>
      <b className="price">{rub(it.price)}</b>
    </div>
  );
}

function GunsmithCard({ g, data, task, initiallyOpen }: { g: Gunsmith; data: QuestData; task?: QuestTask; initiallyOpen?: boolean }) {
  const [open, setOpen] = useState(!!initiallyOpen);
  const total = [g.weapon, ...g.parts].reduce((s, id) => s + (data.items[id]?.price || 0), 0);
  const opLabel = (op: string) => (op === '>=' ? 'не меньше' : op === '<=' ? 'не больше' : op === '>' ? 'больше' : op === '<' ? 'меньше' : op);
  return (
    <div className="gs-card">
      <button className="gs-title" onClick={() => setOpen(!open)} aria-expanded={open}>
        <span className="grow">{task?.name || 'Оружейник'}</span>
        <span className="muted small">{task?.trader}{task && task.minPlayerLevel > 1 ? ` · ур. ${task.minPlayerLevel}` : ''}</span>
        <span aria-hidden="true">{open ? '▾' : '▸'}</span>
      </button>
      {open && (
        <div className="gs-body">
          <div className="gs-col">
            <h4>Основа</h4>
            <ItemLine id={g.weapon} data={data} />
            {g.parts.length > 0 && <h4>Обязательные детали</h4>}
            {g.parts.map((p) => <ItemLine key={p} id={p} data={data} note="Нужна именно эта деталь — замены нет" />)}
            {g.categories.map((c) => (
              <div key={c.id}>
                <h4>Любой модуль: {c.name.toLowerCase()}</h4>
                <div className="muted small">Подойдёт любой совместимый — вот самые дешёвые варианты, чем можно закрыть:</div>
                {c.options.length ? c.options.map((p) => <ItemLine key={p} id={p} data={data} />) : <div className="muted small">Совместимых вариантов не нашлось.</div>}
              </div>
            ))}
            <div className="gs-total">Основа и обязательные детали: <b>{rub(total)}</b></div>
          </div>
          <div className="gs-col">
            <h4>Нужные характеристики</h4>
            {g.reqs.length ? (
              <table className="table gs-reqs"><tbody>
                {g.reqs.map((r) => <tr key={r.key}><td>{r.label}</td><td className="muted">{opLabel(r.op)}</td><td><b>{r.value}{r.unit}</b></td></tr>)}
              </tbody></table>
            ) : <div className="muted small">Особых требований нет.</div>}
            <p className="muted small">Характеристики собранного оружия видно в игре при сборке у Механика. Эргономику поднимают рукоятки, приклады и цевья, отдачу снижают дульные устройства и приклады.</p>
            {wikiUrl(task?.name, task?.wikiLink) && <a className="link small" href={wikiUrl(task?.name, task?.wikiLink)} target="_blank" rel="noreferrer">Гайд по сборке в Wiki ↗</a>}
          </div>
        </div>
      )}
    </div>
  );
}
