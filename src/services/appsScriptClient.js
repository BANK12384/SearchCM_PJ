import { cleanSocialUrl } from '../utils/urlCleaner.js';

const STORAGE_KEYS = {
  GAS_URL: 'commenttrack_gas_url',
  WATCHLIST: 'commenttrack_local_watchlist',
  COMMENTS: 'commenttrack_local_comments',
};

export function getEnvAppsScriptUrl() {
  return (import.meta.env?.VITE_APPS_SCRIPT_URL || '').trim();
}

export function getConfiguredAppsScriptUrl() {
  try {
    const saved = localStorage.getItem(STORAGE_KEYS.GAS_URL);
    if (saved !== null && saved.trim()) {
      return saved.trim();
    }
  } catch {
    // ignore storage errors
  }
  return getEnvAppsScriptUrl();
}

export function setConfiguredAppsScriptUrl(url) {
  const cleaned = String(url || '').trim();
  try {
    if (!cleaned) {
      localStorage.removeItem(STORAGE_KEYS.GAS_URL);
    } else {
      localStorage.setItem(STORAGE_KEYS.GAS_URL, cleaned);
    }
  } catch {
    // ignore
  }
  return cleaned;
}

function readLocalJson(key, fallback = []) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function writeLocalJson(key, value) {
  try {
    localStorage.setItem(key, JSON.stringify(value));
  } catch {
    // ignore
  }
}

async function gasGet(action, params = {}) {
  const baseUrl = getConfiguredAppsScriptUrl();
  if (!baseUrl) return null;

  const url = new URL(baseUrl);
  url.searchParams.set('action', action);
  for (const [k, v] of Object.entries(params)) {
    if (v !== undefined && v !== null && v !== '') {
      url.searchParams.set(k, String(v));
    }
  }

  const res = await fetch(url.toString(), {
    method: 'GET',
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} จาก Google Apps Script`);
  }
  return res.json();
}

async function gasPost(payload) {
  const baseUrl = getConfiguredAppsScriptUrl();
  if (!baseUrl) return null;

  // Use text/plain;charset=utf-8 to avoid CORS preflight with Google Apps Script
  const res = await fetch(baseUrl, {
    method: 'POST',
    headers: { 'Content-Type': 'text/plain;charset=utf-8' },
    body: JSON.stringify(payload),
    redirect: 'follow',
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} จาก Google Apps Script`);
  }
  return res.json();
}

export async function pingAppsScript(overrideUrl) {
  const targetUrl = String(overrideUrl ?? getConfiguredAppsScriptUrl()).trim();
  if (!targetUrl) {
    return { ok: false, error: 'ยังไม่ได้ตั้งค่า Apps Script Web App URL' };
  }
  const url = new URL(targetUrl);
  url.searchParams.set('action', 'ping');
  const res = await fetch(url.toString(), { method: 'GET', redirect: 'follow' });
  if (!res.ok) {
    return { ok: false, error: `HTTP ${res.status}` };
  }
  return res.json();
}

export async function saveCommentsToBackend(comments) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasPost({ action: 'saveComments', comments });
    if (!data?.ok) throw new Error(data?.error || 'บันทึกไม่สำเร็จ');
    return { ...data, mode: 'cloud' };
  }

  // Local fallback
  const existing = readLocalJson(STORAGE_KEYS.COMMENTS, []);
  const seen = new Set(existing.map((item) => item.dedupeKey));
  let savedCount = 0;
  const now = new Date().toISOString();
  const next = [...existing];

  for (const c of comments) {
    if (!seen.has(c.dedupeKey)) {
      seen.add(c.dedupeKey);
      next.unshift({ ...c, scannedAt: now });
      savedCount += 1;
    }
  }
  writeLocalJson(STORAGE_KEYS.COMMENTS, next.slice(0, 1000));
  return { ok: true, savedCount, totalSubmitted: comments.length, mode: 'local' };
}

export async function fetchWatchlist() {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasGet('getWatchlist');
    if (!data?.ok) throw new Error(data?.error || 'โหลด Watchlist ไม่สำเร็จ');
    return { items: data.items || [], mode: 'cloud' };
  }

  const items = readLocalJson(STORAGE_KEYS.WATCHLIST, []);
  return { items, mode: 'local' };
}

export async function addWatchlistItem(payload) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasPost({ action: 'addWatchlist', ...payload });
    if (!data?.ok) throw new Error(data?.error || 'เพิ่ม Watchlist ไม่สำเร็จ');
    return { ...data, mode: 'cloud' };
  }

  const cleaned = cleanSocialUrl(payload.url || '');
  if (!cleaned.valid) {
    throw new Error(cleaned.error || 'URL ไม่ถูกต้อง');
  }

  const items = readLocalJson(STORAGE_KEYS.WATCHLIST, []);
  const now = new Date().toISOString();
  const existingIdx = items.findIndex((x) => x.url === cleaned.cleanedUrl);

  if (existingIdx >= 0) {
    const updatedItem = {
      ...items[existingIdx],
      title: payload.title || items[existingIdx].title || '',
      keywords: String(payload.keywords || '').trim(),
      notifyEmail: String(payload.notifyEmail || '').trim(),
      intervalMinutes: Number(payload.intervalMinutes) || 15,
      isActive: true,
    };
    items[existingIdx] = updatedItem;
    writeLocalJson(STORAGE_KEYS.WATCHLIST, items);
    return { ok: true, updated: true, item: updatedItem, mode: 'local' };
  }

  const newItem = {
    id: `local_${Date.now().toString(36)}`,
    createdAt: now,
    url: cleaned.cleanedUrl,
    platform: cleaned.platform,
    title: payload.title || '',
    keywords: String(payload.keywords || '').trim(),
    notifyEmail: String(payload.notifyEmail || '').trim(),
    intervalMinutes: Number(payload.intervalMinutes) || 15,
    isActive: true,
    lastCheckedAt: null,
    lastStatus: 'pending',
    lastMessage: 'บันทึกในโหมด Local (ตั้งค่า Apps Script เพื่อเช็ค 24 ชม. จริง)',
    seenCount: 0,
  };
  items.unshift(newItem);
  writeLocalJson(STORAGE_KEYS.WATCHLIST, items);
  return { ok: true, updated: false, item: newItem, mode: 'local' };
}

export async function toggleWatchlistItem(id, isActive) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasPost({ action: 'toggleWatchlist', id, isActive });
    if (!data?.ok) throw new Error(data?.error || 'อัปเดตสถานะไม่สำเร็จ');
    return { ...data, mode: 'cloud' };
  }

  const items = readLocalJson(STORAGE_KEYS.WATCHLIST, []);
  const next = items.map((item) =>
    item.id === id ? { ...item, isActive: isActive !== undefined ? isActive : !item.isActive } : item
  );
  writeLocalJson(STORAGE_KEYS.WATCHLIST, next);
  return { ok: true, id, mode: 'local' };
}

export async function deleteWatchlistItem(id) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasPost({ action: 'deleteWatchlist', id });
    if (!data?.ok) throw new Error(data?.error || 'ลบรายการไม่สำเร็จ');
    return { ...data, mode: 'cloud' };
  }

  const items = readLocalJson(STORAGE_KEYS.WATCHLIST, []);
  const next = items.filter((item) => item.id !== id);
  writeLocalJson(STORAGE_KEYS.WATCHLIST, next);
  return { ok: true, id, mode: 'local' };
}

export async function runCronNow({ force = true, linkId = null } = {}) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    const data = await gasPost({ action: 'runCron', force, linkId });
    if (!data?.ok) throw new Error(data?.error || 'สั่งรัน Cron ไม่สำเร็จ');
    return { ...data, mode: 'cloud' };
  }

  // Local simulation updates lastCheckedAt
  const items = readLocalJson(STORAGE_KEYS.WATCHLIST, []);
  const now = new Date().toISOString();
  let checkedCount = 0;
  const next = items.map((item) => {
    if (!item.isActive && !linkId) return item;
    if (linkId && item.id !== linkId) return item;
    checkedCount += 1;
    return {
      ...item,
      lastCheckedAt: now,
      lastStatus: 'local_only',
      lastMessage: 'ตรวจสอบจำลองในโหมด Local (เชื่อม Apps Script เพื่อส่งอีเมล 24 ชม.)',
    };
  });
  writeLocalJson(STORAGE_KEYS.WATCHLIST, next);
  return {
    ok: true,
    mode: 'local',
    summary: {
      checkedAt: now,
      checkedCount,
      newCommentsFound: 0,
      emailsSent: 0,
      details: [],
    },
  };
}

export async function scanUrlViaAppsScript(url) {
  const gasUrl = getConfiguredAppsScriptUrl();
  if (!gasUrl) return null;
  return gasPost({ action: 'scanUrl', url });
}
