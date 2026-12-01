import { useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Calendar03Icon, Location01Icon, Cancel01Icon, Delete02Icon, PencilEdit02Icon, VolumeHighIcon, VolumeOffIcon } from '@hugeicons/core-free-icons';
import Stack from '../rb/Stack';
import PeekRating from '../rb/PeekRating';
import PulseHeart from '../rb/PulseHeart';
import CountUp from '../rb/CountUp';
import { Sheet } from '../ui';
import { useRate } from '../api/hooks';
import { avg, CATEGORIES, fmtDate, fmtScore, initial, mediaLabel, nameOf, placeLabel, type Couple, type Memory, type Who } from '../data';
import type { Photo } from '../api/types';

/** foto ou vídeo (vídeo toca mudo em loop, como Live Photo; o botão liga o som) */
function Media({ p, alt, style }: { p: Photo; alt: string; style?: React.CSSProperties }) {
  const [muted, setMuted] = useState(true);
  if (p.kind !== 'video') return <img src={p.url} width={p.width} height={p.height} alt={alt} draggable={false} style={style} />;
  if (!p.videoUrl) {
    return (
      <div className="vid" style={style}>
        <img src={p.url} width={p.width} height={p.height} alt={alt} draggable={false} />
        <span className="vid-badge">{p.status === 'failed' ? 'não deu pra processar o vídeo' : 'processando vídeo…'}</span>
      </div>
    );
  }
  const stop = (e: React.SyntheticEvent) => e.stopPropagation();
  return (
    <div className="vid" style={style}>
      <video src={p.videoUrl} poster={p.url} width={p.width} height={p.height} muted={muted} autoPlay loop playsInline preload="metadata" aria-label={alt} />
      <button
        className="vid-sound"
        aria-label={muted ? 'Ligar o som' : 'Desligar o som'}
        onPointerDown={stop}
        onMouseDown={stop}
        onTouchStart={stop}
        onClick={e => { stop(e); setMuted(v => !v); }}
      >
        <HugeiconsIcon icon={muted ? VolumeOffIcon : VolumeHighIcon} size={18} />
      </button>
    </div>
  );
}

const LABELS = ['1 · fraco', '2', '3', '4', '5 · ok', '6', '7 · bom', '8', '9 · incrível', '10 · inesquecível'];

export default function DetailSheet({ memory: m, couple, me, isDark, onClose, onFavorite, onDelete, deleting, onEdit }: {
  memory: Memory; couple: Couple; me: Who; isDark: boolean; onClose: () => void;
  onFavorite: (liked: boolean) => void; onDelete: (id: string) => void; deleting: boolean; onEdit: () => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState(m.notes[me] ?? '');
  const rate = useRate(me);
  const c = CATEGORIES.find(x => x.id === m.category)!;
  const score = avg(m);
  const people: Who[] = me === 'a' ? ['a', 'b'] : ['b', 'a'];

  // comentário: salva com debounce de 600 ms e no blur
  const timer = useRef<number | null>(null);
  const saved = useRef(m.notes[me] ?? '');
  const latest = useRef(draft);
  latest.current = draft;
  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    const v = latest.current.trim();
    if (v === saved.current) return;
    saved.current = v;
    rate.mutate({ id: m.id, note: v || null });
  };
  const schedule = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  };
  // fecha a sheet com texto pendente: salva antes de sair
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  return (
    <Sheet
      title=""
      onClose={onClose}
      left={<button className="icon-btn" onClick={onClose} aria-label="Fechar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
      right={
        <PulseHeart liked={m.favorite} onChange={onFavorite} showCount={false} size={36} likedColor="#ff2d55" idleColor="var(--label2)" pillColor="var(--fill)" label="Favoritar" />
      }
    >
      <div className="d-stack">
        {m.photos.length > 1 ? (
          <Stack
            key={m.photos.map(p => p.id).join()}
            layout="deck"
            visible={3}
            radius={24}
            frame={0}
            tilt={14}
            sendToBackOnClick
            cards={m.photos.map((p, i) => <Media key={p.id} p={p} alt={`${m.title}, ${p.kind === 'video' ? 'vídeo' : 'foto'} ${i + 1}`} />)}
          />
        ) : m.photos[0] ? (
          <Media p={m.photos[0]} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 24, boxShadow: 'var(--shadow)', overflow: 'hidden' }} />
        ) : null}
      </div>
      {m.photos.length > 1 && <p className="hint">toque ou arraste pra ver · {mediaLabel(m)}</p>}

      <h2 className="d-title">{m.title}</h2>
      <div className="meta">
        <span><HugeiconsIcon icon={Calendar03Icon} size={16} />{fmtDate(m.date)}</span>
        <span><HugeiconsIcon icon={Location01Icon} size={16} />{placeLabel(m.place)}</span>
        <span className="cat" style={{ background: `color-mix(in srgb, ${c.tint} 16%, transparent)`, color: c.tint }}>{c.label}</span>
      </div>

      <div className="big-avg" style={{ marginTop: 22 }}>
        <span className="n"><CountUp key={score} to={score} decimals={Number.isInteger(score) ? 0 : 1} duration={0.9} /></span>
        <span className="l">nota do casal</span>
      </div>

      <p className="f-label" style={{ marginLeft: 4 }}>As notas de vocês</p>
      <div className="card" style={{ borderRadius: 20 }}>
        {people.map(w => {
          const mine = w === me;
          const name = nameOf(couple, w);
          const val = m.ratings[w];
          return (
            <div className="person" key={w}>
              <div className="who">
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={`av ${w}`} style={{ marginLeft: 0 }}>{initial(name)}</span>
                  <span><b>{name}</b><br /><small>{mine ? 'você · toque nos corações' : val ? 'já deu a nota' : 'ainda não avaliou'}</small></span>
                </span>
                <span className="num">{val ?? '–'}<span style={{ color: 'var(--label3)', fontSize: 15 }}>/10</span></span>
              </div>
              <div className="hearts">
                <PeekRating
                  count={10}
                  shape="heart"
                  value={val ?? 0}
                  onChange={v => mine && rate.mutate({ id: m.id, score: v || null })}
                  readOnly={!mine}
                  size={22}
                  labels={LABELS}
                  activeColor="#ff2d55"
                  idleColor={isDark ? '#3a3a3c' : '#d1d1d6'}
                  tipColor={isDark ? '#ffffff' : '#1c1c1e'}
                  tipTextColor={isDark ? '#000000' : '#ffffff'}
                  lift={5}
                  ariaLabel={`Nota de ${name}`}
                />
              </div>
              {mine ? (
                <textarea
                  className="note"
                  value={draft}
                  onChange={e => { setDraft(e.target.value); schedule(); }}
                  onBlur={flush}
                  placeholder="Escreva o que você sentiu…"
                  rows={2}
                  maxLength={240}
                  aria-label="Seu comentário"
                  style={{ width: '100%', border: 0, background: 'none', outline: 'none', resize: 'none', padding: 0 }}
                />
              ) : (
                <p className={`note ${m.notes[w] ? '' : 'muted'}`}>{m.notes[w] || 'Sem comentário ainda.'}</p>
              )}
            </div>
          );
        })}
      </div>

      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'center', gap: 10 }}>
        {confirm ? (
          <span style={{ display: 'flex', gap: 10 }}>
            <button className="pill-btn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button className="pill-btn" style={{ background: 'var(--pink)', color: '#fff' }} disabled={deleting} onClick={() => onDelete(m.id)}>
              {deleting ? 'Apagando…' : 'Apagar de vez'}
            </button>
          </span>
        ) : (
          <>
            <button className="pill-btn" onClick={() => { flush(); onEdit(); }}>
              <HugeiconsIcon icon={PencilEdit02Icon} size={18} /> Editar
            </button>
            <button className="pill-btn" style={{ color: 'var(--pink)' }} onClick={() => setConfirm(true)}>
              <HugeiconsIcon icon={Delete02Icon} size={18} /> Apagar memória
            </button>
          </>
        )}
      </div>
      <p className="hint">nota do casal = média das duas notas · {fmtScore(score)}</p>
    </Sheet>
  );
}
