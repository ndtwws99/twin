/* ==========================================================================
   Twin Liquid Glass — Shared Layout, Search & Notifications
========================================================================== */
import {
  auth,
  db,
  isFirebaseConfigured,
  onAuthStateChanged,
  signOut,
  collection,
  doc,
  query,
  where,
  orderBy,
  limit,
  onSnapshot,
  addDoc,
  setDoc,
  updateDoc,
  deleteDoc,
  updateProfile,
  writeBatch,
  serverTimestamp,
  ensureUserDoc,
  isUserAdmin,
  isGuestUser,
  isGuestSessionActive,
  createGuestProfile,
  exitGuestSession,
  clearGuestSessionFlag,
  requireMemberAction,
  syncAdminRegistry,
  syncUserDirectory,
  getDirectoryUsers,
  twinConfirm,
  registerAdminUser,
  renderAdminIconHtml,
  getUserPresence,
  calibrateServerClockFromDoc,
  renderPresenceBadgeHtml,
  ROOT_ADMIN_EMAILS,
  DEFAULT_AVATAR,
  escapeHtml,
  formatTime,
  toMillis,
  getChatId,
  safeLink,
  friendlyError,
  showToast,
  pushNotification,
  resetPassword,
  hasPasswordProvider,
  setOrChangePassword,
  arrayUnion,
  getDocs,
  uploadChatAttachmentToCloudinary,
  normalizeSafeHttpUrl,
  formatFileSize,
  createChatMessageElement,
  toggleChatMessageReaction
} from "./firebase-service.js";

const CACHED_ME_KEY = "twin_cached_me_v1";
const PREFETCHED_URLS = new Set();
let prefetchInitialized = false;

function readCachedMe() {
  try {
    const raw = sessionStorage.getItem(CACHED_ME_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw);
    return parsed && parsed.uid ? parsed : null;
  } catch {
    return null;
  }
}

function writeCachedMe(user) {
  try {
    if (!user || !user.uid) {
      sessionStorage.removeItem(CACHED_ME_KEY);
      return;
    }
    sessionStorage.setItem(
      CACHED_ME_KEY,
      JSON.stringify({
        uid: user.uid,
        name: user.name || "Thành viên Twin",
        avatar: user.avatar || DEFAULT_AVATAR,
        email: user.email || "",
        role: user.role || "member"
      })
    );
  } catch {}
}

function prefetchHtmlUrl(rawHref) {
  if (!rawHref) return;
  try {
    const url = new URL(rawHref, window.location.href);
    if (url.origin !== window.location.origin) return;
    const cleanPath = url.pathname;
    if (cleanPath === window.location.pathname && !url.search) return;
    if (!/\.html$|^\/$/.test(cleanPath)) return;
    const key = url.pathname + url.search;
    if (PREFETCHED_URLS.has(key)) return;
    PREFETCHED_URLS.add(key);

    const link = document.createElement("link");
    link.rel = "prefetch";
    link.as = "document";
    link.href = url.href;
    document.head.appendChild(link);
  } catch {}
}

function initHtmlLinkPrefetch() {
  if (prefetchInitialized) return;
  prefetchInitialized = true;

  // Speculation Rules API (Chrome/Edge) for near-instant HTML navigation
  try {
    if (HTMLScriptElement.supports && HTMLScriptElement.supports("speculationrules")) {
      const ruleScript = document.createElement("script");
      ruleScript.type = "speculationrules";
      ruleScript.textContent = JSON.stringify({
        prefetch: [
          {
            source: "document",
            where: {
              and: [
                { href_matches: "/*.html*" },
                { not: { href_matches: "/*login.html*" } }
              ]
            },
            eagerness: "moderate"
          }
        ]
      });
      document.head.appendChild(ruleScript);
    }
  } catch {}

  // Prefetch on hover / touchstart for immediate response on all browsers
  const onLinkIntent = (e) => {
    const a = e.target?.closest?.("a[href]");
    if (!a) return;
    const href = a.getAttribute("href");
    if (!href || href.startsWith("#") || href.startsWith("mailto:") || href.startsWith("tel:")) return;
    prefetchHtmlUrl(href);
  };
  document.addEventListener("pointerenter", onLinkIntent, true);
  document.addEventListener("touchstart", onLinkIntent, { capture: true, passive: true });

  // Idle prefetch top Twin pages after page finishes loading so initial paint stays fast
  const conn = navigator.connection || navigator.mozConnection || navigator.webkitConnection;
  if (conn && (conn.saveData || conn.effectiveType === "slow-2g" || conn.effectiveType === "2g")) {
    return;
  }
  const corePages = [
    "./index.html",
    "./reels.html",
    "./friends.html",
    "./messages.html",
    "./profile.html"
  ];
  const runIdlePrefetch = () => {
    const scheduleIdle = window.requestIdleCallback || ((fn) => setTimeout(fn, 1800));
    scheduleIdle(() => {
      corePages.forEach((p, idx) => {
        setTimeout(() => prefetchHtmlUrl(p), idx * 240);
      });
    });
  };
  if (document.readyState === "complete") {
    runIdlePrefetch();
  } else {
    window.addEventListener("load", runIdlePrefetch, { once: true });
  }
}

export const ICONS = {
  home: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M3.5 10.8 12 3.5l8.5 7.3"/><path d="M5.5 9.5V19a2 2 0 0 0 2 2h9a2 2 0 0 0 2-2V9.5"/><path d="M9.5 21v-5.5a2.5 2.5 0 0 1 5 0V21"/></svg>`,
  journal: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M4 22h16a2 2 0 0 0 2-2V4a2 2 0 0 0-2-2H8a2 2 0 0 0-2 2v16a2 2 0 0 1-2 2Zm0 0a2 2 0 0 1-2-2v-9c0-1.1.9-2 2-2h2"/><path d="M18 14h-8"/><path d="M15 18h-5"/><path d="M10 6h8v4h-8V6Z"/></svg>`,
  friends: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="9" cy="7.5" r="3.5"/><path d="M2.5 20a6.5 6.5 0 0 1 13 0"/><circle cx="17" cy="9" r="2.6"/><path d="M16.5 14.3a5 5 0 0 1 5 5.7"/></svg>`,
  groups: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="7.5" r="3.2"/><path d="M6.5 20a5.5 5.5 0 0 1 11 0"/><circle cx="18.5" cy="9.5" r="2.2"/><path d="M22 19.5a4 4 0 0 0-3-3.8"/><circle cx="5.5" cy="9.5" r="2.2"/><path d="M2 19.5a4 4 0 0 1 3-3.8"/></svg>`,
  pages: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><polygon points="15.8 8.2 13.8 13.8 8.2 15.8 10.2 10.2 15.8 8.2"/></svg>`,
  reels: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M20.2 6 3 11l-.9-2.4c-.3-1.1.3-2.2 1.3-2.5l13.5-4c1.1-.3 2.2.3 2.5 1.3Z"/><path d="m6.2 5.3 3.1 3.9"/><path d="m12.4 3.4 3.1 4"/><path d="M3 11h18v8a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2Z"/></svg>`,
  chat: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3c5 0 9 3.6 9 8.1 0 4.5-4 8.1-9 8.1-1.4 0-2.7-.3-3.9-.8L3.5 20l1.1-3.9A7.6 7.6 0 0 1 3 11.1C3 6.6 7 3 12 3Z"/><path d="M8.5 11.2h.01M12 11.2h.01M15.5 11.2h.01"/></svg>`,
  bell: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M18 8.5a6 6 0 1 0-12 0c0 6-2.5 7.5-2.5 7.5h17S18 14.5 18 8.5Z"/><path d="M10 19.5a2.1 2.1 0 0 0 4 0"/></svg>`,
  search: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="11" cy="11" r="7.5"/><path d="m20.5 20.5-4.2-4.2"/></svg>`,
  moon: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 3a6.5 6.5 0 0 0 9 9 9 9 0 1 1-9-9Z"/></svg>`,
  sun: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="4"/><path d="M12 2.5v2M12 19.5v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2.5 12h2M19.5 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"/></svg>`,
  settings: `<svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M19.4 15a1.65 1.65 0 0 0 .33 1.82l.06.06a2 2 0 0 1-2.83 2.83l-.06-.06a1.65 1.65 0 0 0-1.82-.33 1.65 1.65 0 0 0-1 1.51V21a2 2 0 0 1-4 0v-.09A1.65 1.65 0 0 0 9 19.4a1.65 1.65 0 0 0-1.82.33l-.06.06a2 2 0 0 1-2.83-2.83l.06-.06a1.65 1.65 0 0 0 .33-1.82 1.65 1.65 0 0 0-1.51-1H3a2 2 0 0 1 0-4h.09A1.65 1.65 0 0 0 4.6 9a1.65 1.65 0 0 0-.33-1.82l-.06-.06a2 2 0 0 1 2.83-2.83l.06.06a1.65 1.65 0 0 0 1.82.33H9a1.65 1.65 0 0 0 1-1.51V3a2 2 0 0 1 4 0v.09a1.65 1.65 0 0 0 1 1.51 1.65 1.65 0 0 0 1.82-.33l.06-.06a2 2 0 0 1 2.83 2.83l-.06.06a1.65 1.65 0 0 0-.33 1.82V9a1.65 1.65 0 0 0 1.51 1H21a2 2 0 0 1 0 4h-.09a1.65 1.65 0 0 0-1.51 1z"/></svg>`,
  shield: `<svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 21.5s7.5-3.6 7.5-9.5V5.5L12 2.5l-7.5 3V12c0 5.9 7.5 9.5 7.5 9.5Z"/></svg>`,
  bookmark: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6.5 4h11A1.5 1.5 0 0 1 19 5.5v15l-7-4-7 4v-15A1.5 1.5 0 0 1 6.5 4Z"/></svg>`,
  key: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="8" cy="15" r="4.5"/><path d="m20.5 3.5-9.2 9.2"/><path d="m15.5 8.5 3 3"/></svg>`,
  logout: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 20H5.5A1.5 1.5 0 0 1 4 18.5v-13A1.5 1.5 0 0 1 5.5 4H9"/><path d="m16 17 5-5-5-5"/><path d="M21 12H9"/></svg>`,
  palette: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="13.5" cy="6.5" r=".8" fill="currentColor"/><circle cx="17.5" cy="10.5" r=".8" fill="currentColor"/><circle cx="8.5" cy="7.5" r=".8" fill="currentColor"/><circle cx="6.5" cy="12.5" r=".8" fill="currentColor"/><path d="M12 2a10 10 0 0 0 0 20c1.4 0 2-.8 2-1.8 0-.5-.2-.9-.5-1.3-.3-.3-.5-.7-.5-1.2 0-1 .8-1.7 1.8-1.7H17a5 5 0 0 0 5-5c0-5-4.5-9-10-9Z"/></svg>`,
  glass: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><path d="M8.5 9.5a4.5 4.5 0 0 1 6-2"/><path d="M15.5 14.5a4.5 4.5 0 0 1-5 2"/></svg>`,
  motion: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="3"/><path d="M4.5 12a7.5 7.5 0 0 1 13-5.1"/><path d="M19.5 12a7.5 7.5 0 0 1-13 5.1"/></svg>`,
  volume: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5"/><path d="M15.5 8.5a5 5 0 0 1 0 7"/><path d="M19 5.5a9.5 9.5 0 0 1 0 13"/></svg>`,
  type: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 7V5h16v2"/><path d="M9 19h6"/><path d="M12 5v14"/></svg>`,
  sliders: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="4" y1="6" x2="20" y2="6"/><line x1="4" y1="12" x2="20" y2="12"/><line x1="4" y1="18" x2="20" y2="18"/><circle cx="9" cy="6" r="2" fill="currentColor"/><circle cx="15" cy="12" r="2" fill="currentColor"/><circle cx="10" cy="18" r="2" fill="currentColor"/></svg>`,
  eye: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M2.5 12s3.5-6.5 9.5-6.5 9.5 6.5 9.5 6.5-3.5 6.5-9.5 6.5-9.5-6.5-9.5-6.5Z"/><circle cx="12" cy="12" r="2.8"/></svg>`,
  lock: `<svg width="15" height="15" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="14.5" r="5.5"/><path d="M8.5 10.2V7.8a3.5 3.5 0 0 1 7 0v2.4"/><circle cx="12" cy="14.5" r="1.2" fill="currentColor"/></svg>`,
  gemini: `<svg width="19" height="19" viewBox="0 0 24 24" fill="currentColor" aria-hidden="true"><path d="M12 2.2c.6 4.4 3.4 7.8 7.8 8.8l2 .5-2 .5c-4.4 1-7.2 4.4-7.8 8.8l-.2 1-.2-1c-.6-4.4-3.4-7.8-7.8-8.8l-2-.5 2-.5c4.4-1 7.2-4.4 7.8-8.8l.2-1 .2 1Z"/></svg>`,
  help: `<svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9.5"/><path d="M9.5 9.2a2.6 2.6 0 0 1 5 .9c0 1.7-2.5 2.2-2.5 3.6"/><circle cx="12" cy="17.2" r=".9" fill="currentColor" stroke="none"/></svg>`,
  menu: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><line x1="3.5" y1="6.5" x2="20.5" y2="6.5"/><line x1="3.5" y1="12" x2="20.5" y2="12"/><line x1="3.5" y1="17.5" x2="20.5" y2="17.5"/></svg>`,
  plus: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.3" stroke-linecap="round" stroke-linejoin="round"><line x1="12" y1="5" x2="12" y2="19"/><line x1="5" y1="12" x2="19" y2="12"/></svg>`,
  user: `<svg width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="8" r="4"/><path d="M4.5 20a7.5 7.5 0 0 1 15 0"/></svg>`,
  chevronDown: `<svg width="11" height="11" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><polyline points="6 9 12 15 18 9"/></svg>`,
  edit: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M12 20h9"/><path d="M16.5 3.5a2.12 2.12 0 1 1 3 3L7 19l-4 1 1-4 12.5-12.5Z"/></svg>`,
  story: `<svg width="19" height="19" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><circle cx="12" cy="12" r="9"/><line x1="12" y1="8" x2="12" y2="16"/><line x1="8" y1="12" x2="16" y2="12"/></svg>`
};

let currentUserData = null;
let unsubNotifs = null;
let unsubUser = null;
let unsubSiteSettings = null;
let unsubSearchUsers = null;
let unsubSearchGroups = null;
let unsubSearchPages = null;
let globalListenersBound = false;
let latestNotifItems = [];
let notifsInitialized = false;
let activeChatPeerUid = null;
const seenNotifIds = new Set();
const chatUnreadListeners = new Set();

const searchDirectory = {
  users: [],
  groups: [],
  pages: []
};
const openChats = new Map();

export const DEFAULT_WEB_PREFS = {
  theme: "light",
  motion: "full",
  sound: true,
  fontSize: "md",
  density: "comfortable",
  feedPageSize: 5
};

const DEFAULT_SITE_SETTINGS = {
  siteName: "Twin",
  announcement: "",
  allowHtmlPosts: true,
  allowStories: true,
  allowVideoPosts: true,
  readOnlyMode: false,
  storyDurationHours: 24,
  maxShortVideoSec: 60,
  maxVideoSizeMb: 100,
  defaultFeedPageSize: 5
};

let siteSettings = { ...DEFAULT_SITE_SETTINGS };

export function getSiteSettings() {
  return { ...siteSettings };
}

export function getWebPrefs() {
  const savedTheme = localStorage.getItem("twin_theme_ios27");
  let stored = {};
  try {
    stored = JSON.parse(localStorage.getItem("twin_web_prefs_v2") || "{}") || {};
  } catch {
    stored = {};
  }
  const merged = {
    ...DEFAULT_WEB_PREFS,
    ...stored,
    theme: stored.theme || savedTheme || DEFAULT_WEB_PREFS.theme
  };
  if (!["sm", "md", "lg"].includes(merged.fontSize)) merged.fontSize = "md";
  if (!["comfortable", "compact"].includes(merged.density)) merged.density = "comfortable";
  if (!["full", "reduced"].includes(merged.motion)) merged.motion = "full";
  const pageSize = Number(merged.feedPageSize);
  merged.feedPageSize = [5, 10, 15, 20].includes(pageSize) ? pageSize : (siteSettings.defaultFeedPageSize || 5);
  merged.sound = merged.sound !== false;
  return merged;
}

export function applyWebPrefs(prefs = getWebPrefs()) {
  const root = document.documentElement;
  const isReelsPage = Boolean(document.body?.classList.contains("page-reels"));
  const isDark = prefs.theme === "dark";
  const effectiveDark = isReelsPage || isDark;
  root.setAttribute("data-theme", effectiveDark ? "dark" : "light");
  root.removeAttribute("data-accent");
  root.removeAttribute("data-glass");
  root.removeAttribute("data-bg-grid");
  root.setAttribute("data-motion", prefs.motion === "reduced" ? "reduced" : "full");
  root.setAttribute("data-font-size", prefs.fontSize || "md");
  root.setAttribute("data-density", prefs.density || "comfortable");

  const themeColor = effectiveDark ? "#000000" : "#ffffff";
  document.querySelectorAll('meta[name="theme-color"]').forEach((meta) => {
    meta.setAttribute("content", themeColor);
  });

  const menuThemeBtn = document.getElementById("twin-menu-theme");
  if (menuThemeBtn) {
    menuThemeBtn.innerHTML = `${isDark ? ICONS.sun : ICONS.moon}<span id="twin-theme-label">${isDark ? "Chế độ Sáng" : "Chế độ Tối"}</span>`;
  } else {
    const label = document.getElementById("twin-theme-label");
    if (label) label.textContent = isDark ? "Chế độ Sáng" : "Chế độ Tối";
  }
  const drawerThemeBtn = document.getElementById("twin-drawer-theme");
  if (drawerThemeBtn) {
    drawerThemeBtn.innerHTML = `${isDark ? ICONS.sun : ICONS.moon}<span>${isDark ? "Chế độ Sáng" : "Chế độ Tối"}</span>`;
  }
}

export function saveWebPrefs(partial, { syncCloud = true } = {}) {
  const next = { ...getWebPrefs(), ...partial };
  localStorage.setItem("twin_web_prefs_v2", JSON.stringify(next));
  localStorage.setItem("twin_theme_ios27", next.theme);
  applyWebPrefs(next);
  window.dispatchEvent(new CustomEvent("twin-prefs-changed", { detail: next }));
  if (syncCloud && db && currentUserData?.uid && !isGuestUser(currentUserData)) {
    updateDoc(doc(db, "users", currentUserData.uid), { preferences: next }).catch(() => {});
  }
  return next;
}

export function applySavedTheme() {
  applyWebPrefs(getWebPrefs());
}

export function toggleTheme() {
  const cur = getWebPrefs().theme || "light";
  const next = cur === "dark" ? "light" : "dark";
  saveWebPrefs({ theme: next });
}

function applySiteSettingsToDOM() {
  const brandNameEl = document.getElementById("twin-brand-name");
  const brandCircleEl = document.getElementById("twin-brand-circle");
  const name = (siteSettings.siteName || "Twin").trim() || "Twin";
  if (brandNameEl) brandNameEl.textContent = name;
  if (brandCircleEl) brandCircleEl.textContent = name.charAt(0).toUpperCase();

  const header = document.getElementById("twin-header");
  let banner = document.getElementById("twin-site-announcement");
  const msg = (siteSettings.announcement || "").trim();
  if (msg && header) {
    if (!banner) {
      banner = document.createElement("div");
      banner.id = "twin-site-announcement";
      banner.className = "twin-site-announcement";
      header.insertAdjacentElement("afterend", banner);
    }
    banner.innerHTML = `<span class="twin-site-announcement-text">${escapeHtml(msg)}</span>`;
  } else if (banner) {
    banner.remove();
  }
}

function subscribeSiteSettings() {
  if (!db || unsubSiteSettings) return;
  unsubSiteSettings = onSnapshot(doc(db, "settings", "web"), (snap) => {
    const data = snap.exists() ? snap.data() : {};
    const parsedSize = Number(data.defaultFeedPageSize);
    const parsedStoryHours = Number(data.storyDurationHours);
    const parsedShortSec = Number(data.maxShortVideoSec);
    const parsedMaxMb = Number(data.maxVideoSizeMb);
    siteSettings = {
      siteName: typeof data.siteName === "string" && data.siteName.trim() ? data.siteName.trim().slice(0, 32) : "Twin",
      announcement: typeof data.announcement === "string" ? data.announcement.trim().slice(0, 240) : "",
      allowHtmlPosts: data.allowHtmlPosts !== false,
      allowStories: data.allowStories !== false,
      allowVideoPosts: data.allowVideoPosts !== false,
      readOnlyMode: Boolean(data.readOnlyMode),
      storyDurationHours: Number.isFinite(parsedStoryHours) && parsedStoryHours >= 1 && parsedStoryHours <= 168 ? Math.round(parsedStoryHours) : 24,
      maxShortVideoSec: Number.isFinite(parsedShortSec) && parsedShortSec >= 5 && parsedShortSec <= 300 ? Math.round(parsedShortSec) : 60,
      maxVideoSizeMb: Number.isFinite(parsedMaxMb) && parsedMaxMb >= 5 && parsedMaxMb <= 100 ? Math.round(parsedMaxMb) : 100,
      defaultFeedPageSize: [5, 10, 15, 20].includes(parsedSize) ? parsedSize : 5
    };
    applySiteSettingsToDOM();
    window.dispatchEvent(new CustomEvent("twin-site-settings-changed", { detail: { ...siteSettings } }));
  }, () => {});
}

function getCurrentPageKey() {
  const path = window.location.pathname.toLowerCase().replace(/\/+$/, "").replace(/\.html$/, "");
  const name = path.split("/").pop();
  const known = ["friends", "groups", "pages", "messages", "profile", "saved", "reels", "help", "login", "404"];
  return known.includes(name) ? name : "home";
}

function renderGlobalSearchResults(rawQuery) {
  const drop = document.getElementById("twin-search-dropdown");
  if (!drop) return;
  const q = rawQuery.trim().toLowerCase();
  if (!q) {
    drop.classList.remove("open");
    drop.innerHTML = "";
    return;
  }

  const matchedUsers = searchDirectory.users
    .filter((u) => (u.name || "").toLowerCase().includes(q) || (u.bio || "").toLowerCase().includes(q))
    .slice(0, 5);
  const matchedGroups = searchDirectory.groups
    .filter((g) => (g.name || "").toLowerCase().includes(q) || (g.description || "").toLowerCase().includes(q))
    .slice(0, 4);
  const matchedPages = searchDirectory.pages
    .filter((p) => (p.name || "").toLowerCase().includes(q) || (p.category || "").toLowerCase().includes(q))
    .slice(0, 4);

  let html = "";

  if (matchedUsers.length) {
    html += `<div class="twin-search-cat">Mọi người</div>`;
    html += matchedUsers
      .map(
        (u) => `
      <a href="./profile.html?uid=${encodeURIComponent(u.uid)}" class="twin-dropdown-item">
        <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(u.avatar || DEFAULT_AVATAR)}" alt="" />
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:flex;align-items:center;gap:4px;"><span>${escapeHtml(u.name)}</span>${renderAdminIconHtml(u)}</div>
          <div class="twin-post-meta" style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(u.bio || "Thành viên Twin")}</div>
        </div>
        <span class="twin-pill-tag">Hồ sơ</span>
      </a>`
      )
      .join("");
  }

  if (matchedGroups.length) {
    html += `<div class="twin-search-cat">Nhóm</div>`;
    html += matchedGroups
      .map(
        (g) => `
      <a href="./groups.html?id=${encodeURIComponent(g.id)}" class="twin-dropdown-item">
        <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(g.coverUrl || DEFAULT_AVATAR)}" alt="" />
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(g.name)}</div>
          <div class="twin-post-meta">${(g.members || []).length} thành viên</div>
        </div>
        <span class="twin-pill-tag">Nhóm</span>
      </a>`
      )
      .join("");
  }



  html += `
    <hr style="border:none;border-top:1px solid var(--border);margin:6px 0;" />
    <a href="./index.html?q=${encodeURIComponent(rawQuery.trim())}" class="twin-dropdown-item" style="color:var(--primary);font-weight:600;">
      ${ICONS.search}
      <span>Tìm bài viết chứa "${escapeHtml(rawQuery.trim())}"</span>
    </a>
  `;

  drop.innerHTML = html;
  drop.classList.add("open");
}

function subscribeGlobalSearchDirectory() {
  if (!db) return;
  if (!unsubSearchUsers) {
    unsubSearchUsers = onSnapshot(query(collection(db, "users"), limit(150)), (snap) => {
      searchDirectory.users = [];
      snap.forEach((d) => searchDirectory.users.push({ id: d.id, ...d.data() }));
      syncAdminRegistry(searchDirectory.users);
      syncUserDirectory(searchDirectory.users);
      const inp = document.getElementById("twin-global-search");
      if (inp && document.activeElement === inp && inp.value.trim()) renderGlobalSearchResults(inp.value);
      const adminSearch = document.getElementById("ts-admin-user-search");
      if (adminSearch && document.getElementById("twin-settings-modal")?.classList.contains("open")) {
        renderAdminUserList(adminSearch.value);
      }
    }, () => {});
  }
  if (!unsubSearchGroups) {
    unsubSearchGroups = onSnapshot(query(collection(db, "groups"), limit(100)), (snap) => {
      searchDirectory.groups = [];
      snap.forEach((d) => { const g = { id: d.id, ...d.data() }; if (!g.isChatGroup) searchDirectory.groups.push(g); });
      const inp = document.getElementById("twin-global-search");
      if (inp && document.activeElement === inp && inp.value.trim()) renderGlobalSearchResults(inp.value);
    }, () => {});
  }
  if (!unsubSearchPages) {
    unsubSearchPages = onSnapshot(query(collection(db, "pages"), limit(100)), (snap) => {
      searchDirectory.pages = [];
      snap.forEach((d) => searchDirectory.pages.push({ id: d.id, ...d.data() }));
      const inp = document.getElementById("twin-global-search");
      if (inp && document.activeElement === inp && inp.value.trim()) renderGlobalSearchResults(inp.value);
    }, () => {});
  }
}

function closeLeftDrawer() {
  document.getElementById("twin-left-drawer-backdrop")?.classList.remove("open");
}

function openLeftDrawer() {
  document.getElementById("twin-notif-dropdown")?.classList.remove("open");
  document.getElementById("twin-account-dropdown")?.classList.remove("open");
  document.getElementById("twin-search-dropdown")?.classList.remove("open");
  document.getElementById("twin-create-sheet-backdrop")?.classList.remove("open");
  document.getElementById("twin-left-drawer-backdrop")?.classList.add("open");
}

function closeCreateSheet() {
  document.getElementById("twin-create-sheet-backdrop")?.classList.remove("open");
}

function openCreateSheet() {
  if (currentUserData && isGuestUser(currentUserData)) {
    requireMemberAction(currentUserData, "đăng bài viết, video hoặc tin mới");
    return;
  }
  document.getElementById("twin-notif-dropdown")?.classList.remove("open");
  document.getElementById("twin-account-dropdown")?.classList.remove("open");
  document.getElementById("twin-search-dropdown")?.classList.remove("open");
  closeLeftDrawer();
  document.getElementById("twin-create-sheet-backdrop")?.classList.add("open");
}

function triggerCreateAction(kind) {
  closeCreateSheet();
  if (currentUserData && isGuestUser(currentUserData)) {
    requireMemberAction(currentUserData, "đăng nội dung mới");
    return;
  }
  const page = getCurrentPageKey();
  if (kind === "video" && page === "reels") {
    window.dispatchEvent(new CustomEvent("twin-open-upload-video"));
    return;
  }
  if (kind === "text" || kind === "photo" || kind === "video") {
    if (page === "home") {
      window.dispatchEvent(new CustomEvent("twin-open-composer", { detail: { mode: kind } }));
    } else {
      window.location.href = `./index.html?compose=${kind}`;
    }
    return;
  }
  if (kind === "story") {
    if (page === "home") {
      window.dispatchEvent(new CustomEvent("twin-open-story-create"));
    } else {
      window.location.href = "./index.html?compose=story";
    }
  }
}

function renderLeftDrawerContent(user) {
  const drawer = document.getElementById("twin-left-drawer");
  if (!drawer) return;
  const page = getCurrentPageKey();
  const isDark = getWebPrefs().theme === "dark";
  const guest = !user || isGuestUser(user);
  const admin = !guest && isUserAdmin(user);

  const profileHtml = guest
    ? `
      <div class="twin-drawer-profile">
        <img class="twin-avatar twin-avatar-md" src="${escapeHtml(DEFAULT_AVATAR)}" alt="Khách" />
        <div style="min-width:0;flex:1;">
          <div style="font-weight:700;font-size:15px;">Chế độ Khách</div>
          <div class="twin-post-meta">Chỉ xem · Giới hạn quyền</div>
        </div>
      </div>
      <a href="./login.html" class="twin-btn twin-btn-primary twin-btn-sm" style="width:100%;margin:6px 0 10px;">Đăng nhập / Tạo tài khoản</a>
    `
    : `
      <a href="./profile.html" class="twin-drawer-profile">
        <img class="twin-avatar twin-avatar-md" src="${escapeHtml(user.avatar || DEFAULT_AVATAR)}" alt="" />
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:5px;">
            <span style="font-weight:700;font-size:15px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(user.name)}</span>
            ${renderAdminIconHtml(user)}
          </div>
          <div class="twin-post-meta">Xem trang cá nhân</div>
        </div>
      </a>
    `;

  drawer.innerHTML = `
    <div class="twin-drawer-head">
      <a href="./index.html" class="twin-logo" aria-label="Trang chủ Twin">
        <span class="twin-logo-circle">T</span>
        <span class="twin-drawer-brand">${escapeHtml(siteSettings.siteName || "Twin")}</span>
      </a>
      <button type="button" id="twin-drawer-close" class="twin-icon-btn" style="width:34px;height:34px;" aria-label="Đóng menu">✕</button>
    </div>
    <div class="twin-drawer-body">
      ${profileHtml}
      <div class="twin-drawer-section-label">Điều hướng</div>
      <a href="./index.html" class="twin-dropdown-item ${page === "home" ? "active" : ""}">${ICONS.journal}<span>Nhật ký</span></a>
      <a href="./reels.html" class="twin-dropdown-item ${page === "reels" ? "active" : ""}">${ICONS.reels}<span>Reels</span></a>
      <a href="./friends.html" class="twin-dropdown-item ${page === "friends" ? "active" : ""}">${ICONS.friends}<span>Bạn bè</span></a>
      <a href="./groups.html" class="twin-dropdown-item ${page === "groups" ? "active" : ""}">${ICONS.groups}<span>Nhóm</span></a>
      ${!guest ? `<a href="./messages.html" class="twin-dropdown-item ${page === "messages" ? "active" : ""}">${ICONS.chat}<span style="flex:1;">Tin nhắn</span><span class="twin-notif-tab-badge" id="twin-drawer-chat-badge" style="display:none">0</span></a>` : ""}
      ${!guest ? `<a href="./saved.html" class="twin-dropdown-item ${page === "saved" ? "active" : ""}">${ICONS.bookmark}<span>Bài viết đã lưu</span></a>` : ""}
      <a href="./help.html" class="twin-dropdown-item ${page === "help" ? "active" : ""}">${ICONS.help}<span>Trợ giúp &amp; Hướng dẫn</span></a>
      <hr style="border:none;border-top:1px solid var(--border);margin:8px 0;" />
      <div class="twin-drawer-section-label">Tiện ích &amp; Tài khoản</div>
      ${!guest ? `<button type="button" class="twin-dropdown-item" id="twin-drawer-gemini" style="color:var(--primary);">${ICONS.gemini}<span>Trợ lý AI Gemini</span></button>` : ""}
      ${!guest ? `<button type="button" class="twin-dropdown-item" id="twin-drawer-settings">${ICONS.settings}<span>Cài đặt tài khoản</span></button>` : ""}
      ${admin ? `<button type="button" class="twin-dropdown-item" id="twin-drawer-admin" style="color:var(--primary);">${ICONS.shield}<span>Quản trị Admin</span></button>` : ""}
      <button type="button" class="twin-dropdown-item" id="twin-drawer-theme">${isDark ? ICONS.sun : ICONS.moon}<span>${isDark ? "Chế độ Sáng" : "Chế độ Tối"}</span></button>
      ${!guest ? `<button type="button" class="twin-dropdown-item" id="twin-drawer-reset-pass">${ICONS.key}<span>Đặt / Đổi mật khẩu</span></button>` : ""}
      ${
        user
          ? `<button type="button" class="twin-dropdown-item" id="twin-drawer-logout" style="color:var(--danger)">${ICONS.logout}<span>${guest ? "Thoát chế độ Khách" : "Đăng xuất"}</span></button>`
          : ""
      }
    </div>
  `;

  drawer.querySelector("#twin-drawer-close")?.addEventListener("click", closeLeftDrawer);
  drawer.querySelector("#twin-drawer-theme")?.addEventListener("click", () => {
    toggleTheme();
  });
  drawer.querySelector("#twin-drawer-gemini")?.addEventListener("click", () => {
    closeLeftDrawer();
    openGeminiAssistantModal();
  });
  drawer.querySelector("#twin-drawer-settings")?.addEventListener("click", () => {
    closeLeftDrawer();
    openAccountSettingsModal("effects");
  });
  drawer.querySelector("#twin-drawer-admin")?.addEventListener("click", () => {
    closeLeftDrawer();
    openAccountSettingsModal("admin");
  });
  drawer.querySelector("#twin-drawer-reset-pass")?.addEventListener("click", () => {
    closeLeftDrawer();
    openAccountSettingsModal("privacy", { focusPassword: true });
  });
  drawer.querySelector("#twin-drawer-logout")?.addEventListener("click", async () => {
    closeLeftDrawer();
    if (guest) {
      writeCachedMe(null);
      await exitGuestSession();
      window.location.href = "./login.html";
      return;
    }
    await stopPresenceHeartbeat(true);
    writeCachedMe(null);
    try {
      await signOut(auth);
    } catch (err) {
      console.error(err);
    }
    window.location.href = "./login.html";
  });
  updateAllBadges();
}

function ensureOverlayShells() {
  if (!document.getElementById("twin-left-drawer-backdrop")) {
    const backdrop = document.createElement("div");
    backdrop.id = "twin-left-drawer-backdrop";
    backdrop.className = "twin-left-drawer-backdrop";
    backdrop.innerHTML = `<aside id="twin-left-drawer" class="twin-left-drawer" role="dialog" aria-modal="true" aria-label="Menu trái"></aside>`;
    backdrop.addEventListener("click", (e) => {
      if (e.target === backdrop) closeLeftDrawer();
    });
    document.body.appendChild(backdrop);
    renderLeftDrawerContent(currentUserData);
  }

  if (!document.getElementById("twin-create-sheet-backdrop")) {
    const sheetBackdrop = document.createElement("div");
    sheetBackdrop.id = "twin-create-sheet-backdrop";
    sheetBackdrop.className = "twin-create-sheet-backdrop";
    sheetBackdrop.innerHTML = `
      <div class="twin-create-sheet" role="dialog" aria-modal="true" aria-label="Tạo nội dung mới">
        <div class="twin-create-sheet-handle"></div>
        <div class="twin-create-sheet-head">
          <h3>Tạo mới</h3>
          <button type="button" id="twin-create-sheet-close" class="twin-icon-btn" style="width:32px;height:32px;" aria-label="Đóng">✕</button>
        </div>
        <div class="twin-create-sheet-grid">
          <button type="button" class="twin-create-option" data-create-kind="video">
            <span class="twin-create-option-ico is-video">${ICONS.reels}</span>
            <span class="twin-create-option-text">
              <strong>Video</strong>
              <small>Đăng một video ngắn</small>
            </span>
          </button>
          <button type="button" class="twin-create-option" data-create-kind="text">
            <span class="twin-create-option-ico is-post">${ICONS.edit}</span>
            <span class="twin-create-option-text">
              <strong>Tin chữ</strong>
              <small>Viết tối đa 280 ký tự, có thể chọn nền màu</small>
            </span>
          </button>
          <button type="button" class="twin-create-option" data-create-kind="photo">
            <span class="twin-create-option-ico is-story">${ICONS.story}</span>
            <span class="twin-create-option-text">
              <strong>Tin ảnh</strong>
              <small>Một ảnh kèm chú thích ngắn</small>
            </span>
          </button>
        </div>
      </div>
    `;
    sheetBackdrop.addEventListener("click", (e) => {
      if (e.target === sheetBackdrop) closeCreateSheet();
    });
    sheetBackdrop.querySelector("#twin-create-sheet-close")?.addEventListener("click", closeCreateSheet);
    sheetBackdrop.querySelectorAll("[data-create-kind]").forEach((btn) => {
      btn.addEventListener("click", () => triggerCreateAction(btn.dataset.createKind));
    });
    document.body.appendChild(sheetBackdrop);
  }
}

export function renderAppChrome() {
  applySavedTheme();
  const page = getCurrentPageKey();

  const headerEl = document.getElementById("twin-header");
  if (headerEl) {
    headerEl.innerHTML = `
      <div class="twin-header-left">
        <button type="button" id="twin-left-menu-btn" class="twin-icon-btn twin-left-menu-btn" title="Menu trái" aria-label="Mở menu trái">
          ${ICONS.menu}
        </button>
        <a href="./index.html" class="twin-logo" title="Trang chủ Twin" aria-label="Trang chủ Twin">
          <span class="twin-logo-circle" id="twin-brand-circle">T</span>
        </a>
        <div class="twin-search-wrap" id="twin-search-wrap">
          <div class="twin-search-box" id="twin-search-box">
            <button type="button" id="twin-search-trigger" class="twin-search-trigger" aria-label="Mở tìm kiếm" title="Tìm kiếm">
              ${ICONS.search}
            </button>
            <input id="twin-global-search" type="search" autocomplete="off" placeholder="Tìm kiếm trên Twin" />
            <button type="button" id="twin-search-close" class="twin-search-close" aria-label="Đóng tìm kiếm" title="Đóng">✕</button>
          </div>
          <div id="twin-search-dropdown" class="twin-search-dropdown"></div>
        </div>
      </div>

      <nav class="twin-nav-center" aria-label="Điều hướng chính">
        <a href="./index.html" class="twin-nav-link twin-nav-tab ${page === "home" ? "active" : ""}" title="Tin ngắn"><span>Tin ngắn</span></a>
        <a href="./reels.html" class="twin-nav-link twin-nav-tab ${page === "reels" ? "active" : ""}" title="Reels"><span>Reels</span></a>
      </nav>

      <div class="twin-header-right" id="twin-header-right">
        <button type="button" id="twin-mobile-search-btn" class="twin-icon-btn twin-mobile-search-btn" title="Tìm kiếm" aria-label="Tìm kiếm">
          ${ICONS.search}
        </button>
        <a href="./login.html" class="twin-btn twin-btn-primary twin-btn-sm twin-desktop-only-btn">Đăng nhập</a>
      </div>
    `;
  }

  ensureOverlayShells();

  const searchWrap = document.getElementById("twin-search-wrap");
  const searchInput = document.getElementById("twin-global-search");
  const searchTrigger = document.getElementById("twin-search-trigger");
  const searchClose = document.getElementById("twin-search-close");
  const leftMenuBtn = document.getElementById("twin-left-menu-btn");

  const openMobileSearch = () => {
    closeLeftDrawer();
    closeCreateSheet();
    document.getElementById("twin-notif-dropdown")?.classList.remove("open");
    headerEl?.classList.add("search-expanded");
    searchWrap?.classList.add("expanded");
    setTimeout(() => searchInput?.focus(), 40);
  };
  const closeMobileSearch = () => {
    headerEl?.classList.remove("search-expanded");
    searchWrap?.classList.remove("expanded");
    document.getElementById("twin-search-dropdown")?.classList.remove("open");
    searchInput?.blur();
  };

  window.__twinOpenMobileSearch = openMobileSearch;

  leftMenuBtn?.addEventListener("click", (e) => {
    e.stopPropagation();
    openLeftDrawer();
  });

  document.getElementById("twin-mobile-search-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    openMobileSearch();
  });

  if (searchInput && searchWrap) {
    searchWrap.addEventListener("click", (e) => e.stopPropagation());
    searchTrigger?.addEventListener("click", (e) => {
      e.stopPropagation();
      if (window.innerWidth <= 1023 && !searchWrap.classList.contains("expanded")) {
        openMobileSearch();
      } else {
        searchInput.focus();
      }
    });
    searchClose?.addEventListener("click", (e) => {
      e.stopPropagation();
      searchInput.value = "";
      renderGlobalSearchResults("");
      closeMobileSearch();
    });
    searchInput.addEventListener("input", () => {
      renderGlobalSearchResults(searchInput.value);
    });
    searchInput.addEventListener("focus", () => {
      if (window.innerWidth <= 1023) openMobileSearch();
      if (searchInput.value.trim()) renderGlobalSearchResults(searchInput.value);
    });
    searchInput.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        closeMobileSearch();
        return;
      }
      const v = searchInput.value.trim();
      if (e.key === "Enter" && v && page !== "home") {
        window.location.href = `./index.html?q=${encodeURIComponent(v)}`;
      }
    });
  }

  let mobileBar = document.getElementById("twin-mobile-bar");
  if (!mobileBar && headerEl) {
    mobileBar = document.createElement("nav");
    mobileBar.id = "twin-mobile-bar";
    mobileBar.className = "twin-mobile-bar";
    mobileBar.setAttribute("aria-label", "Thanh điều hướng dưới");
    mobileBar.innerHTML = `
      <a href="./index.html" class="twin-mobile-tab ${page === "home" ? "active" : ""}" title="Trang chủ">${ICONS.home}<span>Trang chủ</span></a>
      <a href="./friends.html" class="twin-mobile-tab ${page === "friends" ? "active" : ""}" title="Bạn bè">${ICONS.friends}<span>Bạn bè</span></a>
      <button type="button" id="twin-mobile-create-btn" class="twin-mobile-tab twin-mobile-tab-create" title="Đăng video / tin chữ / tin ảnh" aria-label="Đăng video, tin chữ hoặc tin ảnh">
        <span class="twin-mobile-create-pill">${ICONS.plus}</span>
        <span>Đăng</span>
      </button>
      <button type="button" id="twin-mobile-notif-btn" class="twin-mobile-tab ${page === "messages" ? "active" : ""}" title="Thông báo &amp; Tin nhắn" aria-label="Thông báo và Tin nhắn">
        ${ICONS.bell}
        <span class="twin-badge twin-mobile-badge" id="twin-mobile-notif-badge" style="display:none">0</span>
        <span>Thông báo</span>
      </button>
      <a href="./profile.html" id="twin-mobile-profile-tab" class="twin-mobile-tab ${page === "profile" ? "active" : ""}" title="Trang cá nhân">
        <span id="twin-mobile-profile-ico" class="twin-mobile-profile-ico">${ICONS.user}</span>
        <span>Trang cá nhân</span>
      </a>
    `;
    document.body.appendChild(mobileBar);

    document.getElementById("twin-mobile-create-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      openCreateSheet();
    });
    document.getElementById("twin-mobile-notif-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      closeLeftDrawer();
      closeCreateSheet();
      document.getElementById("twin-search-dropdown")?.classList.remove("open");
      if (!currentUserData || isGuestUser(currentUserData)) {
        requireMemberAction(currentUserData, "xem thông báo và tin nhắn");
        return;
      }
      const notifDrop = document.getElementById("twin-notif-dropdown");
      if (notifDrop) {
        const isOpen = notifDrop.classList.toggle("open");
        document.getElementById("twin-mobile-notif-btn")?.classList.toggle("notif-open", isOpen);
      }
    });
  }
}

function isMessageNotif(n) {
  return Boolean(n && (n.type === "message" || String(n.link || "").startsWith("./messages.html")));
}

function getNotifTimeMs(n) {
  const ts = toMillis(n?.createdAt);
  if (ts > 0) return ts;
  if (typeof n?.createdAtMs === "number" && n.createdAtMs > 0) return n.createdAtMs;
  return Date.now();
}

export function getUnreadChatCountsByPeer() {
  const counts = new Map();
  for (const n of latestNotifItems) {
    if (!n.read && isMessageNotif(n) && n.fromUid) {
      counts.set(n.fromUid, (counts.get(n.fromUid) || 0) + 1);
    }
  }
  return counts;
}

function notifyChatUnreadListeners() {
  if (!chatUnreadListeners.size) return;
  const counts = getUnreadChatCountsByPeer();
  chatUnreadListeners.forEach((cb) => {
    try { cb(new Map(counts)); } catch {}
  });
}

export function onUnreadChatCountsChange(cb) {
  if (typeof cb !== "function") return () => {};
  chatUnreadListeners.add(cb);
  try { cb(getUnreadChatCountsByPeer()); } catch {}
  return () => chatUnreadListeners.delete(cb);
}

let activeNotifTab = "all";

function updateAllBadges() {
  const totalUnread = latestNotifItems.filter((n) => !n.read).length;
  const msgUnread = latestNotifItems.filter((n) => !n.read && isMessageNotif(n)).length;

  ["twin-notif-badge", "twin-mobile-notif-badge"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = totalUnread > 0 ? "grid" : "none";
    el.textContent = totalUnread > 9 ? "9+" : String(totalUnread);
  });

  ["twin-notif-tab-msg-badge", "twin-drawer-chat-badge"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = msgUnread > 0 ? "inline-flex" : "none";
    el.textContent = msgUnread > 9 ? "9+" : String(msgUnread);
  });

  ["twin-chat-badge", "twin-nav-chat-badge", "twin-mobile-chat-badge"].forEach((id) => {
    const el = document.getElementById(id);
    if (!el) return;
    el.style.display = msgUnread > 0 ? "grid" : "none";
    el.textContent = msgUnread > 9 ? "9+" : String(msgUnread);
  });

  notifyChatUnreadListeners();
}

export function setActiveChatPeer(peerUid) {
  activeChatPeerUid = peerUid || null;
  if (activeChatPeerUid) {
    markChatNotifsFromPeerRead(activeChatPeerUid);
  }
}

export async function markChatNotifsFromPeerRead(peerUid) {
  if (!db || !peerUid) return;
  const targets = latestNotifItems.filter((n) => !n.read && isMessageNotif(n) && n.fromUid === peerUid);
  if (!targets.length) return;
  targets.forEach((n) => { n.read = true; });
  updateAllBadges();
  renderNotifList();
  try {
    const batch = writeBatch(db);
    targets.forEach((n) => batch.update(doc(db, "notifications", n.id), { read: true }));
    await batch.commit();
  } catch {
    targets.forEach((n) => updateDoc(doc(db, "notifications", n.id), { read: true }).catch(() => {}));
  }
}

async function markAllNotificationsRead() {
  const unreadTargets = latestNotifItems.filter(
    (n) => !n.read && (activeNotifTab === "messages" ? isMessageNotif(n) : true)
  );
  if (!unreadTargets.length) {
    updateAllBadges();
    return;
  }
  unreadTargets.forEach((n) => { n.read = true; });
  updateAllBadges();
  if (!db) return;
  try {
    const batch = writeBatch(db);
    unreadTargets.forEach((n) => {
      batch.update(doc(db, "notifications", n.id), { read: true });
    });
    await batch.commit();
  } catch {
    unreadTargets.forEach((n) => {
      updateDoc(doc(db, "notifications", n.id), { read: true }).catch(() => {});
    });
  }
}

function resolveNotifLink(n) {
  if (!n) return "./index.html";
  const direct = safeLink(n.link, "");
  if (direct) return direct;
  if (n.postId) {
    return n.type === "comment"
      ? `./index.html?comment=1#post-${encodeURIComponent(n.postId)}`
      : `./index.html#post-${encodeURIComponent(n.postId)}`;
  }
  if (n.storyId) return `./index.html?story=${encodeURIComponent(n.storyId)}`;
  if (n.groupId) return `./groups.html?id=${encodeURIComponent(n.groupId)}`;
  if (n.pageId) return `./pages.html?id=${encodeURIComponent(n.pageId)}`;
  if (n.type === "message" && n.fromUid) return `./messages.html?uid=${encodeURIComponent(n.fromUid)}`;
  if (n.fromUid) return `./profile.html?uid=${encodeURIComponent(n.fromUid)}`;
  return "./index.html";
}

function normalizePagePath(pathname) {
  const clean = (pathname || "/").replace(/\/+$/, "");
  if (!clean || clean === "/index.html") return "/index.html";
  return clean;
}

async function navigateToNotification(n, { event = null, anchorEl = null } = {}) {
  const rawHref = anchorEl?.getAttribute("href") || resolveNotifLink(n);
  const href = safeLink(rawHref, resolveNotifLink(n));
  const nid = n?.id || anchorEl?.dataset?.nid || "";
  const target = nid ? latestNotifItems.find((item) => item.id === nid) : n;
  const wasUnread = Boolean(target && !target.read);

  document.getElementById("twin-notif-dropdown")?.classList.remove("open");

  if (target) target.read = true;
  if (anchorEl) {
    anchorEl.classList.remove("twin-notif-unread");
    anchorEl.classList.add("twin-notif-read");
    anchorEl.querySelector(".twin-notif-dot")?.remove();
  }
  updateAllBadges();

  const markReadPromise = wasUnread && db && nid
    ? updateDoc(doc(db, "notifications", nid), { read: true }).catch(() => {})
    : Promise.resolve();

  let targetUrl;
  try {
    targetUrl = new URL(href, window.location.href);
  } catch {
    if (event) event.preventDefault();
    await Promise.race([markReadPromise, new Promise((r) => setTimeout(r, 250))]);
    window.location.href = href;
    return;
  }

  const samePage =
    targetUrl.origin === window.location.origin &&
    normalizePagePath(targetUrl.pathname) === normalizePagePath(window.location.pathname);

  if (samePage) {
    const hash = targetUrl.hash || "";
    const params = targetUrl.searchParams;
    const pageKey = getCurrentPageKey();

    if (hash.startsWith("#post-") || params.get("post")) {
      if (event) event.preventDefault();
      const postId = hash.startsWith("#post-")
        ? decodeURIComponent(hash.slice("#post-".length))
        : params.get("post");
      const openComments = params.get("comment") === "1" || target?.type === "comment";
      try {
        history.replaceState(null, "", targetUrl.pathname + targetUrl.search + targetUrl.hash);
      } catch {}
      window.dispatchEvent(new CustomEvent("twin-focus-post", { detail: { postId, openComments } }));
      return;
    }

    if (pageKey === "home" && params.get("story")) {
      if (event) event.preventDefault();
      const storyId = params.get("story");
      try {
        history.replaceState(null, "", targetUrl.pathname + targetUrl.search);
      } catch {}
      window.dispatchEvent(new CustomEvent("twin-open-story", { detail: { storyId } }));
      return;
    }

    if (pageKey === "reels" && params.get("id")) {
      if (event) event.preventDefault();
      const reelId = params.get("id");
      try {
        history.replaceState(null, "", targetUrl.pathname + targetUrl.search);
      } catch {}
      window.dispatchEvent(new CustomEvent("twin-open-reel", { detail: { reelId } }));
      return;
    }

    if (pageKey === "groups" && params.get("id")) {
      if (event) event.preventDefault();
      const groupId = params.get("id");
      try {
        history.replaceState(null, "", targetUrl.pathname + targetUrl.search);
      } catch {}
      window.dispatchEvent(new CustomEvent("twin-open-group", { detail: { groupId } }));
      return;
    }
  }

  if (event) event.preventDefault();
  if (wasUnread && db && nid) {
    await Promise.race([markReadPromise, new Promise((resolve) => setTimeout(resolve, 260))]);
  }
  window.location.href = targetUrl.href;
}

function renderNotifList() {
  const listEl = document.getElementById("twin-notif-list");
  if (!listEl) return;
  const items =
    activeNotifTab === "messages"
      ? latestNotifItems.filter((n) => isMessageNotif(n))
      : latestNotifItems;
  if (!items.length) {
    const emptyText = activeNotifTab === "messages" ? "Chưa có tin nhắn nào." : "Chưa có thông báo nào.";
    listEl.innerHTML = `<p class="twin-post-meta" style="padding:10px 8px">${emptyText}</p>`;
    return;
  }
  listEl.innerHTML = items
    .slice(0, 24)
    .map((n) => {
      const isMsg = isMessageNotif(n);
      return `
    <a href="${escapeHtml(resolveNotifLink(n))}" data-nid="${escapeHtml(n.id)}" class="twin-dropdown-item twin-notif-item ${n.read ? "twin-notif-read" : "twin-notif-unread"}">
      <span class="twin-notif-avatar-wrap">
        <img class="twin-avatar twin-avatar-sm twin-notif-avatar" data-uid="${escapeHtml(n.fromUid || "")}" src="${escapeHtml(n.fromAvatar || DEFAULT_AVATAR)}" alt="" title="Xem trang cá nhân" />
        ${isMsg ? `<span class="twin-notif-type-badge msg" aria-hidden="true"><svg width="10" height="10" viewBox="0 0 24 24" fill="currentColor"><path d="M21 11.5a8.5 8.5 0 0 1-12.6 7.4L3 20.5l1.6-4.8A8.5 8.5 0 1 1 21 11.5Z"/></svg></span>` : ""}
      </span>
      <div style="min-width:0;flex:1;">
        <div style="font-size:13.5px;line-height:1.35;"><strong>${escapeHtml(n.fromName)}</strong>${renderAdminIconHtml(n.fromUid)} ${escapeHtml(n.text)}</div>
        <div class="twin-post-meta twin-notif-time">${escapeHtml(formatTime(n.createdAt || n.createdAtMs))}</div>
      </div>
      ${n.read ? "" : '<span class="twin-notif-dot" aria-label="Chưa đọc"></span>'}
    </a>`;
    })
    .join("");

  listEl.querySelectorAll(".twin-notif-avatar[data-uid]").forEach((img) => {
    const uid = img.dataset.uid;
    if (!uid) return;
    img.style.cursor = "pointer";
    img.addEventListener("click", (e) => {
      e.preventDefault();
      e.stopPropagation();
      document.getElementById("twin-notif-dropdown")?.classList.remove("open");
      window.location.href = `./profile.html?uid=${encodeURIComponent(uid)}`;
    });
  });

  listEl.querySelectorAll("a[data-nid]").forEach((a) => {
    a.addEventListener("click", (e) => {
      if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
      const target = latestNotifItems.find((item) => item.id === a.dataset.nid);
      navigateToNotification(target || { id: a.dataset.nid, link: a.getAttribute("href") }, { event: e, anchorEl: a });
    });
  });
}

function renderGuestBanner() {
  document.getElementById("twin-guest-banner")?.remove();
}

function renderLoggedInHeaderRight(user) {
  const wrap = document.getElementById("twin-header-right");
  if (!wrap) return;
  const isDark = getWebPrefs().theme === "dark";
  const guest = isGuestUser(user);
  const admin = !guest && isUserAdmin(user);

  renderGuestBanner(guest);
  ensureOverlayShells();
  renderLeftDrawerContent(user);

  const mobileProfileIco = document.getElementById("twin-mobile-profile-ico");
  if (mobileProfileIco) {
    if (!guest && user?.avatar) {
      mobileProfileIco.innerHTML = `<img class="twin-mobile-profile-avatar" src="${escapeHtml(user.avatar)}" alt="" />`;
    } else {
      mobileProfileIco.innerHTML = ICONS.user;
    }
  }

  const mobileSearchBtnHtml = `
    <button type="button" id="twin-mobile-search-btn" class="twin-icon-btn twin-mobile-search-btn" title="Tìm kiếm" aria-label="Tìm kiếm">
      ${ICONS.search}
    </button>
  `;

  if (guest) {
    document.getElementById("twin-notif-dropdown")?.remove();
    wrap.innerHTML = `
      ${mobileSearchBtnHtml}
      <span class="twin-guest-chip twin-desktop-only-el" title="Chế độ Khách (hạn chế quyền)">Khách</span>
      <a href="./login.html" class="twin-btn twin-btn-primary twin-btn-sm twin-desktop-only-btn" style="padding:7px 14px;">Đăng nhập</a>
      <button class="twin-icon-btn twin-account-btn twin-desktop-only-el" id="twin-account-btn" title="Tùy chọn Khách" aria-label="Tùy chọn Khách">
        <img class="twin-avatar" src="${escapeHtml(DEFAULT_AVATAR)}" alt="Khách" />
        <span class="twin-account-chevron" aria-hidden="true">${ICONS.chevronDown}</span>
      </button>

      <div class="twin-dropdown" id="twin-account-dropdown" style="width:264px;">
        <div class="twin-dropdown-item" style="cursor:default;">
          <img class="twin-avatar" src="${escapeHtml(DEFAULT_AVATAR)}" alt="" />
          <div style="min-width:0;flex:1;">
            <div style="font-weight:700;">Chế độ Khách</div>
            <div class="twin-post-meta">Chỉ xem · Giới hạn quyền</div>
          </div>
        </div>
        <hr style="border:none;border-top:1px solid var(--border);margin:8px 0;" />
        <a href="./login.html" class="twin-dropdown-item" style="color:var(--primary);font-weight:700;">${ICONS.key}<span>Đăng nhập / Tạo tài khoản</span></a>
        <a href="./friends.html" class="twin-dropdown-item">${ICONS.friends}<span>Bạn bè</span></a>
        <a href="./groups.html" class="twin-dropdown-item">${ICONS.groups}<span>Nhóm</span></a>
        <a href="./help.html" class="twin-dropdown-item" id="twin-menu-help">${ICONS.help}<span>Trợ giúp &amp; Hướng dẫn</span></a>
        <button class="twin-dropdown-item" id="twin-menu-theme">${isDark ? ICONS.sun : ICONS.moon}<span id="twin-theme-label">${isDark ? "Chế độ Sáng" : "Chế độ Tối"}</span></button>
        <button class="twin-dropdown-item" id="twin-logout-btn" style="color:var(--danger)">${ICONS.logout}<span>Thoát chế độ Khách</span></button>
      </div>
    `;

    document.getElementById("twin-mobile-search-btn")?.addEventListener("click", (e) => {
      e.stopPropagation();
      window.__twinOpenMobileSearch?.();
    });

    const accBtn = document.getElementById("twin-account-btn");
    const accDrop = document.getElementById("twin-account-dropdown");
    accBtn.onclick = (e) => {
      e.stopPropagation();
      document.getElementById("twin-search-dropdown")?.classList.remove("open");
      accDrop.classList.toggle("open");
    };
    if (!globalListenersBound) {
      globalListenersBound = true;
      document.addEventListener("click", () => {
        document.getElementById("twin-notif-dropdown")?.classList.remove("open");
        document.getElementById("twin-mobile-notif-btn")?.classList.remove("notif-open");
        document.getElementById("twin-account-dropdown")?.classList.remove("open");
        document.getElementById("twin-search-dropdown")?.classList.remove("open");
        document.getElementById("twin-header")?.classList.remove("search-expanded");
        document.getElementById("twin-search-wrap")?.classList.remove("expanded");
      });
      document.addEventListener("click", (e) => {
        if (e.target.classList && e.target.classList.contains("twin-modal-backdrop")) e.target.classList.remove("open");
      });
      document.addEventListener("keydown", (e) => {
        if (e.key === "Escape") {
          document.querySelectorAll(".twin-modal-backdrop.open").forEach((m) => m.classList.remove("open"));
          document.getElementById("twin-notif-dropdown")?.classList.remove("open");
          document.getElementById("twin-mobile-notif-btn")?.classList.remove("notif-open");
          document.getElementById("twin-account-dropdown")?.classList.remove("open");
          document.getElementById("twin-search-dropdown")?.classList.remove("open");
          document.getElementById("twin-header")?.classList.remove("search-expanded");
          document.getElementById("twin-search-wrap")?.classList.remove("expanded");
          closeLeftDrawer();
          closeCreateSheet();
        }
      });
    }
    document.getElementById("twin-menu-theme").onclick = toggleTheme;
    document.getElementById("twin-logout-btn").onclick = async () => {
      writeCachedMe(null);
      await exitGuestSession();
      window.location.href = "./login.html";
    };
    return;
  }

  wrap.innerHTML = `
    ${mobileSearchBtnHtml}
    <button class="twin-icon-btn twin-desktop-only-el ${getCurrentPageKey() === "messages" ? "active" : ""}" id="twin-notif-btn" title="Thông báo &amp; Tin nhắn" aria-label="Thông báo và Tin nhắn">
      ${ICONS.bell}
      <span class="twin-badge" id="twin-notif-badge" style="display:none">0</span>
    </button>
    <button class="twin-icon-btn twin-account-btn twin-desktop-only-el" id="twin-account-btn" title="Tài khoản &amp; Menu" aria-label="Tài khoản và Menu">
      <img class="twin-avatar" src="${escapeHtml(user.avatar || DEFAULT_AVATAR)}" alt="Avatar" />
      <span class="twin-account-chevron" aria-hidden="true">${ICONS.chevronDown}</span>
    </button>

    <div class="twin-dropdown" id="twin-account-dropdown" style="width:276px;">
      <a href="./profile.html" class="twin-dropdown-item">
        <img class="twin-avatar" src="${escapeHtml(user.avatar || DEFAULT_AVATAR)}" alt="" />
        <div style="min-width:0;flex:1;">
          <div style="display:flex;align-items:center;gap:5px;">
            <span id="twin-account-name" style="font-weight:700;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(user.name)}</span>
            ${renderAdminIconHtml(user)}
          </div>
          <div class="twin-post-meta">Xem trang cá nhân</div>
        </div>
      </a>
      <hr style="border:none;border-top:1px solid var(--border);margin:8px 0;" />
      <button class="twin-dropdown-item" id="twin-menu-gemini" style="color:var(--primary);">${ICONS.gemini}<span>Trợ lý AI Gemini</span></button>
      <button class="twin-dropdown-item" id="twin-menu-settings">${ICONS.settings}<span>Cài đặt tài khoản</span></button>
      ${admin ? `<button class="twin-dropdown-item" id="twin-menu-admin" style="color:var(--primary);">${ICONS.shield}<span>Quản trị Admin</span></button>` : ""}
      <a href="./friends.html" class="twin-dropdown-item">${ICONS.friends}<span>Bạn bè</span></a>
      <a href="./groups.html" class="twin-dropdown-item">${ICONS.groups}<span>Nhóm</span></a>
      <a href="./saved.html" class="twin-dropdown-item">${ICONS.bookmark}<span>Bài viết đã lưu</span></a>
      <a href="./help.html" class="twin-dropdown-item" id="twin-menu-help">${ICONS.help}<span>Trợ giúp &amp; Hướng dẫn</span></a>
      <button class="twin-dropdown-item" id="twin-menu-theme">${isDark ? ICONS.sun : ICONS.moon}<span id="twin-theme-label">${isDark ? "Chế độ Sáng" : "Chế độ Tối"}</span></button>
      <button class="twin-dropdown-item" id="twin-reset-pass-btn">${ICONS.key}<span>Đặt / Đổi mật khẩu</span></button>
      <button class="twin-dropdown-item" id="twin-logout-btn" style="color:var(--danger)">${ICONS.logout}<span>Đăng xuất</span></button>
    </div>
  `;

  let notifDrop = document.getElementById("twin-notif-dropdown");
  const wasNotifOpen = Boolean(notifDrop?.classList.contains("open"));
  if (!notifDrop) {
    notifDrop = document.createElement("div");
    notifDrop.id = "twin-notif-dropdown";
    notifDrop.className = "twin-dropdown twin-notif-popover";
    document.body.appendChild(notifDrop);
  }
  notifDrop.className = `twin-dropdown twin-notif-popover${wasNotifOpen ? " open" : ""}`;
  notifDrop.innerHTML = `
    <div class="twin-dropdown-title">
      <span>Thông báo</span>
      <button id="twin-mark-all-read" style="font-size:12px;color:var(--primary);font-weight:600;">Đã đọc tất cả</button>
    </div>
    <div class="twin-notif-tabs-bar" id="twin-notif-tabs-bar">
      <div class="twin-notif-tabs" role="tablist">
        <button type="button" class="twin-notif-tab ${activeNotifTab === "all" ? "active" : ""}" data-notif-tab="all" role="tab">Tất cả</button>
        <button type="button" class="twin-notif-tab ${activeNotifTab === "messages" ? "active" : ""}" data-notif-tab="messages" role="tab">
          <span>Tin nhắn</span>
          <span id="twin-notif-tab-msg-badge" class="twin-notif-tab-badge" style="display:none">0</span>
        </button>
      </div>
      <a href="./messages.html" class="twin-notif-open-inbox" title="Mở trang Tin nhắn">Mở hộp thư</a>
    </div>
    <div id="twin-notif-perm-bar" class="twin-notif-perm-bar" style="display:none;"></div>
    <div id="twin-notif-list"><p class="twin-post-meta" style="padding:8px">Chưa có thông báo nào.</p></div>
  `;

  document.getElementById("twin-mobile-search-btn")?.addEventListener("click", (e) => {
    e.stopPropagation();
    window.__twinOpenMobileSearch?.();
  });

  const notifBtn = document.getElementById("twin-notif-btn");
  const accBtn = document.getElementById("twin-account-btn");
  const accDrop = document.getElementById("twin-account-dropdown");

  notifBtn.onclick = (e) => {
    e.stopPropagation();
    accDrop.classList.remove("open");
    document.getElementById("twin-search-dropdown")?.classList.remove("open");
    const isOpen = notifDrop.classList.toggle("open");
    document.getElementById("twin-mobile-notif-btn")?.classList.toggle("notif-open", isOpen);
  };

  notifDrop.onclick = (e) => e.stopPropagation();

  notifDrop.querySelectorAll("[data-notif-tab]").forEach((btn) => {
    btn.addEventListener("click", (e) => {
      e.stopPropagation();
      activeNotifTab = btn.dataset.notifTab || "all";
      notifDrop.querySelectorAll("[data-notif-tab]").forEach((b) => {
        b.classList.toggle("active", b.dataset.notifTab === activeNotifTab);
      });
      renderNotifList();
    });
  });

  document.getElementById("twin-mark-all-read").onclick = (e) => {
    e.stopPropagation();
    markAllNotificationsRead();
    renderNotifList();
  };

  accBtn.onclick = (e) => {
    e.stopPropagation();
    notifDrop.classList.remove("open");
    document.getElementById("twin-mobile-notif-btn")?.classList.remove("notif-open");
    document.getElementById("twin-search-dropdown")?.classList.remove("open");
    accDrop.classList.toggle("open");
  };

  if (!globalListenersBound) {
    globalListenersBound = true;
    document.addEventListener("click", () => {
      document.getElementById("twin-notif-dropdown")?.classList.remove("open");
      document.getElementById("twin-mobile-notif-btn")?.classList.remove("notif-open");
      document.getElementById("twin-account-dropdown")?.classList.remove("open");
      document.getElementById("twin-search-dropdown")?.classList.remove("open");
      document.getElementById("twin-header")?.classList.remove("search-expanded");
      document.getElementById("twin-search-wrap")?.classList.remove("expanded");
    });
    document.addEventListener("click", (e) => {
      if (e.target.classList && e.target.classList.contains("twin-modal-backdrop")) e.target.classList.remove("open");
    });
    document.addEventListener("keydown", (e) => {
      if (e.key === "Escape") {
        document.querySelectorAll(".twin-modal-backdrop.open").forEach((m) => m.classList.remove("open"));
        document.getElementById("twin-notif-dropdown")?.classList.remove("open");
        document.getElementById("twin-mobile-notif-btn")?.classList.remove("notif-open");
        document.getElementById("twin-account-dropdown")?.classList.remove("open");
        document.getElementById("twin-search-dropdown")?.classList.remove("open");
        document.getElementById("twin-header")?.classList.remove("search-expanded");
        document.getElementById("twin-search-wrap")?.classList.remove("expanded");
        closeLeftDrawer();
        closeCreateSheet();
      }
    });
  }

  renderNotifPermBar();
  renderNotifList();
  updateAllBadges();

  document.getElementById("twin-menu-gemini").onclick = (e) => {
    e.stopPropagation();
    accDrop.classList.remove("open");
    openGeminiAssistantModal();
  };
  document.getElementById("twin-menu-settings").onclick = (e) => {
    e.stopPropagation();
    accDrop.classList.remove("open");
    openAccountSettingsModal("effects");
  };
  const adminMenuBtn = document.getElementById("twin-menu-admin");
  if (adminMenuBtn) {
    adminMenuBtn.onclick = (e) => {
      e.stopPropagation();
      accDrop.classList.remove("open");
      openAccountSettingsModal("admin");
    };
  }
  document.getElementById("twin-menu-theme").onclick = toggleTheme;
  document.getElementById("twin-reset-pass-btn").onclick = (e) => {
    e.stopPropagation();
    accDrop.classList.remove("open");
    openAccountSettingsModal("privacy", { focusPassword: true });
  };
  document.getElementById("twin-logout-btn").onclick = async () => {
    await stopPresenceHeartbeat(true);
    writeCachedMe(null);
    try {
      await signOut(auth);
    } catch (err) {
      console.error(err);
    }
    window.location.href = "./login.html";
  };
}

function renderAdminUserList(filterText = "") {
  const listEl = document.getElementById("ts-admin-user-list");
  if (!listEl || !currentUserData || !isUserAdmin(currentUserData)) return;
  const q = filterText.trim().toLowerCase();
  const users = searchDirectory.users
    .filter((u) => {
      if (!q) return true;
      return (u.name || "").toLowerCase().includes(q) || (u.email || "").toLowerCase().includes(q);
    })
    .sort((a, b) => (isUserAdmin(b) ? 1 : 0) - (isUserAdmin(a) ? 1 : 0) || (a.name || "").localeCompare(b.name || ""));

  if (!users.length) {
    listEl.innerHTML = `<p class="twin-post-meta" style="padding:10px 0;">Không tìm thấy thành viên nào.</p>`;
    return;
  }

  listEl.innerHTML = users
    .slice(0, 40)
    .map((u) => {
      const targetUid = u.uid || u.id;
      const targetEmail = (u.email || "").toLowerCase();
      const targetIsRoot = ROOT_ADMIN_EMAILS.includes(targetEmail);
      const targetIsAdmin = isUserAdmin(u);
      const isSelf = targetUid === currentUserData.uid;
      const locked = targetIsRoot || isSelf;
      return `
        <div class="twin-admin-user-row">
          <a href="./profile.html?uid=${encodeURIComponent(targetUid)}" class="twin-avatar-link" title="Xem trang cá nhân">
            <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(u.avatar || DEFAULT_AVATAR)}" alt="" />
          </a>
          <div style="min-width:0;flex:1;">
            <div style="display:flex;align-items:center;gap:5px;flex-wrap:wrap;">
              <a href="./profile.html?uid=${encodeURIComponent(targetUid)}" style="font-weight:700;font-size:13.5px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(u.name || "Thành viên")}</a>
              ${renderAdminIconHtml(u)}
              <span class="twin-role-badge ${targetIsAdmin ? "admin" : ""}">${targetIsRoot ? "Root Admin" : targetIsAdmin ? "Admin" : "Thành viên"}</span>
            </div>
            <div class="twin-post-meta" style="font-size:12px;white-space:nowrap;overflow:hidden;text-overflow:ellipsis;">${escapeHtml(u.email || targetUid)}</div>
          </div>
          ${
            locked
              ? `<span class="twin-post-meta" style="font-size:11.5px;flex-shrink:0;">${isSelf ? "Bạn" : "Cố định"}</span>`
              : `<button type="button" class="twin-btn ${targetIsAdmin ? "twin-btn-secondary" : "twin-btn-primary"} twin-btn-sm ts-role-toggle" data-uid="${escapeHtml(targetUid)}" data-next="${targetIsAdmin ? "member" : "admin"}">${targetIsAdmin ? "Gỡ Admin" : "Cấp Admin"}</button>`
          }
        </div>
      `;
    })
    .join("");

  listEl.querySelectorAll(".ts-role-toggle").forEach((btn) => {
    btn.onclick = async () => {
      const uid = btn.dataset.uid;
      const nextRole = btn.dataset.next === "admin" ? "admin" : "member";
      if (!uid) return;
      btn.disabled = true;
      try {
        await updateDoc(doc(db, "users", uid), { role: nextRole });
        showToast(nextRole === "admin" ? "Đã cấp quyền Admin thành công!" : "Đã chuyển tài khoản về Thành viên.");
      } catch (err) {
        showToast(friendlyError(err));
      } finally {
        btn.disabled = false;
      }
    };
  });
}

export function openAccountSettingsModal(initialTab = "effects", { focusPassword = false } = {}) {
  if (!requireMemberAction(currentUserData, "mở cài đặt tài khoản")) return;
  let backdrop = document.getElementById("twin-settings-modal");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "twin-settings-modal";
    backdrop.className = "twin-modal-backdrop";
    document.body.appendChild(backdrop);
  }

  const prefs = getWebPrefs();
  const admin = isUserAdmin(currentUserData);
  const activeTab = initialTab === "admin" && !admin ? "effects" : initialTab;
  const userEmail = auth?.currentUser?.email || currentUserData.email || "";
  const hasPass = hasPasswordProvider(auth?.currentUser);
  const notifEnabled = isBrowserNotifEnabled();
  const notifBlocked = typeof window !== "undefined" && "Notification" in window && Notification.permission === "denied";

  backdrop.innerHTML = `
    <div class="twin-modal twin-settings-modal" role="dialog" aria-modal="true" aria-labelledby="ts-modal-title">
      <div class="twin-settings-head">
        <div style="display:flex;align-items:center;gap:10px;min-width:0;">
          <h2 id="ts-modal-title">Cài đặt</h2>
          <span class="twin-role-badge ${admin ? "admin" : ""}">${admin ? "Admin" : "Thành viên"}</span>
        </div>
        <button type="button" id="ts-close-btn" class="twin-icon-btn" style="width:34px;height:34px;" aria-label="Đóng">✕</button>
      </div>

      <div class="twin-settings-tabs-wrap">
        <div class="twin-settings-tabs" role="tablist">
          <button type="button" class="twin-settings-tab ${activeTab === "effects" ? "active" : ""}" data-tab="effects">Giao diện &amp; Web</button>
          <button type="button" class="twin-settings-tab ${activeTab === "privacy" ? "active" : ""}" data-tab="privacy">Quyền cá nhân</button>
          ${admin ? `<button type="button" class="twin-settings-tab ${activeTab === "admin" ? "active" : ""}" data-tab="admin">${ICONS.shield}<span>Quản trị Admin</span></button>` : ""}
        </div>
      </div>

      <div class="twin-settings-body">
        <!-- TAB 1: HIỂN THỊ & THÔNG SỐ WEB -->
        <div class="twin-settings-panel ${activeTab === "effects" ? "active" : ""}" data-panel="effects">
          <div class="twin-setting-section">
            <div class="twin-setting-group-title">Giao diện &amp; Trải nghiệm</div>
            <div class="twin-setting-group">
              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon">${ICONS.sun}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Chế độ hiển thị</div>
                    <div class="twin-setting-desc">Chuyển đổi giữa nền Sáng tinh gọn và nền Tối OLED.</div>
                  </div>
                </div>
                <div class="twin-seg-tabs">
                  <button type="button" class="twin-seg-tab ts-theme-opt ${prefs.theme === "light" ? "active" : ""}" data-theme-val="light">Sáng</button>
                  <button type="button" class="twin-seg-tab ts-theme-opt ${prefs.theme === "dark" ? "active" : ""}" data-theme-val="dark">Tối</button>
                </div>
              </div>

              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon">${ICONS.motion}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Hiệu ứng chuyển động</div>
                    <div class="twin-setting-desc">Hoạt ảnh mượt cho tin ngắn, cảm xúc và bảng chọn.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-pref-motion" class="twin-switch" ${prefs.motion !== "reduced" ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon">${ICONS.volume}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Âm thanh thông báo</div>
                    <div class="twin-setting-desc">Phát âm báo nhẹ khi nhận tin nhắn hoặc tương tác mới.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-pref-sound" class="twin-switch" ${prefs.sound ? "checked" : ""} />
              </label>
            </div>
          </div>

          <div class="twin-setting-section">
            <div class="twin-setting-group-title">Thông số hiển thị Web</div>
            <div class="twin-setting-group">
              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-slate">${ICONS.type}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Cỡ chữ</div>
                    <div class="twin-setting-desc">Điều chỉnh kích thước chữ trên toàn trang.</div>
                  </div>
                </div>
                <select id="ts-pref-fontsize" class="twin-select" style="width:auto;min-width:128px;">
                  <option value="sm" ${prefs.fontSize === "sm" ? "selected" : ""}>Nhỏ</option>
                  <option value="md" ${prefs.fontSize === "md" ? "selected" : ""}>Tiêu chuẩn</option>
                  <option value="lg" ${prefs.fontSize === "lg" ? "selected" : ""}>Lớn</option>
                </select>
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-orange">${ICONS.sliders}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Mật độ bố cục</div>
                    <div class="twin-setting-desc">Thu gọn khoảng cách giữa các thẻ nội dung.</div>
                  </div>
                </div>
                <select id="ts-pref-density" class="twin-select" style="width:auto;min-width:128px;">
                  <option value="comfortable" ${prefs.density === "comfortable" ? "selected" : ""}>Thoải mái</option>
                  <option value="compact" ${prefs.density === "compact" ? "selected" : ""}>Gọn gàng</option>
                </select>
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-green">${ICONS.pages}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Bài đăng mỗi lượt tải</div>
                    <div class="twin-setting-desc">Số bài hiện trước trên bảng tin khi cuộn xuống.</div>
                  </div>
                </div>
                <select id="ts-pref-feedsize" class="twin-select" style="width:auto;min-width:128px;">
                  ${[5, 10, 15, 20].map((n) => `<option value="${n}" ${prefs.feedPageSize === n ? "selected" : ""}>${n} bài / lượt</option>`).join("")}
                </select>
              </div>
            </div>
            <div style="display:flex;justify-content:flex-end;margin-top:4px;">
              <button type="button" id="ts-reset-prefs" class="twin-btn twin-btn-secondary twin-btn-sm">Khôi phục mặc định</button>
            </div>
          </div>
        </div>

        <!-- TAB 2: QUYỀN CÁ NHÂN & TÀI KHOẢN -->
        <form class="twin-settings-panel ${activeTab === "privacy" ? "active" : ""}" data-panel="privacy" id="ts-privacy-form">
          <div class="twin-setting-section">
            <div class="twin-setting-group-title">Tài khoản &amp; Bảo mật</div>
            <div class="twin-setting-group">
              <div class="twin-setting-row twin-setting-row-col">
                <label class="twin-field-label" for="ts-priv-name" style="margin-bottom:2px;">Tên hiển thị</label>
                <input id="ts-priv-name" class="twin-input" type="text" maxlength="60" value="${escapeHtml(currentUserData.name || "")}" required />
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-indigo">${ICONS.shield}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Vai trò tài khoản</div>
                    <div class="twin-setting-desc">${escapeHtml(userEmail || currentUserData.uid)}</div>
                  </div>
                </div>
                <span class="twin-role-badge ${admin ? "admin" : ""}">${admin ? "Quản trị viên" : "Thành viên"}</span>
              </div>

              <div class="twin-setting-row twin-setting-row-col" id="ts-password-section">
                <div style="display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;">
                  <div class="twin-setting-lead">
                    <span class="twin-side-icon ios-orange">${ICONS.lock}</span>
                    <div class="twin-setting-info">
                      <div class="twin-setting-label">${hasPass ? "Đổi mật khẩu đăng nhập" : "Đặt mật khẩu cho tài khoản"}</div>
                      <div class="twin-setting-desc">${hasPass ? "Cập nhật mật khẩu mới trực tiếp ngay tại đây." : "Đặt mật khẩu để có thể đăng nhập bằng Email + Mật khẩu."}</div>
                    </div>
                  </div>
                  <button type="button" id="ts-send-reset-pass" class="twin-btn twin-btn-secondary twin-btn-sm">Gửi mail đặt lại</button>
                </div>
                <div class="twin-password-box">
                  ${
                    hasPass
                      ? `<input id="ts-pass-current" class="twin-input" type="password" autocomplete="current-password" placeholder="Mật khẩu hiện tại (để xác minh)" />`
                      : ""
                  }
                  <div class="twin-form-grid-2">
                    <input id="ts-pass-new" class="twin-input" type="password" autocomplete="new-password" minlength="6" placeholder="Mật khẩu mới (tối thiểu 6 ký tự)" />
                    <input id="ts-pass-confirm" class="twin-input" type="password" autocomplete="new-password" minlength="6" placeholder="Nhập lại mật khẩu mới" />
                  </div>
                  <div style="display:flex;justify-content:flex-end;">
                    <button type="button" id="ts-save-password-btn" class="twin-btn twin-btn-primary twin-btn-sm">${hasPass ? "Đổi mật khẩu" : "Đặt mật khẩu"}</button>
                  </div>
                </div>
              </div>
            </div>
          </div>

          <div class="twin-setting-section">
            <div class="twin-setting-group-title">Quyền riêng tư cá nhân</div>
            <div class="twin-setting-group">
              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-blue">${ICONS.eye}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Hiển thị địa chỉ email</div>
                    <div class="twin-setting-desc">Cho phép người khác xem email trên trang cá nhân.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-priv-show-email" class="twin-switch" ${currentUserData.showEmail !== false ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-teal">${ICONS.eye}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Hiển thị thông tin cá nhân chi tiết</div>
                    <div class="twin-setting-desc">Ngày sinh, quê quán, điện thoại với người xem khác.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-priv-show-info" class="twin-switch" ${currentUserData.showPersonalInfo !== false ? "checked" : ""} />
              </label>

              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-green">${ICONS.chat}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Ai có thể nhắn tin</div>
                    <div class="twin-setting-desc">Giới hạn người được gửi tin nhắn mới tới bạn.</div>
                  </div>
                </div>
                <select id="ts-priv-msg-from" class="twin-select" style="width:auto;min-width:132px;">
                  <option value="everyone" ${(currentUserData.allowMessagesFrom || "everyone") === "everyone" ? "selected" : ""}>Mọi người</option>
                  <option value="friends" ${currentUserData.allowMessagesFrom === "friends" ? "selected" : ""}>Chỉ bạn bè</option>
                </select>
              </div>

              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-indigo">${ICONS.friends}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Nhận lời mời kết bạn</div>
                    <div class="twin-setting-desc">Cho phép thành viên khác gửi yêu cầu kết bạn.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-priv-friend-req" class="twin-switch" ${currentUserData.allowFriendRequests !== false ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-green">${ICONS.motion}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Trạng thái hoạt động</div>
                    <div class="twin-setting-desc">Hiển thị khi bạn đang hoạt động trên Twin.</div>
                  </div>
                </div>
                <input type="checkbox" id="ts-priv-activity" class="twin-switch" ${currentUserData.showActivity !== false ? "checked" : ""} />
              </label>

              <div class="twin-setting-row">
                <div class="twin-setting-lead">
                  <span class="twin-side-icon ios-pink">${ICONS.bell}</span>
                  <div class="twin-setting-info">
                    <div class="twin-setting-label">Thông báo đẩy trình duyệt</div>
                    <div class="twin-setting-desc">${notifBlocked ? "Đang bị chặn trong cài đặt trình duyệt." : "Nhận thông báo tức thì khi có tương tác mới."}</div>
                  </div>
                </div>
                <button type="button" id="ts-browser-notif-btn" class="twin-btn ${notifEnabled ? "twin-btn-primary" : "twin-btn-secondary"} twin-btn-sm" ${notifBlocked ? "disabled" : ""}>
                  ${notifBlocked ? "Bị chặn" : notifEnabled ? "Đang bật" : "Bật ngay"}
                </button>
              </div>
            </div>
          </div>

          <div style="display:flex;justify-content:flex-end;gap:8px;">
            <button type="submit" id="ts-save-privacy-btn" class="twin-btn twin-btn-primary">Lưu quyền cá nhân</button>
          </div>
        </form>

        ${
          admin
            ? `
        <!-- TAB 3: QUẢN TRỊ ADMIN (FULL QUYỀN WEB) -->
        <div class="twin-settings-panel ${activeTab === "admin" ? "active" : ""}" data-panel="admin">
          <form id="ts-admin-site-form" class="twin-setting-section">
            <div class="twin-setting-group-title">Thông số Web toàn hệ thống</div>
            <div class="twin-setting-group">
              <div class="twin-setting-row twin-setting-row-col">
                <label class="twin-field-label" for="ts-site-name" style="margin-bottom:2px;">Tên hiển thị Website</label>
                <input id="ts-site-name" class="twin-input" type="text" maxlength="32" value="${escapeHtml(siteSettings.siteName)}" required />
              </div>

              <div class="twin-setting-row twin-setting-row-col">
                <label class="twin-field-label" for="ts-site-announcement" style="margin-bottom:2px;">Thông báo toàn trang (Banner)</label>
                <input id="ts-site-announcement" class="twin-input" type="text" maxlength="240" placeholder="Để trống nếu muốn ẩn banner thông báo..." value="${escapeHtml(siteSettings.announcement)}" />
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Thời gian hiển thị Tin (giờ)</div>
                  <div class="twin-setting-desc">Tin & Video ngắn tự động ẩn sau số giờ này (1 – 168 giờ).</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <input id="ts-site-story-hours" class="twin-input" type="number" min="1" max="168" value="${siteSettings.storyDurationHours}" style="width:82px;text-align:center;padding:7px 8px;" required />
                  <span class="twin-post-meta" style="font-weight:600;">giờ</span>
                </div>
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Độ dài tối đa Video ngắn ở Tin</div>
                  <div class="twin-setting-desc">Giới hạn thời lượng video ngắn khi đăng ở mục Tin (5 – 300 giây).</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <input id="ts-site-short-sec" class="twin-input" type="number" min="5" max="300" value="${siteSettings.maxShortVideoSec}" style="width:82px;text-align:center;padding:7px 8px;" required />
                  <span class="twin-post-meta" style="font-weight:600;">giây</span>
                </div>
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Dung lượng Video tải lên tối đa</div>
                  <div class="twin-setting-desc">Áp dụng cho cả video bài viết và video ngắn ở Tin (5 – 100 MB).</div>
                </div>
                <div style="display:flex;align-items:center;gap:6px;flex-shrink:0;">
                  <input id="ts-site-max-video-mb" class="twin-input" type="number" min="5" max="100" value="${siteSettings.maxVideoSizeMb}" style="width:82px;text-align:center;padding:7px 8px;" required />
                  <span class="twin-post-meta" style="font-weight:600;">MB</span>
                </div>
              </div>

              <div class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Số bài bảng tin mặc định</div>
                  <div class="twin-setting-desc">Áp dụng cho thành viên chưa tự chỉnh thông số bảng tin.</div>
                </div>
                <select id="ts-site-feedsize" class="twin-select" style="width:auto;min-width:128px;">
                  ${[5, 10, 15, 20].map((n) => `<option value="${n}" ${siteSettings.defaultFeedPageSize === n ? "selected" : ""}>${n} bài / lượt</option>`).join("")}
                </select>
              </div>
            </div>

            <div class="twin-setting-group-title" style="margin-top:8px;">Quyền đăng tải & Kiểm soát hệ thống</div>
            <div class="twin-setting-group">
              <label class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Cho phép thành viên đăng Tin / Video ngắn</div>
                  <div class="twin-setting-desc">Tắt nếu chỉ muốn Admin được đăng tin mới.</div>
                </div>
                <input type="checkbox" id="ts-site-allow-stories" class="twin-switch" ${siteSettings.allowStories ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Cho phép thành viên đăng Video bài viết</div>
                  <div class="twin-setting-desc">Tắt nếu chỉ muốn Admin được đăng video lên bảng tin.</div>
                </div>
                <input type="checkbox" id="ts-site-allow-video" class="twin-switch" ${siteSettings.allowVideoPosts ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Cho phép đăng bài mã HTML</div>
                  <div class="twin-setting-desc">Tắt nếu chỉ muốn Admin dùng chế độ đăng bài HTML.</div>
                </div>
                <input type="checkbox" id="ts-site-allow-html" class="twin-switch" ${siteSettings.allowHtmlPosts ? "checked" : ""} />
              </label>

              <label class="twin-setting-row">
                <div class="twin-setting-info">
                  <div class="twin-setting-label">Chế độ chỉ đọc (Tạm khóa đăng mới)</div>
                  <div class="twin-setting-desc">Khi bật, chỉ Admin mới có thể đăng bài viết hoặc tin mới.</div>
                </div>
                <input type="checkbox" id="ts-site-readonly" class="twin-switch" ${siteSettings.readOnlyMode ? "checked" : ""} />
              </label>
            </div>

            <div style="display:flex;justify-content:flex-end;margin-top:4px;">
              <button type="submit" id="ts-save-site-btn" class="twin-btn twin-btn-primary twin-btn-sm">Lưu cấu hình Web</button>
            </div>
          </form>

          <div class="twin-setting-section">
            <div class="twin-setting-group-title">Phân quyền tài khoản Admin</div>
            <div class="twin-setting-group" style="padding:14px 16px;">
              <p class="twin-setting-desc" style="margin-bottom:10px;">
                Admin có toàn quyền quản trị bài viết, tin ngắn, thông số web toàn hệ thống và cấp/gỡ quyền Admin cho tài khoản khác.
              </p>
              <form id="ts-admin-grant-email-form" style="display:flex;gap:8px;margin-bottom:12px;flex-wrap:wrap;">
                <input id="ts-admin-email-input" class="twin-input" type="email" placeholder="Nhập email để nâng cấp lên Admin..." style="flex:1;min-width:200px;" required />
                <button type="submit" id="ts-admin-grant-email-btn" class="twin-btn twin-btn-primary twin-btn-sm">Cấp Admin</button>
              </form>
              <input id="ts-admin-user-search" class="twin-input" type="search" placeholder="Tìm thành viên theo tên hoặc email..." style="margin-bottom:10px;" />
              <div id="ts-admin-user-list" class="twin-admin-user-list"></div>
            </div>
          </div>
        </div>
        `
            : ""
        }
      </div>
    </div>
  `;

  backdrop.classList.add("open");

  const closeModal = () => backdrop.classList.remove("open");
  backdrop.querySelector("#ts-close-btn").onclick = closeModal;

  backdrop.querySelectorAll(".twin-settings-tab").forEach((tabBtn) => {
    tabBtn.onclick = () => {
      const target = tabBtn.dataset.tab;
      backdrop.querySelectorAll(".twin-settings-tab").forEach((b) => b.classList.toggle("active", b === tabBtn));
      backdrop.querySelectorAll(".twin-settings-panel").forEach((p) => p.classList.toggle("active", p.dataset.panel === target));
      if (target === "admin") renderAdminUserList(backdrop.querySelector("#ts-admin-user-search")?.value || "");
    };
  });

  backdrop.querySelectorAll(".ts-theme-opt").forEach((btn) => {
    btn.onclick = () => {
      const val = btn.dataset.themeVal;
      backdrop.querySelectorAll(".ts-theme-opt").forEach((b) => b.classList.toggle("active", b === btn));
      saveWebPrefs({ theme: val });
    };
  });

  backdrop.querySelector("#ts-pref-motion").onchange = (e) => {
    saveWebPrefs({ motion: e.target.checked ? "full" : "reduced" });
  };
  backdrop.querySelector("#ts-pref-sound").onchange = (e) => {
    saveWebPrefs({ sound: e.target.checked });
    if (e.target.checked) playNotifChime();
  };
  backdrop.querySelector("#ts-pref-fontsize").onchange = (e) => {
    saveWebPrefs({ fontSize: e.target.value });
  };
  backdrop.querySelector("#ts-pref-density").onchange = (e) => {
    saveWebPrefs({ density: e.target.value });
  };
  backdrop.querySelector("#ts-pref-feedsize").onchange = (e) => {
    saveWebPrefs({ feedPageSize: Number(e.target.value) || 5 });
    showToast(`Đã đổi chế độ tải ${e.target.value} bài viết mỗi lượt.`);
  };
  backdrop.querySelector("#ts-reset-prefs").onclick = () => {
    saveWebPrefs({ ...DEFAULT_WEB_PREFS });
    openAccountSettingsModal("effects");
    showToast("Đã khôi phục cài đặt giao diện mặc định.");
  };

  backdrop.querySelector("#ts-send-reset-pass").onclick = async () => {
    if (!userEmail) return showToast("Tài khoản chưa có địa chỉ email.");
    try {
      await resetPassword(userEmail);
      showToast(`Đã gửi liên kết đặt lại mật khẩu tới ${userEmail}!`);
    } catch (err) {
      showToast(friendlyError(err));
    }
  };

  const savePassBtn = backdrop.querySelector("#ts-save-password-btn");
  if (savePassBtn) {
    savePassBtn.onclick = async () => {
      const curEl = backdrop.querySelector("#ts-pass-current");
      const newEl = backdrop.querySelector("#ts-pass-new");
      const confEl = backdrop.querySelector("#ts-pass-confirm");
      const currentPassword = curEl ? curEl.value : "";
      const newPassword = newEl ? newEl.value : "";
      const confirmPassword = confEl ? confEl.value : "";

      if (newPassword.length < 6) return showToast("Mật khẩu mới cần có ít nhất 6 ký tự.");
      if (newPassword !== confirmPassword) return showToast("Mật khẩu nhập lại không khớp.");

      savePassBtn.disabled = true;
      const oldText = savePassBtn.textContent;
      savePassBtn.textContent = "Đang lưu...";
      try {
        const mode = await setOrChangePassword({ currentPassword, newPassword });
        if (curEl) curEl.value = "";
        if (newEl) newEl.value = "";
        if (confEl) confEl.value = "";
        showToast(mode === "linked" ? "Đã đặt mật khẩu thành công!" : "Đã đổi mật khẩu thành công!");
        if (mode === "linked") openAccountSettingsModal("privacy");
      } catch (err) {
        showToast(friendlyError(err));
      } finally {
        savePassBtn.disabled = false;
        savePassBtn.textContent = oldText;
      }
    };
  }

  if (focusPassword) {
    setTimeout(() => {
      const sec = backdrop.querySelector("#ts-password-section");
      sec?.scrollIntoView({ behavior: "smooth", block: "center" });
      (backdrop.querySelector("#ts-pass-current") || backdrop.querySelector("#ts-pass-new"))?.focus();
    }, 60);
  }

  const browserNotifBtn = backdrop.querySelector("#ts-browser-notif-btn");
  if (browserNotifBtn && !notifBlocked) {
    browserNotifBtn.onclick = async () => {
      if (!("Notification" in window)) return showToast("Trình duyệt không hỗ trợ thông báo đẩy.");
      if (Notification.permission === "granted") {
        const next = isBrowserNotifEnabled() ? "off" : "on";
        localStorage.setItem("twin_browser_notifs", next);
        renderNotifPermBar();
        browserNotifBtn.textContent = next === "on" ? "Đang bật" : "Bật ngay";
        browserNotifBtn.className = `twin-btn ${next === "on" ? "twin-btn-primary" : "twin-btn-secondary"} twin-btn-sm`;
        showToast(next === "on" ? "Đã bật thông báo trình duyệt!" : "Đã tạm tắt thông báo trình duyệt.");
        return;
      }
      try {
        const result = await Notification.requestPermission();
        if (result === "granted") {
          localStorage.setItem("twin_browser_notifs", "on");
          renderNotifPermBar();
          browserNotifBtn.textContent = "Đang bật";
          browserNotifBtn.className = "twin-btn twin-btn-primary twin-btn-sm";
          showToast("Đã bật thông báo trình duyệt!");
        } else {
          showToast("Bạn chưa cấp quyền thông báo trình duyệt.");
        }
      } catch {
        showToast("Không thể yêu cầu quyền thông báo.");
      }
    };
  }

  backdrop.querySelector("#ts-privacy-form").onsubmit = async (e) => {
    e.preventDefault();
    const saveBtn = backdrop.querySelector("#ts-save-privacy-btn");
    const nextName = backdrop.querySelector("#ts-priv-name").value.trim().slice(0, 60) || currentUserData.name;
    const payload = {
      name: nextName,
      showEmail: backdrop.querySelector("#ts-priv-show-email").checked,
      showPersonalInfo: backdrop.querySelector("#ts-priv-show-info").checked,
      allowMessagesFrom: backdrop.querySelector("#ts-priv-msg-from").value === "friends" ? "friends" : "everyone",
      allowFriendRequests: backdrop.querySelector("#ts-priv-friend-req").checked,
      showActivity: backdrop.querySelector("#ts-priv-activity").checked
    };
    saveBtn.disabled = true;
    saveBtn.textContent = "Đang lưu...";
    try {
      await updateDoc(doc(db, "users", currentUserData.uid), payload);
      if (auth?.currentUser && nextName !== currentUserData.name) {
        updateProfile(auth.currentUser, { displayName: nextName }).catch(() => {});
      }
      Object.assign(currentUserData, payload);
      showToast("Đã lưu cài đặt quyền cá nhân!");
    } catch (err) {
      showToast(friendlyError(err));
    } finally {
      saveBtn.disabled = false;
      saveBtn.textContent = "Lưu quyền cá nhân";
    }
  };

  if (admin) {
    renderAdminUserList("");
    backdrop.querySelector("#ts-admin-user-search").addEventListener("input", (e) => {
      renderAdminUserList(e.target.value);
    });

    const grantEmailForm = backdrop.querySelector("#ts-admin-grant-email-form");
    if (grantEmailForm) {
      grantEmailForm.onsubmit = async (e) => {
        e.preventDefault();
        const emailInput = backdrop.querySelector("#ts-admin-email-input");
        const btn = backdrop.querySelector("#ts-admin-grant-email-btn");
        const cleanEmail = String(emailInput.value || "").trim().toLowerCase();
        if (!cleanEmail || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(cleanEmail)) {
          return showToast("Vui lòng nhập địa chỉ email hợp lệ.");
        }
        btn.disabled = true;
        btn.textContent = "Đang xử lý...";
        try {
          await setDoc(doc(db, "settings", "web"), { adminEmails: arrayUnion(cleanEmail) }, { merge: true });
          const matched = searchDirectory.users.filter((u) => String(u.email || "").trim().toLowerCase() === cleanEmail);
          let upgradedCount = 0;
          if (matched.length) {
            for (const u of matched) {
              await updateDoc(doc(db, "users", u.uid || u.id), { role: "admin" });
              upgradedCount++;
            }
          } else {
            const snap = await getDocs(query(collection(db, "users"), where("email", "==", cleanEmail)));
            for (const d of snap.docs) {
              await updateDoc(doc(db, "users", d.id), { role: "admin" });
              upgradedCount++;
            }
          }
          emailInput.value = "";
          showToast(
            upgradedCount > 0
              ? `Đã nâng cấp ${cleanEmail} lên Admin!`
              : `Đã thêm ${cleanEmail} vào danh sách Admin (tự động kích hoạt khi đăng nhập).`
          );
        } catch (err) {
          showToast(friendlyError(err));
        } finally {
          btn.disabled = false;
          btn.textContent = "Cấp Admin";
        }
      };
    }

    backdrop.querySelector("#ts-admin-site-form").onsubmit = async (e) => {
      e.preventDefault();
      const saveBtn = backdrop.querySelector("#ts-save-site-btn");
      const rawHours = Number(backdrop.querySelector("#ts-site-story-hours").value);
      const rawShortSec = Number(backdrop.querySelector("#ts-site-short-sec").value);
      const rawMaxMb = Number(backdrop.querySelector("#ts-site-max-video-mb").value);
      const nextSite = {
        siteName: backdrop.querySelector("#ts-site-name").value.trim().slice(0, 32) || "Twin",
        announcement: backdrop.querySelector("#ts-site-announcement").value.trim().slice(0, 240),
        storyDurationHours: Math.max(1, Math.min(168, Math.round(Number.isFinite(rawHours) ? rawHours : 24))),
        maxShortVideoSec: Math.max(5, Math.min(300, Math.round(Number.isFinite(rawShortSec) ? rawShortSec : 60))),
        maxVideoSizeMb: Math.max(5, Math.min(100, Math.round(Number.isFinite(rawMaxMb) ? rawMaxMb : 100))),
        allowStories: backdrop.querySelector("#ts-site-allow-stories").checked,
        allowVideoPosts: backdrop.querySelector("#ts-site-allow-video").checked,
        allowHtmlPosts: backdrop.querySelector("#ts-site-allow-html").checked,
        readOnlyMode: backdrop.querySelector("#ts-site-readonly").checked,
        defaultFeedPageSize: Number(backdrop.querySelector("#ts-site-feedsize").value) || 5,
        updatedAt: serverTimestamp(),
        updatedBy: currentUserData.uid
      };
      saveBtn.disabled = true;
      saveBtn.textContent = "Đang lưu...";
      try {
        await setDoc(doc(db, "settings", "web"), nextSite, { merge: true });
        showToast("Đã cập nhật cấu hình Web toàn hệ thống!");
      } catch (err) {
        showToast(friendlyError(err));
      } finally {
        saveBtn.disabled = false;
        saveBtn.textContent = "Lưu cấu hình Web";
      }
    };
  }
}

function playNotifChime() {
  if (!getWebPrefs().sound) return;
  try {
    const AudioCtx = window.AudioContext || window.webkitAudioContext;
    if (!AudioCtx) return;
    const ctx = new AudioCtx();
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.setValueAtTime(880, ctx.currentTime);
    osc.frequency.exponentialRampToValueAtTime(1174.66, ctx.currentTime + 0.09);
    gain.gain.setValueAtTime(0.06, ctx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, ctx.currentTime + 0.22);
    osc.connect(gain);
    gain.connect(ctx.destination);
    osc.start();
    osc.stop(ctx.currentTime + 0.23);
  } catch {}
  try { navigator.vibrate?.(70); } catch {}
}

function isBrowserNotifEnabled() {
  return (
    typeof window !== "undefined" &&
    "Notification" in window &&
    Notification.permission === "granted" &&
    localStorage.getItem("twin_browser_notifs") !== "off"
  );
}

function renderNotifPermBar() {
  const bar = document.getElementById("twin-notif-perm-bar");
  if (!bar) return;
  if (typeof window === "undefined" || !("Notification" in window)) {
    bar.style.display = "none";
    return;
  }
  bar.style.display = "flex";

  if (Notification.permission === "denied") {
    bar.innerHTML = `
      <span>Thông báo trình duyệt đang bị chặn</span>
      <span style="font-size:11.5px;color:var(--text-3);font-weight:600;">Cài đặt trình duyệt</span>
    `;
    return;
  }

  const enabled = isBrowserNotifEnabled();
  bar.innerHTML = `
    <span>${enabled ? "Đang bật nhận thông báo mới" : "Nhận thông báo tức thì trên thiết bị"}</span>
    <button type="button" id="twin-notif-perm-btn" class="twin-notif-perm-btn ${enabled ? "enabled" : ""}">
      ${enabled ? "Đang bật" : "Bật ngay"}
    </button>
  `;

  const btn = document.getElementById("twin-notif-perm-btn");
  if (!btn) return;
  btn.onclick = async (e) => {
    e.stopPropagation();
    if (Notification.permission === "granted") {
      const next = enabled ? "off" : "on";
      localStorage.setItem("twin_browser_notifs", next);
      renderNotifPermBar();
      showToast(next === "on" ? "Đã bật nhận thông báo!" : "Đã tạm tắt thông báo trình duyệt.");
      return;
    }
    try {
      const result = await Notification.requestPermission();
      if (result === "granted") {
        localStorage.setItem("twin_browser_notifs", "on");
        showToast("Đã bật nhận thông báo!");
      } else {
        showToast("Bạn chưa cấp quyền nhận thông báo trình duyệt.");
      }
    } catch {
      showToast("Trình duyệt không hỗ trợ bật thông báo.");
    }
    renderNotifPermBar();
  };
}

function showLiveNotificationPopup(n) {
  playNotifChime();
  const targetBtn = document.getElementById("twin-notif-btn");
  if (targetBtn) {
    targetBtn.classList.remove("twin-bell-ring");
    void targetBtn.offsetWidth;
    targetBtn.classList.add("twin-bell-ring");
  }

  let stack = document.getElementById("twin-notif-popup-stack");
  if (!stack) {
    stack = document.createElement("div");
    stack.id = "twin-notif-popup-stack";
    stack.className = "twin-notif-popup-stack";
    document.body.appendChild(stack);
  }

  const notifHref = resolveNotifLink(n);
  const card = document.createElement("div");
  card.className = "twin-notif-popup";
  card.innerHTML = `
    <a href="${escapeHtml(notifHref)}" class="twin-notif-popup-link">
      <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(n.fromAvatar || DEFAULT_AVATAR)}" alt="" />
      <div style="min-width:0;flex:1;">
        <div style="font-size:13.5px;line-height:1.35;"><strong>${escapeHtml(n.fromName || "Ai đó")}</strong>${renderAdminIconHtml(n.fromUid)} ${escapeHtml(n.text || "")}</div>
        <div class="twin-post-meta" style="font-size:11.5px;">${escapeHtml(formatTime(n.createdAt || n.createdAtMs || Date.now()))} · Nhấn để xem</div>
      </div>
    </a>
    <button type="button" class="twin-notif-popup-close" aria-label="Đóng thông báo">✕</button>
  `;

  const dismiss = () => {
    if (!card.isConnected) return;
    card.classList.add("closing");
    setTimeout(() => card.remove(), 200);
  };

  card.querySelector(".twin-notif-popup-close").onclick = (e) => {
    e.stopPropagation();
    dismiss();
  };
  card.querySelector(".twin-notif-popup-link").onclick = (e) => {
    if (e.metaKey || e.ctrlKey || e.shiftKey || e.altKey || e.button !== 0) return;
    dismiss();
    navigateToNotification(n, { event: e, anchorEl: e.currentTarget });
  };

  stack.prepend(card);
  while (stack.children.length > 3) {
    stack.lastElementChild?.remove();
  }
  setTimeout(dismiss, 5200);

  if (isBrowserNotifEnabled()) {
    try {
      const browserNotif = new Notification(`${n.fromName || "Twin"}`, {
        body: n.text || "Bạn có thông báo mới trên Twin",
        icon: n.fromAvatar || DEFAULT_AVATAR
      });
      browserNotif.onclick = () => {
        window.focus();
        navigateToNotification(n);
        browserNotif.close();
      };
    } catch {}
  }
}

function subscribeNotifications(uid) {
  if (!db) return;
  if (unsubNotifs) unsubNotifs();
  notifsInitialized = false;
  seenNotifIds.clear();
  const q = query(collection(db, "notifications"), where("toUid", "==", uid));
  unsubNotifs = onSnapshot(q, (snap) => {
    const items = [];
    snap.forEach((d) => items.push({ id: d.id, ...d.data() }));
    items.sort((a, b) => getNotifTimeMs(b) - getNotifTimeMs(a));

    latestNotifItems = items;

    // Tự động đánh dấu đã đọc tin nhắn từ người đang mở khung trò chuyện
    const autoReadPeers = new Set();
    if (activeChatPeerUid) autoReadPeers.add(activeChatPeerUid);
    openChats.forEach((_, peerUid) => autoReadPeers.add(peerUid));
    autoReadPeers.forEach((peerUid) => {
      const unreadForPeer = latestNotifItems.filter((n) => !n.read && isMessageNotif(n) && n.fromUid === peerUid);
      if (unreadForPeer.length) {
        markChatNotifsFromPeerRead(peerUid);
      }
    });

    if (!notifsInitialized) {
      items.forEach((n) => seenNotifIds.add(n.id));
      notifsInitialized = true;
    } else {
      const freshUnread = [];
      for (const n of items) {
        if (!seenNotifIds.has(n.id)) {
          seenNotifIds.add(n.id);
          if (!n.read && !(isMessageNotif(n) && autoReadPeers.has(n.fromUid))) {
            freshUnread.push(n);
          }
        }
      }
      freshUnread.slice(0, 2).forEach((n) => showLiveNotificationPopup(n));
    }

    updateAllBadges();
    renderNotifList();
  }, (err) => console.warn("Notifications:", err));
}

// ---- Gemini AI Assistant Modal (Server-Side /api/gemini/chat) ----
const geminiHistory = [];
let geminiBusy = false;

function formatGeminiMessageHtml(rawText = "") {
  const escaped = escapeHtml(rawText);
  const codeBlocks = [];
  let out = escaped.replace(/```(?:[a-zA-Z0-9_-]+)?\n([\s\S]*?)```/g, (_m, code) => {
    const idx = codeBlocks.length;
    codeBlocks.push(`<pre class="twin-gemini-pre"><code>${code.trim()}</code></pre>`);
    return `@@CODEBLOCK_${idx}@@`;
  });
  out = out.replace(/`([^`\n]+)`/g, '<code class="twin-gemini-code">$1</code>');
  out = out.replace(/\*\*([^*\n]+)\*\*/g, "<strong>$1</strong>");
  out = out.replace(/\n/g, "<br>");
  codeBlocks.forEach((html, idx) => {
    out = out.replace(`@@CODEBLOCK_${idx}@@`, html);
  });
  return out;
}


// ---- Help & Guide Modal (Cách sử dụng, Đăng bài HTML, Video kiểu TikTok) ----
const HTML_POST_TEMPLATES = [
  {
    title: "Thẻ thông báo nổi bật",
    desc: "Khung tiêu đề màu sắc kèm danh sách gạch đầu dòng gọn đẹp.",
    code: `<div style="padding:14px 16px;border-radius:12px;background:linear-gradient(135deg,#0095f6,#6366f1);color:#fff;">
  <h3 style="margin:0 0 6px;">📢 Thông báo mới</h3>
  <p style="margin:0;">Chào mừng mọi người đến với bài viết định dạng <b>HTML</b> trên Twin!</p>
</div>
<ul style="margin-top:10px;">
  <li>Hỗ trợ chữ <b>in đậm</b>, <i>in nghiêng</i>, <mark>đánh dấu</mark>.</li>
  <li>Tự động xem trước trực tiếp trước khi đăng.</li>
</ul>`
  },
  {
    title: "Bảng thông tin gọn gàng",
    desc: "Phù hợp đăng lịch trình, bảng giá hoặc danh sách công việc.",
    code: `<h3>📅 Lịch trình cuối tuần</h3>
<table>
  <thead>
    <tr><th>Thời gian</th><th>Hoạt động</th></tr>
  </thead>
  <tbody>
    <tr><td>07:00</td><td>Tập trung &amp; xuất phát</td></tr>
    <tr><td>12:00</td><td>Ăn trưa cùng nhóm</td></tr>
    <tr><td>16:30</td><td>Check-in ngắm hoàng hôn</td></tr>
  </tbody>
</table>`
  },
  {
    title: "Nhúng video YouTube",
    desc: "Thay VIDEO_ID bằng mã video YouTube bạn muốn nhúng.",
    code: `<h3>🎬 Video nổi bật</h3>
<p>Cùng xem đoạn video này nhé!</p>
<iframe src="https://www.youtube.com/embed/dQw4w9WgXcQ" allowfullscreen></iframe>`
  }
];

export function openHelpModal(initialTab = "guide") {
  let backdrop = document.getElementById("twin-help-modal");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "twin-help-modal";
    backdrop.className = "twin-modal-backdrop";
    document.body.appendChild(backdrop);
  }

  const canInsert = Boolean(document.getElementById("post-content") || document.getElementById("pfc-content"));

  backdrop.innerHTML = `
    <div class="twin-modal twin-settings-modal twin-help-modal" role="dialog" aria-modal="true" aria-labelledby="th-modal-title">
      <div class="twin-settings-head">
        <div style="display:flex;align-items:center;gap:9px;min-width:0;">
          <span class="twin-side-icon ios-blue" style="width:32px;height:32px;">${ICONS.help}</span>
          <h2 id="th-modal-title">Trợ giúp &amp; Hướng dẫn</h2>
        </div>
        <button type="button" id="th-close-btn" class="twin-icon-btn" style="width:34px;height:34px;" aria-label="Đóng">✕</button>
      </div>

      <div class="twin-settings-tabs-wrap">
        <div class="twin-settings-tabs" role="tablist">
          <button type="button" class="twin-settings-tab ${initialTab === "guide" ? "active" : ""}" data-htab="guide">Cách sử dụng</button>
          <button type="button" class="twin-settings-tab ${initialTab === "html" ? "active" : ""}" data-htab="html">Đăng bài HTML</button>
          <button type="button" class="twin-settings-tab ${initialTab === "tiktok" ? "active" : ""}" data-htab="tiktok">Video &amp; Mẹo hay</button>
        </div>
      </div>

      <div class="twin-settings-body">
        <!-- TAB 1: CÁCH SỬ DỤNG -->
        <div class="twin-settings-panel ${initialTab === "guide" ? "active" : ""}" data-hpanel="guide">
          <div class="twin-help-card">
            <h3>1. Đăng bài, Album ảnh &amp; Quyền xem</h3>
            <ul class="twin-help-list">
              <li>Nhấn vào khung <strong>"Bạn đang nghĩ gì thế?"</strong> ở Bảng tin, Trang cá nhân hoặc Nhóm để mở rộng trình soạn thảo.</li>
              <li>Chọn <strong>Ảnh / Album</strong> (tối đa 10 ảnh/bài) hoặc <strong>Video</strong> trực tiếp từ 2 icon nhanh bên phải.</li>
              <li>Chọn quyền xem: <strong>Công khai</strong>, <strong>Bạn bè</strong> hoặc <strong>Riêng tư</strong> và chọn <strong>Cảm xúc</strong> đi kèm.</li>
            </ul>
          </div>

          <div class="twin-help-card">
            <h3>2. Hashtag (#) &amp; Nhắc tên (@)</h3>
            <ul class="twin-help-list">
              <li>Gõ <code>#tukhoa</code> trong bài viết, bình luận hoặc tin nhắn — khi ấn vào sẽ tự động lọc tìm các bài chứa từ khóa đó.</li>
              <li>Gõ <code>@</code> để hiện danh sách gợi ý bạn bè, chọn nhanh để nhắc tên và mở thẳng trang cá nhân khi ấn vào.</li>
            </ul>
          </div>

          <div class="twin-help-card">
            <h3>3. Nhóm, Bạn bè &amp; Tin nhắn</h3>
            <ul class="twin-help-list">
              <li><strong>Nhóm:</strong> Hỗ trợ nhóm Công khai / Riêng tư và phân quyền đăng bài (Mọi thành viên hoặc Chỉ trưởng nhóm), có sẵn tab <strong>Album ảnh</strong> và <strong>Video</strong>.</li>
              <li><strong>Tin nhắn:</strong> Nhấn <strong>+ Nhóm chat</strong> để tạo nhóm trò chuyện nhiều người, nhấn biểu tượng <strong>Bảng màu</strong> để đổi nền riêng từng cuộc trò chuyện, nhấn biểu tượng <strong>Ảnh</strong> để mở Kho ảnh &amp; video, và nhấn biểu tượng <strong>Thùng rác</strong> trên tin nhắn của bạn để xóa.</li>
              <li><strong>Trợ lý AI Gemini:</strong> Mở ngay trong menu tài khoản để nhờ viết caption, tạo mã HTML hoặc hỏi đáp nhanh.</li>
            </ul>
          </div>
        </div>

        <!-- TAB 2: CÁCH ĐĂNG BÀI BẰNG MÃ HTML -->
        <div class="twin-settings-panel ${initialTab === "html" ? "active" : ""}" data-hpanel="html">
          <div class="twin-help-card">
            <h3>Tự động nhận diện mã HTML</h3>
            <p class="twin-help-desc">
              Bạn không cần bật công tắc riêng — chỉ cần dán hoặc gõ trực tiếp các thẻ HTML vào khung đăng bài (ở <strong>Bảng tin</strong>, <strong>Trang cá nhân</strong> hoặc <strong>Nhóm</strong>). Nút <strong>Xem trước HTML</strong> sẽ tự động xuất hiện để bạn kiểm tra bố cục trước khi đăng.
            </p>
            <div class="twin-help-tags">
              <code>&lt;h1&gt;–&lt;h6&gt;</code>
              <code>&lt;div&gt;</code>
              <code>&lt;p&gt;</code>
              <code>&lt;b&gt; / &lt;i&gt;</code>
              <code>&lt;ul&gt; / &lt;ol&gt;</code>
              <code>&lt;table&gt;</code>
              <code>&lt;blockquote&gt;</code>
              <code>&lt;a&gt;</code>
              <code>&lt;img&gt;</code>
              <code>&lt;iframe&gt;</code>
              <code>style="..."</code>
            </div>
            <p class="twin-help-desc" style="margin-top:8px;">
              <strong>Nhúng video / iframe an toàn:</strong> Hỗ trợ nguồn từ <em>YouTube, Vimeo, Facebook, TikTok, Google Drive, Spotify, SoundCloud</em>. Các thẻ nguy hiểm như <code>&lt;script&gt;</code> sẽ tự động được lọc bỏ để bảo vệ tài khoản.
            </p>
          </div>

          ${HTML_POST_TEMPLATES.map(
            (tpl, idx) => `
            <div class="twin-help-card">
              <div style="display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;margin-bottom:6px;">
                <div>
                  <h3 style="margin:0;">Mẫu ${idx + 1}: ${escapeHtml(tpl.title)}</h3>
                  <div class="twin-post-meta">${escapeHtml(tpl.desc)}</div>
                </div>
                <div style="display:flex;gap:6px;">
                  <button type="button" class="twin-btn twin-btn-secondary twin-btn-sm th-copy-tpl" data-idx="${idx}">Sao chép</button>
                  ${canInsert ? `<button type="button" class="twin-btn twin-btn-primary twin-btn-sm th-use-tpl" data-idx="${idx}">Dùng thử</button>` : ""}
                </div>
              </div>
              <pre class="twin-help-code"><code>${escapeHtml(tpl.code)}</code></pre>
            </div>`
          ).join("")}
        </div>

        <!-- TAB 3: VIDEO KIỂU TIKTOK & PHÍM TẮT -->
        <div class="twin-settings-panel ${initialTab === "tiktok" ? "active" : ""}" data-hpanel="tiktok">
          <div class="twin-help-card">
            <h3>Tính năng Video ngắn kiểu TikTok</h3>
            <ul class="twin-help-list">
              <li><strong>Chạm đúp (Double-tap):</strong> Nhấn 2 lần liên tiếp vào video để thả tim kèm hiệu ứng tim bay ngay tại vị trí chạm.</li>
              <li><strong>Nhấn giữ tua nhanh 2x:</strong> Nhấn và giữ lên màn hình video để phát nhanh <strong>2x</strong> (thả tay sẽ quay về tốc độ cũ), hoặc đổi cố định <code>1x / 1.5x / 2x</code> trên thanh góc trên.</li>
              <li><strong>Tự động cuộn (Auto-Scroll):</strong> Bật nút <strong>Tự chuyển</strong> trên thanh công cụ để tự động lướt sang video tiếp theo khi xem hết.</li>
              <li><strong>Chế độ xem sạch (Clean Mode):</strong> Nhấn biểu tượng con mắt để ẩn toàn bộ chữ và nút bấm, xem trọn khung hình video.</li>
              <li><strong>Thanh tua tiến trình:</strong> Kéo hoặc nhấn trực tiếp vào thanh mảnh ở sát đáy video để tua đến đoạn bất kỳ.</li>
            </ul>
          </div>

          <div class="twin-help-card">
            <h3>Phím tắt trên máy tính</h3>
            <div class="twin-help-shortcuts">
              <div><kbd>↑</kbd> / <kbd>↓</kbd><span>Chuyển video trước / tiếp theo</span></div>
              <div><kbd>Space</kbd><span>Phát / Tạm dừng video hoặc Tin</span></div>
              <div><kbd>M</kbd><span>Tắt / Bật âm thanh video</span></div>
              <div><kbd>L</kbd><span>Thả tim video đang xem</span></div>
              <div><kbd>←</kbd> / <kbd>→</kbd><span>Chuyển ảnh trong Album &amp; Tin</span></div>
              <div><kbd>Esc</kbd><span>Đóng cửa sổ đang mở</span></div>
            </div>
          </div>
        </div>
      </div>
    </div>
  `;

  backdrop.classList.add("open");
  backdrop.querySelector("#th-close-btn").onclick = () => backdrop.classList.remove("open");

  backdrop.querySelectorAll("[data-htab]").forEach((btn) => {
    btn.onclick = () => {
      const target = btn.dataset.htab;
      backdrop.querySelectorAll("[data-htab]").forEach((b) => b.classList.toggle("active", b === btn));
      backdrop.querySelectorAll("[data-hpanel]").forEach((p) => p.classList.toggle("active", p.dataset.hpanel === target));
    };
  });

  backdrop.querySelectorAll(".th-copy-tpl").forEach((btn) => {
    btn.onclick = async () => {
      const tpl = HTML_POST_TEMPLATES[Number(btn.dataset.idx)];
      if (!tpl) return;
      try {
        await navigator.clipboard.writeText(tpl.code);
        showToast("Đã sao chép mẫu HTML!");
      } catch {
        showToast("Không thể sao chép tự động.");
      }
    };
  });

  backdrop.querySelectorAll(".th-use-tpl").forEach((btn) => {
    btn.onclick = () => {
      const tpl = HTML_POST_TEMPLATES[Number(btn.dataset.idx)];
      const postBox = document.getElementById("post-content") || document.getElementById("pfc-content");
      const card = document.getElementById("twin-composer-card") || document.getElementById("pf-composer-card");
      if (!tpl || !postBox) return;
      if (card && !card.classList.contains("expanded")) {
        card.classList.add("expanded");
        postBox.rows = 4;
      }
      postBox.value = tpl.code;
      postBox.dispatchEvent(new Event("input", { bubbles: true }));
      backdrop.classList.remove("open");
      postBox.scrollIntoView({ behavior: "smooth", block: "center" });
      postBox.focus();
      showToast("Đã dán mẫu HTML vào khung đăng bài!");
    };
  });
}

export function openGeminiAssistantModal() {
  if (!requireMemberAction(currentUserData, "dùng Trợ lý AI Gemini")) return;
  let backdrop = document.getElementById("twin-gemini-modal");
  if (!backdrop) {
    backdrop = document.createElement("div");
    backdrop.id = "twin-gemini-modal";
    backdrop.className = "twin-modal-backdrop";
    backdrop.innerHTML = `
      <div class="twin-modal twin-gemini-modal" role="dialog" aria-modal="true" aria-labelledby="twin-gemini-title">
        <div class="twin-gemini-head">
          <div style="display:flex;align-items:center;gap:10px;min-width:0;">
            <span class="twin-gemini-orb">${ICONS.gemini}</span>
            <div style="min-width:0;">
              <h2 id="twin-gemini-title" style="font-size:18px !important;line-height:1.2;">AI Gemini</h2>
              <div class="twin-post-meta" style="font-size:12px;">Trợ lý thông minh trên Twin</div>
            </div>
          </div>
          <div style="display:flex;align-items:center;gap:6px;">
            <button type="button" id="twin-gemini-clear" class="twin-btn twin-btn-secondary twin-btn-sm" title="Cuộc trò chuyện mới">Mới</button>
            <button type="button" id="twin-gemini-close" class="twin-icon-btn" style="width:34px;height:34px;" aria-label="Đóng">✕</button>
          </div>
        </div>

        <div id="twin-gemini-messages" class="twin-gemini-messages"></div>

        <form id="twin-gemini-form" class="twin-gemini-form">
          <textarea id="twin-gemini-input" class="twin-input twin-gemini-input" rows="1" placeholder="Hỏi AI Gemini bất cứ điều gì..."></textarea>
          <button type="submit" id="twin-gemini-send" class="twin-btn twin-btn-primary twin-gemini-send" aria-label="Gửi cho Gemini">Gửi</button>
        </form>
      </div>
    `;
    document.body.appendChild(backdrop);

    const msgList = backdrop.querySelector("#twin-gemini-messages");
    const form = backdrop.querySelector("#twin-gemini-form");
    const input = backdrop.querySelector("#twin-gemini-input");
    const sendBtn = backdrop.querySelector("#twin-gemini-send");

    const quickPrompts = [
      "Viết caption đăng bài ngắn gọn, cuốn hút cho cuối tuần",
      "Tạo một bài đăng HTML đẹp giới thiệu bản thân trên Twin",
      "Gợi ý 5 câu hỏi thú vị để trò chuyện với bạn bè",
      "Tóm tắt 3 mẹo học tập tập trung hiệu quả"
    ];

    const renderMessages = () => {
      const canInsertToComposer = Boolean(document.getElementById("post-content"));
      if (!geminiHistory.length && !geminiBusy) {
        msgList.innerHTML = `
          <div class="twin-gemini-welcome">
            <div class="twin-gemini-orb lg">${ICONS.gemini}</div>
            <h3>Xin chào! Mình là AI Gemini</h3>
            <p class="twin-post-meta">Hỏi đáp, viết bài đăng, tạo mã HTML hoặc gợi ý ý tưởng ngay trên Twin.</p>
            <div class="twin-gemini-chips">
              ${quickPrompts.map((p) => `<button type="button" class="twin-gemini-chip" data-prompt="${escapeHtml(p)}">${escapeHtml(p)}</button>`).join("")}
            </div>
          </div>
        `;
        msgList.querySelectorAll(".twin-gemini-chip").forEach((chip) => {
          chip.onclick = () => {
            input.value = chip.dataset.prompt || "";
            form.requestSubmit();
          };
        });
        return;
      }

      msgList.innerHTML = geminiHistory
        .map(
          (item, idx) => `
          <div class="twin-gemini-msg ${item.role === "user" ? "user" : "model"}">
            <div class="twin-gemini-bubble">${formatGeminiMessageHtml(item.text)}</div>
            <div class="twin-gemini-meta">
              <span>${escapeHtml(formatTime(item.ts))}</span>
              ${
                item.role === "model"
                  ? `<div class="twin-gemini-actions">
                      <button type="button" class="twin-gemini-act" data-copy="${idx}">Sao chép</button>
                      ${canInsertToComposer ? `<button type="button" class="twin-gemini-act" data-insert="${idx}">Dán vào bài viết</button>` : ""}
                    </div>`
                  : ""
              }
            </div>
          </div>`
        )
        .join("");

      if (geminiBusy) {
        const typing = document.createElement("div");
        typing.className = "twin-gemini-msg model";
        typing.innerHTML = `<div class="twin-gemini-bubble twin-gemini-typing"><span></span><span></span><span></span></div>`;
        msgList.appendChild(typing);
      }

      msgList.querySelectorAll("[data-copy]").forEach((btn) => {
        btn.onclick = async () => {
          const item = geminiHistory[Number(btn.dataset.copy)];
          if (!item) return;
          try {
            await navigator.clipboard.writeText(item.text);
            showToast("Đã sao chép câu trả lời của Gemini!");
          } catch {
            showToast("Không thể sao chép tự động.");
          }
        };
      });

      msgList.querySelectorAll("[data-insert]").forEach((btn) => {
        btn.onclick = () => {
          const item = geminiHistory[Number(btn.dataset.insert)];
          const postBox = document.getElementById("post-content");
          const card = document.getElementById("twin-composer-card");
          if (!item || !postBox) return;
          if (card && !card.classList.contains("expanded")) {
            card.classList.add("expanded");
            postBox.rows = 3;
          }
          postBox.value = item.text;
          postBox.dispatchEvent(new Event("input", { bubbles: true }));
          backdrop.classList.remove("open");
          postBox.focus();
          showToast("Đã dán nội dung từ Gemini vào khung đăng bài!");
        };
      });

      msgList.scrollTop = msgList.scrollHeight;
    };

    backdrop._renderGemini = renderMessages;

    backdrop.querySelector("#twin-gemini-close").onclick = () => backdrop.classList.remove("open");
    backdrop.querySelector("#twin-gemini-clear").onclick = () => {
      if (geminiBusy) return;
      geminiHistory.length = 0;
      renderMessages();
      input.focus();
    };

    input.addEventListener("keydown", (e) => {
      if (e.key === "Enter" && !e.shiftKey) {
        e.preventDefault();
        form.requestSubmit();
      }
    });

    form.onsubmit = async (e) => {
      e.preventDefault();
      if (geminiBusy) return;
      const text = input.value.trim();
      if (!text) return;

      geminiHistory.push({ role: "user", text, ts: Date.now() });
      input.value = "";
      geminiBusy = true;
      sendBtn.disabled = true;
      renderMessages();

      try {
        const res = await fetch("/api/gemini/chat", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({
            messages: geminiHistory.map((m) => ({ role: m.role, text: m.text }))
          })
        });
        const data = await res.json().catch(() => ({}));
        if (!res.ok) {
          throw new Error(data.error || "Không thể nhận phản hồi từ AI Gemini.");
        }
        geminiHistory.push({
          role: "model",
          text: String(data.reply || "").trim() || "Mình chưa có câu trả lời cho yêu cầu này.",
          ts: Date.now()
        });
      } catch (err) {
        geminiHistory.push({
          role: "model",
          text: `⚠️ ${err?.message || "Đã có lỗi xảy ra khi gọi AI Gemini."}`,
          ts: Date.now()
        });
      } finally {
        geminiBusy = false;
        sendBtn.disabled = false;
        renderMessages();
        input.focus();
      }
    };
  }

  backdrop._renderGemini?.();
  backdrop.classList.add("open");
  setTimeout(() => backdrop.querySelector("#twin-gemini-input")?.focus(), 60);
}

export function openTwinChat(peer) {
  if (!requireMemberAction(currentUserData, "nhắn tin")) return;
  if (!peer || peer.uid === currentUserData.uid) return;
  if (
    peer.allowMessagesFrom === "friends" &&
    !isUserAdmin(currentUserData) &&
    !(currentUserData.friends || []).includes(peer.uid)
  ) {
    showToast("Người này chỉ nhận tin nhắn từ bạn bè.");
    return;
  }
  if (window.innerWidth <= 820) {
    window.location.href = `./messages.html?uid=${encodeURIComponent(peer.uid)}`;
    return;
  }
  let dock = document.getElementById("twin-chat-dock");
  if (!dock) {
    dock = document.createElement("div");
    dock.id = "twin-chat-dock";
    dock.className = "twin-chat-dock";
    document.body.appendChild(dock);
  }
  if (openChats.has(peer.uid)) {
    markChatNotifsFromPeerRead(peer.uid);
    return;
  }
  markChatNotifsFromPeerRead(peer.uid);

  const chatId = getChatId(currentUserData.uid, peer.uid);
  const peerPresence = getUserPresence(peer);
  const box = document.createElement("div");
  box.className = "twin-chat-box";
  box.innerHTML = `
    <div class="twin-chat-head">
      <a href="./profile.html?uid=${encodeURIComponent(peer.uid)}" style="display:flex;align-items:center;gap:8px;min-width:0;" title="Xem trang cá nhân">
        <span class="twin-presence-wrap">
          <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(peer.avatar || DEFAULT_AVATAR)}" alt="" />
          ${renderPresenceBadgeHtml(peer)}
        </span>
        <div style="min-width:0;">
          <div style="white-space:nowrap;overflow:hidden;text-overflow:ellipsis;display:inline-flex;align-items:center;gap:4px;max-width:100%;"><span>${escapeHtml(peer.name)}</span>${renderAdminIconHtml(peer)}</div>
          
        </div>
      </a>
      <div style="display:flex;align-items:center;gap:4px;">
        <button type="button" class="twin-icon-btn chat-delete-conv" style="width:28px;height:28px;" title="Xóa cuộc trò chuyện" aria-label="Xóa cuộc trò chuyện"><svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M4 6.5h16"/><path d="M18.5 6.5 17.6 19a2 2 0 0 1-2 1.8H8.4a2 2 0 0 1-2-1.8L5.5 6.5"/><path d="M9 6.5v-2a1 1 0 0 1 1-1h4a1 1 0 0 1 1 1v2"/></svg></button>
        <a href="./messages.html?uid=${encodeURIComponent(peer.uid)}" class="twin-icon-btn" style="width:28px;height:28px;font-size:13px;" title="Mở toàn màn hình">⤢</a>
        <button class="twin-icon-btn chat-close" style="width:28px;height:28px;font-size:14px;" title="Đóng">✕</button>
      </div>
    </div>
    <div class="twin-chat-messages"></div>
    <div class="twin-chat-pending" style="display:none;"></div>
    <div class="twin-chat-link-bar" style="display:none;">
      <input class="twin-input mc-link-url" type="url" placeholder="Dán liên kết (https://...)" />
      <input class="twin-input mc-link-title" type="text" maxlength="100" placeholder="Tiêu đề (tùy chọn)" />
      <div class="twin-chat-link-bar-actions">
        <button type="button" class="twin-btn twin-btn-secondary twin-btn-sm mc-link-cancel">Hủy</button>
        <button type="button" class="twin-btn twin-btn-primary twin-btn-sm mc-link-apply">Đính kèm</button>
      </div>
    </div>
    <form class="twin-chat-form twin-chat-form-rich">
      <div class="twin-chat-tools">
        <label class="twin-chat-tool-btn" title="Gửi ảnh" aria-label="Gửi ảnh">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="4"/><circle cx="8.5" cy="8.5" r="1.5"/><path d="m21 15-4.5-4.5a2 2 0 0 0-2.8 0L5 19"/></svg>
          <input class="mc-input-img" type="file" accept="image/*" hidden />
        </label>
        <label class="twin-chat-tool-btn" title="Gửi video" aria-label="Gửi video">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><rect x="2.5" y="5.5" width="14" height="13" rx="2.5"/><path d="m16.5 10 5-3v10l-5-3"/></svg>
          <input class="mc-input-vid" type="file" accept="video/*" hidden />
        </label>
        <label class="twin-chat-tool-btn" title="Gửi tệp đính kèm" aria-label="Gửi tệp đính kèm">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48"/></svg>
          <input class="mc-input-file" type="file" hidden />
        </label>
        <button type="button" class="twin-chat-tool-btn mc-btn-link" title="Gửi liên kết" aria-label="Gửi liên kết">
          <svg width="16" height="16" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round" stroke-linejoin="round"><path d="M10 13a5 5 0 0 0 7.54.54l3-3a5 5 0 0 0-7.07-7.07l-1.72 1.71"/><path d="M14 11a5 5 0 0 0-7.54-.54l-3 3a5 5 0 0 0 7.07 7.07l1.71-1.71"/></svg>
        </button>
      </div>
      <div class="twin-chat-input-row">
        <input class="twin-input mc-text-input" type="text" placeholder="Nhắn tin hoặc dán link..." style="padding:8px 12px;" />
        <button class="twin-btn twin-btn-primary twin-btn-sm mc-send-btn" type="submit">Gửi</button>
      </div>
    </form>
  `;
  dock.appendChild(box);

  const msgWrap = box.querySelector(".twin-chat-messages");
  const pendingEl = box.querySelector(".twin-chat-pending");
  const linkBar = box.querySelector(".twin-chat-link-bar");
  const linkUrlInput = box.querySelector(".mc-link-url");
  const linkTitleInput = box.querySelector(".mc-link-title");
  const textInput = box.querySelector(".mc-text-input");
  const sendBtn = box.querySelector(".mc-send-btn");
  const imgIn = box.querySelector(".mc-input-img");
  const vidIn = box.querySelector(".mc-input-vid");
  const fileIn = box.querySelector(".mc-input-file");

  let pendingFile = null;
  let pendingLink = null;
  let sending = false;

  const renderPending = () => {
    if (!pendingFile && !pendingLink) {
      pendingEl.style.display = "none";
      pendingEl.innerHTML = "";
      return;
    }
    pendingEl.style.display = "flex";
    if (pendingFile) {
      const label = pendingFile.type?.startsWith("image/") ? "Ảnh" : pendingFile.type?.startsWith("video/") ? "Video" : "Tệp";
      pendingEl.innerHTML = `
        <span class="twin-chat-pending-info"><strong>${label}:</strong> ${escapeHtml(pendingFile.name)} (${escapeHtml(formatFileSize(pendingFile.size))})</span>
        <button type="button" class="twin-chat-pending-clear" aria-label="Bỏ đính kèm">✕</button>
      `;
    } else if (pendingLink) {
      pendingEl.innerHTML = `
        <span class="twin-chat-pending-info"><strong>Link:</strong> ${escapeHtml(pendingLink.title || pendingLink.url)}</span>
        <button type="button" class="twin-chat-pending-clear" aria-label="Bỏ liên kết">✕</button>
      `;
    }
    pendingEl.querySelector(".twin-chat-pending-clear").onclick = () => {
      pendingFile = null;
      pendingLink = null;
      imgIn.value = "";
      vidIn.value = "";
      fileIn.value = "";
      renderPending();
    };
  };

  const stageFile = (f) => {
    if (!f) return;
    pendingFile = f;
    pendingLink = null;
    linkBar.style.display = "none";
    renderPending();
    textInput.focus();
  };

  imgIn.onchange = () => stageFile(imgIn.files[0]);
  vidIn.onchange = () => stageFile(vidIn.files[0]);
  fileIn.onchange = () => stageFile(fileIn.files[0]);

  box.querySelector(".mc-btn-link").onclick = () => {
    const opening = linkBar.style.display === "none";
    linkBar.style.display = opening ? "flex" : "none";
    if (opening) {
      linkUrlInput.value = pendingLink?.url || "";
      linkTitleInput.value = pendingLink?.title || "";
      linkUrlInput.focus();
    }
  };
  box.querySelector(".mc-link-cancel").onclick = () => {
    linkBar.style.display = "none";
  };
  box.querySelector(".mc-link-apply").onclick = () => {
    const safeUrl = normalizeSafeHttpUrl(linkUrlInput.value);
    if (!safeUrl) return showToast("Vui lòng nhập đường dẫn hợp lệ (ví dụ: https://...).");
    pendingLink = { url: safeUrl, title: linkTitleInput.value.trim().slice(0, 100) };
    pendingFile = null;
    imgIn.value = "";
    vidIn.value = "";
    fileIn.value = "";
    linkBar.style.display = "none";
    renderPending();
    textInput.focus();
  };

  const getMiniChatClearedAt = () => {
    const key = `twin_cleared_chats_v1_${currentUserData.uid}`;
    let localCleared = 0;
    try {
      const m = JSON.parse(localStorage.getItem(key) || "{}") || {};
      localCleared = Number(m[chatId]?.clearedAt) || 0;
    } catch {}
    const remoteCleared = Number(currentUserData?.clearedChats?.[chatId]?.clearedAt) || 0;
    return Math.max(localCleared, remoteCleared);
  };

  box.querySelector(".chat-delete-conv").onclick = async () => {
    const ok = await twinConfirm({
      title: "Xóa cuộc trò chuyện",
      message: `Bạn có chắc muốn xóa cuộc trò chuyện với ${peer.name}? Toàn bộ lịch sử tin nhắn cũ sẽ bị xóa khỏi danh sách của bạn.`,
      confirmText: "Xóa"
    });
    if (!ok) return;
    const entry = { clearedAt: Date.now(), hidden: true };
    const key = `twin_cleared_chats_v1_${currentUserData.uid}`;
    try {
      const map = JSON.parse(localStorage.getItem(key) || "{}") || {};
      map[chatId] = entry;
      localStorage.setItem(key, JSON.stringify(map));
    } catch {}
    if (!currentUserData.clearedChats || typeof currentUserData.clearedChats !== "object") {
      currentUserData.clearedChats = {};
    }
    currentUserData.clearedChats[chatId] = entry;
    updateDoc(doc(db, "users", currentUserData.uid), { [`clearedChats.${chatId}`]: entry }).catch(() => {});
    unsub();
    box.remove();
    openChats.delete(peer.uid);
    showToast("Đã xóa cuộc trò chuyện.");
  };

  const q = query(collection(db, "messages", chatId, "items"), orderBy("createdAt", "asc"));
  const unsub = onSnapshot(q, (snap) => {
    msgWrap.innerHTML = "";
    const clearedAt = getMiniChatClearedAt();
    snap.forEach((d) => {
      const m = d.data();
      const msgMs = m.createdAt ? toMillis(m.createdAt) : Date.now();
      if (clearedAt > 0 && msgMs <= clearedAt) return;
      const isMine = m.senderUid === currentUserData.uid;
      const canDel = isMine || isUserAdmin(currentUserData);
      msgWrap.appendChild(
        createChatMessageElement(m, isMine, {
          canDelete: canDel,
          currentUser: currentUserData,
          onReact: (reactionKey) =>
            toggleChatMessageReaction({
              chatId,
              msgId: d.id,
              currentReactions: m.reactions,
              reactionKey,
              currentUser: currentUserData
            }),
          onDelete: async (btnEl) => {
            const ok = await twinConfirm({
              title: "Xóa tin nhắn",
              message: "Bạn có chắc muốn xóa tin nhắn này?",
              confirmText: "Xóa"
            });
            if (!ok) return;
            if (btnEl) btnEl.disabled = true;
            try {
              await deleteDoc(doc(db, "messages", chatId, "items", d.id));
              showToast("Đã xóa tin nhắn.");
            } catch (err) {
              if (btnEl) btnEl.disabled = false;
              showToast(friendlyError(err));
            }
          }
        })
      );
    });
    msgWrap.scrollTop = msgWrap.scrollHeight;
  }, (err) => {
    console.warn("Chat:", err);
    msgWrap.textContent = friendlyError(err);
  });

  box.querySelector(".twin-chat-form").onsubmit = async (e) => {
    e.preventDefault();
    if (sending) return;
    const text = textInput.value.trim();
    if (!text && !pendingFile && !pendingLink) return;
    sending = true;
    sendBtn.disabled = true;
    const fileToSend = pendingFile;
    const linkToSend = pendingLink;
    try {
      const payload = {
        senderUid: currentUserData.uid,
        text,
        createdAt: serverTimestamp()
      };
      let notifText = text ? `đã nhắn: "${text.slice(0, 45)}"` : "đã gửi một tin nhắn";
      if (fileToSend) {
        sendBtn.textContent = "0%";
        const uploaded = await uploadChatAttachmentToCloudinary(fileToSend, (pct) => {
          sendBtn.textContent = `${pct}%`;
        });
        if (uploaded.kind === "image") {
          payload.imageUrl = uploaded.url;
          payload.fileName = uploaded.name;
          notifText = text ? `đã gửi ảnh: "${text.slice(0, 40)}"` : "đã gửi một hình ảnh";
        } else if (uploaded.kind === "video") {
          payload.videoUrl = uploaded.url;
          payload.videoPoster = uploaded.poster || "";
          payload.fileName = uploaded.name;
          notifText = text ? `đã gửi video: "${text.slice(0, 40)}"` : "đã gửi một video";
        } else {
          payload.fileUrl = uploaded.url;
          payload.fileName = uploaded.name;
          payload.fileSize = uploaded.size;
          payload.fileMime = uploaded.mime;
          notifText = `đã gửi tệp: ${uploaded.name}`;
        }
      } else if (linkToSend) {
        payload.linkUrl = linkToSend.url;
        if (linkToSend.title) payload.linkTitle = linkToSend.title;
        notifText = `đã gửi liên kết: ${(linkToSend.title || linkToSend.url).slice(0, 45)}`;
      }
      await addDoc(collection(db, "messages", chatId, "items"), payload);
      textInput.value = "";
      pendingFile = null;
      pendingLink = null;
      imgIn.value = "";
      vidIn.value = "";
      fileIn.value = "";
      renderPending();
      pushNotification(peer.uid, {
        fromUid: currentUserData.uid,
        fromName: currentUserData.name,
        fromAvatar: currentUserData.avatar || DEFAULT_AVATAR,
        type: "message",
        text: notifText,
        link: `./messages.html?uid=${encodeURIComponent(currentUserData.uid)}`
      }).catch((err) => console.warn("Mini chat notification:", err));
    } catch (err) {
      console.error(err);
      showToast(friendlyError(err));
    } finally {
      sending = false;
      sendBtn.disabled = false;
      sendBtn.textContent = "Gửi";
    }
  };

  box.querySelector(".chat-close").onclick = () => {
    unsub();
    openChats.delete(peer.uid);
    box.remove();
  };

  openChats.set(peer.uid, { box, unsub });
}

let presenceTimer = null;
let presenceUid = null;
let presenceListenersBound = false;
let lastPresencePingAt = 0;

function writePresence(uid, isOnline) {
  if (!db || !uid) return Promise.resolve();
  lastPresencePingAt = Date.now();
  return updateDoc(doc(db, "users", uid), {
    isOnline: Boolean(isOnline),
    lastActiveAt: Date.now(),
    lastActiveServerAt: serverTimestamp()
  }).catch(() => {});
}

async function stopPresenceHeartbeat(markOffline = false) {
  if (presenceTimer) {
    clearInterval(presenceTimer);
    presenceTimer = null;
  }
  const uidToMark = presenceUid;
  presenceUid = null;
  if (markOffline && uidToMark) {
    await Promise.race([
      writePresence(uidToMark, false),
      new Promise((resolve) => setTimeout(resolve, 1500))
    ]);
  }
}

function startPresenceHeartbeat(uid) {
  if (!db || !uid) return;
  if (presenceUid === uid && presenceTimer) return;
  stopPresenceHeartbeat(false);
  presenceUid = uid;
  writePresence(uid, true);

  presenceTimer = setInterval(() => {
    if (presenceUid) {
      writePresence(presenceUid, true);
    }
  }, 30 * 1000);

  if (!presenceListenersBound) {
    presenceListenersBound = true;
    const pingIfStale = () => {
      if (!presenceUid) return;
      if (Date.now() - lastPresencePingAt >= 10 * 1000) {
        writePresence(presenceUid, true);
      }
    };
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") pingIfStale();
    });
    window.addEventListener("focus", pingIfStale);
    window.addEventListener("online", () => {
      if (presenceUid) writePresence(presenceUid, true);
    });
  }
}


let mentionAcBound = false;
function initMentionAutocomplete() {
  if (mentionAcBound) return;
  mentionAcBound = true;

  let menu = null;
  let activeEl = null;
  let activeRange = null;

  const closeMenu = () => {
    if (menu) menu.classList.remove("open");
    activeEl = null;
    activeRange = null;
  };

  const ensureMenu = () => {
    if (menu) return menu;
    menu = document.createElement("div");
    menu.id = "twin-mention-menu";
    menu.className = "twin-mention-menu";
    document.body.appendChild(menu);
    return menu;
  };

  const handleInput = (e) => {
    const el = e.target;
    if (!el || (el.tagName !== "TEXTAREA" && !(el.tagName === "INPUT" && el.type === "text"))) return;
    if (el.id === "twin-global-search") return;

    const val = el.value || "";
    const pos = el.selectionStart ?? val.length;
    const before = val.slice(0, pos);
    const m = before.match(/(?:^|\s)@([\p{L}\p{N}_.-]{0,24})$/u);
    if (!m) {
      closeMenu();
      return;
    }

    const q = m[1].toLowerCase();
    const users = getDirectoryUsers().filter((u) => {
      if (!u || !u.name) return false;
      if (!q) return true;
      const n = String(u.name).toLowerCase();
      return n.includes(q) || n.replace(/\s+/g, "").includes(q);
    }).slice(0, 6);

    if (!users.length) {
      closeMenu();
      return;
    }

    const box = ensureMenu();
    activeEl = el;
    activeRange = { start: pos - m[1].length - 1, end: pos };

    box.innerHTML = users
      .map(
        (u) => `
      <button type="button" class="twin-mention-opt" data-name="${escapeHtml(String(u.name).replace(/\s+/g, ""))}">
        <img class="twin-avatar twin-avatar-sm" src="${escapeHtml(u.avatar || DEFAULT_AVATAR)}" alt="" />
        <span class="twin-mention-opt-name">${escapeHtml(u.name)}</span>
      </button>`
      )
      .join("");

    const rect = el.getBoundingClientRect();
    box.style.left = `${Math.max(8, Math.min(rect.left, window.innerWidth - 250))}px`;
    const spaceBelow = window.innerHeight - rect.bottom;
    if (spaceBelow < 180 && rect.top > 180) {
      box.style.top = `${Math.max(8, rect.top - Math.min(220, users.length * 44 + 12))}px`;
    } else {
      box.style.top = `${Math.min(window.innerHeight - 160, rect.bottom + 6)}px`;
    }
    box.classList.add("open");

    box.querySelectorAll(".twin-mention-opt").forEach((btn) => {
      btn.onmousedown = (ev) => {
        ev.preventDefault();
        if (!activeEl || !activeRange) return;
        const tag = `@${btn.dataset.name} `;
        const cur = activeEl.value || "";
        activeEl.value = cur.slice(0, activeRange.start) + tag + cur.slice(activeRange.end);
        const nextPos = activeRange.start + tag.length;
        activeEl.focus();
        try { activeEl.setSelectionRange(nextPos, nextPos); } catch {}
        activeEl.dispatchEvent(new Event("input", { bubbles: true }));
        closeMenu();
      };
    });
  };

  document.addEventListener("input", handleInput, true);
  document.addEventListener("click", (e) => {
    if (menu && !menu.contains(e.target) && e.target !== activeEl) closeMenu();
  });
  document.addEventListener("keydown", (e) => {
    if (e.key === "Escape") closeMenu();
  });
}

export function initTwinPage({ requireAuth = true, chrome = true, ensureProfile = true, onReady = null } = {}) {
  applySavedTheme();
  initHtmlLinkPrefetch();
  initMentionAutocomplete();
  if (chrome) {
    renderAppChrome();
    const cachedMe = readCachedMe();
    if (cachedMe) renderLoggedInHeaderRight(cachedMe);
  }

  if (!isFirebaseConfigured()) {
    if (onReady) onReady(null);
    return;
  }

  onAuthStateChanged(auth, async (fbUser) => {
    const enterGuestMode = (guestUid = "") => {
      stopPresenceHeartbeat(false);
      if (unsubUser) { unsubUser(); unsubUser = null; }
      if (unsubNotifs) { unsubNotifs(); unsubNotifs = null; }
      const guestProfile = createGuestProfile(guestUid);
      currentUserData = guestProfile;
      writeCachedMe(null);
      if (chrome) {
        renderLoggedInHeaderRight(guestProfile);
        subscribeGlobalSearchDirectory();
        subscribeSiteSettings();
      }
      if (onReady) onReady(guestProfile);
    };

    if (!fbUser) {
      if (isGuestSessionActive()) {
        if (!ensureProfile) {
          if (onReady) onReady(createGuestProfile("guest_local"));
          return;
        }
        enterGuestMode("guest_local");
        return;
      }
      stopPresenceHeartbeat(false);
      currentUserData = null;
      writeCachedMe(null);
      renderGuestBanner(false);
      if (unsubUser) { unsubUser(); unsubUser = null; }
      if (unsubNotifs) { unsubNotifs(); unsubNotifs = null; }
      if (unsubSiteSettings) { unsubSiteSettings(); unsubSiteSettings = null; }
      if (requireAuth) {
        window.location.href = "./login.html";
        return;
      }
      if (onReady) onReady(null);
      return;
    }

    if (fbUser.isAnonymous) {
      if (!ensureProfile) {
        if (onReady) onReady(createGuestProfile(fbUser.uid));
        return;
      }
      enterGuestMode(fbUser.uid);
      return;
    }

    clearGuestSessionFlag();

    if (!ensureProfile) {
      if (onReady) onReady({ uid: fbUser.uid });
      return;
    }

    let profile;
    try {
      profile = await ensureUserDoc(fbUser);
    } catch (err) {
      console.error(err);
      showToast(friendlyError(err));
      if (onReady) onReady(null);
      return;
    }
    currentUserData = profile;
    writeCachedMe(profile);
    startPresenceHeartbeat(fbUser.uid);
    if (profile.preferences && !localStorage.getItem("twin_web_prefs_v2")) {
      saveWebPrefs(profile.preferences, { syncCloud: false });
    }
    if (chrome) {
      renderLoggedInHeaderRight(profile);
      subscribeNotifications(fbUser.uid);
      subscribeGlobalSearchDirectory();
      subscribeSiteSettings();
    }

    if (unsubUser) unsubUser();
    let prevIsAdmin = isUserAdmin(profile);
    unsubUser = onSnapshot(doc(db, "users", fbUser.uid), (snap) => {
      if (!snap.exists()) return;
      const snapData = snap.data();
      calibrateServerClockFromDoc(snapData, Boolean(snap.metadata?.hasPendingWrites));
      Object.assign(profile, snapData);
      currentUserData = profile;
      writeCachedMe(profile);
      registerAdminUser(profile);
      const nowIsAdmin = isUserAdmin(profile);
      if (chrome) {
        if (nowIsAdmin !== prevIsAdmin) {
          prevIsAdmin = nowIsAdmin;
          renderLoggedInHeaderRight(profile);
          updateAllBadges();
          renderNotifList();
        } else {
          document.querySelectorAll("#twin-account-btn img, #twin-account-dropdown img").forEach((img) => {
            const next = profile.avatar || DEFAULT_AVATAR;
            if (img.getAttribute("src") !== next) img.src = next;
          });
          const nameEl = document.getElementById("twin-account-name");
          if (nameEl && nameEl.textContent !== profile.name) nameEl.textContent = profile.name;
        }
      }
    }, (err) => console.warn("User doc:", err));

    if (onReady) onReady(profile);
  });
}
