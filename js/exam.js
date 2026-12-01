/* ============================================================
   exam.js — logika sisi siswa (index.html)

   Catatan penting soal batas kemampuan (baca juga README.md):
   - Fullscreen: browser SELALU mengizinkan tombol Esc untuk
     keluar dari fullscreen demi keamanan pengguna. Ini tidak
     bisa diblokir oleh JavaScript apa pun. Yang bisa dilakukan
     hanyalah MENDETEKSI keluarnya dan meminta siswa masuk lagi,
     sambil mencatatnya sebagai pelanggaran.
   - Copy/paste/klik kanan: bisa dicegah untuk penggunaan biasa,
     tapi siswa yang membuka DevTools tetap bisa menyalin teks.
   - Screenshot: TIDAK ADA cara bagi halaman web untuk mencegah
     screenshot OS/HP/kamera eksternal. Yang dilakukan di sini
     hanya mendeteksi tombol Print Screen di keyboard fisik
     Windows (tidak berlaku di Mac/HP) dan langsung mem-blur
     konten sesaat, sekadar mengurangi kegunaan hasil tangkapan
     layar cepat — bukan pencegahan sungguhan.
   ============================================================ */
(function () {
  "use strict";

  const CFG = window.EXAM_CONFIG;
  const QUESTIONS = window.EXAM_QUESTIONS;
  const STORAGE_KEY = "examSiswa.session.v1";

  // ---------- state ----------
  let state = {
    code: "",
    studentId: "",
    name: "",
    className: "",
    examTitle: CFG.examTitle,
    durationMinutes: 20,
    answers: new Array(QUESTIONS.length).fill(null),
    violations: { fullscreenExit: 0, tabSwitch: 0, copyAttempt: 0, devtoolsSuspect: 0, printScreen: 0 },
    currentQ: 0,
    examStartedAt: null,
    submitted: false
  };

  let heartbeatTimer = null;
  let tickTimer = null;
  let toastTimer = null;

  // ---------- DOM ----------
  const screens = {
    login: document.getElementById("screen-login"),
    rules: document.getElementById("screen-rules"),
    exam: document.getElementById("screen-exam"),
    result: document.getElementById("screen-result")
  };

  function showScreen(name) {
    Object.keys(screens).forEach((k) => {
      screens[k].hidden = k !== name;
    });
  }

  // ---------- fullscreen (aman untuk Safari/iPad lama) ----------
  // webkitRequestFullscreen di Safari lama mengembalikan undefined,
  // bukan Promise; memanggil .catch() padanya membuat error dan tombol
  // "Mulai Ujian" tidak jalan. Helper ini tidak pernah melempar error.
  function tryFullscreen() {
    try {
      const el = document.documentElement;
      const req = el.requestFullscreen || el.webkitRequestFullscreen || el.msRequestFullscreen;
      if (!req) return;
      const p = req.call(el);
      if (p && typeof p.catch === "function") p.catch(function () {});
    } catch (e) { /* perangkat tidak mendukung layar penuh, lanjut saja */ }
  }

  function isStrict() {
    return !!CFG.strictMode;
  }

  // ---------- backend ----------
  function callBackend(payload) {
    if (!CFG.backendUrl || CFG.backendUrl.indexOf("PASTE_YOUR") === 0) {
      return Promise.reject(new Error("Backend belum dikonfigurasi (lihat js/config.js)."));
    }
    return fetch(CFG.backendUrl, {
      method: "POST",
      headers: { "Content-Type": "text/plain" },
      body: JSON.stringify(payload)
    }).then((r) => r.json());
  }

  // ---------- persistence (bertahan dari refresh tidak sengaja) ----------
  function persist() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch (e) { /* storage penuh/dinonaktifkan — abaikan */ }
  }

  function loadPersisted() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return null;
      return JSON.parse(raw);
    } catch (e) {
      return null;
    }
  }

  function clearPersisted() {
    try { localStorage.removeItem(STORAGE_KEY); } catch (e) { /* noop */ }
  }

  // ================= LOGIN =================
  const loginForm = document.getElementById("login-form");
  const loginError = document.getElementById("login-error");
  const loginBtn = document.getElementById("login-submit");

  loginForm.addEventListener("submit", function (e) {
    e.preventDefault();
    loginError.hidden = true;
    const name = document.getElementById("in-name").value.trim();
    const className = document.getElementById("in-class").value.trim();
    const code = document.getElementById("in-code").value.trim().toUpperCase();

    if (!name || !className || !code) {
      loginError.textContent = "Semua kolom wajib diisi.";
      loginError.hidden = false;
      return;
    }

    loginBtn.disabled = true;
    loginBtn.textContent = "Memeriksa kode...";

    callBackend({ mode: "student_join", code: code, name: name, className: className })
      .then((res) => {
        loginBtn.disabled = false;
        loginBtn.textContent = "Masuk";
        if (!res || !res.ok) {
          loginError.textContent = res && res.error ? res.error : "Kode sesi tidak valid atau sesi belum dimulai guru.";
          loginError.hidden = false;
          return;
        }
        state.code = res.code || code;
        state.studentId = res.studentId;
        state.name = name;
        state.className = className;
        state.examTitle = res.examTitle || CFG.examTitle;
        state.durationMinutes = res.durationMinutes || 20;
        persist();
        showScreen("rules");
      })
      .catch((err) => {
        loginBtn.disabled = false;
        loginBtn.textContent = "Masuk";
        loginError.textContent = "Tidak bisa menghubungi server: " + err.message;
        loginError.hidden = false;
      });
  });

  // ================= RULES / START =================
  document.getElementById("start-exam-btn").addEventListener("click", function () {
    tryFullscreen();
    beginExam();
  });

  function beginExam() {
    state.examStartedAt = state.examStartedAt || Date.now();
    persist();
    showScreen("exam");
    document.getElementById("who-name").textContent = state.name + " (" + state.className + ")";
    document.getElementById("exam-title-tag").textContent = state.examTitle;
    renderProgress();
    renderQuestion(state.currentQ);
    startTimer();
    startHeartbeat();
    attachAntiCheat();
  }

  // ================= QUESTION RENDERING =================
  const qCard = document.getElementById("q-card");
  const qProgress = document.getElementById("q-progress");

  function renderProgress() {
    qProgress.innerHTML = "";
    QUESTIONS.forEach((q, i) => {
      const dot = document.createElement("button");
      dot.type = "button";
      dot.className = "q-dot" + (state.answers[i] !== null ? " answered" : "") + (i === state.currentQ ? " current" : "");
      dot.textContent = String(i + 1);
      dot.addEventListener("click", function () {
        state.currentQ = i;
        renderQuestion(i);
        renderProgress();
      });
      qProgress.appendChild(dot);
    });
  }

  function renderQuestion(index) {
    const q = QUESTIONS[index];
    const optionsHtml = q.options
      .map(function (opt, i) {
        const letter = String.fromCharCode(65 + i);
        const selected = state.answers[index] === i;
        return (
          '<label class="option' + (selected ? " selected" : "") + '" data-idx="' + i + '">' +
          '<input type="radio" name="opt" ' + (selected ? "checked" : "") + " />" +
          '<span class="opt-label">' + letter + "</span>" +
          '<span class="opt-text">' + opt + "</span>" +
          "</label>"
        );
      })
      .join("");

    qCard.innerHTML =
      '<div class="q-topic">Soal ' + (index + 1) + " dari " + QUESTIONS.length + " &middot; " + q.topic + "</div>" +
      '<p class="q-text">' + q.text + "</p>" +
      '<div class="options">' + optionsHtml + "</div>" +
      '<div class="q-nav">' +
      '<button type="button" class="btn btn-secondary" id="prev-btn"' + (index === 0 ? " disabled" : "") + ">Sebelumnya</button>" +
      (index === QUESTIONS.length - 1
        ? '<button type="button" class="btn btn-primary" id="submit-btn">Kumpulkan Ujian</button>'
        : '<button type="button" class="btn btn-primary" id="next-btn">Berikutnya</button>') +
      "</div>";

    Array.prototype.forEach.call(qCard.querySelectorAll(".option"), function (optEl) {
      optEl.addEventListener("click", function () {
        const idx = parseInt(optEl.getAttribute("data-idx"), 10);
        state.answers[index] = idx;
        persist();
        renderQuestion(index);
        renderProgress();
      });
    });

    const prevBtn = document.getElementById("prev-btn");
    if (prevBtn) {
      prevBtn.addEventListener("click", function () {
        state.currentQ = Math.max(0, index - 1);
        renderQuestion(state.currentQ);
        renderProgress();
      });
    }
    const nextBtn = document.getElementById("next-btn");
    if (nextBtn) {
      nextBtn.addEventListener("click", function () {
        state.currentQ = Math.min(QUESTIONS.length - 1, index + 1);
        renderQuestion(state.currentQ);
        renderProgress();
      });
    }
    const submitBtn = document.getElementById("submit-btn");
    if (submitBtn) {
      submitBtn.addEventListener("click", function () {
        const unanswered = state.answers.filter(function (a) { return a === null; }).length;
        const proceed = unanswered === 0 || window.confirm(
          "Masih ada " + unanswered + " soal yang belum dijawab. Tetap kumpulkan sekarang?"
        );
        if (proceed) submitExam(false);
      });
    }
  }

  // ================= TIMER =================
  const timerEl = document.getElementById("timer");

  function startTimer() {
    tick();
    tickTimer = setInterval(tick, 1000);
  }

  // Tidak ada batas waktu per siswa. Jam ini hanya menunjukkan lama
  // mengerjakan; ujian berakhir saat guru menekan "Akhiri Sesi".
  function tick() {
    const elapsed = Math.max(0, Date.now() - state.examStartedAt);
    const mm = Math.floor(elapsed / 60000);
    const ss = Math.floor((elapsed % 60000) / 1000);
    timerEl.textContent = String(mm).padStart(2, "0") + ":" + String(ss).padStart(2, "0");
    timerEl.title = "Lama mengerjakan. Ujian selesai saat guru mengakhiri sesi.";
  }

  // ================= HEARTBEAT =================
  function startHeartbeat() {
    sendHeartbeat();
    heartbeatTimer = setInterval(sendHeartbeat, CFG.heartbeatIntervalMs);
  }

  function sendHeartbeat() {
    if (state.submitted) return;
    callBackend({
      mode: "student_heartbeat",
      code: state.code,
      studentId: state.studentId,
      name: state.name,
      className: state.className,
      status: "in-progress",
      answeredCount: state.answers.filter(function (a) { return a !== null; }).length,
      violations: state.violations
    })
      .then(function (res) {
        if (state.submitted || !res) return;
        // Guru menekan "Akhiri Sesi" -> semua siswa otomatis mengumpulkan.
        if (res.ok && res.sessionActive === false) {
          submitExam(true, "Sesi diakhiri guru. Jawabanmu dikumpulkan otomatis.");
        } else if (!res.ok && res.sessionGone) {
          submitExam(true, "Sesi ujian sudah ditutup guru. Jawabanmu dikumpulkan otomatis.");
        }
      })
      .catch(function () { /* koneksi sempat putus — coba lagi di siklus berikutnya */ });
  }

  // ================= ANTI-CHEAT =================
  const toastEl = document.getElementById("violation-toast");
  const fsOverlay = document.getElementById("fs-overlay");
  const examShell = document.getElementById("screen-exam");

  function toast(message) {
    toastEl.textContent = message;
    toastEl.classList.add("show");
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove("show"); }, 3200);
  }

  function recordViolation(type, message) {
    if (state.submitted) return;
    state.violations[type] = (state.violations[type] || 0) + 1;
    persist();
    toast(message);
    const total = Object.keys(state.violations).reduce(function (sum, k) { return sum + state.violations[k]; }, 0);
    if (isStrict() && CFG.maxViolationsBeforeAutoSubmit > 0 && total >= CFG.maxViolationsBeforeAutoSubmit) {
      submitExam(true, "Ujian dikumpulkan otomatis karena batas pelanggaran tercapai.");
    }
  }

  function attachAntiCheat() {
    // Fullscreen exit detection (Esc tidak bisa diblokir — hanya dideteksi)
    document.addEventListener("fullscreenchange", onFullscreenChange);
    document.addEventListener("webkitfullscreenchange", onFullscreenChange);

    // Tab switch / app switch
    document.addEventListener("visibilitychange", function () {
      if (document.hidden && !state.submitted) {
        recordViolation("tabSwitch", "Terdeteksi berpindah tab/aplikasi. Ini tercatat.");
      }
    });
    window.addEventListener("blur", function () {
      if (isStrict() && !state.submitted) examShell.classList.add("is-blurred");
    });
    window.addEventListener("focus", function () {
      examShell.classList.remove("is-blurred");
    });

    // Copy / cut / paste / context menu / selection
    document.addEventListener("contextmenu", function (e) {
      e.preventDefault();
      recordViolation("copyAttempt", "Klik kanan dinonaktifkan selama ujian.");
    });
    document.addEventListener("copy", function (e) {
      e.preventDefault();
      recordViolation("copyAttempt", "Menyalin teks dinonaktifkan selama ujian.");
    });
    document.addEventListener("cut", function (e) { e.preventDefault(); });
    document.addEventListener("selectstart", function (e) {
      if (!state.submitted) e.preventDefault();
    });

    // Keyboard shortcuts (upaya terbaik — lihat catatan batas di README)
    document.addEventListener("keydown", function (e) {
      const key = (e.key || "").toLowerCase();
      const blockCombo =
        (e.ctrlKey || e.metaKey) && ["c", "x", "u", "s", "p"].indexOf(key) !== -1;
      const blockDevtools =
        key === "f12" ||
        ((e.ctrlKey || e.metaKey) && e.shiftKey && ["i", "j", "c"].indexOf(key) !== -1);

      if (blockDevtools) {
        e.preventDefault();
        recordViolation("devtoolsSuspect", "Upaya membuka DevTools terdeteksi dan tercatat.");
        return;
      }
      if (blockCombo) {
        e.preventDefault();
        recordViolation("copyAttempt", "Pintasan keyboard ini dinonaktifkan selama ujian.");
      }
    });

    // Print Screen (Windows only; tidak berlaku di Mac/HP — lihat README)
    document.addEventListener("keyup", function (e) {
      if (e.key === "PrintScreen") {
        recordViolation("printScreen", "Tombol Print Screen terdeteksi dan tercatat.");
      }
    });
  }

  function onFullscreenChange() {
    const inFs = !!(document.fullscreenElement || document.webkitFullscreenElement);
    if (!inFs && !state.submitted) {
      recordViolation("fullscreenExit", "Anda keluar dari mode layar penuh.");
      if (isStrict()) fsOverlay.hidden = false;
    } else {
      fsOverlay.hidden = true;
    }
  }

  document.getElementById("fs-resume-btn").addEventListener("click", function () {
    tryFullscreen();
    fsOverlay.hidden = true;
  });

  function detachAntiCheat() {
    document.removeEventListener("fullscreenchange", onFullscreenChange);
    document.removeEventListener("webkitfullscreenchange", onFullscreenChange);
  }

  // ================= SUBMIT & SCORE =================
  function submitExam(auto, autoMessage) {
    if (state.submitted) return;
    state.submitted = true;
    clearInterval(tickTimer);
    clearInterval(heartbeatTimer);
    detachAntiCheat();

    let score = 0;
    const perTopic = {};
    QUESTIONS.forEach(function (q, i) {
      perTopic[q.topic] = perTopic[q.topic] || { correct: 0, total: 0 };
      perTopic[q.topic].total += 1;
      if (state.answers[i] === q.correctIndex) {
        score += 1;
        perTopic[q.topic].correct += 1;
      }
    });

    const totalViolations = Object.keys(state.violations).reduce(function (sum, k) { return sum + state.violations[k]; }, 0);

    callBackend({
      mode: "student_submit",
      code: state.code,
      studentId: state.studentId,
      answers: state.answers,
      score: score,
      total: QUESTIONS.length,
      autoSubmitted: !!auto,
      name: state.name,
      className: state.className,
      violations: state.violations
    }).catch(function () { /* skor tetap ditampilkan lokal walau pengiriman gagal */ });

    if (document.fullscreenElement || document.webkitFullscreenElement) {
      const exit = document.exitFullscreen || document.webkitExitFullscreen;
      try {
        const p = exit && exit.call(document);
        if (p && typeof p.catch === "function") p.catch(function () {});
      } catch (e) { /* abaikan */ }
    }

    clearPersisted();
    showResult(score, QUESTIONS.length, perTopic, totalViolations, auto, autoMessage);
  }

  function showResult(score, total, perTopic, totalViolations, auto, autoMessage) {
    showScreen("result");
    document.getElementById("result-auto-note").hidden = !auto;
    document.getElementById("result-auto-note").textContent = autoMessage || "";
    document.getElementById("score-ring-text").textContent = score + "/" + total;
    document.getElementById("result-name").textContent = state.name + " (" + state.className + ")";

    const pct = Math.round((score / total) * 100);
    document.getElementById("stat-percent").textContent = pct + "%";
    document.getElementById("stat-violations").textContent = String(totalViolations);

    const topicList = document.getElementById("topic-breakdown");
    topicList.innerHTML = "";
    Object.keys(perTopic).forEach(function (topic) {
      const row = document.createElement("div");
      row.className = "field";
      row.style.marginBottom = "8px";
      const t = perTopic[topic];
      row.innerHTML =
        '<div style="display:flex;justify-content:space-between;font-size:0.88rem;">' +
        "<span>" + topic + "</span><span><strong>" + t.correct + "</strong>/" + t.total + "</span></div>";
      topicList.appendChild(row);
    });
  }

  // ================= RESUME AFTER REFRESH =================
  // Data lama di localStorage dicek dulu ke server. Kalau berasal dari
  // sesi lama (kode sudah tidak berlaku), data itu dibuang dan siswa
  // kembali ke layar login dengan nama & kelas terisi, supaya bisa
  // masuk dengan kode sesi yang sedang aktif.
  (function tryResume() {
    const saved = loadPersisted();
    if (!saved || saved.submitted) {
      if (saved) clearPersisted();
      return;
    }
    document.getElementById("in-name").value = saved.name || "";
    document.getElementById("in-class").value = saved.className || "";
    if (!saved.code || !saved.studentId) {
      clearPersisted();
      return;
    }

    callBackend({
      mode: "student_heartbeat",
      code: saved.code,
      studentId: saved.studentId,
      name: saved.name,
      className: saved.className,
      answeredCount: (saved.answers || []).filter(function (a) { return a !== null; }).length,
      violations: saved.violations || {}
    })
      .then(function (res) {
        if (!res || !res.ok) {
          // Sesi lama — buang, biarkan siswa login dengan kode baru.
          clearPersisted();
          return;
        }
        state = Object.assign(state, saved);
        state.answers = saved.answers || new Array(QUESTIONS.length).fill(null);
        document.getElementById("in-code").value = state.code || "";
        if (state.examStartedAt) {
          beginExam();
        } else {
          showScreen("rules");
        }
      })
      .catch(function () {
        // Server tidak terjangkau: jangan buang progres, lanjutkan lokal.
        state = Object.assign(state, saved);
        state.answers = saved.answers || new Array(QUESTIONS.length).fill(null);
        document.getElementById("in-code").value = state.code || "";
        if (state.examStartedAt) beginExam();
      });
  })();
})();
