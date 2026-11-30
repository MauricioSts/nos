// Envio de e-mail (só o código de confirmação, por enquanto).
import nodemailer from 'nodemailer';

export interface MailMessage {
  to: string;
  subject: string;
  text: string;
  html: string;
}

export interface Mailer {
  send(msg: MailMessage): Promise<void>;
}

export interface SmtpConfig {
  host: string;
  port: number;
  user?: string;
  pass?: string;
  from: string;
}

export function createSmtpMailer(cfg: SmtpConfig): Mailer {
  const transport = nodemailer.createTransport({
    host: cfg.host,
    port: cfg.port,
    secure: cfg.port === 465,
    auth: cfg.user ? { user: cfg.user, pass: cfg.pass ?? '' } : undefined,
  });
  return {
    async send(msg) {
      await transport.sendMail({ from: cfg.from, ...msg });
    },
  };
}

/** Sem SMTP configurado (dev): escreve o e-mail no log. */
export function logMailer(log: (line: string) => void = console.log): Mailer {
  return {
    async send(msg) {
      log(`[e-mail não enviado: SMTP desligado] para ${msg.to} — ${msg.subject}\n${msg.text}`);
    },
  };
}

const esc = (s: string) => s.replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);

export function verificationEmail(to: string, name: string, code: string): MailMessage {
  const pretty = `${code.slice(0, 3)} ${code.slice(3)}`;
  return {
    to,
    subject: `${pretty} é o seu código do Memories`,
    text: `Oi, ${name}!\n\nSeu código para confirmar o e-mail no Memories é: ${pretty}\n\nEle vale por 15 minutos. Se não foi você, é só ignorar este e-mail.`,
    html: `<div style="font-family:-apple-system,Segoe UI,Roboto,sans-serif;max-width:420px;margin:0 auto;padding:24px;color:#1c1c1e">
<p style="font-size:16px">Oi, ${esc(name)}!</p>
<p style="font-size:16px">Seu código para confirmar o e-mail no <b>Memories</b>:</p>
<p style="font-size:34px;font-weight:700;letter-spacing:6px;margin:18px 0;color:#ff2d55">${pretty}</p>
<p style="font-size:14px;color:#6e6e73">Vale por 15 minutos. Se não foi você, é só ignorar este e-mail.</p>
</div>`,
  };
}
