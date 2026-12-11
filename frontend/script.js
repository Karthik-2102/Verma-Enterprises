/* Verma Enterprises — Main Customer Application (script.js) - Layout-matched Skeleton Screens (Zero blocking splash screen) - Deduplicated API requests & double-submit action locks via VECore - Debounced Search & Autocomplete synced across Navbar + Services Catalog - Background Task Queue for slow Invoice PDF generation (with fallback) - WebP / AVIF Cloudinary image URL optimization */

"use strict";

let BACKEND = "https://verma-enterprises.onrender.com";
let API = `${BACKEND}/api`;

const TIMELINE_STAGES = [
  "Order Placed",
  "Documents Verified",
  "Processing",
  "Ready for Delivery",
  "Completed"
];

const CARD_TIMELINE_STAGES = [
  "Order Placed",
  "Design Proof",
  "Printing",
  "Ready for Delivery",
  "Completed"
];

const SERVICE_CATEGORIES = [
  "Government Services",
  "Education Services",
  "Printing Services",
  "ID Card Services",
  "Pension & Welfare Services"
];

/* STATE */
let currentServiceId = null;
let allUserServices = [];
let activeUserCategory = "all";
let searchSuggestionIndex = -1;
let selectedFiles = [];
let pendingServiceId = null;
let isMobileNavOpen = false;
let liveTrackingTimer = null;
let inactivityTimer = null;
let userSessionGuard = null;
let _heroStatsFetched = false;
const INACTIVITY_LIMIT = 30 * 60 * 1000;
const POLL_INTERVAL = 15000;

// Safe fallback reference to core helpers
const Core = () => window.VECore;

// Initialize app state and restore active session on reload
document.addEventListener("DOMContentLoaded", initApp);

async function initApp() {
  document.querySelectorAll(".nav-links a, .mobile-nav-drawer a").forEach(a => {
    a.addEventListener("click", e => {
      e.preventDefault();
      const href = a.getAttribute("href");
      if (href && href.startsWith("#")) smoothNav(href.slice(1));
      closeMobileNav();
    });
  });

  document.addEventListener("click", handleOutsideClick);
  window.addEventListener("scroll", handleNavbarScroll, { passive: true });
  window.addEventListener("popstate", handleUserPopState);
  window.addEventListener("pageshow", e => {
    if (e.persisted && !getToken()) {
      silentLogout();
      showPublicSite(true);
    }
  });
  document.addEventListener("visibilitychange", () => {
    if (!document.hidden && !el("mainPage")?.classList.contains("hidden") && getToken()) {
      silentRefreshOrders();
    }
  });

  /* Enter key on login / register forms */
  el("loginPassword")?.addEventListener("keydown", e => { if (e.key === "Enter") login(); });
  el("signupPassword")?.addEventListener("keydown", e => { if (e.key === "Enter") register(); });

  injectWhatsAppButton();
  initBackToTop();
  initStatCounters();
  Core()?.applySavedTheme("ve-theme");

  /* Show service skeletons immediately & detect local backend (:5000) vs Render */
  showSkeleton("services", 6, "service");
  if (Core()?.detectBackendOrigin) {
    const origin = await Core().detectBackendOrigin();
    if (origin) { BACKEND = origin; API = `${origin}/api`; }
  }

  const isGuestPreview = new URLSearchParams(window.location.search).get("guest") === "1";
  const token = getToken();
  loadMarriageCards();
  if (token && !isGuestPreview) {
    const tokenUser = decodeToken(token);
    if (tokenUser?.role === "admin") {
      location.href = "admin.html";
      return;
    }
    enterSite();
  } else {
    showPublicSite(false, true);
    loadServices();
  }
}

/* UTILITIES */
const el = id => document.getElementById(id);
const getToken = () => sessionStorage.getItem("token");
const authHeaders = () => ({ Authorization: getToken() });
const jsonHeaders = () => ({ "Content-Type": "application/json" });

function escHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

function decodeToken(token) {
  try { return JSON.parse(atob(token.split(".")[1])); }
  catch { return null; }
}

function resolveMediaURL(path, width = 800) {
  if (!path) return "";
  const full = path.startsWith("http") ? path : `${BACKEND}/${path}`;
  return Core() ? Core().optimizeImageUrl(full, width) : full;
}

function toast(message, type = "info") {
  let c = el("toastContainer");
  if (!c) {
    c = document.createElement("div");
    c.id = "toastContainer";
    c.style.cssText = "position:fixed;top:20px;right:20px;z-index:99999;display:flex;flex-direction:column;gap:8px;pointer-events:none;";
    document.body.appendChild(c);
  }
  const palette = {
    info: { bg: "#0F172A", border: "#334155" },
    success: { bg: "#0F766E", border: "#0D9488" },
    error: { bg: "#B91C1C", border: "#DC2626" },
    warn: { bg: "#B45309", border: "#D97706" }
  };
  const pal = palette[type] || palette.info;
  const t = document.createElement("div");
  t.style.cssText = `background:${pal.bg};border:1px solid ${pal.border};color:#fff;padding:12px 18px;
    border-radius:12px;font-size:13.5px;font-weight:600;box-shadow:0 12px 28px rgba(15,23,42,.22);
    min-width:220px;max-width:340px;transition:opacity .3s,transform .3s;`;
  t.textContent = message;
  c.appendChild(t);
  setTimeout(() => {
    t.style.opacity = "0";
    t.style.transform = "translateY(-6px)";
    setTimeout(() => t.remove(), 320);
  }, 3200);
}
window.toast = toast;

function setBtnLoading(btn, loading, originalText) {
  if (!btn) return;
  if (loading) {
    btn.disabled = true;
    btn.dataset.orig = btn.textContent;
    btn.textContent = "Please wait...";
    btn.style.opacity = "0.75";
  } else {
    btn.disabled = false;
    btn.textContent = originalText || btn.dataset.orig || "Submit";
    btn.style.opacity = "";
  }
}

/* LAYOUT-MATCHED SKELETON SCREENS */
function showSkeleton(containerId, count = 6, variant = "service") {
  const c = el(containerId);
  if (!c) return;
  if (variant === "order") {
    c.innerHTML = Array.from({ length: count }, () => `
      <div class="skel-service-card">
        <div class="skel skel-row-title"></div>
        <div class="skel skel-row-sub"></div>
        <div class="skel" style="height:24px;width:90px;border-radius:999px;"></div>
        <div class="skel" style="height:36px;width:100%;margin-top:4px;"></div>
      </div>`).join("");
    return;
  }
  c.innerHTML = Array.from({ length: count }, () => `
    <div class="skel-service-card">
      <div style="display:flex;justify-content:space-between;gap:12px;">
        <div class="skel skel-row-title"></div>
        <div class="skel" style="height:22px;width:72px;border-radius:999px;"></div>
      </div>
      <div class="skel-row-foot">
        <div class="skel skel-price"></div>
        <div class="skel skel-btn"></div>
      </div>
    </div>`).join("");
}

/* LAYOUT VISIBILITY & NAVIGATION */
let portalTransitionTimer = null;
let portalEnterRaf = null;

function switchPortalView(showId, hideId, immediate = false) {
  const showEl = el(showId);
  const hideEl = el(hideId);
  if (!showEl) return;

  clearTimeout(portalTransitionTimer);
  cancelAnimationFrame(portalEnterRaf);

  const finalizeEnter = () => {
    hideEl?.classList.add("hidden");
    hideEl?.classList.remove("is-leaving", "is-entering");
    showEl.classList.add("is-entering");
    showEl.classList.remove("hidden", "is-leaving");
    void showEl.offsetWidth;
    portalEnterRaf = requestAnimationFrame(() => {
      portalEnterRaf = requestAnimationFrame(() => {
        showEl.classList.remove("is-entering");
      });
    });
  };

  if (immediate || !hideEl || hideEl.classList.contains("hidden")) {
    finalizeEnter();
    return;
  }

  hideEl.classList.remove("is-entering");
  hideEl.classList.add("is-leaving");
  portalTransitionTimer = setTimeout(finalizeEnter, 175);
}

function showPublicSite(fromPopState = false, immediate = false) {
  switchPortalView("publicSite", "mainPage", immediate);
  if (!_heroStatsFetched) {
    _heroStatsFetched = true;
    fetchHeroStats();
  }
  stopLiveTracking();
  if (getToken()) {
    sessionStorage.setItem("ve_user_view", "public");
    if (!fromPopState && history.state?.veAuthed && history.state?.view !== "public") {
      history.pushState({ veAuthed: true, view: "public" }, "", window.location.pathname + window.location.search);
    }
  }
}

function showDashboard(immediate = false) {
  switchPortalView("mainPage", "publicSite", immediate);
  el("ordersSection")?.classList.remove("hidden");
}

function backToPublic() {
  showPublicSite();
  closeAllMenus();
}

function switchToDashboard(fromPopState = false, immediate = false) {
  if (!getToken()) { openLoginModal(); return; }
  showDashboard(immediate);
  sessionStorage.setItem("ve_user_view", "dashboard");
  if (!fromPopState && history.state?.view !== "dashboard") {
    history.pushState({ veAuthed: true, view: "dashboard" }, "", window.location.pathname + window.location.search);
  }
  loadUserOrders();
  startLiveTracking();
  closeAllMenus();
}

function toggleSiteTheme() {
  if (Core()) Core().toggleTheme("ve-theme");
}
window.toggleSiteTheme = toggleSiteTheme;

function handleNavbarScroll() {
  el("mainNavbar")?.classList.toggle("scrolled", window.scrollY > 20);
}

function smoothNav(sectionId, fromPopState = false) {
  if (getToken() && !fromPopState && history.state?.veAuthed) {
    history.pushState({ veAuthed: true, view: "public", section: sectionId }, "", window.location.pathname + window.location.search);
  }
  if (sectionId === "heroSection" && el("heroSection")?.classList.contains("hidden")) {
    if (!el("publicSite")?.classList.contains("hidden")) {
      window.scrollTo({ top: 0, behavior: "smooth" });
    } else {
      showPublicSite(fromPopState);
      setTimeout(() => window.scrollTo({ top: 0, behavior: "smooth" }), 230);
    }
    return;
  }
  const section = el(sectionId);
  if (!section) return;
  if (!el("publicSite")?.classList.contains("hidden")) {
    section.scrollIntoView({ behavior: "smooth", block: "start" });
  } else {
    showPublicSite(fromPopState);
    setTimeout(() => section.scrollIntoView({ behavior: "smooth", block: "start" }), 230);
  }
}

function initUserHistoryGuard(initialView = "public") {
  if (!getToken()) return;
  if (!history.state || (!history.state.veAuthed && history.state.veGuard !== "logout_home")) {
    history.replaceState({ veGuard: "logout_home" }, "", window.location.pathname + window.location.search);
    history.pushState({ veAuthed: true, view: initialView }, "", window.location.pathname + window.location.search);
  }
}

function handleUserPopState(event) {
  if (!getToken()) return;
  const st = event.state;
  if (st && st.veAuthed) {
    if (st.view === "dashboard") {
      switchToDashboard(true);
    } else {
      showPublicSite(true);
      if (st.section && st.section !== "heroSection") {
        setTimeout(() => el(st.section)?.scrollIntoView({ behavior: "smooth", block: "start" }), 230);
      } else {
        window.scrollTo({ top: 0, behavior: "smooth" });
      }
    }
    return;
  }
  // Backed past entry to Home -> clear active user session cleanly
  silentLogout();
  showPublicSite(true);
  toast("Signed out on returning home.", "info");
}

function toggleMobileNav() {
  const drawer = el("mobileNavDrawer");
  if (!drawer) return;
  isMobileNavOpen = !isMobileNavOpen;
  drawer.classList.toggle("hidden", !isMobileNavOpen);
}

function closeMobileNav() {
  isMobileNavOpen = false;
  el("mobileNavDrawer")?.classList.add("hidden");
}

/* WHATSAPP & BACK TO TOP */
function injectWhatsAppButton() {
  if (el("whatsappBtn")) return;
  const btn = document.createElement("a");
  btn.id = "whatsappBtn";
  btn.href = "https://wa.me/919546853220?text=Hello%2C%20I%20need%20support%20with%20Verma%20Enterprises%20services.";
  btn.target = "_blank";
  btn.rel = "noopener noreferrer";
  btn.setAttribute("aria-label", "WhatsApp Support");
  btn.innerHTML = `
    <svg class="wa-icon" viewBox="0 0 32 32" fill="currentColor" aria-hidden="true">
      <path d="M16 2C8.268 2 2 8.268 2 16c0 2.4.638 4.644 1.752 6.588L2 30l7.608-1.732A13.94 13.94 0 0 0 16 30c7.732 0 14-6.268 14-14S23.732 2 16 2zm0 25.5a11.44 11.44 0 0 1-5.822-1.588l-.416-.248-4.316.98 1.02-4.194-.272-.43A11.44 11.44 0 0 1 4.5 16C4.5 9.596 9.596 4.5 16 4.5S27.5 9.596 27.5 16 22.404 27.5 16 27.5z"/>
      <path d="M22.1 19.16c-.33-.166-1.952-.964-2.254-1.074-.302-.11-.522-.166-.742.166-.22.33-.852 1.074-1.044 1.294-.192.22-.384.248-.714.082-.33-.166-1.394-.514-2.656-1.64-.982-.876-1.644-1.958-1.836-2.288-.192-.33-.02-.508.144-.674.148-.148.33-.386.496-.578.166-.194.22-.33.33-.552.11-.22.056-.414-.028-.58-.082-.166-.742-1.79-1.016-2.452-.268-.644-.542-.556-.742-.566-.192-.01-.414-.012-.634-.012-.22 0-.578.082-.88.414-.302.33-1.154 1.128-1.154 2.752s1.182 3.192 1.346 3.412c.166.22 2.328 3.556 5.642 4.988.788.34 1.402.544 1.882.696.79.252 1.51.216 2.078.13.634-.094 1.952-.798 2.228-1.57.276-.77.276-1.43.192-1.57-.082-.138-.302-.22-.632-.386z"/>
    </svg>
    <span class="wa-label">WhatsApp Support</span>`;
  document.body.appendChild(btn);
}

function initBackToTop() {
  if (el("backToTopBtn")) return;
  const btn = document.createElement("button");
  btn.id = "backToTopBtn";
  btn.type = "button";
  btn.innerHTML = "↑";
  btn.setAttribute("aria-label", "Back to top");
  btn.onclick = () => window.scrollTo({ top: 0, behavior: "smooth" });
  document.body.appendChild(btn);

  let ticking = false;
  window.addEventListener("scroll", () => {
    if (ticking) return;
    ticking = true;
    requestAnimationFrame(() => {
      btn.classList.toggle("btt-visible", window.scrollY > 400);
      ticking = false;
    });
  }, { passive: true });
}

/* LOGOUT & INACTIVITY */
function resetNavbarAuthState() {
  el("navAuthBtn")?.classList.remove("hidden");
  el("heroGetStartedBtn")?.classList.remove("hidden");
  el("heroMyAppsBtn")?.classList.add("hidden");
  el("navAvatar")?.classList.add("hidden");
  el("navMyAppsBtn")?.remove();
}

function silentLogout() {
  stopLiveTracking();
  stopInactivityTimer();
  stopCustomerNotifications();
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("ve_user_view");
  el("heroSection")?.classList.remove("hidden");
  el("memberSessionStrip")?.classList.add("hidden");
  el("navNotifWrap")?.classList.add("hidden");
  el("notifPanel")?.classList.add("hidden");
  resetNavbarAuthState();
}

function logout() {
  silentLogout();
  location.replace("index.html");
}

function resetInactivityTimer() {
  if (!getToken()) return;
  if (!userSessionGuard && Core()?.createSessionGuard) {
    userSessionGuard = Core().createSessionGuard({
      isAuthenticated: () => Boolean(getToken()),
      timeoutMs: INACTIVITY_LIMIT,
      warnSeconds: 30,
      onLogout: (reason) => {
        toast(reason === "timeout" ? "Signed out due to 30 minutes of inactivity." : "Signed out.", "warn");
        setTimeout(logout, 600);
      }
    });
    userSessionGuard.start();
    return;
  }
  if (userSessionGuard) {
    userSessionGuard.start();
  }
}

function stopInactivityTimer() {
  userSessionGuard?.stop();
  if (inactivityTimer) { clearTimeout(inactivityTimer); inactivityTimer = null; }
}

/* AUTH MODALS (TABBED UI) */
function switchAuthMode(mode = "login") {
  const isReg = mode === "register";
  el("authTabSignIn")?.classList.toggle("active", !isReg);
  el("authTabRegister")?.classList.toggle("active", isReg);
  el("authLoginPanel")?.classList.toggle("hidden", isReg);
  el("authRegisterPanel")?.classList.toggle("hidden", !isReg);
}
function flip() {
  const isLoginHidden = el("authLoginPanel")?.classList.contains("hidden");
  switchAuthMode(isLoginHidden ? "login" : "register");
}

function openLoginModal(pendingId = null) {
  if (pendingId) pendingServiceId = pendingId;
  resetLoginOtpStep();
  switchAuthMode("login");
  el("authPage")?.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeLoginModal() {
  stopAdminOtpTimer();
  el("authPage")?.classList.add("hidden");
  document.body.style.overflow = "";
}

function handleModalBackdropClick(event, modalId) {
  if (event.target.id !== modalId) return;
  const map = {
    authPage: closeLoginModal,
    serviceModal: closeModal,
    profileModal: closeProfileModal,
    forgotBox: closeForgot,
    adminForgotBox: closeAdminForgot,
    cardDetailModal: closeCardModal
  };
  map[modalId]?.();
}

function handleOutsideClick(e) {
  const navAv = el("navAvatar");
  const navM = el("profileMenu");
  if (navM && !navM.classList.contains("hidden") && !navAv?.contains(e.target) && !navM.contains(e.target)) {
    navM.classList.add("hidden");
  }
  const dashM = el("dashProfileMenu");
  const dashAv = el("avatarText");
  if (dashM && !dashM.classList.contains("hidden") && !dashAv?.contains(e.target) && !dashM.contains(e.target)) {
    dashM.classList.add("hidden");
  }
  const nPanel = el("notifPanel");
  const navBell = el("navBellBtn");
  const dashBell = el("dashBellBtn");
  if (
    nPanel && !nPanel.classList.contains("hidden") &&
    !nPanel.contains(e.target) &&
    !navBell?.contains(e.target) &&
    !dashBell?.contains(e.target)
  ) {
    nPanel.classList.add("hidden");
  }
}

function closeAllMenus() {
  el("profileMenu")?.classList.add("hidden");
  el("dashProfileMenu")?.classList.add("hidden");
  el("notifPanel")?.classList.add("hidden");
}

function togglePass(inputId, iconEl) {
  const input = el(inputId);
  if (!input) return;
  input.type = input.type === "password" ? "text" : "password";
  if (iconEl) iconEl.style.opacity = input.type === "text" ? "1" : "0.6";
}

async function register() {
  const run = async () => {
    const name = el("name")?.value.trim() || "";
    const identifier = el("signupIdentifier")?.value.trim() || "";
    const password = el("signupPassword")?.value || "";
    const website = el("signupWebsite")?.value || "";
    const btn = document.querySelector("#authRegisterPanel .auth-btn");

    if (!name || !identifier || !password) return toast("Please fill all fields", "warn");

    const isEmail = /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(identifier);
    const isMobile = /^[6-9]\d{9}$/.test(identifier);
    if (!isEmail && !isMobile) return toast("Enter a valid email or 10-digit mobile number", "warn");

    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/register`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ name, identifier, password, website })
      });
      const data = await res.json();
      if (data.success) {
        toast("Account created. Please sign in.", "success");
        switchAuthMode("login");
      } else {
        toast(data.message || "Registration failed", "error");
      }
    } catch { toast("Network error", "error"); }
    finally { setBtnLoading(btn, false, "Create Account"); }
  };

  return Core() ? Core().runExclusive("auth:register", run) : run();
}

let pendingAdminLogin = null;
let adminOtpInterval = null;

function stopAdminOtpTimer() {
  if (adminOtpInterval) {
    clearInterval(adminOtpInterval);
    adminOtpInterval = null;
  }
}

function startAdminOtpTimer(seconds = 120) {
  stopAdminOtpTimer();
  let remaining = Math.max(1, Number(seconds) || 120);
  const timerEl = el("adminLoginOtpTimer");
  const paint = () => {
    if (!timerEl) return;
    if (remaining <= 0) {
      timerEl.textContent = "OTP expired — click Resend 7-Digit OTP";
      timerEl.style.color = "#EF4444";
      stopAdminOtpTimer();
      return;
    }
    const mm = String(Math.floor(remaining / 60)).padStart(2, "0");
    const ss = String(remaining % 60).padStart(2, "0");
    timerEl.textContent = `Expires in ${mm}:${ss} · One-use only`;
    timerEl.style.color = remaining <= 30 ? "#F59E0B" : "";
  };
  paint();
  adminOtpInterval = setInterval(() => {
    remaining -= 1;
    paint();
  }, 1000);
}

function resetLoginOtpStep() {
  stopAdminOtpTimer();
  pendingAdminLogin = null;
  el("loginCredentialsStep")?.classList.remove("hidden");
  el("adminLoginOtpStep")?.classList.add("hidden");
  if (el("adminLoginOtp")) el("adminLoginOtp").value = "";
}

async function login(isResend = false) {
  const run = async () => {
    const identifier = isResend && pendingAdminLogin
      ? pendingAdminLogin.identifier
      : (el("loginIdentifier")?.value.trim() || "");
    const password = isResend && pendingAdminLogin
      ? pendingAdminLogin.password
      : (el("loginPassword")?.value || "");
    const btn = el("loginSubmitBtn") || document.querySelector("#authLoginPanel .auth-btn");

    if (!identifier || !password) return toast("Please enter email/mobile and password", "warn");

    if (!isResend) setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/login`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ identifier, password })
      });
      const data = await res.json();
      if (!data.success) {
        return toast(data.message || "Invalid credentials", data.locked ? "error" : "warn");
      }

      /* Owner/Admin 2-Step 7-digit OTP Verification */
      if (data.requiresOtp) {
        pendingAdminLogin = { identifier: data.identifier || identifier, password };
        el("loginCredentialsStep")?.classList.add("hidden");
        el("adminLoginOtpStep")?.classList.remove("hidden");
        if (el("adminLoginOtpHint")) {
          el("adminLoginOtpHint").textContent = data.message || "Enter the 7-digit OTP sent to your admin email (valid 2 mins, one-use only).";
        }
        if (el("adminLoginOtp")) {
          el("adminLoginOtp").value = "";
          el("adminLoginOtp").focus();
        }
        startAdminOtpTimer(data.expiresInSeconds || 120);
        toast(data.message || "7-digit owner OTP sent", "success");
        return;
      }

      const u = decodeToken(data.token);
      sessionStorage.setItem("token", data.token);
      Core()?.invalidateCache("/auth/me");
      Core()?.invalidateCache("/orders/");
      if (window.location.search.includes("guest=1")) {
        history.replaceState(null, "", window.location.pathname);
      }

      if (u?.role === "admin") {
        sessionStorage.setItem("ve_post_login_anim", JSON.stringify({
          role: "admin",
          name: u.name || "Administrator",
          ts: Date.now()
        }));
        closeLoginModal();
        location.href = "admin.html";
        return;
      }

      closeLoginModal();
      enterSite(true);

      if (pendingServiceId) {
        const sid = pendingServiceId;
        pendingServiceId = null;
        openService(sid, true);
      } else if (pendingCardOrderId) {
        const cid = pendingCardOrderId;
        pendingCardOrderId = null;
        openCardModal(cid);
      }
    } catch { toast("Network error", "error"); }
    finally { if (!isResend) setBtnLoading(btn, false, "Sign In"); }
  };

  return Core() ? Core().runExclusive("auth:login", run) : run();
}

async function resendAdminLoginOtp() {
  if (!pendingAdminLogin) return resetLoginOtpStep();
  return login(true);
}

async function verifyAdminLoginOtp() {
  const run = async () => {
    const otp = el("adminLoginOtp")?.value.trim() || "";
    const btn = el("adminVerifyOtpBtn");

    if (!pendingAdminLogin?.identifier) {
      resetLoginOtpStep();
      return toast("Session expired, enter credentials again", "warn");
    }
    if (!/^\d{7}$/.test(otp)) {
      return toast("Enter a valid 7-digit OTP code", "warn");
    }

    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/verify-admin-login-otp`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ identifier: pendingAdminLogin.identifier, otp })
      });
      const data = await res.json();
      if (!data.success) {
        toast(data.message || "Invalid or expired OTP", data.locked ? "error" : "warn");
        if (data.locked) resetLoginOtpStep();
        return;
      }

      const u = decodeToken(data.token);
      sessionStorage.setItem("token", data.token);
      Core()?.invalidateCache("/auth/me");
      Core()?.invalidateCache("/orders/");
      if (window.location.search.includes("guest=1")) {
        history.replaceState(null, "", window.location.pathname);
      }

      stopAdminOtpTimer();
      pendingAdminLogin = null;
      sessionStorage.setItem("ve_post_login_anim", JSON.stringify({
        role: "admin",
        name: u?.name || "Administrator",
        ts: Date.now()
      }));
      closeLoginModal();
      location.href = "admin.html";
    } catch {
      toast("Network error", "error");
    } finally {
      setBtnLoading(btn, false, "Verify OTP & Sign In");
    }
  };

  return Core() ? Core().runExclusive("auth:verifyAdminOtp", run) : run();
}

function enterSite(isFreshLogin = false) {
  const token = getToken();
  if (!token) return;

  const user = decodeToken(token);
  if (user?.role === "admin") { location.href = "admin.html"; return; }

  /* Hide public hero once logged in and reveal member strip */
  el("heroSection")?.classList.add("hidden");
  el("memberSessionStrip")?.classList.remove("hidden");
  if (el("memberWelcomeName")) {
    el("memberWelcomeName").textContent = user?.name || "Member";
  }

  const savedView = isFreshLogin ? "public" : (sessionStorage.getItem("ve_user_view") || "public");
  initUserHistoryGuard(savedView);
  updateNavbarAuthState(user);
  resetInactivityTimer();
  if (savedView === "dashboard") {
    switchToDashboard(true, true);
  } else {
    showPublicSite(true, true);
  }
  loadServices();
  loadProfile();
  startCustomerNotifications();

  if (isFreshLogin) {
    window.scrollTo({ top: 0, behavior: "instant" });
    ["memberSessionStrip", "toolsSection", "servicesSection"].forEach((id, idx) => {
      const target = el(id);
      if (!target) return;
      target.classList.remove("ve-workspace-reveal");
      void target.offsetWidth;
      target.style.animationDelay = `${idx * 70}ms`;
      target.classList.add("ve-workspace-reveal");
    });
    Core()?.playLoginSuccessAnimation({ role: "user", name: user?.name || "Member" });
  }
}

function updateNavbarAuthState(user) {
  el("navAuthBtn")?.classList.add("hidden");
  el("navNotifWrap")?.classList.remove("hidden");
  el("heroGetStartedBtn")?.classList.add("hidden");
  el("heroMyAppsBtn")?.classList.remove("hidden");

  const navAv = el("navAvatar");
  if (navAv) {
    navAv.classList.remove("hidden");
    const letter = ((user?.name || "") || "U").charAt(0).toUpperCase();
    if (navAv.childNodes[0]) navAv.childNodes[0].textContent = letter + " ";
  }

  if (!el("navMyAppsBtn")) {
    const btn = document.createElement("button");
    btn.id = "navMyAppsBtn";
    btn.type = "button";
    btn.className = "nav-myapps-btn";
    btn.textContent = "My Applications";
    btn.onclick = () => switchToDashboard(false);
    const navRight = navAv?.parentElement;
    if (navRight) navRight.insertBefore(btn, navAv);
  }
}

function toggleProfileMenu(event) {
  if (event) event.stopPropagation();
  const dashVisible = !el("mainPage")?.classList.contains("hidden");
  const target = dashVisible ? el("dashProfileMenu") : el("profileMenu");
  const other = dashVisible ? el("profileMenu") : el("dashProfileMenu");
  other?.classList.add("hidden");
  target?.classList.toggle("hidden");
}
window.toggleProfileMenu = toggleProfileMenu;

/* PROFILE & DASHBOARD */
function openProfileModal() {
  el("profileModal")?.classList.remove("hidden");
  ["profilePassword", "confirmPassword"].forEach(id => { if (el(id)) el(id).value = ""; });
  if (el("profileStrengthBar")) el("profileStrengthBar").style.width = "0%";
  if (el("profileStrengthMsg")) el("profileStrengthMsg").textContent = "";
  closeAllMenus();
}

function closeProfileModal() {
  el("profileModal")?.classList.add("hidden");
}

async function loadProfile() {
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/auth/me`, { headers: authHeaders(), ttlMs: 60000 })
      : await fetch(`${API}/auth/me`, { headers: authHeaders() }).then(r => r.json());

    if (!data?.success) return;
    const u = data.user;
    const letter = (u.name || "U").charAt(0).toUpperCase();

    if (el("profileName")) el("profileName").value = u.name || "";
    if (el("profileIdentifier")) el("profileIdentifier").value = u.identifier || "";
    if (el("memberWelcomeName") && u.name) el("memberWelcomeName").textContent = u.name;
    if (el("welcomeText")) el("welcomeText").innerText = "Welcome, " + u.name;
    if (el("avatarText")) el("avatarText").innerText = letter;
    if (el("sidebarAvatar")) el("sidebarAvatar").innerText = letter;

    const navAv = el("navAvatar");
    if (navAv && navAv.childNodes[0]) navAv.childNodes[0].textContent = letter + " ";
    renderDashWelcomeBar(u.name);
  } catch (err) {
    console.error("Profile load error:", err);
  }
}

function renderDashWelcomeBar() {
  const bar = document.querySelector(".dash-welcome-bar");
  if (!bar) return;
  bar.innerHTML = `
    <div>
      <h2>My Applications</h2>
      <p class="dash-subtitle"><span class="live-dot"></span>Live status updates enabled</p>
    </div>
    <div class="dash-nav-btns">
      <button type="button" class="dash-nav-btn active" onclick="loadUserOrders()">Refresh</button>
      <button type="button" class="dash-nav-btn" onclick="backToPublic()">Browse Services</button>
    </div>`;
}

async function updateProfile() {
  const run = async () => {
    const pass = el("profilePassword")?.value || "";
    const confirm = el("confirmPassword")?.value || "";
    const btn = document.querySelector("#profileModal .profile-update-btn");

    const { valid } = evaluatePassword(pass);
    if (!valid) return toast("Password must be ≥6 chars with uppercase, number & symbol", "warn");
    if (pass !== confirm) return toast("Passwords do not match", "warn");

    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/change-password`, {
        method: "POST",
        headers: { "Content-Type": "application/json", Authorization: getToken() },
        body: JSON.stringify({ newPassword: pass })
      });
      const data = await res.json();
      toast(data.message || (data.success ? "Password updated" : "Update failed"), data.success ? "success" : "error");
      if (data.success) closeProfileModal();
    } catch { toast("Network error", "error"); }
    finally { setBtnLoading(btn, false, "Update Password"); }
  };

  return Core() ? Core().runExclusive("auth:changePwd", run) : run();
}

/* SERVICES CATALOG (INSTANT SWR CACHE + SKELETON + DEDUP + DEBOUNCE) */
async function loadServices() {
  if (!allUserServices.length) {
    try {
      const cachedRaw = sessionStorage.getItem("ve_swr_services");
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Array.isArray(cached?.data) && cached.data.length) {
          allUserServices = cached.data;
          buildCategoryTabs();
          renderUserServices();
        }
      }
    } catch {}
    if (!allUserServices.length) showSkeleton("services", 6, "service");
  }

  try {
    const list = Core()
      ? await Core().fetchDeduped(`${API}/services`, { ttlMs: 30000 })
      : await fetch(`${API}/services`).then(r => r.json());

    allUserServices = Array.isArray(list) ? list : [];
    try { sessionStorage.setItem("ve_swr_services", JSON.stringify({ ts: Date.now(), data: allUserServices })); } catch {}
    buildCategoryTabs();
    renderUserServices();
  } catch (err) {
    console.error("loadServices error:", err);
    if (!allUserServices.length) {
      const grid = el("services");
      if (grid) grid.innerHTML = `<p style="color:#64748B;padding:20px;">Unable to load services right now. Please try again shortly.</p>`;
    }
  }
}

function buildCategoryTabs() {
  const tabsEl = el("categoryTabs");
  if (!tabsEl) return;
  const used = new Set(allUserServices.map(s => s.category || "Government Services"));
  let html = `<button type="button" class="cat-tab ${activeUserCategory === "all" ? "active" : ""}" onclick="filterByCategory('all',this)">All Services</button>`;
  SERVICE_CATEGORIES.forEach(cat => {
    if (used.has(cat)) {
      const activeCls = activeUserCategory === cat ? "active" : "";
      html += `<button type="button" class="cat-tab ${activeCls}" onclick="filterByCategory('${cat}',this)">${cat.replace(" Services", "")}</button>`;
    }
  });
  tabsEl.innerHTML = html;
}

function filterByCategory(cat, tabEl) {
  activeUserCategory = cat;
  document.querySelectorAll(".cat-tab").forEach(t => t.classList.remove("active"));
  if (tabEl) tabEl.classList.add("active");
  renderUserServices();
}

function quickFilterCategory(cat) {
  activeUserCategory = cat;
  buildCategoryTabs();
  renderUserServices();
  smoothNav("servicesSection");
}

function getCurrentSearchQuery() {
  return (el("catalogSearchInput")?.value || el("userSearchInput")?.value || "").trim();
}

function renderUserServices() {
  const searchVal = getCurrentSearchQuery().toLowerCase();
  const grid = el("services");
  if (!grid) return;

  let filtered = [...allUserServices];
  if (activeUserCategory !== "all") {
    filtered = filtered.filter(s => (s.category || "Government Services") === activeUserCategory);
  }
  if (searchVal) {
    filtered = filtered.filter(s =>
      [s.name, s.category || "", ...(s.documents || [])].join(" ").toLowerCase().includes(searchVal)
    );
  }

  if (!filtered.length) {
    grid.innerHTML = `<p style="color:#64748B;padding:24px 4px;">No services matched${searchVal ? ` "${escHtml(searchVal)}"` : ""}.</p>`;
    return;
  }

  grid.innerHTML = "";
  const frag = document.createDocumentFragment();
  filtered.forEach(service => {
    const total = service.finalPrice || service.basePrice || 0;
    const short = (service.category || "Government Services").replace(" Services", "");
    const card = document.createElement("div");
    card.className = "service-card";
    card.onclick = () => openService(service._id);
    card.innerHTML = `
      <div class="service-card-header">
        <h3 class="service-card-name">${escHtml(service.name)}</h3>
        <span class="service-cat-badge">${escHtml(short)}</span>
      </div>
      <div class="service-card-footer">
        <span class="service-price">₹${total}</span>
        <span class="service-apply-chip">Apply →</span>
      </div>`;
    attachServicePreview(card, service);
    frag.appendChild(card);
  });
  grid.appendChild(frag);
}

/* DEBOUNCED SEARCH & AUTOCOMPLETE */
const debouncedSearchApply = Core()
  ? Core().debounce((val) => {
    buildSuggestions(val.trim());
    renderUserServices();
  }, 240)
  : (val) => { buildSuggestions(val.trim()); renderUserServices(); };

function handleSearchInput(value) {
  /* Keep navbar search & catalog search synchronized */
  const navInp = el("userSearchInput");
  const catInp = el("catalogSearchInput");
  if (navInp && navInp.value !== value) navInp.value = value;
  if (catInp && catInp.value !== value) catInp.value = value;

  const hasText = value.trim().length > 0;
  el("navSearchClear")?.classList.toggle("hidden", !hasText);
  el("catalogSearchClear")?.classList.toggle("hidden", !hasText);

  debouncedSearchApply(value);
}

function clearServiceSearch() {
  if (el("userSearchInput")) el("userSearchInput").value = "";
  if (el("catalogSearchInput")) el("catalogSearchInput").value = "";
  el("navSearchClear")?.classList.add("hidden");
  el("catalogSearchClear")?.classList.add("hidden");
  hideSuggestions();
  renderUserServices();
}

function buildSuggestions(query) {
  const box = el("searchSuggestions");
  if (!box) return;
  if (!query || query.length < 2) { hideSuggestions(); return; }

  const lq = query.toLowerCase();
  const matches = allUserServices.filter(s =>
    s.name.toLowerCase().includes(lq) || (s.category || "").toLowerCase().includes(lq)
  ).slice(0, 6);

  if (!matches.length) {
    box.innerHTML = `<div class="suggestion-empty">No matching services</div>`;
    box.classList.add("visible");
    return;
  }

  const safeRe = new RegExp(`(${query.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")})`, "gi");
  box.innerHTML = matches.map((s, i) => {
    const hl = escHtml(s.name).replace(safeRe, `<span class="suggestion-highlight">$1</span>`);
    const price = s.finalPrice || s.basePrice || 0;
    return `
      <div class="suggestion-item" data-index="${i}" data-name="${escHtml(s.name)}"
           onmousedown="selectSuggestion(this.dataset.name)">
        <span>${hl}</span>
        <span class="suggestion-price">₹${price}</span>
      </div>`;
  }).join("");
  box.classList.add("visible");
  searchSuggestionIndex = -1;
}

function selectSuggestion(name) {
  handleSearchInput(name);
  hideSuggestions();
  smoothNav("servicesSection");
}

function showSuggestions() {
  const inp = el("userSearchInput");
  if (inp?.value.trim().length >= 2) buildSuggestions(inp.value.trim());
}

function hideSuggestions() {
  const box = el("searchSuggestions");
  if (box) { box.classList.remove("visible"); box.innerHTML = ""; }
  searchSuggestionIndex = -1;
}

function hideSuggestionsDelay() { setTimeout(hideSuggestions, 180); }

function handleSearchKeydown(e) {
  const box = el("searchSuggestions");
  const items = box?.querySelectorAll(".suggestion-item") || [];
  if (e.key === "ArrowDown" && items.length) {
    e.preventDefault();
    searchSuggestionIndex = Math.min(searchSuggestionIndex + 1, items.length - 1);
  } else if (e.key === "ArrowUp" && items.length) {
    e.preventDefault();
    searchSuggestionIndex = Math.max(searchSuggestionIndex - 1, -1);
  } else if (e.key === "Enter") {
    if (searchSuggestionIndex >= 0 && items[searchSuggestionIndex]) {
      selectSuggestion(items[searchSuggestionIndex].dataset.name);
    } else {
      hideSuggestions();
      renderUserServices();
      if (document.activeElement?.id === "userSearchInput") smoothNav("servicesSection");
    }
    return;
  } else if (e.key === "Escape") {
    hideSuggestions();
    return;
  }
  items.forEach((item, i) => item.classList.toggle("active", i === searchSuggestionIndex));
}

/* SERVICE DETAIL MODAL (INSTANT HYDRATION + DEDUP) */
function _populateServiceModal(service) {
  const app = service.applicationCharge || service.basePrice || 0;
  const official = service.officialCharge || 0;
  const serv = service.serviceCharge || 0;

  if (el("modalTitle")) el("modalTitle").innerText = service.name;
  if (el("modalAppCharge")) el("modalAppCharge").innerText = app;
  if (el("modalServiceCharge")) el("modalServiceCharge").innerText = serv;
  if (el("modalPrice")) el("modalPrice").innerText = service.finalPrice || (app + serv);

  const offRow = el("officialChargeRow");
  if (official > 0) {
    if (el("modalOfficialCharge")) el("modalOfficialCharge").innerText = official;
    if (offRow) offRow.style.display = "";
  } else {
    if (el("modalOfficialCharge")) el("modalOfficialCharge").innerText = 0;
    if (offRow) offRow.style.display = "none";
  }

  if (el("modalDocs")) {
    el("modalDocs").innerHTML = (service.documents || []).length
      ? service.documents.map(d => `<li>${escHtml(d)}</li>`).join("")
      : "<li>No specific documents listed.</li>";
  }
}

async function openService(id, showUploadImmediately = false) {
  currentServiceId = id;

  el("fileUploadSection")?.classList.add("hidden");
  el("submitBtn")?.classList.add("hidden");
  el("applyBtn")?.classList.remove("hidden");
  selectedFiles = [];
  renderFileList();

  /* Render immediately from cached catalog if available (zero flicker!) */
  const cachedSvc = allUserServices.find(s => s._id === id);
  if (cachedSvc) {
    _populateServiceModal(cachedSvc);
  } else {
    if (el("modalTitle")) el("modalTitle").innerText = "Loading...";
    if (el("modalAppCharge")) el("modalAppCharge").innerText = "—";
    if (el("modalServiceCharge")) el("modalServiceCharge").innerText = "—";
    if (el("modalPrice")) el("modalPrice").innerText = "—";
    if (el("modalDocs")) el("modalDocs").innerHTML = `<li class="skel" style="height:16px;width:70%;"></li>`;
  }

  el("serviceModal")?.classList.remove("hidden");
  document.body.style.overflow = "hidden";

  if (showUploadImmediately && getToken()) revealUploadSection();

  try {
    const service = Core()
      ? await Core().fetchDeduped(`${API}/services/${id}`, { ttlMs: 30000, abortKey: "service-detail" })
      : await fetch(`${API}/services/${id}`).then(r => r.json());

    if (currentServiceId === id && service?._id) {
      _populateServiceModal(service);
    }
  } catch (err) {
    if (err?.name === "AbortError") return;
    if (!cachedSvc) {
      toast("Failed to load service details", "error");
      closeModal();
    }
  }
}

function closeModal() {
  el("serviceModal")?.classList.add("hidden");
  document.body.style.overflow = "";
  selectedFiles = [];
  currentServiceId = null;
  if (el("fileInput")) el("fileInput").value = "";
  renderFileList();
}

function handleApply() {
  if (!getToken()) {
    pendingServiceId = currentServiceId;
    closeModal();
    openLoginModal();
  } else {
    revealUploadSection();
  }
}

function revealUploadSection() {
  el("fileUploadSection")?.classList.remove("hidden");
  el("applyBtn")?.classList.add("hidden");
  el("submitBtn")?.classList.remove("hidden");
  el("fileUploadSection")?.scrollIntoView({ behavior: "smooth", block: "nearest" });
}

/* FILE UPLOAD HANDLING */
function handleFileSelect(fileList) {
  addFiles(Array.from(fileList));
  if (el("fileInput")) el("fileInput").value = "";
}
function handleFileDragOver(e) { e.preventDefault(); el("fileDropZone")?.classList.add("dragging"); }
function handleFileDragLeave(e) { e.preventDefault(); el("fileDropZone")?.classList.remove("dragging"); }
function handleFileDrop(e) {
  e.preventDefault();
  el("fileDropZone")?.classList.remove("dragging");
  addFiles(Array.from(e.dataTransfer?.files || []));
}

function addFiles(newFiles) {
  const ALLOWED = /\.(jpg|jpeg|png|heic|heif|webp|avif|pdf)$/i;
  newFiles.forEach(file => {
    const ok = file.type.startsWith("image/") || file.type === "application/pdf" || ALLOWED.test(file.name);
    if (!ok) { toast(`"${file.name}" is not a supported format`, "warn"); return; }
    const dup = selectedFiles.some(f => f.name === file.name && f.size === file.size);
    if (dup) { toast(`"${file.name}" already selected`, "warn"); return; }
    selectedFiles.push(file);
  });
  renderFileList();
}

function removeFile(index) {
  selectedFiles.splice(index, 1);
  renderFileList();
}

function renderFileList() {
  const list = el("selectedFilesList");
  if (!list) return;
  if (!selectedFiles.length) { list.innerHTML = ""; return; }
  list.innerHTML = selectedFiles.map((file, i) => {
    const isPdf = file.type === "application/pdf" || file.name.toLowerCase().endsWith(".pdf");
    const sizeKb = (file.size / 1024).toFixed(1);
    return `
      <div class="file-row" id="fileRow${i}">
        <span class="file-row-icon mono" style="font-size:11px;font-weight:700;padding:4px 6px;border-radius:6px;background:#E2E8F0;color:#0F172A;">${isPdf ? "PDF" : "IMG"}</span>
        <div class="file-row-info">
          <span class="file-row-name">${escHtml(file.name)}</span>
          <span class="file-row-size">${sizeKb} KB</span>
        </div>
        <button type="button" class="file-row-delete" onclick="removeFile(${i})" aria-label="Remove">✕</button>
      </div>`;
  }).join("");
}

async function compressImageForFastUpload(file) {
  const isRaster = /^image\/(jpeg|jpg|png|webp)$/i.test(file?.type || "");
  if (!isRaster || (file?.size || 0) < 350 * 1024) return file;

  try {
    const imgUrl = URL.createObjectURL(file);
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = imgUrl;
    }).finally(() => URL.revokeObjectURL(imgUrl));

    const maxSide = 1800;
    const scale = Math.min(1, maxSide / Math.max(img.width || 1, img.height || 1));
    const w = Math.max(1, Math.round((img.width || 1) * scale));
    const h = Math.max(1, Math.round((img.height || 1) * scale));

    const canvas = document.createElement("canvas");
    canvas.width = w;
    canvas.height = h;
    const ctx = canvas.getContext("2d");
    if (!ctx) return file;
    ctx.drawImage(img, 0, 0, w, h);

    const outType = file.type === "image/png" ? "image/webp" : "image/jpeg";
    const blob = await new Promise(resolve => canvas.toBlob(resolve, outType, 0.84));
    if (!blob || blob.size >= file.size) return file;

    const ext = outType === "image/webp" ? "webp" : "jpg";
    const baseName = String(file.name || "doc").replace(/\.[^/.]+$/, "");
    return new File([blob], `${baseName}.${ext}`, { type: outType, lastModified: Date.now() });
  } catch {
    return file;
  }
}

async function prepareFastUploadFiles(files) {
  if (!Array.isArray(files) || !files.length) return [];
  return Promise.all(files.map(compressImageForFastUpload));
}

async function submitService() {
  const run = async () => {
    if (!currentServiceId) return toast("Please select a service", "warn");
    if (!selectedFiles.length) return toast("Please attach at least one document", "warn");

    const btn = el("submitBtn");
    setBtnLoading(btn, true, selectedFiles.some(f => f.size > 350 * 1024) ? "Optimizing & Submitting..." : "Submitting...");

    try {
      const optimizedFiles = await prepareFastUploadFiles(selectedFiles);
      const fd = new FormData();
      fd.append("serviceId", currentServiceId);
      optimizedFiles.forEach(f => fd.append("documents", f));

      const res = await fetch(`${API}/orders/create`, {
        method: "POST", headers: { Authorization: getToken() }, body: fd
      });
      const data = await res.json().catch(() => ({
        success: false,
        message: res.status >= 400 ? "Unexpected field" : "Invalid server response"
      }));

      if (data.success) {
        Core()?.invalidateCache("/orders/");
        toast("Application submitted successfully", "success");
        closeModal();
        if (!el("mainPage")?.classList.contains("hidden")) loadUserOrders();
      } else if (/unexpected field/i.test(data.message || "") && selectedFiles.length > 5) {
        toast("Run local backend (npm start) or redeploy Render to upload 6+ separate files", "error");
      } else {
        toast(data.message || "Submission failed", "error");
      }
    } catch {
      toast("Upload failed. Check your connection.", "error");
    } finally {
      setBtnLoading(btn, false, "Submit Application");
    }
  };

  return Core() ? Core().runExclusive(`order:create:${currentServiceId}`, run) : run();
}

/* LIVE TRACKING & ORDERS */
function startLiveTracking() {
  stopLiveTracking();
  liveTrackingTimer = setInterval(async () => {
    if (document.hidden || el("mainPage")?.classList.contains("hidden")) return;
    await silentRefreshOrders();
  }, POLL_INTERVAL);
}

function stopLiveTracking() {
  if (liveTrackingTimer) { clearInterval(liveTrackingTimer); liveTrackingTimer = null; }
}

async function silentRefreshOrders() {
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/orders/my-orders`, { headers: authHeaders() })
      : await fetch(`${API}/orders/my-orders`, { headers: authHeaders() }).then(r => r.json());

    const orders = data.orders || [];
    window._userOrdersCache = orders;
    orders.forEach(order => {
      const existingCard = document.querySelector(`[data-order-id="${order._id}"]`);
      if (!existingCard) { loadUserOrders(); return; }
      const prevStatus = existingCard.dataset.orderStatus;
      const prevStage = existingCard.dataset.orderStage || "";
      const prevPay = existingCard.dataset.orderPay || "";
      const curStage = order.timelineStage || "Order Placed";
      const curPay = `${order.paymentStatus || "unpaid"}:${Number(order.paidAmount) || 0}`;
      if (prevStatus !== order.status || prevStage !== curStage || prevPay !== curPay) {
        existingCard.outerHTML = buildOrderCardHTML(order);
      }
    });
  } catch { /* silent */ }
}

async function loadUserOrders() {
  const box = el("userOrders");
  if (!box) return;
  showSkeleton("userOrders", 3, "order");

  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/orders/my-orders`, { headers: authHeaders() })
      : await fetch(`${API}/orders/my-orders`, { headers: authHeaders() }).then(r => r.json());

    const orders = data.orders || [];
    window._userOrdersCache = orders;
    if (!orders.length) {
      box.innerHTML = `
        <div style="grid-column:1/-1;text-align:center;padding:48px 20px;background:var(--surface,#131C2E);border:1px solid var(--border-strong,#334155);border-radius:16px;">
          <p style="font-size:15px;font-weight:600;color:var(--ink,#F8FAFC);">No applications submitted yet</p>
          <p style="font-size:13px;color:var(--ink-muted,#94A3B8);margin:6px 0 18px;">Browse services to upload your documents and track progress online.</p>
          <button type="button" class="browse-services-btn" onclick="backToPublic()">Browse Services</button>
        </div>`;
      return;
    }

    box.innerHTML = orders.map(buildOrderCardHTML).join("");
    startLiveTracking();
  } catch (err) {
    console.error("loadUserOrders error:", err);
    box.innerHTML = `<p style="color:#64748B;padding:20px;">Failed to load applications. Please refresh.</p>`;
  }
}

function buildOrderCardHTML(order) {
  let badgeColor = "#D97706", statusText = "Pending";
  if (order.status === "completed") { badgeColor = "#15803D"; statusText = "Completed"; }
  if (order.status === "rejected") { badgeColor = "#B91C1C"; statusText = "Rejected"; }

  const workFiles = Array.from(new Set([
    ...(Array.isArray(order.finalWorkFiles) ? order.finalWorkFiles : []),
    ...(order.finalWorkFile ? [order.finalWorkFile] : [])
  ].filter(Boolean))).map(u => resolveMediaURL(u, 1200));
  const stage = order.timelineStage || "Order Placed";
  const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
  const cardDet = order.cardOrderDetails || {};
  const cardTitle = isCardOrder
    ? `${cardDet.cardTitle || "Marriage Card"} (${cardDet.quantity || 1} pcs)`
    : (order.service?.name || "Service");

  const orderTotal = isCardOrder
    ? Math.max(0, Number(cardDet.totalPrice) || 0)
    : Math.max(0, Number(order.service?.finalPrice ?? ((Number(order.service?.applicationCharge || order.service?.basePrice || 0)) + Number(order.service?.serviceCharge || 0))) || 0);
  const payStatus = ["unpaid", "advance", "paid"].includes(order.paymentStatus) ? order.paymentStatus : "unpaid";
  const paidAmt = payStatus === "paid" ? orderTotal : (payStatus === "unpaid" ? 0 : Math.min(orderTotal || Infinity, Math.max(0, Number(order.paidAmount) || 0)));
  const dueAmt = payStatus === "paid" ? 0 : Math.max(0, orderTotal - paidAmt);
  const payBadgeText = payStatus === "paid"
    ? (orderTotal > 0 ? `Paid ₹${orderTotal.toLocaleString("en-IN")}` : "Paid")
    : payStatus === "advance"
      ? `Advance ₹${paidAmt.toLocaleString("en-IN")} · Due ₹${dueAmt.toLocaleString("en-IN")}`
      : (orderTotal > 0 ? `Due ₹${orderTotal.toLocaleString("en-IN")}` : "Unpaid");

  return `
    <div class="order-card-small"
         data-order-id="${order._id}"
         data-order-status="${order.status}"
         data-order-stage="${escHtml(stage)}"
         data-order-pay="${payStatus}:${paidAmt}">
      <div style="display:flex;align-items:center;gap:10px;">
        ${isCardOrder && cardDet.imageUrl ? `<img class="sc-order-thumb" src="${resolveMediaURL(cardDet.imageUrl, 240)}" alt="Card">` : ""}
        <div>
          <h3>${escHtml(cardTitle)}</h3>
          <small class="order-card-date">${new Date(order.createdAt).toLocaleString()}</small>
        </div>
      </div>
      ${isCardOrder ? `<p class="sc-order-meta-line">Size: <strong>${escHtml(cardDet.actualSize || "Standard")}</strong>${order.status !== "rejected" ? ` · Total: <strong>₹${orderTotal.toLocaleString("en-IN")}</strong>` : ""}</p>` : ""}
      ${isCardOrder && cardDet.printNotes ? `<p class="sc-order-meta-line">Print Notes: ${escHtml(cardDet.printNotes)}</p>` : ""}
      <div>
        <span class="status-badge" style="background:${badgeColor};">${statusText}</span>
        ${order.status !== "rejected" ? `<span class="user-pay-pill ${payStatus}">${escHtml(payBadgeText)}</span>` : ""}
      </div>
      ${order.reason ? `<p class="order-reject-reason">Reason: ${escHtml(order.reason)}</p>` : ""}
      ${buildTimelineHTML(order)}
      <div class="order-right">
        ${workFiles.map((fwUrl, wi) => {
    const suffix = workFiles.length > 1 ? ` ${wi + 1}` : "";
    const safeUrl = escHtml(fwUrl);
    return `
            <button type="button" class="download-work-btn" data-url="${safeUrl}" data-label="Download${suffix}" onclick="downloadWorkFile(this.dataset.url, 'document-${wi + 1}', this)">
              <svg class="dw-icon" width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">
                <path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/>
                <polyline points="7 10 12 15 17 10"/>
                <line x1="12" y1="15" x2="12" y2="3"/>
              </svg>
              <span>Download${suffix}</span>
            </button>`;
  }).join("")}
        ${order.status === "completed" ? `<button type="button" class="invoice-btn" onclick="downloadInvoice('${order._id}')">Download Invoice</button>` : ""}
      </div>
    </div>`;
}

async function downloadWorkFile(url, baseName = "document", btn = null) {
  if (!url) return;
  const origLabel = btn?.dataset?.label || "Download";
  const labelSpan = btn?.querySelector("span");
  if (btn) {
    btn.disabled = true;
    btn.classList.add("is-downloading");
    if (labelSpan) labelSpan.textContent = "Downloading...";
  }

  try {
    const cleanUrl = url.split("?")[0];
    const extMatch = cleanUrl.match(/\.([a-zA-Z0-9]{2,6})$/);
    const ext = extMatch ? extMatch[1].toLowerCase() : "pdf";
    const filename = `${baseName}.${ext}`;

    const resp = await fetch(url);
    if (!resp.ok) throw new Error("Fetch blocked");
    const blob = await resp.blob();
    const objUrl = URL.createObjectURL(blob);
    const a = document.createElement("a");
    a.href = objUrl;
    a.download = filename;
    document.body.appendChild(a);
    a.click();
    a.remove();
    setTimeout(() => URL.revokeObjectURL(objUrl), 2500);
    toast("Document downloaded", "success");
  } catch {
    const attachUrl = url.includes("res.cloudinary.com") && url.includes("/upload/") && !url.includes("/fl_attachment")
      ? url.replace("/upload/", "/upload/fl_attachment/")
      : url;
    const a = document.createElement("a");
    a.href = attachUrl;
    a.download = baseName;
    a.target = "_blank";
    a.rel = "noopener noreferrer";
    document.body.appendChild(a);
    a.click();
    a.remove();
  } finally {
    if (btn) {
      btn.classList.remove("is-downloading");
      btn.classList.add("is-done");
      if (labelSpan) labelSpan.textContent = "Downloaded";
      setTimeout(() => {
        btn.classList.remove("is-done");
        btn.disabled = false;
        if (labelSpan) labelSpan.textContent = origLabel;
      }, 1500);
    }
  }
}

function buildTimelineHTML(order) {
  if (order.status === "rejected") {
    return `
      <div class="order-timeline">
        <div style="display:flex;align-items:center;gap:8px;">
          <div class="tl-dot rejected"></div>
          <span style="font-size:12px;color:#B91C1C;font-weight:700;">Application Rejected</span>
        </div>
      </div>`;
  }

  const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
  const stages = isCardOrder ? CARD_TIMELINE_STAGES : TIMELINE_STAGES;
  const stage = order.timelineStage || "Order Placed";
  const idx = Math.max(0, stages.indexOf(stage));

  let html = `<div class="order-timeline"><div class="timeline-stages">`;
  stages.forEach((s, i) => {
    const done = i < idx;
    const active = i === idx;
    html += `
      <div class="tl-step">
        <div class="tl-dot ${done ? "done" : active ? "active" : ""}"></div>
        <div class="tl-label ${done ? "done" : active ? "active" : ""}">${s}</div>
      </div>`;
    if (i < stages.length - 1) html += `<div class="tl-connector ${done ? "done" : ""}"></div>`;
  });
  return html + `</div></div>`;
}

/* INVOICE DOWNLOAD (INSTANT 1-PAGE BRANDED PDF + SERVER FALLBACK) ─ */
async function _loadLogoDataUrl(src = "./logo.png") {
  try {
    const img = await new Promise((resolve, reject) => {
      const i = new Image();
      i.crossOrigin = "anonymous";
      i.onload = () => resolve(i);
      i.onerror = reject;
      i.src = src;
    });
    const cvs = document.createElement("canvas");
    cvs.width = 160;
    cvs.height = 160;
    cvs.getContext("2d").drawImage(img, 0, 0, 160, 160);
    return cvs.toDataURL("image/png");
  } catch {
    return null;
  }
}

async function buildClientInvoicePdf(order) {
  const { jsPDF } = window.jspdf || {};
  if (!jsPDF || !order) return null;

  const SHOP = {
    name: "Verma Enterprises",
    tagline: "Authorised Digital Seva & CSC Centre",
    address1: "Dasarthapur Chowk, Mangalpur Road",
    address2: "West Champaran, Bihar — 845105",
    phone: "+91 95468 53220",
    telHref: "tel:+919546853220",
    waHref: "https://wa.me/919546853220",
    email: "vermaenterprises220@gmail.com",
    mailHref: "mailto:vermaenterprises220@gmail.com",
    website: "https://vermaenterprises.vercel.app/",
    hours: "Mon–Sun · 10:00 AM – 7:00 PM"
  };

  const service = order.service || {};
  const cardDetails = order.cardOrderDetails || {};
  const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(cardDetails.cardTitle));
  const userName = order.user?.name || el("profileName")?.value || "Customer";
  const userContact = order.user?.identifier || el("profileIdentifier")?.value || "N/A";
  const invoiceDate = new Date(order.updatedAt || order.createdAt || Date.now());
  const createdDate = new Date(order.createdAt || Date.now());
  const orderShort = String(order._id || "000000").slice(-6).toUpperCase();
  const invoiceNo = `VE-${invoiceDate.getFullYear()}-${orderShort}`;

  const appCharge = isCardOrder
    ? Number(cardDetails.totalPrice ?? 0)
    : Number(service.applicationCharge ?? service.basePrice ?? 0);
  const servCharge = isCardOrder ? 0 : Number(service.serviceCharge ?? 0);
  const total = isCardOrder
    ? Number(cardDetails.totalPrice ?? appCharge)
    : Number(service.finalPrice ?? (appCharge + servCharge));
  const payStatus = ["unpaid", "advance", "paid"].includes(order.paymentStatus) ? order.paymentStatus : "unpaid";
  const paidAmt = payStatus === "paid" ? total : (payStatus === "unpaid" ? 0 : Math.min(total, Math.max(0, Number(order.paidAmount) || 0)));
  const dueAmt = payStatus === "paid" ? 0 : Math.max(0, total - paidAmt);

  const doc = new jsPDF({ unit: "pt", format: "a4" });
  const W = doc.internal.pageSize.getWidth();   // 595.28
  const H = doc.internal.pageSize.getHeight();  // 841.89
  const M = 42;
  const CW = W - M * 2;

  doc.setProperties({
    title: `Invoice ${invoiceNo} — ${SHOP.name}`,
    author: SHOP.name,
    subject: `Service Invoice for ${isCardOrder ? (cardDetails.cardTitle || "Marriage Card") : (service.name || "Digital Service")}`
  });

  const drawLinkText = (text, x, y, url, underline = true) => {
    doc.textWithLink(text, x, y, { url });
    if (underline) {
      const tw = doc.getTextWidth(text);
      doc.setLineWidth(0.5);
      doc.line(x, y + 1.8, x + tw, y + 1.8);
    }
  };

  /* ── 1. HEADER BAND ── */
  doc.setFillColor(9, 14, 26);
  doc.rect(0, 0, W, 118, "F");
  doc.setFillColor(20, 184, 166);
  doc.rect(0, 115, W, 3, "F");

  const logoUrl = await _loadLogoDataUrl("./logo.png");
  const textX = logoUrl ? M + 58 : M;
  if (logoUrl) {
    doc.addImage(logoUrl, "PNG", M, 28, 46, 46);
  }

  doc.setFont("helvetica", "bold").setFontSize(19).setTextColor(255, 255, 255);
  doc.text("VERMA ENTERPRISES", textX, 44);

  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(94, 234, 212);
  doc.text(SHOP.tagline, textX, 61);

  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(147, 197, 253);
  doc.setDrawColor(147, 197, 253);
  doc.textWithLink(SHOP.website, textX, 76, { url: SHOP.website });
  doc.setLineWidth(0.5);
  doc.line(textX, 77.8, textX + doc.getTextWidth(SHOP.website), 77.8);

  doc.setFont("helvetica", "bold").setFontSize(20).setTextColor(20, 184, 166);
  doc.text("INVOICE", W - M, 44, { align: "right" });

  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(248, 250, 252);
  doc.text(`#${invoiceNo}`, W - M, 62, { align: "right" });

  doc.setFont("helvetica", "normal").setFontSize(8.5).setTextColor(203, 213, 225);
  doc.text(`Date: ${invoiceDate.toLocaleDateString("en-IN", { day: "2-digit", month: "short", year: "numeric" })}`, W - M, 76, { align: "right" });

  if (payStatus === "paid") {
    doc.setFillColor(6, 95, 70);
    doc.roundedRect(W - M - 102, 84, 102, 18, 9, 9, "F");
    doc.setFont("helvetica", "bold").setFontSize(7.8).setTextColor(167, 243, 208);
    doc.text("PAID · COMPLETED", W - M - 51, 96, { align: "center" });
  } else if (payStatus === "advance") {
    doc.setFillColor(76, 29, 149);
    doc.roundedRect(W - M - 102, 84, 102, 18, 9, 9, "F");
    doc.setFont("helvetica", "bold").setFontSize(7.8).setTextColor(221, 214, 254);
    doc.text("ADVANCE PAID", W - M - 51, 96, { align: "center" });
  } else {
    doc.setFillColor(154, 52, 18);
    doc.roundedRect(W - M - 102, 84, 102, 18, 9, 9, "F");
    doc.setFont("helvetica", "bold").setFontSize(7.8).setTextColor(254, 215, 170);
    doc.text("UNPAID · DUE", W - M - 51, 96, { align: "center" });
  }

  /* ── 2. TWO INFO CARDS ── */
  const cardY = 136;
  const cardH = 108;
  const cardW = (CW - 14) / 2;

  doc.setFillColor(248, 250, 252).setDrawColor(203, 213, 225).setLineWidth(0.8);
  doc.roundedRect(M, cardY, cardW, cardH, 8, 8, "FD");
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(15, 118, 110);
  doc.text("BILLED TO CUSTOMER", M + 14, cardY + 20);
  doc.setFont("helvetica", "bold").setFontSize(12).setTextColor(15, 23, 42);
  doc.text(String(userName).slice(0, 34), M + 14, cardY + 38);
  doc.setFont("helvetica", "normal").setFontSize(9.5).setTextColor(51, 65, 85);
  doc.text(`Contact: ${String(userContact).slice(0, 34)}`, M + 14, cardY + 56);
  doc.setFontSize(8.5).setTextColor(100, 116, 139);
  doc.text(`Order Ref: ${String(order._id || invoiceNo).slice(0, 30)}`, M + 14, cardY + 73);
  doc.text(`Stage: ${String(order.timelineStage || "Completed")}`, M + 14, cardY + 88);

  const rightX = M + cardW + 14;
  doc.setFillColor(248, 250, 252).setDrawColor(203, 213, 225);
  doc.roundedRect(rightX, cardY, cardW, cardH, 8, 8, "FD");
  doc.setFont("helvetica", "bold").setFontSize(8).setTextColor(15, 118, 110);
  doc.text("ISSUED BY / SERVICE CENTRE", rightX + 14, cardY + 20);
  doc.setFont("helvetica", "bold").setFontSize(11).setTextColor(15, 23, 42);
  doc.text(SHOP.name, rightX + 14, cardY + 37);
  doc.setFont("helvetica", "normal").setFontSize(8.8).setTextColor(51, 65, 85);
  doc.text(SHOP.address1, rightX + 14, cardY + 53);
  doc.text(SHOP.address2, rightX + 14, cardY + 66);

  doc.setFont("helvetica", "bold").setFontSize(8.8).setTextColor(15, 118, 110);
  doc.setDrawColor(15, 118, 110);
  drawLinkText(`Phone: ${SHOP.phone}`, rightX + 14, cardY + 82, SHOP.telHref, true);

  doc.setFont("helvetica", "normal").setFontSize(8.8).setTextColor(37, 99, 235);
  doc.setDrawColor(37, 99, 235);
  drawLinkText(`Email: ${SHOP.email}`, rightX + 14, cardY + 96, SHOP.mailHref, true);

  /* ── 3. ITEMIZED TABLE ── */
  const tblY = 264;
  doc.setFillColor(15, 23, 42);
  doc.roundedRect(M, tblY, CW, 28, 6, 6, "F");
  doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(226, 232, 240);
  doc.text("#", M + 12, tblY + 17);
  doc.text("SERVICE & FEE DESCRIPTION", M + 38, tblY + 17);
  doc.text("CATEGORY", M + 310, tblY + 17);
  doc.text("AMOUNT", W - M - 12, tblY + 17, { align: "right" });

  const svcName = (isCardOrder
    ? `${cardDetails.cardTitle || "Marriage Card"} (${cardDetails.quantity || 1} pcs)`
    : String(service.name || "Digital Seva Application")).slice(0, 48);
  const svcCat = (isCardOrder
    ? `Size: ${cardDetails.actualSize || "Standard"}`
    : String(service.category || "Digital Services")).slice(0, 22);

  const r1Y = tblY + 30;
  doc.setFillColor(255, 255, 255).rect(M, r1Y, CW, 36, "F");
  doc.setDrawColor(226, 232, 240).setLineWidth(0.6).line(M, r1Y + 36, W - M, r1Y + 36);
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(100, 116, 139).text("01", M + 12, r1Y + 21);
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(15, 23, 42).text(svcName, M + 38, r1Y + 16);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(100, 116, 139).text("Application / Official Form Fee", M + 38, r1Y + 28);
  doc.setFontSize(8.5).setTextColor(71, 85, 105).text(svcCat, M + 310, r1Y + 21);
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(15, 23, 42).text(`Rs. ${appCharge.toLocaleString("en-IN")}`, W - M - 12, r1Y + 21, { align: "right" });

  const r2Y = r1Y + 37;
  doc.setFillColor(248, 250, 252).rect(M, r2Y, CW, 36, "F");
  doc.setDrawColor(203, 213, 225).setLineWidth(0.8).line(M, r2Y + 36, W - M, r2Y + 36);
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(100, 116, 139).text("02", M + 12, r2Y + 21);
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(15, 23, 42).text("Service & Document Verification Fee", M + 38, r2Y + 16);
  doc.setFont("helvetica", "normal").setFontSize(8).setTextColor(100, 116, 139).text("Form Filing, Scanning, Processing & Live Tracking", M + 38, r2Y + 28);
  doc.setFontSize(8.5).setTextColor(71, 85, 105).text("Service Fee", M + 310, r2Y + 21);
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(15, 23, 42).text(`Rs. ${servCharge.toLocaleString("en-IN")}`, W - M - 12, r2Y + 21, { align: "right" });

  /* ── 4. TOTALS SUMMARY & SUPPORT BOX ── */
  const sumY = 424;
  doc.setFillColor(240, 253, 250).setDrawColor(153, 246, 228);
  doc.roundedRect(M, sumY, 265, 88, 8, 8, "FD");
  doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(15, 118, 110);
  doc.text("VERIFICATION & SUPPORT DETAILS", M + 12, sumY + 18);
  doc.setFont("helvetica", "normal").setFontSize(8.3).setTextColor(19, 78, 74);
  doc.text(`Order Placed: ${createdDate.toLocaleString("en-IN")}`, M + 12, sumY + 35);
  doc.text(`Completed On: ${invoiceDate.toLocaleString("en-IN")}`, M + 12, sumY + 49);
  doc.text(`Working Hours: ${SHOP.hours}`, M + 12, sumY + 63);
  doc.setFont("helvetica", "bold").setFontSize(8.3).setTextColor(15, 118, 110).setDrawColor(15, 118, 110);
  drawLinkText(`WhatsApp Help: ${SHOP.phone}`, M + 12, sumY + 78, SHOP.waHref, true);

  const totX = W - M - 230;
  doc.setFont("helvetica", "normal").setFontSize(8.6).setTextColor(71, 85, 105);
  doc.text("Application Charge", totX, sumY + 6);
  doc.text(`Rs. ${appCharge.toLocaleString("en-IN")}`, totX + 230, sumY + 6, { align: "right" });
  doc.text("Service Charge", totX, sumY + 21);
  doc.text(`Rs. ${servCharge.toLocaleString("en-IN")}`, totX + 230, sumY + 21, { align: "right" });
  doc.text("Amount Paid", totX, sumY + 36);
  doc.setFont("helvetica", "bold").setTextColor(paidAmt > 0 ? 4 : 100, paidAmt > 0 ? 120 : 116, paidAmt > 0 ? 87 : 139);
  doc.text(`Rs. ${paidAmt.toLocaleString("en-IN")}`, totX + 230, sumY + 36, { align: "right" });
  doc.setFont("helvetica", "normal").setTextColor(71, 85, 105);
  doc.text("Balance Due", totX, sumY + 51);
  doc.setFont("helvetica", "bold").setTextColor(dueAmt > 0 ? 180 : 4, dueAmt > 0 ? 83 : 120, dueAmt > 0 ? 9 : 87);
  doc.text(`Rs. ${dueAmt.toLocaleString("en-IN")}`, totX + 230, sumY + 51, { align: "right" });

  doc.setFillColor(10, 9, 16).roundedRect(totX, sumY + 60, 230, 40, 8, 8, "F");
  const totBoxLabel = payStatus === "paid" ? "TOTAL PAID" : (payStatus === "advance" ? "BALANCE DUE" : "UNPAID · DUE");
  const totBoxVal = payStatus === "paid" ? total : dueAmt;
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(255, 255, 255);
  doc.text(totBoxLabel, totX + 12, sumY + 84);
  doc.setFont("helvetica", "bold").setFontSize(14);
  if (payStatus === "paid") doc.setTextColor(20, 184, 166);
  else doc.setTextColor(255, 91, 31);
  doc.text(`Rs. ${totBoxVal.toLocaleString("en-IN")}`, totX + 218, sumY + 84, { align: "right" });

  /* ── 5. PORTAL LINK & SIGNATORY ── */
  const sigY = 560;
  doc.setDrawColor(226, 232, 240).setLineWidth(0.8).line(M, sigY, W - M, sigY);
  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(15, 23, 42);
  doc.text("Track orders & use free PDF / photo tools anytime online:", M, sigY + 24);
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(37, 99, 235).setDrawColor(37, 99, 235);
  drawLinkText(SHOP.website, M, sigY + 41, SHOP.website, true);
  doc.setFont("helvetica", "normal").setFontSize(8.2).setTextColor(100, 116, 139);
  doc.text("This is a computer-generated verified receipt from Verma Enterprises.", M, sigY + 60);

  doc.setDrawColor(148, 163, 184).roundedRect(W - M - 175, sigY + 14, 175, 60, 8, 8, "S");
  doc.setFont("helvetica", "bold").setFontSize(9.5).setTextColor(15, 23, 42);
  doc.text("Authorised Signatory", W - M - 87.5, sigY + 34, { align: "center" });
  doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(15, 118, 110);
  doc.text("Verma Enterprises", W - M - 87.5, sigY + 49, { align: "center" });
  doc.setFont("helvetica", "normal").setFontSize(7.8).setTextColor(100, 116, 139);
  doc.text("Digitally Verified · CSC Desk", W - M - 87.5, sigY + 62, { align: "center" });

  /* ── 6. ANCHORED FOOTER BAR ── */
  const footY = H - 82;
  doc.setFillColor(9, 14, 26).rect(0, footY, W, 82, "F");
  doc.setFillColor(20, 184, 166).rect(0, footY, W, 2.5, "F");

  doc.setFont("helvetica", "bold").setFontSize(9).setTextColor(255, 255, 255);
  doc.text("Thank you for choosing Verma Enterprises — Digital Seva & CSC Centre", W / 2, footY + 21, { align: "center" });

  const linkY = footY + 42;
  doc.setFont("helvetica", "bold").setFontSize(8.5).setTextColor(94, 234, 212).setDrawColor(94, 234, 212);
  drawLinkText("Website: vermaenterprises.vercel.app", M + 10, linkY, SHOP.website, true);
  drawLinkText(`Call / WhatsApp: ${SHOP.phone}`, M + 195, linkY, SHOP.telHref, true);
  drawLinkText(SHOP.email, M + 360, linkY, SHOP.mailHref, true);

  doc.setFont("helvetica", "normal").setFontSize(8.2).setTextColor(148, 163, 184);
  doc.text(`${SHOP.address1}, ${SHOP.address2}   |   ${SHOP.hours}`, W / 2, footY + 62, { align: "center" });

  return { blob: doc.output("blob"), filename: `VermaEnterprises-Invoice-${invoiceNo}.pdf` };
}

async function downloadInvoice(orderId) {
  const run = async () => {
    try {
      Core()?.invalidateCache("/orders/");
      let latestOrder = null;
      try {
        const latestRes = await fetch(`${API}/orders/my-orders`, { headers: authHeaders() });
        const latestData = await latestRes.json().catch(() => null);
        if (Array.isArray(latestData?.orders)) {
          window._userOrdersCache = latestData.orders;
          latestOrder = latestData.orders.find(o => String(o._id) === String(orderId)) || null;
        }
      } catch {}

      const cachedOrder = latestOrder || (window._userOrdersCache || []).find(o => String(o._id) === String(orderId));
      if (cachedOrder && cachedOrder.status === "rejected") {
        toast("Invoice is not available for rejected orders", "warn");
        return;
      }
      if (cachedOrder && window.jspdf?.jsPDF) {
        toast("Generating 1-page invoice...", "info");
        const built = await buildClientInvoicePdf(cachedOrder);
        if (built?.blob) {
          const url = URL.createObjectURL(built.blob);
          const a = document.createElement("a");
          a.href = url;
          a.download = built.filename;
          a.click();
          setTimeout(() => URL.revokeObjectURL(url), 1500);
          toast("Invoice downloaded", "success");
          return;
        }
      }

      /* Server queue fallback */
      const qRes = await fetch(`${API}/orders/invoice/${orderId}/queue`, {
        method: "POST",
        headers: authHeaders()
      });

      if (qRes.ok && window.VETaskQueue) {
        const qData = await qRes.json();
        if (qData.jobId) {
          toast("Invoice queued for generation...", "info");
          await window.VETaskQueue.trackBackendJob({
            jobId: qData.jobId,
            title: `Invoice PDF (#${String(orderId).slice(-6).toUpperCase()})`,
            token: getToken(),
            apiBase: API
          });
          toast("Invoice downloaded", "success");
          return;
        }
      }

      toast("Generating invoice...", "info");
      const res = await fetch(`${API}/orders/invoice/${orderId}`, { headers: authHeaders() });
      if (!res.ok) {
        const e = await res.json().catch(() => ({}));
        return toast(e.message || "Invoice failed", "error");
      }
      const blob = await res.blob();
      const url = URL.createObjectURL(blob);
      const a = document.createElement("a");
      a.href = url;
      a.download = `VermaEnterprises-Invoice-${orderId}.pdf`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
    } catch (err) {
      console.error("Invoice error:", err);
      toast("Failed to generate invoice", "error");
    }
  };

  return Core() ? Core().runExclusive(`invoice:${orderId}`, run) : run();
}

/* PASSWORD STRENGTH & FORGOT PASSWORD */
function evaluatePassword(pwd) {
  if (!pwd) return { valid: false, strength: -1, label: "" };
  const hasUpper = /[A-Z]/.test(pwd);
  const hasLower = /[a-z]/.test(pwd);
  const hasDigit = /\d/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);
  const longEnough = pwd.length >= 6;
  const valid = hasUpper && hasDigit && hasSpecial && longEnough;
  const score = [hasUpper, hasLower, hasDigit, hasSpecial, longEnough, pwd.length >= 10].filter(Boolean).length;
  let strength = 0, label = "Weak";
  if (score > 4) { strength = 2; label = "Strong"; }
  else if (score > 2) { strength = 1; label = "Medium"; }
  return { valid, strength, label };
}

function checkForgotPwdStrength(pwd) { _renderStrengthBar("forgotStrengthBar", "forgotStrengthMsg", pwd); }
function checkProfilePwdStrength(pwd) { _renderStrengthBar("profileStrengthBar", "profileStrengthMsg", pwd); }
function checkAdminForgotPwdStrength(pwd) { _renderStrengthBar("adminForgotStrengthBar", "adminForgotStrengthMsg", pwd); }

function _renderStrengthBar(barId, msgId, pwd) {
  const bar = el(barId);
  const msg = el(msgId);
  if (!bar && !msg) return;
  if (!pwd) {
    if (bar) bar.style.width = "0%";
    if (msg) msg.textContent = "";
    return;
  }
  const { strength, label, valid } = evaluatePassword(pwd);
  const widths = ["33%", "66%", "100%"];
  const colors = ["#DC2626", "#D97706", "#15803D"];
  if (bar) { bar.style.width = widths[strength] || "33%"; bar.style.background = colors[strength] || colors[0]; }
  const hints = [];
  if (!/[A-Z]/.test(pwd)) hints.push("uppercase letter");
  if (!/\d/.test(pwd)) hints.push("number");
  if (!/[^A-Za-z0-9]/.test(pwd)) hints.push("special char");
  if (pwd.length < 6) hints.push("6+ chars");
  if (msg) {
    msg.textContent = valid ? `${label} password` : `${label} — add: ${hints.join(", ")}`;
    msg.style.color = colors[strength] || colors[0];
  }
}

function openForgotModal() {
  closeAdminForgot();
  closeLoginModal();
  ["fpName", "fpIdentifier", "fpNewPassword", "fpConfirmPassword"].forEach(id => { if (el(id)) el(id).value = ""; });
  if (el("forgotStrengthBar")) el("forgotStrengthBar").style.width = "0%";
  if (el("forgotStrengthMsg")) el("forgotStrengthMsg").textContent = "";
  el("forgotBox")?.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}
function closeForgot() { el("forgotBox")?.classList.add("hidden"); document.body.style.overflow = ""; }

async function userResetPassword() {
  const run = async () => {
    const name = el("fpName")?.value.trim() || "";
    const identifier = el("fpIdentifier")?.value.trim() || "";
    const newPassword = el("fpNewPassword")?.value || "";
    const confirm = el("fpConfirmPassword")?.value || "";
    const btn = el("forgotResetBtn");

    if (!name || !identifier) return toast("Please enter name and registered contact", "warn");
    if (!evaluatePassword(newPassword).valid) return toast("Password doesn't meet complexity rules", "warn");
    if (newPassword !== confirm) return toast("Passwords do not match", "warn");

    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/reset-password`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ identifier, name, newPassword })
      });
      const data = await res.json();
      if (data.success) {
        toast("Password reset successful. Sign in now.", "success");
        closeForgot();
        openLoginModal();
      } else {
        toast(data.message || "Verification failed", "error");
      }
    } catch { toast("Network error", "error"); }
    finally { setBtnLoading(btn, false, "Reset Password"); }
  };

  return Core() ? Core().runExclusive("auth:userReset", run) : run();
}

function openAdminResetModal() { closeForgot(); closeLoginModal(); el("adminForgotBox")?.classList.remove("hidden"); document.body.style.overflow = "hidden"; }
function closeAdminForgot() {
  el("adminForgotBox")?.classList.add("hidden");
  document.body.style.overflow = "";
  ["adminFpIdentifier", "adminFpOtp", "adminFpNewPassword", "adminFpConfirmPassword"].forEach(id => { if (el(id)) el(id).value = ""; });
}

async function sendAdminForgotOtp() {
  const run = async () => {
    const identifier = el("adminFpIdentifier")?.value.trim() || "";
    if (!identifier) return toast("Please enter admin email", "warn");
    const btn = el("adminSendOtpBtn");
    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/admin-forgot-otp`, {
        method: "POST", headers: jsonHeaders(), body: JSON.stringify({ identifier })
      });
      const data = await res.json();
      toast(data.message || "OTP dispatched", data.success ? "success" : "error");
    } catch { toast("Network error", "error"); }
    finally { setBtnLoading(btn, false, "Send OTP to Email"); }
  };

  return Core() ? Core().runExclusive("auth:adminOtp", run) : run();
}

async function resetAdminPassword() {
  const run = async () => {
    const identifier = el("adminFpIdentifier")?.value.trim() || "";
    const otp = el("adminFpOtp")?.value.trim() || "";
    const newPassword = el("adminFpNewPassword")?.value || "";
    const confirm = el("adminFpConfirmPassword")?.value || "";
    const btn = el("adminForgotResetBtn");

    if (!identifier || !otp || !newPassword) return toast("Complete all fields", "warn");
    if (!/^\d{7}$/.test(otp)) return toast("Enter a valid 7-digit OTP", "warn");
    if (confirm && newPassword !== confirm) return toast("Passwords do not match", "warn");

    setBtnLoading(btn, true);
    try {
      const res = await fetch(`${API}/auth/admin-forgot-reset`, {
        method: "POST", headers: jsonHeaders(),
        body: JSON.stringify({ identifier, otp, newPassword })
      });
      const data = await res.json();
      toast(data.message, data.success ? "success" : "error");
      if (data.success) closeAdminForgot();
    } catch { toast("Network error", "error"); }
    finally { setBtnLoading(btn, false, "Reset Password"); }
  };

  return Core() ? Core().runExclusive("auth:adminReset", run) : run();
}

/* HERO STATS COUNTER */
const SERVICES_BASE = 500;

async function fetchHeroStats() {
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/orders/stats`, { ttlMs: 30000 })
      : await fetch(`${API}/orders/stats`).then(r => r.json());

    if (!data?.success) return;
    const displayCount = SERVICES_BASE + (data.stats?.completed || 0);
    const num = el("heroServicesDoneCount");
    if (num) {
      num.dataset.counted = "1";
      countUpTo(num, displayCount, "+", 1200);
    }
  } catch { /* silent fallback */ }
}

function countUpTo(elem, target, suffix = "", duration = 1200) {
  if (!elem) return;
  const startTime = performance.now();
  function step(now) {
    const progress = Math.min((now - startTime) / duration, 1);
    const eased = 1 - Math.pow(1 - progress, 3);
    elem.textContent = Math.round(eased * target) + suffix;
    if (progress < 1) requestAnimationFrame(step);
    else elem.textContent = target + suffix;
  }
  requestAnimationFrame(step);
}

function initStatCounters() {
  const num = el("heroServicesDoneCount");
  if (!num || num.dataset.counted) return;
  const observer = new IntersectionObserver(entries => {
    entries.forEach(entry => {
      if (entry.isIntersecting && !num.dataset.counted) {
        num.dataset.counted = "1";
        countUpTo(num, SERVICES_BASE, "+", 1000);
        observer.disconnect();
      }
    });
  }, { threshold: 0.5 });
  observer.observe(num);
}

/* SERVICE QUICK PREVIEW POPUP */
let _previewEl = null, _previewTimer = null, _previewVisible = false;

function _getPreviewEl() {
  if (!_previewEl) {
    _previewEl = document.createElement("div");
    _previewEl.className = "svc-preview";
    _previewEl.addEventListener("mousedown", e => e.stopPropagation());
    document.body.appendChild(_previewEl);
  }
  return _previewEl;
}

function _showPreview(card, service) {
  clearTimeout(_previewTimer);
  const popup = _getPreviewEl();
  const total = service.finalPrice || service.basePrice || 0;
  const docs = (service.documents || []).slice(0, 5);

  popup.innerHTML = `
    <div class="svc-preview__name">${escHtml(service.name)}</div>
    <div class="svc-preview__price">₹${total}</div>
    ${docs.length ? `
      <div class="svc-preview__docs-label">Required Documents</div>
      <div class="svc-preview__docs">
        ${docs.map(d => `<span class="svc-preview__doc">${escHtml(d)}</span>`).join("")}
        ${(service.documents?.length || 0) > 5 ? `<span class="svc-preview__doc">+${service.documents.length - 5} more</span>` : ""}
      </div>` : ""}
    <div class="svc-preview__hint">Click card to apply online</div>`;

  _repositionPreview(card, popup);
  popup.classList.add("visible");
  _previewVisible = true;
}

function _repositionPreview(card, popup) {
  const rect = card.getBoundingClientRect();
  const popupW = 260;
  const popupH = popup.offsetHeight || 160;
  let left = Math.max(8, Math.min(rect.left + rect.width / 2 - popupW / 2, window.innerWidth - popupW - 8));
  const top = rect.top >= popupH + 12 ? rect.top - popupH - 10 : Math.min(rect.bottom + 10, window.innerHeight - popupH - 8);
  popup.style.left = left + "px";
  popup.style.top = top + "px";
}

function _hidePreview() {
  _previewTimer = setTimeout(() => {
    if (_previewEl) { _previewEl.classList.remove("visible"); _previewVisible = false; }
  }, 90);
}

function attachServicePreview(card, service) {
  if (window.matchMedia("(hover: none)").matches) return;
  card.addEventListener("mouseenter", () => _showPreview(card, service));
  card.addEventListener("mouseleave", _hidePreview);
  const popup = _getPreviewEl();
  popup.addEventListener("mouseenter", () => clearTimeout(_previewTimer));
  popup.addEventListener("mouseleave", _hidePreview);
}

window.addEventListener("scroll", () => { if (_previewVisible) _hidePreview(); }, { passive: true });

// Shaadi / Marriage Cards showcase slider and direct order modal
let allMarriageCards = [];
let filteredMarriageCards = [];
let activeCardSample = null;
let pendingCardOrderId = null;
let selectedCardMatterFiles = [];
let sliderAutoPlaying = true;
let sliderOffsetPx = 0;
let sliderRafId = null;
let sliderPausedByHover = false;

function computeCardPriceTotal(card, qty) {
  if (!card) return 0;
  const q = Math.max(1, Number(qty) || 1);
  const p = Math.max(0, Number(card.price) || 0);
  if (card.priceUnit === "per 50 cards") return Math.round((p / 50) * q);
  if (card.priceUnit === "per 100 cards") return Math.round((p / 100) * q);
  return Math.round(p * q);
}

async function loadMarriageCards(force = false) {
  const track = el("shaadiCardsTrack");
  if (!track) return;
  if (force) Core()?.invalidateCache("/cards");
  else if (!allMarriageCards.length) {
    try {
      const cachedRaw = sessionStorage.getItem("ve_swr_cards");
      if (cachedRaw) {
        const cached = JSON.parse(cachedRaw);
        if (Array.isArray(cached?.data) && cached.data.length) {
          allMarriageCards = cached.data;
          filteredMarriageCards = [...allMarriageCards];
          renderShaadiCardsSlider();
        }
      }
    } catch {}
  }

  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/cards`, { ttlMs: force ? 0 : 20000 })
      : await fetch(`${API}/cards`).then(r => r.json());

    allMarriageCards = Array.isArray(data?.cards) ? data.cards : [];
    try { sessionStorage.setItem("ve_swr_cards", JSON.stringify({ ts: Date.now(), data: allMarriageCards })); } catch {}
    filteredMarriageCards = [...allMarriageCards];
    renderShaadiCardsSlider();
  } catch (err) {
    console.error("Load marriage cards error:", err);
    if (!allMarriageCards.length) {
      track.innerHTML = `<div class="sc-empty-state">Marriage card samples will appear here once added by the shop owner.</div>`;
    }
  }
}

function filterMarriageCards(query = "") {
  const q = String(query || "").trim().toLowerCase();
  filteredMarriageCards = q
    ? allMarriageCards.filter(c =>
        `${c.title || ""} ${c.code || ""} ${c.actualSize || ""} ${c.paperFinish || ""} ${c.description || ""}`
          .toLowerCase()
          .includes(q)
      )
    : [...allMarriageCards];
  sliderOffsetPx = 0;
  renderShaadiCardsSlider();
}

function renderShaadiCardsSlider() {
  const track = el("shaadiCardsTrack");
  if (!track) return;
  stopCardSliderLoop();

  if (!filteredMarriageCards.length) {
    track.style.transform = "translate3d(0,0,0)";
    track.innerHTML = `<div class="sc-empty-state">No wedding card samples matched right now. Check back soon or contact +91 95468 53220.</div>`;
    return;
  }

  const cardHtml = card => {
    const stock = Number(card.stock) || 0;
    const stockClass = stock <= 0 ? "out" : stock <= 100 ? "low" : "in";
    const stockLabel = stock <= 0 ? "Out of Stock" : stock <= 100 ? `${stock} Left` : `${stock} In Stock`;
    const thumb = resolveMediaURL(card.imageUrl, 720);

    return `
      <article class="sc-card" data-card-id="${card._id}" onclick="openCardModal('${card._id}')">
        <div class="sc-card-media">
          <img src="${thumb}" alt="${escHtml(card.title)}" loading="lazy" decoding="async">
          <span class="sc-card-code-pill mono">${escHtml(card.code || "SC")}</span>
          <span class="sc-card-stock-pill ${stockClass}">${stockLabel}</span>
        </div>
        <div class="sc-card-body">
          <h3 class="sc-card-title">${escHtml(card.title)}</h3>
          <div class="sc-card-meta">
            <span class="sc-card-size-chip">${escHtml(card.actualSize)}</span>
            <span>Min ${Math.max(100, Number(card.minOrderQty) || 100)}</span>
          </div>
          <div class="sc-card-footer">
            <div class="sc-card-price mono">₹${Number(card.price || 0).toLocaleString("en-IN")} <small>${escHtml(card.priceUnit || "per card")}</small></div>
            <span class="sc-card-cta">View &amp; Order</span>
          </div>
        </div>
      </article>`;
  };

  // Duplicate list when >=2 items so horizontal ribbon wraps without visual jump
  const shouldLoop = filteredMarriageCards.length >= 2;
  const renderList = shouldLoop ? [...filteredMarriageCards, ...filteredMarriageCards] : filteredMarriageCards;
  track.innerHTML = renderList.map(cardHtml).join("");
  track.style.transform = "translate3d(0,0,0)";

  const shell = el("shaadiSliderShell");
  if (shell && !shell.dataset.bound) {
    shell.dataset.bound = "1";
    shell.addEventListener("mouseenter", () => { sliderPausedByHover = true; });
    shell.addEventListener("mouseleave", () => { sliderPausedByHover = false; });
    shell.addEventListener("touchstart", () => { sliderPausedByHover = true; }, { passive: true });
    shell.addEventListener("touchend", () => { setTimeout(() => { sliderPausedByHover = false; }, 1400); }, { passive: true });
  }

  if (shouldLoop && !window.matchMedia("(prefers-reduced-motion: reduce)").matches) {
    startCardSliderLoop();
  }
}

function getSliderHalfWidth() {
  const track = el("shaadiCardsTrack");
  if (!track || filteredMarriageCards.length < 2) return 0;
  return track.scrollWidth / 2;
}

function startCardSliderLoop() {
  stopCardSliderLoop();
  let lastTs = performance.now();

  const tick = now => {
    const dt = Math.min(48, now - lastTs);
    lastTs = now;
    const track = el("shaadiCardsTrack");
    if (track && sliderAutoPlaying && !sliderPausedByHover && filteredMarriageCards.length >= 2) {
      const half = getSliderHalfWidth();
      if (half > 0) {
        sliderOffsetPx += dt * 0.045;
        if (sliderOffsetPx >= half) sliderOffsetPx -= half;
        track.style.transform = `translate3d(${-sliderOffsetPx.toFixed(2)}px, 0, 0)`;
      }
    }
    sliderRafId = requestAnimationFrame(tick);
  };
  sliderRafId = requestAnimationFrame(tick);
}

function stopCardSliderLoop() {
  if (sliderRafId) {
    cancelAnimationFrame(sliderRafId);
    sliderRafId = null;
  }
}

function stepCardSlider(direction = 1) {
  const track = el("shaadiCardsTrack");
  if (!track || !filteredMarriageCards.length) return;
  const step = 306 * direction;
  const half = getSliderHalfWidth();
  if (half > 0) {
    sliderOffsetPx = (sliderOffsetPx + step + half) % half;
    track.style.transition = "transform 0.42s cubic-bezier(0.16, 1, 0.3, 1)";
    track.style.transform = `translate3d(${-sliderOffsetPx.toFixed(2)}px, 0, 0)`;
    setTimeout(() => { if (track) track.style.transition = ""; }, 430);
  }
}

function toggleCardAutoSlide() {
  sliderAutoPlaying = !sliderAutoPlaying;
  const btn = el("scAutoToggleBtn");
  if (btn) btn.textContent = sliderAutoPlaying ? "❚❚" : "▶";
}

function openCardModal(cardId) {
  const card = allMarriageCards.find(c => c._id === cardId);
  if (!card) return;
  activeCardSample = card;
  selectedCardMatterFiles = [];
  if (el("cardMatterFile")) el("cardMatterFile").value = "";
  if (el("cardMatterFileLabel")) el("cardMatterFileLabel").textContent = "Attach wedding matter list / photos (optional)";
  if (el("cardOrderNotes")) el("cardOrderNotes").value = "";

  el("cardModalCode").textContent = card.code || "SC";
  el("cardModalTitle").textContent = card.title;
  el("cardModalSize").textContent = card.actualSize || "Standard";
  const stock = Number(card.stock) || 0;
  el("cardModalStock").textContent = stock > 0 ? `${stock} Available` : "Out of Stock";
  el("cardModalPrice").textContent = `₹${Number(card.price || 0).toLocaleString("en-IN")} (${card.priceUnit || "per card"})`;
  el("cardModalFinish").textContent = card.paperFinish || "Velvet Cardstock";
  el("cardModalDesc").textContent = card.description || "Custom name, date & venue printing available with matching envelope.";

  const gallery = (Array.isArray(card.galleryUrls) && card.galleryUrls.length)
    ? card.galleryUrls
    : [card.imageUrl];
  const mainImg = el("cardModalMainImg");
  if (mainImg) mainImg.src = resolveMediaURL(gallery[0], 1400);

  const thumbs = el("cardModalThumbs");
  if (thumbs) {
    thumbs.innerHTML = gallery.length > 1
      ? gallery.map((u, i) => `<img src="${resolveMediaURL(u, 360)}" class="${i === 0 ? "active" : ""}" onclick="selectCardThumb('${escHtml(u)}', this)" alt="View ${i + 1}">`).join("")
      : "";
  }

  const minQty = Math.max(100, Number(card.minOrderQty) || 100);
  const qtyInput = el("cardOrderQty");
  if (qtyInput) {
    qtyInput.min = minQty;
    qtyInput.value = stock > 0 && stock < minQty ? stock : minQty;
  }
  recalcCardOrderTotal();

  const submitBtn = el("cardOrderSubmitBtn");
  if (submitBtn) {
    submitBtn.disabled = stock <= 0;
    submitBtn.textContent = stock <= 0 ? "Currently Out of Stock" : "Order This Card Now";
  }

  el("cardDetailModal")?.classList.remove("hidden");
  document.body.style.overflow = "hidden";
}

function closeCardModal() {
  el("cardDetailModal")?.classList.add("hidden");
  document.body.style.overflow = "";
  activeCardSample = null;
}

function selectCardThumb(rawUrl, thumbEl) {
  const mainImg = el("cardModalMainImg");
  if (mainImg) mainImg.src = resolveMediaURL(rawUrl, 1400);
  document.querySelectorAll("#cardModalThumbs img").forEach(i => i.classList.remove("active"));
  thumbEl?.classList.add("active");
}

function setCardOrderQty(qty) {
  const inp = el("cardOrderQty");
  if (inp) {
    inp.value = qty;
    recalcCardOrderTotal();
  }
}

function recalcCardOrderTotal() {
  if (!activeCardSample) return;
  const qty = parseInt(el("cardOrderQty")?.value, 10) || 0;
  const total = computeCardPriceTotal(activeCardSample, qty);
  if (el("cardOrderTotal")) el("cardOrderTotal").textContent = `₹${total.toLocaleString("en-IN")}`;
}

function handleCardMatterFiles(fileList) {
  selectedCardMatterFiles = Array.from(fileList || []).slice(0, 10);
  const lbl = el("cardMatterFileLabel");
  if (lbl) {
    lbl.textContent = selectedCardMatterFiles.length
      ? `${selectedCardMatterFiles.length} reference file(s) attached`
      : "Attach wedding matter list / photos (optional)";
  }
}

async function submitMarriageCardOrder() {
  if (!activeCardSample) return;
  if (!getToken()) {
    pendingCardOrderId = activeCardSample._id;
    closeCardModal();
    openLoginModal();
    return toast("Please sign in to place your card order", "warn");
  }

  const card = activeCardSample;
  const qty = parseInt(el("cardOrderQty")?.value, 10) || 0;
  const minQty = Math.max(100, Number(card.minOrderQty) || 100);
  const stock = Number(card.stock) || 0;

  if (stock <= 0) return toast("This card is currently out of stock", "error");
  if (qty < minQty) return toast(`Minimum order is ${minQty} cards`, "warn");
  if (qty > stock) return toast(`Only ${stock} cards available in stock`, "warn");

  const run = async () => {
    const btn = el("cardOrderSubmitBtn");
    setBtnLoading(btn, true, "Placing Order...");
    try {
      const optimizedMatter = await prepareFastUploadFiles(selectedCardMatterFiles);
      const fd = new FormData();
      fd.append("cardId", card._id);
      fd.append("quantity", String(qty));
      fd.append("printNotes", el("cardOrderNotes")?.value.trim() || "");
      optimizedMatter.forEach(f => fd.append("documents", f));

      const res = await fetch(`${API}/orders/create-card`, {
        method: "POST",
        headers: authHeaders(),
        body: fd
      });
      const data = await res.json();
      if (!data.success) {
        return toast(data.message || "Could not place card order", "error");
      }

      toast("Shaadi card order placed! Check My Applications for updates.", "success");
      Core()?.invalidateCache("/orders/");
      closeCardModal();
      loadMarriageCards(true);
      switchToDashboard();
    } catch {
      toast("Network error placing order", "error");
    } finally {
      setBtnLoading(btn, false, "Order This Card Now");
    }
  };

  return Core() ? Core().runExclusive(`card:order:${card._id}`, run) : run();
}

/* REAL-TIME CUSTOMER BELL NOTIFICATIONS & TELEGRAM LINKING */
let customerNotifs = [];
let customerTelegramState = { configured: false, botUsername: "", linked: false, telegramUsername: "", linkCode: "" };
let notifSseSource = null;
let notifPollTimer = null;

function formatRelativeTime(iso) {
  const ts = new Date(iso).getTime();
  if (!Number.isFinite(ts)) return "";
  const diffSec = Math.max(0, Math.floor((Date.now() - ts) / 1000));
  if (diffSec < 60) return "Just now";
  if (diffSec < 3600) return `${Math.floor(diffSec / 60)}m ago`;
  if (diffSec < 86400) return `${Math.floor(diffSec / 3600)}h ago`;
  return new Date(ts).toLocaleDateString();
}

function updateNotifBadges() {
  const unread = customerNotifs.filter(n => !n.isRead).length;
  [["navBellBadge", "navBellBtn"], ["dashBellBadge", "dashBellBtn"]].forEach(([badgeId, btnId]) => {
    const b = el(badgeId);
    const btn = el(btnId);
    if (b) {
      b.textContent = unread > 99 ? "99+" : String(unread);
      b.classList.toggle("hidden", unread <= 0);
    }
    if (btn) btn.classList.toggle("has-unread", unread > 0);
  });
}

function renderTelegramBar() {
  const txt = el("notifTgStatusText");
  const actions = el("notifTgActions");
  if (!txt || !actions) return;

  const tg = customerTelegramState || {};
  if (tg.linked) {
    const handle = tg.telegramUsername ? ` (@${tg.telegramUsername})` : "";
    txt.textContent = `Connected${handle} · Receiving live bot alerts`;
    actions.innerHTML = `<button type="button" class="notif-tg-sync-btn" onclick="unlinkCustomerTelegram()">Disconnect</button>`;
    return;
  }

  if (!tg.configured) {
    txt.textContent = "Telegram Bot setup pending on server (.env token)";
    actions.innerHTML = `<button type="button" class="notif-tg-sync-btn" onclick="fetchNotifications()">Refresh</button>`;
    return;
  }

  txt.textContent = "Get instant updates on Telegram Bot";
  actions.innerHTML = `
    <button type="button" class="notif-tg-btn" onclick="connectCustomerTelegram()">Connect Bot</button>
    <button type="button" class="notif-tg-sync-btn" onclick="syncCustomerTelegram()">Verify Link</button>`;
}

function renderNotifications() {
  updateNotifBadges();
  renderTelegramBar();
  const list = el("notifList");
  if (!list) return;

  if (!customerNotifs.length) {
    list.innerHTML = `<p class="notif-empty">No notifications yet. Order updates, new services, and reminders appear here in real time.</p>`;
    return;
  }

  const labelMap = {
    order: "Order",
    payment: "Payment",
    service: "New Service",
    card: "Shaadi Card",
    reminder: "Reminder"
  };

  list.innerHTML = customerNotifs.map(n => `
    <div class="notif-item ${n.isRead ? "" : "unread"}" onclick="openNotificationItem('${n._id}')">
      <span class="notif-dot" aria-hidden="true"></span>
      <div class="notif-item-body">
        <div class="notif-item-top">
          <span class="notif-type-pill">${escHtml(labelMap[n.type] || "Update")}</span>
          <span class="notif-time">${escHtml(formatRelativeTime(n.createdAt))}</span>
        </div>
        <div class="notif-item-title">${escHtml(n.title)}</div>
        <div class="notif-item-msg">${escHtml(n.message)}</div>
      </div>
      <button type="button" class="notif-dismiss-btn" onclick="dismissNotification(event, '${n._id}')" aria-label="Remove notification">✕</button>
    </div>`).join("");
}

async function fetchNotifications() {
  if (!getToken()) return;
  try {
    const res = await fetch(`${API}/notifications`, { headers: authHeaders() });
    const data = await res.json();
    if (!data?.success) return;
    customerNotifs = Array.isArray(data.notifications) ? data.notifications : [];
    if (data.telegram) customerTelegramState = data.telegram;
    renderNotifications();
  } catch { /* quiet fallback */ }
}

function startCustomerNotifications() {
  if (!getToken()) return;
  fetchNotifications();
  stopCustomerNotifications(true);

  if (typeof EventSource !== "undefined") {
    try {
      const token = getToken();
      notifSseSource = new EventSource(`${API}/notifications/stream?token=${encodeURIComponent(token)}`);
      notifSseSource.addEventListener("notification", ev => {
        try {
          const item = JSON.parse(ev.data);
          if (!item || !item._id) return;
          customerNotifs = [item, ...customerNotifs.filter(x => x._id !== item._id)].slice(0, 35);
          renderNotifications();
          toast(item.title, "info");
          if (item.type === "order" || item.type === "payment") {
            silentRefreshOrders();
          } else if (item.type === "service") {
            Core()?.invalidateCache("/services");
            loadServices();
          } else if (item.type === "card") {
            Core()?.invalidateCache("/cards");
            loadMarriageCards(true);
          }
        } catch {}
      });
    } catch {}
  }

  notifPollTimer = setInterval(() => {
    if (!document.hidden && getToken()) fetchNotifications();
  }, 25000);
}

function stopCustomerNotifications(keepUi = false) {
  if (notifSseSource) {
    try { notifSseSource.close(); } catch {}
    notifSseSource = null;
  }
  if (notifPollTimer) {
    clearInterval(notifPollTimer);
    notifPollTimer = null;
  }
  if (!keepUi) {
    customerNotifs = [];
    updateNotifBadges();
  }
}

function toggleNotifPanel(event) {
  if (event) event.stopPropagation();
  const panel = el("notifPanel");
  if (!panel) return;
  const opening = panel.classList.contains("hidden");
  el("profileMenu")?.classList.add("hidden");
  el("dashProfileMenu")?.classList.add("hidden");
  panel.classList.toggle("hidden", !opening);
  if (opening) {
    renderNotifications();
    fetchNotifications();
  }
}
window.toggleNotifPanel = toggleNotifPanel;

function closeNotifPanel() {
  el("notifPanel")?.classList.add("hidden");
}
window.closeNotifPanel = closeNotifPanel;

async function openNotificationItem(id) {
  const item = customerNotifs.find(n => n._id === id);
  if (item && !item.isRead) {
    item.isRead = true;
    renderNotifications();
    fetch(`${API}/notifications/${encodeURIComponent(id)}/read`, {
      method: "PUT", headers: authHeaders()
    }).catch(() => {});
  }
  closeNotifPanel();
  if (!item) return;
  if (item.type === "order" || item.type === "payment" || item.type === "reminder") {
    switchToDashboard();
  } else if (item.type === "service") {
    smoothNav("servicesSection");
  } else if (item.type === "card") {
    smoothNav("shaadiCardsSection");
  }
}
window.openNotificationItem = openNotificationItem;

async function markAllNotificationsRead() {
  if (!getToken() || !customerNotifs.length) return;
  customerNotifs.forEach(n => { n.isRead = true; });
  renderNotifications();
  try {
    await fetch(`${API}/notifications/read-all`, { method: "PUT", headers: authHeaders() });
  } catch {}
}
window.markAllNotificationsRead = markAllNotificationsRead;

async function dismissNotification(event, id) {
  if (event) event.stopPropagation();
  customerNotifs = customerNotifs.filter(n => n._id !== id);
  renderNotifications();
  try {
    await fetch(`${API}/notifications/${encodeURIComponent(id)}`, { method: "DELETE", headers: authHeaders() });
  } catch {}
}
window.dismissNotification = dismissNotification;

async function connectCustomerTelegram() {
  if (!getToken()) return openLoginModal();
  try {
    const res = await fetch(`${API}/notifications/telegram/connect`, { method: "POST", headers: authHeaders() });
    const data = await res.json();
    if (!data?.success) return toast(data?.message || "Could not create Telegram link", "error");
    customerTelegramState = { ...customerTelegramState, ...data };
    renderTelegramBar();
    if (data.linked) return toast("Telegram is already linked!", "success");
    if (data.linkUrl) {
      window.open(data.linkUrl, "_blank", "noopener noreferrer");
      toast("Tap Start in Telegram, then tap Verify Link here.", "info");
    } else {
      toast("Configure TELEGRAM_BOT_TOKEN on server first.", "warn");
    }
  } catch {
    toast("Network error preparing Telegram link", "error");
  }
}
window.connectCustomerTelegram = connectCustomerTelegram;

async function syncCustomerTelegram() {
  if (!getToken()) return;
  try {
    const res = await fetch(`${API}/notifications/telegram/sync`, { method: "POST", headers: authHeaders() });
    const data = await res.json();
    if (data?.linked) {
      customerTelegramState.linked = true;
      customerTelegramState.telegramUsername = data.telegramUsername || "";
      renderTelegramBar();
      toast("Telegram Alerts linked successfully!", "success");
    } else if (data?.webhookActive) {
      toast("Telegram webhook is set on Render — Verify Link works once webhook is cleared for localhost or after pushing live.", "warn");
    } else {
      toast("Not linked yet — open the bot via Connect Bot and press Start first.", "warn");
    }
  } catch {
    toast("Could not verify Telegram link", "error");
  }
}
window.syncCustomerTelegram = syncCustomerTelegram;

async function unlinkCustomerTelegram() {
  if (!getToken()) return;
  try {
    await fetch(`${API}/notifications/telegram/unlink`, { method: "POST", headers: authHeaders() });
    customerTelegramState.linked = false;
    customerTelegramState.telegramUsername = "";
    renderTelegramBar();
    toast("Telegram notifications disconnected", "info");
  } catch {
    toast("Could not unlink Telegram", "error");
  }
}
window.unlinkCustomerTelegram = unlinkCustomerTelegram;
