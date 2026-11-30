import { useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { AnimatePresence, motion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import {
  Home09Icon, Album02Icon, Image02Icon, SparklesIcon, PlusSignIcon, Settings01Icon
} from '@hugeicons/core-free-icons';

import GlassSurface from './rb/GlassSurface';
import GradualBlur from './rb/GradualBlur';
import ClickSpark from './rb/ClickSpark';

import { DEFAULT_COUPLE, SAMPLE, type Couple, type Memory } from './data';
import Home from './screens/Home';
import Memories from './screens/Memories';
import Gallery from './screens/Gallery';
import Retro from './screens/Retro';
import DetailSheet from './screens/DetailSheet';
import AddSheet from './screens/AddSheet';
import SettingsSheet from './screens/SettingsSheet';
import Story from './screens/Story';

export type Tab = 'home' | 'memorias' | 'galeria' | 'retro';
export type ThemeMode = 'auto' | 'light' | 'dark';

const KEY = 'nos.v1';
const load = () => {
  try {
    const raw = localStorage.getItem(KEY);
    return raw ? JSON.parse(raw) : null;
  } catch {
    return null;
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

export default function App() {
  const saved = useMemo(load, []);
  const [memories, setMemories] = useState<Memory[]>(saved?.memories ?? SAMPLE);
  const [couple, setCouple] = useState<Couple>(saved?.couple ?? DEFAULT_COUPLE);
  const [mode, setMode] = useState<ThemeMode>(saved?.mode ?? 'auto');
  const [glass, setGlass] = useState<number>(saved?.glass ?? 60);
  const [tab, setTab] = useState<Tab>(() => {
    const h = location.hash.slice(1);
    return (['home', 'memorias', 'galeria', 'retro'] as Tab[]).includes(h as Tab) ? (h as Tab) : 'home';
  });
  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState(false);
  const [settings, setSettings] = useState(false);
  const [story, setStory] = useState(false);
  const [toast, setToast] = useState<string | null>(null);
  const isDark = useIsDark(mode);

  // theme attribute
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

  // persist (best effort — photos you add may exceed the browser quota)
  useEffect(() => {
    try {
      localStorage.setItem(KEY, JSON.stringify({ memories, couple, mode, glass }));
    } catch {
      /* quota or storage unavailable: keep working in memory */
    }
  }, [memories, couple, mode, glass]);

  useEffect(() => {
    try {
      history.replaceState(null, '', tab === 'home' ? location.pathname + location.search : `#${tab}`);
    } catch {
      /* sandboxed */
    }
    window.scrollTo({ top: 0 });
  }, [tab]);

  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2200);
    return () => window.clearTimeout(t);
  }, [toast]);

  const sorted = useMemo(() => [...memories].sort((x, y) => y.date.localeCompare(x.date)), [memories]);
  const open = memories.find(m => m.id === openId) ?? null;

  const update = (m: Memory) => setMemories(list => list.map(x => (x.id === m.id ? m : x)));
  const remove = (id: string) => {
    setMemories(list => list.filter(x => x.id !== id));
    setOpenId(null);
    setToast('Memória apagada');
  };
  const add = (m: Memory) => {
    setMemories(list => [m, ...list]);
    setAdding(false);
    setToast('Memória guardada');
    setTab('memorias');
  };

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

  const ctx = { memories: sorted, couple, isDark, glassProps, openMemory: setOpenId, setTab, openSettings: () => setSettings(true), openStory: () => setStory(true), update };

  const tabs: { id: Tab; label: string; icon: typeof Home09Icon }[] = [
    { id: 'home', label: 'Início', icon: Home09Icon },
    { id: 'memorias', label: 'Memórias', icon: Album02Icon },
    { id: 'galeria', label: 'Galeria', icon: Image02Icon },
    { id: 'retro', label: 'Retrô', icon: SparklesIcon }
  ];

  return (
    <>
      <div className="ambient" />
      <AnimatePresence mode="wait" initial={false}>
        <motion.main
          key={tab}
          className="app"
          initial={{ opacity: 0, y: 12 }}
          animate={{ opacity: 1, y: 0 }}
          exit={{ opacity: 0, y: -8 }}
          transition={{ duration: 0.32, ease: [0.32, 0.72, 0, 1] }}
        >
          {tab === 'home' && <Home {...ctx} />}
          {tab === 'memorias' && <Memories {...ctx} />}
          {tab === 'retro' && <Retro {...ctx} />}
        </motion.main>
      </AnimatePresence>

      {tab === 'galeria' && <Gallery {...ctx} />}
      {tab !== 'galeria' && (
        <>
          <GradualBlur target="page" position="top" height="2.6rem" strength={1.4} layers={5} curve="bezier" zIndex={20} />
          <GradualBlur target="page" position="bottom" height="7rem" strength={2} layers={6} curve="bezier" zIndex={20} />
        </>
      )}

      {/* Liquid Glass tab bar + action button (iOS 26/27 pattern) */}
      <nav className="tabbar-wrap" aria-label="Navegação">
        <GlassSurface width={'min(100%, 330px)' as unknown as number} height={64} {...glassProps}>
          <div className="tabs">
            {tabs.map(t => (
              <button key={t.id} className="tab" aria-current={tab === t.id ? 'page' : undefined} onClick={() => setTab(t.id)}>
                {tab === t.id && <motion.span layoutId="tabpill" className="tab-pill" style={{ left: 0, right: 0 }} transition={{ type: 'spring', bounce: 0.25, duration: 0.5 }} />}
                <span style={{ position: 'relative', zIndex: 1, display: 'grid', placeItems: 'center', gap: 1 }}>
                  <HugeiconsIcon icon={t.icon} size={24} strokeWidth={1.8} />
                  {t.label}
                </span>
              </button>
            ))}
          </div>
        </GlassSurface>
        <GlassSurface width={64} height={64} {...glassProps} className="fab">
          <button className="glass-btn" style={{ width: 64, height: 64 }} aria-label="Nova memória" onClick={() => setAdding(true)}>
            <HugeiconsIcon icon={PlusSignIcon} size={28} strokeWidth={2.2} color="var(--pink)" />
          </button>
        </GlassSurface>
      </nav>

      <AnimatePresence>
        {open && <DetailSheet key="d" memory={open} couple={couple} isDark={isDark} onClose={() => setOpenId(null)} onChange={update} onDelete={remove} />}
        {adding && <AddSheet key="a" couple={couple} onClose={() => setAdding(false)} onSave={add} />}
        {settings && (
          <SettingsSheet
            key="s" couple={couple} setCouple={setCouple} mode={mode} setMode={setMode} isDark={isDark}
            glass={glass} setGlass={setGlass} glassProps={glassProps} preview={sorted[0]?.photos[0]}
            onClose={() => setSettings(false)}
            onReset={() => { setMemories(SAMPLE); setCouple(DEFAULT_COUPLE); setToast('Exemplo restaurado'); }}
          />
        )}
        {story && <Story key="st" memories={sorted} couple={couple} onClose={() => setStory(false)} />}
        {toast && (
          <motion.div key="t" className="toast" role="status" initial={{ y: -30, opacity: 0, x: '-50%' }} animate={{ y: 0, opacity: 1, x: '-50%' }} exit={{ y: -30, opacity: 0, x: '-50%' }}>
            {toast}
          </motion.div>
        )}
      </AnimatePresence>
    </>
  );
}

export type Ctx = {
  memories: Memory[];
  couple: Couple;
  isDark: boolean;
  glassProps: Record<string, number>;
  openMemory: (id: string) => void;
  setTab: (t: Tab) => void;
  openSettings: () => void;
  openStory: () => void;
  update: (m: Memory) => void;
};

/* small shared bits */
export function Avatars({ couple, small }: { couple: Couple; small?: boolean }) {
  return (
    <span className="avatars" aria-hidden="true">
      <span className={`av a ${small ? 'sm' : ''}`}>{couple.a.slice(0, 1).toUpperCase()}</span>
      <span className={`av b ${small ? 'sm' : ''}`}>{couple.b.slice(0, 1).toUpperCase()}</span>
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

export { Settings01Icon };

/* bottom sheet shell shared by detail / add / settings */
export function Sheet({ title, left, right, onClose, children }: { title?: string; left?: ReactNode; right?: ReactNode; onClose: () => void; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === 'Escape' && onClose();
    window.addEventListener('keydown', onKey);
    const prev = document.body.style.overflow;
    document.body.style.overflow = 'hidden';
    return () => {
      window.removeEventListener('keydown', onKey);
      document.body.style.overflow = prev;
    };
  }, [onClose]);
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

function SheetBar({ title, left, right, onClose, sheetRef }: { title?: string; left?: ReactNode; right?: ReactNode; onClose: () => void; sheetRef: React.RefObject<HTMLDivElement | null> }) {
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
