import { useEffect, useRef, useState, type CSSProperties, type ReactNode, type RefObject } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import GlassSurface from './rb/GlassSurface';
import ClickSpark from './rb/ClickSpark';
import type { Couple, Memory, Side } from './data';
import { initial } from './data';
import { useToastMessage } from './toast';

export type Tab = 'home' | 'memorias' | 'galeria' | 'retro';
export type ThemeMode = 'auto' | 'light' | 'dark';

export const TAB_PATH: Record<Tab, string> = { home: '/', memorias: '/memorias', galeria: '/galeria', retro: '/retro' };
export const tabFromPath = (p: string): Tab =>
  p.startsWith('/memorias') ? 'memorias' : p.startsWith('/galeria') ? 'galeria' : p.startsWith('/retro') ? 'retro' : 'home';

export type Ctx = {
  memories: Memory[];
  loading: boolean;
  couple: Couple;
  me: Side;
  isDark: boolean;
  glassProps: Record<string, number>;
  openMemory: (id: string) => void;
  setTab: (t: Tab) => void;
  openSettings: () => void;
  openStory: () => void;
  openAdd: (date?: string) => void;
  toggleFavorite: (m: Memory, liked: boolean) => void;
};

/* ---------------- preferências locais (só tema e vidro) ---------------- */

const KEY = 'memories.prefs';
type Prefs = { mode: ThemeMode; glass: number };
const loadPrefs = (): Prefs => {
  try {
    const raw = localStorage.getItem(KEY);
    const p = raw ? (JSON.parse(raw) as Partial<Prefs>) : {};
    return {
      mode: p.mode === 'light' || p.mode === 'dark' ? p.mode : 'auto',
      glass: typeof p.glass === 'number' ? Math.min(100, Math.max(0, p.glass)) : 60
    };
  } catch {
    return { mode: 'auto', glass: 60 };
  }
};

const ORIGINAL_THEME = typeof document !== 'undefined' ? document.documentElement.getAttribute('data-theme') : null;

function useIsDark(mode: ThemeMode) {
  const [sys, setSys] = useState(() => {
    const attr = document.documentElement.getAttribute('data-theme');
    if (attr === 'dark') return true;
    if (attr === 'light') return false;
    return window.matchMedia('(prefers-color-scheme: dark)').matches;
  });
  useEffect(() => {
    const mq = window.matchMedia('(prefers-color-scheme: dark)');
    const read = () => {
      const attr = mode === 'auto' ? ORIGINAL_THEME : null;
      setSys(attr === 'dark' ? true : attr === 'light' ? false : mq.matches);
    };
    read();
    mq.addEventListener('change', read);
    return () => mq.removeEventListener('change', read);
  }, [mode]);
  return mode === 'auto' ? sys : mode === 'dark';
}

/** Tema + intensidade do Liquid Glass, iguais ao protótipo; persistem só essas duas coisas. */
export function usePrefs() {
  const [{ mode, glass }, set] = useState<Prefs>(loadPrefs);
  const isDark = useIsDark(mode);

  useEffect(() => {
    const root = document.documentElement;
    if (mode === 'auto') {
      if (ORIGINAL_THEME) root.setAttribute('data-theme', ORIGINAL_THEME);
      else root.removeAttribute('data-theme');
    } else root.setAttribute('data-theme', mode);
  }, [mode]);

  useEffect(() => {
    document.documentElement.style.setProperty('--glass', String(glass / 100));
  }, [glass]);

  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ mode, glass }));
    } catch {
      /* storage indisponível */
    }
  }, [mode, glass]);

  const g = glass / 100;
  const glassProps = {
    borderRadius: 999,
    blur: 6 + g * 10,
    brightness: 50 + (1 - g) * 40,
    opacity: 0.93,
    backgroundOpacity: (1 - g) * 0.55,
    saturation: 1.4,
    displace: 0.4,
    distortionScale: -60 - g * 160
  };

  return {
    mode,
    glass,
    isDark,
    glassProps,
    setMode: (m: ThemeMode) => set(p => ({ ...p, mode: m })),
    setGlass: (n: number) => set(p => ({ ...p, glass: n }))
  };
}

/* ---------------- peças compartilhadas (do App.tsx do protótipo) ---------------- */

export function Avatars({ couple, small }: { couple: Couple; small?: boolean }) {
  return (
    <span className="avatars" aria-hidden="true">
      <span className={`av a ${small ? 'sm' : ''}`}>{initial(couple.nameA)}</span>
      <span className={`av b ${small ? 'sm' : ''}`}>{initial(couple.nameB)}</span>
    </span>
  );
}

export function GlassIconButton({ onClick, label, children, glassProps }: { onClick: () => void; label: string; children: ReactNode; glassProps: Record<string, number> }) {
  return (
    <GlassSurface width={48} height={48} {...glassProps}>
      <button className="glass-btn" style={{ width: 48, height: 48 }} onClick={onClick} aria-label={label}>
        {children}
      </button>
    </GlassSurface>
  );
}

export function Spark({ children }: { children: ReactNode }) {
  return (
    <ClickSpark sparkColor={['#ff2d55', '#ff9500', '#bf5af2']} sparkCount={10} sparkRadius={26} sparkSize={9}>
      {children}
    </ClickSpark>
  );
}

/* trava o scroll da página enquanto houver alguma sheet. É contador porque duas se sobrepõem na
   animação (Editar → Detalhe): guardar/restaurar o overflow anterior deixava 'hidden' preso no body. */
let locks = 0;
function lockScroll() {
  if (++locks === 1) document.body.style.overflow = 'hidden';
  return () => {
    if (--locks === 0) document.body.style.overflow = '';
  };
}

/* bottom sheet shell shared by detail / add / settings */
export function Sheet({ title, left, right, onClose, children }: { title?: string; left?: ReactNode; right?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [onClose]);
  useEffect(lockScroll, []);
  return (
    <>
      <motion.div className="scrim" onClick={onClose} initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} />
      <motion.div
        ref={ref}
        className="sheet"
        role="dialog"
        aria-modal="true"
        aria-label={title}
        initial={{ y: '100%' }}
        animate={{ y: 0 }}
        exit={{ y: '100%' }}
        transition={{ type: 'spring', damping: 34, stiffness: 320 }}
      >
        <SheetBar title={title} left={left} right={right} onClose={onClose} sheetRef={ref} />
        <div className="sheet-body">{children}</div>
      </motion.div>
    </>
  );
}

function SheetBar({ title, left, right, onClose, sheetRef }: { title?: string; left?: ReactNode; right?: ReactNode; onClose: () => void; sheetRef: RefObject<HTMLDivElement | null> }) {
  // swipe the grab area down to dismiss
  const start = useRef<number | null>(null);
  const [dy, setDy] = useState(0);
  useEffect(() => {
    if (sheetRef.current) sheetRef.current.style.translate = dy ? `0 ${dy}px` : '';
  }, [dy, sheetRef]);
  return (
    <div
      className="sheet-bar"
      style={{ touchAction: 'none' }}
      onPointerDown={e => { if ((e.target as HTMLElement).closest('button')) return; start.current = e.clientY; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId); }}
      onPointerMove={e => { if (start.current !== null) setDy(Math.max(0, e.clientY - start.current)); }}
      onPointerUp={() => { if (dy > 110) onClose(); start.current = null; setDy(0); }}
      onPointerCancel={() => { start.current = null; setDy(0); }}
    >
      <span className="grabber" />
      <div style={{ minWidth: 36, display: 'flex' }}>{left}</div>
      {title && <h4>{title}</h4>}
      <div style={{ minWidth: 36, display: 'flex', justifyContent: 'flex-end' }}>{right}</div>
    </div>
  );
}

/* toast global, mesmo visual do protótipo */
export function Toaster() {
  const msg = useToastMessage();
  return (
    <AnimatePresence>
      {msg && (
        <motion.div key={msg} className="toast" role="status" initial={{ y: -30, opacity: 0, x: '-50%' }} animate={{ y: 0, opacity: 1, x: '-50%' }} exit={{ y: -30, opacity: 0, x: '-50%' }}>
          {msg}
        </motion.div>
      )}
    </AnimatePresence>
  );
}

/* skeletons no formato dos cards (fundo var(--fill), mesmo raio) */
export function Skel({ w = '100%', h, r = 14, style }: { w?: number | string; h: number | string; r?: number | string; style?: CSSProperties }) {
  return <span className="skel" aria-hidden="true" style={{ width: w, height: h, borderRadius: r, ...style }} />;
}

export function useCopy() {
  return async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      return false;
    }
  };
}
