import { createContext, lazy, Suspense, useCallback, useContext, useEffect, useMemo, useState } from 'react';
import { createBrowserRouter, Navigate, Outlet, useLocation, useNavigate } from 'react-router';
import { AnimatePresence, motion } from 'motion/react';
import { HugeiconsIcon } from '@hugeicons/react';
import { Home09Icon, Album02Icon, Image02Icon, SparklesIcon, PlusSignIcon } from '@hugeicons/core-free-icons';

import GlassSurface from './rb/GlassSurface';
import GradualBlur from './rb/GradualBlur';

import { ApiError } from './api/client';
import type { Me } from './api/types';
import { useDeleteMemory, useMarkSeen, useMe, useMemories, useUpdateMemory } from './api/hooks';
import { syncPushSubscription } from './api/push';
import { useRealtime } from './api/events';
import { toast } from './toast';
import { TAB_PATH, tabFromPath, Toaster, usePrefs, Skel, type Ctx, type Tab } from './ui';
import { isNew, type Memory } from './data';

import Home from './screens/Home';
import Memories from './screens/Memories';
import Retro from './screens/Retro';
import DetailSheet from './screens/DetailSheet';
import AddSheet from './screens/AddSheet';
import SettingsSheet from './screens/SettingsSheet';
import { Login, Register, CoupleSetup, VerifyEmail } from './screens/Auth';

// os mais pesados (WebGL / galeria 3D) ficam em chunks próprios
const Gallery = lazy(() => import('./screens/Gallery'));
const Story = lazy(() => import('./screens/Story'));

/* ---------------- preferências (tema + vidro) compartilhadas ---------------- */

type PrefsValue = ReturnType<typeof usePrefs>;
const PrefsContext = createContext<PrefsValue | null>(null);
export const usePrefsContext = () => {
  const v = useContext(PrefsContext);
  if (!v) throw new Error('PrefsContext ausente');
  return v;
};

function Root() {
  const prefs = usePrefs();
  useEffect(() => {
    const off = () => toast('Sem conexão — mostrando o que já foi carregado');
    window.addEventListener('offline', off);
    if (!navigator.onLine) off();
    return () => window.removeEventListener('offline', off);
  }, []);
  return (
    <PrefsContext.Provider value={prefs}>
      <Outlet />
      <Toaster />
    </PrefsContext.Provider>
  );
}

/* ---------------- rotas protegidas ---------------- */

function Protected() {
  const me = useMe();
  if (me.data) {
    if (!me.data.couple || !me.data.side) return <Navigate to="/casal" replace />;
    return <Shell me={me.data} />;
  }
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/entrar" replace />;
  return <ShellSkeleton error={me.isError ? me.error.message : null} retry={() => me.refetch()} />;
}

/** Esqueleto do Início enquanto o /me carrega — nunca tela branca com spinner. */
function ShellSkeleton({ error, retry }: { error?: string | null; retry?: () => void }) {
  return (
    <>
      <div className="ambient" />
      <main className="app" aria-busy="true">
        <div className="topbar"><Skel w={170} h={18} r={8} /><Skel w={48} h={48} r={999} /></div>
        <Skel w="70%" h={56} r={14} style={{ margin: '10px 0 8px' }} />
        <Skel w="80%" h={20} r={8} />
        <Skel w="min(100%, 300px)" h={360} r={26} style={{ margin: '40px auto 0' }} />
        {error && (
          <div className="empty" style={{ padding: '24px 20px' }}>
            <p style={{ margin: '0 0 12px' }}>{error}</p>
            <button className="pill-btn primary" onClick={retry}>Tentar de novo</button>
          </div>
        )}
      </main>
    </>
  );
}

function Shell({ me }: { me: Me }) {
  const couple = me.couple!;
  const side = me.side!;
  const { isDark, glassProps, mode, setMode, glass, setGlass } = usePrefsContext();
  const location = useLocation();
  const navigate = useNavigate();
  const tab = tabFromPath(location.pathname);
  const setTab = useCallback((t: Tab) => navigate(TAB_PATH[t]), [navigate]);

  const year = new Date().getFullYear();
  const all = useMemories();
  const [story, setStory] = useState(false);
  // a retrospectiva usa a lista do ano atual (GET /memories?year=)
  const ofYear = useMemories(year, tab === 'retro' || story);
  const memories = useMemo(() => all.data?.memories ?? [], [all.data]);
  const yearMemories = ofYear.data?.memories ?? memories.filter(m => m.date.startsWith(String(year)));

  const [openId, setOpenId] = useState<string | null>(null);
  const [adding, setAdding] = useState<{ date?: string } | null>(null); // date: dia tocado no calendário
  const [editingId, setEditingId] = useState<string | null>(null);
  const [settings, setSettings] = useState(false);

  useRealtime(true);

  // ?m=<id> (toque na notificação de comentário) abre a memória direto
  useEffect(() => {
    const params = new URLSearchParams(location.search);
    const m = params.get('m');
    if (!m) return;
    setOpenId(m);
    params.delete('m');
    const qs = params.toString();
    navigate({ pathname: location.pathname, search: qs ? `?${qs}` : '' }, { replace: true });
  }, [location.search, location.pathname, navigate]);

  // app já aberto: o service worker manda a URL em vez de abrir outra janela
  useEffect(() => {
    if (!('serviceWorker' in navigator)) return;
    const onMsg = (e: MessageEvent) => {
      if (e.data?.type !== 'open-url') return;
      const u = new URL(e.data.url, window.location.origin);
      navigate(u.pathname + u.search);
    };
    navigator.serviceWorker.addEventListener('message', onMsg);
    return () => navigator.serviceWorker.removeEventListener('message', onMsg);
  }, [navigate]);

  // aparelho já inscrito: garante que a API conhece a inscrição desta conta
  useEffect(() => {
    void syncPushSubscription();
  }, [me.user.id]);

  const update = useUpdateMemory();
  const del = useDeleteMemory();

  useEffect(() => {
    window.scrollTo({ top: 0 });
  }, [tab]);

  const open = openId ? memories.find(m => m.id === openId) ?? null : null;

  // abriu uma memória nova pra você: tira o selo
  const markSeen = useMarkSeen(side);
  const openUnseen = open && isNew(open, side) ? open.id : null;
  useEffect(() => {
    if (openUnseen) markSeen.mutate(openUnseen);
  }, [openUnseen]); // eslint-disable-line react-hooks/exhaustive-deps
  const editing = editingId ? memories.find(m => m.id === editingId) ?? null : null;

  // a memória aberta sumiu (a outra pessoa apagou): fecha a sheet
  useEffect(() => {
    if (openId && all.data && !open) setOpenId(null);
    if (editingId && all.data && !editing) setEditingId(null);
  }, [openId, editingId, open, editing, all.data]);

  const toggleFavorite = useCallback(
    (m: Memory, liked: boolean) => update.mutate({ id: m.id, patch: { favorite: liked } }),
    [update]
  );

  const remove = (id: string) =>
    del.mutate(id, {
      onSuccess: () => {
        setOpenId(null);
        toast('Memória apagada');
      }
    });

  const ctx: Ctx = {
    memories,
    loading: all.isPending,
    couple,
    me: side,
    isDark,
    glassProps,
    openMemory: setOpenId,
    setTab,
    openSettings: () => setSettings(true),
    openStory: () => setStory(true),
    openAdd: date => setAdding({ date }),
    toggleFavorite
  };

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
          {tab === 'retro' && <Retro {...ctx} memories={yearMemories} loading={!ofYear.data && all.isPending} />}
        </motion.main>
      </AnimatePresence>

      {tab === 'galeria' && (
        <Suspense fallback={<main className="app" aria-busy="true"><Skel w={180} h={18} r={8} style={{ marginTop: 13 }} /><Skel w={160} h={38} r={10} style={{ margin: '12px 0' }} /><Skel w="100%" h={420} r={26} style={{ marginTop: 30 }} /></main>}>
          <Gallery {...ctx} />
        </Suspense>
      )}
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
          <button className="glass-btn" style={{ width: 64, height: 64 }} aria-label="Nova memória" onClick={() => setAdding({})}>
            <HugeiconsIcon icon={PlusSignIcon} size={28} strokeWidth={2.2} color="var(--pink)" />
          </button>
        </GlassSurface>
      </nav>

      <AnimatePresence>
        {open && (
          <DetailSheet
            key="d" memory={open} couple={couple} me={side} isDark={isDark}
            onClose={() => setOpenId(null)}
            onFavorite={liked => toggleFavorite(open, liked)}
            onDelete={remove}
            deleting={del.isPending}
            onEdit={() => { setEditingId(open.id); setOpenId(null); }}
          />
        )}
        {adding && (
          <AddSheet
            key="a" couple={couple} me={side} initialDate={adding.date}
            onClose={() => setAdding(null)}
            onSaved={() => {
              setAdding(null);
              toast('Memória guardada');
              // veio do calendário: fica nele, com o dia já preenchido
              if (!adding.date) setTab('memorias');
            }}
          />
        )}
        {editing && (
          <AddSheet
            key="e" couple={couple} me={side} editing={editing}
            onClose={() => { setEditingId(null); setOpenId(editing.id); }}
            onSaved={() => { setEditingId(null); toast('Memória atualizada'); setOpenId(editing.id); }}
          />
        )}
        {settings && (
          <SettingsSheet
            key="s" couple={couple} me={side} user={me.user} mode={mode} setMode={setMode} isDark={isDark}
            glass={glass} setGlass={setGlass} glassProps={glassProps} preview={memories[0]?.photos[0]}
            onClose={() => setSettings(false)}
          />
        )}
      </AnimatePresence>
      <AnimatePresence>
        {story && (
          <Suspense key="st" fallback={<div className="story" />}>
            <Story memories={yearMemories} couple={couple} onClose={() => setStory(false)} />
          </Suspense>
        )}
      </AnimatePresence>
    </>
  );
}

/* ---------------- router ---------------- */

export const router = createBrowserRouter([
  {
    element: <Root />,
    children: [
      { path: '/entrar', element: <Login /> },
      { path: '/criar-conta', element: <Register /> },
      { path: '/confirmar', element: <VerifyEmail /> },
      { path: '/casal', element: <CoupleSetup /> },
      {
        element: <Protected />,
        children: [
          { path: '/', element: null },
          { path: '/memorias', element: null },
          { path: '/galeria', element: null },
          { path: '/retro', element: null }
        ]
      },
      { path: '*', element: <Navigate to="/" replace /> }
    ]
  }
]);
