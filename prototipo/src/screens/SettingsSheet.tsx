import { HugeiconsIcon } from '@hugeicons/react';
import { Cancel01Icon, Sun03Icon, Moon02Icon } from '@hugeicons/core-free-icons';
import SquishSwitch from '../rb/SquishSwitch';
import ElasticSlider from '../rb/ElasticSlider';
import GlassSurface from '../rb/GlassSurface';
import { Sheet } from '../App';
import type { ThemeMode } from '../App';
import type { Couple } from '../data';

export default function SettingsSheet(p: {
  couple: Couple; setCouple: (c: Couple) => void; mode: ThemeMode; setMode: (m: ThemeMode) => void; isDark: boolean;
  glass: number; setGlass: (n: number) => void; glassProps: Record<string, number>; preview?: string; onClose: () => void; onReset: () => void;
}) {
  const { couple, setCouple, mode, setMode, isDark } = p;
  const sw = { width: 54, height: 33, trackColor: isDark ? '#39393d' : '#e9e9ea', trackOnColor: '#34c759', thumbColor: '#ffffff', thumbOnColor: '#ffffff' };
  return (
    <Sheet
      title="Ajustes"
      onClose={p.onClose}
      left={<span />}
      right={<button className="icon-btn" onClick={p.onClose} aria-label="Fechar"><HugeiconsIcon icon={Cancel01Icon} size={18} /></button>}
    >
      <p className="f-label">O casal</p>
      <div className="card" style={{ borderRadius: 14 }}>
        <label className="set-row"><span>Nome 1</span><input value={couple.a} onChange={e => setCouple({ ...couple, a: e.target.value.slice(0, 16) || 'Eu' })} /></label>
        <label className="set-row"><span>Nome 2</span><input value={couple.b} onChange={e => setCouple({ ...couple, b: e.target.value.slice(0, 16) || 'Amor' })} /></label>
        <label className="set-row"><span>Juntos desde</span><input type="date" value={couple.since} onChange={e => e.target.value && setCouple({ ...couple, since: e.target.value })} /></label>
        <div className="set-row">
          <span>Quem está usando</span>
          <div className="seg" style={{ width: 170 }}>
            {(['a', 'b'] as const).map(w => (
              <button key={w} aria-pressed={couple.me === w} onClick={() => setCouple({ ...couple, me: w })}>{w === 'a' ? couple.a : couple.b}</button>
            ))}
          </div>
        </div>
      </div>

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
            <img src={p.preview} alt="" />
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
        <button className="pill-btn" onClick={p.onReset}>Restaurar memórias de exemplo</button>
      </div>
    </Sheet>
  );
}
