# WANZSTORE

Marketplace akun game dengan frontend, backend Express, PostgreSQL, dan checkout melalui WhatsApp.

## Fitur
- Katalog produk, pencarian, kategori, detail produk.
- Form checkout membuat nomor pesanan di PostgreSQL.
- Pesan WhatsApp terisi otomatis ke admin.
- Login admin, CRUD produk, pengelolaan status pesanan.
- Status pesanan: pending, confirmed, completed, cancelled.
- Produk ditandai terjual ketika pesanan selesai.

## Jalankan lokal
1. Install Node.js 20+ dan PostgreSQL.
2. Salin `.env.example` menjadi `.env`.
3. Isi `DATABASE_URL`, `JWT_SECRET`, `ADMIN_PASSWORD`, `ADMIN_WHATSAPP`.
4. Jalankan `npm install`.
5. Jalankan `npm start`.
6. Buka `http://localhost:3000`.

Nomor WhatsApp harus format internasional angka saja, contoh `6281234567890` (tanpa +, spasi, atau 0 di depan).

## Deploy dari Android menggunakan GitHub + Render
1. Ekstrak ZIP ini.
2. Buat repository baru di GitHub, misalnya `wanzstore`.
3. Upload seluruh isi folder project ke repository (bukan folder ZIP).
4. Buka Render dan login dengan GitHub.
5. Buat PostgreSQL database. Salin Internal Database URL untuk dipakai oleh web service jika berada di Render.
6. Buat New > Web Service, hubungkan repository.
7. Build Command: `npm install`; Start Command: `npm start`.
8. Tambahkan environment variables:
   - `NODE_ENV` = `production`
   - `DATABASE_URL` = Internal Database URL PostgreSQL
   - `JWT_SECRET` = string acak panjang dan rahasia (minimal 32 karakter)
   - `ADMIN_USERNAME` = username admin
   - `ADMIN_PASSWORD` = password kuat minimal 10 karakter
   - `ADMIN_WHATSAPP` = nomor admin, contoh 6281234567890
   - `STORE_NAME` = WANZSTORE
9. Deploy dan tunggu status Live.
10. Buka URL Render. Tekan tombol Admin untuk login.

## Penggunaan admin
- Login melalui tombol Admin di header.
- Tambah produk, isi nama, kategori, harga, URL gambar, deskripsi, spesifikasi.
- Kelola pesanan pada tab Pesanan.
- Ubah status ke confirmed setelah pembayaran diverifikasi manual.
- Ubah ke completed setelah penyerahan akun selesai.

## Penting sebelum production
- Gunakan password admin unik dan jangan bagikan.
- Jangan commit file `.env` ke GitHub.
- Render free services/databases dapat memiliki batas, kebijakan tidur, dan retensi; periksa ketentuan terbaru paket yang dipilih. Untuk toko aktif, gunakan database berbayar dengan backup.
- WhatsApp hanya membuka aplikasi/chat dan mengisi pesan. Pesan tidak dikirim otomatis; pembeli harus menekan Send.
- Konfirmasi pembayaran dan serah-terima akun dilakukan admin secara manual.
- Sistem ini adalah fondasi MVP. Sebelum menerima transaksi nyata, tambahkan verifikasi nomor pembeli, proteksi spam/rate limit, audit log admin, backup database, kebijakan refund, serta pemeriksaan kepemilikan akun game dan aturan publisher.

## Cara melihat dengan benar
Jangan membuka `public/index.html` langsung dari aplikasi File/preview Android untuk menguji toko. File HTML lokal tidak menjalankan Express, API, maupun database, sehingga katalog, login admin, dan checkout tidak dapat bekerja. Upload seluruh project ke GitHub lalu deploy sebagai Web Service di Render. Buka URL `https://...onrender.com` yang diberikan Render.

Path aset CSS dan JavaScript telah dibuat relatif (`./style.css` dan `./app.js`) agar lebih portabel, tetapi API dan database tetap membutuhkan server aktif.
