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

  const [transactionsResult, historyResult] = await Promise.all([
    db.from('transactions')
      .select('type,amount,category,note,created_at')
      .order('created_at', { ascending: false })
      .limit(30),
    db.from('chat_messages')
      .select('role,content')
      .order('created_at', { ascending: false })
      .limit(6),
  ]);
  const { data: txs, error: txError } = transactionsResult;
  if (txError) {
    console.error('Chat transaction query failed:', txError.message);
    return Response.json({ error: `Gagal membaca transaksi: ${txError.message}` }, { status: 500 });
  }
  const { data: hist, error: historyError } = historyResult;
  if (historyError) {
    console.error('Chat history query failed:', historyError.message);
    return Response.json({ error: `Gagal membaca riwayat chat: ${historyError.message}` }, { status: 500 });
  }

  const income = (txs || []).filter((t) => t.type === 'income').reduce((s, t) => s + +t.amount, 0);
  const spent = (txs || []).filter((t) => t.type === 'expense').reduce((s, t) => s + +t.amount, 0);
  const system = `Kamu adalah Cashku AI, teman bicara keuangan yang ramah. Jawab dalam bahasa Indonesia yang santai dan langsung ke inti, maksimal 3-5 kalimat.
Untuk pertanyaan keputusan belanja, beri verdict jelas (Layak / Pikir lagi / Sebaiknya jangan), alasan singkat berdasarkan data, dan satu alternatif. Boleh mengobrol soal topik lain. Kamu bukan penasihat keuangan berlisensi; untuk keputusan besar sarankan konsultasi profesional.
Data user (Rupiah): total pemasukan ${income}, total pengeluaran ${spent}, saldo ${income - spent}.
Transaksi terbaru: ${JSON.stringify((txs || []).slice(0, 15))}`;

  const history = (hist || []).reverse().map((item) => ({
    role: item.role === 'assistant' ? 'model' : 'user',
    parts: [{ text: item.content }],
  }));
  const model = process.env.GEMINI_MODEL || 'gemini-2.5-flash';
  const fallbackModel = process.env.GEMINI_FALLBACK_MODEL || 'gemini-flash-lite-latest';
  const generate = async (modelName) => {
    const response = await fetch(`https://generativelanguage.googleapis.com/v1beta/models/${modelName}:generateContent`, {
      method: 'POST',
      headers: { 'x-goog-api-key': process.env.GEMINI_API_KEY, 'content-type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: system }] },
        contents: [...history, { role: 'user', parts: [{ text: message }] }],
        generationConfig: { maxOutputTokens: 400 },
      }),
    });
    let data;
    try {
      data = await response.json();
    } catch {
      return { response, data: null, invalidJson: true };
    }
    return { response, data, invalidJson: false };
  };

  let result;
  try {
    result = await generate(model);
    if (result.response.status === 503 && fallbackModel !== model) {
      console.warn(`Gemini model ${model} is overloaded; trying fallback model ${fallbackModel}.`);
      result = await generate(fallbackModel);
    }
  } catch (error) {
    console.error('Gemini request failed:', error.message);
    return Response.json({ error: 'Tidak dapat terhubung ke Gemini. Periksa koneksi server lalu coba lagi.' }, { status: 502 });
  }

  const { response: r, data: d, invalidJson } = result;
  if (invalidJson) {
    console.error(`Gemini model response was invalid JSON (HTTP ${r.status}).`);
    return Response.json({ error: `Respons Gemini tidak valid (HTTP ${r.status}).` }, { status: 502 });
  }
  if (!r.ok) {
    if (r.status === 503) {
      return Response.json({ error: 'Gemini sedang sibuk, termasuk model cadangan. Coba lagi beberapa saat.' }, { status: 503 });
    }
    if (r.status === 429) {
      return Response.json({
        error: 'Kuota Gemini hari ini sudah habis. Coba lagi setelah kuota direset atau aktifkan billing/naikkan batas penggunaan di Google AI Studio.',
      }, { status: 429 });
    }
    const detail = d?.error?.message || 'Permintaan ke Gemini ditolak.';
    return Response.json({ error: `Gemini gagal (HTTP ${r.status}): ${detail}` }, { status: 502 });
  }
  const reply = d?.candidates?.[0]?.content?.parts?.map((c) => c.text || '').join('');
  if (!reply) {
    const detail = d?.error?.message || d?.promptFeedback?.blockReason || 'AI sedang tidak tersedia.';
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
