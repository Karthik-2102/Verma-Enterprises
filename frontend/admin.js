/* Verma Enterprises — Admin Console Controller (admin.js) - Layout-matched Skeleton Loading Screens - Deduplicated API requests & double-submit action locks via VECore - Debounced Search on Orders (local instant filter), Services, & Activity Logs - Background Job Queue CSV Export + WebP/AVIF asset resolution - Responsive Mobile Drawer Navigation */

"use strict";

let BACKEND = "https://verma-enterprises.onrender.com";
let API     = `${BACKEND}/api`;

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

const Core = () => window.VECore;

Core()?.applySavedTheme("ve-admin-theme");

let lastChartMetrics = { today: 0, week: 0, month: 0, total: 0 };

function toggleAdminTheme() {
  Core()?.toggleTheme("ve-admin-theme");
  drawCharts(lastChartMetrics.today, lastChartMetrics.week, lastChartMetrics.month, lastChartMetrics.total);
}

function resolveFileURL(path) {
  if (path && typeof path === "object") {
    path = path.fileUrl || path.url || path.path || "";
  }
  if (!path || typeof path !== "string") return "";
  const full = path.startsWith("http") ? path : `${BACKEND}/${path}`;
  return Core() ? Core().optimizeImageUrl(full, 1200) : full;
}

function escHtml(str) {
  return String(str ?? "").replace(/[&<>"']/g, m => ({
    "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;", "'": "&#39;"
  }[m]));
}

/* AUTH HELPERS */
function getToken()    { return sessionStorage.getItem("token"); }
function authHeaders() { return { Authorization: getToken() }; }
function jsonHeaders() { return { "Content-Type": "application/json", Authorization: getToken() }; }

function decodeToken(token) {
  try { return token ? JSON.parse(atob(token.split(".")[1])) : null; }
  catch { return null; }
}

function setText(id, value) {
  const el = document.getElementById(id);
  if (el) el.innerText = value;
}

let adminSessionGuard = null;

function logout(replaceNav = false) {
  adminSessionGuard?.stop();
  sessionStorage.removeItem("token");
  sessionStorage.removeItem("ve_admin_hash");
  if (replaceNav) location.replace("index.html");
  else location.href = "index.html";
}

// Sidebar mobile drawer
function toggleAdminDrawer(forceOpen) {
  const sidebar  = document.getElementById("adminSidebar");
  const backdrop = document.getElementById("adminSidebarBackdrop");
  if (!sidebar) return;
  const open = typeof forceOpen === "boolean" ? forceOpen : !sidebar.classList.contains("open");
  sidebar.classList.toggle("open", open);
  backdrop?.classList.toggle("hidden", !open);
}

const ADMIN_PAGE_META = {
  "#dashboard": { title: "Overview", subtitle: "Snapshot of live orders, pending work, and quick links" },
  "#ordersSection": { title: "Orders", subtitle: "Review customer applications, timelines, and final work uploads" },
  "#servicesSection": { title: "Services", subtitle: "Create services, configure fees, and manage catalog items" },
  "#cardsSection": { title: "Shaadi Cards", subtitle: "Add wedding card samples, custom sizes, pricing, and stock" },
  "#revenueSection": { title: "Revenue", subtitle: "Daily, weekly, monthly, and total completed earnings" }
};

let viewTransitionTimer = null;
let viewEnterRaf = null;
let activeViewHash = null;

function activateIncomingView(targetEl, validHash) {
  document.querySelectorAll(".admin-view").forEach(section => {
    const isTarget = section === targetEl;
    section.classList.remove("is-leaving");
    if (!isTarget) {
      section.classList.add("hidden");
      section.classList.remove("is-active", "is-entering");
    }
  });

  if (targetEl) {
    targetEl.classList.add("is-entering");
    targetEl.classList.remove("hidden", "is-active");
    void targetEl.offsetWidth;
    viewEnterRaf = requestAnimationFrame(() => {
      viewEnterRaf = requestAnimationFrame(() => {
        targetEl.classList.remove("is-entering");
        targetEl.classList.add("is-active");
      });
    });
  }

  activeViewHash = validHash;
  if (validHash === "#revenueSection") {
    requestAnimationFrame(() => {
      drawCharts(lastChartMetrics.today, lastChartMetrics.week, lastChartMetrics.month, lastChartMetrics.total);
    });
  }
  window.scrollTo({ top: 0, behavior: "instant" });
}

function showAdminPage(hash, { immediate = false } = {}) {
  const validHash = ADMIN_PAGE_META[hash] ? hash : "#dashboard";
  const targetId = validHash.slice(1);
  const targetEl = document.getElementById(targetId);

  clearTimeout(viewTransitionTimer);
  cancelAnimationFrame(viewEnterRaf);

  document.querySelectorAll(".admin-menu a").forEach(a => {
    a.classList.toggle("active", a.getAttribute("href") === validHash);
  });

  const meta = ADMIN_PAGE_META[validHash];
  const topbarText = document.querySelector(".topbar-left");
  if (!immediate && topbarText && activeViewHash && activeViewHash !== validHash) {
    topbarText.classList.add("is-fading");
    setTimeout(() => {
      setText("adminPageTitle", meta.title);
      setText("adminPageSubtitle", meta.subtitle);
      topbarText.classList.remove("is-fading");
    }, 110);
  } else {
    topbarText?.classList.remove("is-fading");
    setText("adminPageTitle", meta.title);
    setText("adminPageSubtitle", meta.subtitle);
  }

  const outgoing = Array.from(document.querySelectorAll(".admin-view")).filter(
    el => !el.classList.contains("hidden") && el.id !== targetId
  );

  if (immediate || !outgoing.length) {
    activateIncomingView(targetEl, validHash);
    return;
  }

  outgoing.forEach(el => {
    el.classList.remove("is-active", "is-entering");
    el.classList.add("is-leaving");
  });

  viewTransitionTimer = setTimeout(() => {
    activateIncomingView(targetEl, validHash);
  }, 175);
}

function navigateToAdminHash(hash, fromPopState = false) {
  const cleanHash = ADMIN_PAGE_META[hash] ? hash : "#dashboard";
  sessionStorage.setItem("ve_admin_hash", cleanHash);
  if (!fromPopState && history.state?.hash !== cleanHash) {
    history.pushState({ veAdminActive: true, hash: cleanHash }, "", window.location.pathname + cleanHash);
  }
  showAdminPage(cleanHash);
}

function setActiveNav(el, ev, fromPopState = false) {
  if (ev && typeof ev.preventDefault === "function") ev.preventDefault();
  const hash = el?.getAttribute?.("href") || "#dashboard";
  navigateToAdminHash(hash, fromPopState);
}

function updatePendingNavBadge(count) {
  const badge = document.getElementById("pendingNavBadge");
  if (!badge) return;
  badge.textContent = count;
  badge.classList.toggle("hidden", count <= 0);
}

/* SKELETON LOADERS */
function renderAdminSkeletons(containerId, count = 4) {
  const box = document.getElementById(containerId);
  if (!box) return;
  box.innerHTML = Array.from({ length: count }, () => `
    <div class="skel-card">
      <div class="skel skel-line-lg"></div>
      <div class="skel skel-line-md"></div>
      <div class="skel skel-line-sm"></div>
    </div>`).join("");
}

/* INIT */
document.addEventListener("DOMContentLoaded", initAdmin);

async function initAdmin() {
  Core()?.applySavedTheme("ve-admin-theme");

  const token = getToken();
  if (!token) { location.href = "index.html"; return; }

  const user = decodeToken(token);
  if (!user || String(user.role).toLowerCase() !== "admin") {
    location.replace("index.html");
    return;
  }

  // History guard: refresh stays on current admin section; full back to entry logs out cleanly
  const initialHash = sessionStorage.getItem("ve_admin_hash") || location.hash || "#dashboard";
  if (!history.state || (!history.state.veAdminActive && history.state.veAdminGuard !== "logout_home")) {
    history.replaceState({ veAdminGuard: "logout_home" }, "", window.location.pathname);
    history.pushState({ veAdminActive: true, hash: initialHash }, "", window.location.pathname + initialHash);
  }
  window.addEventListener("popstate", event => {
    if (!getToken()) { location.replace("index.html"); return; }
    if (event.state && event.state.veAdminActive) {
      navigateToAdminHash(event.state.hash || "#dashboard", true);
      return;
    }
    if (event.state && event.state.veAdminGuard === "logout_home") {
      logout(true);
      return;
    }
    // Keep session intact if browser fired popstate for an anchor hash without guard state
    if (location.hash && location.hash !== "#") {
      history.replaceState({ veAdminActive: true, hash: location.hash }, "", window.location.pathname + location.hash);
      navigateToAdminHash(location.hash, true);
      return;
    }
    logout(true);
  });
  window.addEventListener("pageshow", event => {
    if (event.persisted && !getToken()) location.replace("index.html");
  });

  if (Core()?.createSessionGuard) {
    adminSessionGuard = Core().createSessionGuard({
      isAuthenticated: () => Boolean(getToken()),
      timeoutMs: 30 * 60 * 1000,
      warnSeconds: 30,
      onLogout: () => logout(true)
    });
    adminSessionGuard.start();
  }

  showAdminPage(initialHash, { immediate: true });

  setupPriceCalculator();
  setupSearchBindings();
  setupPowerShortcuts();

  /* Show skeletons immediately, resolve local backend (:5000) vs Render */
  renderAdminSkeletons("orders", 4);
  renderAdminSkeletons("list", 4);
  renderAdminSkeletons("adminCardsList", 3);

  if (Core()?.detectBackendOrigin) {
    const origin = await Core().detectBackendOrigin();
    if (origin) { BACKEND = origin; API = `${origin}/api`; }
  }

  /* Verify token against server before revealing Admin workspace */
  try {
    const meRes = await fetch(`${API}/auth/me`, { headers: authHeaders() });
    if (meRes.status === 401 || meRes.status === 403) {
      logout(true);
      return;
    }
    const meData = await meRes.json().catch(() => null);
    if (meData?.user?.role && String(meData.user.role).toLowerCase() !== "admin") {
      logout(true);
      return;
    }
  } catch {}

  /* Trigger after-login unlock animation when arriving from login */
  try {
    const rawAnim = sessionStorage.getItem("ve_post_login_anim");
    if (rawAnim) {
      sessionStorage.removeItem("ve_post_login_anim");
      const info = JSON.parse(rawAnim);
      if (info && (!info.ts || Date.now() - info.ts < 30000)) {
        document.querySelectorAll(".admin-topbar, .admin-stats, .admin-section").forEach((el, idx) => {
          el.classList.remove("admin-login-reveal");
          void el.offsetWidth;
          el.style.animationDelay = `${Math.min(idx, 5) * 65}ms`;
          el.classList.add("admin-login-reveal");
        });
        Core()?.playLoginSuccessAnimation({ role: "admin", name: info.name || user.name || "Administrator" });
      }
    }
  } catch {}

  await Promise.all([
    loadServices(),
    loadOrders(true),
    loadAdminCards()
  ]);
  if (typeof renderOverviewSummary === "function") renderOverviewSummary();
}

/* PRICE CALCULATOR */
function setupPriceCalculator() {
  const appCharge  = document.getElementById("applicationCharge");
  const servCharge = document.getElementById("serviceCharge");
  const total      = document.getElementById("totalPriceDisplay");
  if (!appCharge || !servCharge || !total) return;
  const calc = () => {
    total.textContent = (parseFloat(appCharge.value) || 0) + (parseFloat(servCharge.value) || 0);
  };
  appCharge.addEventListener("input", calc);
  servCharge.addEventListener("input", calc);
}

function calculateEditTotal() {
  const app  = parseFloat(document.getElementById("editApplicationCharge")?.value) || 0;
  const serv = parseFloat(document.getElementById("editServiceCharge")?.value) || 0;
  const el   = document.getElementById("editTotalPriceDisplay");
  if (el) el.textContent = app + serv;
}

/* DEBOUNCED SEARCH BINDINGS */
let allServices = [];
let allOrders   = [];
let activeOrderStatus = "pending";
let serviceFilter = { search: "", category: "all", sort: "default" };
const LOW_STOCK_THRESHOLD = 200;

function isAnyAdminModalOpen() {
  return ["adminProfileModal", "editServiceModal", "confirmDeleteModal", "editCardModal", "broadcastModal"].some(id => {
    const m = document.getElementById(id);
    return m && !m.classList.contains("hidden");
  });
}

function setupPowerShortcuts() {
  if (window.__veAdminShortcutsBound) return;
  window.__veAdminShortcutsBound = true;
  const tabMap = {
    "1": "#dashboard",
    "2": "#ordersSection",
    "3": "#servicesSection",
    "4": "#cardsSection",
    "5": "#revenueSection"
  };

  document.addEventListener("keydown", e => {
    if (e.ctrlKey || e.metaKey || e.altKey || isAnyAdminModalOpen()) return;
    const tag = (document.activeElement?.tagName || "").toUpperCase();
    if (tag === "INPUT" || tag === "TEXTAREA" || tag === "SELECT" || document.activeElement?.isContentEditable) return;

    if (e.key === "/") {
      e.preventDefault();
      const box = document.getElementById("searchBox");
      if (box) {
        box.focus();
        box.select();
      }
      return;
    }

    if (tabMap[e.key]) {
      e.preventDefault();
      navigateToAdminHash(tabMap[e.key]);
    }
  });
}

let orderTabTimer = null;
let orderTabRaf = null;

function setOrderStatusFilter(status, btnEl) {
  const nextStatus = status || "pending";
  document.querySelectorAll("#orderStatusTabs .ost-btn").forEach(b => b.classList.remove("active"));
  if (btnEl) btnEl.classList.add("active");

  const grid = document.getElementById("orders");
  if (!grid || nextStatus === activeOrderStatus) {
    activeOrderStatus = nextStatus;
    applyOrderFilter();
    return;
  }

  activeOrderStatus = nextStatus;
  clearTimeout(orderTabTimer);
  cancelAnimationFrame(orderTabRaf);

  grid.classList.remove("is-tab-entering", "is-tab-settled");
  grid.classList.add("is-tab-leaving");

  orderTabTimer = setTimeout(() => {
    grid.classList.remove("is-tab-leaving");
    grid.classList.add("is-tab-entering");
    applyOrderFilter();
    void grid.offsetWidth;
    orderTabRaf = requestAnimationFrame(() => {
      orderTabRaf = requestAnimationFrame(() => {
        grid.classList.remove("is-tab-entering");
        grid.classList.add("is-tab-settled");
      });
    });
  }, 160);
}

function setupSearchBindings() {
  const orderSearchEl = document.getElementById("searchBox");
  if (orderSearchEl) {
    const filterOrdersDebounced = Core()
      ? Core().debounce(() => {
          if (orderSearchEl.value.trim() && sessionStorage.getItem("ve_admin_hash") !== "#ordersSection") {
            navigateToAdminHash("#ordersSection");
          }
          applyOrderFilter();
        }, 220)
      : () => applyOrderFilter();
    orderSearchEl.addEventListener("input", filterOrdersDebounced);
  }

  const svcSearchEl = document.getElementById("serviceSearchInput");
  if (svcSearchEl) {
    const filterSvcDebounced = Core()
      ? Core().debounce(val => {
          serviceFilter.search = val.toLowerCase();
          renderFilteredServices();
        }, 220)
      : val => { serviceFilter.search = val.toLowerCase(); renderFilteredServices(); };
    svcSearchEl.addEventListener("input", e => filterSvcDebounced(e.target.value));
  }

  document.getElementById("serviceCategoryFilter")?.addEventListener("change", e => {
    serviceFilter.category = e.target.value;
    renderFilteredServices();
  });

  document.getElementById("serviceSortFilter")?.addEventListener("change", e => {
    serviceFilter.sort = e.target.value;
    renderFilteredServices();
  });
}

/* SERVICES CRUD */
async function loadServices() {
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/services`, { ttlMs: 15000 })
      : await fetch(`${API}/services`).then(r => r.json());
    allServices = Array.isArray(data) ? data : [];
    renderFilteredServices();
    if (typeof renderOverviewSummary === "function") renderOverviewSummary();
  } catch (err) {
    console.error("Failed to load services:", err);
  }
}

function renderFilteredServices() {
  let filtered = [...allServices];
  if (serviceFilter.search) {
    filtered = filtered.filter(s =>
      s.name.toLowerCase().includes(serviceFilter.search) ||
      (s.category || "").toLowerCase().includes(serviceFilter.search)
    );
  }
  if (serviceFilter.category !== "all") {
    filtered = filtered.filter(s => (s.category || "Government Services") === serviceFilter.category);
  }
  if (serviceFilter.sort === "price-asc") filtered.sort((a, b) => (a.finalPrice || 0) - (b.finalPrice || 0));
  else if (serviceFilter.sort === "price-desc") filtered.sort((a, b) => (b.finalPrice || 0) - (a.finalPrice || 0));
  else if (serviceFilter.sort === "name") filtered.sort((a, b) => a.name.localeCompare(b.name));

  renderServiceList(filtered);
}

function renderServiceList(services) {
  const box = document.getElementById("list");
  if (!box) return;
  if (!services.length) {
    box.innerHTML = `<div style="grid-column:1/-1;text-align:center;padding:36px;color:var(--ink-muted);">No services match the current filter.</div>`;
    return;
  }

  box.innerHTML = services.map(service => {
    const appCharge  = service.applicationCharge || service.basePrice || 0;
    const servCharge = service.serviceCharge || 0;
    const total      = service.finalPrice || (appCharge + servCharge);
    const cat        = service.category || "Government Services";

    return `
      <div class="admin-service-card">
        <div class="admin-service-top">
          <h3>${escHtml(service.name)}</h3>
          <span class="admin-cat-badge">${escHtml(cat.replace(" Services", ""))}</span>
        </div>
        <div class="service-price-breakdown">
          <p><strong>Application:</strong> <span class="mono">₹${appCharge}</span></p>
          <p><strong>Service Fee:</strong> <span class="mono">₹${servCharge}</span></p>
          <p class="total-price"><strong>Total:</strong> <span class="mono">₹${total}</span></p>
        </div>
        <div class="service-actions">
          <button type="button" class="edit-btn" onclick="openEditService('${service._id}')">Edit</button>
          <button type="button" class="delete-btn" onclick="deleteService('${service._id}')">Delete</button>
        </div>
      </div>`;
  }).join("");
}

async function addService() {
  const run = async () => {
    const appCharge  = parseFloat(document.getElementById("applicationCharge").value) || 0;
    const servCharge = parseFloat(document.getElementById("serviceCharge").value) || 0;
    const category   = document.getElementById("serviceCategory")?.value || "Government Services";
    const name       = document.getElementById("name").value.trim();

    if (!name) return showToast("Please enter service name");

    const payload = {
      name,
      applicationCharge: appCharge,
      serviceCharge: servCharge,
      basePrice: appCharge,
      finalPrice: appCharge + servCharge,
      documents: document.getElementById("documents").value.split(",").map(d => d.trim()).filter(Boolean),
      category
    };

    try {
      const res  = await fetch(`${API}/services/create`, { method: "POST", headers: jsonHeaders(), body: JSON.stringify(payload) });
      const data = await res.json();
      if (data.success || data._id) {
        Core()?.invalidateCache("/services");
        showToast("Service added to catalog");
        document.getElementById("name").value = "";
        document.getElementById("applicationCharge").value = "";
        document.getElementById("serviceCharge").value = "";
        document.getElementById("documents").value = "";
        document.getElementById("totalPriceDisplay").textContent = "0";
        loadServices();
      } else {
        showToast(data.message || "Failed to add service");
      }
    } catch { showToast("Network error"); }
  };

  return Core() ? Core().runExclusive("admin:addService", run) : run();
}

let pendingDeleteTarget = null;

function openConfirmDeleteModal({ type, id, modalTitle, itemName, buttonText }) {
  pendingDeleteTarget = { type, id, buttonText };
  const titleEl = document.getElementById("confirmDeleteTitle");
  const nameEl = document.getElementById("deleteServiceTargetName");
  const btnEl = document.getElementById("confirmDeleteBtn");
  if (titleEl) titleEl.textContent = modalTitle;
  if (nameEl) nameEl.textContent = itemName;
  if (btnEl) btnEl.textContent = buttonText;
  document.getElementById("confirmDeleteModal")?.classList.remove("hidden");
}

function deleteService(id) {
  const svc = allServices.find(s => s._id === id);
  openConfirmDeleteModal({
    type: "service",
    id,
    modalTitle: "Delete Service",
    itemName: svc?.name || "this service",
    buttonText: "Delete Service"
  });
}

function closeDeleteModal() {
  document.getElementById("confirmDeleteModal")?.classList.add("hidden");
  pendingDeleteTarget = null;
}

async function confirmDeleteService() {
  const target = pendingDeleteTarget;
  if (!target?.id) return closeDeleteModal();

  const btn = document.getElementById("confirmDeleteBtn");
  const isCard = target.type === "card";
  const endpoint = isCard ? `${API}/cards/${target.id}` : `${API}/services/delete/${target.id}`;
  const defaultBtnLabel = target.buttonText || (isCard ? "Delete Card" : "Delete Service");

  const run = async () => {
    if (btn) { btn.disabled = true; btn.textContent = "Deleting..."; }
    try {
      const res = await fetch(endpoint, { method: "DELETE", headers: authHeaders() });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || data.success === false) {
        showToast(data.message || `Failed to delete ${isCard ? "card" : "service"}`);
        return;
      }
      Core()?.invalidateCache(isCard ? "/cards" : "/services");
      closeDeleteModal();
      showToast(isCard ? "Shaadi card deleted" : "Service deleted");
      if (isCard) loadAdminCards(true);
      else loadServices();
    } catch {
      showToast(`Network error while deleting ${isCard ? "card" : "service"}`);
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = defaultBtnLabel; }
    }
  };
  return Core() ? Core().runExclusive(`admin:del:${target.type}:${target.id}`, run) : run();
}

document.addEventListener("keydown", e => {
  if (e.key === "Escape") {
    closeDeleteModal();
    closeEditService();
    closeEditCardModal();
    closeAdminProfile();
    closeBroadcastModal();
  }
});

let currentEditServiceId = null;

async function openEditService(id) {
  currentEditServiceId = id;
  const cached = allServices.find(s => s._id === id);
  const service = cached || await Core()?.fetchDeduped(`${API}/services/${id}`, { ttlMs: 15000 });
  if (!service) return;

  document.getElementById("editName").value              = service.name || "";
  document.getElementById("editApplicationCharge").value = service.applicationCharge || service.basePrice || 0;
  document.getElementById("editServiceCharge").value     = service.serviceCharge || 0;
  document.getElementById("editDocuments").value         = (service.documents || []).join(", ");
  if (document.getElementById("editServiceCategory")) {
    document.getElementById("editServiceCategory").value = service.category || "Government Services";
  }
  calculateEditTotal();
  document.getElementById("editServiceModal").classList.remove("hidden");
}

async function updateService() {
  if (!currentEditServiceId) return;
  const run = async () => {
    const appCharge  = parseFloat(document.getElementById("editApplicationCharge").value) || 0;
    const servCharge = parseFloat(document.getElementById("editServiceCharge").value) || 0;
    const name       = document.getElementById("editName").value.trim();
    const category   = document.getElementById("editServiceCategory")?.value || "Government Services";
    if (!name) return showToast("Please enter service name");

    const payload = {
      name,
      applicationCharge: appCharge,
      serviceCharge: servCharge,
      basePrice: appCharge,
      finalPrice: appCharge + servCharge,
      documents: document.getElementById("editDocuments").value.split(",").map(d => d.trim()).filter(Boolean),
      category
    };

    try {
      const res  = await fetch(`${API}/services/update/${currentEditServiceId}`, { method: "PUT", headers: jsonHeaders(), body: JSON.stringify(payload) });
      const data = await res.json();
      if (data.success || data._id || data.service) {
        Core()?.invalidateCache("/services");
        showToast("Service updated");
        closeEditService();
        loadServices();
      } else {
        showToast(data.message || "Update failed");
      }
    } catch { showToast("Network error"); }
  };

  return Core() ? Core().runExclusive(`admin:editService:${currentEditServiceId}`, run) : run();
}

function closeEditService() {
  document.getElementById("editServiceModal").classList.add("hidden");
  currentEditServiceId = null;
}

/* ORDERS (CACHED + DEBOUNCED SEARCH + DEDUP) */
async function loadOrders(forceRefresh = false) {
  if (forceRefresh) Core()?.invalidateCache("/orders");
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/orders`, { headers: authHeaders(), ttlMs: forceRefresh ? 0 : 15000 })
      : await fetch(`${API}/orders`, { headers: authHeaders() }).then(r => r.json());
    allOrders = data.orders || [];
    applyOrderFilter();
  } catch (err) {
    console.error("Failed to load orders:", err);
  }
}

function getOrderPaymentMetrics(order) {
  const isCardOrder = order?.orderType === "marriage-card" || (!order?.service && Boolean(order?.cardOrderDetails?.cardTitle));
  const total = isCardOrder
    ? Math.max(0, Number(order?.cardOrderDetails?.totalPrice) || 0)
    : Math.max(0, Number(order?.service?.finalPrice ?? ((Number(order?.service?.applicationCharge || order?.service?.basePrice || 0)) + Number(order?.service?.serviceCharge || 0))) || 0);
  const status = ["unpaid", "advance", "paid"].includes(order?.paymentStatus) ? order.paymentStatus : "unpaid";
  let paid = Math.max(0, Number(order?.paidAmount) || 0);
  if (status === "unpaid") paid = 0;
  else if (status === "paid") paid = total > 0 ? total : paid;
  else if (total > 0) paid = Math.min(paid, total);
  const due = status === "paid" ? 0 : Math.max(0, total - paid);
  return { total, status, paid, due };
}

function getTimeGreeting() {
  const hour = new Date().getHours();
  if (hour >= 4 && hour < 12) return "Good Morning";
  if (hour >= 12 && hour < 17) return "Good Afternoon";
  if (hour >= 17 && hour < 22) return "Good Evening";
  return "Hello";
}

function buildWhatsAppOrderUrl(order) {
  const isCardOrder = order?.orderType === "marriage-card" || (!order?.service && Boolean(order?.cardOrderDetails?.cardTitle));
  const cardDet = order?.cardOrderDetails || {};
  const title = isCardOrder
    ? `${cardDet.cardTitle || "Marriage Card"} (${cardDet.quantity || 1} pcs)`
    : (order?.service?.name || "Digital Seva Order");
  const customer = order?.user?.name || "Customer";
  const stage = order?.timelineStage || "Order Placed";
  const greeting = getTimeGreeting();
  const thankYouVisit = "Thank you for choosing Verma Enterprises! Please visit us again for any digital services or printing needs.";
  const portalLine = "Portal: https://vermaenterprises.vercel.app/";

  let msgLines;
  if (order?.status === "rejected") {
    const rejectReason = String(order.reason || "Submitted details need review.").trim();
    msgLines = [
      `${greeting} ${customer},`,
      `We regret to inform you that your order for *${title}* has been *Rejected*.`,
      `Reason: ${rejectReason}`,
      "",
      `Thank you for visiting Verma Enterprises. Please visit our centre (Dasarthapur Chowk, Mangalpur Road) or contact +91 95468 53220 for help.`,
      portalLine
    ];
  } else if (order?.status === "completed" || stage === "Completed") {
    msgLines = [
      `${greeting} ${customer},`,
      `Your order for *${title}* is now *Completed*! You can download your final documents from My Applications.`,
      "",
      thankYouVisit,
      portalLine
    ];
  } else {
    const stageCopy = {
      "Order Placed": `We have received your order for *${title}* and queued it for review.`,
      "Documents Verified": `Your documents for *${title}* have been verified and accepted for processing.`,
      "Processing": `Your order for *${title}* is currently under active processing.`,
      "Design Proof": `The Shaadi card design proof for *${title}* is ready for your review.`,
      "Printing": `Your Shaadi cards for *${title}* are currently being printed with care.`,
      "Ready for Delivery": `Great news! Your order for *${title}* is *Ready for Delivery / Pickup* at Verma Enterprises.`
    };
    msgLines = [
      `${greeting} ${customer},`,
      stageCopy[stage] || `Your order for *${title}* has moved to *${stage}*.`
    ];
  }

  const rawId = String(order?.user?.identifier || "").trim();
  const digits = rawId.includes("@") ? "" : rawId.replace(/\D/g, "");
  let phone = "";
  if (digits.length === 10) phone = `91${digits}`;
  else if (digits.length >= 11 && digits.length <= 13) phone = digits;

  const text = encodeURIComponent(msgLines.join("\n"));
  return phone ? `https://wa.me/${phone}?text=${text}` : `https://wa.me/?text=${text}`;
}

function applyOrderFilter() {
  const search = (document.getElementById("searchBox")?.value || "").toLowerCase().trim();
  const searchMatched = search
    ? allOrders.filter(o => {
        const name = o.service?.name || (o.cardOrderDetails?.cardTitle
          ? `${o.cardOrderDetails.cardTitle} (${o.cardOrderDetails.quantity || 1} pcs)`
          : "");
        return `${o.user?.name || ""} ${o.user?.identifier || ""} ${name} ${o.status || ""} ${o.paymentStatus || ""}`
          .toLowerCase()
          .includes(search);
      })
    : allOrders;

  updateStats(searchMatched);
  let filtered;
  if (activeOrderStatus === "archived") {
    filtered = searchMatched.filter(o => Boolean(o.archived));
  } else if (activeOrderStatus === "due") {
    filtered = searchMatched.filter(o => {
      if (o.archived || o.status === "rejected") return false;
      const p = getOrderPaymentMetrics(o);
      return p.status !== "paid" && p.due > 0;
    });
  } else if (activeOrderStatus === "all") {
    filtered = searchMatched.filter(o => !o.archived);
  } else {
    filtered = searchMatched.filter(o => !o.archived && o.status === activeOrderStatus);
  }
  renderOrders(filtered);
  renderOverviewSummary();
}

function renderOverviewSummary() {
  const box = document.getElementById("overviewPendingList");
  const pendingList = allOrders.filter(o => !o.archived && o.status === "pending");
  const lowStockCards = allAdminCards
    .filter(c => Number(c.stock ?? 0) < LOW_STOCK_THRESHOLD)
    .sort((a, b) => Number(a.stock || 0) - Number(b.stock || 0));

  const ovOrders = document.getElementById("ovOrdersMeta");
  const ovServices = document.getElementById("ovServicesMeta");
  const ovCards = document.getElementById("ovCardsMeta");
  const ovRev = document.getElementById("ovRevenueMeta");

  if (ovOrders) ovOrders.textContent = `${pendingList.length} pending review · ${allOrders.filter(o => !o.archived).length} active`;
  if (ovServices) ovServices.textContent = `${allServices.length} active service(s)`;
  if (ovCards) {
    ovCards.textContent = lowStockCards.length
      ? `${allAdminCards.length} sample(s) · ${lowStockCards.length} low stock`
      : `${allAdminCards.length} wedding card sample(s)`;
  }
  if (ovRev) ovRev.textContent = `All-time gross ₹${Number(lastChartMetrics.total || 0).toLocaleString("en-IN")}`;

  const lowBoxWrap = document.getElementById("overviewLowStockBox");
  const lowList = document.getElementById("overviewLowStockList");
  if (lowBoxWrap && lowList) {
    if (lowStockCards.length) {
      lowBoxWrap.classList.remove("hidden");
      lowList.innerHTML = lowStockCards.slice(0, 6).map(card => {
        const stk = Number(card.stock || 0);
        return `
          <div class="overview-pending-item overview-lowstock-item">
            <div>
              <strong>${escHtml(card.title)} (${escHtml(card.actualSize)})</strong>
              <span>${stk === 0 ? "Out of stock — restock needed" : `Only ${stk} cards left (below ${LOW_STOCK_THRESHOLD})`}</span>
            </div>
            <button type="button" class="btn-secondary-sm" onclick="navigateToAdminHash('#cardsSection')">Restock</button>
          </div>`;
      }).join("");
    } else {
      lowBoxWrap.classList.add("hidden");
      lowList.innerHTML = "";
    }
  }

  if (!box) return;
  if (!pendingList.length) {
    box.innerHTML = `<p style="color:var(--ink-muted);font-size:13.5px;">All caught up — zero pending orders right now.</p>`;
    return;
  }

  box.innerHTML = pendingList.slice(0, 4).map(order => {
    const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
    const title = isCardOrder
      ? `${order.cardOrderDetails?.cardTitle || "Marriage Card"} (${order.cardOrderDetails?.quantity || 1} pcs)`
      : (order.service?.name || "Service");
    return `
      <div class="overview-pending-item">
        <div>
          <strong>${escHtml(title)}</strong>
          <span>${escHtml(order.user?.name || "User")} · ${escHtml(order.timelineStage || "Order Placed")}</span>
        </div>
        <button type="button" class="btn-secondary-sm" onclick="navigateToAdminHash('#ordersSection')">Review</button>
      </div>`;
  }).join("");
}

function updateStats(orders) {
  const activeOrders = orders.filter(x => !x.archived);
  const total     = activeOrders.length;
  const pending   = activeOrders.filter(x => x.status === "pending").length;
  const completed = orders.filter(x => x.status === "completed").length;
  const rejected  = orders.filter(x => x.status === "rejected").length;

  let todayRevenue = 0, weeklyRevenue = 0, monthlyRevenue = 0, totalRevenue = 0;
  const now = new Date();

  orders.forEach(order => {
    if (order.status !== "completed") return;
    const price     = Number(order.service?.finalPrice || order.cardOrderDetails?.totalPrice || 0);
    const orderDate = new Date(order.createdAt);
    totalRevenue += price;
    if (orderDate.toDateString() === now.toDateString()) todayRevenue += price;
    if ((now - orderDate) / 86400000 <= 7) weeklyRevenue += price;
    if (orderDate.getMonth() === now.getMonth() && orderDate.getFullYear() === now.getFullYear()) monthlyRevenue += price;
  });

  setText("totalOrders", total);
  setText("pendingOrders", pending);
  setText("completedOrders", completed);
  setText("rejectedOrders", rejected);
  setText("todayRevenue", `₹${todayRevenue}`);
  setText("weeklyRevenue", `₹${weeklyRevenue}`);
  setText("monthlyRevenue", `₹${monthlyRevenue}`);
  setText("totalRevenue", `₹${totalRevenue}`);

  updatePendingNavBadge(pending);
  drawCharts(todayRevenue, weeklyRevenue, monthlyRevenue, totalRevenue);
}

function syncPaymentInputFromSelect(id, totalAmount) {
  const sel = document.getElementById(`payStatus-${id}`);
  const amt = document.getElementById(`payAmount-${id}`);
  if (!sel || !amt) return;
  if (sel.value === "unpaid") amt.value = "0";
  else if (sel.value === "paid" && Number(totalAmount) > 0) amt.value = String(totalAmount);
}

async function saveOrderPayment(id) {
  const paymentStatus = document.getElementById(`payStatus-${id}`)?.value || "unpaid";
  const paidAmount = Math.max(0, Number(document.getElementById(`payAmount-${id}`)?.value) || 0);
  return Core()?.runExclusive(`order:payment:${id}`, async () => {
    try {
      const res = await fetch(`${API}/orders/payment/${id}`, {
        method: "PUT",
        headers: jsonHeaders(),
        body: JSON.stringify({ paymentStatus, paidAmount })
      });
      const data = await res.json();
      if (data.success && data.order) {
        const idx = allOrders.findIndex(o => o._id === id);
        if (idx !== -1) allOrders[idx] = data.order;
        Core()?.invalidateCache("/orders");
        applyOrderFilter();
        showToast("Payment details updated");
      } else {
        showToast(data.message || "Failed to update payment");
      }
    } catch {
      showToast("Network error updating payment");
    }
  });
}

async function toggleArchiveOrder(id, archived) {
  return Core()?.runExclusive(`order:archive:${id}`, async () => {
    try {
      const res = await fetch(`${API}/orders/archive/${id}`, {
        method: "PUT",
        headers: jsonHeaders(),
        body: JSON.stringify({ archived: Boolean(archived) })
      });
      const data = await res.json();
      if (data.success && data.order) {
        const idx = allOrders.findIndex(o => o._id === id);
        if (idx !== -1) allOrders[idx] = data.order;
        Core()?.invalidateCache("/orders");
        applyOrderFilter();
        showToast(archived ? "Order moved to Archive" : "Order restored to queue");
      } else {
        showToast(data.message || "Archive update failed");
      }
    } catch {
      showToast("Network error updating archive");
    }
  });
}

async function archiveCompletedOrders() {
  const completedCount = allOrders.filter(o => o.status === "completed" && !o.archived).length;
  if (!completedCount) return showToast("No active completed orders to archive");
  return Core()?.runExclusive("order:archiveCompleted", async () => {
    try {
      const res = await fetch(`${API}/orders/archive-completed`, {
        method: "PUT",
        headers: jsonHeaders(),
        body: JSON.stringify({ olderThanDays: 0 })
      });
      const data = await res.json();
      if (data.success) {
        Core()?.invalidateCache("/orders");
        await loadOrders(true);
        showToast(`Archived ${data.modifiedCount ?? completedCount} completed order(s)`);
      } else {
        showToast(data.message || "Bulk archive failed");
      }
    } catch {
      showToast("Network error archiving completed orders");
    }
  });
}

async function sendOrderReminder(orderId) {
  return Core()?.runExclusive(`order:remind:${orderId}`, async () => {
    try {
      const res = await fetch(`${API}/notifications/remind/${orderId}`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({})
      });
      const data = await res.json();
      if (data?.success) {
        showToast(data.telegramSent ? "Bell + Telegram reminder sent!" : "In-app Bell reminder sent!");
      } else {
        showToast(data?.message || "Failed to send reminder");
      }
    } catch {
      showToast("Network error sending reminder");
    }
  });
}

async function openBroadcastModal() {
  document.getElementById("broadcastModal")?.classList.remove("hidden");
  const statusEl = document.getElementById("adminTgStatusPill");
  if (statusEl) statusEl.textContent = "Checking Telegram Bot status...";
  try {
    const res = await fetch(`${API}/notifications/telegram/admin-status`, { headers: authHeaders() });
    const data = await res.json();
    if (statusEl && data?.success) {
      statusEl.textContent = data.configured
        ? `Telegram Bot @${data.botUsername || "configured"} active · ${data.linkedCustomers || 0} customer(s) linked`
        : "Bell alerts active · Add TELEGRAM_BOT_TOKEN in .env to enable Telegram Bot delivery";
    }
  } catch {
    if (statusEl) statusEl.textContent = "In-app real-time Bell broadcast ready";
  }
}

function closeBroadcastModal() {
  document.getElementById("broadcastModal")?.classList.add("hidden");
}

async function sendAdminBroadcast() {
  const title = document.getElementById("broadcastTitle")?.value.trim() || "";
  const message = document.getElementById("broadcastMessage")?.value.trim() || "";
  const type = document.getElementById("broadcastType")?.value || "reminder";
  if (!title || !message) return showToast("Enter both alert title and message");

  return Core()?.runExclusive("admin:broadcast", async () => {
    const btn = document.getElementById("sendBroadcastBtn");
    if (btn) { btn.disabled = true; btn.textContent = "Sending..."; }
    try {
      const res = await fetch(`${API}/notifications/broadcast`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ title, message, type })
      });
      const data = await res.json();
      if (data?.success) {
        showToast("Broadcast sent to all customers!");
        document.getElementById("broadcastTitle").value = "";
        document.getElementById("broadcastMessage").value = "";
        closeBroadcastModal();
      } else {
        showToast(data?.message || "Failed to send broadcast");
      }
    } catch {
      showToast("Network error sending broadcast");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Send Notification"; }
    }
  });
}

function renderOrders(orders) {
  const box = document.getElementById("orders");
  if (!box) return;
  if (!orders.length) {
    box.innerHTML = `<p style="padding:20px;color:var(--ink-muted);">No orders found matching your current tab or search.</p>`;
    return;
  }

  box.innerHTML = orders.map(order => {
    const currentStage = order.timelineStage || "Order Placed";
    const isCardOrder = order.orderType === "marriage-card" || (!order.service && Boolean(order.cardOrderDetails?.cardTitle));
    const cardDet = order.cardOrderDetails || {};
    const orderTitle = isCardOrder
      ? `${cardDet.cardTitle || "Marriage Card"} (${cardDet.quantity || 1} pcs)`
      : (order.service?.name || "Service");
    const timelineList = isCardOrder ? CARD_TIMELINE_STAGES : TIMELINE_STAGES;
    const timelineOptions = timelineList.map(stage =>
      `<option value="${stage}" ${stage === currentStage ? "selected" : ""}>${stage}</option>`
    ).join("");

    const pay = getOrderPaymentMetrics(order);
    const isRejected = order.status === "rejected";
    const payLabel = pay.status === "paid"
      ? `Paid ₹${pay.total.toLocaleString("en-IN")}`
      : pay.status === "advance"
        ? `Adv ₹${pay.paid.toLocaleString("en-IN")} · Due ₹${pay.due.toLocaleString("en-IN")}`
        : (pay.total > 0 ? `Due ₹${pay.due.toLocaleString("en-IN")}` : "Unpaid");
    const waHref = buildWhatsAppOrderUrl(order);

    const metaAmountHtml = isRejected
      ? (isCardOrder ? `<p style="font-size:12px;color:var(--ink-secondary);margin:6px 0 2px;">Size: <strong>${escHtml(cardDet.actualSize || "Standard")}</strong></p>` : "")
      : (isCardOrder
          ? `<p style="font-size:12px;color:var(--ink-secondary);margin:6px 0 2px;">Size: <strong>${escHtml(cardDet.actualSize || "Standard")}</strong> · Total: <strong>₹${pay.total.toLocaleString("en-IN")}</strong></p>`
          : (pay.total > 0 ? `<p style="font-size:12px;color:var(--ink-secondary);margin:4px 0 2px;">Order Total: <strong>₹${pay.total.toLocaleString("en-IN")}</strong></p>` : ""));

    return `
      <div class="admin-order-card">
        <div style="display:flex;align-items:center;gap:10px;">
          ${isCardOrder && cardDet.imageUrl ? `<img class="admin-card-order-thumb" src="${resolveFileURL(cardDet.imageUrl)}" alt="Card">` : ""}
          <div>
            <h3>${escHtml(orderTitle)}</h3>
            <p>${escHtml(order.user?.name || "User")} (${escHtml(order.user?.identifier || "")})</p>
          </div>
        </div>
        ${metaAmountHtml}
        ${isCardOrder && cardDet.printNotes ? `<p style="font-size:12px;color:var(--ink-muted);margin-bottom:4px;">Print Notes: ${escHtml(cardDet.printNotes)}</p>` : ""}
        <small>${new Date(order.createdAt).toLocaleString()}</small>

        <div class="order-status-row">
          <span class="status-badge status-${order.status}">${escHtml(order.status)}</span>
          ${!isRejected ? `<span class="timeline-stage-pill">${escHtml(currentStage)}</span>` : ""}
          ${!isRejected ? `<span class="pay-badge ${pay.status}">${escHtml(payLabel)}</span>` : ""}
          ${order.archived ? `<span class="archived-badge">Archived</span>` : ""}
        </div>

        ${order.reason ? `<p class="order-reject-reason">Reason: ${escHtml(order.reason)}</p>` : ""}

        ${!isRejected ? `
          <div class="timeline-control-wrap">
            <select class="timeline-select" id="timeline-${order._id}">${timelineOptions}</select>
            <button type="button" class="timeline-update-btn" onclick="updateTimeline('${order._id}')">Update Stage</button>
          </div>

          <div class="payment-control-wrap">
            <select id="payStatus-${order._id}" onchange="syncPaymentInputFromSelect('${order._id}', ${pay.total})">
              <option value="unpaid" ${pay.status === "unpaid" ? "selected" : ""}>Unpaid</option>
              <option value="advance" ${pay.status === "advance" ? "selected" : ""}>Advance Paid</option>
              <option value="paid" ${pay.status === "paid" ? "selected" : ""}>Paid Full</option>
            </select>
            <input type="number" class="payment-amount-input" id="payAmount-${order._id}" min="0" value="${pay.paid}" placeholder="₹ Paid" aria-label="Paid Amount">
            <button type="button" class="payment-save-btn" onclick="saveOrderPayment('${order._id}')">Save Pay</button>
          </div>` : ""}

        <div class="order-comms-row">
          <a class="wa-notify-btn" href="${waHref}" target="_blank" rel="noopener noreferrer" title="Open pre-filled WhatsApp update">
            <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <path d="M21 11.5a8.38 8.38 0 0 1-.9 3.8 8.5 8.5 0 0 1-7.6 4.7 8.38 8.38 0 0 1-3.8-.9L3 21l1.9-5.7a8.38 8.38 0 0 1-.9-3.8 8.5 8.5 0 0 1 4.7-7.6 8.38 8.38 0 0 1 3.8-.9h.5a8.48 8.48 0 0 1 8 8v.5z"/>
            </svg>
            <span>Notify WhatsApp</span>
          </a>
          <button type="button" class="bell-remind-btn" onclick="sendOrderReminder('${order._id}')" title="Send instant Bell + Telegram notification">
            <svg width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" aria-hidden="true">
              <path d="M18 8a6 6 0 0 0-12 0c0 7-3 9-3 9h18s-3-2-3-9"/>
              <path d="M13.73 21a2 2 0 0 1-3.46 0"/>
            </svg>
            <span>Bell / TG Alert</span>
          </button>
          ${order.status !== "pending" ? `
            <button type="button" class="archive-order-btn" onclick="toggleArchiveOrder('${order._id}', ${!order.archived})">
              ${order.archived ? "Restore" : "Archive"}
            </button>` : ""}
        </div>

        <div class="admin-order-right">
          ${(order.files || []).map((file, fi) => `
            <a class="user-file-btn" target="_blank" rel="noopener noreferrer" href="${resolveFileURL(file)}">
              Document ${order.files.length > 1 ? fi + 1 : ""}
            </a>`).join("")}
          ${Array.from(new Set([
            ...(Array.isArray(order.finalWorkFiles) ? order.finalWorkFiles : []),
            ...(order.finalWorkFile ? [order.finalWorkFile] : [])
          ].filter(Boolean))).map((fw, wi, arr) => `
            <a class="final-work-btn" target="_blank" rel="noopener noreferrer" href="${resolveFileURL(fw)}">
              Final Work ${arr.length > 1 ? wi + 1 : ""}
            </a>`).join("")}
        </div>

        ${order.status === "pending" ? `
          <div class="admin-actions">
            <button type="button" onclick="completeOrder('${order._id}')">Complete</button>
            <input id="reason-${order._id}" placeholder="Rejection reason...">
            <button type="button" onclick="rejectOrder('${order._id}')">Reject</button>
          </div>` : ""}

        ${order.status === "completed" ? `
          <div class="admin-actions admin-upload-row">
            <label class="admin-file-picker" for="work-${order._id}" id="workLabel-${order._id}">
              <input type="file" id="work-${order._id}" class="admin-file-input" multiple onchange="handleAdminFileChange('${order._id}', this)">
              <span class="afp-icon" aria-hidden="true">
                <svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M21 15v4a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2v-4"/><polyline points="17 8 12 3 7 8"/><line x1="12" y1="3" x2="12" y2="15"/></svg>
              </span>
              <span class="afp-text">
                <span class="afp-title">Upload Final Work</span>
                <span class="afp-filename" id="workFileName-${order._id}">PDF, PNG, JPG, WEBP</span>
              </span>
            </label>
            <button type="button" class="admin-upload-submit-btn" id="workBtn-${order._id}" onclick="uploadWork('${order._id}')">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M5 12l5 5L20 7"/></svg>
              <span>Submit</span>
            </button>
            <div class="admin-work-chips hidden" id="workChips-${order._id}"></div>
          </div>` : ""}
      </div>`;
  }).join("");
}

/* ORDER ACTIONS WITH DOUBLE-SUBMIT LOCKS */
async function completeOrder(id) {
  return Core()?.runExclusive(`order:complete:${id}`, async () => {
    await fetch(`${API}/orders/update/${id}`, {
      method: "PUT", headers: jsonHeaders(), body: JSON.stringify({ status: "completed" })
    });
    showToast("Order marked completed");
    loadOrders(true);
  });
}

async function rejectOrder(id) {
  const reason = document.getElementById(`reason-${id}`)?.value?.trim();
  if (!reason) return showToast("Please enter a rejection reason");
  return Core()?.runExclusive(`order:reject:${id}`, async () => {
    await fetch(`${API}/orders/update/${id}`, {
      method: "PUT", headers: jsonHeaders(), body: JSON.stringify({ status: "rejected", reason })
    });
    showToast("Order rejected");
    loadOrders(true);
  });
}

const _adminWorkQueue = {};

function handleAdminFileChange(id, inputEl) {
  const picked = Array.from(inputEl?.files || []);
  if (!_adminWorkQueue[id]) _adminWorkQueue[id] = [];

  picked.forEach(file => {
    const exists = _adminWorkQueue[id].some(f => f.name === file.name && f.size === file.size);
    if (!exists) _adminWorkQueue[id].push(file);
  });

  if (inputEl) inputEl.value = "";
  _renderAdminWorkChips(id);
}

function removeAdminWorkFile(id, idx) {
  if (!_adminWorkQueue[id]) return;
  _adminWorkQueue[id].splice(idx, 1);
  _renderAdminWorkChips(id);
}

function _renderAdminWorkChips(id) {
  const files   = _adminWorkQueue[id] || [];
  const labelEl = document.getElementById(`workLabel-${id}`);
  const nameEl  = document.getElementById(`workFileName-${id}`);
  const chipsEl = document.getElementById(`workChips-${id}`);

  if (labelEl && nameEl) {
    if (files.length === 1) {
      labelEl.classList.add("is-selected");
      nameEl.textContent = files[0].name;
      nameEl.title = files[0].name;
    } else if (files.length > 1) {
      labelEl.classList.add("is-selected");
      nameEl.textContent = `${files.length} files selected`;
      nameEl.title = files.map(f => f.name).join(", ");
    } else {
      labelEl.classList.remove("is-selected");
      nameEl.textContent = "PDF, PNG, JPG, WEBP";
      nameEl.title = "";
    }
  }

  if (chipsEl) {
    if (!files.length) {
      chipsEl.classList.add("hidden");
      chipsEl.innerHTML = "";
    } else {
      chipsEl.classList.remove("hidden");
      chipsEl.innerHTML = files.map((f, i) => `
        <span class="admin-work-chip" title="${escHtml(f.name)}">
          <span>${escHtml(f.name)}</span>
          <button type="button" class="admin-work-chip-del" onclick="removeAdminWorkFile('${id}', ${i})" aria-label="Remove">✕</button>
        </span>
      `).join("");
    }
  }
}

async function uploadWork(id) {
  const fileInput = document.getElementById(`work-${id}`);
  const queued = (_adminWorkQueue[id] && _adminWorkQueue[id].length)
    ? [..._adminWorkQueue[id]]
    : Array.from(fileInput?.files || []);

  if (!queued.length) return showToast("Please select files to upload");

  return Core()?.runExclusive(`order:upload:${id}`, async () => {
    const btn = document.getElementById(`workBtn-${id}`);
    if (btn) { btn.disabled = true; btn.querySelector("span").textContent = "Uploading..."; }

    try {
      const fd = new FormData();
      queued.forEach(f => fd.append("workFile", f));
      const res = await fetch(`${API}/orders/upload-work/${id}`, {
        method: "POST", headers: authHeaders(), body: fd
      });
      const data = await res.json().catch(() => ({
        success: false,
        message: res.status >= 400 ? "Unexpected field" : "Upload failed"
      }));

      if (data.success) {
        _adminWorkQueue[id] = [];
        showToast(queued.length > 1 ? `${queued.length} files uploaded` : "File uploaded");
        loadOrders(true);
      } else if (/unexpected field/i.test(data.message || "") && queued.length > 1) {
        showToast("Run local backend (npm start) or redeploy Render for multi-file upload");
      } else {
        showToast(data.message || "Upload failed");
      }
    } catch {
      showToast("Upload failed");
    } finally {
      if (btn) { btn.disabled = false; btn.querySelector("span").textContent = "Submit"; }
    }
  });
}

async function updateTimeline(orderId) {
  const stage = document.getElementById(`timeline-${orderId}`)?.value;
  if (!stage) return;
  return Core()?.runExclusive(`order:timeline:${orderId}`, async () => {
    try {
      const res  = await fetch(`${API}/orders/timeline/${orderId}`, {
        method: "PUT", headers: jsonHeaders(), body: JSON.stringify({ timelineStage: stage })
      });
      const data = await res.json();
      if (data.success) {
        showToast(`Stage updated: ${stage}`);
        loadOrders(true);
      } else {
        showToast(data.message || "Failed to update timeline");
      }
    } catch { showToast("Network error"); }
  });
}

/* BACKGROUND QUEUE CSV EXPORT */
async function queueExportOrders() {
  const search = document.getElementById("searchBox")?.value?.trim() || "";
  return Core()?.runExclusive("admin:exportCsv", async () => {
    try {
      const res = await fetch(`${API}/orders/export/queue`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ status: "all", search })
      });

      if (res.ok && window.VETaskQueue) {
        const qData = await res.json();
        showToast("Orders CSV export queued in background");
        await window.VETaskQueue.trackBackendJob({
          jobId: qData.jobId,
          title: "Orders Revenue Export (.csv)",
          token: getToken(),
          apiBase: API
        });
        showToast("CSV export downloaded");
        return;
      }

      /* Fallback client CSV export if remote backend hasn't redeployed /export/queue yet */
      const rows = [["Customer", "Contact", "Service", "Total (INR)", "Status", "Stage", "Date"].join(",")];
      allOrders.forEach(o => {
        const esc = v => `"${String(v ?? "").replace(/"/g, '""')}"`;
        rows.push([
          esc(o.user?.name), esc(o.user?.identifier),
          esc(o.service?.name || (o.cardOrderDetails?.cardTitle ? `${o.cardOrderDetails.cardTitle} (${o.cardOrderDetails.quantity} pcs)` : "Service")),
          esc(o.service?.finalPrice || o.service?.basePrice || o.cardOrderDetails?.totalPrice || 0),
          esc(o.status), esc(o.timelineStage || "Order Placed"),
          esc(new Date(o.createdAt).toISOString())
        ].join(","));
      });
      const blob = new Blob([rows.join("\r\n")], { type: "text/csv;charset=utf-8" });
      const url  = URL.createObjectURL(blob);
      const a    = document.createElement("a");
      a.href     = url;
      a.download = `verma-enterprises-orders-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1500);
      showToast("CSV exported locally");
    } catch (err) {
      console.error("CSV export error:", err);
      showToast("Failed to export orders CSV");
    }
  });
}

/* CHARTS */
let barChartInstance = null, lineChartInstance = null;

function drawCharts(today, week, month, total) {
  lastChartMetrics = { today, week, month, total };
  if (typeof Chart === "undefined") return;
  const barCtx  = document.getElementById("barChart")?.getContext("2d");
  const lineCtx = document.getElementById("lineChart")?.getContext("2d");
  if (!barCtx || !lineCtx) return;

  if (barChartInstance)  barChartInstance.destroy();
  if (lineChartInstance) lineChartInstance.destroy();

  const isDark     = document.documentElement.getAttribute("data-theme") !== "light";
  const tickColor  = isDark ? "#C9B6FF" : "#0A0910";
  const gridColor  = isDark ? "rgba(201, 182, 255, 0.12)" : "#DDD5FF";
  const scaleCfg = {
    x: { grid: { display: false }, ticks: { color: tickColor, font: { size: 12 } } },
    y: { grid: { color: gridColor }, ticks: { color: tickColor, font: { size: 12 } } }
  };

  barChartInstance = new Chart(barCtx, {
    type: "bar",
    data: {
      labels: ["Today", "Week", "Month", "All Time"],
      datasets: [{
        label: "Revenue (₹)",
        data: [today, week, month, total],
        backgroundColor: ["#C9B6FF", "#FF8354", "#FF5B1F", "#9E82FF"],
        borderRadius: 8
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: scaleCfg }
  });

  lineChartInstance = new Chart(lineCtx, {
    type: "line",
    data: {
      labels: ["Today", "Week", "Month", "All Time"],
      datasets: [{
        label: "Cumulative Growth (₹)",
        data: [today, week, month, total],
        fill: true,
        tension: 0.35,
        borderWidth: 2.5,
        borderColor: "#FF5B1F",
        backgroundColor: isDark ? "rgba(255, 91, 31, 0.18)" : "rgba(255, 91, 31, 0.12)",
        pointBackgroundColor: "#C9B6FF",
        pointBorderColor: isDark ? "#0A0910" : "#FFFFFF",
        pointBorderWidth: 2,
        pointRadius: 5
      }]
    },
    options: { responsive: true, maintainAspectRatio: false, plugins: { legend: { display: false } }, scales: scaleCfg }
  });
}

// Admin profile & OTP modal
async function openAdminProfile() {
  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/auth/me`, { headers: authHeaders(), ttlMs: 30000 })
      : await fetch(`${API}/auth/me`, { headers: authHeaders() }).then(r => r.json());
    if (data.success) {
      document.getElementById("adminName").value       = data.user.name;
      document.getElementById("adminIdentifier").value = data.user.identifier;
    }
    document.getElementById("adminProfileModal").classList.remove("hidden");
  } catch { showToast("Could not load admin profile"); }
}

function closeAdminProfile() {
  document.getElementById("adminProfileModal").classList.add("hidden");
}

function adminEvaluatePassword(pwd) {
  if (!pwd) return { valid: false, strength: 0, label: "" };
  const hasUpper   = /[A-Z]/.test(pwd);
  const hasLower   = /[a-z]/.test(pwd);
  const hasDigit   = /\d/.test(pwd);
  const hasSpecial = /[^A-Za-z0-9]/.test(pwd);
  const longEnough = pwd.length >= 6;
  const valid      = hasUpper && hasDigit && hasSpecial && longEnough;
  const score      = [hasUpper, hasLower, hasDigit, hasSpecial, longEnough, pwd.length >= 10].filter(Boolean).length;
  let strength = 0, label = "Weak";
  if (score > 4) { strength = 2; label = "Strong"; }
  else if (score > 2) { strength = 1; label = "Medium"; }
  return { valid, strength, label };
}

function checkAdminProfilePwdStrength(pwd) {
  const bar = document.getElementById("adminProfileStrengthBar");
  const msg = document.getElementById("adminProfileStrengthMsg");
  if (!bar || !msg) return;
  if (!pwd) { bar.style.width = "0%"; msg.textContent = ""; return; }
  const { strength, label, valid } = adminEvaluatePassword(pwd);
  const widths = ["33%", "66%", "100%"];
  const colors = ["#DC2626", "#D97706", "#15803D"];
  bar.style.width      = widths[strength];
  bar.style.background = colors[strength];
  msg.textContent      = valid ? `${label} password` : `${label} — include uppercase, number & symbol`;
  msg.style.color      = colors[strength];
}

function toggleAdminPass(inputId, iconEl) {
  const input = document.getElementById(inputId);
  if (!input) return;
  input.type = input.type === "password" ? "text" : "password";
  if (iconEl) iconEl.textContent = input.type === "text" ? "Hide" : "Show";
}

async function sendAdminOtp() {
  const identifier = document.getElementById("adminIdentifier").value.trim();
  if (!identifier) return showToast("Admin email missing");
  return Core()?.runExclusive("admin:sendOtp", async () => {
    try {
      const res  = await fetch(`${API}/otp/send-otp`, {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ identifier, purpose: "admin-profile" })
      });
      const data = await res.json();
      showToast(data.message || "7-digit OTP sent (valid 2 mins, one-use only)");
    } catch { showToast("Failed to send OTP"); }
  });
}

async function changeAdminPassword() {
  const pass    = document.getElementById("adminPass")?.value || "";
  const confirm = document.getElementById("adminConfirm")?.value || "";
  const otp     = document.getElementById("adminOtp")?.value.trim() || "";

  if (!/^\d{7}$/.test(otp)) return showToast("Enter the 7-digit OTP sent to your email");
  if (!adminEvaluatePassword(pass).valid) return showToast("Password too weak");
  if (pass !== confirm) return showToast("Passwords do not match");

  return Core()?.runExclusive("admin:changePwd", async () => {
    try {
      const res  = await fetch(`${API}/auth/admin-change-password-direct`, {
        method: "POST",
        headers: jsonHeaders(),
        body: JSON.stringify({ otp, newPassword: pass })
      });
      const data = await res.json();
      showToast(data.message || (data.success ? "Password updated" : "Failed"));
      if (data.success) closeAdminProfile();
    } catch { showToast("Network error"); }
  });
}

// Marriage Cards management (owner CRUD, prices, stock, sizes, photos)
let allAdminCards = [];
let editingCardId = null;

function previewAdminCardPhotos(fileList, stripId) {
  const strip = document.getElementById(stripId);
  if (!strip) return;
  const files = Array.from(fileList || []).slice(0, 6);
  strip.innerHTML = "";
  files.forEach(file => {
    const url = URL.createObjectURL(file);
    const img = document.createElement("img");
    img.src = url;
    img.alt = file.name;
    img.onload = () => URL.revokeObjectURL(url);
    strip.appendChild(img);
  });
}

async function loadAdminCards(forceRefresh = false) {
  const grid = document.getElementById("adminCardsList");
  if (!grid) return;
  if (forceRefresh) Core()?.invalidateCache("/cards");

  try {
    const data = Core()
      ? await Core().fetchDeduped(`${API}/cards/admin`, { headers: authHeaders(), ttlMs: forceRefresh ? 0 : 15000 })
      : await fetch(`${API}/cards/admin`, { headers: authHeaders() }).then(r => r.json());

    allAdminCards = Array.isArray(data?.cards) ? data.cards : [];
    renderAdminCards();
    if (typeof renderOverviewSummary === "function") renderOverviewSummary();
  } catch (err) {
    console.error("Load admin cards error:", err);
    grid.innerHTML = `<p style="padding:18px;color:var(--ink-muted);">Failed to load Shaadi cards.</p>`;
  }
}

function renderAdminCards() {
  const grid = document.getElementById("adminCardsList");
  if (!grid) return;

  if (!allAdminCards.length) {
    grid.innerHTML = `<p style="padding:18px;color:var(--ink-muted);">No marriage card samples added yet. Add your first sample above.</p>`;
    return;
  }

  grid.innerHTML = allAdminCards.map(card => {
    const stk = Number(card.stock ?? 0);
    const isLow = stk < LOW_STOCK_THRESHOLD;
    const stockBadge = stk === 0 ? "Out of Stock" : (isLow ? `Low Stock · ${stk}` : "");
    return `
    <div class="admin-card-item ${isLow ? "is-low-stock" : ""}">
      <div class="admin-card-thumb">
        <img src="${resolveFileURL(card.imageUrl)}" alt="${escHtml(card.title)}">
        ${stockBadge ? `<span class="low-stock-pill">${stockBadge}</span>` : ""}
        <span class="admin-card-size-tag">${escHtml(card.actualSize)}</span>
      </div>
      <div class="admin-card-body">
        <div class="admin-card-title">${escHtml(card.title)}</div>
        <div class="admin-card-sub">${escHtml(card.code || "SC")} · ${escHtml(card.paperFinish || "Cardstock")} · Min ${Math.max(100, Number(card.minOrderQty) || 100)}</div>
        <div class="admin-card-inline-edit">
          <div>
            <label for="cardPrice-${card._id}">Price (₹ ${escHtml(card.priceUnit || "per card")})</label>
            <input id="cardPrice-${card._id}" type="number" min="0" value="${Number(card.price || 0)}">
          </div>
          <div>
            <label for="cardStock-${card._id}">Stock</label>
            <input id="cardStock-${card._id}" type="number" min="0" value="${stk}">
          </div>
          <button type="button" class="admin-card-save-btn" onclick="quickSaveAdminCard('${card._id}')">Save</button>
        </div>
        <div class="admin-card-actions">
          <button type="button" onclick="openEditCardModal('${card._id}')">Edit Details</button>
          <button type="button" class="danger-btn" onclick="deleteAdminCard('${card._id}')">Delete</button>
        </div>
      </div>
    </div>`;
  }).join("");
}

async function addAdminCard() {
  const title = document.getElementById("cardTitle")?.value.trim() || "";
  const actualSize = document.getElementById("cardSize")?.value.trim() || "";
  const price = document.getElementById("cardPrice")?.value || "0";
  const minQtyVal = Math.max(100, parseInt(document.getElementById("cardMinQty")?.value, 10) || 100);
  const stockRaw = document.getElementById("cardStock")?.value;
  const stockVal = stockRaw !== undefined && stockRaw !== "" ? Math.max(0, parseInt(stockRaw, 10) || 0) : 1500;
  const files = Array.from(document.getElementById("cardImagesInput")?.files || []);

  if (!title) return showToast("Enter card title");
  if (!actualSize) return showToast("Enter actual card size (e.g. 9 x 6 inches)");
  if (!files.length) return showToast("Upload at least one sample photo");

  return Core()?.runExclusive("admin:addCard", async () => {
    const btn = document.getElementById("addCardBtn");
    const btnSpan = btn?.querySelector("span");
    if (btn) {
      btn.disabled = true;
      if (btnSpan) btnSpan.textContent = "Uploading Card...";
    }
    try {
      const fd = new FormData();
      fd.append("title", title);
      fd.append("code", document.getElementById("cardCode")?.value.trim() || "");
      fd.append("actualSize", actualSize);
      fd.append("paperFinish", document.getElementById("cardFinish")?.value.trim() || "");
      fd.append("price", price);
      fd.append("priceUnit", document.getElementById("cardPriceUnit")?.value || "per card");
      fd.append("minOrderQty", String(minQtyVal));
      fd.append("stock", String(stockVal));
      fd.append("description", document.getElementById("cardDesc")?.value.trim() || "");
      files.slice(0, 6).forEach(f => fd.append("cardImages", f));

      const res = await fetch(`${API}/cards`, {
        method: "POST",
        headers: authHeaders(),
        body: fd
      });
      const data = await res.json();
      if (data.success) {
        showToast("Shaadi card sample added");
        ["cardTitle", "cardCode", "cardSize", "cardFinish", "cardPrice", "cardDesc"].forEach(id => {
          const el = document.getElementById(id);
          if (el) el.value = "";
        });
        if (document.getElementById("cardMinQty")) document.getElementById("cardMinQty").value = "100";
        if (document.getElementById("cardStock")) document.getElementById("cardStock").value = "1500";
        if (document.getElementById("cardImagesInput")) document.getElementById("cardImagesInput").value = "";
        if (document.getElementById("cardPhotoPreviewStrip")) document.getElementById("cardPhotoPreviewStrip").innerHTML = "";
        loadAdminCards(true);
      } else {
        showToast(data.message || "Failed to add card");
      }
    } catch {
      showToast("Network error adding card");
    } finally {
      if (btn) {
        btn.disabled = false;
        if (btnSpan) btnSpan.textContent = "Add Shaadi Card";
      }
    }
  });
}

async function quickSaveAdminCard(id) {
  const price = document.getElementById(`cardPrice-${id}`)?.value;
  const stock = document.getElementById(`cardStock-${id}`)?.value;
  return Core()?.runExclusive(`admin:quickCard:${id}`, async () => {
    try {
      const res = await fetch(`${API}/cards/${id}/stock`, {
        method: "PATCH",
        headers: jsonHeaders(),
        body: JSON.stringify({ price: Number(price), stock: Number(stock) })
      });
      const data = await res.json();
      if (data.success) {
        showToast("Card price & stock saved");
        loadAdminCards(true);
      } else {
        showToast(data.message || "Update failed");
      }
    } catch {
      showToast("Network error");
    }
  });
}

function openEditCardModal(id) {
  const card = allAdminCards.find(c => c._id === id);
  if (!card) return;
  editingCardId = id;
  document.getElementById("editCardTitle").value = card.title || "";
  document.getElementById("editCardCode").value = card.code || "";
  document.getElementById("editCardSize").value = card.actualSize || "";
  document.getElementById("editCardFinish").value = card.paperFinish || "";
  document.getElementById("editCardPrice").value = card.price ?? 0;
  document.getElementById("editCardUnit").value = card.priceUnit || "per card";
  document.getElementById("editCardMinQty").value = Math.max(100, Number(card.minOrderQty) || 100);
  document.getElementById("editCardStock").value = card.stock ?? 0;
  document.getElementById("editCardDesc").value = card.description || "";
  if (document.getElementById("editCardImagesInput")) document.getElementById("editCardImagesInput").value = "";
  const strip = document.getElementById("editCardPhotoPreviewStrip");
  if (strip) {
    const imgs = (Array.isArray(card.galleryUrls) && card.galleryUrls.length) ? card.galleryUrls : [card.imageUrl];
    strip.innerHTML = imgs.filter(Boolean).map(u => `<img src="${resolveFileURL(u)}" alt="Current">`).join("");
  }
  document.getElementById("editCardModal")?.classList.remove("hidden");
}

function closeEditCardModal() {
  document.getElementById("editCardModal")?.classList.add("hidden");
  editingCardId = null;
}

async function saveEditCard() {
  if (!editingCardId) return;
  const id = editingCardId;
  return Core()?.runExclusive(`admin:editCard:${id}`, async () => {
    const btn = document.getElementById("saveEditCardBtn");
    if (btn) { btn.disabled = true; btn.textContent = "Saving..."; }
    try {
      const fd = new FormData();
      fd.append("title", document.getElementById("editCardTitle").value.trim());
      fd.append("code", document.getElementById("editCardCode").value.trim());
      fd.append("actualSize", document.getElementById("editCardSize").value.trim());
      fd.append("paperFinish", document.getElementById("editCardFinish").value.trim());
      fd.append("price", document.getElementById("editCardPrice").value);
      fd.append("priceUnit", document.getElementById("editCardUnit").value);
      fd.append("minOrderQty", document.getElementById("editCardMinQty").value);
      fd.append("stock", document.getElementById("editCardStock").value);
      fd.append("description", document.getElementById("editCardDesc").value.trim());
      const files = Array.from(document.getElementById("editCardImagesInput")?.files || []);
      files.slice(0, 6).forEach(f => fd.append("cardImages", f));

      const res = await fetch(`${API}/cards/${id}`, {
        method: "PUT",
        headers: authHeaders(),
        body: fd
      });
      const data = await res.json();
      if (data.success) {
        showToast("Marriage card updated");
        closeEditCardModal();
        loadAdminCards(true);
      } else {
        showToast(data.message || "Update failed");
      }
    } catch {
      showToast("Network error updating card");
    } finally {
      if (btn) { btn.disabled = false; btn.textContent = "Save Card"; }
    }
  });
}

function deleteAdminCard(id) {
  const card = allAdminCards.find(c => c._id === id);
  openConfirmDeleteModal({
    type: "card",
    id,
    modalTitle: "Delete Shaadi Card",
    itemName: card?.title || "this Shaadi card",
    buttonText: "Delete Card"
  });
}

function showToast(msg) {
  let toast = document.getElementById("adminToast");
  if (!toast) {
    toast = document.createElement("div");
    toast.id = "adminToast";
    toast.style.cssText = `
      position:fixed;bottom:24px;right:24px;background:var(--surface-elev,#201B36);color:var(--ink,#F5F2FF);
      padding:12px 18px;border-radius:12px;font-weight:600;font-size:13.5px;
      z-index:9999;box-shadow:0 14px 32px rgba(4,3,10,.6);border:1px solid var(--accent,#C9B6FF);
      transition:transform .28s ease,opacity .28s ease;transform:translateY(40px);opacity:0;
    `;
    document.body.appendChild(toast);
  }
  toast.textContent = msg;
  toast.style.transform = "translateY(0)";
  toast.style.opacity   = "1";
  clearTimeout(toast._t);
  toast._t = setTimeout(() => {
    toast.style.transform = "translateY(40px)";
    toast.style.opacity   = "0";
  }, 3000);
}
