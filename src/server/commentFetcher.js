import { cleanSocialUrl } from '../utils/urlCleaner.js';
import {
  classifyIntent,
  hashCommentKey,
  parseRawWebTextToComments,
} from '../utils/commentParser.js';

const BROWSER_UA =
  'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36';

/**
 * Extract a balanced JSON object literal from HTML/JS starting right after `marker`.
 */
export function extractBalancedJson(source, marker) {
  const src = String(source || '');
  const markerIdx = src.indexOf(marker);
  if (markerIdx === -1) return null;

  const startIdx = src.indexOf('{', markerIdx + marker.length);
  if (startIdx === -1) return null;

  let depth = 0;
  let inString = false;
  let escaped = false;

  for (let i = startIdx; i < src.length; i++) {
    const ch = src[i];
    if (inString) {
      if (escaped) {
        escaped = false;
      } else if (ch === '\\') {
        escaped = true;
      } else if (ch === '"') {
        inString = false;
      }
      continue;
    }

    if (ch === '"') {
      inString = true;
    } else if (ch === '{') {
      depth += 1;
    } else if (ch === '}') {
      depth -= 1;
      if (depth === 0) {
        try {
          return JSON.parse(src.slice(startIdx, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

function findContinuationTokenInNode(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (const item of node) {
      const found = findContinuationTokenInNode(item);
      if (found) return found;
    }
    return null;
  }

  if (node.continuationCommand?.token) {
    return node.continuationCommand.token;
  }
  if (node.nextContinuationData?.continuation) {
    return node.nextContinuationData.continuation;
  }
  if (node.reloadContinuationItemsCommand?.continuationItems) {
    const nested = findContinuationTokenInNode(node.reloadContinuationItemsCommand.continuationItems);
    if (nested) return nested;
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      const found = findContinuationTokenInNode(val);
      if (found) return found;
    }
  }
  return null;
}

function collectTextFromRuns(node) {
  if (!node) return '';
  if (typeof node.simpleText === 'string') return node.simpleText;
  if (Array.isArray(node.runs)) {
    return node.runs.map((r) => r?.text || '').join('');
  }
  return '';
}

/**
 * Locate the comment section continuation token inside ytInitialData
 * (specifically targeting comment-item-section / engagement-panel-comments-section,
 * never sidebar/related video continuations).
 */
export function findYouTubeCommentToken(ytInitialData) {
  if (!ytInitialData || typeof ytInitialData !== 'object') {
    return { token: null, commentsDisabled: false };
  }

  // 1. Check engagementPanels (comments panel)
  const panels = ytInitialData.engagementPanels;
  if (Array.isArray(panels)) {
    for (const panel of panels) {
      const renderer = panel?.engagementPanelSectionListRenderer;
      if (!renderer) continue;
      const isCommentsPanel =
        renderer.panelIdentifier === 'engagement-panel-comments-section' ||
        renderer.targetId === 'engagement-panel-comments-section';
      if (!isCommentsPanel) continue;

      // Prefer sortMenu subMenuItems ("Top" [0] or "Newest" [1])
      const subItems =
        renderer.header?.engagementPanelTitleHeaderRenderer?.menu?.sortFilterSubMenuRenderer
          ?.subMenuItems;
      if (Array.isArray(subItems) && subItems.length > 0) {
        const preferred = subItems[1] || subItems[0];
        const menuToken =
          preferred?.serviceEndpoint?.continuationCommand?.token ||
          subItems[0]?.serviceEndpoint?.continuationCommand?.token;
        if (menuToken) {
          return { token: menuToken, commentsDisabled: false };
        }
      }

      const panelToken = findContinuationTokenInNode(renderer.content);
      if (panelToken) {
        return { token: panelToken, commentsDisabled: false };
      }
    }
  }

  // 2. Check twoColumnWatchNextResults itemSectionRenderer
  const contents =
    ytInitialData.contents?.twoColumnWatchNextResults?.results?.results?.contents;
  if (Array.isArray(contents)) {
    for (const item of contents) {
      const section = item?.itemSectionRenderer;
      if (!section) continue;
      const isCommentSection =
        section.sectionIdentifier === 'comment-item-section' ||
        section.targetId === 'comments-section';
      if (!isCommentSection) continue;

      const token = findContinuationTokenInNode(section.contents);
      if (token) {
        return { token, commentsDisabled: false };
      }

      const sectionText = JSON.stringify(section.contents || []);
      if (/ปิด|turned off|disabled/i.test(sectionText)) {
        return { token: null, commentsDisabled: true };
      }
    }
  }

  return { token: null, commentsDisabled: false };
}

function collectLegacyCommentRenderers(node, out, seen) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (const item of node) {
      collectLegacyCommentRenderers(item, out, seen);
    }
    return;
  }

  if (node.commentRenderer) {
    const cr = node.commentRenderer;
    const author = collectTextFromRuns(cr.authorText).trim();
    const text = collectTextFromRuns(cr.contentText).trim();
    const publishedAt = collectTextFromRuns(cr.publishedTimeText).trim();
    if (author && text) {
      const key = `${author}|${text}`;
      if (!seen.has(key)) {
        seen.add(key);
        out.push({ author, text, publishedAt });
      }
    }
  }

  for (const val of Object.values(node)) {
    if (val && typeof val === 'object') {
      collectLegacyCommentRenderers(val, out, seen);
    }
  }
}

/**
 * Extract comments and follow-up continuation token from a YouTube /youtubei/v1/next payload.
 */
export function extractYouTubeCommentsFromInnertubePayload(data) {
  const comments = [];
  const seen = new Set();

  // 1. Modern entityBatchUpdate mutations (commentEntityPayload)
  const mutations = data?.frameworkUpdates?.entityBatchUpdate?.mutations;
  if (Array.isArray(mutations)) {
    for (const m of mutations) {
      const payload = m?.payload?.commentEntityPayload;
      if (!payload) continue;
      const author = String(payload.author?.displayName || '').trim();
      const text = String(payload.properties?.content?.content || '').trim();
      const publishedAt = String(payload.properties?.publishedTime || '').trim();
      const externalId = String(payload.properties?.commentId || '').trim();
      if (author && text) {
        const key = externalId || `${author}|${text}`;
        if (!seen.has(key)) {
          seen.add(key);
          comments.push({ author, text, publishedAt, externalId });
        }
      }
    }
  }

  // 2. Legacy commentRenderer nodes
  collectLegacyCommentRenderers(data, comments, seen);

  // 3. Find next continuation token (for header reload or pagination)
  let nextToken = null;
  const endpoints = data?.onResponseReceivedEndpoints;
  if (Array.isArray(endpoints)) {
    for (const ep of endpoints) {
      const reloadItems = ep?.reloadContinuationItemsCommand?.continuationItems;
      if (Array.isArray(reloadItems)) {
        // Check commentsHeaderRenderer sortMenu first if no comments yet
        for (const item of reloadItems) {
          const subItems =
            item?.commentsHeaderRenderer?.sortMenu?.sortFilterSubMenuRenderer?.subMenuItems;
          if (Array.isArray(subItems) && subItems.length > 0 && comments.length === 0) {
            const pref = subItems[1] || subItems[0];
            nextToken =
              pref?.serviceEndpoint?.continuationCommand?.token ||
              subItems[0]?.serviceEndpoint?.continuationCommand?.token ||
              null;
          }
        }
        if (!nextToken) {
          nextToken = findContinuationTokenInNode(reloadItems);
        }
      }

      const appendItems = ep?.appendContinuationItemsAction?.continuationItems;
      if (!nextToken && Array.isArray(appendItems)) {
        nextToken = findContinuationTokenInNode(appendItems);
      }
    }
  }

  return { comments, nextToken };
}

export async function fetchYouTubeCommentsNode(videoId, cleanedUrl) {
  const watchUrl = `https://www.youtube.com/watch?v=${videoId}&hl=th&gl=TH`;
  const watchRes = await fetch(watchUrl, {
    headers: {
      'User-Agent': BROWSER_UA,
      'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
    },
  });

  if (!watchRes.ok) {
    return {
      status: 'error',
      title: '',
      authorName: '',
      comments: [],
      message: `ไม่สามารถเปิดหน้า YouTube ได้ (HTTP ${watchRes.status})`,
    };
  }

  const html = await watchRes.text();
  const playerResponse =
    extractBalancedJson(html, 'var ytInitialPlayerResponse =') ||
    extractBalancedJson(html, 'ytInitialPlayerResponse =');
  const ytInitialData =
    extractBalancedJson(html, 'var ytInitialData =') ||
    extractBalancedJson(html, 'ytInitialData =');

  let title = playerResponse?.videoDetails?.title || '';
  const authorName = playerResponse?.videoDetails?.author || '';
  if (!title) {
    const titleMatch = html.match(/<title>([\s\S]*?)<\/title>/i);
    if (titleMatch) {
      title = titleMatch[1].replace(/\s*-\s*YouTube\s*$/i, '').trim();
    }
  }

  const apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  const clientVersionMatch = html.match(/"clientVersion":"([^"]+)"/);
  const apiKey = apiKeyMatch ? apiKeyMatch[1] : '';
  const clientVersion = clientVersionMatch ? clientVersionMatch[1] : '2.20241120.01.00';

  const { token: initialToken, commentsDisabled } = findYouTubeCommentToken(ytInitialData);

  if (commentsDisabled) {
    return {
      status: 'comments_disabled',
      title,
      authorName,
      comments: [],
      message: 'คลิปนี้ปิดการแสดงความคิดเห็น (Comments turned off)',
    };
  }

  if (!initialToken) {
    return {
      status: 'empty',
      title,
      authorName,
      comments: [],
      message: 'ไม่พบส่วนคอมเมนต์ของวิดีโอนี้ (อาจไม่มีคอมเมนต์ หรือปิดการแสดงความคิดเห็น)',
    };
  }

  const endpoint = `https://www.youtube.com/youtubei/v1/next?prettyPrint=false${
    apiKey ? `&key=${encodeURIComponent(apiKey)}` : ''
  }`;

  const allComments = [];
  const dedupeMap = new Set();
  let currentToken = initialToken;
  let hops = 0;

  while (currentToken && hops < 3 && allComments.length < 40) {
    hops += 1;
    const apiRes = await fetch(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
      },
      body: JSON.stringify({
        context: {
          client: {
            clientName: 'WEB',
            clientVersion,
            hl: 'th',
            gl: 'TH',
          },
        },
        continuation: currentToken,
      }),
    });

    if (!apiRes.ok) break;
    const payload = await apiRes.json();
    const extracted = extractYouTubeCommentsFromInnertubePayload(payload);

    for (const c of extracted.comments) {
      const dedupeKey = hashCommentKey(c.author, c.text, cleanedUrl);
      if (!dedupeMap.has(dedupeKey)) {
        dedupeMap.add(dedupeKey);
        allComments.push({
          id: dedupeKey,
          dedupeKey,
          author: c.author,
          text: c.text,
          intent: classifyIntent(c.text),
          publishedAt: c.publishedAt || '',
          platform: 'youtube',
          sourceUrl: cleanedUrl,
          postTitle: title || cleanedUrl,
        });
      }
    }

    if (!extracted.nextToken || extracted.nextToken === currentToken) {
      break;
    }
    currentToken = extracted.nextToken;
  }

  return {
    status: allComments.length > 0 ? 'ok' : 'empty',
    title,
    authorName,
    comments: allComments,
    message:
      allComments.length > 0
        ? `ดึงคอมเมนต์ YouTube จริงสำเร็จ ${allComments.length} รายการ`
        : 'ยังไม่พบคอมเมนต์ในวิดีโอนี้',
  };
}

export async function fetchTikTokCommentsNode(cleanedUrl) {
  try {
    const pageRes = await fetch(cleanedUrl, {
      redirect: 'follow',
      headers: {
        'User-Agent': BROWSER_UA,
        'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
      },
    });
    const resolvedUrl = pageRes.url || cleanedUrl;
    const idMatch = resolvedUrl.match(/\/video\/(\d+)/);
    if (!idMatch) {
      return {
        status: 'login_wall',
        title: '',
        authorName: '',
        comments: [],
        message: 'ไม่พบรหัสวิดีโอ TikTok — แนะนำใช้โหมดก๊อปวางข้อความคอมเมนต์',
      };
    }

    const awemeId = idMatch[1];
    let cookieHeader = '';
    if (typeof pageRes.headers.getSetCookie === 'function') {
      cookieHeader = pageRes.headers
        .getSetCookie()
        .map((c) => c.split(';')[0])
        .join('; ');
    }

    const apiUrl = `https://www.tiktok.com/api/comment/list/?aid=1988&app_language=th-TH&app_name=tiktok_web&aweme_id=${awemeId}&count=50&cursor=0`;
    const apiRes = await fetch(apiUrl, {
      headers: {
        'User-Agent': BROWSER_UA,
        Referer: resolvedUrl,
        Accept: 'application/json',
        ...(cookieHeader ? { Cookie: cookieHeader } : {}),
      },
    });

    if (!apiRes.ok) {
      return {
        status: 'login_wall',
        title: '',
        authorName: '',
        comments: [],
        message: 'TikTok บล็อกการดึงอัตโนมัติ (Login Wall / Anti-Bot) — กรุณาก๊อปข้อความคอมเมนต์มาวางในโหมด 2',
      };
    }

    const data = await apiRes.json();
    const rawList = Array.isArray(data?.comments) ? data.comments : [];
    const parsed = rawList
      .map((c) => {
        const author = String(
          c.user?.nickname || (c.user?.unique_id ? `@${c.user.unique_id}` : '')
        ).trim();
        const text = String(c.text || '').trim();
        if (!author || !text) return null;
        const dedupeKey = hashCommentKey(author, text, cleanedUrl);
        return {
          id: dedupeKey,
          dedupeKey,
          author,
          text,
          intent: classifyIntent(text),
          publishedAt: c.create_time
            ? new Date(c.create_time * 1000).toLocaleDateString('th-TH')
            : '',
          platform: 'tiktok',
          sourceUrl: cleanedUrl,
          postTitle: cleanedUrl,
        };
      })
      .filter(Boolean);

    if (parsed.length === 0) {
      return {
        status: 'login_wall',
        title: '',
        authorName: '',
        comments: [],
        message: 'TikTok ไม่ส่งคอมเมนต์สาธารณะ (ติด Login Wall / Anti-Bot) — กรุณาก๊อปข้อความคอมเมนต์มาวางในโหมด 2',
      };
    }

    return {
      status: 'ok',
      title: '',
      authorName: '',
      comments: parsed,
      message: `ดึงคอมเมนต์ TikTok จริงสำเร็จ ${parsed.length} รายการ`,
    };
  } catch {
    return {
      status: 'login_wall',
      title: '',
      authorName: '',
      comments: [],
      message: 'ไม่สามารถดึงคอมเมนต์ TikTok อัตโนมัติได้ — กรุณาใช้โหมดก๊อปวางข้อความคอมเมนต์',
    };
  }
}

export async function scanUrlServer(rawUrl) {
  const cleaned = cleanSocialUrl(rawUrl);
  if (!cleaned.valid) {
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl || rawUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: 'error',
      title: '',
      authorName: '',
      thumbnailUrl: '',
      comments: [],
      message: cleaned.error || 'URL ไม่ถูกต้อง',
    };
  }

  if (cleaned.platform === 'youtube' && cleaned.videoId) {
    const yt = await fetchYouTubeCommentsNode(cleaned.videoId, cleaned.cleanedUrl);
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: 'youtube',
      strippedParams: cleaned.strippedParams,
      thumbnailUrl: `https://i.ytimg.com/vi/${cleaned.videoId}/hqdefault.jpg`,
      ...yt,
    };
  }

  if (cleaned.platform === 'tiktok') {
    const tt = await fetchTikTokCommentsNode(cleaned.cleanedUrl);
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: 'tiktok',
      strippedParams: cleaned.strippedParams,
      thumbnailUrl: '',
      ...tt,
    };
  }

  // Facebook / Instagram / others: read via r.jina.ai with STRICT isFullWebPage: true
  try {
    const res = await fetch(`https://r.jina.ai/${cleaned.cleanedUrl}`, {
      headers: { Accept: 'text/plain' },
    });
    const text = await res.text();
    const titleMatch = text.match(/^Title:\s*(.+)$/m);
    const title = titleMatch ? titleMatch[1].trim() : cleaned.cleanedUrl;

    const comments = parseRawWebTextToComments(text, {
      isFullWebPage: true,
      platform: cleaned.platform,
      sourceUrl: cleaned.cleanedUrl,
      postTitle: title,
    });

    const isSocialWall =
      comments.length === 0 &&
      (cleaned.platform === 'facebook' ||
        cleaned.platform === 'instagram' ||
        /(log\s*in|sign\s*up|เข้าสู่ระบบ|สมัครใช้งาน|checkpoint)/i.test(text));

    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: comments.length > 0 ? 'ok' : isSocialWall ? 'login_wall' : 'empty',
      title,
      authorName: '',
      thumbnailUrl: '',
      comments,
      message:
        comments.length > 0
          ? `สแกนพบ ${comments.length} คอมเมนต์จริง`
          : isSocialWall
          ? 'โพสต์ติดหน้าล็อกอิน (Login Wall) — กด "สลับไปโหมดก๊อปวาง" แล้วก๊อปคอมเมนต์จากเบราว์เซอร์มาวางได้เลย'
          : 'ไม่พบส่วนคอมเมนต์สาธารณะบนหน้าเว็บ (ระบบป้องกันไม่ให้นำ Description มาแสดงแทนคอมเมนต์)',
    };
  } catch (err) {
    return {
      originalUrl: rawUrl,
      cleanedUrl: cleaned.cleanedUrl,
      platform: cleaned.platform,
      strippedParams: cleaned.strippedParams,
      status: 'error',
      title: cleaned.cleanedUrl,
      authorName: '',
      thumbnailUrl: '',
      comments: [],
      message: `ไม่สามารถสแกนหน้าเว็บได้ (${err?.message || 'Network Error'})`,
    };
  }
}
