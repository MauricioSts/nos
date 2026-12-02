import { useMemo, useState, type ReactNode } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowLeft01Icon, ArrowRight01Icon, PlusSignIcon } from '@hugeicons/core-free-icons';
import { Skel, type Ctx } from '../ui';
import { avg, fmtDate, fmtScore, fmtShort, isNew, MONTHS, placeLabel, todayIso, type Memory } from '../data';

const WEEK = ['dom', 'seg', 'ter', 'qua', 'qui', 'sex', 'sáb'];

/** mês contado em meses desde o ano 0, pra somar e comparar sem Date */
const monthOf = (iso: string) => Number(iso.slice(0, 4)) * 12 + Number(iso.slice(5, 7)) - 1;

/** Galeria em calendário: cada dia com memória mostra a capa e, tocado, lista as memórias dele embaixo (com o botão de criar outra); dia vazio abre uma memória nova. */
export default function GalleryCalendar({ memories, loading, me, openMemory, openAdd, seg }: Ctx & { seg: ReactNode }) {
  const today = todayIso();
  const thisMonth = monthOf(today);
  const [picked, setPicked] = useState<number | null>(null);
  const [day, setDay] = useState<string | null>(null);

  const byDay = useMemo(() => {
    const out = new Map<string, Memory[]>();
    for (const m of memories) out.set(m.date, [...(out.get(m.date) ?? []), m]);
    return out;
  }, [memories]);

  const months = memories.map(m => monthOf(m.date));
  const min = Math.min(thisMonth, ...months);
  const max = Math.max(thisMonth, ...months);
  // abre no mês atual; se ele estiver vazio, no último mês com memória
  const initial = months.includes(thisMonth) || !months.length ? thisMonth : Math.max(...months);
  const cur = Math.min(max, Math.max(min, picked ?? initial));
  const year = Math.floor(cur / 12);
  const month = cur % 12;
  const go = (n: number) => { setPicked(n); setDay(null); };

  const lead = new Date(year, month, 1).getDay();
  const total = new Date(year, month + 1, 0).getDate();
  const iso = (d: number) => `${year}-${String(month + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;

  const ofMonth = memories.filter(m => monthOf(m.date) === cur);
  // o dia escolhido pode ter ficado vazio (memória apagada ou com a data trocada)
  const selected = day && byDay.has(day) ? day : null;
  const list = selected ? byDay.get(selected)! : ofMonth;

  return (
    <div className="cal-scroll">
      <div className="app">
        <div className="topbar">
          <span className="eyebrow">
            {loading ? 'Carregando…' : `${ofMonth.length} ${ofMonth.length === 1 ? 'memória' : 'memórias'} neste mês`}
          </span>
        </div>
        <h1 className="large-title">Galeria</h1>
        {seg}

        <div className="cal-nav">
          <button className="icon-btn" aria-label="Mês anterior" disabled={cur <= min} onClick={() => go(cur - 1)}>
            <HugeiconsIcon icon={ArrowLeft01Icon} size={20} />
          </button>
          <h2 aria-live="polite">{MONTHS[month]} {year}</h2>
          <button className="icon-btn" aria-label="Próximo mês" disabled={cur >= max} onClick={() => go(cur + 1)}>
            <HugeiconsIcon icon={ArrowRight01Icon} size={20} />
          </button>
        </div>

        <div className="cal-week" aria-hidden="true">{WEEK.map(w => <span key={w}>{w}</span>)}</div>
        {loading ? (
          <Skel h={340} r={20} />
        ) : (
          <div className="cal-grid">
            {Array.from({ length: total }, (_, i) => {
              const d = i + 1;
              const date = iso(d);
              const items = byDay.get(date);
              const cls = `cal-day${date === today ? ' today' : ''}`;
              const style = i === 0 ? { gridColumnStart: lead + 1 } : undefined;
              if (!items) {
                // dia que ainda não chegou não tem memória pra guardar
                if (date > today) return <span key={date} className={cls} style={style}>{d}</span>;
                return (
                  <button key={date} className={cls} style={style} aria-label={`${fmtDate(date)}: nova memória`} onClick={() => openAdd(date)}>
                    {d}
                  </button>
                );
              }
              return (
                <button
                  key={date}
                  className={`${cls} has`}
                  style={style}
                  aria-pressed={selected === date}
                  aria-label={`${fmtDate(date)}: ${items.map(m => m.title).join(', ')}`}
                  onClick={() => setDay(selected === date ? null : date)}
                >
                  <img src={items[0].photos[0]?.thumbUrl} alt="" loading="lazy" />
                  <span className="d">{d}</span>
                  {items.length > 1 && <span className="n">{items.length}</span>}
                </button>
              );
            })}
          </div>
        )}

        {!loading && (
          <section className="cal-list" aria-label="Memórias do período">
            {selected && (
              <div className="section-head">
                <h2>{fmtDate(selected)}</h2>
                <button className="link" onClick={() => setDay(null)}>Ver o mês</button>
              </div>
            )}
            {selected && selected <= today && (
              <button className="pill-btn cal-new" onClick={() => openAdd(selected)}>
                <HugeiconsIcon icon={PlusSignIcon} size={18} color="var(--pink)" /> Nova neste dia
              </button>
            )}
            {list.length ? (
              <div className="card list">
                {list.map(m => {
                  const p = m.photos[0];
                  return (
                    <button key={m.id} className="row" onClick={() => openMemory(m.id)}>
                      <img className="thumb" src={p?.thumbUrl} width={56} height={56} alt="" loading="lazy" />
                      <span>
                        <div className="t">{isNew(m, me) && <span className="new-badge inline">Novo</span>}{m.title}</div>
                        <div className="s">{fmtShort(m.date)} · {placeLabel(m.place)}</div>
                      </span>
                      <span className="score">{fmtScore(avg(m))}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="empty" style={{ padding: '24px 20px' }}><h3>Nenhuma memória neste mês</h3></div>
            )}
          </section>
        )}
      </div>
    </div>
  );
}
