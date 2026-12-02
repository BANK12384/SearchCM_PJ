const TRACKING_PARAM_EXACT = new Set([
  'igsh',
  'igshid',
  'si',
  'dlrf',
  'srtk',
  'fbclid',
  'gclid',
  'ref',
  'ref_src',
  'ref_url',
  'mibextid',
  'rdid',
  'share_url',
  'is_from_webapp',
  'sender_device',
  'sender_web_id',
  'feature',
  'pp',
  't',
  's',
  '_r',
  '_t',
  'checksum',
  'sec_uid',
  'u_code',
  'ug_btm',
  'social_share_type',
  'tt_from',
  'share_app_id',
  'share_link_id',
  'enter_from',
  'is_copy_url',
  'app',
  'locale',
  'hl',
  '__cft__[0]',
  '__tn__',
]);

const PLATFORM_ALLOWED_PARAMS = {
  youtube: new Set(['v', 'list']),
  facebook: new Set(['story_fbid', 'id', 'fbid', 'v', 'set', 'multi_permalinks', 'comment_id']),
  instagram: new Set([]),
  tiktok: new Set([]),
  unknown: new Set(['id', 'v', 'p']),
};

export function detectPlatform(hostname) {
  const host = String(hostname || '')
    .toLowerCase()
    .replace(/^(www\.|m\.|web\.|vm\.|vt\.)+/, '');
  if (host === 'youtube.com' || host === 'youtu.be' || host === 'music.youtube.com') {
    return 'youtube';
  }
  if (host === 'instagram.com' || host === 'instagr.am') {
    return 'instagram';
  }
  if (host === 'tiktok.com') {
    return 'tiktok';
  }
  if (host === 'facebook.com' || host === 'fb.watch' || host === 'fb.com') {
    return 'facebook';
  }
  return 'unknown';
}

export function extractYouTubeVideoId(url) {
  const host = url.hostname.toLowerCase().replace(/^(www\.|m\.)+/, '');
  if (host === 'youtu.be') {
    const id = url.pathname.split('/').filter(Boolean)[0];
    return id && /^[a-zA-Z0-9_-]{11}$/.test(id) ? id : undefined;
  }
  const vParam = url.searchParams.get('v');
  if (vParam && /^[a-zA-Z0-9_-]{11}$/.test(vParam)) {
    return vParam;
  }
  const match = url.pathname.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
  return match ? match[1] : undefined;
}

export function cleanSocialUrl(rawInput) {
  const originalUrl = String(rawInput || '').trim();
  if (!originalUrl) {
    return {
      originalUrl,
      cleanedUrl: '',
      platform: 'unknown',
      strippedParams: [],
      valid: false,
      error: 'URL ว่างเปล่า',
    };
  }

  let normalized = originalUrl;
  if (!/^https?:\/\//i.test(normalized)) {
    normalized = `https://${normalized}`;
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return {
      originalUrl,
      cleanedUrl: originalUrl,
      platform: 'unknown',
      strippedParams: [],
      valid: false,
      error: 'รูปแบบ URL ไม่ถูกต้อง',
    };
  }

  const platform = detectPlatform(parsed.hostname);
  const allowedParams = PLATFORM_ALLOWED_PARAMS[platform] || PLATFORM_ALLOWED_PARAMS.unknown;
  const strippedParams = [];

  const keys = Array.from(new Set(Array.from(parsed.searchParams.keys())));
  for (const key of keys) {
    const lower = key.toLowerCase();
    const isUtm = lower.startsWith('utm_');
    const isTracking = isUtm || TRACKING_PARAM_EXACT.has(lower);
    const shouldKeep = !isTracking && allowedParams.has(lower);

    if (!shouldKeep) {
      strippedParams.push(key);
      parsed.searchParams.delete(key);
    }
  }

  if (parsed.hash) {
    parsed.hash = '';
  }

  let videoId;
  if (platform === 'youtube') {
    videoId = extractYouTubeVideoId(parsed);
    if (videoId && parsed.hostname.toLowerCase().includes('youtu.be')) {
      const list = parsed.searchParams.get('list');
      parsed = new URL(
        `https://www.youtube.com/watch?v=${videoId}${list ? `&list=${encodeURIComponent(list)}` : ''}`
      );
    }
  }

  let cleanedUrl = parsed.toString();
  if (parsed.pathname.length > 1 && parsed.pathname.endsWith('/') && !parsed.search) {
    cleanedUrl = cleanedUrl.slice(0, -1);
  }

  return {
    originalUrl,
    cleanedUrl,
    platform,
    strippedParams,
    videoId,
    valid: true,
  };
}

export function extractUrlsFromMultiline(text) {
  const lines = String(text || '')
    .split(/[\r\n]+/)
    .map((line) => line.trim())
    .filter(Boolean);

  const unique = new Set();
  const results = [];
  for (const line of lines) {
    const match = line.match(/https?:\/\/[^\s]+/i);
    const candidate = match ? match[0] : line;
    if (!unique.has(candidate)) {
      unique.add(candidate);
      results.push(candidate);
    }
  }
  return results;
}
