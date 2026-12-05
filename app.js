/* ==========================================================================
   IGNO Editorial & Interactive Workstation Script
   ========================================================================== */

(() => {
  "use strict";

  /* --------------------------------------------------------------------------
     0. Subtle Web Audio API Feedback (Opt-in via Sound Toggle)
     -------------------------------------------------------------------------- */
  let audioCtx = null;
  let ambientGain = null;
  let soundEnabled = false;

  function playSoftTick(freq = 520, duration = 0.035) {
    if (!soundEnabled || !audioCtx) return;
    try {
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = "sine";
      osc.frequency.setValueAtTime(freq, audioCtx.currentTime);
      gain.gain.setValueAtTime(0.03, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.0001, audioCtx.currentTime + duration);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + duration);
    } catch (_) {
      // Ignore audio errors when browser policy blocks playback
    }
  }

  function toggleAmbientSound(btn) {
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      soundEnabled = !soundEnabled;
      btn.classList.toggle("on", soundEnabled);
      btn.setAttribute("aria-pressed", String(soundEnabled));
      return;
    }

    if (!audioCtx) {
      audioCtx = new AudioContextClass();
      // Subtle warm brown-like filtered low ambient room tone
      const bufferSize = audioCtx.sampleRate * 2;
      const noiseBuffer = audioCtx.createBuffer(1, bufferSize, audioCtx.sampleRate);
      const output = noiseBuffer.getChannelData(0);
      let lastOut = 0;
      for (let i = 0; i < bufferSize; i += 1) {
        const white = Math.random() * 2 - 1;
        output[i] = (lastOut + 0.02 * white) / 1.02;
        lastOut = output[i];
        output[i] *= 0.8;
      }
      const noise = audioCtx.createBufferSource();
      noise.buffer = noiseBuffer;
      noise.loop = true;

      const filter = audioCtx.createBiquadFilter();
      filter.type = "lowpass";
      filter.frequency.value = 260;

      ambientGain = audioCtx.createGain();
      ambientGain.gain.value = 0.0001;

      noise.connect(filter);
      filter.connect(ambientGain);
      ambientGain.connect(audioCtx.destination);
      noise.start();
    }

    if (audioCtx.state === "suspended") {
      audioCtx.resume();
    }

    soundEnabled = !soundEnabled;
    btn.classList.toggle("on", soundEnabled);
    btn.setAttribute("aria-pressed", String(soundEnabled));

    const targetGain = soundEnabled ? 0.022 : 0.0001;
    ambientGain.gain.setTargetAtTime(targetGain, audioCtx.currentTime, 0.25);

    if (soundEnabled) {
      playSoftTick(600, 0.04);
      showToast("사운드 켜짐", "조용한 오피스 룸톤과 부드러운 클릭 피드백이 활성화되었습니다.");
    } else {
      showToast("사운드 꺼짐", "배경 사운드를 껐습니다.");
    }
  }

  const soundToggleBtn = document.getElementById("soundToggleBtn");
  if (soundToggleBtn) {
    soundToggleBtn.addEventListener("click", () => toggleAmbientSound(soundToggleBtn));
  }

  /* --------------------------------------------------------------------------
     1. Toast Notification Helper
     -------------------------------------------------------------------------- */
  const toastStack = document.getElementById("toastStack");

  function showToast(title, text) {
    if (!toastStack) return;
    const toast = document.createElement("div");
    toast.className = "toast";
    toast.innerHTML = `
      <svg class="toast-symbol" viewBox="8 22 244 216" aria-hidden="true">
        <use href="#igno-symbol" />
      </svg>
      <div class="toast-body">
        <span class="toast-title">${title}</span>
        <span class="toast-text">${text}</span>
      </div>
    `;
    toastStack.appendChild(toast);

    requestAnimationFrame(() => toast.classList.add("is-visible"));

    setTimeout(() => {
      toast.classList.remove("is-visible");
      setTimeout(() => toast.remove(), 260);
    }, 3600);
  }

  /* --------------------------------------------------------------------------
     2. Scroll Reveal & Right-Rail Scroll Meter
     -------------------------------------------------------------------------- */
  const revealEls = document.querySelectorAll(".reveal");
  if ("IntersectionObserver" in window && revealEls.length) {
    const observer = new IntersectionObserver(
      (entries) => {
        entries.forEach((entry) => {
          if (entry.isIntersecting) {
            entry.target.classList.add("is-visible");
            observer.unobserve(entry.target);
          }
        });
      },
      { threshold: 0.12, rootMargin: "0px 0px -40px 0px" }
    );
    revealEls.forEach((el) => observer.observe(el));
  } else {
    revealEls.forEach((el) => el.classList.add("is-visible"));
  }

  const scrollMeterFill = document.getElementById("scrollMeterFill");
  function updateScrollMeter() {
    if (!scrollMeterFill) return;
    const maxScroll = document.documentElement.scrollHeight - window.innerHeight;
    const pct = maxScroll > 0 ? Math.min(100, Math.max(0, (window.scrollY / maxScroll) * 100)) : 0;
    scrollMeterFill.style.height = `${pct}%`;
  }
  window.addEventListener("scroll", updateScrollMeter, { passive: true });
  updateScrollMeter();

  /* --------------------------------------------------------------------------
     3. Hero 3D Parallax Cloud
     -------------------------------------------------------------------------- */
  const heroSection = document.getElementById("top");
  const heroCloud = document.getElementById("heroCloud");

  if (heroSection && heroCloud) {
    heroSection.addEventListener("mousemove", (e) => {
      const rect = heroSection.getBoundingClientRect();
      const nx = ((e.clientX - rect.left) / rect.width - 0.5) * 2;
      const ny = ((e.clientY - rect.top) / rect.height - 0.5) * 2;
      heroCloud.style.setProperty("--mx", nx.toFixed(3));
      heroCloud.style.setProperty("--my", ny.toFixed(3));
    });

    heroSection.addEventListener("mouseleave", () => {
      heroCloud.style.setProperty("--mx", "0");
      heroCloud.style.setProperty("--my", "0");
    });
  }

  /* --------------------------------------------------------------------------
     4. Full-Screen Slide-Down Menu Overlay
     -------------------------------------------------------------------------- */
  const menuOverlay = document.getElementById("menuOverlay");
  const menuOpenBtn = document.getElementById("menuOpenBtn");
  const menuCloseBtn = document.getElementById("menuCloseBtn");

  function setMenuOpen(open) {
    if (!menuOverlay || !menuOpenBtn) return;
    menuOverlay.classList.toggle("open", open);
    menuOverlay.setAttribute("aria-hidden", String(!open));
    menuOpenBtn.setAttribute("aria-expanded", String(open));
    document.body.style.overflow = open ? "hidden" : "";
    playSoftTick(open ? 560 : 420);
  }

  if (menuOpenBtn) menuOpenBtn.addEventListener("click", () => setMenuOpen(true));
  if (menuCloseBtn) menuCloseBtn.addEventListener("click", () => setMenuOpen(false));
  if (menuOverlay) {
    menuOverlay.querySelectorAll(".menu-link").forEach((link) => {
      link.addEventListener("click", () => setMenuOpen(false));
    });
  }

  /* --------------------------------------------------------------------------
     5. Manifesto Story Reel Modal & Cycling Role Window
     -------------------------------------------------------------------------- */
  const storyScenes = [
    {
      meta: "STORY REEL · 01 / 04",
      quote: "새벽 두 시, <em>빈 자소서 커서</em> 앞에서 멈춰 본 적이 있나요.",
      caption: "신입 채용 공고마다 '실무 경험자 우대'가 붙는 현실에서 첫 경력은 어디서 쌓아야 할까요. IGNO는 그 막막한 질문 앞에서 출발했습니다."
    },
    {
      meta: "STORY REEL · 02 / 04",
      quote: "가르치는 강의 대신, <em>오전 9시 2분의 메일</em>을 건넵니다.",
      caption: "깔끔하게 정제된 교과서 예제 대신 결측치와 전압 스파이크가 섞인 원본 데이터와 20분의 제한 시간을 그대로 열어놓습니다."
    },
    {
      meta: "STORY REEL · 03 / 04",
      quote: "결과물보다 <em>손끝의 판단 순서</em>를 기록합니다.",
      caption: "AI 팀장이 기준을 95%에서 97%로 끌어올리는 돌발 순간에도 흔들리지 않고 원인을 다시 짚어내는 과정이 IGNIUM 인증서에 남습니다."
    },
    {
      meta: "STORY REEL · 04 / 04",
      quote: "학생은 무료로 경험하고, <em>대학이 출발선을</em> 열어줍니다.",
      caption: "연간 계약 1건으로 수백 명의 학생이 첫 출근을 미리 겪습니다. 경력 없는 신입이 더 이상 문턱 앞에서 돌아서지 않도록."
    }
  ];

  let filmIdx = 0;
  const storyModal = document.getElementById("storyModal");
  const openStoryModalBtn = document.getElementById("openStoryModalBtn");
  const storyCloseBtn = document.getElementById("storyCloseBtn");
  const filmStepMeta = document.getElementById("filmStepMeta");
  const filmQuoteTitle = document.getElementById("filmQuoteTitle");
  const filmCaptionText = document.getElementById("filmCaptionText");
  const filmBars = document.querySelectorAll("#filmBars .film-bar");
  const filmPrevBtn = document.getElementById("filmPrevBtn");
  const filmNextBtn = document.getElementById("filmNextBtn");

  function renderFilmScene(index) {
    filmIdx = (index + storyScenes.length) % storyScenes.length;
    const s = storyScenes[filmIdx];
    if (filmStepMeta) filmStepMeta.textContent = s.meta;
    if (filmQuoteTitle) filmQuoteTitle.innerHTML = s.quote;
    if (filmCaptionText) filmCaptionText.textContent = s.caption;
    filmBars.forEach((b, i) => b.classList.toggle("is-active", i === filmIdx));
  }

  function setStoryModalOpen(open) {
    if (!storyModal) return;
    storyModal.classList.toggle("open", open);
    storyModal.setAttribute("aria-hidden", String(!open));
    document.body.style.overflow = open ? "hidden" : "";
    if (open) renderFilmScene(0);
    playSoftTick(open ? 580 : 420);
  }

  if (openStoryModalBtn) openStoryModalBtn.addEventListener("click", () => setStoryModalOpen(true));
  if (storyCloseBtn) storyCloseBtn.addEventListener("click", () => setStoryModalOpen(false));
  if (filmPrevBtn) filmPrevBtn.addEventListener("click", () => { playSoftTick(480); renderFilmScene(filmIdx - 1); });
  if (filmNextBtn) filmNextBtn.addEventListener("click", () => { playSoftTick(540); renderFilmScene(filmIdx + 1); });

  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") {
      if (menuOverlay && menuOverlay.classList.contains("open")) setMenuOpen(false);
      if (storyModal && storyModal.classList.contains("open")) setStoryModalOpen(false);
    }
  });

  // Cycling Role Window
  const roleTrack = document.getElementById("roleTrack");
  const roleWindow = document.getElementById("roleWindow");
  let roleIdx = 0;
  const totalRoles = 4;

  function stepRoleWord() {
    if (!roleTrack) return;
    roleIdx = (roleIdx + 1) % totalRoles;
    roleTrack.style.transform = `translateY(-${roleIdx * 1.12}em)`;
  }

  let roleTimer = setInterval(stepRoleWord, 2800);
  if (roleWindow) {
    roleWindow.addEventListener("click", () => {
      clearInterval(roleTimer);
      playSoftTick(520);
      stepRoleWord();
      roleTimer = setInterval(stepRoleWord, 2800);
    });
  }

  /* --------------------------------------------------------------------------
     6. Interactive Evidence Bars (Section 02)
     -------------------------------------------------------------------------- */
  const validityNotes = [
    "<strong>작업 샘플 평가 (r = 0.54, 2022 재분석 약 0.33)</strong> — 실제 업무와 똑같은 데이터와 제약 조건을 건네고 처리 과정을 볼 때, 입사 후 직무 성과를 비교적 정확하게 예측합니다. IGNO의 5단계 모의근무가 서 있는 과학적 토대입니다.",
    "<strong>구조화 면접 (r = 0.51)</strong> — 사전에 설계한 평가 루브릭으로 질문하면 예측력이 높아지지만, 면접장 안에서 실제 데이터 처리 능력까지 검증하기에는 물리적 한계가 따릅니다.",
    "<strong>비구조화 면접 (r = 0.38)</strong> — 자유로운 질의응답은 면접관의 주관이 개입하기 쉽고, 말을 유려하게 하는 지원자와 실제로 일을 잘 풀어내는 지원자를 구분하기 어렵습니다.",
    "<strong>교육 연수 · 학력 (r = 0.10)</strong> — 전공과 학점은 성실함의 단서일 뿐, 입사 후 돌발 상황에서 문제를 해결하는 실무 성과와의 상관관계는 작업 샘플 평가보다 크게 낮습니다."
  ];

  const vRows = document.querySelectorAll("#validityBars .v-row");
  const evidenceCallout = document.getElementById("evidenceCallout");

  vRows.forEach((row) => {
    row.addEventListener("click", () => {
      const idx = Number(row.getAttribute("data-v-idx"));
      vRows.forEach((r) => r.classList.toggle("is-selected", r === row));
      if (evidenceCallout && validityNotes[idx]) {
        evidenceCallout.innerHTML = validityNotes[idx];
      }
      playSoftTick(500);
    });
  });

  /* --------------------------------------------------------------------------
     7. Live Workstation Carousel & 5-Step Simulation (Section 03)
     -------------------------------------------------------------------------- */
  const wsMeta = [
    {
      tag: "STEP 01 · BRIEFING",
      title: "오전 9시 2분, 팀장의 메일로 하루가 열립니다.",
      desc: "교과서 문제지처럼 친절하게 정리된 과제는 현장에 없습니다. 제한 시간 20분, 흔들리는 수율, 깨진 CSV 파일 하나가 신입사원 책상 위에 놓입니다. 지원자가 무엇부터 열어보고 어떤 기준으로 판단하는지 이 순간부터 기록이 시작됩니다.",
      pill: "QUALITY · BRIEFING · 20 MIN LIMIT"
    },
    {
      tag: "STEP 02 · DATA CLEANING",
      title: "깨진 센서 로그에서 결측치와 스파이크를 골라냅니다.",
      desc: "실제 공정 데이터에는 통신 누락으로 비어 버린 NULL 값과 순간적으로 999.4V까지 치솟는 노이즈가 섞여 있습니다. 어떤 값을 중앙값으로 보간하고 어떤 값을 제거할지 직접 판단하며 수율이 회복되는 과정을 눈으로 확인합니다.",
      pill: "DIRTY DATA · IMPUTATION · OUTLIER"
    },
    {
      tag: "STEP 03 · ADAPTIVE TWIST",
      title: "마감 직전, AI 팀장이 목표 기준을 97%로 바꿉니다.",
      desc: "현업에서 요구사항은 늘 움직입니다. 95% 기준을 막 넘긴 시점에 고객사 출하 기준이 97%로 상향됩니다. 그대로 제출할지, 2교대 열팽창 드리프트까지 짚어내 영점 보정안을 낼지 지원자의 대응이 그대로 로그에 남습니다.",
      pill: "AI TEAM LEAD · CRISIS RESPONSE"
    },
    {
      tag: "STEP 04 · APPROVAL REPORT",
      title: "분석 결과를 결재권자가 읽을 기안서로 정리합니다.",
      desc: "아무리 좋은 분석도 팀장이 의사결정할 수 없으면 현장에 반영되지 않습니다. 근본 원인과 재발 방지 체크리스트를 간결한 기안 양식으로 정리해 상신하는 단계까지 경험합니다.",
      pill: "ROOT CAUSE · ACTION PLAN · APPROVAL"
    },
    {
      tag: "STEP 05 · IGNIUM CERTIFICATE",
      title: "결재가 끝나면 과정 로그가 담긴 인증서가 발급됩니다.",
      desc: "단순히 '수료함' 한 줄이 적힌 증서가 아닙니다. 데이터 정제 정확도, 최종 달성 수율, 돌발 기준 대응 이력이 타임스탬프 로그와 함께 묶여 자기소개서와 면접의 확실한 근거가 됩니다.",
      pill: "IGNIUM · VERIFIED PROCESS LOG"
    }
  ];

  const TR = window.IGNO_TRACK || { start: async () => ({ ok: true }), log: async () => ({ ok: true }), newRun() {} };
  const LIMIT_SEC = 20 * 60;
  const STATE_KEY = "igno_ws_state_v1";
  const freshState = () => ({
    step: 1, maxStep: 1, started: false, startedAt: null,
    nullFixed: false, outlierFixed: false, fixOrder: [],
    twistChoice: null, twistFails: 0, reportFails: 0,
    root: "", plan: "", completed: false, completedAt: null, log: []
  });
  let wsState = freshState();
  try { const saved = JSON.parse(localStorage.getItem(STATE_KEY) || "null"); if (saved && TR.runId) wsState = Object.assign(freshState(), saved); } catch (e) {}
  const saveState = () => { try { localStorage.setItem(STATE_KEY, JSON.stringify(wsState)); } catch (e) {} };

  const $ = (id) => document.getElementById(id);
  const wsCounter = $("wsCounter");
  const wsPrevBtn = $("wsPrevBtn");
  const wsNextBtn = $("wsNextBtn");
  const wsDots = document.querySelectorAll("#wsDots .carousel-dot");
  const wsPanels = [1, 2, 3, 4, 5].map((n) => $(`wsPanel${n}`));
  const wsDossierTag = $("wsDossierTag");
  const wsDossierTitle = $("wsDossierTitle");
  const wsDossierDesc = $("wsDossierDesc");
  const wsOutcomePill = $("wsOutcomePill");
  const wsLogList = $("wsLogList");
  const wsStatusChip = $("wsStatusChip");
  const wsTimerEl = $("wsTimer");

  function renderTimer() {
    if (!wsTimerEl) return;
    let left = LIMIT_SEC;
    if (wsState.startedAt) {
      const end = wsState.completedAt || Date.now();
      left = LIMIT_SEC - Math.floor((end - wsState.startedAt) / 1000);
    }
    const neg = left < 0; const a = Math.abs(left);
    const m = String(Math.floor(a / 60)).padStart(2, "0");
    const s = String(a % 60).padStart(2, "0");
    wsTimerEl.textContent = neg ? `시간 초과 +${m}:${s}` : `남은 시간 ${m}:${s}`;
  }
  setInterval(renderTimer, 1000);
  renderTimer();

  function hhmmss(d) { return [d.getHours(), d.getMinutes(), d.getSeconds()].map((v) => String(v).padStart(2, "0")).join(":"); }
  function drawLog(t, text) {
    if (!wsLogList) return;
    const item = document.createElement("div");
    item.className = "ws-log-item";
    item.innerHTML = `<span class="ws-log-time">${t}</span><span class="ws-log-text"></span>`;
    item.querySelector(".ws-log-text").textContent = text;
    wsLogList.prepend(item);
  }
  function addWsLog(text) {
    const t = hhmmss(new Date());
    wsState.log.push([t, text]); saveState();
    drawLog(t, text);
  }

  function setWsChip(variant, label) {
    if (!wsStatusChip) return;
    wsStatusChip.className = `chip chip--${variant}`;
    wsStatusChip.textContent = label;
  }

  function updateNav() {
    if (wsPrevBtn) wsPrevBtn.disabled = wsState.step <= 1;
    if (wsNextBtn) wsNextBtn.disabled = wsState.step >= wsState.maxStep;
    wsDots.forEach((d) => {
      const n = Number(d.getAttribute("data-ws-step"));
      d.disabled = n > wsState.maxStep;
      d.style.opacity = n > wsState.maxStep ? "0.35" : "";
      d.style.cursor = n > wsState.maxStep ? "not-allowed" : "";
    });
  }

  // 화면 이동은 이미 도달한 단계 안에서만 허용 (건너뛰기 차단)
  function goToWsStep(stepNum) {
    wsState.step = Math.max(1, Math.min(wsState.maxStep, stepNum));
    if (wsCounter) wsCounter.textContent = `0${wsState.step} / 05`;
    wsPanels.forEach((p, idx) => { if (p) p.classList.toggle("is-active", idx + 1 === wsState.step); });
    wsDots.forEach((d) => d.classList.toggle("is-active", Number(d.getAttribute("data-ws-step")) === wsState.step));
    const m = wsMeta[wsState.step - 1];
    if (m) {
      if (wsDossierTag) wsDossierTag.textContent = m.tag;
      if (wsDossierTitle) wsDossierTitle.textContent = m.title;
      if (wsDossierDesc) wsDossierDesc.textContent = m.desc;
      if (wsOutcomePill) wsOutcomePill.textContent = m.pill;
    }
    updateNav();
    saveState();
  }
  function unlockStep(n) { wsState.maxStep = Math.max(wsState.maxStep, n); goToWsStep(n); }

  if (wsPrevBtn) wsPrevBtn.addEventListener("click", () => { playSoftTick(460); goToWsStep(wsState.step - 1); });
  if (wsNextBtn) wsNextBtn.addEventListener("click", () => { playSoftTick(520); goToWsStep(wsState.step + 1); });
  wsDots.forEach((dot) => {
    dot.addEventListener("click", () => {
      const n = Number(dot.getAttribute("data-ws-step"));
      if (n > wsState.maxStep) { showToast("아직 열리지 않은 단계", "현재 단계 과제를 끝내면 다음 단계가 열립니다."); return; }
      playSoftTick(500); goToWsStep(n);
    });
  });

  // 저장이 확인된 뒤에만 다음 단계로. 실패하면 입력을 그대로 두고 재시도.
  // 재시도해도 같은 이벤트 ID를 써서 서버에는 한 번만 저장된다.
  const pendingIds = {};
  async function commit(btn, key, calls, onSuccess) {
    if (btn && btn.dataset.saving === "1") return;
    const label = btn ? btn.innerHTML : "";
    if (btn) { btn.dataset.saving = "1"; btn.disabled = true; btn.textContent = "저장 중…"; }
    pendingIds[key] = pendingIds[key] || calls.map(() => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now() + Math.random())));
    let ok = true;
    for (let i = 0; i < calls.length; i++) {
      const r = await calls[i](pendingIds[key][i]);
      if (!r || r.ok !== true) { ok = false; break; }
    }
    if (btn) { btn.dataset.saving = ""; btn.innerHTML = label; btn.disabled = false; }
    if (!ok) {
      setWsChip("revise", "저장 실패");
      showToast("저장하지 못했습니다", "네트워크를 확인한 뒤 같은 버튼을 다시 눌러주세요. 입력한 내용은 그대로 남아 있습니다.");
      return false;
    }
    delete pendingIds[key];
    onSuccess();
    return true;
  }

  // ---- 화면 복원 ----
  const btnStartAnalysis = $("btnStartAnalysis");
  const btnFixNull = $("btnFixNull");
  const btnFixOutlier = $("btnFixOutlier");
  const btnToStep3 = $("btnToStep3");
  const cleanYieldVal = $("cleanYieldVal");
  const cleanErrorCount = $("cleanErrorCount");
  const cleanHint = $("cleanHint");
  const twistChoices = document.querySelectorAll("#twistChoices .ws-choice");
  const twistFeedback = $("twistFeedback");
  const btnToStep4 = $("btnToStep4");
  const reportForm = $("reportForm");
  const rootInput = $("inputRootCause");
  const planInput = $("inputActionPlan");

  function paintNull() {
    $("rowNull").className = wsState.nullFixed ? "is-fixed" : "is-anomaly";
    $("cellNullVal").textContent = wsState.nullFixed ? "5.01 V (보간)" : "NULL";
    $("cellNullStatus").innerHTML = wsState.nullFixed ? '<span class="chip chip--pass">정제 완료</span>' : '<span class="chip chip--revise">결측치</span>';
    btnFixNull.disabled = wsState.nullFixed;
    btnFixNull.textContent = wsState.nullFixed ? "처리됨" : "중앙값 5.01V 보간";
  }
  function paintOutlier() {
    $("rowOutlier").className = wsState.outlierFixed ? "is-fixed" : "is-anomaly";
    $("cellOutlierVal").textContent = wsState.outlierFixed ? "제외됨" : "999.40 V";
    $("cellOutlierStatus").innerHTML = wsState.outlierFixed ? '<span class="chip chip--pass">정제 완료</span>' : '<span class="chip chip--revise">이상치</span>';
    btnFixOutlier.disabled = wsState.outlierFixed;
    btnFixOutlier.textContent = wsState.outlierFixed ? "처리됨" : "전압 스파이크 제거";
  }
  function refreshCleaningKPI(silent) {
    const fixed = (wsState.nullFixed ? 1 : 0) + (wsState.outlierFixed ? 1 : 0);
    if (cleanErrorCount) cleanErrorCount.textContent = `${2 - fixed}건`;
    if (cleanYieldVal) cleanYieldVal.textContent = ["84.2%", "90.4%", "96.2%"][fixed];
    if (btnToStep3) btnToStep3.disabled = fixed < 2;
    if (cleanHint) cleanHint.textContent = fixed === 2
      ? "목표 기준 95.0%를 넘어 96.2%에 도달했습니다. 1차 정제를 확정해 주세요."
      : "결측치와 스파이크 2건을 모두 손보면 수율이 96.2%로 회복됩니다.";
    if (fixed === 2 && !silent) showToast("1차 정제 완료", "수율이 96.2%로 회복되었습니다. 정제를 확정해 주세요.");
  }
  function paintTwist() {
    twistChoices.forEach((c) => c.classList.toggle("is-selected", c.getAttribute("data-choice") === wsState.twistChoice));
    const ok = wsState.twistChoice && wsState.twistChoice !== "ignore";
    if (btnToStep4) btnToStep4.disabled = !ok;
    if (!twistFeedback) return;
    if (!wsState.twistChoice) { twistFeedback.textContent = "상향된 97.0% 기준을 넘길 대응 전략을 선택해 보세요."; twistFeedback.style.color = ""; }
    else if (!ok) { twistFeedback.textContent = "수정 요청 — 96.2%는 상향된 97.0% 기준에 못 미칩니다. 2교대 드리프트 보정안을 검토해 주세요."; twistFeedback.style.color = "var(--revise-dark)"; }
    else { twistFeedback.textContent = "적합한 대응입니다 — 2교대 센서 영점 보정으로 예상 수율 97.6%를 달성했습니다."; twistFeedback.style.color = "var(--pass-dark)"; }
  }
  function fmtDur(ms) { const s = Math.max(0, Math.round(ms / 1000)); return `${Math.floor(s / 60)}분 ${String(s % 60).padStart(2, "0")}초`; }
  function paintResult() {
    const set = (id, v) => { const el = $(id); if (el) el.textContent = v; };
    const order = wsState.fixOrder.join(" → ") || "-";
    set("resOrder", order);
    set("resTwist", wsState.twistFails > 0 ? `재검토 ${wsState.twistFails}회 후 통과` : "첫 선택에 통과");
    set("resTime", wsState.startedAt && wsState.completedAt ? fmtDur(wsState.completedAt - wsState.startedAt) : "-");
    set("resReport", wsState.reportFails > 0 ? `보완 ${wsState.reportFails}회 후 상신` : "1회 상신");
    const over = wsState.startedAt && wsState.completedAt && (wsState.completedAt - wsState.startedAt) > LIMIT_SEC * 1000;
    set("resSummary", `처리 순서 ${order}. 기준이 97%로 바뀐 뒤 ${wsState.twistFails > 0 ? "기존안을 먼저 냈다가 재검토를 받고 2교대 영점 보정으로 전환했습니다" : "바로 2교대 영점 보정을 선택했습니다"}. ${over ? "제한 시간 20분을 넘겨 완료했습니다." : "제한 시간 안에 완료했습니다."}`);
  }
  function restoreUI() {
    if (wsLogList && wsState.log.length) wsState.log.forEach(([t, text]) => drawLog(t, text));
    paintNull(); paintOutlier(); refreshCleaningKPI(true); paintTwist();
    if (rootInput) rootInput.value = wsState.root;
    if (planInput) planInput.value = wsState.plan;
    if (wsState.completed) { paintResult(); setWsChip("pass", "승인 완료"); }
    else if (wsState.started) setWsChip("pending", "이어서 진행");
    goToWsStep(wsState.step);
  }
  restoreUI();
  if (wsState.started && !wsState.completed) {
    TR.log(wsState.step, "resume", { result: "info", payload: { max_step: wsState.maxStep } });
    showToast("이어서 진행합니다", "이전에 하던 단계부터 계속할 수 있습니다.");
  }

  // Step 1 -> 2 (시도 시작 + 1단계 완료)
  if (btnStartAnalysis) {
    btnStartAnalysis.addEventListener("click", () => {
      if (wsState.maxStep >= 2) { goToWsStep(2); return; }
      playSoftTick(560);
      commit(btnStartAnalysis, "s1", [
        (id) => TR.start(id),
        (id) => TR.log(1, "brief_confirm", { complete: 1, eventId: id })
      ], () => {
        if (!wsState.started) { wsState.started = true; wsState.startedAt = Date.now(); }
        addWsLog("A라인_센서로그.csv 열람 · 결측치·이상치 정제 착수");
        setWsChip("pending", "정제 진행 중");
        unlockStep(2);
        showToast("데이터 정제 시작", "결측치 1건과 999.4V 스파이크 1건을 처리해 수율을 회복해 보세요.");
      });
    });
  }

  // Step 2: 정제 (단계 안 행동은 즉시 반영, 기록은 뒤에서)
  if (btnFixNull) {
    btnFixNull.addEventListener("click", () => {
      if (wsState.nullFixed) return;
      wsState.nullFixed = true; wsState.fixOrder.push("결측치 보간");
      playSoftTick(580); paintNull();
      addWsLog("LOG-1042 결측치(NULL)를 중앙값 5.01V로 보간");
      TR.log(2, "fix_null", { payload: { method: "median_impute", order: wsState.fixOrder.length } });
      refreshCleaningKPI();
    });
  }
  if (btnFixOutlier) {
    btnFixOutlier.addEventListener("click", () => {
      if (wsState.outlierFixed) return;
      wsState.outlierFixed = true; wsState.fixOrder.push("이상치 제거");
      playSoftTick(600); paintOutlier();
      addWsLog("LOG-1044 전압 스파이크(999.40V) 이상치 제거");
      TR.log(2, "fix_outlier", { payload: { method: "remove", order: wsState.fixOrder.length } });
      refreshCleaningKPI();
    });
  }
  if (btnToStep3) {
    btnToStep3.addEventListener("click", () => {
      if (wsState.maxStep >= 3) { goToWsStep(3); return; }
      playSoftTick(540);
      commit(btnToStep3, "s2", [(id) => TR.log(2, "cleaning_confirm", { complete: 2, eventId: id, payload: { yield: 96.2, order: wsState.fixOrder } })], () => {
        addWsLog("1차 정제 확정(96.2%) · AI 팀장 기준 상향(97.0%) 지시 수신");
        setWsChip("revise", "기준 상향 대응");
        unlockStep(3);
        showToast("AI 팀장 돌발 메시지", "출하 기준이 97.0%로 올라갔습니다. 2교대 드리프트 대응안을 선택해 주세요.");
      });
    });
  }

  // Step 3: 돌발 대응
  twistChoices.forEach((card) => {
    card.addEventListener("click", () => {
      if (wsState.maxStep >= 4) return; // 확정 후에는 바꾸지 않음
      const choice = card.getAttribute("data-choice");
      if (choice === wsState.twistChoice) return;
      wsState.twistChoice = choice;
      if (choice === "ignore") {
        wsState.twistFails += 1;
        playSoftTick(360); setWsChip("revise", "수정 요청");
        addWsLog("Option A 선택 — 97.0% 기준 미달로 AI 팀장 재검토 요청");
        TR.log(3, "twist_choice", { result: "fail", reason: "below_target_97", payload: { choice } });
      } else {
        playSoftTick(640); setWsChip("pass", "기준 충족");
        addWsLog("Option B 선택 — 2교대 영점 보정 적용(예상 수율 97.6%)");
        TR.log(3, "twist_choice", { payload: { choice, yield: 97.6, prior_fails: wsState.twistFails } });
      }
      paintTwist(); saveState();
    });
  });
  if (btnToStep4) {
    btnToStep4.addEventListener("click", () => {
      if (wsState.maxStep >= 4) { goToWsStep(4); return; }
      playSoftTick(540);
      commit(btnToStep4, "s3", [(id) => TR.log(3, "twist_confirm", { complete: 3, eventId: id, payload: { choice: wsState.twistChoice, prior_fails: wsState.twistFails } })], () => {
        addWsLog("결재 보고서 기안 단계 진입");
        setWsChip("pending", "기안 작성 중");
        unlockStep(4);
      });
    });
  }

  // Step 4: 보고서 (원문은 이 브라우저에만 저장, 서버에는 글자 수만)
  [rootInput, planInput].forEach((el) => el && el.addEventListener("input", () => {
    wsState.root = rootInput.value; wsState.plan = planInput.value; saveState();
  }));
  if (reportForm) {
    reportForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (wsState.completed) { goToWsStep(5); return; }
      const fieldRoot = $("fieldRootCause");
      const fieldPlan = $("fieldActionPlan");
      const r = rootInput.value.trim(); const p = planInput.value.trim();
      fieldRoot.classList.toggle("is-error", !r);
      fieldPlan.classList.toggle("is-error", !p);
      if (!r || !p) {
        wsState.reportFails += 1; saveState();
        TR.log(4, "report_submit", { result: "fail", reason: !r && !p ? "empty_both" : (!r ? "empty_root_cause" : "empty_action_plan") });
        playSoftTick(340);
        showToast("입력 확인 필요", "근본 원인 요약과 재발 방지 개선안을 모두 채워주세요.");
        return;
      }
      const submitBtn = reportForm.querySelector('button[type="submit"]');
      const doneAt = Date.now();
      commit(submitBtn, "s4", [
        (id) => TR.log(4, "report_submit", { complete: 4, eventId: id, payload: { root_len: r.length, plan_len: p.length, prior_fails: wsState.reportFails } }),
        (id) => TR.log(5, "result_card_view", { complete: 5, eventId: id, payload: {
          fix_order: wsState.fixOrder, twist_fails: wsState.twistFails, report_fails: wsState.reportFails,
          duration_sec: wsState.startedAt ? Math.round((doneAt - wsState.startedAt) / 1000) : null } })
      ], () => {
        wsState.completed = true; wsState.completedAt = doneAt;
        playSoftTick(680, 0.06);
        addWsLog("보고서 결재 상신 · AI 팀장 승인 및 IGNIUM 인증서 발급");
        setWsChip("pass", "승인 완료");
        paintResult();
        unlockStep(5);
        showToast("IGNIUM 인증서 발급", "A전자 품질팀 첫 출근의 전 과정을 완주했습니다.");
      });
    });
  }

  // Step 5: 완주 설문 (연락처는 인터뷰 동의 시에만, feedback 테이블에만 저장)
  const feedbackForm = $("feedbackForm");
  function paintFeedback() {
    if (!feedbackForm) return;
    const done = !!wsState.feedbackDone;
    feedbackForm.querySelectorAll("input, button").forEach((el) => { el.disabled = done; });
    const d = $("feedbackDone"); if (d) d.hidden = !done;
  }
  paintFeedback();
  if (feedbackForm) {
    feedbackForm.addEventListener("submit", (e) => {
      e.preventDefault();
      if (wsState.feedbackDone) return;
      const fd = new FormData(feedbackForm);
      const use = fd.get("use");
      if (!use) { showToast("한 가지만 답해 주세요", "첫 질문(자소서·면접 활용 의향)은 꼭 골라 주세요."); return; }
      const interviewOk = fd.get("interview_ok") === "on";
      const answers = {
        use, difficulty: fd.get("difficulty") || null, confusing: fd.get("confusing") || null,
        grade: fd.get("grade") || null, major: fd.get("major") || null,
        comment: (fd.get("comment") || "").toString().slice(0, 200) || null,
        interview_ok: interviewOk,
        contact: interviewOk ? ((fd.get("contact") || "").toString().slice(0, 80) || null) : null
      };
      wsState.feedbackId = wsState.feedbackId || (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()));
      saveState();
      commit($("btnFeedback"), "fb", [
        () => TR.feedback(wsState.feedbackId, answers),
        (id) => TR.log(5, "feedback_submit", { eventId: id, payload: { use, difficulty: answers.difficulty, confusing: answers.confusing, interview_ok: interviewOk } })
      ], () => {
        wsState.feedbackDone = true; saveState(); paintFeedback(); setWsChip("pass", "승인 완료");
        showToast("설문 저장 완료", "응답 감사합니다.");
      });
    });
  }

  // Step 5: 새 시도
  const btnResetDemo = $("btnResetDemo");
  if (btnResetDemo) {
    btnResetDemo.addEventListener("click", () => {
      playSoftTick(480);
      TR.log(5, "restart", { result: "info" });
      TR.newRun();
      wsState = freshState();
      localStorage.removeItem(STATE_KEY);
      if (wsLogList) wsLogList.innerHTML = `
        <div class="ws-log-item">
          <span class="ws-log-time">09:02:00</span>
          <span class="ws-log-text">A전자 그룹웨어 출근 · 김성민 팀장 긴급 메일 수신</span>
        </div>`;
      restoreUI();
      if (feedbackForm) feedbackForm.reset();
      paintFeedback();
      setWsChip("pending", "검토 대기");
      showToast("새로 시작", "오전 9시 2분 첫 메일부터 다시 체험할 수 있습니다.");
    });
  }
  // 체험 섹션 바로가기: #demo 로 들어오면 체험 화면을 즉시 보이게 하고 그 위치로 이동
  function jumpToDemo(smooth) {
    const demo = document.getElementById("demo");
    if (!demo) return;
    demo.querySelectorAll(".reveal").forEach((el) => el.classList.add("is-visible"));
    const target = demo.querySelector(".workstation-grid") || demo;
    target.scrollIntoView({ behavior: smooth ? "smooth" : "auto", block: "start" });
  }
  if (location.hash === "#demo" || wsState.started) {
    if (location.hash === "#demo" || !wsState.completed) setTimeout(() => jumpToDemo(false), 400);
  }
  const enterHeroBtn = document.getElementById("enterHeroBtn");
  if (enterHeroBtn) enterHeroBtn.addEventListener("click", (e) => { e.preventDefault(); jumpToDemo(true); });

  /* --------------------------------------------------------------------------
     8. Working Principles Accordion (Section 04)
     -------------------------------------------------------------------------- */
  const accordionItems = document.querySelectorAll("#principlesAccordion .value-item");
  accordionItems.forEach((item) => {
    const btn = item.querySelector(".value-row");
    const icon = item.querySelector(".value-toggle");
    if (!btn) return;
    btn.addEventListener("click", () => {
      const wasActive = item.classList.contains("active");
      accordionItems.forEach((other) => {
        other.classList.remove("active");
        const ob = other.querySelector(".value-row");
        const oi = other.querySelector(".value-toggle");
        if (ob) ob.setAttribute("aria-expanded", "false");
        if (oi) oi.textContent = "+";
      });
      if (!wasActive) {
        item.classList.add("active");
        btn.setAttribute("aria-expanded", "true");
        if (icon) icon.textContent = "−";
      }
      playSoftTick(500);
    });
  });

  /* --------------------------------------------------------------------------
     9. Universities & Roadmap Story Carousel (Section 05)
     -------------------------------------------------------------------------- */
  const storyTrack = document.getElementById("storyTrack");
  const storySlides = document.querySelectorAll("#storyTrack .story-slide");
  const storyCounter = document.getElementById("storyCounter");
  const storyPrevBtn = document.getElementById("storyPrevBtn");
  const storyNextBtn = document.getElementById("storyNextBtn");
  const storyDots = document.querySelectorAll("#storyDots .carousel-dot");
  let storyIdx = 0;

  function goToStorySlide(index) {
    if (!storyTrack || !storySlides.length) return;
    storyIdx = (index + storySlides.length) % storySlides.length;
    storyTrack.style.transform = `translateX(-${storyIdx * 100}%)`;
    if (storyCounter) storyCounter.textContent = `0${storyIdx + 1} / 0${storySlides.length}`;
    storySlides.forEach((s, i) => s.classList.toggle("is-active", i === storyIdx));
    storyDots.forEach((d, i) => d.classList.toggle("is-active", i === storyIdx));
  }

  if (storyPrevBtn) storyPrevBtn.addEventListener("click", () => { playSoftTick(460); goToStorySlide(storyIdx - 1); });
  if (storyNextBtn) storyNextBtn.addEventListener("click", () => { playSoftTick(520); goToStorySlide(storyIdx + 1); });
  storyDots.forEach((dot) => {
    dot.addEventListener("click", () => {
      playSoftTick(500);
      goToStorySlide(Number(dot.getAttribute("data-story-idx")));
    });
  });

  /* --------------------------------------------------------------------------
     10. Editorial Pilot Inquiry Form (Section 06)
     -------------------------------------------------------------------------- */
  let selectedPlan = "무료 파일럿 (30~50명)";
  const planPills = document.querySelectorAll("#pilotPlanPills .plan-pill-btn");
  const pilotForm = document.getElementById("pilotForm");
  const pilotOrg = document.getElementById("pilotOrg");
  const pilotEmail = document.getElementById("pilotEmail");
  const pilotSubmitBtn = document.getElementById("pilotSubmitBtn");
  const pilotFeedback = document.getElementById("pilotFeedback");

  planPills.forEach((pill) => {
    pill.addEventListener("click", () => {
      selectedPlan = pill.getAttribute("data-plan") || selectedPlan;
      planPills.forEach((p) => p.classList.toggle("is-active", p === pill));
      playSoftTick(520);
    });
  });

  if (pilotForm) {
    pilotForm.addEventListener("submit", (e) => {
      e.preventDefault();
      const org = pilotOrg.value.trim();
      const email = pilotEmail.value.trim();
      const validEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email);

      if (!org || !validEmail) {
        playSoftTick(350);
        if (pilotFeedback) {
          pilotFeedback.textContent = "소속 기관명과 올바른 이메일 주소를 함께 적어주시면 바로 안내 자료를 보내드립니다.";
          pilotFeedback.style.color = "var(--revise-dark)";
        }
        return;
      }

      playSoftTick(660, 0.06);
      if (pilotSubmitBtn) pilotSubmitBtn.textContent = "안내 요청 완료";
      if (pilotFeedback) {
        pilotFeedback.textContent = `${org} (${selectedPlan}) 담당자 메일(${email})로 48시간 안에 데모 계정과 파일럿 운영 가이드를 보내드리겠습니다.`;
        pilotFeedback.style.color = "var(--pass-dark)";
      }
      showToast("파일럿 안내 요청 완료", `${org} 담당자 메일로 운영 가이드를 준비해 발송하겠습니다.`);
      pilotOrg.value = "";
      pilotEmail.value = "";
    });
  }
})();
