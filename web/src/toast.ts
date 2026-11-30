import { useEffect, useState } from 'react';

// toast global (o mesmo visual do protótipo), chamável de fora de componentes (ex.: mutações)
type Listener = (msg: string | null) => void;
const listeners = new Set<Listener>();

export function toast(msg: string) {
  listeners.forEach(l => l(msg));
}

export function useToastMessage() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    const l: Listener = m => setMsg(m);
    listeners.add(l);
    return () => {
      listeners.delete(l);
    };
  }, []);
  useEffect(() => {
    if (!msg) return;
    const t = window.setTimeout(() => setMsg(null), 2200);
    return () => window.clearTimeout(t);
  }, [msg]);
  return msg;
}
