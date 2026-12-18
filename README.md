# Cashku

Pencatat keuangan + agen AI. Stack: Next.js, Supabase (Postgres + Auth + RLS), Gemini API.

## Setup
1. Buat project di supabase.com, jalankan `supabase/schema.sql` lalu `supabase/permissions.sql` di SQL Editor. Jika tabel sudah dibuat sebelumnya, cukup jalankan `supabase/permissions.sql` untuk memperbaiki izin.
2. Salin `.env.example` menjadi `.env.local` dan isi nilainya (URL & publishable key dari Supabase > Connect; API key dari Google AI Studio). Contoh model: `gemini-flash-latest`.
3. `npm install && npm run dev`

## Deploy ke Vercel
1. Push folder ini ke GitHub.
2. vercel.com > Add New Project > pilih repo.
3. Isi Environment Variables yang sama dengan `.env.example`, lalu Deploy.
4. Di Supabase > Authentication > URL Configuration, isi Site URL dengan domain Vercel kamu dan tambahkan URL lokal yang dipakai (`http://localhost:3000/**` atau `http://localhost:3001/**`) ke Redirect URLs. Link konfirmasi memakai origin halaman pendaftaran.

## Keamanan
- Authentication: Supabase Auth (email + kata sandi).
- Authorization: Row Level Security, setiap user hanya bisa membaca/menulis datanya sendiri; API `/api/chat` memverifikasi token dan memakai token itu untuk query.
