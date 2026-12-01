/* ============================================================
   Konfigurasi bersama — index.html (siswa) & teacher.html (guru)
   GANTI backendUrl dengan URL /exec dari deployment Apps Script
   Anda setelah mengikuti langkah di README.md.
   ============================================================ */
window.EXAM_CONFIG = {
  // Tempel URL Web App Apps Script Anda di sini, contoh:
  // "https://script.google.com/macros/s/AKfycbx.../exec"
  backendUrl: "https://script.google.com/macros/s/AKfycbzJSPIIvnL0SzsYrcuzezyAVBBTbf8VaY_d9_EC-XqtRsw5PJFHajny5ExnfAS1V2-TIw/exec",

  examTitle: "Ulangan Fisika — Oscillations, Ideal Gases & Thermal Properties",

  // Mode ketat. false = longgar: pelanggaran (pindah tab, keluar layar
  // penuh, dll.) tetap DICATAT dan terlihat di Panel Guru, tapi siswa
  // tidak diblokir, layar tidak di-blur, dan ujian tidak dikumpulkan
  // otomatis. Ubah ke true kalau ingin kembali ke perilaku ketat.
  strictMode: false,

  // Hanya berlaku kalau strictMode: true. Berapa kali pelanggaran
  // (total, semua jenis) sebelum ujian otomatis dikumpulkan. 0 = mati.
  maxViolationsBeforeAutoSubmit: 6,

  // Seberapa sering status siswa dikirim ke backend (ms). Ini juga
  // menentukan seberapa cepat siswa ter-submit otomatis setelah guru
  // menekan "Akhiri Sesi" (paling lambat sekitar 1 interval).
  heartbeatIntervalMs: 5000,

  // Seberapa sering Panel Guru menarik ulang data roster (ms)
  teacherPollIntervalMs: 8000
};
