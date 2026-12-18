import { createClient } from '@supabase/supabase-js';

export async function POST(req) {
  // AUTHENTICATION: wajib token login valid
  const token = (req.headers.get('authorization') || '').replace('Bearer ', '');
  if (!token) return Response.json({ error: 'Silakan masuk dulu.' }, { status: 401 });

  // AUTHORIZATION: query memakai token user, jadi RLS hanya mengembalikan data miliknya
  const supabaseUrl = process.env.NEXT_PUBLIC_SUPABASE_URL;
  const supabaseKey = process.env.NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY || process.env.NEXT_PUBLIC_SUPABASE_ANON_KEY;
  if (!supabaseUrl || !supabaseKey) {
    return Response.json({ error: 'Konfigurasi Supabase belum lengkap.' }, { status: 503 });
  }
  if (!process.env.GEMINI_API_KEY) {
    return Response.json({ error: 'GEMINI_API_KEY belum diatur di environment server.' }, { status: 503 });
  }

  const db = createClient(supabaseUrl, supabaseKey, {
    global: { headers: { Authorization: `Bearer ${token}` } },
  });
  const { data: u, error: authError } = await db.auth.getUser(token);
  if (authError || !u?.user) return Response.json({ error: 'Sesi tidak valid. Silakan masuk kembali.' }, { status: 401 });

  const { message } = await req.json();
  if (!message || message.length > 2000) return Response.json({ error: 'Pesan tidak valid.' }, { status: 400 });

  const { data: txs, error: txError } = await db.from('transactions').select('type,amount,category,note,created_at').order('created_at', { ascending: false }).limit(100);
  if (txError) {
    console.error('Chat transaction query failed:', txError.message);
    return Response.json({ error: `Gagal membaca transaksi: ${txError.message}` }, { status: 500 });
  }
  const { data: hist, error: historyError } = await db.from('chat_messages').select('role,content').order('created_at', { ascending: false }).limit(10);
  if (historyError) {
    console.error('Chat history query failed:', historyError.message);
    return Response.json({ error: `Gagal membaca riwayat chat: ${historyError.message}` }, { status: 500 });
  }

  const income = (txs || []).filter((t) => t.type === 'income').reduce((s, t) => s + +t.amount, 0);
  const spent = (txs || []).filter((t) => t.type === 'expense').reduce((s, t) => s + +t.amount, 0);
  const system = `Kamu adalah teman bicara dan penasihat keuangan pribadi yang ramah dalam aplikasi Cashku. Jawab dalam bahasa Indonesia yang santai, singkat, dan jujur.
Saat user bertanya apakah suatu pengeluaran rugi atau tidak, beri verdict jelas (Layak / Pikir lagi / Sebaiknya jangan), alasan berdasarkan data di bawah, dan alternatif. Boleh juga mengobrol soal topik lain. Kamu bukan penasihat keuangan berlisensi; untuk keputusan besar sarankan konsultasi profesional.
Data user (Rupiah): total pemasukan ${income}, total pengeluaran ${spent}, saldo ${income - spent}.
Transaksi terbaru: ${JSON.stringify((txs || []).slice(0, 40))}`;

  const history = (hist || []).reverse().map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }],
  }));
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  let r;
  try {
    r = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${model}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [...history, { role: 'user', parts: [{ text: message }] }],
        generationConfig: { maxOutputTokens: 800 },
      }),
    });
  } catch (error) {
    console.error('Gemini request failed:', error.message);
    return Response.json({ error: 'Tidak dapat terhubung ke Gemini. Periksa koneksi server lalu coba lagi.' }, { status: 502 });
  }

  let d;
  try {
    d = await r.json();
  } catch (error) {
    console.error('Gemini returned invalid JSON:', error.message);
    return Response.json({ error: `Respons Gemini tidak valid (HTTP ${r.status}).` }, { status: 502 });
  }
  if (!r.ok) {
    const detail = d.error?.message || 'Permintaan ke Gemini ditolak.';
    return Response.json({ error: `Gemini gagal (HTTP ${r.status}): ${detail}` }, { status: 502 });
  }
  const reply = d.candidates?.[0]?.content?.parts?.map((c) => c.text || '').join('');
  if (!reply) {
    const detail = d.error?.message || d.promptFeedback?.blockReason || 'AI sedang tidak tersedia.';
    return Response.json({ error: detail }, { status: 502 });
  }

  const { error: saveError } = await db.from('chat_messages').insert([
    { role: 'user', content: message },
    { role: 'assistant', content: reply },
  ]);
  if (saveError) {
    console.error('Chat history save failed:', saveError.message);
    return Response.json({ reply, warning: 'Balasan AI berhasil dibuat, tetapi riwayat chat gagal disimpan.' });
  }
  return Response.json({ reply });
}
