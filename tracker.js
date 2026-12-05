/* IGNO 행동 기록 (해커톤 MVP). 이름·연락처·보고서 원문은 보내지 않는다. */
(function () {
  const cfg = window.IGNO_CONFIG || {};
  const enabled = cfg.supabaseUrl && !cfg.supabaseUrl.startsWith("__");
  const LS = window.localStorage;
  const uuid = () => (crypto.randomUUID ? crypto.randomUUID() :
    "10000000-1000-4000-8000-100000000000".replace(/[018]/g, c => (c ^ crypto.getRandomValues(new Uint8Array(1))[0] & 15 >> c / 4).toString(16)));

  const params = new URLSearchParams(location.search);
  if (params.get("ch")) LS.setItem("igno_ch", params.get("ch").slice(0, 40));
  if (params.get("test") === "1") LS.setItem("igno_test", "1");
  if (params.get("test") === "0") LS.removeItem("igno_test");

  let pid = LS.getItem("igno_pid");
  if (!pid) { pid = uuid(); LS.setItem("igno_pid", pid); }
  const channel = LS.getItem("igno_ch") || "direct";
  const isTest = LS.getItem("igno_test") === "1";

  async function rpc(fn, body, tries = 3) {
    if (!enabled) { console.info("[igno] tracking off", fn, body); return { ok: false, offline: true }; }
    if (navigator.onLine === false) return { ok: false, offline: true };
    for (let i = 0; i < tries; i++) {
      try {
        const res = await fetch(`${cfg.supabaseUrl}/rest/v1/rpc/${fn}`, {
          method: "POST",
          headers: { "Content-Type": "application/json", apikey: cfg.supabaseAnonKey, Authorization: `Bearer ${cfg.supabaseAnonKey}` },
          body: JSON.stringify(body), keepalive: true
        });
        if (res.ok) return await res.json();
        console.warn("[igno] rpc error", fn, res.status, await res.text());
      } catch (e) { console.warn("[igno] network", fn, e); }
      await new Promise(r => setTimeout(r, 600 * (i + 1)));
    }
    return { ok: false };
  }

  const T = {
    participantId: pid, channel, isTest,
    get runId() { return LS.getItem("igno_run"); },
    visit() {
      if (sessionStorage.getItem("igno_visited")) return;
      sessionStorage.setItem("igno_visited", "1");
      return rpc("igno_log_visit", { p_event_id: uuid(), p_participant_id: pid, p_channel: channel, p_action: "landing_view",
        p_payload: { test: isTest, path: location.pathname } });
    },
    async start(eventId) {
      let run = LS.getItem("igno_run");
      if (!run) { run = uuid(); LS.setItem("igno_run", run); }
      return rpc("igno_start_run", { p_run_id: run, p_event_id: eventId || uuid(), p_participant_id: pid, p_channel: channel,
        p_scenario_version: cfg.scenarioVersion || "v1", p_is_test: isTest, p_user_agent: navigator.userAgent });
    },
    log(step, action, opts = {}) {
      const run = LS.getItem("igno_run");
      if (!run) return Promise.resolve({ ok: false, error: "no_run" });
      return rpc("igno_log_event", { p_event_id: opts.eventId || uuid(), p_run_id: run, p_step: step, p_action: action,
        p_result: opts.result || "success", p_reason_code: opts.reason || null, p_payload: opts.payload || {},
        p_complete_step: opts.complete || null });
    },
    feedback(feedbackId, answers) {
      const run = LS.getItem("igno_run");
      return rpc("igno_submit_feedback", { p_feedback_id: feedbackId, p_run_id: run, p_answers: answers });
    },
    newRun() { LS.removeItem("igno_run"); }
  };
  window.IGNO_TRACK = T;
  T.visit();
})();
