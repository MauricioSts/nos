import { useMemo, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ArrowRight01Icon } from '@hugeicons/core-free-icons';
import Stack from '../rb/Stack';
import BlurText from '../rb/BlurText';
import CountUp from '../rb/CountUp';
import RotatingText from '../rb/RotatingText';
import ShinyText from '../rb/ShinyText';
import Grainient from '../rb/Grainient';
import { Avatars, GlassIconButton, type Ctx } from '../App';
import { avg, daysBetween, fmtDate, fmtScore, fmtShort, MONTHS } from '../data';

const WEEK = ['domingo', 'segunda', 'terça', 'quarta', 'quinta', 'sexta', 'sábado'];

export default function Home({ memories, couple, glassProps, openMemory, setTab, openSettings, openStory }: Ctx) {
  const featured = useMemo(() => memories.slice(0, 6), [memories]);
  const [top, setTop] = useState(0);
  const now = new Date();
  const wd = WEEK[now.getDay()];
  const today = `${wd[0].toUpperCase()}${wd.slice(1)}, ${now.getDate()} de ${MONTHS[now.getMonth()]}`;
  const days = daysBetween(couple.since);
  const year = now.getFullYear();
  const thisYear = memories.filter(m => m.date.startsWith(String(year)));
  const photos = thisYear.reduce((s, m) => s + m.photos.length, 0);
  const mean = thisYear.length ? thisYear.reduce((s, m) => s + avg(m), 0) / thisYear.length : 0;
  const cur = featured[top] ?? featured[0];

  return (
    <>
      <header className="topbar">
        <span className="eyebrow">{today}</span>
        <GlassIconButton onClick={openSettings} label="Ajustes do casal" glassProps={glassProps}>
          <Avatars couple={couple} small />
        </GlassIconButton>
      </header>

      <div className="couple" style={{ display: 'flex', flexWrap: 'wrap', alignItems: 'baseline' }}>
        <BlurText text={couple.a} animateBy="letters" delay={60} direction="bottom" className="np" />
        <span className="amp">&amp;</span>
        <BlurText text={couple.b} animateBy="letters" delay={60} direction="bottom" className="np" />
      </div>
      <div className="since">
        juntos há <b><CountUp to={days} duration={1.6} separator="." /></b> dias, pra
        <RotatingText
          texts={['lembrar', 'reviver', 'dar nota', 'guardar']}
          mainClassName="rot"
          rotationInterval={2400}
          staggerDuration={0.02}
          splitBy="characters"
        />
      </div>

      {cur && (
        <section className="hero" aria-label="Memórias recentes">
          <div className="hero-stack">
            <Stack
              key={featured.map(f => f.id).join()}
              layout="fan"
              visible={4}
              radius={26}
              frame={6}
              frameColor="var(--bg2)"
              tilt={18}
              threshold={70}
              onChange={i => setTop(i)}
              cards={featured.map(m => <img key={m.id} src={m.photos[0]} alt={m.title} draggable={false} />)}
            />
          </div>
          <button className="hero-cap" style={{ display: 'block', width: '100%' }} onClick={() => openMemory(cur.id)}>
            <h3>{cur.title}</h3>
            <p>{fmtDate(cur.date)} · {cur.place} · nota {fmtScore(avg(cur))}</p>
          </button>
          <p className="hint">arraste a foto pro lado · toque no título pra abrir</p>
        </section>
      )}

      <section className="section" aria-label={`Resumo de ${year}`}>
        <div className="section-head"><h2>Em {year}</h2></div>
        <div className="stats">
          <div className="card stat"><div className="n"><CountUp to={thisYear.length} duration={1.2} /></div><div className="l">memórias</div></div>
          <div className="card stat accent"><div className="n"><CountUp to={Math.round(mean * 10) / 10} decimals={1} duration={1.2} /></div><div className="l">nota média</div></div>
          <div className="card stat"><div className="n"><CountUp to={photos} duration={1.2} /></div><div className="l">fotos</div></div>
        </div>
      </section>

      <section className="section">
        <button className="promo" onClick={openStory} aria-label={`Ver retrospectiva ${year}`}>
          <div className="bg">
            <Grainient colors={['#ff2d55', '#ff9f0a', '#bf5af2', '#5e5ce6']} speed={0.35} grainAmount={0.08} intro={false} />
          </div>
          <div className="in">
            <span className="k">Pronta pra ver</span>
            <ShinyText text={`Retrospectiva ${year}`} className="ttl" color="#ffffff" shineColor="#ffe3ea" speed={3} />
            <span className="go">Assistir agora</span>
          </div>
        </button>
      </section>

      <section className="section">
        <div className="section-head">
          <h2>Últimas</h2>
          <button className="link" onClick={() => setTab('memorias')}>Ver todas</button>
        </div>
        <div className="card list">
          {memories.slice(0, 4).map(m => (
            <button key={m.id} className="row" onClick={() => openMemory(m.id)}>
              <img className="thumb" src={m.photos[0]} alt="" />
              <span>
                <div className="t">{m.title}</div>
                <div className="s">{fmtShort(m.date)} · {m.place}</div>
              </span>
              <span style={{ display: 'flex', alignItems: 'center', gap: 6, color: 'var(--label3)' }}>
                <span className="score">{fmtScore(avg(m))}</span>
                <HugeiconsIcon icon={ArrowRight01Icon} size={18} />
              </span>
            </button>
          ))}
        </div>
      </section>
      <p className="hint" style={{ marginTop: 22 }}>Fotos e memórias de exemplo — troque pelas de vocês no +</p>
    </>
  );
}
