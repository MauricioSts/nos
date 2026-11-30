import { useCallback, useEffect, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { Link, Navigate, useNavigate } from 'react-router';
import { HugeiconsIcon } from '@hugeicons/react';
import { Copy01Icon, Share01Icon } from '@hugeicons/core-free-icons';
import Grainient from '../rb/Grainient';
import BlurText from '../rb/BlurText';
import ClickSpark, { type ClickSparkHandle } from '../rb/ClickSpark';
import { ApiError } from '../api/client';
import { useCreateCouple, useJoinCouple, useLogin, useMe, useRegister } from '../api/hooks';
import { useRealtime } from '../api/events';
import type { Couple } from '../api/types';
import { todayIso } from '../data';
import { useCopy } from '../ui';
import { toast } from '../toast';
import { GoogleButton } from './GoogleButton';

/* fundo Grainient do card de Retrospectiva em tela cheia + "Nós" em Instrument Serif 72px */
function AuthFrame({ children, title = 'Nós', sub }: { children: ReactNode; title?: string; sub?: string }) {
  return (
    <div className="auth">
      <div className="bg">
        <Grainient colors={['#1a0b2e', '#ff2d55', '#ff9f0a', '#5e5ce6']} speed={0.3} grainAmount={0.1} intro={false} />
      </div>
      <div className="in">
        <div className="auth-title">
          <BlurText key={title} text={title} animateBy="letters" delay={80} direction="bottom" className="np" />
        </div>
        {sub && <p className="auth-sub">{sub}</p>}
        {children}
      </div>
    </div>
  );
}

const errOf = (e: unknown) => (e instanceof ApiError ? e : null);
const FieldErr = ({ e, name }: { e: ApiError | null; name: string }) => {
  const msg = e?.fields?.[name];
  return msg ? <p className="f-err">{msg}</p> : null;
};
/** erro geral: quando a API não apontou campo, ou apontou um campo que esta tela não mostra */
const FormErr = ({ e, shown = [] }: { e: ApiError | null; shown?: string[] }) =>
  e && !Object.keys(e.fields ?? {}).some(k => shown.includes(k)) ? <p className="f-err" role="alert">{e.message}</p> : null;


/** quem já está logado não precisa ver Entrar/Criar conta */
function useRedirectIfLoggedIn() {
  const me = useMe();
  if (!me.data) return null;
  return <Navigate to={me.data.couple ? '/' : '/casal'} replace />;
}

/* ---------------- Entrar ---------------- */

export function Login() {
  const redirect = useRedirectIfLoggedIn();
  const login = useLogin();
  const navigate = useNavigate();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const e = errOf(login.error);

  if (redirect) return redirect;

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    login.mutate({ email: email.trim(), password }, { onSuccess: me => navigate(me.couple ? '/' : '/casal', { replace: true }) });
  };

  return (
    <AuthFrame sub="memórias a dois">
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label><span className="k">E-mail</span><input type="email" autoComplete="email" inputMode="email" value={email} onChange={x => setEmail(x.target.value)} placeholder="voce@email.com" required /></label>
          <label><span className="k">Senha</span><input type="password" autoComplete="current-password" value={password} onChange={x => setPassword(x.target.value)} placeholder="Sua senha" required /></label>
        </div>
        <FieldErr e={e} name="email" />
        <FieldErr e={e} name="password" />
        <FormErr e={e} shown={['email', 'password']} />
        <div className="actions" style={{ marginTop: 18 }}>
          <button className="pill-btn primary" type="submit" disabled={login.isPending || !email || !password}>
            {login.isPending ? 'Entrando…' : 'Entrar'}
          </button>
          <Link className="link" to="/criar-conta">Ainda não tem conta? <b>Criar conta</b></Link>
        </div>
      </form>
      <GoogleButton />
    </AuthFrame>
  );
}

/* ---------------- Criar conta ---------------- */

export function Register() {
  const redirect = useRedirectIfLoggedIn();
  const register = useRegister();
  const navigate = useNavigate();
  const [name, setName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const e = errOf(register.error);
  const short = password.length > 0 && password.length < 8;

  if (redirect) return redirect;

  const submit = (ev: FormEvent) => {
    ev.preventDefault();
    if (password.length < 8) return;
    register.mutate({ name: name.trim(), email: email.trim(), password }, { onSuccess: () => navigate('/casal', { replace: true }) });
  };

  return (
    <AuthFrame sub="crie sua conta">
      <form onSubmit={submit} noValidate>
        <div className="field">
          <label><span className="k">Nome</span><input autoComplete="given-name" value={name} onChange={x => setName(x.target.value)} placeholder="Como te chamam" maxLength={40} required /></label>
          <label><span className="k">E-mail</span><input type="email" autoComplete="email" inputMode="email" value={email} onChange={x => setEmail(x.target.value)} placeholder="voce@email.com" required /></label>
          <label><span className="k">Senha</span><input type="password" autoComplete="new-password" value={password} onChange={x => setPassword(x.target.value)} placeholder="Mínimo de 8 caracteres" minLength={8} required /></label>
        </div>
        <FieldErr e={e} name="name" />
        <FieldErr e={e} name="email" />
        {short ? <p className="f-err">A senha precisa ter pelo menos 8 caracteres.</p> : <FieldErr e={e} name="password" />}
        <FormErr e={e} shown={['name', 'email', 'password']} />
        <div className="actions" style={{ marginTop: 18 }}>
          <button className="pill-btn primary" type="submit" disabled={register.isPending || !name.trim() || !email || password.length < 8}>
            {register.isPending ? 'Criando…' : 'Criar conta'}
          </button>
          <Link className="link" to="/entrar">Já tem conta? <b>Entrar</b></Link>
        </div>
      </form>
      <GoogleButton text="signup_with" />
    </AuthFrame>
  );
}

/* ---------------- Casal: criar / entrar com código / esperando ---------------- */

const normCode = (s: string) => s.toUpperCase().replace(/[\s-]/g, '').slice(0, 6);

export function CoupleSetup() {
  const me = useMe();
  // depois do member.joined o cache já tem 2 membros: o Waiting precisa continuar montado
  // (ClickSpark + nomes) até ele mesmo navegar pra Início.
  const waiting = useRef(false);
  if (me.error instanceof ApiError && me.error.status === 401) return <Navigate to="/entrar" replace />;
  if (!me.data) return <AuthFrame><span /></AuthFrame>;
  const couple = me.data.couple;
  if (couple && couple.members.length >= 2 && !waiting.current) return <Navigate to="/" replace />;
  if (couple) {
    waiting.current = true;
    return <Waiting couple={couple} />;
  }
  waiting.current = false;
  return <CreateOrJoin userName={me.data.user.name} />;
}

function CreateOrJoin({ userName }: { userName: string }) {
  const [mode, setMode] = useState<'criar' | 'codigo'>('criar');
  const create = useCreateCouple();
  const join = useJoinCouple();
  const navigate = useNavigate();
  const [partner, setPartner] = useState('');
  const [since, setSince] = useState(todayIso());
  const [code, setCode] = useState('');
  const ce = errOf(create.error);
  const je = errOf(join.error);

  const submitCreate = (ev: FormEvent) => {
    ev.preventDefault();
    if (!partner.trim() || !since) return;
    create.mutate({ nameA: userName, nameB: partner.trim(), since }); // fica nesta rota: vira a tela "Esperando"
  };
  const submitJoin = (ev: FormEvent) => {
    ev.preventDefault();
    if (code.length !== 6) return;
    join.mutate(code, { onSuccess: () => navigate('/', { replace: true }) });
  };

  return (
    <AuthFrame sub={`Oi, ${userName}. Agora falta a outra metade.`}>
      <div className="seg" role="group" aria-label="Como começar">
        <button aria-pressed={mode === 'criar'} onClick={() => setMode('criar')}>Criar casal</button>
        <button aria-pressed={mode === 'codigo'} onClick={() => setMode('codigo')}>Tenho um código</button>
      </div>

      {mode === 'criar' ? (
        <form onSubmit={submitCreate} noValidate>
          <div className="field">
            <label><span className="k">Nome dela(e)</span><input value={partner} onChange={x => setPartner(x.target.value)} placeholder="Ex.: Amor" maxLength={40} required /></label>
            <label><span className="k">Juntos desde</span><input type="date" value={since} max={todayIso()} onChange={x => setSince(x.target.value)} required /></label>
          </div>
          <FieldErr e={ce} name="nameB" />
          <FieldErr e={ce} name="since" />
          <FormErr e={ce} shown={['nameB', 'since']} />
          <div className="actions" style={{ marginTop: 18 }}>
            <button className="pill-btn primary" type="submit" disabled={create.isPending || !partner.trim() || !since}>
              {create.isPending ? 'Criando…' : 'Criar casal'}
            </button>
          </div>
        </form>
      ) : (
        <form onSubmit={submitJoin} noValidate>
          <input
            className="code-input"
            value={code}
            onChange={x => setCode(normCode(x.target.value))}
            placeholder="K7Q2MX"
            autoCapitalize="characters"
            autoComplete="one-time-code"
            spellCheck={false}
            aria-label="Código de convite"
            maxLength={8}
          />
          <FieldErr e={je} name="code" />
          <FormErr e={je} shown={['code']} />
          <div className="actions" style={{ marginTop: 18 }}>
            <button className="pill-btn primary" type="submit" disabled={join.isPending || code.length !== 6}>
              {join.isPending ? 'Entrando…' : 'Entrar no casal'}
            </button>
          </div>
        </form>
      )}
    </AuthFrame>
  );
}

function Waiting({ couple }: { couple: Couple }) {
  const navigate = useNavigate();
  const copy = useCopy();
  const spark = useRef<ClickSparkHandle>(null);
  const [sseJoined, setJoined] = useState<Couple | null>(null);
  // também cobre o caso de o /me (refetch) chegar com 2 membros antes do evento SSE
  const joined = sseJoined ?? (couple.members.length >= 2 ? couple : null);
  const code = couple.inviteCode ?? '';

  const onMemberJoined = useCallback((c: Couple) => {
    setJoined(c);
    spark.current?.spark();
  }, []);
  useRealtime(true, { onMemberJoined });

  useEffect(() => {
    if (!joined) return;
    const t = window.setTimeout(() => navigate('/', { replace: true }), 1400);
    return () => window.clearTimeout(t);
  }, [joined, navigate]);

  const doCopy = async () => toast((await copy(code)) ? 'Código copiado' : 'Não deu pra copiar');
  const share = async () => {
    const text = `Entra no nosso Nós com o código ${code} 💗`;
    if (navigator.share) {
      try {
        await navigator.share({ title: 'Nós', text, url: window.location.origin });
        return;
      } catch (e) {
        if ((e as DOMException)?.name === 'AbortError') return;
      }
    }
    toast((await copy(text)) ? 'Convite copiado' : 'Não deu pra copiar');
  };

  return (
    <ClickSpark ref={spark} sparkColor={['#ff2d55', '#ff9500', '#bf5af2', '#ffffff']} sparkCount={14} sparkRadius={60} sparkSize={12} style={{ position: 'fixed', inset: 0 }}>
      <AuthFrame title={joined ? `${joined.nameA} & ${joined.nameB}` : 'Nós'} sub={joined ? 'Agora sim, vocês dois.' : 'Esperando a outra pessoa'}>
        {!joined && (
          <>
            <div className="wait-card">
              <p>Peça pra {couple.nameB} criar uma conta e digitar este código:</p>
              <div className="code-big" aria-label={`Código ${code.split('').join(' ')}`}>{code}</div>
              <p>A tela muda sozinha quando entrar.</p>
            </div>
            <div className="actions">
              <button className="pill-btn primary" onClick={doCopy}><HugeiconsIcon icon={Copy01Icon} size={18} /> Copiar código</button>
              <button className="pill-btn" style={{ background: 'rgba(255,255,255,.22)', color: '#fff' }} onClick={share}>
                <HugeiconsIcon icon={Share01Icon} size={18} /> Enviar convite
              </button>
              <button className="link" onClick={() => navigate('/')}>Começar a guardar memórias enquanto isso</button>
            </div>
          </>
        )}
      </AuthFrame>
    </ClickSpark>
  );
}
