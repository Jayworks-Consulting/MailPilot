// Minimal POP3 client (read-only) for the Inbox. Supports SSL (port 995) and STARTTLS (STLS) / plain.
import net from 'node:net';
import tls from 'node:tls';
import { simpleParser } from 'mailparser';

class Pop {
  constructor(host, port, secure) { Object.assign(this, { host, port, secure, buf: '', waiters: [] }); }
  connect() {
    return new Promise((resolve, reject) => {
      const onErr = (e) => reject(e);
      this.sock = this.secure ? tls.connect({ host: this.host, port: this.port, servername: this.host }, () => resolve()) : net.connect({ host: this.host, port: this.port }, () => resolve());
      this.sock.setTimeout(20000, () => { this.sock.destroy(new Error('Connection timed out')); });
      this.sock.once('error', onErr);
      this.attach();
    });
  }
  attach() {
    this.sock.setEncoding('utf8');
    this.sock.on('data', (d) => { this.buf += d; this.flush(); });
    this.sock.on('error', (e) => { this.err = e; this.flush(); });
    this.sock.on('close', () => { this.closed = true; this.flush(); });
  }
  flush() { for (const w of [...this.waiters]) if (w()) this.waiters.splice(this.waiters.indexOf(w), 1); }
  wait(check) {
    return new Promise((resolve, reject) => {
      const w = () => {
        if (this.err) { reject(this.err); return true; }
        const r = check(); if (r !== undefined) { resolve(r); return true; }
        if (this.closed) { reject(new Error('Connection closed by the server')); return true; }
        return false;
      };
      if (!w()) this.waiters.push(w);
    });
  }
  line() { return this.wait(() => { const i = this.buf.indexOf('\r\n'); if (i < 0) return undefined; const l = this.buf.slice(0, i); this.buf = this.buf.slice(i + 2); return l; }); }
  multi() {
    return this.wait(() => {
      const i = this.buf.indexOf('\r\n.\r\n');
      if (i < 0) return undefined;
      const body = this.buf.slice(0, i); this.buf = this.buf.slice(i + 5);
      return body.split('\r\n').map((l) => (l.startsWith('..') ? l.slice(1) : l)).join('\r\n');
    });
  }
  async cmd(c, multi = false) {
    this.sock.write(c + '\r\n');
    const st = await this.line();
    if (!st.startsWith('+OK')) throw Object.assign(new Error(st.replace(/^-ERR\s*/, '') || 'POP3 error'), { pop: true, auth: /^PASS|^USER/.test(c) });
    return multi ? { st, body: await this.multi() } : { st };
  }
  async startTls() {
    await this.cmd('STLS');
    this.sock.removeAllListeners('data');
    await new Promise((resolve, reject) => { const t = tls.connect({ socket: this.sock, servername: this.host }, resolve); t.once('error', reject); this.sock = t; });
    this.buf = ''; this.attach();
  }
}

export async function withPop(acc, fn) {
  if (!acc.imap_host) throw new Error('This account has no incoming server set. Add one in Settings.');
  const port = acc.imap_port || (acc.imap_secure ? 995 : 110);
  const p = new Pop(acc.imap_host, port, !!acc.imap_secure);
  try {
    await p.connect();
    const greet = await p.line();
    if (!greet.startsWith('+OK')) throw new Error('Server refused the connection: ' + greet);
    if (!acc.imap_secure) { try { await p.startTls(); } catch { /* server may not support STLS; continue in plain */ } }
    try { await p.cmd('USER ' + acc.user); await p.cmd('PASS ' + acc.pass); }
    catch (e) { if (e.pop) throw Object.assign(new Error('Sign-in failed. Check the username and password (many providers need an app password, and POP access must be switched on in the mailbox settings).'), { code: 'EAUTH' }); throw e; }
    return await fn(p);
  } finally { try { p.sock.write('QUIT\r\n'); p.sock.destroy(); } catch {} }
}

const shape = (parsed, uid) => ({
  uid, subject: parsed.subject || '(no subject)', from: parsed.from?.value?.[0]?.name || parsed.from?.value?.[0]?.address || '',
  from_email: parsed.from?.value?.[0]?.address || '', date: parsed.date || null, seen: true,
});

export async function popList(acc, limit = 50) {
  return withPop(acc, async (p) => {
    const stat = await p.cmd('STAT');
    const total = Number(stat.st.split(' ')[1]) || 0;
    const messages = [];
    for (let n = total; n > Math.max(0, total - limit); n--) {
      const { body } = await p.cmd(`TOP ${n} 0`, true);
      messages.push(shape(await simpleParser(body + '\r\n\r\n'), n));
    }
    return { total, messages };
  });
}

export async function popGet(acc, n) {
  return withPop(acc, async (p) => {
    const { body } = await p.cmd(`RETR ${Number(n)}`, true);
    const parsed = await simpleParser(body);
    return { subject: parsed.subject, from: parsed.from?.text, to: parsed.to?.text, date: parsed.date, html: parsed.html || null, text: parsed.text || '', reply_to: parsed.replyTo?.value?.[0]?.address || parsed.from?.value?.[0]?.address || '' };
  });
}

export const popTest = (acc) => withPop(acc, async (p) => { const s = await p.cmd('STAT'); return Number(s.st.split(' ')[1]) || 0; });
