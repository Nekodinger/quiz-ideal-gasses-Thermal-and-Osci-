/**
 * Ujian Fisika — backend Apps Script.
 *
 * Cara pakai singkat (detail lengkap ada di README.md):
 * 1. Buka https://script.google.com, buat project baru, ganti isi
 *    Code.gs dengan file ini.
 * 2. Ganti TEACHER_CONTROL_CODE di bawah dengan kode rahasia Anda
 *    sendiri (jangan pakai nilai contoh).
 * 3. Deploy > New deployment > Web app.
 *    - Execute as: Me
 *    - Who has access: Anyone
 * 4. Salin URL yang diakhiri /exec, tempel ke js/config.js
 *    (backendUrl) di kedua sisi (siswa & guru memakai file yang
 *    sama).
 * 5. Setiap kali Code.gs ini diubah, ulangi Deploy > Manage
 *    deployments > (pensil) > Version: New version > Deploy —
 *    menyimpan draf saja TIDAK memperbarui Web App yang sudah
 *    live.
 *
 * Penyimpanan: PropertiesService (key-value sederhana, tanpa
 * database eksternal), dengan LockService untuk mencegah race
 * condition saat banyak siswa mengirim heartbeat bersamaan.
 */

// GANTI INI — jangan gunakan nilai contoh untuk ujian sungguhan.
// Nilai ini TIDAK PERNAH dikirim ke browser siswa atau guru.
const TEACHER_CONTROL_CODE = "GANTI_KODE_GURU_INI";

const SESSION_KEY = "exam_session";
const CODE_CHARS = "23456789ABCDEFGHJKLMNPQRSTUVWXYZ"; // tanpa 0/O/1/I yang mirip

function doPost(e) {
  let body;
  try {
    body = JSON.parse(e.postData.contents);
  } catch (err) {
    return jsonOut({ ok: false, error: "Permintaan tidak valid." });
  }

  const mode = body.mode;
  try {
    switch (mode) {
      case "teacher_login":
        return jsonOut(handleTeacherLogin(body));
      case "teacher_start_session":
        return jsonOut(handleTeacherStartSession(body));
      case "teacher_end_session":
        return jsonOut(handleTeacherEndSession(body));
      case "teacher_reopen_session":
        return jsonOut(handleTeacherReopenSession(body));
      case "teacher_roster":
        return jsonOut(handleTeacherRoster(body));
      case "student_join":
        return jsonOut(handleStudentJoin(body));
      case "student_heartbeat":
        return jsonOut(handleStudentHeartbeat(body));
      case "student_submit":
        return jsonOut(handleStudentSubmit(body));
      default:
        return jsonOut({ ok: false, error: "Mode tidak dikenali." });
    }
  } catch (err) {
    return jsonOut({ ok: false, error: "Kesalahan server: " + err.message });
  }
}

// Cek cepat dari browser: buka URL /exec langsung -> harus tampil {"ok":true,...}
function doGet() {
  const session = getSession();
  return jsonOut({ ok: true, service: "ujian-fisika", version: 2, sessionActive: !!(session && session.active) });
}

// Kode sesi dinormalisasi: huruf besar, buang spasi/tanda hubung/titik
// yang tidak sengaja ikut diketik siswa.
function normalizeCode(raw) {
  return (raw || "").toString().toUpperCase().replace(/[^A-Z0-9]/g, "");
}

function jsonOut(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(ContentService.MimeType.JSON);
}

function requireTeacher(body) {
  return body.teacherCode === TEACHER_CONTROL_CODE;
}

function getSession() {
  const raw = PropertiesService.getScriptProperties().getProperty(SESSION_KEY);
  return raw ? JSON.parse(raw) : null;
}

function saveSession(session) {
  PropertiesService.getScriptProperties().setProperty(SESSION_KEY, JSON.stringify(session));
}

function publicSession(session) {
  if (!session) return null;
  return {
    code: session.code,
    examTitle: session.examTitle,
    durationMinutes: session.durationMinutes,
    active: session.active
  };
}

// ---------------- TEACHER ----------------

function handleTeacherLogin(body) {
  if (!requireTeacher(body)) return { ok: false, error: "Kode kontrol guru salah." };
  return { ok: true, session: publicSession(getSession()) };
}

function handleTeacherStartSession(body) {
  if (!requireTeacher(body)) return { ok: false, error: "Kode kontrol guru salah." };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const prevSession = getSession();
    if (prevSession && prevSession.code) {
      clearRosterAndResults(prevSession.code);
    }

    const code = generateSessionCode();
    const session = {
      code: code,
      examTitle: (body.examTitle || "Ulangan Fisika").toString().slice(0, 120),
      durationMinutes: clampInt(body.durationMinutes, 5, 180, 20),
      startedAt: Date.now(),
      active: true
    };
    saveSession(session);
    return { ok: true, session: publicSession(session) };
  } finally {
    lock.releaseLock();
  }
}

function handleTeacherEndSession(body) {
  if (!requireTeacher(body)) return { ok: false, error: "Kode kontrol guru salah." };
  const session = getSession();
  if (session) {
    session.active = false;
    saveSession(session);
  }
  return { ok: true, session: publicSession(session) };
}

// Membuka lagi sesi terakhir dengan KODE YANG SAMA (roster & hasil tetap).
// Berguna kalau guru tidak sengaja menekan "Akhiri Sesi".
function handleTeacherReopenSession(body) {
  if (!requireTeacher(body)) return { ok: false, error: "Kode kontrol guru salah." };
  const session = getSession();
  if (!session) return { ok: false, error: "Belum ada sesi untuk dibuka lagi." };
  session.active = true;
  saveSession(session);
  return { ok: true, session: publicSession(session) };
}

function handleTeacherRoster(body) {
  if (!requireTeacher(body)) return { ok: false, error: "Kode kontrol guru salah." };
  const session = getSession();
  if (!session || session.code !== normalizeCode(body.code)) {
    return { ok: true, session: publicSession(session), roster: [] };
  }

  const props = PropertiesService.getScriptProperties().getProperties();
  const rosterPrefix = "roster_" + session.code + "_";
  const resultPrefix = "result_" + session.code + "_";

  const roster = {};
  Object.keys(props).forEach(function (key) {
    if (key.indexOf(rosterPrefix) === 0) {
      const entry = JSON.parse(props[key]);
      roster[entry.id] = entry;
    }
  });
  Object.keys(props).forEach(function (key) {
    if (key.indexOf(resultPrefix) === 0) {
      const result = JSON.parse(props[key]);
      if (roster[result.studentId]) {
        roster[result.studentId].status = "submitted";
        roster[result.studentId].score = result.score;
        roster[result.studentId].total = result.total;
        roster[result.studentId].autoSubmitted = result.autoSubmitted;
        roster[result.studentId].violations = result.violations || roster[result.studentId].violations;
      }
    }
  });

  return { ok: true, session: publicSession(session), roster: Object.keys(roster).map((k) => roster[k]) };
}

function clearRosterAndResults(oldCode) {
  const props = PropertiesService.getScriptProperties();
  const all = props.getProperties();
  const prefix1 = "roster_" + oldCode + "_";
  const prefix2 = "result_" + oldCode + "_";
  Object.keys(all).forEach(function (key) {
    if (key.indexOf(prefix1) === 0 || key.indexOf(prefix2) === 0) {
      props.deleteProperty(key);
    }
  });
}

function generateSessionCode() {
  let code = "";
  for (let i = 0; i < 6; i++) {
    code += CODE_CHARS.charAt(Math.floor(Math.random() * CODE_CHARS.length));
  }
  return code;
}

function clampInt(value, min, max, fallback) {
  const n = parseInt(value, 10);
  if (isNaN(n)) return fallback;
  return Math.max(min, Math.min(max, n));
}

// ---------------- STUDENT ----------------

function handleStudentJoin(body) {
  const session = getSession();
  const code = normalizeCode(body.code);
  if (!session || !session.code) {
    return { ok: false, error: "Belum ada sesi ujian. Minta guru memulai sesi." };
  }
  if (session.code !== code) {
    return { ok: false, error: "Kode sesi salah. Periksa lagi kode yang ditulis guru." };
  }
  if (!session.active) {
    return { ok: false, error: "Sesi ini sudah diakhiri guru. Minta guru membuka lagi sesi." };
  }
  const name = (body.name || "").toString().slice(0, 60).trim();
  const className = (body.className || "").toString().slice(0, 30).trim();
  if (!name || !className) return { ok: false, error: "Nama dan kelas wajib diisi." };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();

    // Siswa yang masuk lagi (pindah perangkat, tidak sengaja keluar,
    // localStorage terhapus) memakai ID lamanya, bukan dibuat baris baru.
    const existing = findRosterEntry(session.code, name, className);
    let entry;
    if (existing) {
      entry = existing;
      entry.lastSeen = Date.now();
      if (entry.status !== "submitted") entry.status = "in-progress";
    } else {
      entry = {
        id: Utilities.getUuid().slice(0, 8),
        name: name,
        className: className,
        joinedAt: Date.now(),
        lastSeen: Date.now(),
        status: "in-progress",
        violations: {}
      };
    }
    props.setProperty("roster_" + session.code + "_" + entry.id, JSON.stringify(entry));
    return {
      ok: true,
      studentId: entry.id,
      code: session.code,
      rejoined: !!existing,
      examTitle: session.examTitle,
      durationMinutes: session.durationMinutes
    };
  } finally {
    lock.releaseLock();
  }
}

function findRosterEntry(code, name, className) {
  const all = PropertiesService.getScriptProperties().getProperties();
  const prefix = "roster_" + code + "_";
  const n = name.toLowerCase().replace(/\s+/g, " ");
  const c = className.toLowerCase().replace(/\s+/g, " ");
  const keys = Object.keys(all);
  for (let i = 0; i < keys.length; i++) {
    if (keys[i].indexOf(prefix) !== 0) continue;
    const e = JSON.parse(all[keys[i]]);
    if ((e.name || "").toLowerCase().replace(/\s+/g, " ") === n &&
        (e.className || "").toLowerCase().replace(/\s+/g, " ") === c) {
      return e;
    }
  }
  return null;
}

function handleStudentHeartbeat(body) {
  const session = getSession();
  const code = normalizeCode(body.code);
  if (!session || session.code !== code) return { ok: false, sessionGone: true, error: "Sesi tidak ditemukan." };
  if (!body.studentId) return { ok: false, error: "Peserta tidak ditemukan." };

  const key = "roster_" + code + "_" + body.studentId;
  const props = PropertiesService.getScriptProperties();
  const raw = props.getProperty(key);
  // Kalau baris siswa hilang, buat ulang dari data yang dikirim browser
  // (tidak menolak siswa yang sedang mengerjakan).
  const entry = raw ? JSON.parse(raw) : {
    id: body.studentId,
    name: (body.name || "?").toString().slice(0, 60),
    className: (body.className || "?").toString().slice(0, 30),
    joinedAt: Date.now(),
    status: "in-progress",
    violations: {}
  };
  entry.lastSeen = Date.now();
  entry.violations = body.violations || entry.violations;
  entry.answeredCount = body.answeredCount;
  if (entry.status !== "submitted") entry.status = "in-progress";
  props.setProperty(key, JSON.stringify(entry));
  return { ok: true, sessionActive: !!session.active };
}

function handleStudentSubmit(body) {
  const session = getSession();
  const code = normalizeCode(body.code);
  // Pengumpulan tetap diterima walau guru sudah menekan "Akhiri Sesi",
  // selama kodenya masih kode sesi terakhir.
  if (!session || session.code !== code) return { ok: false, error: "Sesi tidak ditemukan." };

  const lock = LockService.getScriptLock();
  lock.waitLock(10000);
  try {
    const props = PropertiesService.getScriptProperties();
    const resultKey = "result_" + code + "_" + body.studentId;
    const prevRaw = props.getProperty(resultKey);
    const prev = prevRaw ? JSON.parse(prevRaw) : null;

    const result = {
      studentId: body.studentId,
      answers: body.answers,
      score: Number(body.score) || 0,
      total: body.total,
      autoSubmitted: !!body.autoSubmitted,
      violations: body.violations || {},
      submittedAt: Date.now()
    };
    // Kalau siswa mengerjakan ulang, simpan skor tertinggi.
    if (!prev || result.score >= (Number(prev.score) || 0)) {
      props.setProperty(resultKey, JSON.stringify(result));
    }

    const rosterKey = "roster_" + code + "_" + body.studentId;
    const raw = props.getProperty(rosterKey);
    const entry = raw ? JSON.parse(raw) : {
      id: body.studentId,
      name: (body.name || "?").toString().slice(0, 60),
      className: (body.className || "?").toString().slice(0, 30),
      joinedAt: Date.now(),
      violations: {}
    };
    entry.status = "submitted";
    entry.lastSeen = Date.now();
    props.setProperty(rosterKey, JSON.stringify(entry));
    return { ok: true, score: body.score, total: body.total };
  } finally {
    lock.releaseLock();
  }
}
