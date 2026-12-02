import { cleanSocialUrl } from '../utils/urlCleaner.js';
import { parseRawWebTextToComments, hashCommentKey, classifyIntent } from '../utils/commentParser.js';
import { scanUrlViaAppsScript, getConfiguredAppsScriptUrl } from './appsScriptClient.js';

async function fetchWithTimeout(url, options = {}, timeoutMs = 15000) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    return await fetch(url, { ...options, signal: controller.signal });
  } finally {
    clearTimeout(timer);
  }
}

/**
 * Layer 1: Public oEmbed metadata (title, author, thumbnail)
 */
async function fetchPublicOembed(cleanedUrl, platform) {
  try {
    const endpoint =
      platform === 'youtube'
        ? `https://www.youtube.com/oembed?url=${encodeURIComponent(cleanedUrl)}&format=json`
        : `https://noembed.com/embed?url=${encodeURIComponent(cleanedUrl)}`;

    const res = await fetchWithTimeout(endpoint, {}, 7000);
    if (!res.ok) return null;
    const data = await res.json();
    if (data?.error) return null;
    return {
      title: data.title || '',
      authorName: data.author_name || '',
      thumbnailUrl: data.thumbnail_url || '',
    };
  } catch {
    return null;
  }
}

/**
 * Layer 2A: Local Node/Vite /api/scan middleware (available during `npm run dev` or `npm run preview`)
 */
async function scanViaLocalNodeApi(cleanedUrl) {
  try {
    const base = (import.meta.env?.BASE_URL || '/').replace(/\/?$/, '/');
    const res = await fetchWithTimeout(
      `${base}api/scan`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ url: cleanedUrl }),
      },
      22000
    );
    if (!res.ok) return null;
    const contentType = res.headers.get('content-type') || '';
    if (!contentType.includes('application/json')) return null;
    const data = await res.json();
    if (data && data.handled === true) {
      return data;
    }
    return null;
  } catch {
    return null;
  }
}

/**
 * Layer 2C: Static browser fallback for YouTube comments via CORS-enabled Piped instances
 */
async function fetchYouTubeCommentsViaPiped(videoId, cleanedUrl, postTitle) {
  const pipedBases = [
    'https://pipedapi.kavin.rocks',
    'https://api.piped.private.coffee',
  ];

  for (const base of pipedBases) {
    try {
      const res = await fetchWithTimeout(`${base}/comments/${encodeURIComponent(videoId)}`, {}, 8000);
      if (!res.ok) continue;
      const data = await res.json();
      if (data?.disabled) {
        return {
          status: 'comments_disabled',
          comments: [],
          message: 'คลิปนี้ปิดการแสดงความคิดเห็น (Comments turned off)',
        };
      }
      const rawList = Array.isArray(data?.comments) ? data.comments : [];
      const seen = new Set();
      const normalized = [];
      for (const item of rawList) {
        const author = String(item.author || '').trim();
        const text = String(item.commentText || '').trim();
        if (!author || !text) continue;
        const dedupeKey = hashCommentKey(author, text, cleanedUrl);
        if (!seen.has(dedupeKey)) {
          seen.add(dedupeKey);
          normalized.push({
            id: dedupeKey,
            dedupeKey,
            author,
            text,
            intent: classifyIntent(text),
            publishedAt: item.commentedTime || '',
            platform: 'youtube',
            sourceUrl: cleanedUrl,
            postTitle: postTitle || cleanedUrl,
          });
        }
      }
      if (normalized.length > 0) {
        return {
          status: 'ok',
          comments: normalized,
          message: `ดึงคอมเมนต์ YouTube สำเร็จ ${normalized.length} รายการ`,
        };
      }
    } catch {
      // Try next Piped endpoint
    }
  }

  return null;
}

/**
 * Layer 3: Web Page Reader via r.jina.ai (never used for YouTube)
 */
async function fetchViaJinaReader(cleanedUrl) {
  const readerUrl = `https://r.jina.ai/${cleanedUrl}`;
  const res = await fetchWithTimeout(
    readerUrl,
    {
      headers: { Accept: 'text/plain' },
    },
    18000
  );
  const text = await res.text();
  return { ok: res.ok, status: res.status, text };
}

function detectLoginWall(rawText, parsedCount) {
  if (parsedCount > 0) return false;
  const sample = String(rawText || '').slice(0, 4000);
  return /(log\s*in\s*(to|or)|sign\s*up|create\s+new\s+account|เข้าสู่ระบบหรือสมัครใช้งาน|เข้าสู่ระบบ\s*facebook|ดูเพิ่มเติมบน\s*facebook|checkpoint|verify you are human|ต้องเข้าสู่ระบบ)/i.test(
    sample
  );
}

function normalizeBackendComments(rawComments, platform, cleanedUrl, postTitle) {
  const seen = new Set();
  const out = [];
  for (const c of rawComments || []) {
    const author = String(c.author || '').trim();
    const text = String(c.text || '').trim();
    if (!author || !text) continue;
    const dedupeKey = c.dedupeKey || hashCommentKey(author, text, cleanedUrl);
    if (seen.has(dedupeKey)) continue;
    seen.add(dedupeKey);
    out.push({
      id: dedupeKey,
      dedupeKey,
      author,
      text,
      intent: c.intent || classifyIntent(text),
      publishedAt: c.publishedAt || '',
      platform,
      sourceUrl: cleanedUrl,
      postTitle: c.postTitle || postTitle || cleanedUrl,
    });
  }
  return out;
}

export async function scanSingleUrl(rawUrl) {
  const cleaned = cleanSocialUrl(rawUrl);
  if (!cleaned.valid) {
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl || rawUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: 'error',
      message: cleaned.error || 'URL ไม่ถูกต้อง',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      comments: [],
      rawLength: 0,
    };
  }

  // Layer 1: oEmbed metadata
  const oembed = await fetchPublicOembed(cleaned.cleanedUrl, cleaned.platform);
  let title = oembed?.title || '';
  const authorName = oembed?.authorName || '';
  const thumbnailUrl = oembed?.thumbnailUrl || '';

  // Layer 2A: Local Node/Vite /api/scan (fetches real YouTube Innertube / TikTok comments during local dev)
  const localApiRes = await scanViaLocalNodeApi(cleaned.cleanedUrl);
  if (localApiRes) {
    const resolvedTitle = title || localApiRes.title || cleaned.cleanedUrl;
    const normalized = normalizeBackendComments(
      localApiRes.comments,
      cleaned.platform,
      cleaned.cleanedUrl,
      resolvedTitle
    );
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: localApiRes.status || (normalized.length > 0 ? 'ok' : 'empty'),
      message: localApiRes.message || `สแกนพบ ${normalized.length} คอมเมนต์`,
      title: resolvedTitle,
      authorName: authorName || localApiRes.authorName || '',
      thumbnailUrl: thumbnailUrl || localApiRes.thumbnailUrl || '',
      comments: normalized,
      rawLength: 0,
    };
  }

  // Layer 2B: Google Apps Script server-side scanner (used on static GitHub Pages when GAS URL is configured)
  const gasUrl = getConfiguredAppsScriptUrl();
  if (gasUrl) {
    try {
      const gasRes = await scanUrlViaAppsScript(cleaned.cleanedUrl);
      if (gasRes) {
        const resolvedTitle = title || gasRes.title || cleaned.cleanedUrl;
        const normalizedComments = normalizeBackendComments(
          gasRes.comments,
          cleaned.platform,
          cleaned.cleanedUrl,
          resolvedTitle
        );
        if (
          gasRes.ok ||
          gasRes.status === 'login_wall' ||
          gasRes.status === 'comments_disabled'
        ) {
          return {
            originalUrl: rawUrl,
            cleanedUrl: cleaned.cleanedUrl,
            platform: cleaned.platform,
            strippedParams: cleaned.strippedParams,
            status:
              gasRes.status ||
              (normalizedComments.length > 0 ? 'ok' : 'empty'),
            message:
              gasRes.message ||
              `ดึงสำเร็จ ${normalizedComments.length} คอมเมนต์ (ผ่าน Apps Script)`,
            title: resolvedTitle,
            authorName,
            thumbnailUrl,
            comments: normalizedComments,
            rawLength: 0,
          };
        }
      }
    } catch {
      // Continue to fallback below
    }
  }

  // Layer 2C: Static Browser Fallback for YouTube (NEVER fall back to r.jina.ai on YouTube, which only has video description)
  if (cleaned.platform === 'youtube') {
    if (cleaned.videoId) {
      const piped = await fetchYouTubeCommentsViaPiped(
        cleaned.videoId,
        cleaned.cleanedUrl,
        title || cleaned.cleanedUrl
      );
      if (piped) {
        return {
          originalUrl: rawUrl,
          cleanedUrl: cleaned.cleanedUrl,
          platform: 'youtube',
          strippedParams: cleaned.strippedParams,
          status: piped.status,
          message: piped.message,
          title: title || cleaned.cleanedUrl,
          authorName,
          thumbnailUrl,
          comments: piped.comments,
          rawLength: 0,
        };
      }
    }

    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: 'youtube',
      strippedParams: cleaned.strippedParams,
      status: 'login_wall',
      message:
        'การดึงคอมเมนต์ YouTube บนหน้าเว็บ Static ต้องเชื่อม Google Apps Script (Code.gs) หรือรันผ่าน npm run dev — หรือใช้โหมดก๊อปวางได้เลย',
      title: title || cleaned.cleanedUrl,
      authorName,
      thumbnailUrl,
      comments: [],
      rawLength: 0,
    };
  }

  // Layer 3: Web Page Reader (r.jina.ai) for non-YouTube URLs with strict isFullWebPage: true
  try {
    const reader = await fetchViaJinaReader(cleaned.cleanedUrl);
    const titleMatch = reader.text.match(/^Title:\s*(.+)$/m);
    if (!title && titleMatch) {
      title = titleMatch[1].trim();
    }

    const parsedComments = parseRawWebTextToComments(reader.text, {
      isFullWebPage: true,
      platform: cleaned.platform,
      sourceUrl: cleaned.cleanedUrl,
      postTitle: title || cleaned.cleanedUrl,
    });

    const isSocialPlatform =
      cleaned.platform === 'facebook' ||
      cleaned.platform === 'instagram' ||
      cleaned.platform === 'tiktok';
    const isLoginWall =
      parsedComments.length === 0 &&
      (isSocialPlatform || detectLoginWall(reader.text, parsedComments.length));

    let status = 'ok';
    let message = `สแกนพบ ${parsedComments.length} คอมเมนต์จริง`;
    if (isLoginWall) {
      status = 'login_wall';
      message =
        'โพสต์ติดหน้าล็อกอิน (Login Wall) — กดสลับไปโหมดก๊อปข้อความจากหน้าเบราว์เซอร์เพื่อดึงคอมเมนต์ 100%';
    } else if (parsedComments.length === 0) {
      status = 'empty';
      message =
        'ไม่พบส่วนคอมเมนต์สาธารณะบนหน้าเว็บ (ระบบป้องกันไม่ให้นำ Description มาแสดงแทนคอมเมนต์)';
    }

    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status,
      message,
      title: title || cleaned.cleanedUrl,
      authorName,
      thumbnailUrl,
      comments: parsedComments,
      rawLength: reader.text.length,
    };
  } catch (err) {
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: 'error',
      message: `ไม่สามารถอ่านหน้าเว็บได้ (${err?.message || 'Timeout / Network Error'}) — ลองใช้โหมดก๊อปข้อความแทน`,
      title: title || cleaned.cleanedUrl,
      authorName,
      thumbnailUrl,
      comments: [],
      rawLength: 0,
    };
  }
}

/**
 * Parallel batch scan using Promise.allSettled
 */
export async function scanBatchUrls(rawUrls, onProgress) {
  const tasks = rawUrls.map((rawUrl, index) =>
    scanSingleUrl(rawUrl).then((result) => {
      if (onProgress) onProgress(index, result);
      return result;
    })
  );

  const settled = await Promise.allSettled(tasks);
  return settled.map((item, idx) => {
    if (item.status === 'fulfilled') return item.value;
    return {
      originalUrl: rawUrls[idx],
      cleanedUrl: rawUrls[idx],
      platform: 'unknown',
      strippedParams: [],
      status: 'error',
      message: item.reason?.message || 'เกิดข้อผิดพลาดระหว่างสแกน',
      title: rawUrls[idx],
      authorName: '',
      thumbnailUrl: '',
      comments: [],
      rawLength: 0,
    };
  });
}
