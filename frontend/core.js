/* Shared request, session timeout, and UI helpers */

(function (global) {
  "use strict";

  const PROD_ORIGIN = "https://verma-enterprises.onrender.com";
  let API_BASE = `${PROD_ORIGIN}/api`;
  let _detectedOrigin = null;

  async function detectBackendOrigin() {
    if (_detectedOrigin) return _detectedOrigin;
    const host = (global.location?.hostname || "").toLowerCase();
    const isLocalHost = host === "127.0.0.1" || host === "localhost";
    if (!isLocalHost) {
      _detectedOrigin = PROD_ORIGIN;
      return _detectedOrigin;
    }

    const candidates = ["http://127.0.0.1:5000", "http://localhost:5000"];
    const probes = candidates.map(origin => {
      const ctrl = new AbortController();
      const tid = setTimeout(() => ctrl.abort(), 350);
      return fetch(`${origin}/api/health`, { signal: ctrl.signal })
        .then(res => {
          clearTimeout(tid);
          if (res.ok) return origin;
          throw new Error("unhealthy");
        })
        .catch(err => {
          clearTimeout(tid);
          throw err;
        });
    });

    try {
      const winner = await Promise.any(probes);
      _detectedOrigin = winner;
      API_BASE = `${winner}/api`;
      return _detectedOrigin;
    } catch {
      _detectedOrigin = PROD_ORIGIN;
      return _detectedOrigin;
    }
  }

  /* ── 1. IN-FLIGHT DEDUP, CANCELLATION & MEMORY CACHE */
  const inFlightGets  = new Map(); // url -> Promise
  const responseCache = new Map(); // url -> { data, expiresAt }
  const abortControllers = new Map(); // abortKey -> AbortController
  const activeLocks   = new Set(); // actionKey

  function invalidateCache(urlPrefix = "") {
    if (!urlPrefix) { responseCache.clear(); return; }
    for (const k of responseCache.keys()) {
      if (k.includes(urlPrefix)) responseCache.delete(k);
    }
  }

  /**
   * Deduplicated fetch for idempotent GET requests (or controlled mutations).
   * - Concurrent identical GETs share 1 network request.
   * - Optional ttlMs caches parsed JSON briefly in memory.
   * - Optional abortKey cancels any stale in-flight call for the same key.
   */
  async function fetchDeduped(url, options = {}) {
    const {
      method = "GET",
      headers = {},
      ttlMs = 0,
      abortKey = null,
      rawResponse = false
    } = options;

    const upperMethod = method.toUpperCase();
    const cacheKey = `${upperMethod}:${url}`;

    if (upperMethod === "GET" && ttlMs > 0) {
      const cached = responseCache.get(cacheKey);
      if (cached && cached.expiresAt > Date.now()) {
        return typeof structuredClone === "function"
          ? structuredClone(cached.data)
          : JSON.parse(JSON.stringify(cached.data));
      }
    }

    if (upperMethod === "GET" && !abortKey && inFlightGets.has(cacheKey)) {
      return inFlightGets.get(cacheKey);
    }

    let signal = options.signal;
    if (abortKey) {
      const prev = abortControllers.get(abortKey);
      if (prev) prev.abort();
      const ctrl = new AbortController();
      abortControllers.set(abortKey, ctrl);
      signal = ctrl.signal;
    }

    const reqPromise = (async () => {
      try {
        const res = await fetch(url, { method: upperMethod, headers, signal });
        if (rawResponse) return res;

        const text = await res.text();
        let parsed;
        try { parsed = text ? JSON.parse(text) : {}; }
        catch { throw new Error("Invalid server response"); }

        if (!res.ok && parsed && typeof parsed === "object" && parsed.success === undefined) {
          parsed.httpStatus = res.status;
        }

        if (upperMethod === "GET" && ttlMs > 0 && res.ok) {
          responseCache.set(cacheKey, {
            data: parsed,
            expiresAt: Date.now() + ttlMs
          });
        }
        return parsed;
      } finally {
        if (upperMethod === "GET") inFlightGets.delete(cacheKey);
        if (abortKey) abortControllers.delete(abortKey);
      }
    })();

    if (upperMethod === "GET" && !abortKey) {
      inFlightGets.set(cacheKey, reqPromise);
    }

    return reqPromise;
  }

  /**
   * Prevents duplicate mutation calls (e.g. double-clicking Submit / Complete / Send OTP).
   */
  async function runExclusive(lockKey, asyncFn) {
    if (activeLocks.has(lockKey)) return { skipped: true };
    activeLocks.add(lockKey);
    try {
      return await asyncFn();
    } finally {
      activeLocks.delete(lockKey);
    }
  }

  function isLocked(lockKey) {
    return activeLocks.has(lockKey);
  }

  /* ── 2. DEBOUNCE HELPER */
  function debounce(fn, wait = 260) {
    let timer = null;
    function debounced(...args) {
      clearTimeout(timer);
      timer = setTimeout(() => fn.apply(this, args), wait);
    }
    debounced.cancel = () => clearTimeout(timer);
    return debounced;
  }

  /* ── 3. IMAGE WEBP / AVIF OPTIMIZER */
  function optimizeImageUrl(url, width = 0) {
    if (!url || typeof url !== "string") return "";
    // Inject Cloudinary f_auto,q_auto (delivers AVIF/WebP automatically)
    if (url.includes("res.cloudinary.com") && url.includes("/image/upload/") && !url.includes("/f_auto")) {
      const transform = width > 0 ? `f_auto,q_auto,w_${width},c_limit/` : "f_auto,q_auto/";
      return url.replace("/image/upload/", `/image/upload/${transform}`);
    }
    return url;
  }

  /* ── 4. UNIFIED SLOW-TASK QUEUE (CLIENT WORKERS + BACKEND /api/jobs) */
  class TaskQueueManager {
    constructor() {
      this.jobs = [];
      this.pendingLocal = [];
      this.runningLocal = false;
      this.panelEl = null;
      this.minimized = false;
    }

    /** Enqueue a heavy local browser task (e.g., PDF compression, HEIC conversion) */
    enqueueLocal({ title, meta = "", run }) {
      const id = "lq_" + Date.now() + "_" + Math.random().toString(36).slice(2, 6);
      const job = {
        id,
        kind: "local",
        title,
        meta,
        status: "queued",
        progress: 0,
        error: "",
        cancelled: false,
        run
      };
      this.jobs.unshift(job);
      if (this.jobs.length > 8) this.jobs.pop();
      this.pendingLocal.push(job);
      this.render();

      return new Promise((resolve, reject) => {
        job._resolve = resolve;
        job._reject  = reject;
        this._drainLocal();
      });
    }

    async _drainLocal() {
      if (this.runningLocal) return;
      this.runningLocal = true;

      while (this.pendingLocal.length > 0) {
        const job = this.pendingLocal.shift();
        if (job.cancelled) {
          job.status = "cancelled";
          this.render();
          job._reject(new Error("Task cancelled"));
          continue;
        }

        job.status = "processing";
        job.progress = 10;
        this.render();

        const setProgress = (pct, meta) => {
          job.progress = Math.max(0, Math.min(99, Math.round(pct)));
          if (meta !== undefined) job.meta = meta;
          this.render();
        };
        const isCancelled = () => job.cancelled;

        try {
          const result = await job.run({ setProgress, isCancelled });
          job.status = job.cancelled ? "cancelled" : "completed";
          job.progress = job.cancelled ? job.progress : 100;
          this.render();
          if (job.cancelled) job._reject(new Error("Task cancelled"));
          else job._resolve(result);
        } catch (err) {
          job.status = job.cancelled ? "cancelled" : "failed";
          job.error = err?.message || "Processing failed";
          this.render();
          job._reject(err);
        }
      }

      this.runningLocal = false;
    }

    cancelJob(id) {
      const job = this.jobs.find(j => j.id === id);
      if (!job) return;
      job.cancelled = true;
      if (job.status === "queued") {
        job.status = "cancelled";
        this.pendingLocal = this.pendingLocal.filter(j => j.id !== id);
        job._reject?.(new Error("Task cancelled"));
      }
      this.render();
    }

    /**
     * Track & auto-download a slow backend job queued via /api/jobs/:id
     */
    async trackBackendJob({ jobId, title, token, autoDownload = true, apiBase = API_BASE }) {
      const job = {
        id: jobId,
        kind: "backend",
        title,
        meta: "Queued on server...",
        status: "queued",
        progress: 15,
        error: "",
        cancelled: false
      };
      this.jobs.unshift(job);
      if (this.jobs.length > 8) this.jobs.pop();
      this.render();

      const maxPolls = 45;
      for (let i = 0; i < maxPolls; i++) {
        if (job.cancelled) return null;
        await new Promise(r => setTimeout(r, 850));

        const res = await fetch(`${apiBase}/jobs/${jobId}`, {
          headers: { Authorization: token }
        });
        if (!res.ok) throw new Error("Failed to check background job");
        const data = await res.json();
        const remote = data.job;
        if (!remote) break;

        job.status = remote.status;
        job.progress = remote.progress ?? (remote.status === "completed" ? 100 : 50);
        if (remote.status === "processing") job.meta = "Processing...";

        if (remote.status === "completed") {
          job.progress = 100;
          job.meta = remote.resultMeta?.filename || "Ready";
          this.render();

          if (autoDownload && remote.downloadReady) {
            const dlRes = await fetch(`${apiBase}/jobs/${jobId}/download`, {
              headers: { Authorization: token }
            });
            if (dlRes.ok) {
              const blob = await dlRes.blob();
              const dlUrl = URL.createObjectURL(blob);
              const a = document.createElement("a");
              a.href = dlUrl;
              a.download = remote.resultMeta?.filename || `verma-download-${jobId}`;
              document.body.appendChild(a);
              a.click();
              a.remove();
              setTimeout(() => URL.revokeObjectURL(dlUrl), 2000);
            }
          }
          return remote;
        }

        if (remote.status === "failed") {
          job.error = remote.error || "Background job failed";
          this.render();
          throw new Error(job.error);
        }

        this.render();
      }
      throw new Error("Background job timed out");
    }

    clearCompleted() {
      this.jobs = this.jobs.filter(j => j.status === "queued" || j.status === "processing");
      this.render();
    }

    render() {
      if (!this.jobs.length) {
        if (this.panelEl) {
          this.panelEl.remove();
          this.panelEl = null;
        }
        return;
      }

      if (!this.panelEl) {
        this.panelEl = document.createElement("aside");
        this.panelEl.id = "veQueueWidget";
        this.panelEl.className = "ve-queue-widget";
        document.body.appendChild(this.panelEl);
      }

      const activeCount = this.jobs.filter(j => j.status === "queued" || j.status === "processing").length;

      this.panelEl.innerHTML = `
        <div class="ve-q-header" onclick="window.VETaskQueue.toggleMinimize()">
          <div class="ve-q-title">
            <span class="ve-q-dot ${activeCount ? "active" : ""}"></span>
            <span>Tasks</span>
            <span class="ve-q-count">${activeCount ? `${activeCount} running` : "Done"}</span>
          </div>
          <div class="ve-q-actions" onclick="event.stopPropagation()">
            ${activeCount === 0 ? `<button type="button" class="ve-q-clear" onclick="window.VETaskQueue.clearCompleted()">Clear</button>` : ""}
            <button type="button" class="ve-q-min" aria-label="Toggle queue panel">${this.minimized ? "▲" : "▼"}</button>
          </div>
        </div>
        ${this.minimized ? "" : `
          <div class="ve-q-list">
            ${this.jobs.slice(0, 4).map(j => `
              <div class="ve-q-item ve-q-${j.status}">
                <div class="ve-q-row">
                  <span class="ve-q-name">${this._esc(j.title)}</span>
                  <span class="ve-q-pct">${j.status === "completed" ? "Done" : j.status === "failed" ? "Failed" : j.status === "cancelled" ? "Cancelled" : `${j.progress}%`}</span>
                </div>
                <div class="ve-q-bar"><div class="ve-q-fill" style="width:${j.progress}%"></div></div>
                <div class="ve-q-sub">
                  <span>${this._esc(j.error || j.meta || j.status)}</span>
                  ${(j.kind === "local" && (j.status === "queued" || j.status === "processing"))
                    ? `<button type="button" class="ve-q-cancel" onclick="window.VETaskQueue.cancelJob('${j.id}')">Cancel</button>`
                    : ""}
                </div>
              </div>
            `).join("")}
          </div>
        `}
      `;
    }

    toggleMinimize() {
      this.minimized = !this.minimized;
      this.render();
    }

    _esc(str) {
      return String(str || "").replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));
    }
  }

  /* ── 5. THEME CONTROLLER (DARK DEFAULT) */
  function applySavedTheme(storageKey = "ve-theme") {
    const saved = localStorage.getItem(storageKey) || "dark";
    document.documentElement.setAttribute("data-theme", saved);
    _syncThemeToggleButtons(saved);
    return saved;
  }

  function toggleTheme(storageKey = "ve-theme") {
    const cur  = document.documentElement.getAttribute("data-theme") || "dark";
    const next = cur === "dark" ? "light" : "dark";
    document.documentElement.setAttribute("data-theme", next);
    localStorage.setItem(storageKey, next);
    _syncThemeToggleButtons(next);
    return next;
  }

  function _syncThemeToggleButtons(theme) {
    document.querySelectorAll("[data-theme-toggle]").forEach(btn => {
      btn.setAttribute("aria-label", theme === "dark" ? "Switch to Light Theme" : "Switch to Dark Theme");
      btn.title = theme === "dark" ? "Switch to Light Mode" : "Switch to Dark Mode";
      const sun  = btn.querySelector(".icon-sun");
      const moon = btn.querySelector(".icon-moon");
      if (sun)  sun.style.display  = theme === "dark" ? "inline-flex" : "none";
      if (moon) moon.style.display = theme === "dark" ? "none" : "inline-flex";
    });
  }

  /* Inject lightweight Queue Widget CSS using CSS vars (supports Dark default & Light) */
  function injectQueueWidgetStyles() {
    if (document.getElementById("veQueueWidgetStyles")) return;
    const style = document.createElement("style");
    style.id = "veQueueWidgetStyles";
    style.textContent = `
      .ve-queue-widget {
        position: fixed;
        bottom: 24px;
        left: 24px;
        width: 320px;
        max-width: calc(100vw - 32px);
        background: var(--surface, #111827);
        color: var(--ink, #F8FAFC);
        border: 1px solid var(--border-strong, #334155);
        border-radius: 14px;
        box-shadow: 0 20px 44px -10px rgba(0, 0, 0, 0.55);
        z-index: 9800;
        font-family: 'Plus Jakarta Sans', 'Inter', system-ui, sans-serif;
        overflow: hidden;
      }
      .ve-q-header {
        display: flex;
        align-items: center;
        justify-content: space-between;
        padding: 11px 14px;
        background: var(--bg-subtle, #0F172A);
        border-bottom: 1px solid var(--border, #1E293B);
        cursor: pointer;
        user-select: none;
      }
      .ve-q-title { display: flex; align-items: center; gap: 8px; font-size: 13px; font-weight: 700; color: var(--ink, #F8FAFC); }
      .ve-q-dot { width: 8px; height: 8px; border-radius: 50%; background: #10B981; }
      .ve-q-dot.active { background: #F59E0B; animation: veQPulse 1.2s infinite; }
      @keyframes veQPulse { 0%,100%{transform:scale(1);opacity:1} 50%{transform:scale(1.35);opacity:.55} }
      .ve-q-count { font-size: 11px; font-weight: 600; color: var(--ink-muted, #94A3B8); }
      .ve-q-actions { display: flex; align-items: center; gap: 6px; }
      .ve-q-clear, .ve-q-min {
        background: transparent; border: none; color: var(--ink-secondary, #CBD5E1);
        font-size: 11px; font-weight: 700; cursor: pointer; padding: 3px 6px; border-radius: 6px;
      }
      .ve-q-clear:hover, .ve-q-min:hover { background: var(--border, #1E293B); color: var(--ink, #fff); }
      .ve-q-list { padding: 10px 14px; display: flex; flex-direction: column; gap: 10px; max-height: 240px; overflow-y: auto; }
      .ve-q-item { display: flex; flex-direction: column; gap: 4px; }
      .ve-q-row { display: flex; justify-content: space-between; font-size: 12px; font-weight: 600; gap: 8px; }
      .ve-q-name { white-space: nowrap; overflow: hidden; text-overflow: ellipsis; color: var(--ink, #F8FAFC); }
      .ve-q-pct { color: var(--brand, #14B8A6); font-family: 'JetBrains Mono', monospace; font-size: 11px; flex-shrink: 0; }
      .ve-q-failed .ve-q-pct { color: #F87171; }
      .ve-q-bar { height: 5px; border-radius: 99px; background: var(--border, #1E293B); overflow: hidden; }
      .ve-q-fill { height: 100%; background: var(--brand, #14B8A6); border-radius: 99px; transition: width .2s ease; }
      .ve-q-failed .ve-q-fill { background: #EF4444; }
      .ve-q-sub { display: flex; justify-content: space-between; align-items: center; font-size: 11px; color: var(--ink-muted, #94A3B8); gap: 6px; }
      .ve-q-cancel { background: rgba(239, 68, 68, 0.2); color: #FCA5A5; border: none; border-radius: 4px; padding: 2px 7px; font-size: 10px; font-weight: 700; cursor: pointer; }
      @media (max-width: 640px) {
        .ve-queue-widget { left: 12px; right: 12px; bottom: 78px; width: auto; }
      }
    `;
    document.head.appendChild(style);
  }

  if (document.readyState === "loading") {
    document.addEventListener("DOMContentLoaded", injectQueueWidgetStyles);
  } else {
    injectQueueWidgetStyles();
  }

  /* ── 6. POST-LOGIN REVEAL ANIMATION (USER + ADMIN) */
  function injectLoginAnimStyles() {
    if (document.getElementById("veLoginAnimStyles")) return;
    const style = document.createElement("style");
    style.id = "veLoginAnimStyles";
    style.textContent = `
      @keyframes veAuthBackdropIn { from { opacity: 0; } to { opacity: 1; } }
      @keyframes veAuthCardPop {
        0%   { opacity: 0; transform: translateY(18px) scale(0.92); }
        60%  { opacity: 1; transform: translateY(-3px) scale(1.015); }
        100% { opacity: 1; transform: translateY(0) scale(1); }
      }
      @keyframes veRingExpand {
        0%   { transform: scale(0.65); opacity: 0.85; }
        100% { transform: scale(1.75); opacity: 0; }
      }
      @keyframes veCheckPop {
        0%   { opacity: 0; transform: scale(0.35) rotate(-18deg); }
        65%  { opacity: 1; transform: scale(1.14) rotate(3deg); }
        100% { opacity: 1; transform: scale(1) rotate(0deg); }
      }
      @keyframes veBarShrink {
        0%   { transform: scaleX(1); }
        100% { transform: scaleX(0); }
      }
      .ve-auth-reveal-overlay {
        position: fixed;
        inset: 0;
        z-index: 9950;
        display: flex;
        align-items: center;
        justify-content: center;
        padding: 20px;
        background: rgba(6, 9, 18, 0.74);
        backdrop-filter: blur(10px);
        -webkit-backdrop-filter: blur(10px);
        animation: veAuthBackdropIn 0.25s ease forwards;
        transition: opacity 0.34s ease, visibility 0.34s ease;
        cursor: pointer;
      }
      .ve-auth-reveal-overlay.is-leaving {
        opacity: 0;
        visibility: hidden;
      }
      .ve-auth-reveal-card {
        width: min(100%, 400px);
        background: var(--surface, #131C2E);
        border: 1px solid var(--border-strong, #334155);
        border-radius: 22px;
        padding: 30px 26px 24px;
        text-align: center;
        box-shadow: 0 28px 60px -12px rgba(0, 0, 0, 0.72);
        animation: veAuthCardPop 0.42s cubic-bezier(0.16, 1, 0.3, 1) forwards;
        position: relative;
        overflow: hidden;
      }
      .ve-auth-badge-wrap {
        position: relative;
        width: 72px;
        height: 72px;
        margin: 0 auto 18px;
        display: flex;
        align-items: center;
        justify-content: center;
      }
      .ve-auth-ring {
        position: absolute;
        inset: 0;
        border-radius: 50%;
        border: 2px solid var(--brand, #14B8A6);
        animation: veRingExpand 1.25s cubic-bezier(0.16, 1, 0.3, 1) infinite;
      }
      .ve-auth-ring.r2 { animation-delay: 0.38s; border-color: var(--accent, #F59E0B); }
      .ve-auth-circle {
        width: 64px;
        height: 64px;
        border-radius: 50%;
        background: linear-gradient(135deg, #14B8A6, #0D9488);
        display: flex;
        align-items: center;
        justify-content: center;
        color: #ffffff;
        box-shadow: 0 10px 26px rgba(20, 184, 166, 0.42);
        position: relative;
        z-index: 2;
      }
      .ve-auth-reveal-overlay.is-admin .ve-auth-circle {
        background: linear-gradient(135deg, #6366F1, #4F46E5);
        box-shadow: 0 10px 26px rgba(99, 102, 241, 0.48);
      }
      .ve-auth-check-icon {
        animation: veCheckPop 0.38s 0.06s cubic-bezier(0.16, 1, 0.3, 1) both;
      }
      .ve-auth-pill {
        display: inline-flex;
        align-items: center;
        gap: 6px;
        padding: 4px 12px;
        border-radius: 999px;
        font-family: 'JetBrains Mono', monospace;
        font-size: 11px;
        font-weight: 700;
        letter-spacing: 0.06em;
        text-transform: uppercase;
        background: var(--brand-soft, rgba(20, 184, 166, 0.14));
        color: var(--brand-ink, #14B8A6);
        border: 1px solid var(--border-strong, #334155);
        margin-bottom: 10px;
      }
      .ve-auth-reveal-overlay:not(.is-admin) .ve-auth-pill {
        color: #14B8A6;
      }
      .ve-auth-title {
        font-family: 'Plus Jakarta Sans', system-ui, sans-serif;
        font-size: 21px;
        font-weight: 800;
        color: var(--ink, #F8FAFC);
        margin-bottom: 6px;
      }
      .ve-auth-sub {
        font-size: 13.5px;
        color: var(--ink-secondary, #CBD5E1);
        line-height: 1.5;
        margin-bottom: 18px;
      }
      .ve-auth-progress {
        height: 4px;
        width: 100%;
        border-radius: 99px;
        background: var(--bg-subtle, #0F172A);
        overflow: hidden;
      }
      .ve-auth-progress-fill {
        height: 100%;
        width: 100%;
        transform-origin: left center;
        background: linear-gradient(90deg, #14B8A6, #6366F1);
        animation: veBarShrink 1.45s linear forwards;
      }
      .ve-auth-reveal-overlay.is-admin .ve-auth-progress-fill {
        background: linear-gradient(90deg, #6366F1, #F59E0B);
      }
    `;
    document.head.appendChild(style);
  }

  function playLoginSuccessAnimation({ role = "user", name = "" } = {}) {
    injectLoginAnimStyles();
    document.getElementById("veAuthRevealOverlay")?.remove();

    const isAdmin = String(role).toLowerCase() === "admin";
    const safeName = String(name || (isAdmin ? "Administrator" : "Member"))
      .replace(/[&<>"']/g, m => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;" }[m]));

    const overlay = document.createElement("div");
    overlay.id = "veAuthRevealOverlay";
    overlay.className = `ve-auth-reveal-overlay${isAdmin ? " is-admin" : ""}`;
    overlay.setAttribute("role", "status");
    overlay.innerHTML = `
      <div class="ve-auth-reveal-card">
        <div class="ve-auth-badge-wrap">
          <div class="ve-auth-ring"></div>
          <div class="ve-auth-ring r2"></div>
          <div class="ve-auth-circle">
            ${isAdmin
              ? `<svg class="ve-auth-check-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z"/><path d="m9 12 2 2 4-4"/></svg>`
              : `<svg class="ve-auth-check-icon" width="32" height="32" viewBox="0 0 24 24" fill="none" stroke="#ffffff" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="20 6 9 17 4 12"/></svg>`}
          </div>
        </div>
        <div class="ve-auth-pill">${isAdmin ? "ADMIN PANEL" : "SIGNED IN"}</div>
        <h3 class="ve-auth-title">Welcome, ${safeName}</h3>
        <p class="ve-auth-sub">${
          isAdmin
            ? "Signed in to Admin Console."
            : "Signed in to Verma Enterprises."
        }</p>
        <div class="ve-auth-progress"><div class="ve-auth-progress-fill"></div></div>
      </div>`;

    document.body.appendChild(overlay);

    const dismiss = () => {
      if (!overlay.parentElement || overlay.classList.contains("is-leaving")) return;
      overlay.classList.add("is-leaving");
      setTimeout(() => overlay.remove(), 360);
    };

    overlay.addEventListener("click", dismiss);
    setTimeout(dismiss, 1450);
  }

  function injectSessionGuardStyles() {
    if (document.getElementById("veSessionGuardStyle")) return;
    const style = document.createElement("style");
    style.id = "veSessionGuardStyle";
    style.textContent = `
      .ve-session-overlay {
        position: fixed; inset: 0; z-index: 99999;
        display: flex; align-items: center; justify-content: center; padding: 20px;
        background: rgba(5, 8, 16, 0.78); backdrop-filter: blur(8px);
        animation: veSessionFadeIn 0.22s ease;
      }
      @keyframes veSessionFadeIn { from { opacity: 0; } to { opacity: 1; } }
      .ve-session-card {
        width: 100%; max-width: 410px;
        background: var(--surface, #111625);
        border: 1px solid var(--border-strong, #334155);
        border-radius: 18px; padding: 26px 24px;
        color: var(--ink, #F8FAFC);
        box-shadow: 0 24px 60px rgba(0, 0, 0, 0.55);
        text-align: center;
      }
      .ve-session-count {
        width: 66px; height: 66px; margin: 0 auto 14px; border-radius: 50%;
        display: flex; align-items: center; justify-content: center;
        font-family: 'JetBrains Mono', monospace; font-size: 20px; font-weight: 800;
        color: #FBBF24; background: rgba(245, 158, 11, 0.14);
        border: 2px solid rgba(245, 158, 11, 0.55);
      }
      .ve-session-card h3 { font-size: 19px; font-weight: 800; margin-bottom: 8px; }
      .ve-session-card p { font-size: 13.5px; color: var(--ink-secondary, #CBD5E1); line-height: 1.55; margin-bottom: 16px; }
      .ve-session-bar-wrap {
        height: 5px; width: 100%; border-radius: 99px;
        background: var(--bg-subtle, #0F172A); overflow: hidden; margin-bottom: 18px;
      }
      .ve-session-bar-fill {
        height: 100%; width: 100%;
        background: linear-gradient(90deg, #F59E0B, #EF4444);
        transition: width 0.9s linear;
      }
      .ve-session-actions { display: flex; gap: 10px; }
      .ve-session-btn-stay, .ve-session-btn-out {
        flex: 1; height: 42px; border-radius: 10px; font-size: 13.5px; font-weight: 700; cursor: pointer;
        border: none;
      }
      .ve-session-btn-stay { background: var(--brand, #14B8A6); color: var(--brand-ink, #042F2E); }
      .ve-session-btn-out { background: rgba(239, 68, 68, 0.16); border: 1px solid rgba(239, 68, 68, 0.4); color: #FCA5A5; }
    `;
    document.head.appendChild(style);
  }

  // Idle session guard: 30 minutes of inactivity prompts a 30-second Stay/Logout warning
  function createSessionGuard({
    isAuthenticated,
    onLogout,
    timeoutMs = 30 * 60 * 1000,
    warnSeconds = 30
  }) {
    let idleTimer = null;
    let warnTimer = null;
    let warningOpen = false;
    let started = false;
    let lastActivityAt = Date.now();
    let warnDeadlineAt = 0;

    function clearTimers() {
      if (idleTimer) { clearTimeout(idleTimer); idleTimer = null; }
      if (warnTimer) { clearInterval(warnTimer); warnTimer = null; }
    }

    function closeWarning() {
      warningOpen = false;
      document.getElementById("veSessionTimeoutModal")?.remove();
    }

    function finishLogout(reason) {
      stop();
      onLogout?.(reason);
    }

    function updateCountdownUi(secsLeft) {
      const countEl = document.getElementById("veSessionSecsLeft");
      const fillEl = document.getElementById("veSessionBarFill");
      if (countEl) countEl.textContent = `${Math.max(0, secsLeft)}s`;
      if (fillEl) fillEl.style.width = `${Math.max(0, Math.min(100, (secsLeft / warnSeconds) * 100))}%`;
    }

    function showWarning(initialSecs = warnSeconds) {
      if (warningOpen || !isAuthenticated?.()) return;
      warningOpen = true;
      warnDeadlineAt = Date.now() + initialSecs * 1000;
      injectSessionGuardStyles();
      document.getElementById("veSessionTimeoutModal")?.remove();

      const overlay = document.createElement("div");
      overlay.id = "veSessionTimeoutModal";
      overlay.className = "ve-session-overlay";
      overlay.innerHTML = `
        <div class="ve-session-card" role="alertdialog" aria-modal="true" aria-labelledby="veSessionTitle">
          <div class="ve-session-count" id="veSessionSecsLeft">${initialSecs}s</div>
          <h3 id="veSessionTitle">Continue Session?</h3>
          <p>No activity detected for 30 minutes. Click <strong>Continue Session</strong> within 30 seconds or you will be signed out automatically.</p>
          <div class="ve-session-bar-wrap"><div class="ve-session-bar-fill" id="veSessionBarFill"></div></div>
          <div class="ve-session-actions">
            <button type="button" class="ve-session-btn-stay" id="veStaySessionBtn">Continue Session</button>
            <button type="button" class="ve-session-btn-out" id="veLogoutSessionBtn">Logout</button>
          </div>
        </div>`;
      document.body.appendChild(overlay);

      document.getElementById("veStaySessionBtn")?.addEventListener("click", () => {
        closeWarning();
        lastActivityAt = Date.now();
        scheduleIdle();
      });
      document.getElementById("veLogoutSessionBtn")?.addEventListener("click", () => {
        finishLogout("manual");
      });

      updateCountdownUi(initialSecs);
      warnTimer = setInterval(() => {
        if (!isAuthenticated?.()) { stop(); return; }
        const left = Math.ceil((warnDeadlineAt - Date.now()) / 1000);
        updateCountdownUi(left);
        if (left <= 0) finishLogout("timeout");
      }, 1000);
    }

    function scheduleIdle(delay = timeoutMs) {
      clearTimers();
      if (!isAuthenticated?.()) return;
      idleTimer = setTimeout(() => showWarning(warnSeconds), delay);
    }

    function onActivity() {
      if (!started || warningOpen || !isAuthenticated?.()) return;
      const now = Date.now();
      if (now - lastActivityAt < 1000) return;
      lastActivityAt = now;
      scheduleIdle();
    }

    function onVisibility() {
      if (!started || document.hidden || !isAuthenticated?.()) return;
      const elapsed = Date.now() - lastActivityAt;
      if (warningOpen) {
        const left = Math.ceil((warnDeadlineAt - Date.now()) / 1000);
        if (left <= 0) finishLogout("timeout");
        else updateCountdownUi(left);
        return;
      }
      if (elapsed >= timeoutMs + warnSeconds * 1000) {
        finishLogout("timeout");
      } else if (elapsed >= timeoutMs) {
        const remainingWarn = Math.max(1, Math.ceil((timeoutMs + warnSeconds * 1000 - elapsed) / 1000));
        showWarning(remainingWarn);
      } else {
        scheduleIdle(timeoutMs - elapsed);
      }
    }

    const ACTIVITY_EVENTS = ["mousemove", "mousedown", "keydown", "touchstart", "scroll", "click", "input"];

    function start() {
      if (!isAuthenticated?.()) return;
      lastActivityAt = Date.now();
      closeWarning();
      if (!started) {
        started = true;
        ACTIVITY_EVENTS.forEach(ev => document.addEventListener(ev, onActivity, { passive: true }));
        document.addEventListener("visibilitychange", onVisibility);
      }
      scheduleIdle();
    }

    function stop() {
      started = false;
      clearTimers();
      closeWarning();
      ACTIVITY_EVENTS.forEach(ev => document.removeEventListener(ev, onActivity));
      document.removeEventListener("visibilitychange", onVisibility);
    }

    return {
      start,
      stop,
      reset: () => { if (started && !warningOpen) { lastActivityAt = Date.now(); scheduleIdle(); } },
      openWarningNow: () => showWarning(warnSeconds)
    };
  }

  global.VECore = {
    fetchDeduped,
    invalidateCache,
    runExclusive,
    isLocked,
    debounce,
    optimizeImageUrl,
    applySavedTheme,
    toggleTheme,
    playLoginSuccessAnimation,
    createSessionGuard,
    detectBackendOrigin
  };

  global.VETaskQueue = new TaskQueueManager();
})(window);
