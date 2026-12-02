import { useEffect, useRef, useState } from 'react';
import { useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Sun03Icon, Moon02Icon, Copy01Icon } from '@hugeicons/core-free-icons';
import SquishSwitch from '../rb/SquishSwitch';
import ElasticSlider from '../rb/ElasticSlider';
import GlassSurface from '../rb/GlassSurface';
import { Sheet, useCopy, type ThemeMode } from '../ui';
import { useLogout, useUpdateCouple } from '../api/hooks';
import { usePush } from '../api/push';
import type { Photo, User } from '../api/types';
import { nameOf, type Couple, type Who } from '../data';
import { toast } from '../toast';

export default function SettingsSheet(p: {
  couple: Couple; me: Who; user: User; mode: ThemeMode; setMode: (m: ThemeMode) => void; isDark: boolean;
  glass: number; setGlass: (n: number) => void; glassProps: Record<string, number>; preview?: Photo; onClose: () => void;
}) {
  const { couple, mode, setMode, isDark } = p;
  const sw = { width: 54, height: 33, trackColor: isDark ? '#39393d' : '#e9e9ea', trackOnColor: '#34c759', thumbColor: '#ffffff', thumbOnColor: '#ffffff' };
  const navigate = useNavigate();
  const copy = useCopy();
  const updateCouple = useUpdateCouple();
  const logout = useLogout();
  const [confirmOut, setConfirmOut] = useState(false);
  const push = usePush();
  const other = nameOf(couple, p.me === 'a' ? 'b' : 'a');
  const togglePush = (on: boolean) =>
    (on ? push.enable() : push.disable()).catch(e => toast(e instanceof Error ? e.message : 'Não deu pra ativar as notificações'));
  const pushHint: Record<typeof push.state, string> = {
    on: `Você recebe um aviso quando ${other} criar uma memória, adicionar fotos ou vídeos, ou comentar numa memória sua.`,
    off: `Receba um aviso quando ${other} criar uma memória, adicionar fotos ou vídeos, ou comentar numa memória sua.`,
    loading: '…',
    denied: 'As notificações estão bloqueadas pra este site. Libere nos ajustes do navegador.',
    'needs-install': 'No iPhone, adicione o Memories à Tela de Início (Compartilhar → Adicionar à Tela de Início) e abra por lá pra ativar.',
    unsupported: 'Este navegador não recebe notificações.'
  };

  // nomes e "juntos desde": edição local, PATCH /couple com debounce de 600 ms
  const [form, setForm] = useState({ nameA: couple.nameA, nameB: couple.nameB, since: couple.since });
  const timer = useRef<number | null>(null);
  const pending = useRef<Partial<typeof form>>({});
  const flush = () => {
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = null;
    const body = pending.current;
    pending.current = {};
    if (Object.keys(body).length) updateCouple.mutate(body);
  };
  const edit = (k: keyof typeof form, v: string) => {
    setForm(f => ({ ...f, [k]: v }));
    const t = v.trim();
    if (!t) return; // vazio não salva
    pending.current = { ...pending.current, [k]: t };
    if (timer.current) window.clearTimeout(timer.current);
    timer.current = window.setTimeout(flush, 600);
  };
  useEffect(() => () => flush(), []); // eslint-disable-line react-hooks/exhaustive-deps

  const doLogout = () =>
    logout.mutate(undefined, {
      onSettled: () => navigate('/entrar', { replace: true })
    });

  return (
    <Sheet
      title="Ajustes"
      onClose={p.onClose}
      left={<span />}
      right={<button className="icon-btn" onClick={p.onClose} aria-label="Fechar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
    >
      <p className="f-label">O casal</p>
      <div className="card" style={{ borderRadius: 14 }}>
        <label className="set-row"><span>Nome 1</span><input value={form.nameA} maxLength={40} onChange={e => edit('nameA', e.target.value)} onBlur={() => { if (!form.nameA.trim()) setForm(f => ({ ...f, nameA: couple.nameA })); flush(); }} /></label>
        <label className="set-row"><span>Nome 2</span><input value={form.nameB} maxLength={40} onChange={e => edit('nameB', e.target.value)} onBlur={() => { if (!form.nameB.trim()) setForm(f => ({ ...f, nameB: couple.nameB })); flush(); }} /></label>
        <label className="set-row"><span>Juntos desde</span><input type="date" value={form.since} onChange={e => e.target.value && edit('since', e.target.value)} onBlur={flush} /></label>
        <div className="set-row">
          <span>Quem está usando</span>
          <span className="val">Você é <b style={{ color: 'var(--label)' }}>{nameOf(couple, p.me)}</b></span>
        </div>
        {couple.inviteCode && (
          <div className="set-row">
            <span>Código de convite</span>
            <span style={{ display: 'flex', alignItems: 'center', gap: 10 }}>
              <span className="code">{couple.inviteCode}</span>
              <button className="icon-btn" aria-label="Copiar código de convite" onClick={async () => toast((await copy(couple.inviteCode!)) ? 'Código copiado' : 'Não deu pra copiar')}>
                <HugeiconsIcon icon={Copy01Icon} size={18} />
              </button>
            </span>
          </div>
        )}
      </div>

      <p className="f-label">Notificações</p>
      <div className="card" style={{ borderRadius: 14 }}>
        <div className="set-row">
          <span>Avisar memórias e comentários</span>
          <SquishSwitch
            {...sw}
            checked={push.state === 'on'}
            disabled={push.state !== 'on' && push.state !== 'off'}
            onChange={togglePush}
            ariaLabel="Avisar quando criarem memórias ou comentarem nas minhas"
          />
        </div>
      </div>
      <p className="hint" style={{ textAlign: 'left', margin: '8px 16px 0' }}>{pushHint[push.state]}</p>

      <p className="f-label">Aparência</p>
      <div className="card" style={{ borderRadius: 14 }}>
        <div className="set-row">
          <span>Seguir o sistema</span>
          <SquishSwitch {...sw} checked={mode === 'auto'} onChange={v => setMode(v ? 'auto' : isDark ? 'dark' : 'light')} ariaLabel="Seguir o tema do sistema" />
        </div>
        {mode !== 'auto' && <div className="set-row">
          <span style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
            <HugeiconsIcon icon={isDark ? Moon02Icon : Sun03Icon} size={20} /> Modo escuro
          </span>
          <SquishSwitch {...sw} checked={isDark} onChange={v => setMode(v ? 'dark' : 'light')} ariaLabel="Modo escuro" />
        </div>}
      </div>

      <p className="f-label">Liquid Glass</p>
      <div className="card" style={{ borderRadius: 14, paddingTop: 14 }}>
        {p.preview && (
          <div className="glass-demo">
            <img src={p.preview.url} width={p.preview.width} height={p.preview.height} alt="" />
            <div className="gd">
              <GlassSurface width={220} height={56} {...p.glassProps}>
                <span style={{ fontWeight: 600, color: '#fff', textShadow: '0 1px 8px rgba(0,0,0,.35)' }}>Prévia do vidro</span>
              </GlassSurface>
            </div>
          </div>
        )}
        <div style={{ padding: '0 16px 16px', color: 'var(--label)' }}>
          <ElasticSlider
            value={p.glass}
            onChange={v => p.setGlass(Math.round(v))}
            maxValue={100}
            leftIcon={<span style={{ fontSize: 13, color: 'var(--label2)' }}>Fosco</span>}
            rightIcon={<span style={{ fontSize: 13, color: 'var(--label2)' }}>Claro</span>}
            valuePosition="none"
            rangeColor="var(--pink)"
            thickness={8}
            activeThickness={12}
            ariaLabel="Transparência do vidro"
          />
        </div>
      </div>
      <p className="hint" style={{ textAlign: 'left', margin: '8px 16px 0' }}>Como o controle de transparência do iOS 27: do fosco ao bem transparente.</p>

      <div style={{ marginTop: 28, display: 'flex', justifyContent: 'center' }}>
        {confirmOut ? (
          <span style={{ display: 'flex', gap: 10 }}>
            <button className="pill-btn" onClick={() => setConfirmOut(false)}>Cancelar</button>
            <button className="pill-btn" style={{ background: 'var(--pink)', color: '#fff' }} disabled={logout.isPending} onClick={doLogout}>
              {logout.isPending ? 'Saindo…' : 'Sair de vez'}
            </button>
          </span>
        ) : (
          <button className="pill-btn" style={{ color: 'var(--pink)' }} onClick={() => setConfirmOut(true)}>Sair</button>
        )}
      </div>
      <p className="hint">{p.user.email}</p>
    </Sheet>
  );
}
