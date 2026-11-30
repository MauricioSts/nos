import { useMemo } from 'react';
import Grainient from '../rb/Grainient';
import ShinyText from '../rb/ShinyText';
import { Skel, type Ctx } from '../ui';
import { avg, CATEGORIES, fmtScore, fmtShort } from '../data';

export default function Retro({ memories, loading, couple, openMemory, openStory }: Ctx) {
  const year = new Date().getFullYear();
  const ofYear = useMemo(() => memories.filter(m => m.date.startsWith(String(year))), [memories, year]);
  const ranking = useMemo(() => [...ofYear].sort((a, b) => avg(b) - avg(a) || b.date.localeCompare(a.date)).slice(0, 5), [ofYear]);
  const byCat = CATEGORIES.map(c => ({ ...c, n: ofYear.filter(m => m.category === c.id).length })).filter(c => c.n).sort((a, b) => b.n - a.n);
  const max = Math.max(1, ...byCat.map(c => c.n));
  const mean = (w: 'a' | 'b') => {
    const v = ofYear.map(m => m.ratings[w]).filter((x): x is number => typeof x === 'number');
    return v.length ? v.reduce((s, x) => s + x, 0) / v.length : 0;
  };

  return (
    <>
      <div className="topbar"><span className="eyebrow">Fecha em 31 de dezembro</span></div>
      <h1 className="large-title">Retrospectiva</h1>

      <button className="promo" style={{ height: 300 }} onClick={openStory}>
        <div className="bg"><Grainient colors={['#1a0b2e', '#ff2d55', '#ff9f0a', '#5e5ce6']} speed={0.3} grainAmount={0.1} intro={false} /></div>
        <div className="in">
          <span className="k">{couple.nameA} &amp; {couple.nameB}</span>
          <div>
            <ShinyText text={String(year)} className="ttl" color="#ffffff" shineColor="#ffd6e0" speed={2.6} style={{ fontSize: 88 }} />
            <p style={{ margin: '6px 0 0', fontSize: 17, opacity: 0.9 }}>{ofYear.length} memórias em 7 capítulos</p>
          </div>
          <span className="go">Assistir retrospectiva</span>
        </div>
      </button>

      <section className="section">
        <div className="section-head"><h2>Ranking do ano</h2></div>
        <div className="card list">
          {loading && [0, 1, 2].map(i => (
            <div key={i} className="row" aria-hidden="true">
              <Skel w={56} h={56} r={14} />
              <span style={{ display: 'grid', gap: 6 }}><Skel w="70%" h={16} r={6} /><Skel w="50%" h={13} r={6} /></span>
              <Skel w={40} h={24} r={999} />
            </div>
          ))}
          {!loading && ranking.length === 0 && <div className="empty" style={{ padding: '28px 20px' }}><p style={{ margin: 0 }}>As memórias de {year} aparecem aqui.</p></div>}
          {ranking.map((m, i) => (
            <button key={m.id} className="row" onClick={() => openMemory(m.id)}>
              <span style={{ position: 'relative' }}>
                <img className="thumb" src={m.photos[0]?.thumbUrl} width={56} height={56} alt="" loading="lazy" />
                <span className="av sm" style={{ position: 'absolute', left: -6, top: -6, background: i === 0 ? 'var(--pink)' : 'var(--label)', color: 'var(--bg2)' }}>{i + 1}</span>
              </span>
              <span>
                <div className="t">{m.title}</div>
                <div className="s">{fmtShort(m.date)} · {couple.nameA} {m.ratings.a ?? '–'} · {couple.nameB} {m.ratings.b ?? '–'}</div>
              </span>
              <span className="score">{fmtScore(avg(m))}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Do que vocês mais gostam</h2></div>
        <div className="card" style={{ padding: 16, display: 'grid', gap: 12 }}>
          {byCat.map(c => (
            <div key={c.id} style={{ display: 'grid', gridTemplateColumns: '84px minmax(0,1fr) 24px', gap: 10, alignItems: 'center', fontSize: 15, fontWeight: 600 }}>
              <span>{c.label}</span>
              <span style={{ height: 12, borderRadius: 6, background: 'var(--fill)', overflow: 'hidden' }}>
                <span style={{ display: 'block', height: '100%', width: `${(c.n / max) * 100}%`, background: c.tint, borderRadius: 6 }} />
              </span>
              <span style={{ textAlign: 'right', fontVariantNumeric: 'tabular-nums' }}>{c.n}</span>
            </div>
          ))}
        </div>
      </section>

      <section className="section">
        <div className="section-head"><h2>Quem dá nota mais alta</h2></div>
        <div className="stats" style={{ gridTemplateColumns: '1fr 1fr' }}>
          <div className="card stat"><div className="n">{fmtScore(Math.round(mean('a') * 10) / 10)}</div><div className="l">média de {couple.nameA}</div></div>
          <div className="card stat accent"><div className="n">{fmtScore(Math.round(mean('b') * 10) / 10)}</div><div className="l">média de {couple.nameB}</div></div>
        </div>
      </section>
    </>
  );
}
