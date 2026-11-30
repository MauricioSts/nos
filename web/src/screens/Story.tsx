import { useEffect, useMemo, useState } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon } from '@hugeicons/core-free-icons';
import Grainient from '../rb/Grainient';
import BlurText from '../rb/BlurText';
import RotatingText from '../rb/RotatingText';
import CountUp from '../rb/CountUp';
import CircularGallery from '../rb/CircularGallery';
import TearTicket from '../rb/TearTicket';
import { avg, CATEGORIES, daysBetween, fmtDate, fmtScore, placeLabel, type Couple, type Memory } from '../data';

const PALETTES = [
  ['#2a0b3d', '#ff2d55', '#ff9f0a', '#5e5ce6'],
  ['#0b1a3d', '#0a84ff', '#bf5af2', '#ff375f'],
  ['#1d0b2e', '#bf5af2', '#ff2d55', '#ffd60a'],
  ['#05070f', '#1c1c3a', '#5e5ce6', '#ff375f'],
  ['#2b0a12', '#ff375f', '#ff9f0a', '#ffd6e0'],
  ['#0a1f24', '#30b0c7', '#5e5ce6', '#ff2d55'],
  ['#2a0b3d', '#ff2d55', '#ff9f0a', '#bf5af2']
];

export default function Story({ memories, couple, onClose }: { memories: Memory[]; couple: Couple; onClose: () => void }) {
  const year = new Date().getFullYear();
  const ofYear = useMemo(() => memories.filter(m => m.date.startsWith(String(year))), [memories, year]);
  const ranked = useMemo(() => [...ofYear].sort((a, b) => avg(b) - avg(a) || b.date.localeCompare(a.date)), [ofYear]);
  const best = ranked[0];
  const photos = ofYear.reduce((s, m) => s + m.photos.length, 0);
  const tens = ofYear.reduce((s, m) => s + Object.values(m.ratings).filter(v => v === 10).length, 0);
  const byCat = CATEGORIES.map(c => ({ ...c, n: ofYear.filter(m => m.category === c.id).length })).filter(c => c.n).sort((a, b) => b.n - a.n);
  const top = byCat[0];
  const mean = (w: 'a' | 'b') => {
    const v = ofYear.map(m => m.ratings[w]).filter((x): x is number => typeof x === 'number');
    return v.length ? Math.round((v.reduce((s, x) => s + x, 0) / v.length) * 10) / 10 : 0;
  };
  const ma = mean('a'), mb = mean('b');
  const generous = ma === mb ? null : ma > mb ? couple.nameA : couple.nameB;

  const [i, setI] = useState(0);
  const [paused, setPaused] = useState(false);
  const durations = [6, 7, 7, 14, 14, 7, 30];
  const last = durations.length - 1;
  const next = () => (i < last ? setI(i + 1) : onClose());
  const prev = () => setI(Math.max(0, i - 1));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') onClose();
      if (e.key === 'ArrowRight') next();
      if (e.key === 'ArrowLeft') prev();
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  });

  const slides = [
    <>
      <span className="s-kicker">Retrospectiva {year}</span>
      <div className="s-big">
        <BlurText text={`${couple.nameA} & ${couple.nameB},`} animateBy="words" delay={120} className="np" />
        <span>esse foi o nosso </span>
        <RotatingText texts={['ano.', 'filme.', 'álbum.', 'verão.']} rotationInterval={1600} mainClassName="rot-w" splitBy="characters" staggerDuration={0.02} />
      </div>
      <p className="s-body">Juntamos tudo que vocês guardaram, as notas que deram e o que mais marcou. Toque pra seguir.</p>
    </>,
    <>
      <span className="s-kicker">Em números</span>
      <div className="s-grid">
        <div className="s-tile"><div className="n"><CountUp to={ofYear.length} duration={1.4} /></div><div className="l">memórias guardadas</div></div>
        <div className="s-tile"><div className="n"><CountUp to={photos} duration={1.4} /></div><div className="l">fotos</div></div>
        <div className="s-tile"><div className="n"><CountUp to={daysBetween(couple.since)} duration={1.8} separator="." /></div><div className="l">dias juntos</div></div>
        <div className="s-tile"><div className="n"><CountUp to={tens} duration={1.4} /></div><div className="l">notas 10</div></div>
      </div>
    </>,
    <>
      <span className="s-kicker">O jeito de vocês</span>
      <div className="s-mid">Vocês são do <i style={{ color: '#ffd1dc' }}>{top?.label.toLowerCase() ?? 'amor'}</i>.</div>
      <div className="bars-h">
        {byCat.map((c, k) => (
          <div className="r" key={c.id}>
            <span>{c.label}</span>
            <span className="track"><span className="fill" style={{ width: `${(c.n / byCat[0].n) * 100}%`, animationDelay: `${k * 0.12}s` }} /></span>
            <span style={{ textAlign: 'right' }}>{c.n}</span>
          </div>
        ))}
      </div>
    </>,
    <>
      <span className="s-kicker">Os momentos mais bem avaliados</span>
      <div className="s-mid">Top {Math.min(6, ranked.length)} do ano</div>
      {ranked.length > 0 ? <div className="cg">
        <CircularGallery
          items={ranked.slice(0, 6).map(m => ({ image: m.photos[0]?.url ?? '', text: `${fmtScore(avg(m))} · ${m.title}` }))}
          bend={2}
          textColor="#ffffff"
          borderRadius={0.06}
          font="600 26px -apple-system, Geist, sans-serif"
          scrollEase={0.05}
          itemSize={1.15}
          snap
          autoScroll={0.6}
        />
      </div> : <p className="s-body">Guardem memórias pra ver o ranking do ano.</p>}
      {ranked.length > 0 && <p className="s-body" style={{ fontSize: 15 }}>Arraste pros lados</p>}
    </>,
    best ? (
      <>
        <span className="s-kicker">O ingresso do ano</span>
        <div className="s-mid">Rasgue pra revelar a memória nº 1</div>
        <div className="ticket-host">
          <TearTicket
            orientation="vertical"
            width={250}
            height={400}
            stubSize={96}
            image={best.photos[0]?.url}
            imageAlt={best.title}
            background="#1c1c1e"
            color="#ffffff"
            stubBackground="#ff2d55"
            borderColor="rgba(255,255,255,.12)"
            holes={9}
            rotate={-3}
            stub={<div style={{ color: '#fff', textAlign: 'center', fontWeight: 700, lineHeight: 1.1 }}>VALE<br />2</div>}
          >
            <div style={{ display: 'flex', flexDirection: 'column', justifyContent: 'flex-end', height: '100%', padding: 16, color: '#fff' }}>
              <div style={{ fontSize: 13, opacity: 0.85 }}>{fmtDate(best.date)} · {placeLabel(best.place)}</div>
              <div style={{ fontFamily: 'var(--serif)', fontSize: 30, lineHeight: 1 }}>{best.title}</div>
              <div style={{ fontWeight: 700, marginTop: 6 }}>nota {fmtScore(avg(best))}</div>
            </div>
          </TearTicket>
        </div>
      </>
    ) : <div className="s-mid">Guardem memórias pra ganhar o ingresso do ano.</div>,
    <>
      <span className="s-kicker">Quem dá nota mais alta?</span>
      <div className="vs">
        <div><div className="n">{fmtScore(ma)}</div><div className="who">{couple.nameA}</div></div>
        <div style={{ fontFamily: 'var(--serif)', fontSize: 34, fontStyle: 'italic', opacity: 0.8 }}>vs</div>
        <div><div className="n">{fmtScore(mb)}</div><div className="who">{couple.nameB}</div></div>
      </div>
      <p className="s-body">{generous ? `${generous} é quem pega mais leve nas notas, por ${fmtScore(Math.round(Math.abs(ma - mb) * 10) / 10)} ponto.` : 'Empate técnico. Vocês concordam até nas notas.'}</p>
    </>,
    <>
      <div className="s-big">Que venha <i>{year + 1}</i>.</div>
      <p className="s-body">{ofYear.length} memórias guardadas este ano. A próxima começa no +.</p>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <button className="cta" onClick={() => setI(0)}>Ver de novo</button>
        <button className="cta" style={{ background: 'rgba(255,255,255,.2)', color: '#fff' }} onClick={onClose}>Fechar</button>
      </div>
    </>
  ];

  return (
    <motion.div
      className={`story ${paused ? 'paused' : ''}`}
      role="dialog"
      aria-label={`Retrospectiva ${year}`}
      initial={{ opacity: 0, scale: 1.04 }}
      animate={{ opacity: 1, scale: 1 }}
      exit={{ opacity: 0, scale: 1.04 }}
      transition={{ duration: 0.35 }}
    >
      <div className="bg"><Grainient colors={PALETTES[i % PALETTES.length]} speed={0.4} grainAmount={0.1} intro={false} /></div>
      <div className="frame">
        <div className="bars">
          {durations.map((d, k) => (
            <i key={k} className={k < i ? 'done' : k === i ? 'on' : ''} style={{ ['--dur' as string]: `${d}s` }}>
              <b key={`${k}-${i}`} onAnimationEnd={k === i ? next : undefined} />
            </i>
          ))}
        </div>
        <div className="story-top">
          <span>{couple.nameA} &amp; {couple.nameB}</span>
          <button className="x" onClick={onClose} aria-label="Fechar retrospectiva"><HugeiconsIcon icon={Cancel01Icon} size={18} color="#fff" /></button>
        </div>
        <div className="tapzones" onPointerDown={() => setPaused(true)} onPointerUp={() => setPaused(false)} onPointerLeave={() => setPaused(false)}>
          <button aria-label="Anterior" onClick={prev} />
          <button aria-label="Próximo" onClick={next} />
        </div>
        <AnimatePresence mode="wait">
          <motion.div
            key={i}
            className="slide"
            style={{ pointerEvents: 'none' }}
            initial={{ opacity: 0, y: 24, filter: 'blur(10px)' }}
            animate={{ opacity: 1, y: 0, filter: 'blur(0px)' }}
            exit={{ opacity: 0, y: -16, filter: 'blur(10px)' }}
            transition={{ duration: 0.45, ease: [0.32, 0.72, 0, 1] }}
          >
            {slides[i]}
          </motion.div>
        </AnimatePresence>
      </div>
    </motion.div>
  );
}
