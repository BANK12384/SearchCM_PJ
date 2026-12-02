/**
 * CommentTrack — Google Apps Script Backend (Code.gs)
 * ---------------------------------------------------
 * 1. สร้าง Google Sheets ใหม่ > เปิด Extensions > Apps Script > วางโค้ดนี้ลงใน Code.gs
 * 2. กด Run ฟังก์ชัน `setupSheets` ครั้งแรกเพื่อสร้าง 3 แท็บอัตโนมัติ
 * 3. กด Deploy > New deployment > Web app (Execute as: Me, Who has access: Anyone)
 * 4. คัดลอก Web App URL (/exec) ไปใส่ใน GitHub Secret `VITE_APPS_SCRIPT_URL` หรือในหน้าเว็บ
 * 5. เปิดเมนู Triggers (นาฬิกา) > Add Trigger > เลือก `checkCommentsCron` > Time-driven > Minutes timer > Every 5 minutes
 */

var SHEET_NAMES = {
  ALL_COMMENTS: 'AllComments',
  MONITORED_LINKS: 'MonitoredLinks',
  SEEN_COMMENTS: 'SeenComments',
};

var HEADERS = {
  AllComments: [
    'id',
    'scannedAt',
    'platform',
    'postUrl',
    'postTitle',
    'author',
    'commentText',
    'intent',
    'publishedAt',
    'dedupeKey',
  ],
  MonitoredLinks: [
    'id',
    'createdAt',
    'url',
    'platform',
    'title',
    'keywords',
    'notifyEmail',
    'intervalMinutes',
    'isActive',
    'lastCheckedAt',
    'lastStatus',
    'lastMessage',
  ],
  SeenComments: [
    'dedupeKey',
    'monitoredLinkId',
    'postUrl',
    'author',
    'commentText',
    'intent',
    'matchedKeyword',
    'seenAt',
  ],
};

function setupSheets() {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  Object.keys(HEADERS).forEach(function (name) {
    var sheet = ss.getSheetByName(name);
    if (!sheet) {
      sheet = ss.insertSheet(name);
    }
    var expected = HEADERS[name];
    if (sheet.getLastRow() === 0) {
      sheet.getRange(1, 1, 1, expected.length).setValues([expected]);
      sheet.getRange(1, 1, 1, expected.length).setFontWeight('bold').setBackground('#f1f5f9');
      sheet.setFrozenRows(1);
    }
  });
  return { ok: true, message: 'สร้างและตรวจสอบทั้ง 3 แท็บเรียบร้อยแล้ว' };
}

function getOrCreateSheet_(name) {
  var ss = SpreadsheetApp.getActiveSpreadsheet();
  var sheet = ss.getSheetByName(name);
  if (!sheet) {
    setupSheets();
    sheet = ss.getSheetByName(name);
  }
  return sheet;
}

function jsonOutput_(obj) {
  return ContentService.createTextOutput(JSON.stringify(obj)).setMimeType(
    ContentService.MimeType.JSON
  );
}

function sheetToObjects_(sheet) {
  var lastRow = sheet.getLastRow();
  var lastCol = sheet.getLastColumn();
  if (lastRow <= 1 || lastCol === 0) return [];
  var values = sheet.getRange(1, 1, lastRow, lastCol).getValues();
  var headers = values[0];
  var rows = [];
  for (var i = 1; i < values.length; i++) {
    var rowObj = { _rowIndex: i + 1 };
    var hasData = false;
    for (var c = 0; c < headers.length; c++) {
      var val = values[i][c];
      if (val !== '' && val !== null && val !== undefined) hasData = true;
      rowObj[headers[c]] = val instanceof Date ? val.toISOString() : val;
    }
    if (hasData) rows.push(rowObj);
  }
  return rows;
}

function doGet(e) {
  try {
    var params = (e && e.parameter) || {};
    var action = params.action || 'ping';

    if (action === 'ping') {
      return jsonOutput_({
        ok: true,
        service: 'CommentTrack GAS',
        timestamp: new Date().toISOString(),
      });
    }

    if (action === 'getWatchlist') {
      var linksSheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
      var seenSheet = getOrCreateSheet_(SHEET_NAMES.SEEN_COMMENTS);
      var links = sheetToObjects_(linksSheet);
      var seen = sheetToObjects_(seenSheet);

      var seenCounts = {};
      seen.forEach(function (item) {
        var lid = String(item.monitoredLinkId || '');
        if (lid) seenCounts[lid] = (seenCounts[lid] || 0) + 1;
      });

      var formatted = links.map(function (item) {
        return {
          id: String(item.id),
          createdAt: item.createdAt,
          url: String(item.url || ''),
          platform: String(item.platform || 'unknown'),
          title: String(item.title || ''),
          keywords: String(item.keywords || ''),
          notifyEmail: String(item.notifyEmail || ''),
          intervalMinutes: Number(item.intervalMinutes) || 15,
          isActive: item.isActive === true || String(item.isActive).toUpperCase() === 'TRUE',
          lastCheckedAt: item.lastCheckedAt || null,
          lastStatus: String(item.lastStatus || 'pending'),
          lastMessage: String(item.lastMessage || ''),
          seenCount: seenCounts[String(item.id)] || 0,
        };
      });

      return jsonOutput_({ ok: true, items: formatted });
    }

    if (action === 'getComments') {
      var source = params.source === 'seen' ? SHEET_NAMES.SEEN_COMMENTS : SHEET_NAMES.ALL_COMMENTS;
      var sheet = getOrCreateSheet_(source);
      var rows = sheetToObjects_(sheet);
      var linkId = params.linkId ? String(params.linkId) : '';
      if (linkId && source === SHEET_NAMES.SEEN_COMMENTS) {
        rows = rows.filter(function (r) {
          return String(r.monitoredLinkId) === linkId;
        });
      }
      var limit = Number(params.limit) || 500;
      rows.reverse();
      return jsonOutput_({ ok: true, items: rows.slice(0, limit) });
    }

    return jsonOutput_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err) });
  }
}

function doPost(e) {
  try {
    var raw = e && e.postData && e.postData.contents ? e.postData.contents : '{}';
    var body = JSON.parse(raw);
    var action = body.action || '';

    if (action === 'saveComments') {
      return jsonOutput_(handleSaveComments_(body.comments || []));
    }

    if (action === 'addWatchlist') {
      return jsonOutput_(handleAddWatchlist_(body));
    }

    if (action === 'updateWatchlist') {
      return jsonOutput_(handleUpdateWatchlist_(body));
    }

    if (action === 'toggleWatchlist') {
      return jsonOutput_(handleToggleWatchlist_(body));
    }

    if (action === 'deleteWatchlist') {
      return jsonOutput_(handleDeleteWatchlist_(body.id));
    }

    if (action === 'runCron') {
      var summary = checkCommentsCron(Boolean(body.force), body.linkId || null);
      return jsonOutput_({ ok: true, summary: summary });
    }

    if (action === 'scanUrl') {
      var scanResult = scanUrlServerSide_(body.url || '');
      return jsonOutput_(scanResult);
    }

    return jsonOutput_({ ok: false, error: 'Unknown action: ' + action });
  } catch (err) {
    return jsonOutput_({ ok: false, error: String(err) });
  }
}

function handleSaveComments_(comments) {
  var sheet = getOrCreateSheet_(SHEET_NAMES.ALL_COMMENTS);
  var existingRows = sheetToObjects_(sheet);
  var existingKeys = {};
  existingRows.forEach(function (r) {
    if (r.dedupeKey) existingKeys[String(r.dedupeKey)] = true;
  });

  var now = new Date().toISOString();
  var toAppend = [];

  comments.forEach(function (c) {
    var postUrl = String(c.sourceUrl || c.postUrl || '');
    var author = String(c.author || '').trim();
    var text = String(c.text || c.commentText || '').trim();
    if (!author || !text) return;

    var dedupeKey = String(c.dedupeKey || hashText_(postUrl + '|' + author.toLowerCase() + '|' + text.toLowerCase()));
    if (existingKeys[dedupeKey]) return;
    existingKeys[dedupeKey] = true;

    toAppend.push([
      Utilities.getUuid(),
      now,
      String(c.platform || detectPlatformGS_(postUrl)),
      postUrl,
      String(c.postTitle || ''),
      author,
      text,
      String(c.intent || classifyIntentGS_(text)),
      String(c.publishedAt || ''),
      dedupeKey,
    ]);
  });

  if (toAppend.length > 0) {
    sheet.getRange(sheet.getLastRow() + 1, 1, toAppend.length, HEADERS.AllComments.length).setValues(toAppend);
  }

  return { ok: true, savedCount: toAppend.length, totalSubmitted: comments.length };
}

function handleAddWatchlist_(body) {
  var cleaned = cleanSocialUrlGS_(body.url || '');
  if (!cleaned.valid) {
    return { ok: false, error: cleaned.error || 'URL ไม่ถูกต้อง' };
  }
  var notifyEmail = String(body.notifyEmail || '').trim();
  if (!notifyEmail) {
    return { ok: false, error: 'กรุณาระบุอีเมลรับแจ้งเตือน' };
  }

  var sheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
  var existing = sheetToObjects_(sheet);
  var interval = Number(body.intervalMinutes) || 15;
  var keywords = String(body.keywords || '').trim();
  var title = String(body.title || '').trim();
  var now = new Date().toISOString();

  for (var i = 0; i < existing.length; i++) {
    if (String(existing[i].url) === cleaned.cleanedUrl) {
      var rowIdx = existing[i]._rowIndex;
      sheet.getRange(rowIdx, 5).setValue(title || existing[i].title || '');
      sheet.getRange(rowIdx, 6).setValue(keywords);
      sheet.getRange(rowIdx, 7).setValue(notifyEmail);
      sheet.getRange(rowIdx, 8).setValue(interval);
      sheet.getRange(rowIdx, 9).setValue(true);
      return {
        ok: true,
        updated: true,
        item: {
          id: String(existing[i].id),
          createdAt: existing[i].createdAt,
          url: cleaned.cleanedUrl,
          platform: cleaned.platform,
          title: title || existing[i].title || '',
          keywords: keywords,
          notifyEmail: notifyEmail,
          intervalMinutes: interval,
          isActive: true,
          lastCheckedAt: existing[i].lastCheckedAt || null,
          lastStatus: existing[i].lastStatus || 'pending',
          lastMessage: existing[i].lastMessage || '',
        },
      };
    }
  }

  var id = Utilities.getUuid();
  var newRow = [
    id,
    now,
    cleaned.cleanedUrl,
    cleaned.platform,
    title,
    keywords,
    notifyEmail,
    interval,
    true,
    '',
    'pending',
    'รอตรวจสอบรอบถัดไป',
  ];
  sheet.appendRow(newRow);

  return {
    ok: true,
    updated: false,
    item: {
      id: id,
      createdAt: now,
      url: cleaned.cleanedUrl,
      platform: cleaned.platform,
      title: title,
      keywords: keywords,
      notifyEmail: notifyEmail,
      intervalMinutes: interval,
      isActive: true,
      lastCheckedAt: null,
      lastStatus: 'pending',
      lastMessage: 'รอตรวจสอบรอบถัดไป',
      seenCount: 0,
    },
  };
}

function handleUpdateWatchlist_(body) {
  var id = String(body.id || '');
  var sheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
  var rows = sheetToObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === id) {
      var r = rows[i]._rowIndex;
      if (body.title !== undefined) sheet.getRange(r, 5).setValue(String(body.title));
      if (body.keywords !== undefined) sheet.getRange(r, 6).setValue(String(body.keywords));
      if (body.notifyEmail !== undefined) sheet.getRange(r, 7).setValue(String(body.notifyEmail));
      if (body.intervalMinutes !== undefined) sheet.getRange(r, 8).setValue(Number(body.intervalMinutes) || 15);
      return { ok: true, id: id };
    }
  }
  return { ok: false, error: 'ไม่พบรายการที่ต้องการแก้ไข' };
}

function handleToggleWatchlist_(body) {
  var id = String(body.id || '');
  var sheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
  var rows = sheetToObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === id) {
      var current = rows[i].isActive === true || String(rows[i].isActive).toUpperCase() === 'TRUE';
      var nextState = body.isActive !== undefined ? Boolean(body.isActive) : !current;
      sheet.getRange(rows[i]._rowIndex, 9).setValue(nextState);
      return { ok: true, id: id, isActive: nextState };
    }
  }
  return { ok: false, error: 'ไม่พบรายการ' };
}

function handleDeleteWatchlist_(id) {
  var targetId = String(id || '');
  var sheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
  var rows = sheetToObjects_(sheet);
  for (var i = 0; i < rows.length; i++) {
    if (String(rows[i].id) === targetId) {
      sheet.deleteRow(rows[i]._rowIndex);
      return { ok: true, id: targetId };
    }
  }
  return { ok: false, error: 'ไม่พบรายการที่จะลบ' };
}

/**
 * ฟังก์ชัน Cron ทำงานอัตโนมัติทุก 5 นาที (ตั้งผ่าน Apps Script Triggers)
 */
function checkCommentsCron(force, targetLinkId) {
  var linksSheet = getOrCreateSheet_(SHEET_NAMES.MONITORED_LINKS);
  var seenSheet = getOrCreateSheet_(SHEET_NAMES.SEEN_COMMENTS);
  var links = sheetToObjects_(linksSheet);
  var seenRows = sheetToObjects_(seenSheet);

  var seenSet = {};
  seenRows.forEach(function (s) {
    if (s.dedupeKey) seenSet[String(s.dedupeKey)] = true;
  });

  var nowMs = Date.now();
  var nowIso = new Date(nowMs).toISOString();
  var summary = {
    checkedAt: nowIso,
    totalActive: 0,
    checkedCount: 0,
    newCommentsFound: 0,
    emailsSent: 0,
    details: [],
  };

  links.forEach(function (link) {
    var isActive = link.isActive === true || String(link.isActive).toUpperCase() === 'TRUE';
    if (!isActive && !targetLinkId) return;
    if (targetLinkId && String(link.id) !== String(targetLinkId)) return;

    summary.totalActive += 1;

    var intervalMs = (Number(link.intervalMinutes) || 15) * 60 * 1000;
    var lastCheckedMs = link.lastCheckedAt ? new Date(link.lastCheckedAt).getTime() : 0;
    var isDue = Boolean(force) || !lastCheckedMs || nowMs - lastCheckedMs >= intervalMs - 15000;

    if (!isDue) return;

    summary.checkedCount += 1;
    var scan = scanUrlServerSide_(link.url);
    var status = scan.status || 'ok';
    var message = scan.message || '';
    var newSeenRows = [];
    var matchedForEmail = [];

    if (scan.comments && scan.comments.length > 0) {
      scan.comments.forEach(function (c) {
        var cHash = hashText_(c.author.toLowerCase() + '|' + c.text.toLowerCase());
        var dedupeKey = link.id + '__' + cHash;
        if (seenSet[dedupeKey]) return;
        seenSet[dedupeKey] = true;

        var matchedKw = findMatchedKeywordGS_(c.text, link.keywords || '');
        var hasKeywordFilter = String(link.keywords || '').trim().length > 0;
        var shouldNotify = !hasKeywordFilter || Boolean(matchedKw);

        newSeenRows.push([
          dedupeKey,
          link.id,
          link.url,
          c.author,
          c.text,
          c.intent,
          matchedKw || '',
          nowIso,
        ]);

        if (shouldNotify) {
          matchedForEmail.push({
            author: c.author,
            text: c.text,
            intent: c.intent,
            matchedKeyword: matchedKw || 'ทุกคอมเมนต์ใหม่',
          });
        }
      });
    }

    if (newSeenRows.length > 0) {
      seenSheet
        .getRange(seenSheet.getLastRow() + 1, 1, newSeenRows.length, HEADERS.SeenComments.length)
        .setValues(newSeenRows);
      summary.newCommentsFound += newSeenRows.length;
    }

    if (matchedForEmail.length > 0 && link.notifyEmail) {
      sendEmailAlertGS_(link, matchedForEmail);
      summary.emailsSent += 1;
    }

    if (scan.title && !link.title) {
      linksSheet.getRange(link._rowIndex, 5).setValue(scan.title);
    }
    linksSheet.getRange(link._rowIndex, 10).setValue(nowIso);
    linksSheet.getRange(link._rowIndex, 11).setValue(status);
    linksSheet
      .getRange(link._rowIndex, 12)
      .setValue(
        message ||
          'สแกนพบ ' +
            (scan.comments ? scan.comments.length : 0) +
            ' คอมเมนต์ (ใหม่ ' +
            newSeenRows.length +
            ', แจ้งเตือน ' +
            matchedForEmail.length +
            ')'
      );

    summary.details.push({
      id: link.id,
      url: link.url,
      status: status,
      scanned: scan.comments ? scan.comments.length : 0,
      newCount: newSeenRows.length,
      emailedCount: matchedForEmail.length,
    });
  });

  return summary;
}

function sendEmailAlertGS_(link, comments) {
  var title = link.title || link.url;
  var subject = '[CommentTrack] พบ ' + comments.length + ' คอมเมนต์ใหม่: ' + title.slice(0, 60);
  var lines = [
    'พบคอมเมนต์ใหม่ที่ตรงเงื่อนไขจากระบบเฝ้าติดตาม 24 ชม. (CommentTrack)',
    'แพลตฟอร์ม: ' + link.platform,
    'โพสต์: ' + title,
    'ลิงก์: ' + link.url,
    'คีย์เวิร์ดที่ตั้งไว้: ' + (link.keywords || 'แจ้งเตือนทุกคอมเมนต์ใหม่'),
    '',
    'รายการคอมเมนต์ใหม่:',
  ];

  var htmlItems = '';
  comments.forEach(function (c, idx) {
    lines.push(
      idx + 1 + '. ' + c.author + ' [' + c.intent + '] (ตรงคำ: ' + c.matchedKeyword + '): ' + c.text
    );
    htmlItems +=
      '<li style="margin-bottom:10px;padding:10px;background:#f8fafc;border-radius:8px;border:1px solid #e2e8f0;">' +
      '<strong>' +
      escapeHtmlGS_(c.author) +
      '</strong> <span style="color:#0284c7;font-size:12px;">[' +
      escapeHtmlGS_(c.intent) +
      ']</span>' +
      '<div style="margin-top:4px;color:#0f172a;">' +
      escapeHtmlGS_(c.text) +
      '</div>' +
      '<div style="margin-top:4px;font-size:12px;color:#64748b;">เงื่อนไข: ' +
      escapeHtmlGS_(c.matchedKeyword) +
      '</div></li>';
  });

  var htmlBody =
    '<div style="font-family:sans-serif;max-width:600px;margin:0 auto;color:#0f172a;">' +
    '<h2 style="color:#0f172a;margin-bottom:4px;">CommentTrack — แจ้งเตือนคอมเมนต์ใหม่</h2>' +
    '<p style="color:#475569;margin-top:0;">พบ <strong>' +
    comments.length +
    '</strong> คอมเมนต์ใหม่บน <strong>' +
    escapeHtmlGS_(link.platform) +
    '</strong></p>' +
    '<p><a href="' +
    escapeHtmlGS_(link.url) +
    '" style="display:inline-block;padding:8px 14px;background:#2563eb;color:#ffffff;text-decoration:none;border-radius:6px;">เปิดดูโพสต์ต้นทาง</a></p>' +
    '<ul style="list-style:none;padding:0;">' +
    htmlItems +
    '</ul></div>';

  GmailApp.sendEmail(link.notifyEmail, subject, lines.join('\n'), {
    htmlBody: htmlBody,
    name: 'CommentTrack 24/7',
  });
}

function scanUrlServerSide_(rawUrl) {
  var cleaned = cleanSocialUrlGS_(rawUrl);
  if (!cleaned.valid) {
    return { ok: false, status: 'error', message: cleaned.error || 'URL ไม่ถูกต้อง', comments: [] };
  }

  var title = '';
  var comments = [];

  // Layer 1 & 2: YouTube oEmbed + Innertube comments (NEVER fallback to r.jina.ai which only has description)
  if (cleaned.platform === 'youtube' && cleaned.videoId) {
    try {
      var oembedRes = UrlFetchApp.fetch(
        'https://www.youtube.com/oembed?url=' + encodeURIComponent(cleaned.cleanedUrl) + '&format=json',
        { muteHttpExceptions: true }
      );
      if (oembedRes.getResponseCode() === 200) {
        var oembedJson = JSON.parse(oembedRes.getContentText());
        title = oembedJson.title || '';
      }
    } catch (e) {}

    try {
      var ytRes = fetchYouTubeCommentsGS_(cleaned.videoId);
      return {
        ok: true,
        status: ytRes.status || (ytRes.comments.length > 0 ? 'ok' : 'empty'),
        platform: cleaned.platform,
        cleanedUrl: cleaned.cleanedUrl,
        title: title || ytRes.title || cleaned.cleanedUrl,
        comments: ytRes.comments || [],
        message: ytRes.message || 'ดึงคอมเมนต์ YouTube สำเร็จ ' + (ytRes.comments ? ytRes.comments.length : 0) + ' รายการ',
      };
    } catch (errYt) {
      return {
        ok: false,
        status: 'error',
        platform: cleaned.platform,
        cleanedUrl: cleaned.cleanedUrl,
        title: title || cleaned.cleanedUrl,
        comments: [],
        message: 'ดึงคอมเมนต์ YouTube ไม่สำเร็จ: ' + String(errYt),
      };
    }
  }

  // TikTok direct API comment endpoint
  if (cleaned.platform === 'tiktok') {
    var ttRes = fetchTikTokCommentsGS_(cleaned.cleanedUrl);
    return {
      ok: true,
      status: ttRes.status,
      platform: cleaned.platform,
      cleanedUrl: cleaned.cleanedUrl,
      title: title || cleaned.cleanedUrl,
      comments: ttRes.comments || [],
      message: ttRes.message,
    };
  }

  // Layer 3: Web Page Reader via r.jina.ai (strict isFullWebPage = true so descriptions are never returned)
  try {
    var jinaUrl = 'https://r.jina.ai/' + cleaned.cleanedUrl;
    var res = UrlFetchApp.fetch(jinaUrl, {
      muteHttpExceptions: true,
      headers: { Accept: 'text/plain' },
    });
    var code = res.getResponseCode();
    var bodyText = res.getContentText() || '';

    var titleMatch = bodyText.match(/^Title:\s*(.+)$/m);
    if (!title && titleMatch) title = titleMatch[1].trim();

    comments = parseRawWebTextToCommentsGS_(bodyText, true);
    var looksBlocked =
      comments.length === 0 &&
      (cleaned.platform === 'facebook' ||
        cleaned.platform === 'instagram' ||
        /(log\s*in|sign\s*up|เข้าสู่ระบบ|สมัครใช้งาน|checkpoint|verify you are human)/i.test(bodyText));

    return {
      ok: true,
      status: comments.length > 0 ? 'ok' : looksBlocked ? 'login_wall' : code >= 400 ? 'warning' : 'empty',
      platform: cleaned.platform,
      cleanedUrl: cleaned.cleanedUrl,
      title: title,
      comments: comments,
      message:
        comments.length > 0
          ? 'สแกนพบ ' + comments.length + ' คอมเมนต์จริง'
          : looksBlocked
          ? 'โพสต์ติดหน้าล็อกอิน (Login Wall) — แนะนำใช้โหมดก๊อปข้อความจากหน้าเว็บ'
          : 'ไม่พบส่วนคอมเมนต์สาธารณะ (ระบบป้องกันไม่ให้นำ Description มาแสดงแทนคอมเมนต์)',
    };
  } catch (err) {
    return {
      ok: false,
      status: 'error',
      platform: cleaned.platform,
      cleanedUrl: cleaned.cleanedUrl,
      title: title,
      comments: [],
      message: 'สแกนไม่สำเร็จ: ' + String(err),
    };
  }
}

function extractBalancedJsonGS_(source, marker) {
  var src = String(source || '');
  var markerIdx = src.indexOf(marker);
  if (markerIdx === -1) return null;
  var startIdx = src.indexOf('{', markerIdx + marker.length);
  if (startIdx === -1) return null;

  var depth = 0;
  var inString = false;
  var escaped = false;
  for (var i = startIdx; i < src.length; i++) {
    var ch = src.charAt(i);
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
        } catch (e) {
          return null;
        }
      }
    }
  }
  return null;
}

function findContinuationTokenInNodeGS_(node) {
  if (!node || typeof node !== 'object') return null;
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) {
      var found = findContinuationTokenInNodeGS_(node[i]);
      if (found) return found;
    }
    return null;
  }
  if (node.continuationCommand && node.continuationCommand.token) {
    return node.continuationCommand.token;
  }
  if (node.nextContinuationData && node.nextContinuationData.continuation) {
    return node.nextContinuationData.continuation;
  }
  var keys = Object.keys(node);
  for (var j = 0; j < keys.length; j++) {
    var val = node[keys[j]];
    if (val && typeof val === 'object') {
      var nested = findContinuationTokenInNodeGS_(val);
      if (nested) return nested;
    }
  }
  return null;
}

function findYouTubeCommentTokenGS_(ytInitialData) {
  if (!ytInitialData || typeof ytInitialData !== 'object') {
    return { token: null, commentsDisabled: false };
  }

  var panels = ytInitialData.engagementPanels;
  if (Array.isArray(panels)) {
    for (var i = 0; i < panels.length; i++) {
      var renderer = panels[i] && panels[i].engagementPanelSectionListRenderer;
      if (!renderer) continue;
      if (
        renderer.panelIdentifier === 'engagement-panel-comments-section' ||
        renderer.targetId === 'engagement-panel-comments-section'
      ) {
        var subItems =
          renderer.header &&
          renderer.header.engagementPanelTitleHeaderRenderer &&
          renderer.header.engagementPanelTitleHeaderRenderer.menu &&
          renderer.header.engagementPanelTitleHeaderRenderer.menu.sortFilterSubMenuRenderer &&
          renderer.header.engagementPanelTitleHeaderRenderer.menu.sortFilterSubMenuRenderer.subMenuItems;
        if (Array.isArray(subItems) && subItems.length > 0) {
          var pref = subItems[1] || subItems[0];
          var menuTok =
            (pref && pref.serviceEndpoint && pref.serviceEndpoint.continuationCommand && pref.serviceEndpoint.continuationCommand.token) ||
            (subItems[0] && subItems[0].serviceEndpoint && subItems[0].serviceEndpoint.continuationCommand && subItems[0].serviceEndpoint.continuationCommand.token);
          if (menuTok) return { token: menuTok, commentsDisabled: false };
        }
        var pTok = findContinuationTokenInNodeGS_(renderer.content);
        if (pTok) return { token: pTok, commentsDisabled: false };
      }
    }
  }

  var contents =
    ytInitialData.contents &&
    ytInitialData.contents.twoColumnWatchNextResults &&
    ytInitialData.contents.twoColumnWatchNextResults.results &&
    ytInitialData.contents.twoColumnWatchNextResults.results.results &&
    ytInitialData.contents.twoColumnWatchNextResults.results.results.contents;
  if (Array.isArray(contents)) {
    for (var k = 0; k < contents.length; k++) {
      var section = contents[k] && contents[k].itemSectionRenderer;
      if (!section) continue;
      if (section.sectionIdentifier === 'comment-item-section' || section.targetId === 'comments-section') {
        var sTok = findContinuationTokenInNodeGS_(section.contents);
        if (sTok) return { token: sTok, commentsDisabled: false };
        if (/ปิด|turned off|disabled/i.test(JSON.stringify(section.contents || []))) {
          return { token: null, commentsDisabled: true };
        }
      }
    }
  }

  return { token: null, commentsDisabled: false };
}

function fetchYouTubeCommentsGS_(videoId) {
  var watchRes = UrlFetchApp.fetch('https://www.youtube.com/watch?v=' + videoId + '&hl=th&gl=TH', {
    muteHttpExceptions: true,
    headers: {
      'Accept-Language': 'th-TH,th;q=0.9,en;q=0.8',
      'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      Cookie: 'CONSENT=YES+cb.20210328-17-p0.en+FX+667',
    },
  });
  var html = watchRes.getContentText() || '';
  var playerRes = extractBalancedJsonGS_(html, 'var ytInitialPlayerResponse =') || extractBalancedJsonGS_(html, 'ytInitialPlayerResponse =');
  var ytInitialData = extractBalancedJsonGS_(html, 'var ytInitialData =') || extractBalancedJsonGS_(html, 'ytInitialData =');

  var title = playerRes && playerRes.videoDetails && playerRes.videoDetails.title ? playerRes.videoDetails.title : '';
  var tokenInfo = findYouTubeCommentTokenGS_(ytInitialData);

  if (tokenInfo.commentsDisabled) {
    return { status: 'comments_disabled', title: title, comments: [], message: 'คลิปนี้ปิดการแสดงความคิดเห็น' };
  }
  if (!tokenInfo.token) {
    return { status: 'empty', title: title, comments: [], message: 'ไม่พบส่วนคอมเมนต์ของวิดีโอนี้' };
  }

  var apiKeyMatch = html.match(/"INNERTUBE_API_KEY":"([^"]+)"/);
  var clientVerMatch = html.match(/"clientVersion":"([^"]+)"/);
  var endpoint = 'https://www.youtube.com/youtubei/v1/next?prettyPrint=false' + (apiKeyMatch ? '&key=' + apiKeyMatch[1] : '');
  var clientVersion = clientVerMatch ? clientVerMatch[1] : '2.20241120.01.00';

  var results = [];
  var seen = {};
  var currentToken = tokenInfo.token;
  var hops = 0;

  while (currentToken && hops < 3 && results.length < 40) {
    hops += 1;
    var apiRes = UrlFetchApp.fetch(endpoint, {
      method: 'post',
      contentType: 'application/json',
      payload: JSON.stringify({
        context: { client: { clientName: 'WEB', clientVersion: clientVersion, hl: 'th', gl: 'TH' } },
        continuation: currentToken,
      }),
      muteHttpExceptions: true,
    });
    var data = JSON.parse(apiRes.getContentText() || '{}');
    var beforeCount = results.length;
    collectYouTubeComments_(data, results, seen);

    var nextTok = null;
    var eps = data.onResponseReceivedEndpoints || [];
    for (var e = 0; e < eps.length; e++) {
      var reloadItems = eps[e] && eps[e].reloadContinuationItemsCommand && eps[e].reloadContinuationItemsCommand.continuationItems;
      if (Array.isArray(reloadItems)) {
        if (results.length === beforeCount) {
          for (var r = 0; r < reloadItems.length; r++) {
            var subs =
              reloadItems[r] &&
              reloadItems[r].commentsHeaderRenderer &&
              reloadItems[r].commentsHeaderRenderer.sortMenu &&
              reloadItems[r].commentsHeaderRenderer.sortMenu.sortFilterSubMenuRenderer &&
              reloadItems[r].commentsHeaderRenderer.sortMenu.sortFilterSubMenuRenderer.subMenuItems;
            if (Array.isArray(subs) && subs.length > 0) {
              var p = subs[1] || subs[0];
              nextTok = (p && p.serviceEndpoint && p.serviceEndpoint.continuationCommand && p.serviceEndpoint.continuationCommand.token) || null;
            }
          }
        }
        if (!nextTok) nextTok = findContinuationTokenInNodeGS_(reloadItems);
      }
      var appendItems = eps[e] && eps[e].appendContinuationItemsAction && eps[e].appendContinuationItemsAction.continuationItems;
      if (!nextTok && Array.isArray(appendItems)) {
        nextTok = findContinuationTokenInNodeGS_(appendItems);
      }
    }

    if (!nextTok || nextTok === currentToken) break;
    currentToken = nextTok;
  }

  return {
    status: results.length > 0 ? 'ok' : 'empty',
    title: title,
    comments: results,
    message: results.length > 0 ? 'ดึงคอมเมนต์ YouTube จริงสำเร็จ ' + results.length + ' รายการ' : 'ยังไม่พบคอมเมนต์ในวิดีโอนี้',
  };
}

function fetchTikTokCommentsGS_(cleanedUrl) {
  try {
    var idMatch = String(cleanedUrl).match(/\/video\/(\d+)/);
    if (!idMatch) {
      return {
        status: 'login_wall',
        comments: [],
        message: 'ไม่พบรหัสวิดีโอ TikTok — แนะนำใช้โหมดก๊อปวางข้อความคอมเมนต์',
      };
    }
    var apiUrl = 'https://www.tiktok.com/api/comment/list/?aid=1988&app_language=th-TH&app_name=tiktok_web&aweme_id=' + idMatch[1] + '&count=50&cursor=0';
    var res = UrlFetchApp.fetch(apiUrl, {
      muteHttpExceptions: true,
      headers: {
        Referer: cleanedUrl,
        'User-Agent': 'Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36',
      },
    });
    if (res.getResponseCode() !== 200) {
      return { status: 'login_wall', comments: [], message: 'TikTok บล็อกการดึงอัตโนมัติ — กรุณาใช้โหมดก๊อปวาง' };
    }
    var data = JSON.parse(res.getContentText() || '{}');
    var list = Array.isArray(data.comments) ? data.comments : [];
    var out = [];
    list.forEach(function (c) {
      var author = (c.user && (c.user.nickname || (c.user.unique_id ? '@' + c.user.unique_id : ''))) || '';
      var text = String(c.text || '').trim();
      if (author && text) {
        out.push({ author: author.trim(), text: text, intent: classifyIntentGS_(text) });
      }
    });
    return {
      status: out.length > 0 ? 'ok' : 'login_wall',
      comments: out,
      message: out.length > 0 ? 'ดึงคอมเมนต์ TikTok จริงสำเร็จ ' + out.length + ' รายการ' : 'TikTok ติด Login Wall — กรุณาใช้โหมดก๊อปวาง',
    };
  } catch (e) {
    return { status: 'login_wall', comments: [], message: 'TikTok ติด Login Wall — กรุณาใช้โหมดก๊อปวาง' };
  }
}

function collectYouTubeComments_(node, out, seen) {
  if (!node || typeof node !== 'object') return;
  if (Array.isArray(node)) {
    for (var i = 0; i < node.length; i++) collectYouTubeComments_(node[i], out, seen);
    return;
  }

  if (node.commentRenderer) {
    var cr = node.commentRenderer;
    var author = cr.authorText && cr.authorText.simpleText ? cr.authorText.simpleText : '';
    var text = '';
    if (cr.contentText && Array.isArray(cr.contentText.runs)) {
      text = cr.contentText.runs
        .map(function (r) {
          return r.text || '';
        })
        .join('');
    }
    if (author && text) {
      var key = author + '|' + text;
      if (!seen[key]) {
        seen[key] = true;
        out.push({ author: author.trim(), text: text.trim(), intent: classifyIntentGS_(text) });
      }
    }
  }

  if (node.commentEntityPayload) {
    var ep = node.commentEntityPayload;
    var a2 = ep.author && ep.author.displayName ? ep.author.displayName : '';
    var t2 = ep.properties && ep.properties.content && ep.properties.content.content ? ep.properties.content.content : '';
    if (a2 && t2) {
      var k2 = a2 + '|' + t2;
      if (!seen[k2]) {
        seen[k2] = true;
        out.push({ author: a2.trim(), text: t2.trim(), intent: classifyIntentGS_(t2) });
      }
    }
  }

  var keys = Object.keys(node);
  for (var j = 0; j < keys.length; j++) {
    collectYouTubeComments_(node[keys[j]], out, seen);
  }
}

function cleanSocialUrlGS_(rawInput) {
  var original = String(rawInput || '').trim();
  if (!original) return { valid: false, error: 'URL ว่างเปล่า' };
  if (!/^https?:\/\//i.test(original)) original = 'https://' + original;

  var match = original.match(/^(https?:\/\/)([^/?#]+)([^?#]*)(\?[^#]*)?/i);
  if (!match) return { valid: false, error: 'รูปแบบ URL ไม่ถูกต้อง' };

  var host = match[2].toLowerCase().replace(/^(www\.|m\.|web\.|vm\.|vt\.)/, '');
  var platform = detectPlatformGS_(host);
  var path = match[3] || '';
  var queryStr = match[4] ? match[4].slice(1) : '';
  var allowed = {
    youtube: { v: true, list: true },
    facebook: { story_fbid: true, id: true, fbid: true, v: true, set: true },
    instagram: {},
    tiktok: {},
    unknown: { id: true, v: true, p: true },
  }[platform];

  var kept = [];
  var videoId = '';
  if (queryStr) {
    queryStr.split('&').forEach(function (pair) {
      var eq = pair.indexOf('=');
      var k = eq >= 0 ? pair.slice(0, eq) : pair;
      var v = eq >= 0 ? pair.slice(eq + 1) : '';
      if (allowed[k.toLowerCase()]) {
        kept.push(k + '=' + v);
        if (k.toLowerCase() === 'v') videoId = decodeURIComponent(v);
      }
    });
  }

  if (platform === 'youtube' && !videoId) {
    if (host === 'youtu.be') {
      videoId = path.replace(/^\/+/, '').split('/')[0];
    } else {
      var m = path.match(/^\/(?:shorts|embed|live|v)\/([a-zA-Z0-9_-]{11})/);
      if (m) videoId = m[1];
    }
  }

  var cleanedUrl = match[1] + match[2] + path + (kept.length > 0 ? '?' + kept.join('&') : '');
  if (platform === 'youtube' && host === 'youtu.be' && videoId) {
    cleanedUrl = 'https://www.youtube.com/watch?v=' + videoId;
  }

  return { valid: true, cleanedUrl: cleanedUrl, platform: platform, videoId: videoId };
}

function detectPlatformGS_(urlOrHost) {
  var s = String(urlOrHost || '').toLowerCase();
  if (s.indexOf('youtube.com') !== -1 || s.indexOf('youtu.be') !== -1) return 'youtube';
  if (s.indexOf('instagram.com') !== -1 || s.indexOf('instagr.am') !== -1) return 'instagram';
  if (s.indexOf('tiktok.com') !== -1) return 'tiktok';
  if (s.indexOf('facebook.com') !== -1 || s.indexOf('fb.watch') !== -1 || s.indexOf('fb.com') !== -1) return 'facebook';
  return 'unknown';
}

function classifyIntentGS_(text) {
  var s = String(text || '');
  if (/(สนใจ|ราคา|เท่าไหร่|เท่าไร|กี่บาท|\bcf\b|สั่งซื้อ|พิกัด|ลิงก์|พร้อมส่ง|มีของ|ทักแชท|อินบ็อก|inbox|\bdm\b|\?)/i.test(s)) {
    return 'สนใจ/สอบถาม';
  }
  if (/(?:^|\s)@[a-zA-Z0-9._\u0E00-\u0E7F]{2,}/.test(s)) {
    return 'แท็กเพื่อน';
  }
  return 'ทั่วไป';
}

function findMatchedKeywordGS_(text, keywordsCsv) {
  var list = String(keywordsCsv || '')
    .split(',')
    .map(function (k) {
      return k.trim();
    })
    .filter(Boolean);
  var lower = String(text || '').toLowerCase();
  for (var i = 0; i < list.length; i++) {
    if (lower.indexOf(list[i].toLowerCase()) !== -1) return list[i];
  }
  return '';
}

function parseRawWebTextToCommentsGS_(rawText, isFullWebPage) {
  if (!rawText) return [];
  var metaStripped = String(rawText)
    .replace(/\r\n/g, '\n')
    .split('\n')
    .filter(function (l) {
      return !/^(URL Source|Title|Markdown Content|Published Time):/i.test(l.trim());
    });

  // Crop footer first
  var footerCropped = [];
  for (var f = 0; f < metaStripped.length; f++) {
    if (/^(@?Shared by\b|See more on Facebook|Log in or sign up|Log in to Instagram|Sign up for TikTok|เข้าสู่ระบบหรือสมัครใช้งาน|ดูเพิ่มเติมบน Facebook|More posts from|Related videos)/i.test(metaStripped[f].trim())) {
      break;
    }
    footerCropped.push(metaStripped[f]);
  }

  // Locate comment section start marker
  var markerIdx = -1;
  var markerPatterns = [
    /^@?All reactions:?$/i,
    /^ความรู้สึกทั้งหมด:?$/i,
    /^Most relevant$/i,
    /^เกี่ยวข้องมากที่สุด$/i,
    /^All comments$/i,
    /^ความคิดเห็นทั้งหมด$/i,
    /^Top comments$/i,
    /^Sort by$/i,
    /^จัดเรียงตาม$/i,
    /^(?:#{1,4}\s*)?(?:[\d.,]+\s*[KkMm]?\s+)?(?:Comments|ความคิดเห็น)(?:\s*\(?[\d.,]+\)?)?$/i,
  ];
  for (var m = 0; m < footerCropped.length; m++) {
    var trimmedM = footerCropped[m].trim();
    if (markerPatterns.some(function (p) { return p.test(trimmedM); })) {
      markerIdx = m;
      break;
    }
  }

  var lines = footerCropped;
  if (isFullWebPage) {
    if (markerIdx === -1) return [];
    lines = footerCropped.slice(markerIdx + 1);
  } else if (markerIdx !== -1) {
    var afterLines = footerCropped.slice(markerIdx + 1);
    if (afterLines.join('').replace(/\s+/g, '').length > 10) {
      lines = afterLines;
    }
  }

  var results = [];
  var seen = {};
  var currentAuthor = null;
  var buffer = [];

  function flush() {
    if (!currentAuthor || buffer.length === 0) {
      currentAuthor = null;
      buffer = [];
      return;
    }
    var text = buffer.join(' ').replace(/\s+/g, ' ').trim();
    if (text && text.length >= 2) {
      var key = currentAuthor.toLowerCase() + '|' + text.toLowerCase();
      if (!seen[key]) {
        seen[key] = true;
        results.push({ author: currentAuthor, text: text, intent: classifyIntentGS_(text) });
      }
    }
    currentAuthor = null;
    buffer = [];
  }

  for (var i = 0; i < lines.length; i++) {
    var line = lines[i].trim();
    if (!line) continue;
    if (/^(\[?!\[.*Image|@?Join$|@?All reactions:|@?\d+\s+of\s+\d+|@?Password$)/i.test(line)) continue;
    if (/^[\d.,]+\s*[KkMmBb]?\s*(การแชร์|แชร์|ถูกใจ|ความคิดเห็น|ผู้ติดตาม|shares?|likes?|comments?|views?|subscribers?)$/i.test(line)) continue;
    if (/^(ถูกใจ|ตอบกลับ|แชร์|ดูการตอบกลับ|ดูเพิ่มเติม|ติดตาม|กำลังติดตาม|like|reply|share|view replies|subscribe|subscribed)$/i.test(line)) {
      if (currentAuthor && buffer.length > 0) flush();
      continue;
    }
    if (/^\d+\s*(วินาที|นาที|ชั่วโมง|วัน|สัปดาห์|s|m|h|d|w)(\s+ago|ที่แล้ว)?$/i.test(line)) {
      if (currentAuthor && buffer.length > 0) flush();
      continue;
    }
    if (/^(แฟนตัวยง|ผู้เขียน|ผู้สร้าง|top fan|author|creator|pinned|ปักหมุดแล้ว)$/i.test(line)) continue;

    var mdUser = line.match(/^\[([^\]]{2,55})\]\((https?:\/\/[^)]+)\)(?:\s+(.*))?$/);
    if (mdUser && !/\/(login|signup|sharer|hashtag|help|policies)\b/i.test(mdUser[2])) {
      flush();
      currentAuthor = mdUser[1].trim();
      if (mdUser[3]) buffer.push(mdUser[3].replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim());
      continue;
    }

    var atUser = line.match(/^(@[a-zA-Z0-9._\u0E00-\u0E7F]{2,40})(?:\s*[:：\-]\s*(.+))?$/);
    if (atUser) {
      flush();
      currentAuthor = atUser[1].trim();
      if (atUser[2]) buffer.push(atUser[2].trim());
      continue;
    }

    if (currentAuthor) {
      var clean = line.replace(/\[!\[[^\]]*\]\([^)]*\)\]\([^)]*\)/g, '').replace(/\[([^\]]+)\]\([^)]+\)/g, '$1').trim();
      if (clean) buffer.push(clean);
    }
  }
  flush();
  return results;
}

function hashText_(str) {
  var bytes = Utilities.computeDigest(Utilities.DigestAlgorithm.SHA_256, str, Utilities.Charset.UTF_8);
  return bytes
    .slice(0, 12)
    .map(function (b) {
      var v = (b < 0 ? b + 256 : b).toString(16);
      return v.length === 1 ? '0' + v : v;
    })
    .join('');
}

function escapeHtmlGS_(str) {
  return String(str || '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}
