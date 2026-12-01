# Ujian Fisika — Situs Ujian dengan Kode Sesi & Panel Guru

Situs ujian pilihan ganda statis (siap di-*publish* ke GitHub Pages) dengan:

- Halaman siswa (`index.html`): masuk pakai nama + kelas + kode sesi dari
  guru, mode layar penuh, deteksi kecurangan, timer, 12 soal pilihan
  ganda, skor langsung ditampilkan setelah selesai.
- Panel Guru (`teacher.html`): masuk pakai kode kontrol rahasia,
  membuat kode sesi baru, memonitor siswa yang sedang mengerjakan
  (status, jumlah pelanggaran, skor) secara *real-time* (polling).
- Backend (`apps-script/Code.gs`): relai sederhana berbasis Google Apps
  Script + `PropertiesService`, tanpa database eksternal dan tanpa API
  key AI apa pun.

## Baca ini dulu — batas kemampuan sesungguhnya

Sebelum dipakai untuk ujian sungguhan, penting dipahami: **tidak ada
situs web yang bisa benar-benar mencegah keluar layar penuh, menyalin
teks, atau mengambil screenshot.** Ini bukan kelemahan implementasi —
ini batas dari apa yang boleh dilakukan JavaScript di browser mana pun,
demi keamanan pengguna.

| Yang diminta | Yang benar-benar bisa dilakukan situs ini |
|---|---|
| Siswa tidak bisa menutup web / keluar fullscreen | Meminta mode layar penuh, lalu **mendeteksi** kalau keluar (termasuk lewat tombol Esc, yang **tidak bisa diblokir** oleh situs mana pun) dan langsung meminta masuk lagi + mencatatnya sebagai pelanggaran. Menutup tab/browser sama sekali tidak bisa dicegah. |
| Siswa tidak bisa copy-paste | Klik kanan, `Ctrl+C/X`, dan seleksi teks dinonaktifkan untuk penggunaan biasa. Siswa yang membuka DevTools browser tetap bisa mengakses teks halaman — F12/Ctrl+Shift+I dicoba diblokir, tapi ini upaya terbaik, bukan jaminan. |
| Siswa tidak bisa screenshot | **Tidak mungkin dicegah oleh web sama sekali.** Situs ini hanya mendeteksi tombol *Print Screen* fisik di Windows (tidak berlaku di Mac/HP) dan langsung mem-blur konten sesaat — sekadar mengurangi kegunaan hasil tangkapan cepat, bukan pencegahan. Foto layar pakai HP/kamera lain **tidak bisa dideteksi maupun dicegah sama sekali.** |

Yang situs ini benar-benar tawarkan: **pencegahan kasual + pencatatan
pelanggaran yang terlihat jelas oleh guru** (kapan keluar fullscreen,
kapan pindah tab, berapa kali coba klik kanan/menyalin/buka DevTools).
Ini cukup untuk mencegah sebagian besar kecurangan biasa dan memberi
guru data untuk menindaklanjuti, tapi jangan menjanjikan ke siswa atau
pihak sekolah bahwa sistem ini "tidak bisa ditembus" — itu tidak akurat
untuk platform web apa pun.

## Struktur file

```
ujian-fisika/
├── index.html            (halaman siswa)
├── teacher.html           (panel guru)
├── css/style.css
├── js/
│   ├── config.js           (URL backend + pengaturan — edit ini)
│   ├── questions.js         (12 soal MCQ, lihat di bawah)
│   ├── exam.js               (logika siswa: login, anti-cheat, timer, skor)
│   └── teacher.js             (logika panel guru)
├── apps-script/Code.gs    (backend Google Apps Script)
└── README.md
```

## Langkah pemasangan

### 1. Deploy backend (Google Apps Script)

1. Buka [script.google.com](https://script.google.com), buat project baru.
2. Hapus isi `Code.gs` bawaan, tempel isi `apps-script/Code.gs` dari
   folder ini.
3. Ganti baris berikut dengan kode rahasia Anda sendiri (jangan pakai
   contoh apa adanya):
   ```js
   const TEACHER_CONTROL_CODE = "GANTI_KODE_GURU_INI";
   ```
   Kode ini **tidak pernah** dikirim ke browser siapa pun — hanya
   dicocokkan di server. Ini yang dipakai untuk masuk ke Panel Guru.
4. **Deploy > New deployment > Web app**:
   - Execute as: **Me**
   - Who has access: **Anyone**
5. Salin URL yang diakhiri `/exec`.
6. **Penting:** setiap kali Anda mengedit `Code.gs` lagi di kemudian
   hari, ulangi lewat **Deploy > Manage deployments > (ikon pensil) >
   Version: New version > Deploy**. Menyimpan draf saja **tidak**
   memperbarui Web App yang sudah live — ini kesalahan paling umum.

### 2. Isi konfigurasi front-end

Buka `js/config.js`, tempel URL `/exec` Anda:

```js
window.EXAM_CONFIG = {
  backendUrl: "https://script.google.com/macros/s/AKfycb.../exec",
  ...
};
```

Satu file `config.js` ini dipakai bersama oleh `index.html` dan
`teacher.html` — cukup diisi sekali.

### 3. Publish ke GitHub Pages

1. Buat repository baru di GitHub, upload seluruh isi folder
   `ujian-fisika/` (bisa lewat "Add file > Upload files" di web
   GitHub, atau `git push` kalau Anda memakai command line).
2. Di repo: **Settings > Pages** → Source: `Deploy from a branch` →
   Branch: `main` / folder `/ (root)` → Save.
3. Setelah beberapa menit, situs Anda aktif di
   `https://<username>.github.io/<nama-repo>/`.
4. Bagikan link **teacher.html** ke diri Anda sendiri (guru), dan link
   **index.html** (atau link root, yang otomatis membuka `index.html`)
   ke siswa.

## Cara memakai

**Guru:**
1. Buka `teacher.html`, masuk dengan kode kontrol dari `Code.gs`.
2. Isi judul ujian, klik **Mulai Sesi Baru**. Tidak ada batas waktu per
   siswa.
3. Kode 6 karakter akan muncul besar — tuliskan di papan tulis / bagikan
   ke siswa.
4. Pantau tabel "Aktivitas Siswa": status, jumlah pelanggaran, skor
   (setelah siswa selesai) — diperbarui otomatis tiap beberapa detik.
5. Klik **Akhiri Sesi** saat ujian selesai. Semua siswa yang masih
   mengerjakan otomatis mengumpulkan dalam beberapa detik, dan siswa
   baru tidak bisa bergabung. Kalau tidak sengaja mengakhiri sesi, klik
   **Buka Lagi Sesi Ini** (kode tetap sama, data tidak hilang).

**Siswa:**
1. Buka link ujian, isi nama, kelas, dan kode dari guru.
2. Baca aturan, klik **Mulai Ujian** (browser akan meminta izin mode
   layar penuh — izinkan).
3. Jawab 12 soal, navigasi lewat tombol atau titik nomor soal di atas.
4. Klik **Kumpulkan Ujian** di soal terakhir, atau ujian otomatis
   terkumpul saat guru mengakhiri sesi.
   Kalau halaman tertutup, buka lagi dan masuk dengan nama, kelas, dan
   kode yang sama: siswa memakai baris yang sama di Panel Guru.
5. Skor langsung tampil di layar.

## Menyesuaikan

- **Mode longgar/ketat**: `strictMode` di `js/config.js`. Default
  `false`: pelanggaran tetap dicatat untuk guru, tapi siswa tidak
  diblokir, layar tidak di-blur, dan tidak ada auto-submit karena
  pelanggaran. Set `true` untuk kembali ketat (auto-submit setelah
  `maxViolationsBeforeAutoSubmit` pelanggaran).
- **Bank soal**: edit `js/questions.js`. Setiap soal adalah satu objek
  `{ id, topic, text, options: [4 string], correctIndex }`. Field
  `explanation` hanya catatan internal, tidak ditampilkan ke siswa.
  Notasi eksponen dan simbol pakai HTML biasa (`<sup>`, karakter
  Unicode seperti ω, π, Δ, √, °) — sengaja tidak memakai MathJax/KaTeX
  dari CDN eksternal supaya ujian tetap bisa jalan walau koneksi
  sekolah ke internet luar sedang lambat/terputus sebagian.

## Soal-soal

12 soal (4 per topik: **Oscillations**, **Ideal Gases**, **Thermal
Properties of Materials**) diambil dan dihitung ulang dari kumpulan
soal ujian asli Cambridge International AS & A Level Physics 9702
Paper 4 (2016–2021). Setiap angka pada opsi jawaban diverifikasi
ulang secara independen (lihat komentar `explanation` di
`questions.js`); untuk soal yang aslinya memuat perintah "show that",
jawaban situs ini dicocokkan dan sesuai dengan nilai resmi tersebut.
Pengecoh (opsi salah) dirancang mencerminkan kesalahan hitung yang
umum terjadi (lupa faktor 2π, lupa mengonversi satuan, lupa satu suku
dalam kekekalan energi kalor, dsb.), bukan angka acak.

## Catatan teknis

- Data siswa (roster, jawaban, skor) disimpan di `PropertiesService`
  Apps Script — cocok untuk satu kelas per sesi (puluhan siswa). Untuk
  penggunaan jauh lebih besar (ratusan siswa bersamaan), pertimbangkan
  mengganti penyimpanan ke Google Sheets atau database lain.
  Memulai sesi baru otomatis menghapus data roster/hasil dari sesi
  sebelumnya dengan kode yang sama.
- Hanya **satu sesi ujian aktif** dalam satu waktu per deployment
  Apps Script (sesuai desain — kalau perlu beberapa kelas ujian
  bersamaan dengan soal berbeda, deploy Apps Script terpisah per
  kelas/soal).
- Refresh halaman siswa yang tidak sengaja tidak menghilangkan
  progres (jawaban tersimpan sementara di `localStorage` browser),
  tapi tetap akan keluar dari mode layar penuh dan tercatat sebagai
  satu pelanggaran — beri tahu siswa untuk tidak me-refresh secara
  sengaja.
- Semua permintaan ke Apps Script memakai `Content-Type: text/plain`
  supaya tidak memicu CORS preflight (Apps Script Web App tidak
  mendukung preflight OPTIONS dengan baik).
