import { useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ImageAdd01Icon, Cancel01Icon } from '@hugeicons/core-free-icons';
import BounceCards from '../rb/BounceCards';
import PeekRating from '../rb/PeekRating';
import { Sheet, Spark } from '../App';
import { CATEGORIES, type CategoryId, type Couple, type Memory } from '../data';

// downscale photos so they fit in the browser's storage
const toDataUrl = (file: File) =>
  new Promise<string>((resolve, reject) => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1100;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      resolve(c.toDataURL('image/jpeg', 0.8));
    };
    img.onerror = reject;
    img.src = url;
  });

const todayIso = () => {
  const d = new Date();
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
};

export default function AddSheet({ couple, onClose, onSave }: { couple: Couple; onClose: () => void; onSave: (m: Memory) => void }) {
  const [photos, setPhotos] = useState<string[]>([]);
  const [title, setTitle] = useState('');
  const [date, setDate] = useState(todayIso());
  const [place, setPlace] = useState('');
  const [cat, setCat] = useState<CategoryId>('date');
  const [rating, setRating] = useState(0);
  const [note, setNote] = useState('');
  const [busy, setBusy] = useState(false);
  const input = useRef<HTMLInputElement>(null);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    setBusy(true);
    try {
      const next = await Promise.all([...files].slice(0, 10).map(toDataUrl));
      setPhotos(p => [...p, ...next].slice(0, 10));
    } finally {
      setBusy(false);
    }
  };

  const ok = title.trim() && photos.length > 0;
  const save = () => {
    if (!ok) return;
    onSave({
      id: `m${Date.now()}`,
      title: title.trim(),
      date,
      place: place.trim() || 'Algum lugar',
      category: cat,
      photos,
      ratings: rating ? { [couple.me]: rating } : {},
      notes: note.trim() ? { [couple.me]: note.trim() } : {},
      fav: false
    });
  };

  const shown = photos.slice(0, 5);
  const n = shown.length;
  const transforms = n === 1 ? ['rotate(0deg)'] : shown.map((_, i) => `rotate(${(i - (n - 1) / 2) * 7}deg) translate(${(i - (n - 1) / 2) * 62}px)`);

  return (
    <Sheet
      title="Nova memória"
      onClose={onClose}
      left={<button className="icon-btn" onClick={onClose} aria-label="Cancelar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
      right={
        <Spark>
          <button className="pill-btn primary" disabled={!ok} onClick={save}>Guardar</button>
        </Spark>
      }
    >
      <input ref={input} type="file" accept="image/*" multiple hidden onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      {photos.length === 0 ? (
        <button className="pick" onClick={() => input.current?.click()} style={{ marginTop: 10 }}>
          <span style={{ display: 'grid', placeItems: 'center', gap: 8 }}>
            <HugeiconsIcon icon={ImageAdd01Icon} size={34} color="var(--pink)" />
            <span><b>Escolher fotos</b> da galeria</span>
            <span style={{ fontSize: 13, color: 'var(--label3)' }}>até 10 fotos por memória</span>
          </span>
        </button>
      ) : (
        <div className="bounce-host">
          <BounceCards
            key={photos.length}
            images={shown}
            containerWidth={340}
            containerHeight={210}
            cardSize={140}
            transformStyles={transforms}
            borderWidth={4}
            borderColor="#ffffff"
            radius={20}
            enableHover
            animationDelay={0.1}
          />
          <button className="pill-btn more" onClick={() => input.current?.click()} disabled={busy}>
            {busy ? 'Carregando…' : `+ fotos (${photos.length}/10)`}
          </button>
        </div>
      )}

      <p className="f-label">Sobre o momento</p>
      <div className="field">
        <label><span className="k">Título</span><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Ex.: Açaí depois da praia" maxLength={60} /></label>
        <label><span className="k">Data</span><input type="date" value={date} onChange={e => setDate(e.target.value)} /></label>
        <label><span className="k">Lugar</span><input value={place} onChange={e => setPlace(e.target.value)} placeholder="Onde foi?" maxLength={50} /></label>
      </div>

      <p className="f-label">Categoria</p>
      <div className="chips" style={{ paddingTop: 0, flexWrap: 'wrap', overflow: 'visible', margin: 0, padding: 0 }}>
        {CATEGORIES.map(c => (
          <button key={c.id} className="chip" aria-pressed={cat === c.id} onClick={() => setCat(c.id)}>
            <span className="dot" style={{ background: c.tint }} />{c.label}
          </button>
        ))}
      </div>

      <p className="f-label">Sua nota · a de {couple.me === 'a' ? couple.b : couple.a} vem depois</p>
      <div className="card" style={{ borderRadius: 18, padding: '4px 14px 10px', display: 'flex', alignItems: 'flex-end', justifyContent: 'space-between', gap: 8 }}>
        <div className="hearts">
          <PeekRating count={10} shape="heart" value={rating} onChange={setRating} size={22} activeColor="#ff2d55" idleColor={dark ? '#3a3a3c' : '#d1d1d6'} tipColor={dark ? '#fff' : '#1c1c1e'} tipTextColor={dark ? '#000' : '#fff'} lift={5} ariaLabel="Sua nota de 1 a 10" />
        </div>
        <span className="num" style={{ fontWeight: 700, fontSize: 22, paddingBottom: 8, fontVariantNumeric: 'tabular-nums', color: rating ? 'var(--pink)' : 'var(--label3)' }}>{rating || '–'}</span>
      </div>

      <p className="f-label">Comentário</p>
      <div className="field">
        <label style={{ alignItems: 'flex-start' }}><textarea value={note} onChange={e => setNote(e.target.value)} placeholder="O que ficou na memória…" maxLength={240} /></label>
      </div>

      {!ok && <p className="hint" style={{ marginTop: 18 }}>Adicione pelo menos uma foto e um título pra guardar.</p>}
    </Sheet>
  );
}
