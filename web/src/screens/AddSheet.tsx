import { useEffect, useRef, useState } from 'react';
import { HugeiconsIcon } from '@hugeicons/react';
import { ImageAdd01Icon, Cancel01Icon, PlayIcon } from '@hugeicons/core-free-icons';
import BounceCards from '../rb/BounceCards';
import PeekRating from '../rb/PeekRating';
import { Sheet, Spark } from '../ui';
import { ApiError } from '../api/client';
import { useAddPhotos, useCreateMemory, useDeletePhoto, useRate, useUpdateMemory } from '../api/hooks';
import type { Photo } from '../api/types';
import { CATEGORIES, nameOf, todayIso, type CategoryId, type Couple, type Memory, type Who } from '../data';
import { toast } from '../toast';

const MAX = 10;

const MAX_VIDEO_MB = 300;

// comprime no cliente: lado maior 1600px (o mesmo que o servidor guarda), JPEG 0.85 — envio bem mais leve
const toBlob = (file: File) =>
  new Promise<Blob>(resolve => {
    const url = URL.createObjectURL(file);
    const img = new Image();
    img.onload = () => {
      const max = 1600;
      const k = Math.min(1, max / Math.max(img.width, img.height));
      const c = document.createElement('canvas');
      c.width = Math.round(img.width * k);
      c.height = Math.round(img.height * k);
      c.getContext('2d')!.drawImage(img, 0, 0, c.width, c.height);
      URL.revokeObjectURL(url);
      c.toBlob(b => resolve(b ?? file), 'image/jpeg', 0.85);
    };
    // navegador não sabe decodificar (ex.: HEIC fora do Safari): manda o original, o servidor converte
    img.onerror = () => {
      URL.revokeObjectURL(url);
      resolve(file);
    };
    img.src = url;
  });

const isVideo = (f: File) => f.type.startsWith('video/') || /\.(mov|mp4|m4v|webm|3gp)$/i.test(f.name);

const VIDEO_FALLBACK =
  'data:image/svg+xml;utf8,' +
  encodeURIComponent('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 120 120"><rect width="120" height="120" fill="#2c2c2e"/><path d="M48 38v44l36-22z" fill="#fff"/></svg>');

/** quadro do começo do vídeo pra prévia (o servidor gera o pôster de verdade) */
const videoPoster = (file: File) =>
  new Promise<string>(resolve => {
    const url = URL.createObjectURL(file);
    const v = document.createElement('video');
    let settled = false;
    const done = (out: string) => {
      if (settled) return;
      settled = true;
      window.clearTimeout(timer);
      v.removeAttribute('src');
      v.load();
      URL.revokeObjectURL(url);
      resolve(out);
    };
    const timer = window.setTimeout(() => done(VIDEO_FALLBACK), 8000);
    v.muted = true;
    v.playsInline = true;
    v.preload = 'auto';
    v.onloadeddata = () => { v.currentTime = Math.min(0.5, (v.duration || 1) / 2); };
    v.onseeked = () => {
      const k = Math.min(1, 480 / Math.max(v.videoWidth || 1, v.videoHeight || 1));
      const c = document.createElement('canvas');
      c.width = Math.max(1, Math.round(v.videoWidth * k));
      c.height = Math.max(1, Math.round(v.videoHeight * k));
      try {
        c.getContext('2d')!.drawImage(v, 0, 0, c.width, c.height);
        c.toBlob(b => done(b ? URL.createObjectURL(b) : VIDEO_FALLBACK), 'image/jpeg', 0.8);
      } catch {
        done(VIDEO_FALLBACK);
      }
    };
    v.onerror = () => done(VIDEO_FALLBACK);
    v.src = url;
    v.load();
  });

type Item =
  | { kind: 'existing'; key: string; photo: Photo }
  | { kind: 'new'; key: string; blob: Blob; preview: string; video: boolean };

const itemIsVideo = (it: Item) => (it.kind === 'existing' ? it.photo.kind === 'video' : it.video);

const srcOf = (it: Item) => (it.kind === 'existing' ? it.photo.thumbUrl : it.preview);

/** anel de progresso rosa dentro da pílula */
function Ring({ p }: { p: number }) {
  const r = 8;
  const len = 2 * Math.PI * r;
  return (
    <svg className="ring" width={22} height={22} viewBox="0 0 22 22" aria-hidden="true">
      <circle className="track" cx={11} cy={11} r={r} />
      <circle className="bar" cx={11} cy={11} r={r} strokeDasharray={len} strokeDashoffset={len * (1 - Math.max(0.04, Math.min(1, p)))} />
    </svg>
  );
}

export default function AddSheet({ couple, me, editing, initialDate, onClose, onSaved }: {
  couple: Couple; me: Who; editing?: Memory; initialDate?: string; onClose: () => void; onSaved: (m: Memory) => void;
}) {
  const isEdit = !!editing;
  const [items, setItems] = useState<Item[]>(() =>
    editing ? editing.photos.map(p => ({ kind: 'existing' as const, key: p.id, photo: p })) : []
  );
  const [title, setTitle] = useState(editing?.title ?? '');
  const [date, setDate] = useState(editing?.date ?? initialDate ?? todayIso());
  const [place, setPlace] = useState(editing?.place ?? '');
  const [cat, setCat] = useState<CategoryId>(editing?.category ?? 'date');
  const [rating, setRating] = useState(editing?.ratings[me] ?? 0);
  const [note, setNote] = useState(editing?.notes[me] ?? '');
  const [busy, setBusy] = useState(false); // comprimindo fotos
  const [sending, setSending] = useState(false);
  const [progress, setProgress] = useState(0);
  const input = useRef<HTMLInputElement>(null);
  const dark = document.documentElement.getAttribute('data-theme') === 'dark' || (!document.documentElement.getAttribute('data-theme') && matchMedia('(prefers-color-scheme: dark)').matches);

  const create = useCreateMemory();
  const update = useUpdateMemory();
  const addPhotos = useAddPhotos();
  const deletePhoto = useDeletePhoto();
  const rate = useRate(me);

  // libera as prévias locais ao fechar
  const itemsRef = useRef(items);
  itemsRef.current = items;
  useEffect(() => () => itemsRef.current.forEach(it => it.kind === 'new' && URL.revokeObjectURL(it.preview)), []);

  const pick = async (files: FileList | null) => {
    if (!files?.length) return;
    const room = MAX - items.length;
    if (room <= 0) return;
    const chosen = [...files].slice(0, room);
    const big = chosen.filter(f => isVideo(f) && f.size > MAX_VIDEO_MB * 1024 * 1024);
    if (big.length) toast(`Vídeo grande demais (máx. ${MAX_VIDEO_MB} MB). Corte e tente de novo.`);
    const usable = chosen.filter(f => !big.includes(f));
    if (!usable.length) return;
    setBusy(true);
    try {
      const next: Item[] = await Promise.all(
        usable.map(async (f, i): Promise<Item> => {
          const key = `n${Date.now()}-${i}`;
          if (isVideo(f)) return { kind: 'new', key, blob: f, preview: await videoPoster(f), video: true };
          const blob = await toBlob(f);
          return { kind: 'new', key, blob, preview: URL.createObjectURL(blob), video: false };
        })
      );
      setItems(p => [...p, ...next].slice(0, MAX));
    } finally {
      setBusy(false);
    }
  };

  const removeItem = (key: string) =>
    setItems(list => {
      const it = list.find(x => x.key === key);
      if (it?.kind === 'new') URL.revokeObjectURL(it.preview);
      return list.filter(x => x.key !== key);
    });

  const ok = !!title.trim() && items.length > 0 && !busy;

  const save = async () => {
    if (!ok || sending) return;
    setSending(true);
    setProgress(0);
    const fields = { title: title.trim(), date, place: place.trim(), category: cat };
    const newBlobs = items.flatMap(it => (it.kind === 'new' ? [it.blob] : []));
    try {
      if (!editing) {
        const m = await create.mutateAsync({ ...fields, score: rating || undefined, note: note.trim() || undefined, files: newBlobs, onProgress: setProgress });
        onSaved(m);
        return;
      }
      // edição: campos → fotos novas → fotos removidas (depois de adicionar, nunca fica sem foto) → nota
      let m: Memory = editing;
      const changed: Partial<typeof fields> = {};
      (Object.keys(fields) as (keyof typeof fields)[]).forEach(k => {
        if (fields[k] !== editing[k]) (changed as Record<string, string>)[k] = fields[k];
      });
      if (Object.keys(changed).length) m = await update.mutateAsync({ id: editing.id, patch: changed });
      setProgress(p => Math.max(p, 0.1));
      if (newBlobs.length) m = await addPhotos.mutateAsync({ id: editing.id, files: newBlobs, onProgress: p => setProgress(0.1 + p * 0.8) });
      const keep = new Set(items.flatMap(it => (it.kind === 'existing' ? [it.photo.id] : [])));
      for (const p of editing.photos) if (!keep.has(p.id)) m = await deletePhoto.mutateAsync({ id: editing.id, photoId: p.id });
      const curScore = editing.ratings[me] ?? 0;
      const curNote = editing.notes[me] ?? '';
      if (rating !== curScore || note.trim() !== curNote) m = await rate.mutateAsync({ id: editing.id, score: rating || null, note: note.trim() || null });
      setProgress(1);
      onSaved(m);
    } catch (e) {
      toast(e instanceof ApiError ? e.message : 'Não deu pra guardar. Tente de novo.');
    } finally {
      setSending(false);
    }
  };

  const shown = items.slice(0, 5).map(srcOf);
  const n = shown.length;
  const transforms = n === 1 ? ['rotate(0deg)'] : shown.map((_, i) => `rotate(${(i - (n - 1) / 2) * 7}deg) translate(${(i - (n - 1) / 2) * 62}px)`);
  // durante o envio a sheet não fecha
  const close = () => {
    if (!sending) onClose();
  };

  return (
    <Sheet
      title={isEdit ? 'Editar memória' : 'Nova memória'}
      onClose={close}
      left={<button className="icon-btn" onClick={close} disabled={sending} aria-label="Cancelar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
      right={
        sending ? (
          <span className="pill-btn sending" role="progressbar" aria-label="Enviando" aria-valuemin={0} aria-valuemax={100} aria-valuenow={Math.round(progress * 100)}>
            <Ring p={progress} />
          </span>
        ) : (
          <Spark>
            <button className="pill-btn primary" disabled={!ok} onClick={save}>{isEdit ? 'Salvar' : 'Guardar'}</button>
          </Spark>
        )
      }
    >
      <input ref={input} type="file" accept="image/jpeg,image/png,image/webp,image/heic,image/heif,image/*,video/mp4,video/quicktime,video/*" multiple hidden onChange={e => { pick(e.target.files); e.target.value = ''; }} />
      {items.length === 0 ? (
        <button className="pick" onClick={() => input.current?.click()} style={{ marginTop: 10 }} disabled={busy}>
          <span style={{ display: 'grid', placeItems: 'center', gap: 8 }}>
            <HugeiconsIcon icon={ImageAdd01Icon} size={34} color="var(--pink)" />
            <span>{busy ? 'Carregando…' : <><b>Escolher fotos e vídeos</b> da galeria</>}</span>
            <span style={{ fontSize: 13, color: 'var(--label3)' }}>até 10 por memória · vídeo até 5 min</span>
          </span>
        </button>
      ) : (
        <>
          <div className="bounce-host">
            <BounceCards
              key={items.map(i => i.key).join()}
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
            <button className="pill-btn more" onClick={() => input.current?.click()} disabled={busy || sending || items.length >= MAX}>
              {busy ? 'Carregando…' : `+ adicionar (${items.length}/10)`}
            </button>
          </div>
          <div className="ph-strip" role="list" aria-label="Fotos e vídeos da memória">
            {items.map((it, i) => (
              <div className="ph-item" role="listitem" key={it.key}>
                <img className="thumb" src={srcOf(it)} width={56} height={56} alt={`${itemIsVideo(it) ? 'Vídeo' : 'Foto'} ${i + 1}`} />
                {itemIsVideo(it) && <span className="ph-play" aria-hidden="true"><HugeiconsIcon icon={PlayIcon} size={14} /></span>}
                {items.length > 1 && !sending && (
                  <button className="ph-x" onClick={() => removeItem(it.key)} aria-label={`Remover ${itemIsVideo(it) ? 'vídeo' : 'foto'} ${i + 1}`}>
                    <HugeiconsIcon icon={Cancel01Icon} size={12} strokeWidth={2.6} />
                  </button>
                )}
              </div>
            ))}
          </div>
        </>
      )}

      <p className="f-label">Sobre o momento</p>
      <div className="field">
        <label><span className="k">Título</span><input value={title} onChange={e => setTitle(e.target.value)} placeholder="Ex.: Açaí depois da praia" maxLength={60} /></label>
        <label><span className="k">Data</span><input type="date" value={date} onChange={e => e.target.value && setDate(e.target.value)} /></label>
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

      <p className="f-label">Sua nota · a de {nameOf(couple, me === 'a' ? 'b' : 'a')} vem depois</p>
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

      {!ok && !busy && <p className="hint" style={{ marginTop: 18 }}>Adicione pelo menos uma foto ou vídeo e um título pra guardar.</p>}
    </Sheet>
  );
}
