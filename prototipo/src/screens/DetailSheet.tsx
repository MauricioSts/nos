import { useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Calendar03Icon, Location01Icon, Cancel01Icon, Delete02Icon } from '@hugeicons/core-free-icons';
import Stack from '../rb/Stack';
import PeekRating from '../rb/PeekRating';
import PulseHeart from '../rb/PulseHeart';
import CountUp from '../rb/CountUp';
import { Sheet } from '../App';
import { avg, CATEGORIES, fmtDate, fmtScore, type Couple, type Memory, type Who } from '../data';

const LABELS = ['1 · fraco', '2', '3', '4', '5 · ok', '6', '7 · bom', '8', '9 · incrível', '10 · inesquecível'];

export default function DetailSheet({ memory: m, couple, isDark, onClose, onChange, onDelete }: {
  memory: Memory; couple: Couple; isDark: boolean; onClose: () => void; onChange: (m: Memory) => void; onDelete: (id: string) => void;
}) {
  const [confirm, setConfirm] = useState(false);
  const [draft, setDraft] = useState(m.notes[couple.me] ?? '');
  const c = CATEGORIES.find(x => x.id === m.category)!;
  const score = avg(m);
  const people: Who[] = couple.me === 'a' ? ['a', 'b'] : ['b', 'a'];

  return (
    <Sheet
      title=""
      onClose={onClose}
      left={<button className="icon-btn" onClick={onClose} aria-label="Fechar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
      right={
        <PulseHeart liked={m.fav} onChange={liked => onChange({ ...m, fav: liked })} showCount={false} size={36} likedColor="#ff2d55" idleColor="var(--label2)" pillColor="var(--fill)" label="Favoritar" />
      }
    >
      <div className="d-stack">
        {m.photos.length > 1 ? (
          <Stack
            layout="deck"
            visible={3}
            radius={24}
            frame={0}
            tilt={14}
            sendToBackOnClick
            cards={m.photos.map((p, i) => <img key={i} src={p} alt={`${m.title}, foto ${i + 1}`} draggable={false} />)}
          />
        ) : (
          <img src={m.photos[0]} alt={m.title} style={{ width: '100%', height: '100%', objectFit: 'cover', borderRadius: 24, boxShadow: 'var(--shadow)' }} />
        )}
      </div>
      {m.photos.length > 1 && <p className="hint">toque ou arraste pra ver as {m.photos.length} fotos</p>}

      <h2 className="d-title">{m.title}</h2>
      <div className="meta">
        <span><HugeiconsIcon icon={Calendar03Icon} size={16} />{fmtDate(m.date)}</span>
        <span><HugeiconsIcon icon={Location01Icon} size={16} />{m.place}</span>
        <span className="cat" style={{ background: `color-mix(in srgb, ${c.tint} 16%, transparent)`, color: c.tint }}>{c.label}</span>
      </div>

      <div className="big-avg" style={{ marginTop: 22 }}>
        <span className="n"><CountUp key={score} to={score} decimals={Number.isInteger(score) ? 0 : 1} duration={0.9} /></span>
        <span className="l">nota do casal</span>
      </div>

      <p className="f-label" style={{ marginLeft: 4 }}>As notas de vocês</p>
      <div className="card" style={{ borderRadius: 20 }}>
        {people.map(w => {
          const mine = w === couple.me;
          const name = w === 'a' ? couple.a : couple.b;
          const val = m.ratings[w];
          return (
            <div className="person" key={w}>
              <div className="who">
                <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
                  <span className={`av ${w}`} style={{ marginLeft: 0 }}>{name[0]}</span>
                  <span><b>{name}</b><br /><small>{mine ? 'você · toque nos corações' : val ? 'já deu a nota' : 'ainda não avaliou'}</small></span>
                </span>
                <span className="num">{val ?? '–'}<span style={{ color: 'var(--label3)', fontSize: 15 }}>/10</span></span>
              </div>
              <div className="hearts">
                <PeekRating
                  count={10}
                  shape="heart"
                  value={val ?? 0}
                  onChange={v => onChange({ ...m, ratings: { ...m.ratings, [w]: v || undefined } })}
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
                  onChange={e => setDraft(e.target.value)}
                  onBlur={() => draft !== (m.notes[w] ?? '') && onChange({ ...m, notes: { ...m.notes, [w]: draft } })}
                  placeholder="Escreva o que você sentiu…"
                  rows={2}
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

      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'center' }}>
        {confirm ? (
          <span style={{ display: 'flex', gap: 10 }}>
            <button className="pill-btn" onClick={() => setConfirm(false)}>Cancelar</button>
            <button className="pill-btn" style={{ background: 'var(--pink)', color: '#fff' }} onClick={() => onDelete(m.id)}>Apagar de vez</button>
          </span>
        ) : (
          <button className="pill-btn" style={{ color: 'var(--pink)' }} onClick={() => setConfirm(true)}>
            <HugeiconsIcon icon={Delete02Icon} size={18} /> Apagar memória
          </button>
        )}
      </div>
      <p className="hint">nota do casal = média das duas notas · {fmtScore(score)}</p>
    </Sheet>
  );
}
