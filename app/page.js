'use client';
import { useEffect, useRef, useState } from 'react';
import ReactMarkdown from 'react-markdown';
import { supabase } from './supabase';

const rp = (n) => 'Rp' + Math.round(n || 0).toLocaleString('id-ID');
const CATS = ['Makan', 'Transport', 'Belanja', 'Tagihan', 'Hiburan', 'Gaji', 'Lainnya'];

function Auth() {
  const [mode, setMode] = useState('login');
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [pw, setPw] = useState('');
  const [err, setErr] = useState('');
  const [info, setInfo] = useState('');
  const [busy, setBusy] = useState(false);
  async function submit(e) {
    e.preventDefault();
    setErr('');
    setInfo('');
    setBusy(true);
    try {
      const result = mode === 'login'
        ? await supabase.auth.signInWithPassword({ email, password: pw })
        : await supabase.auth.signUp({
          email,
          password: pw,
          options: {
            data: { username: username.trim() },
            emailRedirectTo: window.location.origin,
          },
        });
      const { error, data } = result;
      if (error) setErr(error.message);
      else if (mode === 'daftar' && !data.session) setInfo('Pendaftaran berhasil dibuat.');
    } catch (error) {
      setErr(error.message || 'Tidak dapat terhubung. Periksa koneksi internet lalu coba lagi.');
    } finally {
      setBusy(false);
    }
  }
  return (
    <main className="auth-page">
      <div className="auth-bubbles" aria-hidden="true">
        <span className="auth-bubble bubble-one" />
        <span className="auth-bubble bubble-two" />
        <span className="auth-bubble bubble-three" />
        <span className="auth-bubble bubble-four" />
        <span className="auth-bubble bubble-five" />
        <span className="auth-bubble bubble-six" />
      </div>
      <form className="card auth" onSubmit={submit}>
        <div className="logo"><img src="/cashku-icon.svg" alt="" /><span>Cashku</span></div>
        <div className="auth-copy">
          <span className="eyebrow">KEUANGAN LEBIH TERATUR</span>
          <h1>{mode === 'login' ? 'Selamat datang di Cashku' : 'Mulai langkah barumu'}</h1>
          <p>Cashku membantu kamu mencatat pemasukan dan pengeluaran, memantau saldo, serta berdiskusi dengan AI agar lebih yakin saat mengambil keputusan keuangan.</p>
        </div>
        {mode === 'daftar' && (
          <input
            type="text"
            placeholder="Username"
            value={username}
            onChange={(e) => setUsername(e.target.value)}
            minLength={2}
            maxLength={30}
            autoComplete="nickname"
            required
          />
        )}
        <input type="email" placeholder="Email" value={email} onChange={(e) => setEmail(e.target.value)} required />
        <input type="password" placeholder="Kata sandi (min. 6 karakter)" value={pw} onChange={(e) => setPw(e.target.value)} minLength={6} required />
        {err && <div className="form-feedback error" role="alert">{err}</div>}{info && <div className="form-feedback success" role="status">{info}</div>}
        <button disabled={busy}>{busy ? 'Memproses…' : mode === 'login' ? 'Masuk' : 'Buat akun'}</button>
        <button type="button" className="auth-switch" disabled={busy} onClick={() => setMode(mode === 'login' ? 'daftar' : 'login')}>
          {mode === 'login' ? 'Belum punya akun? Daftar' : 'Sudah punya akun? Masuk'}
        </button>
        <p className="auth-footnote">Kelola keuangan dengan lebih tenang, satu langkah setiap hari.</p>
      </form>
    </main>
  );
}

function Dashboard({ session }) {
  const [txs, setTxs] = useState([]);
  const [type, setType] = useState(null);
  const [amount, setAmount] = useState('');
  const [category, setCategory] = useState('Makan');
  const [note, setNote] = useState('');
  const [msgs, setMsgs] = useState([]);
  const [q, setQ] = useState('');
  const [busy, setBusy] = useState(false);
  const [savingTx, setSavingTx] = useState(false);
  const [txFeedback, setTxFeedback] = useState(null);
  const [chatLoadError, setChatLoadError] = useState('');
  const end = useRef(null);

  async function load() {
    try {
      const [transactions, chats] = await Promise.all([
        supabase.from('transactions').select('*').order('created_at', { ascending: false }),
        supabase.from('chat_messages').select('role,content').order('created_at').limit(40),
      ]);
      if (transactions.error) {
        setTxFeedback({ type: 'error', message: `Gagal memuat transaksi: ${transactions.error.message}` });
      } else {
        setTxs(transactions.data || []);
      }
      if (chats.error) {
        setChatLoadError(`Riwayat chat gagal dimuat: ${chats.error.message}`);
      } else {
        setChatLoadError('');
        setMsgs(chats.data || []);
      }
    } catch (error) {
      const message = error.message || 'Tidak dapat terhubung ke server.';
      setTxFeedback({ type: 'error', message: `Gagal memuat transaksi: ${message}` });
      setChatLoadError(`Riwayat chat gagal dimuat: ${message}`);
    }
  }
  useEffect(() => { load(); }, []);
  useEffect(() => { end.current?.scrollIntoView({ behavior: 'smooth' }); }, [msgs]);

  const income = txs.filter((t) => t.type === 'income').reduce((s, t) => s + +t.amount, 0);
  const exp = txs.filter((t) => t.type === 'expense');
  const spent = exp.reduce((s, t) => s + +t.amount, 0);
  const avg = exp.length ? spent / exp.length : 0;
  const days = new Set(exp.map((t) => t.created_at.slice(0, 10))).size;
  const avgDay = days ? spent / days : 0;
  const username = session.user.user_metadata?.username || session.user.email?.split('@')[0] || 'Teman';

  async function add(e) {
    e.preventDefault();
    if (!type) {
      setTxFeedback({ type: 'error', message: 'Pilih Pemasukan atau Pengeluaran sebelum menyimpan.' });
      return;
    }
    setTxFeedback(null);
    setSavingTx(true);
    try {
      const { error } = await supabase.from('transactions').insert({ type, amount: +amount, category, note });
      if (error) {
        setTxFeedback({ type: 'error', message: `Transaksi gagal disimpan: ${error.message}` });
        return;
      }
      setAmount('');
      setNote('');
      setType(null);
      setTxFeedback({ type: 'success', message: 'Transaksi berhasil disimpan.' });
      await load();
    } catch (error) {
      setTxFeedback({ type: 'error', message: error.message || 'Tidak dapat terhubung ke server. Coba lagi.' });
    } finally {
      setSavingTx(false);
    }
  }
  async function del(id) {
    setTxFeedback(null);
    try {
      const { error } = await supabase.from('transactions').delete().eq('id', id);
      if (error) {
        setTxFeedback({ type: 'error', message: `Transaksi gagal dihapus: ${error.message}` });
        return;
      }
      await load();
    } catch (error) {
      setTxFeedback({ type: 'error', message: error.message || 'Tidak dapat terhubung ke server. Coba lagi.' });
    }
  }

  async function ask(text) {
    if (!text.trim() || busy) return;
    setBusy(true); setQ('');
    setMsgs((m) => [...m, { role: 'user', content: text }]);
    try {
      const r = await fetch('/api/chat', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json', Authorization: `Bearer ${session.access_token}` },
        body: JSON.stringify({ message: text }),
      });
      const d = await r.json().catch(() => ({}));
      if (!r.ok) throw new Error(d.error || `Server chat gagal (HTTP ${r.status}).`);
      setMsgs((m) => [
        ...m,
        { role: 'assistant', content: d.reply || 'AI tidak mengirim balasan.' },
        ...(d.warning ? [{ role: 'assistant', content: d.warning }] : []),
      ]);
    } catch (error) {
      const message = error.message === 'Failed to fetch'
        ? 'Tidak bisa menghubungi server Cashku. Pastikan server aplikasi sedang berjalan.'
        : error.message || 'Permintaan chat gagal. Coba lagi.';
      setMsgs((m) => [...m, { role: 'assistant', content: message }]);
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="wrap">
      <div className="top">
        <div className="logo"><img src="/cashku-icon.svg" alt="" /><span>Cashku</span></div>
        <button className="ghost" onClick={() => supabase.auth.signOut()}>Keluar ({session.user.email})</button>
      </div>
      <section className="welcome">
        <div className="welcome-mark" aria-hidden="true">💵🪙</div>
        <div>
          <p>RINGKASAN KEUANGAN</p>
          <h1>Selamat datang di Cashku, {username}!</h1>
          <span>Kali ini kamu bukan cuma mencatat keuanganmu, tapi juga ditemani AI yang siap membantu mengambil keputusan.</span>
        </div>
      </section>
      <div className="grid">
        <div className="card hero">
          <div className="metric balance"><small>Saldo saat ini</small><div className="big">{rp(income - spent)}</div><span className="metric-icon" aria-hidden="true">💵🪙</span></div>
          <div className="metric"><small>Total pemasukan</small><div className="big in">{rp(income)}</div><span className="metric-icon">↗</span></div>
          <div className="metric"><small>Total pengeluaran</small><div className="big out">{rp(spent)}</div><span className="metric-icon">↘</span></div>
          <div className="metric"><small>Rata-rata per transaksi</small><div className="big">{rp(avg)}</div></div>
          <div className="metric"><small>Rata-rata per hari</small><div className="big">{rp(avgDay)}</div></div>
        </div>

        <div className="card">
          <div className="section-heading"><div><span className="eyebrow">KEUANGANMU</span><h2>Catat transaksi</h2></div><span className="section-icon">＋</span></div>
          <form className="row" onSubmit={add}>
            <div className="seg">
              <button type="button" aria-pressed={type === 'expense'} className={`o ${type === 'expense' ? 'on' : ''}`} onClick={() => setType('expense')}>Pengeluaran</button>
              <button type="button" aria-pressed={type === 'income'} className={`i ${type === 'income' ? 'on' : ''}`} onClick={() => setType('income')}>Pemasukan</button>
            </div>
            <p className="tx-type-hint">{type ? `Jenis dipilih: ${type === 'income' ? 'Pemasukan' : 'Pengeluaran'}` : 'Pilih jenis transaksi terlebih dahulu'}</p>
            <input type="number" min="1" placeholder="Jumlah (Rp)" value={amount} onChange={(e) => setAmount(e.target.value)} required />
            <select value={category} onChange={(e) => setCategory(e.target.value)}>{CATS.map((c) => <option key={c}>{c}</option>)}</select>
            <input className="full" placeholder="Catatan (opsional)" value={note} onChange={(e) => setNote(e.target.value)} />
            <button className="full" disabled={savingTx}>{savingTx ? 'Menyimpan…' : 'Simpan'}</button>
          </form>
          {txFeedback && <p className={`form-feedback ${txFeedback.type}`} role={txFeedback.type === 'error' ? 'alert' : 'status'}>{txFeedback.message}</p>}
          <div className="history-heading"><h2>Riwayat transaksi</h2><span>{txs.length} transaksi</span></div>
          {txs.length === 0 && <p className="empty-state">Belum ada transaksi. Catat yang pertama di atas.</p>}
          {txs.slice(0, 15).map((t) => (
            <div className="tx" key={t.id}>
              <span className={`tx-icon ${t.type}`} aria-hidden="true">{t.type === 'income' ? '↗' : '↘'}</span>
              <div className="tx-description"><b>{t.category}</b><small>{t.note || new Date(t.created_at).toLocaleDateString('id-ID')}</small></div>
              <div className="tx-amount">
                <b className={t.type === 'income' ? 'in' : 'out'}>{t.type === 'income' ? '+' : '-'}{rp(t.amount)}</b><br />
                <button className="delete-tx" onClick={() => del(t.id)}>Hapus</button>
              </div>
            </div>
          ))}
        </div>

        <div className="card chat">
          <div className="section-heading"><div><span className="eyebrow">ASISTEN PRIBADIMU</span><h2>Cashku AI</h2></div><span className="ai-badge">AI</span></div>
          <div className="chips">
            {['Apakah saya boros bulan ini?', 'Mau beli HP Rp3.000.000, rugi nggak?', 'Tips menghemat dong'].map((s) => (
              <button key={s} onClick={() => ask(s)}>{s}</button>
            ))}
          </div>
          <div className="msgs">
            {chatLoadError && <p className="form-feedback error" role="alert">{chatLoadError}</p>}
            {msgs.length === 0 && <p style={{ color: 'var(--mute)' }}>Tanya apa saja: keputusan belanja, kebiasaan uang, atau sekadar curhat.</p>}
            {msgs.map((m, i) => (
              <div key={i} className={`b ${m.role}`}>
                {m.role === 'assistant' ? <ReactMarkdown>{m.content}</ReactMarkdown> : m.content}
              </div>
            ))}
            {busy && <div className="b assistant">Mengetik…</div>}
            <div ref={end} />
          </div>
          <form className="send" onSubmit={(e) => { e.preventDefault(); ask(q); }}>
            <input placeholder="Tulis pesan…" value={q} onChange={(e) => setQ(e.target.value)} />
            <button disabled={busy || !q.trim()}>{busy ? '…' : 'Kirim'}</button>
          </form>
        </div>
      </div>
    </div>
  );
}

export default function Home() {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session));
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s));
    return () => data.subscription.unsubscribe();
  }, []);
  if (session === undefined) return null;
  return session ? <Dashboard session={session} /> : <Auth />;
}
