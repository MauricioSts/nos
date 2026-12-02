import { useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Search01Icon } from '@hugeicons/core-free-icons';
import PulseHeart from '../rb/PulseHeart';
import { Skel, type Ctx } from '../ui';
import { avg, byPosted, CATEGORIES, fmtDate, fmtScore, initial, isNew, mediaLabel, MONTHS, parseDate, placeLabel, postedLabel, type CategoryId, type Memory } from '../data';

type Sort = 'postagens' | 'data' | 'notas' | 'favoritas';
const SORTS: { id: Sort; label: string }[] = [
  { id: 'postagens', label: 'Últimas postagens' },
  { id: 'data', label: 'Por data' },
  { id: 'notas', label: 'Notas' },
  { id: 'favoritas', label: 'Favoritas' }
];

export default function Memories({ memories, loading, couple, me, openMemory, toggleFavorite }: Ctx) {
  const [q, setQ] = useState('');
  const [cat, setCat] = useState<CategoryId | 'all'>('all');
  const [sort, setSort] = useState<Sort>('postagens');

  const list = useMemo(() => {
    const norm = (s: string) => s.normalize('NFD').replace(/\p{Diacritic}/gu, '').toLowerCase();
    let l = memories.filter(m => (cat === 'all' || m.category === cat) && norm(`${m.title} ${m.place}`).includes(norm(q.trim())));
    if (sort === 'postagens') l = [...l].sort(byPosted);
    if (sort === 'favoritas') l = l.filter(m => m.favorite);
    if (sort === 'notas') l = [...l].sort((a, b) => avg(b) - avg(a));
    return l;
  }, [memories, q, cat, sort]);

  const fresh = memories.filter(m => isNew(m, me)).length;

  const groups = useMemo(() => {
    if (sort === 'notas' || sort === 'favoritas') return [{ key: 'all', label: '', items: list }];
    const out: { key: string; label: string; items: Memory[] }[] = [];
    for (const m of list) {
      const d = parseDate(m.date);
      const label = sort === 'postagens' ? postedLabel(m.createdAt) : `${MONTHS[d.getMonth()]} ${d.getFullYear()}`;
      let g = out.find(x => x.key === label);
      if (!g) out.push((g = { key: label, label, items: [] }));
      g.items.push(m);
    }
    return out;
  }, [list, sort]);

  return (
    <>
      <div className="topbar"><span className="eyebrow">{loading ? 'Carregando…' : `${memories.length} ${memories.length === 1 ? 'memória guardada' : 'memórias guardadas'}${fresh ? ` · ${fresh} ${fresh === 1 ? 'nova' : 'novas'}` : ''}`}</span></div>
      <h1 className="large-title">Memórias</h1>

      <label className="search">
        <HugeiconsIcon icon={Search01Icon} size={18} />
        <input value={q} onChange={e => setQ(e.target.value)} placeholder="Buscar por lugar ou momento" aria-label="Buscar memórias" />
      </label>

      <div className="chips" role="group" aria-label="Filtrar por categoria">
        <button className="chip" aria-pressed={cat === 'all'} onClick={() => setCat('all')}>Todas</button>
        {CATEGORIES.map(c => (
          <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            <span className="dot" style={{ background: c.tint }} />{c.label}
          </button>
        ))}
      </div>

      <div className="seg auto" role="group" aria-label="Ordenar" style={{ marginTop: 10 }}>
        {SORTS.map(s => (
          <button key={s.id} aria-pressed={sort === s.id} onClick={() => setSort(s.id)}>{s.label}</button>
        ))}
      </div>

      {loading && [0, 1, 2].map(i => (
        <div key={i} className="card skel-card" aria-hidden="true">
          <Skel h="auto" style={{ aspectRatio: '4 / 3' }} />
          <div className="foot"><Skel w={120} h={20} r={8} /><Skel w={34} h={34} r={999} /></div>
        </div>
      ))}

      {!loading && list.length === 0 && (
        <div className="empty">
          <h3>Nada por aqui</h3>
          <p>{q ? 'Nenhuma memória com esse nome.' : 'Toque no + para guardar a primeira.'}</p>
        </div>
      )}

      {groups.map(g => (
        <section key={g.key}>
          {g.label ? <h2 className="month">{g.label}</h2> : <div style={{ height: 18 }} />}
          {g.items.map((m, i) => {
            const c = CATEGORIES.find(x => x.id === m.category)!;
            return (
              <div
                key={m.id}
                role="button"
                tabIndex={0}
                className="card mcard"
                onClick={() => openMemory(m.id)}
                onKeyDown={e => (e.key === 'Enter' || e.key === ' ') && openMemory(m.id)}
                aria-label={`${isNew(m, me) ? 'Nova: ' : ''}${m.title}, ${fmtDate(m.date)}`}
              >
                <div className="ph">
                  <img src={m.photos[0]?.url} width={m.photos[0]?.width} height={m.photos[0]?.height} alt="" loading={i > 1 ? 'lazy' : 'eager'} />
                  {isNew(m, me) && <span className="new-badge">Novo</span>}
                  {(m.photos.length > 1 || m.photos[0]?.kind === 'video') && <span className="count">{mediaLabel(m)}</span>}
                  <div className="over">
                    <h3>{m.title}</h3>
                    <p>{fmtDate(m.date)} · {placeLabel(m.place)}</p>
                  </div>
                </div>
                <div className="foot">
                  <div className="duo">
                    <span><span className="av a sm">{initial(couple.nameA)}</span>{m.ratings.a ?? '–'}</span>
                    <span><span className="av b sm" style={{ marginLeft: 0 }}>{initial(couple.nameB)}</span>{m.ratings.b ?? '–'}</span>
                    <span className="cat" style={{ background: `color-mix(in srgb, ${c.tint} 16%, transparent)`, color: c.tint }}>{c.label}</span>
                  </div>
                  <span style={{ display: 'flex', alignItems: 'center', gap: 8 }} onClick={e => e.stopPropagation()} onKeyDown={e => e.stopPropagation()}>
                    {sort === 'notas' && <span className="score">{fmtScore(avg(m))}</span>}
                    <PulseHeart
                      liked={m.favorite}
                      onChange={liked => toggleFavorite(m, liked)}
                      showCount={false}
                      size={34}
                      likedColor="#ff2d55"
                      idleColor="var(--label3)"
                      pillColor="transparent"
                      label="Favoritar"
                    />
                  </span>
                </div>
              </div>
            );
          })}
        </section>
      ))}
    </>
  );
}
