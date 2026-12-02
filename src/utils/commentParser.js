const INQUIRY_PATTERNS = [
  /สนใจ/i,
  /ราคา/i,
  /เท่าไหร่|เท่าไร|กี่บาท/i,
  /\bcf\b/i,
  /รับ\s*\d|ขอรับ|สั่งซื้อ|สั่งยังไง|ซื้อที่ไหน|ซื้อได้/i,
  /พิกัด|ลิงก์|ลิ้ง|ลิ้งค์|ร้านไหน|ชื่อร้าน/i,
  /พร้อมส่ง|มีของไหม|มีของมั้ย|ยังมีไหม|หมดยัง/i,
  /ทักแชท|อินบ็อก|อินบ๊อก|\binbox\b|\bdm\b|\bib\b/i,
  /ขอรายละเอียด|รายละเอียด|สอบถาม|โปรโมชั่น|ส่งฟรี|เก็บปลายทาง/i,
  /สีไหน|ไซส์|ขนาด|\bsize\b|\bprice\b|how much|where to buy|link please|available/i,
  /ไหมคะ|ไหมครับ|มั้ยคะ|มั้ยครับ|รึเปล่า|หรือเปล่า|\?/,
];

const ROLE_BADGES = new Set([
  'แฟนตัวยง',
  'ผู้เขียน',
  'ผู้สร้าง',
  'ผู้ดูแล',
  'ผู้ดูแลกลุ่ม',
  'ผู้มีส่วนร่วมยอดนิยม',
  'ผู้ติดตาม',
  'ปักหมุดแล้ว',
  'top fan',
  'author',
  'creator',
  'admin',
  'moderator',
  'verified',
  'pinned',
  'rising contributor',
  'following',
  'follow',
  'ติดตาม',
  'กำลังติดตาม',
  '·',
  '•',
]);

const SYSTEM_USER_BLOCKLIST = [
  /^@?join$/i,
  /^@?all reactions:?$/i,
  /^@?\d+\s+of\s+\d+$/i,
  /^@?shared by/i,
  /^@?password$/i,
  /^@?log\s*in$/i,
  /^@?sign\s*up$/i,
  /^@?facebook$/i,
  /^@?instagram$/i,
  /^@?tiktok$/i,
  /^@?youtube$/i,
  /^@?forgot(ten)?\s+(password|account)/i,
  /^@?create\s+new\s+account/i,
  /^@?see\s+more/i,
  /^@?view\s+(more|all)/i,
  /^@?home$/i,
  /^@?watch$/i,
  /^@?marketplace$/i,
  /^@?groups$/i,
  /^@?gaming$/i,
  /^@?privacy$/i,
  /^@?terms$/i,
  /^@?cookies?$/i,
  /^@?more$/i,
  /^@?meta$/i,
  /^@?เข้าสู่ระบบ$/,
  /^@?สมัครใช้งาน$/,
  /^@?ลืมรหัสผ่าน/,
  /^@?สร้างบัญชีใหม่/,
];

const NOISE_EXACT = new Set([
  'ถูกใจ',
  'ตอบกลับ',
  'แชร์',
  'แบ่งปัน',
  'ดูการตอบกลับ',
  'ซ่อนการตอบกลับ',
  'ดูเพิ่มเติม',
  'ดูคำแปล',
  'แก้ไขแล้ว',
  'แสดงความคิดเห็น',
  'ความคิดเห็นทั้งหมด',
  'เกี่ยวข้องมากที่สุด',
  'ใหม่ล่าสุด',
  'เขียนความคิดเห็น...',
  'เขียนความคิดเห็นสาธารณะ...',
  'ส่งข้อความ',
  'คัดลอกลิงก์',
  'ติดตาม',
  'กำลังติดตาม',
  'เข้าสู่ระบบ',
  'สมัครใช้งาน',
  'like',
  'reply',
  'share',
  'hide',
  'send',
  'see more',
  'see translation',
  'translate',
  'edited',
  'view replies',
  'view more replies',
  'hide replies',
  'view more comments',
  'view all comments',
  'most relevant',
  'all comments',
  'newest',
  'write a comment...',
  'add a comment...',
  'comment',
  'comments',
  'likes',
  'shares',
  'views',
  'follow',
  'following',
  'log in',
  'sign up',
  'join',
  'password',
  'email or phone',
  'all reactions:',
  'reactions',
  'top comments',
]);

const NOISE_PATTERNS = [
  /^\[?!\[.*Image.*\]/i,
  /^!\[[^\]]*\]\([^)]*\)$/,
  /^\[?\s*\]\([^)]*\)$/,
  /^@(Join|All reactions:?|\d+\s+of\s+\d+|Shared by.*|Password|Log\s*in|Sign\s*up)/i,
  /^[\d.,]+\s*[KkMmBb]?\s*(การแชร์|แชร์|ถูกใจ|ความคิดเห็น|การดู|ครั้ง|วิว|รายการ|คน|shares?|likes?|comments?|views?|replies|reactions?)$/i,
  /^(ดูการตอบกลับทั้งหมด|ดูการตอบกลับอีก|ดูความคิดเห็นเพิ่มเติม|ดูความคิดเห็นก่อนหน้า|ดูทั้งหมด)\s*\d*/i,
  /^(view|see|show)\s+(all\s+)?(\d+\s+)?(more\s+)?(replies|comments|previous comments)/i,
  /^\d+\s+of\s+\d+$/i,
  /^[\d.,]+\s*[KkMmBb]?$/,
  /^\d+\s*(วินาที|นาที|ชั่วโมง|ชม\.?|วัน|สัปดาห์|เดือน|ปี)(ที่แล้ว)?$/i,
  /^(เมื่อสักครู่|เมื่อวานนี้|เมื่อวาน|just now|yesterday)$/i,
  /^\d+\s*(s|sec|secs|m|min|mins|h|hr|hrs|d|day|days|w|wk|wks|mo|y|yr|yrs)(\s+ago)?$/i,
  /^(ถูกใจ|ตอบกลับ|แชร์|like|reply|share)(\s*[·•|]\s*(ถูกใจ|ตอบกลับ|แชร์|like|reply|share|\d+\s*[smhdwyชมวันนาที]+))+$/i,
  /^©\s*\d{4}/,
  /^(URL Source|Title|Markdown Content|Published Time):/i,
  /^={3,}$|^-{3,}$|^\*{3,}$/,
  /^(Log in|Sign up|เข้าสู่ระบบ|สมัครใช้งาน).{0,40}(Facebook|Instagram|TikTok|YouTube|ต่อ|continue)/i,
  /^แสดงความคิดเห็นในชื่อ/i,
  /^Comment as /i,
  /^กด Enter เพื่อโพสต์/i,
  /^Press Enter to post/i,
  /^ผู้เขียนถูกใจสิ่งนี้|^Liked by creator|^Author liked/i,
  /^[\d.,]+\s*[KkMmBbแสนหมื่นพันล้าน]?\s*(subscribers?|ผู้ติดตาม)$/i,
  /^(subscribe|subscribed|ติดตาม|กำลังติดตาม)$/i,
  /^[\d.,]+\s*[KkMmBb]?\s*views?\b/i,
  /^การดู\s*[\d.,]+/i,
  /^(premiered|streamed live)/i,
  /^(\.\.\.more|\.\.\.เพิ่มเติม|show more|show less|แสดงเพิ่มเติม|แสดงน้อยลง|transcript|ถอดเสียง)$/i,
];

const FOOTER_CUTOFF_PATTERNS = [
  /^@?Shared by\b/i,
  /^See more on Facebook/i,
  /^Log in or sign up for Facebook/i,
  /^Log in to see photos and videos from friends/i,
  /^Log in to Instagram/i,
  /^Sign up for TikTok/i,
  /^Get the full app experience/i,
  /^เข้าสู่ระบบหรือสมัครใช้งาน Facebook/i,
  /^ดูเพิ่มเติมบน Facebook/i,
  /^สร้างบัญชีหรือเข้าสู่ระบบ/i,
  /^More posts from/i,
  /^Related videos/i,
  /^Privacy\s*[·•]\s*Terms\s*[·•]\s*Advertising/i,
  /^ความเป็นส่วนตัว\s*[·•]\s*เงื่อนไข/i,
];

const COMMENT_SECTION_START_PATTERNS = [
  /^@?All reactions:?$/i,
  /^ความรู้สึกทั้งหมด:?$/i,
  /^Most relevant$/i,
  /^เกี่ยวข้องมากที่สุด$/i,
  /^All comments$/i,
  /^ความคิดเห็นทั้งหมด$/i,
  /^Top comments$/i,
  /^ความคิดเห็นยอดนิยม$/i,
  /^Sort by$/i,
  /^จัดเรียงตาม$/i,
  /^(?:#{1,4}\s*)?(?:[\d.,]+\s*[KkMm]?\s+)?(?:Comments|ความคิดเห็น)(?:\s*\(?[\d.,]+\)?)?$/i,
  /^ความคิดเห็น\s+[\d.,]+\s*(?:รายการ)?$/i,
];

export function classifyIntent(text) {
  const cleaned = String(text || '').trim();
  if (INQUIRY_PATTERNS.some((pattern) => pattern.test(cleaned))) {
    return 'สนใจ/สอบถาม';
  }
  const mentionMatches = cleaned.match(/(?:^|\s)@[a-zA-Z0-9._\u0E00-\u0E7F]{2,}/g);
  if (mentionMatches && mentionMatches.length > 0) {
    return 'แท็กเพื่อน';
  }
  return 'ทั่วไป';
}

export function hashCommentKey(author, text, sourceUrl = '') {
  const str = `${String(sourceUrl).trim()}|${String(author).trim().toLowerCase()}|${String(text)
    .trim()
    .toLowerCase()
    .replace(/\s+/g, ' ')}`;
  let h1 = 0xdeadbeef;
  let h2 = 0x41c6ce57;
  for (let i = 0; i < str.length; i++) {
    const ch = str.charCodeAt(i);
    h1 = Math.imul(h1 ^ ch, 2654435761);
    h2 = Math.imul(h2 ^ ch, 1597334677);
  }
  h1 = Math.imul(h1 ^ (h1 >>> 16), 2246822507) ^ Math.imul(h2 ^ (h2 >>> 13), 3266489909);
  h2 = Math.imul(h2 ^ (h2 >>> 16), 2246822507) ^ Math.imul(h1 ^ (h1 >>> 13), 3266489909);
  return (4294967296 * (2097151 & h2) + (h1 >>> 0)).toString(36);
}

function stripInlineMarkdown(line) {
  let out = String(line || '');
  out = out.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '');
  out = out.replace(/!\[[^\]]*\]\([^)]*\)/g, '');
  out = out.replace(/\[([^\]]+)\]\((https?:\/\/[^)]+)\)/g, '$1');
  out = out.replace(/\*\*([^*]+)\*\*/g, '$1');
  out = out.replace(/__([^_]+)__/g, '$1');
  out = out.replace(/^#{1,6}\s+/, '');
  out = out.replace(/^[•·\-*]\s+/, '');
  return out.replace(/\s+/g, ' ').trim();
}

function isNoiseLine(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line) return true;
  if (NOISE_EXACT.has(line.toLowerCase())) return true;
  if (NOISE_PATTERNS.some((p) => p.test(line))) return true;
  const stripped = stripInlineMarkdown(line);
  if (!stripped) return true;
  if (NOISE_EXACT.has(stripped.toLowerCase())) return true;
  if (NOISE_PATTERNS.some((p) => p.test(stripped))) return true;
  return false;
}

function isRoleBadge(line) {
  const normalized = stripInlineMarkdown(line).toLowerCase();
  return ROLE_BADGES.has(normalized);
}

function isBlockedUser(name) {
  const trimmed = String(name || '').trim();
  if (!trimmed || trimmed.length < 2 || trimmed.length > 60) return true;
  if (SYSTEM_USER_BLOCKLIST.some((p) => p.test(trimmed))) return true;
  if (NOISE_EXACT.has(trimmed.toLowerCase())) return true;
  if (/^\d+$/.test(trimmed)) return true;
  return false;
}

function isTimestampOrActionLine(line) {
  const s = stripInlineMarkdown(line).toLowerCase();
  if (!s) return false;
  if (
    s === 'ถูกใจ' ||
    s === 'ตอบกลับ' ||
    s === 'like' ||
    s === 'reply' ||
    s === 'แชร์' ||
    s === 'share'
  ) {
    return true;
  }
  return (
    /^\d+\s*(วินาที|นาที|ชั่วโมง|ชม\.?|วัน|สัปดาห์|เดือน|ปี)(ที่แล้ว)?$/i.test(s) ||
    /^\d+\s*(s|m|h|d|w|y)(\s+ago)?$/i.test(s) ||
    /^(เมื่อสักครู่|เมื่อวาน|just now|yesterday)$/i.test(s)
  );
}

function detectUserHeader(rawLine) {
  const line = String(rawLine || '').trim();
  if (!line || isNoiseLine(line)) return null;

  const mdProfileMatch = line.match(
    /^\[([^\]]{2,60})\]\((https?:\/\/(?:www\.|m\.|web\.)?(?:facebook\.com|instagram\.com|tiktok\.com|youtube\.com)\/[^)]+)\)(?:\s+(.*))?$/i
  );
  if (mdProfileMatch) {
    const candidate = mdProfileMatch[1].trim();
    const url = mdProfileMatch[2].toLowerCase();
    const isUtilityLink =
      /\/(login|signup|recover|sharer|share|hashtag|help|policies|legal|about|watch|reels?|explore)\b/i.test(
        url
      ) || /comment_id=/i.test(url);
    if (!isUtilityLink && !isBlockedUser(candidate) && !isRoleBadge(candidate)) {
      const rest = mdProfileMatch[3] ? stripInlineMarkdown(mdProfileMatch[3]) : undefined;
      return {
        author: candidate,
        inlineComment: rest && !isNoiseLine(rest) && !isRoleBadge(rest) ? rest : undefined,
      };
    }
  }

  const atMatch = line.match(/^(@[a-zA-Z0-9._\u0E00-\u0E7F]{2,40})(?:\s*[:：\-]\s*(.+))?$/);
  if (atMatch) {
    const candidate = atMatch[1].trim();
    if (!isBlockedUser(candidate)) {
      const rest = atMatch[2] ? stripInlineMarkdown(atMatch[2]) : undefined;
      return {
        author: candidate,
        inlineComment: rest && !isNoiseLine(rest) ? rest : undefined,
      };
    }
  }

  const colonMatch = line.match(
    /^([a-zA-Z0-9._\u0E00-\u0E7F][a-zA-Z0-9._ \u0E00-\u0E7F]{1,35})\s*[:：]\s+(.{2,})$/
  );
  if (colonMatch) {
    const candidate = colonMatch[1].trim();
    const rest = stripInlineMarkdown(colonMatch[2]);
    if (
      !isBlockedUser(candidate) &&
      !isRoleBadge(candidate) &&
      !/^(http|https|url|title|note|หมายเหตุ|ราคา|พิกัด|ลิงก์)$/i.test(candidate) &&
      rest &&
      !isNoiseLine(rest)
    ) {
      return { author: candidate, inlineComment: rest };
    }
  }

  return null;
}

function looksLikePlainUsername(line) {
  const cleaned = stripInlineMarkdown(line);
  if (!cleaned || cleaned.length < 2 || cleaned.length > 42) return false;
  if (isBlockedUser(cleaned) || isRoleBadge(cleaned) || isNoiseLine(cleaned)) return false;
  if (/[?!.,。！？]$/.test(cleaned)) return false;
  if (cleaned.includes('http://') || cleaned.includes('https://')) return false;
  const wordCount = cleaned.split(/\s+/).length;
  if (wordCount > 4) return false;
  return true;
}

export function parseRawWebTextToComments(rawText, meta = {}) {
  if (!rawText || !String(rawText).trim()) return [];

  const isFullWebPage = Boolean(meta.isFullWebPage);
  const normalizedTitle = meta.postTitle
    ? String(meta.postTitle).trim().toLowerCase().replace(/\s+/g, ' ')
    : '';

  // Step 1: Normalize line endings & strip r.jina.ai metadata lines
  const withoutMetaLines = String(rawText)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter((line) => !/^(URL Source|Title|Markdown Content|Published Time):/i.test(line.trim()));

  // Step 2: Crop footer lines FIRST so login walls / footers are cleanly removed before checking comment sections
  const footerCroppedLines = [];
  for (const line of withoutMetaLines) {
    if (FOOTER_CUTOFF_PATTERNS.some((p) => p.test(line.trim()))) {
      break;
    }
    footerCroppedLines.push(line);
  }

  // Step 3: Locate Comment Section Start Marker (separates post/video description above from real comments below)
  const markerIndex = footerCroppedLines.findIndex((line) => {
    const trimmed = line.trim();
    return COMMENT_SECTION_START_PATTERNS.some((p) => p.test(trimmed));
  });

  let croppedLines = footerCroppedLines;
  if (isFullWebPage) {
    // Full web pages without a rendered comment section marker only contain the post/video description
    if (markerIndex === -1) {
      return [];
    }
    croppedLines = footerCroppedLines.slice(markerIndex + 1);
  } else if (markerIndex !== -1) {
    const afterMarker = footerCroppedLines.slice(markerIndex + 1);
    const nonWhitespaceLen = afterMarker.join('').replace(/\s+/g, '').length;
    if (nonWhitespaceLen > 10) {
      croppedLines = afterMarker;
    }
  }

  const comments = [];
  const seenIds = new Set();

  let currentAuthor = null;
  let currentBuffer = [];
  let currentTime;

  const flushCurrent = () => {
    if (!currentAuthor || currentBuffer.length === 0) {
      currentAuthor = null;
      currentBuffer = [];
      currentTime = undefined;
      return;
    }

    const joined = currentBuffer
      .map((s) => s.trim())
      .filter(Boolean)
      .join(' ')
      .replace(/\s+/g, ' ')
      .trim();

    const normalizedJoined = joined.toLowerCase();
    const matchesPostTitle = Boolean(normalizedTitle && normalizedJoined === normalizedTitle);

    if (
      joined &&
      !isNoiseLine(joined) &&
      !matchesPostTitle &&
      normalizedJoined !== currentAuthor.toLowerCase()
    ) {
      const dedupeKey = hashCommentKey(currentAuthor, joined, meta.sourceUrl || '');
      if (!seenIds.has(dedupeKey)) {
        seenIds.add(dedupeKey);
        comments.push({
          id: dedupeKey,
          dedupeKey,
          author: currentAuthor,
          text: joined,
          intent: classifyIntent(joined),
          publishedAt: currentTime || '',
          platform: meta.platform || 'unknown',
          sourceUrl: meta.sourceUrl || '',
          postTitle: meta.postTitle || '',
        });
      }
    }

    currentAuthor = null;
    currentBuffer = [];
    currentTime = undefined;
  };

  for (let i = 0; i < croppedLines.length; i++) {
    const rawLine = croppedLines[i].trim();
    if (!rawLine) continue;

    // Crucial rule: timestamp/action directly under @username before comment body does NOT flush empty buffer;
    // it only captures currentTime, and flushes ONLY when currentBuffer already has comment text.
    if (isTimestampOrActionLine(rawLine)) {
      const stripped = stripInlineMarkdown(rawLine);
      if (
        !currentTime &&
        (/\d+/.test(stripped) || /เมื่อสักครู่|เมื่อวาน|just now|yesterday/i.test(stripped))
      ) {
        currentTime = stripped;
      }
      if (currentAuthor && currentBuffer.length > 0) {
        let nextIdx = i + 1;
        while (nextIdx < croppedLines.length && !croppedLines[nextIdx].trim()) {
          nextIdx++;
        }
        const nextLine = nextIdx < croppedLines.length ? croppedLines[nextIdx].trim() : '';
        if (!nextLine || !isTimestampOrActionLine(nextLine)) {
          flushCurrent();
        }
      }
      continue;
    }

    if (isNoiseLine(rawLine)) continue;

    if (currentAuthor && currentBuffer.length === 0 && isRoleBadge(rawLine)) {
      continue;
    }

    const detected = detectUserHeader(rawLine);
    if (detected) {
      flushCurrent();
      currentAuthor = detected.author;
      if (detected.inlineComment) {
        currentBuffer.push(detected.inlineComment);
      }
      continue;
    }

    if (!currentAuthor && looksLikePlainUsername(rawLine)) {
      let nextIdx = i + 1;
      while (nextIdx < croppedLines.length && !croppedLines[nextIdx].trim()) {
        nextIdx++;
      }
      const nextRaw = nextIdx < croppedLines.length ? croppedLines[nextIdx].trim() : '';
      if (nextRaw && !isTimestampOrActionLine(nextRaw)) {
        const cleanedAuthor = stripInlineMarkdown(rawLine);
        if (isRoleBadge(nextRaw) || !isNoiseLine(nextRaw)) {
          currentAuthor = cleanedAuthor;
          continue;
        }
      }
    }

    const cleanText = stripInlineMarkdown(rawLine);
    if (!cleanText || isNoiseLine(cleanText) || isRoleBadge(cleanText)) {
      continue;
    }

    if (currentAuthor) {
      currentBuffer.push(cleanText);
    }
  }

  flushCurrent();
  return comments;
}

export function deduplicateUsers(comments) {
  const map = new Map();
  for (const item of comments) {
    const key = String(item.author || '')
      .trim()
      .toLowerCase()
      .replace(/^@/, '');
    const existing = map.get(key);
    if (existing) {
      existing.duplicateCount += 1;
    } else {
      map.set(key, { ...item, duplicateCount: 1 });
    }
  }
  return Array.from(map.values());
}

function escapeCsvCell(val) {
  const str = String(val ?? '');
  if (/[",\n\r]/.test(str)) {
    return `"${str.replace(/"/g, '""')}"`;
  }
  return str;
}

export function exportCommentsToCsv(comments) {
  const headers = ['แพลตฟอร์ม', 'ชื่อผู้คอมเมนต์', 'ข้อความคอมเมนต์', 'หมวดหมู่เจตนา', 'เวลา', 'หัวข้อโพสต์', 'ลิงก์โพสต์'];
  const rows = comments.map((c) => [
    c.platform || '',
    c.author || '',
    c.text || '',
    c.intent || 'ทั่วไป',
    c.publishedAt || '',
    c.postTitle || '',
    c.sourceUrl || '',
  ]);
  const csvBody = [headers, ...rows].map((row) => row.map(escapeCsvCell).join(',')).join('\r\n');
  // UTF-8 BOM for Thai compatibility in Excel
  return `\uFEFF${csvBody}`;
}

export function formatCommentsForSheetsTsv(comments) {
  const headers = ['แพลตฟอร์ม', 'ชื่อผู้คอมเมนต์', 'ข้อความคอมเมนต์', 'หมวดหมู่เจตนา', 'เวลา', 'หัวข้อโพสต์', 'ลิงก์โพสต์'];
  const cleanCell = (v) => String(v ?? '').replace(/[\t\r\n]+/g, ' ');
  const rows = comments.map((c) => [
    cleanCell(c.platform),
    cleanCell(c.author),
    cleanCell(c.text),
    cleanCell(c.intent || 'ทั่วไป'),
    cleanCell(c.publishedAt),
    cleanCell(c.postTitle),
    cleanCell(c.sourceUrl),
  ]);
  return [headers, ...rows].map((row) => row.join('\t')).join('\n');
}
