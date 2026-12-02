import React, { useEffect, useMemo, useState } from 'react';
import {
  AlertTriangle,
  BellRing,
  Check,
  CheckCircle2,
  ClipboardCopy,
  Clock,
  Cloud,
  Code2,
  Copy,
  Database,
  Download,
  ExternalLink,
  FileSpreadsheet,
  Filter,
  Globe,
  HardDrive,
  Link2,
  Loader2,
  Mail,
  MessageSquareText,
  Play,
  Plus,
  RefreshCw,
  Search,
  Sparkles,
  Trash2,
  UserCheck,
  Users,
  Wand2,
} from 'lucide-react';
import { cleanSocialUrl, extractUrlsFromMultiline } from './utils/urlCleaner.js';
import {
  deduplicateUsers,
  exportCommentsToCsv,
  formatCommentsForSheetsTsv,
  parseRawWebTextToComments,
} from './utils/commentParser.js';
import { scanBatchUrls } from './services/scannerService.js';
import {
  addWatchlistItem,
  deleteWatchlistItem,
  fetchWatchlist,
  getConfiguredAppsScriptUrl,
  getEnvAppsScriptUrl,
  pingAppsScript,
  runCronNow,
  saveCommentsToBackend,
  setConfiguredAppsScriptUrl,
  toggleWatchlistItem,
} from './services/appsScriptClient.js';
import codeGsSource from '../apps-script/Code.gs?raw';

const PLATFORM_META = {
  facebook: {
    label: 'Facebook',
    badgeClass: 'bg-blue-50 text-blue-700 border-blue-200',
  },
  instagram: {
    label: 'Instagram',
    badgeClass: 'bg-pink-50 text-pink-700 border-pink-200',
  },
  tiktok: {
    label: 'TikTok',
    badgeClass: 'bg-slate-900 text-white border-slate-800',
  },
  youtube: {
    label: 'YouTube',
    badgeClass: 'bg-red-50 text-red-700 border-red-200',
  },
  unknown: {
    label: 'เว็บทั่วไป',
    badgeClass: 'bg-slate-100 text-slate-700 border-slate-200',
  },
};

const INTENT_META = {
  'สนใจ/สอบถาม': 'bg-emerald-50 text-emerald-700 border-emerald-200',
  แท็กเพื่อน: 'bg-amber-50 text-amber-700 border-amber-200',
  ทั่วไป: 'bg-slate-100 text-slate-600 border-slate-200',
};

const SAMPLE_URLS = [
  'https://www.youtube.com/watch?v=dQw4w9WgXcQ&si=abc123&utm_source=share',
  'https://www.instagram.com/p/C8example/?igsh=MzRlODBiNWFlZA==',
  'https://www.tiktok.com/@brand_th/video/7345678901234567890?is_from_webapp=1&sender_device=pc',
  'https://www.facebook.com/permalink.php?story_fbid=123456789&id=987654321&fbclid=IwAR3xyz',
].join('\n');

const SAMPLE_RAW_PASTE = `All reactions:
1.2K
125 การแชร์
@Join
[![Image 1](https://example.com/avatar.jpg)](https://www.facebook.com/user1)
[Natcha Beauty](https://www.facebook.com/natcha.beauty)
แฟนตัวยง
สนใจเซ็ตนี้ค่ะ ราคาเท่าไหร่คะ มีโปรส่งฟรีไหม?
ถูกใจ · ตอบกลับ · 5 นาทีที่แล้ว

@somchai_review
2h
ตัวนี้ใช้ดีมากครับ @plai_fah ลองดูเลย
Reply

[Kittipong Shop](https://www.facebook.com/kittipong.shop)
CF 2 กล่องครับ พร้อมส่งไหม
1 ชม.
ถูกใจ
ตอบกลับ

@minnie_skincare: ขอพิกัดร้านหน่อยค่ะ ลิ้งค์อยู่ตรงไหนเอ่ย
15 นาทีที่แล้ว

Shared by CommentTrack Demo
See more on Facebook`;

const DEFAULT_CHECKLIST = [
  { id: 'c1', label: 'รัน setupSheets() แล้ว เห็นครบ 3 แท็บ (AllComments, MonitoredLinks, SeenComments)' },
  { id: 'c2', label: 'Deploy Apps Script Web App ตั้งสิทธิ์เป็น Anyone และคัดลอก URL ลงท้าย /exec' },
  { id: 'c3', label: 'ตั้ง Time-driven Trigger รัน checkCommentsCron ทุก 5 นาทีแล้ว' },
  { id: 'c4', label: 'ตั้งค่า base: "/SearchCM_PJ/" ใน vite.config.js ตรงกับชื่อ GitHub Repository' },
  { id: 'c5', label: 'เพิ่ม Secret VITE_APPS_SCRIPT_URL ใน GitHub Settings > Actions แล้ว' },
  { id: 'c6', label: 'เปลี่ยน GitHub Pages Source เป็น GitHub Actions และ Workflow ขึ้นสีเขียว' },
];

function highlightText(text, query) {
  const str = String(text || '');
  const q = String(query || '').trim();
  if (!q) return str;
  const escaped = q.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const regex = new RegExp(`(${escaped})`, 'gi');
  const parts = str.split(regex);
  return parts.map((part, idx) =>
    part.toLowerCase() === q.toLowerCase() ? (
      <mark key={idx} className="rounded bg-yellow-200 px-0.5 text-slate-900">
        {part}
      </mark>
    ) : (
      part
    )
  );
}

function formatDateTime(iso) {
  if (!iso) return 'ยังไม่เคยเช็ค';
  try {
    return new Date(iso).toLocaleString('th-TH', {
      dateStyle: 'short',
      timeStyle: 'short',
    });
  } catch {
    return iso;
  }
}

export default function App() {
  const [activeTab, setActiveTab] = useState('scanner');
  const [scanMode, setScanMode] = useState('urls'); // 'urls' | 'paste'

  // Apps Script Config
  const [gasUrlInput, setGasUrlInput] = useState(() => getConfiguredAppsScriptUrl());
  const [connectedGasUrl, setConnectedGasUrl] = useState(() => getConfiguredAppsScriptUrl());
  const [pingStatus, setPingStatus] = useState(null);
  const [isPinging, setIsPinging] = useState(false);

  // Batch URL Scanner state
  const [urlsText, setUrlsText] = useState('');
  const [isScanning, setIsScanning] = useState(false);
  const [postResults, setPostResults] = useState([]);
  const [comments, setComments] = useState([]);
  const [autoSaveSheets, setAutoSaveSheets] = useState(true);
  const [isSavingComments, setIsSavingComments] = useState(false);

  // Copy-Paste Scanner state
  const [pasteSourceUrl, setPasteSourceUrl] = useState('');
  const [pastePostTitle, setPastePostTitle] = useState('');
  const [rawPasteText, setRawPasteText] = useState('');

  // Filter & Table state
  const [searchQuery, setSearchQuery] = useState('');
  const [intentFilter, setIntentFilter] = useState('all');
  const [platformFilter, setPlatformFilter] = useState('all');
  const [dedupeByUser, setDedupeByUser] = useState(false);

  // Watchlist state
  const [watchlist, setWatchlist] = useState([]);
  const [isLoadingWatchlist, setIsLoadingWatchlist] = useState(false);
  const [watchUrl, setWatchUrl] = useState('');
  const [watchTitle, setWatchTitle] = useState('');
  const [watchKeywords, setWatchKeywords] = useState('สนใจ, ราคา, CF');
  const [watchEmail, setWatchEmail] = useState('');
  const [watchInterval, setWatchInterval] = useState(15);
  const [isSubmittingWatch, setIsSubmittingWatch] = useState(false);
  const [isRunningCron, setIsRunningCron] = useState(false);
  const [cronResult, setCronResult] = useState(null);

  // Setup checklist & copy state
  const [checkedSteps, setCheckedSteps] = useState(() => {
    try {
      const saved = localStorage.getItem('commenttrack_checklist');
      return saved ? JSON.parse(saved) : {};
    } catch {
      return {};
    }
  });
  const [copiedCode, setCopiedCode] = useState(false);
  const [toast, setToast] = useState(null);

  const showToast = (message, type = 'success') => {
    setToast({ message, type, id: Date.now() });
  };

  useEffect(() => {
    if (!toast) return undefined;
    const timer = setTimeout(() => setToast(null), 4000);
    return () => clearTimeout(timer);
  }, [toast]);

  const loadWatchlistData = async () => {
    setIsLoadingWatchlist(true);
    try {
      const res = await fetchWatchlist();
      setWatchlist(res.items || []);
    } catch (err) {
      showToast(err.message || 'โหลด Watchlist ไม่สำเร็จ', 'error');
    } finally {
      setIsLoadingWatchlist(false);
    }
  };

  useEffect(() => {
    loadWatchlistData();
  }, [connectedGasUrl]);

  const cleanedUrlPreviews = useMemo(() => {
    const rawList = extractUrlsFromMultiline(urlsText);
    return rawList.map((u) => cleanSocialUrl(u));
  }, [urlsText]);

  const watchUrlPreview = useMemo(() => {
    if (!watchUrl.trim()) return null;
    return cleanSocialUrl(watchUrl);
  }, [watchUrl]);

  const handleBatchScan = async () => {
    const rawUrls = extractUrlsFromMultiline(urlsText);
    if (rawUrls.length === 0) {
      showToast('กรุณาวางลิงก์อย่างน้อย 1 ลิงก์', 'error');
      return;
    }

    setIsScanning(true);
    setPostResults([]);
    const collectedComments = [];

    try {
      const results = await scanBatchUrls(rawUrls);
      setPostResults(results);
      for (const r of results) {
        if (r.comments && r.comments.length > 0) {
          collectedComments.push(...r.comments);
        }
      }

      setComments((prev) => {
        const map = new Map();
        for (const item of [...collectedComments, ...prev]) {
          map.set(item.dedupeKey, item);
        }
        return Array.from(map.values());
      });

      if (collectedComments.length > 0 && autoSaveSheets && connectedGasUrl) {
        try {
          const saved = await saveCommentsToBackend(collectedComments);
          showToast(
            `สแกนสำเร็จ ${collectedComments.length} คอมเมนต์ (บันทึกลง Google Sheets เพิ่ม ${saved.savedCount} รายการ)`
          );
        } catch (err) {
          showToast(`สแกนพบ ${collectedComments.length} คอมเมนต์ แต่บันทึกชีตไม่สำเร็จ: ${err.message}`, 'error');
        }
      } else {
        showToast(`สแกนเสร็จสิ้นจาก ${results.length} ลิงก์ — พบ ${collectedComments.length} คอมเมนต์`);
      }
    } finally {
      setIsScanning(false);
    }
  };

  const handleParseRawPaste = async () => {
    if (!rawPasteText.trim()) {
      showToast('กรุณาวางข้อความจากหน้าเว็บที่ต้องการคัดกรอง', 'error');
      return;
    }

    const cleaned = pasteSourceUrl.trim() ? cleanSocialUrl(pasteSourceUrl) : null;
    const platform = cleaned?.valid ? cleaned.platform : 'unknown';
    const sourceUrl = cleaned?.valid ? cleaned.cleanedUrl : pasteSourceUrl.trim() || 'copy-paste://manual';
    const title = pastePostTitle.trim() || (cleaned?.valid ? cleaned.cleanedUrl : 'ข้อความที่วางจากหน้าเว็บ');

    const parsed = parseRawWebTextToComments(rawPasteText, {
      platform,
      sourceUrl,
      postTitle: title,
    });

    if (parsed.length === 0) {
      showToast('ไม่พบคอมเมนต์ที่เข้าเงื่อนไข ลองตรวจดูรูปแบบชื่อผู้เม้นต์หรือวางตัวอย่างเพื่อทดสอบ', 'error');
      return;
    }

    setComments((prev) => {
      const map = new Map();
      for (const item of [...parsed, ...prev]) {
        map.set(item.dedupeKey, item);
      }
      return Array.from(map.values());
    });

    setPostResults((prev) => [
      {
        originalUrl: sourceUrl,
        cleanedUrl: sourceUrl,
        platform,
        strippedParams: cleaned?.strippedParams || [],
        status: 'ok',
        message: `คัดกรองจากโหมด Copy & Paste สำเร็จ ${parsed.length} คอมเมนต์`,
        title,
        comments: parsed,
      },
      ...prev.filter((p) => p.cleanedUrl !== sourceUrl),
    ]);

    if (autoSaveSheets && connectedGasUrl) {
      try {
        const saved = await saveCommentsToBackend(parsed);
        showToast(`คัดกรองได้ ${parsed.length} คอมเมนต์จริง (บันทึกเข้า Sheets เพิ่ม ${saved.savedCount} รายการ)`);
      } catch {
        showToast(`คัดกรองได้ ${parsed.length} คอมเมนต์จริง`);
      }
    } else {
      showToast(`คัดกรองได้ ${parsed.length} คอมเมนต์จริง`);
    }
  };

  const handleSaveAllToSheets = async () => {
    if (comments.length === 0) {
      showToast('ยังไม่มีคอมเมนต์สำหรับบันทึก', 'error');
      return;
    }
    setIsSavingComments(true);
    try {
      const res = await saveCommentsToBackend(comments);
      showToast(
        res.mode === 'cloud'
          ? `บันทึกลง Google Sheets (AllComments) เพิ่ม ${res.savedCount} รายการ`
          : `บันทึกในเครื่อง ${res.savedCount} รายการ (ตั้งค่า Apps Script เพื่อส่งขึ้น Google Sheets)`
      );
    } catch (err) {
      showToast(err.message || 'บันทึกไม่สำเร็จ', 'error');
    } finally {
      setIsSavingComments(false);
    }
  };

  const filteredComments = useMemo(() => {
    const q = searchQuery.trim().toLowerCase();
    const base = comments.filter((c) => {
      if (intentFilter !== 'all' && c.intent !== intentFilter) return false;
      if (platformFilter !== 'all' && c.platform !== platformFilter) return false;
      if (q) {
        const hay = `${c.author} ${c.text} ${c.postTitle || ''}`.toLowerCase();
        if (!hay.includes(q)) return false;
      }
      return true;
    });
    return dedupeByUser ? deduplicateUsers(base) : base;
  }, [comments, searchQuery, intentFilter, platformFilter, dedupeByUser]);

  const kpiStats = useMemo(() => {
    const uniqueUsers = new Set(comments.map((c) => c.author.trim().toLowerCase().replace(/^@/, ''))).size;
    const inquiryCount = comments.filter((c) => c.intent === 'สนใจ/สอบถาม').length;
    const tagCount = comments.filter((c) => c.intent === 'แท็กเพื่อน').length;
    return {
      total: comments.length,
      uniqueUsers,
      inquiryCount,
      tagCount,
    };
  }, [comments]);

  const handleExportCsv = () => {
    if (filteredComments.length === 0) {
      showToast('ไม่มีข้อมูลสำหรับส่งออก', 'error');
      return;
    }
    const csv = exportCommentsToCsv(filteredComments);
    const blob = new Blob([csv], { type: 'text/csv;charset=utf-8;' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = `commenttrack-${new Date().toISOString().slice(0, 10)}.csv`;
    a.click();
    URL.revokeObjectURL(url);
    showToast(`ดาวน์โหลด CSV (${filteredComments.length} รายการ) เรียบร้อย`);
  };

  const handleCopySheetsTsv = async () => {
    if (filteredComments.length === 0) {
      showToast('ไม่มีข้อมูลสำหรับคัดลอก', 'error');
      return;
    }
    try {
      const tsv = formatCommentsForSheetsTsv(filteredComments);
      await navigator.clipboard.writeText(tsv);
      showToast(`คัดลอก ${filteredComments.length} รายการแล้ว — วางใน Google Sheets ได้ทันที (Ctrl+V)`);
    } catch {
      showToast('เบราว์เซอร์ไม่อนุญาตให้คัดลอกอัตโนมัติ', 'error');
    }
  };

  const handleAddWatchlist = async (e) => {
    e.preventDefault();
    if (!watchUrl.trim()) {
      showToast('กรุณากรอก URL โพสต์ที่ต้องการเฝ้าติดตาม', 'error');
      return;
    }
    if (!watchEmail.trim()) {
      showToast('กรุณากรอกอีเมลสำหรับรับการแจ้งเตือน', 'error');
      return;
    }

    setIsSubmittingWatch(true);
    try {
      const res = await addWatchlistItem({
        url: watchUrl,
        title: watchTitle,
        keywords: watchKeywords,
        notifyEmail: watchEmail,
        intervalMinutes: Number(watchInterval),
      });
      await loadWatchlistData();
      setWatchUrl('');
      setWatchTitle('');
      showToast(
        res.mode === 'cloud'
          ? 'เพิ่มลง Watchlist บน Google Sheets แล้ว'
          : 'เพิ่มลง Watchlist (โหมด Local) แล้ว'
      );
    } catch (err) {
      showToast(err.message || 'เพิ่ม Watchlist ไม่สำเร็จ', 'error');
    } finally {
      setIsSubmittingWatch(false);
    }
  };

  const handleToggleWatch = async (item) => {
    try {
      await toggleWatchlistItem(item.id, !item.isActive);
      setWatchlist((prev) =>
        prev.map((w) => (w.id === item.id ? { ...w, isActive: !w.isActive } : w))
      );
      showToast(`${!item.isActive ? 'เปิด' : 'พัก'}การเฝ้าติดตามแล้ว`);
    } catch (err) {
      showToast(err.message || 'เปลี่ยนสถานะไม่สำเร็จ', 'error');
    }
  };

  const handleDeleteWatch = async (id) => {
    try {
      await deleteWatchlistItem(id);
      setWatchlist((prev) => prev.filter((w) => w.id !== id));
      showToast('ลบรายการออกจาก Watchlist แล้ว');
    } catch (err) {
      showToast(err.message || 'ลบรายการไม่สำเร็จ', 'error');
    }
  };

  const handleRunCronNow = async (linkId = null) => {
    setIsRunningCron(true);
    setCronResult(null);
    try {
      const res = await runCronNow({ force: true, linkId });
      setCronResult(res);
      await loadWatchlistData();
      const s = res.summary || {};
      showToast(
        res.mode === 'cloud'
          ? `เช็คแล้ว ${s.checkedCount || 0} ลิงก์ • พบคอมเมนต์ใหม่ ${s.newCommentsFound || 0} • ส่งอีเมล ${s.emailsSent || 0} ฉบับ`
          : `จำลองเช็ค ${s.checkedCount || 0} ลิงก์ (เชื่อมต่อ Apps Script เพื่อส่งอีเมลจริง)`
      );
    } catch (err) {
      showToast(err.message || 'รัน Cron ไม่สำเร็จ', 'error');
    } finally {
      setIsRunningCron(false);
    }
  };

  const handleSaveGasUrl = async () => {
    const saved = setConfiguredAppsScriptUrl(gasUrlInput);
    setConnectedGasUrl(saved);
    if (!saved) {
      setPingStatus(null);
      showToast('ล้างค่า Apps Script URL แล้ว (สลับเป็นโหมด Local)');
      return;
    }
    setIsPinging(true);
    try {
      const res = await pingAppsScript(saved);
      setPingStatus(res);
      if (res?.ok) {
        showToast('เชื่อมต่อ Google Apps Script สำเร็จ!');
      } else {
        showToast(res?.error || 'ไม่สามารถเชื่อมต่อ URL นี้ได้', 'error');
      }
    } catch (err) {
      setPingStatus({ ok: false, error: err.message });
      showToast(`ทดสอบเชื่อมต่อไม่สำเร็จ: ${err.message}`, 'error');
    } finally {
      setIsPinging(false);
    }
  };

  const handleCopyCodeGs = async () => {
    try {
      await navigator.clipboard.writeText(codeGsSource);
      setCopiedCode(true);
      setTimeout(() => setCopiedCode(false), 2500);
      showToast('คัดลอกโค้ด Code.gs แล้ว — นำไปวางใน Google Apps Script ได้เลย');
    } catch {
      showToast('คัดลอกไม่สำเร็จ กรุณาเลือกคัดลอกจากกล่องโค้ด', 'error');
    }
  };

  const toggleChecklistItem = (id) => {
    setCheckedSteps((prev) => {
      const next = { ...prev, [id]: !prev[id] };
      try {
        localStorage.setItem('commenttrack_checklist', JSON.stringify(next));
      } catch {
        // ignore
      }
      return next;
    });
  };

  const sendPostToWatchlist = (post) => {
    setWatchUrl(post.cleanedUrl || post.originalUrl);
    setWatchTitle(post.title || '');
    setActiveTab('watchlist');
    showToast('นำลิงก์มาเติมในฟอร์มเฝ้าติดตาม 24 ชม. แล้ว');
  };

  const switchPostToCopyPaste = (post) => {
    setPasteSourceUrl(post.cleanedUrl || post.originalUrl);
    setPastePostTitle(post.title || '');
    setScanMode('paste');
    showToast('เปิดโหมด Copy & Paste สำหรับลิงก์นี้แล้ว — ก๊อปคอมเมนต์จากเบราว์เซอร์มาวางได้เลย');
  };

  return (
    <div className="min-h-screen bg-slate-50 text-slate-900">
      {/* Toast Notification */}
      {toast && (
        <div className="fixed right-4 bottom-4 z-50 flex max-w-md items-center gap-2.5 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm font-medium shadow-lg">
          {toast.type === 'error' ? (
            <AlertTriangle className="h-4 w-4 shrink-0 text-rose-500" />
          ) : (
            <CheckCircle2 className="h-4 w-4 shrink-0 text-emerald-500" />
          )}
          <span className="text-slate-800">{toast.message}</span>
        </div>
      )}

      {/* Top Navigation */}
      <header className="sticky top-0 z-30 border-b border-slate-200 bg-white/95 backdrop-blur">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center justify-between gap-4 px-4 py-3.5 sm:px-6">
          <div className="flex items-center gap-3">
            <div className="flex h-10 w-10 items-center justify-center rounded-xl bg-gradient-to-br from-blue-600 to-indigo-600 text-white shadow-sm">
              <MessageSquareText className="h-5 w-5" />
            </div>
            <div>
              <div className="flex items-center gap-2">
                <h1 className="text-lg font-bold tracking-tight text-slate-900">CommentTrack</h1>
                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-semibold text-blue-700">
                  24/7 Monitor
                </span>
              </div>
              <p className="text-xs text-slate-500">
                ระบบเช็คคอมเมนต์หลายลิงก์ คัดกรองขยะ UI และแจ้งเตือนอีเมล 24 ชม.
              </p>
            </div>
          </div>

          <div className="flex flex-wrap items-center gap-2">
            <button
              type="button"
              onClick={() => setActiveTab('setup')}
              className={`inline-flex items-center gap-1.5 rounded-full border px-3 py-1.5 text-xs font-medium transition ${
                connectedGasUrl
                  ? 'border-emerald-200 bg-emerald-50 text-emerald-700 hover:bg-emerald-100'
                  : 'border-amber-200 bg-amber-50 text-amber-800 hover:bg-amber-100'
              }`}
            >
              {connectedGasUrl ? (
                <>
                  <Cloud className="h-3.5 w-3.5" />
                  <span>เชื่อมต่อ Google Sheets แล้ว</span>
                </>
              ) : (
                <>
                  <HardDrive className="h-3.5 w-3.5" />
                  <span>โหมด Local — ตั้งค่า Apps Script</span>
                </>
              )}
            </button>
          </div>
        </div>

        {/* Navigation Tabs */}
        <div className="mx-auto flex max-w-7xl gap-1 overflow-x-auto px-4 sm:px-6">
          {[
            { id: 'scanner', label: 'สแกนคอมเมนต์', icon: Search },
            {
              id: 'watchlist',
              label: `เฝ้าติดตาม 24 ชม. (${watchlist.filter((w) => w.isActive).length})`,
              icon: BellRing,
            },
            { id: 'setup', label: 'ติดตั้งระบบ & Code.gs', icon: Code2 },
          ].map((tab) => {
            const Icon = tab.icon;
            const active = activeTab === tab.id;
            return (
              <button
                key={tab.id}
                type="button"
                onClick={() => setActiveTab(tab.id)}
                className={`inline-flex items-center gap-2 border-b-2 px-4 py-2.5 text-sm font-medium whitespace-nowrap transition ${
                  active
                    ? 'border-blue-600 text-blue-600'
                    : 'border-transparent text-slate-600 hover:border-slate-300 hover:text-slate-900'
                }`}
              >
                <Icon className="h-4 w-4" />
                <span>{tab.label}</span>
              </button>
            );
          })}
        </div>
      </header>

      <main className="mx-auto max-w-7xl px-4 py-6 sm:px-6">
        {/* ==================== TAB 1: SCANNER ==================== */}
        {activeTab === 'scanner' && (
          <div className="space-y-6">
            {/* Mode Switcher + Input Panel */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
                <div className="inline-flex rounded-xl bg-slate-100 p-1">
                  <button
                    type="button"
                    onClick={() => setScanMode('urls')}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                      scanMode === 'urls'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Link2 className="h-4 w-4 text-blue-600" />
                    <span>โหมด 1: วางหลายลิงก์ (Batch Scan)</span>
                  </button>
                  <button
                    type="button"
                    onClick={() => setScanMode('paste')}
                    className={`inline-flex items-center gap-2 rounded-lg px-3.5 py-2 text-sm font-medium transition ${
                      scanMode === 'paste'
                        ? 'bg-white text-slate-900 shadow-xs'
                        : 'text-slate-600 hover:text-slate-900'
                    }`}
                  >
                    <Wand2 className="h-4 w-4 text-indigo-600" />
                    <span>โหมด 2: ก๊อปข้อความจากหน้าเว็บ (Login Wall)</span>
                  </button>
                </div>

                <label className="inline-flex cursor-pointer items-center gap-2 text-xs font-medium text-slate-600">
                  <input
                    type="checkbox"
                    checked={autoSaveSheets}
                    onChange={(e) => setAutoSaveSheets(e.target.checked)}
                    className="h-4 w-4 rounded border-slate-300 text-blue-600 focus:ring-blue-500"
                  />
                  <span>บันทึกเข้า Google Sheets อัตโนมัติหลังสแกน</span>
                </label>
              </div>

              {scanMode === 'urls' ? (
                <div className="grid gap-5 lg:grid-cols-12">
                  <div className="space-y-3 lg:col-span-7">
                    <div className="flex items-center justify-between">
                      <label className="text-sm font-semibold text-slate-800">
                        วางลิงก์โพสต์ Instagram, TikTok, Facebook หรือ YouTube (บรรทัดละ 1 ลิงก์)
                      </label>
                      <button
                        type="button"
                        onClick={() => setUrlsText(SAMPLE_URLS)}
                        className="text-xs font-medium text-blue-600 hover:underline"
                      >
                        ใส่ลิงก์ตัวอย่าง
                      </button>
                    </div>
                    <textarea
                      rows={5}
                      value={urlsText}
                      onChange={(e) => setUrlsText(e.target.value)}
                      placeholder="https://www.youtube.com/watch?v=...&#10;https://www.tiktok.com/@.../video/...&#10;https://www.instagram.com/p/.../?igsh=..."
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/50 p-3 text-sm text-slate-800 placeholder:text-slate-400 focus:border-blue-500 focus:bg-white focus:outline-none"
                    />
                    <div className="flex flex-wrap items-center justify-between gap-3">
                      <p className="text-xs text-slate-500">
                        ประมวลผลพร้อมกันทุกโพสต์ด้วย <code className="rounded bg-slate-100 px-1">Promise.allSettled</code> (ลิงก์ที่ช้าหรือติดบล็อกจะไม่ทำให้ระบบค้าง)
                      </p>
                      <button
                        type="button"
                        disabled={isScanning}
                        onClick={handleBatchScan}
                        className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-60"
                      >
                        {isScanning ? (
                          <>
                            <Loader2 className="h-4 w-4 animate-spin" />
                            <span>กำลังสแกนพร้อมกัน...</span>
                          </>
                        ) : (
                          <>
                            <Search className="h-4 w-4" />
                            <span>สแกนพร้อมกันทุกลิงก์ ({cleanedUrlPreviews.length})</span>
                          </>
                        )}
                      </button>
                    </div>
                  </div>

                  {/* Live Auto-Clean URL Preview */}
                  <div className="rounded-xl border border-slate-200 bg-slate-50 p-4 lg:col-span-5">
                    <div className="mb-2.5 flex items-center justify-between">
                      <span className="text-xs font-semibold tracking-wide text-slate-700 uppercase">
                        Auto-Clean URL Preview
                      </span>
                      <span className="text-[11px] text-slate-500">
                        ตัด ?igsh, ?si, ?dlrf, ?fbclid, ?utm_*
                      </span>
                    </div>
                    {cleanedUrlPreviews.length === 0 ? (
                      <div className="flex h-36 items-center justify-center text-center text-xs text-slate-400">
                        วางลิงก์ด้านซ้ายเพื่อดูตัวอย่างการล้างพารามิเตอร์ขยะและระบุแพลตฟอร์มอัตโนมัติ
                      </div>
                    ) : (
                      <ul className="max-h-44 space-y-2 overflow-y-auto pr-1">
                        {cleanedUrlPreviews.map((item, idx) => {
                          const pMeta = PLATFORM_META[item.platform] || PLATFORM_META.unknown;
                          return (
                            <li
                              key={`${item.cleanedUrl}-${idx}`}
                              className="rounded-lg border border-slate-200 bg-white p-2.5 text-xs"
                            >
                              <div className="mb-1 flex items-center justify-between gap-2">
                                <span
                                  className={`inline-flex items-center rounded-md border px-2 py-0.5 text-[11px] font-semibold ${pMeta.badgeClass}`}
                                >
                                  {pMeta.label}
                                </span>
                                {item.strippedParams.length > 0 && (
                                  <span className="text-[11px] text-emerald-700">
                                    ตัดขยะ {item.strippedParams.length} ตัว ({item.strippedParams.slice(0, 3).join(', ')})
                                  </span>
                                )}
                              </div>
                              <div className="truncate font-mono text-[11px] text-slate-600">
                                {item.valid ? item.cleanedUrl : item.error}
                              </div>
                            </li>
                          );
                        })}
                      </ul>
                    )}
                  </div>
                </div>
              ) : (
                /* Mode 2: Copy & Paste Scanner */
                <div className="space-y-4">
                  <div className="grid gap-3 sm:grid-cols-2">
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        ลิงก์โพสต์ต้นทาง (ไม่บังคับ — เพื่อระบุแพลตฟอร์มและบันทึกอ้างอิง)
                      </label>
                      <input
                        type="text"
                        value={pasteSourceUrl}
                        onChange={(e) => setPasteSourceUrl(e.target.value)}
                        placeholder="https://www.facebook.com/..."
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                    <div>
                      <label className="mb-1 block text-xs font-semibold text-slate-700">
                        ชื่อโพสต์ / แคมเปญ (ไม่บังคับ)
                      </label>
                      <input
                        type="text"
                        value={pastePostTitle}
                        onChange={(e) => setPastePostTitle(e.target.value)}
                        placeholder="เช่น โปรโมชั่นเซรั่มล็อต 12"
                        className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <div className="mb-1.5 flex items-center justify-between">
                      <label className="text-sm font-semibold text-slate-800">
                        วางข้อความดิบที่ก๊อปมาจากหน้า Facebook / IG / TikTok / YouTube (เลื่อนดูคอมเมนต์แล้ว Ctrl+A &gt; Ctrl+C มาวางได้เลย)
                      </label>
                      <button
                        type="button"
                        onClick={() => {
                          setRawPasteText(SAMPLE_RAW_PASTE);
                          if (!pasteSourceUrl) setPasteSourceUrl('https://www.facebook.com/demo/posts/123');
                          if (!pastePostTitle) setPastePostTitle('โพสต์ตัวอย่าง (มีขยะ UI ปนอยู่)');
                        }}
                        className="text-xs font-medium text-indigo-600 hover:underline"
                      >
                        ใส่ข้อความดิบตัวอย่าง (มีขยะ UI)
                      </button>
                    </div>
                    <textarea
                      rows={6}
                      value={rawPasteText}
                      onChange={(e) => setRawPasteText(e.target.value)}
                      placeholder="ระบบจะตัดส่วน Description/แคปชันด้านบน, ส่วนหัว (All reactions: / Comments), ส่วนท้าย (Shared by), ยอดแชร์, ป้ายแฟนตัวยง, ปุ่มถูกใจ/ตอบกลับ และลิงก์รูปภาพออกให้อัตโนมัติ..."
                      className="w-full rounded-xl border border-slate-300 bg-slate-50/50 p-3 font-mono text-xs text-slate-800 focus:border-indigo-500 focus:bg-white focus:outline-none"
                    />
                  </div>

                  <div className="flex flex-wrap items-center justify-between gap-3">
                    <p className="text-xs text-slate-500">
                      Pipeline: ตัดหัว/ท้าย → กรองขยะ UI & สถิติ → ตรวจจับชื่อผู้เม้นต์ → ข้ามป้ายสถานะ → แยกข้อความคอมเมนต์จริง
                    </p>
                    <button
                      type="button"
                      onClick={handleParseRawPaste}
                      className="inline-flex items-center gap-2 rounded-xl bg-indigo-600 px-5 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-indigo-700"
                    >
                      <Sparkles className="h-4 w-4" />
                      <span>แยกเฉพาะคอมเมนต์จริง</span>
                    </button>
                  </div>
                </div>
              )}
            </section>

            {/* Post Status Cards (Batch Scan Results) */}
            {postResults.length > 0 && (
              <section className="space-y-3">
                <h2 className="text-sm font-semibold text-slate-700">
                  สถานะแต่ละลิงก์ที่สแกน ({postResults.length} โพสต์)
                </h2>
                <div className="grid gap-3 md:grid-cols-2">
                  {postResults.map((post, idx) => {
                    const pMeta = PLATFORM_META[post.platform] || PLATFORM_META.unknown;
                    return (
                      <div
                        key={`${post.cleanedUrl}-${idx}`}
                        className="flex flex-col justify-between rounded-xl border border-slate-200 bg-white p-4 shadow-xs"
                      >
                        <div>
                          <div className="mb-2 flex items-center justify-between gap-2">
                            <span
                              className={`inline-flex items-center rounded-md border px-2 py-0.5 text-xs font-semibold ${pMeta.badgeClass}`}
                            >
                              {pMeta.label}
                            </span>
                            <span
                              className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${
                                post.status === 'ok'
                                  ? 'bg-emerald-50 text-emerald-700'
                                  : post.status === 'login_wall'
                                  ? 'bg-amber-50 text-amber-800'
                                  : post.status === 'comments_disabled'
                                  ? 'bg-rose-50 text-rose-700'
                                  : 'bg-slate-100 text-slate-700'
                              }`}
                            >
                              {post.status === 'comments_disabled'
                                ? 'ปิดคอมเมนต์'
                                : `${post.comments?.length || 0} คอมเมนต์`}
                            </span>
                          </div>
                          <h3 className="line-clamp-1 text-sm font-semibold text-slate-900">
                            {post.title || post.cleanedUrl}
                          </h3>
                          <p className="mt-0.5 truncate text-xs text-slate-400">{post.cleanedUrl}</p>
                          <p
                            className={`mt-2 text-xs ${
                              post.status === 'login_wall' || post.status === 'error'
                                ? 'text-amber-700'
                                : 'text-slate-600'
                            }`}
                          >
                            {post.message}
                          </p>
                        </div>

                        <div className="mt-3 flex flex-wrap items-center gap-2 border-t border-slate-100 pt-3">
                          {(post.status === 'login_wall' || post.comments?.length === 0) && (
                            <button
                              type="button"
                              onClick={() => switchPostToCopyPaste(post)}
                              className="inline-flex items-center gap-1.5 rounded-lg bg-indigo-50 px-2.5 py-1.5 text-xs font-medium text-indigo-700 hover:bg-indigo-100"
                            >
                              <Wand2 className="h-3.5 w-3.5" />
                              <span>สลับไปโหมดก๊อปวาง</span>
                            </button>
                          )}
                          <button
                            type="button"
                            onClick={() => sendPostToWatchlist(post)}
                            className="inline-flex items-center gap-1.5 rounded-lg bg-blue-50 px-2.5 py-1.5 text-xs font-medium text-blue-700 hover:bg-blue-100"
                          >
                            <BellRing className="h-3.5 w-3.5" />
                            <span>เฝ้าติดตาม 24 ชม.</span>
                          </button>
                          {post.cleanedUrl?.startsWith('http') && (
                            <a
                              href={post.cleanedUrl}
                              target="_blank"
                              rel="noreferrer"
                              className="ml-auto inline-flex items-center gap-1 text-xs text-slate-500 hover:text-slate-800"
                            >
                              <span>เปิดโพสต์</span>
                              <ExternalLink className="h-3 w-3" />
                            </a>
                          )}
                        </div>
                      </div>
                    );
                  })}
                </div>
              </section>
            )}

            {/* KPI Summary Cards */}
            <section className="grid grid-cols-2 gap-3 sm:grid-cols-4">
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">คอมเมนต์ทั้งหมด</div>
                <div className="mt-1 text-2xl font-bold text-slate-900">{kpiStats.total}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">ผู้คอมเมนต์ไม่ซ้ำ</div>
                <div className="mt-1 text-2xl font-bold text-blue-600">{kpiStats.uniqueUsers}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">สนใจ / สอบถามราคา</div>
                <div className="mt-1 text-2xl font-bold text-emerald-600">{kpiStats.inquiryCount}</div>
              </div>
              <div className="rounded-xl border border-slate-200 bg-white p-4">
                <div className="text-xs font-medium text-slate-500">แท็กเพื่อน</div>
                <div className="mt-1 text-2xl font-bold text-amber-600">{kpiStats.tagCount}</div>
              </div>
            </section>

            {/* Filter Toolbar + Unified Results Table */}
            <section className="rounded-2xl border border-slate-200 bg-white shadow-xs">
              <div className="flex flex-wrap items-center justify-between gap-3 border-b border-slate-200 p-4">
                <div className="flex flex-wrap items-center gap-2.5">
                  <div className="relative">
                    <Search className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                    <input
                      type="text"
                      value={searchQuery}
                      onChange={(e) => setSearchQuery(e.target.value)}
                      placeholder="ค้นหาคำ & ไฮไลต์..."
                      className="w-56 rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-blue-500 focus:outline-none"
                    />
                  </div>

                  <div className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-2.5 py-1.5 text-sm">
                    <Filter className="h-3.5 w-3.5 text-slate-400" />
                    <select
                      value={intentFilter}
                      onChange={(e) => setIntentFilter(e.target.value)}
                      className="bg-transparent text-sm text-slate-700 focus:outline-none"
                    >
                      <option value="all">ทุกหมวดเจตนา</option>
                      <option value="สนใจ/สอบถาม">สนใจ/สอบถาม</option>
                      <option value="แท็กเพื่อน">แท็กเพื่อน</option>
                      <option value="ทั่วไป">ทั่วไป</option>
                    </select>
                  </div>

                  <select
                    value={platformFilter}
                    onChange={(e) => setPlatformFilter(e.target.value)}
                    className="rounded-xl border border-slate-300 bg-white px-3 py-2 text-sm text-slate-700 focus:border-blue-500 focus:outline-none"
                  >
                    <option value="all">ทุกแพลตฟอร์ม</option>
                    <option value="facebook">Facebook</option>
                    <option value="instagram">Instagram</option>
                    <option value="tiktok">TikTok</option>
                    <option value="youtube">YouTube</option>
                  </select>

                  <button
                    type="button"
                    onClick={() => setDedupeByUser((v) => !v)}
                    className={`inline-flex items-center gap-1.5 rounded-xl border px-3 py-2 text-xs font-semibold transition ${
                      dedupeByUser
                        ? 'border-blue-600 bg-blue-50 text-blue-700'
                        : 'border-slate-300 bg-white text-slate-700 hover:bg-slate-50'
                    }`}
                  >
                    {dedupeByUser ? <UserCheck className="h-4 w-4" /> : <Users className="h-4 w-4" />}
                    <span>ตัดคนเม้นต์ซ้ำข้ามโพสต์</span>
                  </button>
                </div>

                <div className="flex flex-wrap items-center gap-2">
                  <button
                    type="button"
                    disabled={isSavingComments || comments.length === 0}
                    onClick={handleSaveAllToSheets}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-emerald-300 bg-emerald-50 px-3 py-2 text-xs font-semibold text-emerald-700 hover:bg-emerald-100 disabled:opacity-50"
                  >
                    {isSavingComments ? (
                      <Loader2 className="h-3.5 w-3.5 animate-spin" />
                    ) : (
                      <Database className="h-3.5 w-3.5" />
                    )}
                    <span>บันทึกเข้า AllComments</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleCopySheetsTsv}
                    className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 bg-white px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                  >
                    <FileSpreadsheet className="h-3.5 w-3.5 text-emerald-600" />
                    <span>คัดลอกลง Google Sheets</span>
                  </button>
                  <button
                    type="button"
                    onClick={handleExportCsv}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    <Download className="h-3.5 w-3.5" />
                    <span>Export CSV</span>
                  </button>
                  {comments.length > 0 && (
                    <button
                      type="button"
                      onClick={() => {
                        setComments([]);
                        setPostResults([]);
                      }}
                      className="inline-flex items-center gap-1 rounded-xl px-2.5 py-2 text-xs font-medium text-rose-600 hover:bg-rose-50"
                    >
                      <Trash2 className="h-3.5 w-3.5" />
                      <span>ล้างผล</span>
                    </button>
                  )}
                </div>
              </div>

              {filteredComments.length === 0 ? (
                <div className="flex flex-col items-center justify-center px-6 py-16 text-center">
                  <MessageSquareText className="mb-3 h-10 w-10 text-slate-300" />
                  <h3 className="text-sm font-semibold text-slate-700">ยังไม่มีรายการคอมเมนต์ที่แสดง</h3>
                  <p className="mt-1 max-w-md text-xs text-slate-500">
                    วางลิงก์โพสต์ด้านบนแล้วกด &ldquo;สแกนพร้อมกันทุกลิงก์&rdquo; หรือสลับไปโหมดก๊อปข้อความจากหน้าเว็บเพื่อทดสอบการคัดกรองทันที
                  </p>
                </div>
              ) : (
                <div className="overflow-x-auto">
                  <table className="w-full text-left text-sm">
                    <thead className="border-b border-slate-200 bg-slate-50 text-xs font-semibold text-slate-600 uppercase">
                      <tr>
                        <th className="px-4 py-3">แพลตฟอร์ม</th>
                        <th className="px-4 py-3">ผู้คอมเมนต์</th>
                        <th className="px-4 py-3">ข้อความคอมเมนต์</th>
                        <th className="px-4 py-3">หมวดหมู่เจตนา</th>
                        <th className="px-4 py-3">โพสต์ต้นทาง</th>
                      </tr>
                    </thead>
                    <tbody className="divide-y divide-slate-100">
                      {filteredComments.map((c) => {
                        const pMeta = PLATFORM_META[c.platform] || PLATFORM_META.unknown;
                        const intentCls = INTENT_META[c.intent] || INTENT_META['ทั่วไป'];
                        return (
                          <tr key={c.dedupeKey} className="hover:bg-slate-50/80">
                            <td className="px-4 py-3 align-top whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-md border px-2 py-0.5 text-xs font-semibold ${pMeta.badgeClass}`}
                              >
                                {pMeta.label}
                              </span>
                            </td>
                            <td className="px-4 py-3 align-top">
                              <div className="font-semibold text-slate-900">
                                {highlightText(c.author, searchQuery)}
                              </div>
                              {dedupeByUser && c.duplicateCount > 1 && (
                                <span className="mt-0.5 inline-block rounded bg-blue-50 px-1.5 py-0.5 text-[11px] font-medium text-blue-700">
                                  เม้นต์ {c.duplicateCount} ครั้ง
                                </span>
                              )}
                              {c.publishedAt && (
                                <div className="mt-0.5 text-[11px] text-slate-400">{c.publishedAt}</div>
                              )}
                            </td>
                            <td className="max-w-lg px-4 py-3 align-top text-slate-700">
                              <p className="leading-relaxed whitespace-pre-line">
                                {highlightText(c.text, searchQuery)}
                              </p>
                            </td>
                            <td className="px-4 py-3 align-top whitespace-nowrap">
                              <span
                                className={`inline-flex rounded-full border px-2.5 py-0.5 text-xs font-medium ${intentCls}`}
                              >
                                {c.intent}
                              </span>
                            </td>
                            <td className="max-w-xs px-4 py-3 align-top text-xs text-slate-500">
                              <div className="line-clamp-1 font-medium text-slate-700">
                                {c.postTitle || '-'}
                              </div>
                              {c.sourceUrl && c.sourceUrl.startsWith('http') ? (
                                <a
                                  href={c.sourceUrl}
                                  target="_blank"
                                  rel="noreferrer"
                                  className="mt-0.5 inline-flex items-center gap-1 text-blue-600 hover:underline"
                                >
                                  <span className="max-w-[180px] truncate">{c.sourceUrl}</span>
                                  <ExternalLink className="h-3 w-3 shrink-0" />
                                </a>
                              ) : (
                                <span className="text-slate-400">{c.sourceUrl}</span>
                              )}
                            </td>
                          </tr>
                        );
                      })}
                    </tbody>
                  </table>
                </div>
              )}
            </section>
          </div>
        )}

        {/* ==================== TAB 2: 24/7 WATCHLIST ==================== */}
        {activeTab === 'watchlist' && (
          <div className="space-y-6">
            <div className="grid gap-6 lg:grid-cols-12">
              {/* Add Watchlist Form */}
              <form
                onSubmit={handleAddWatchlist}
                className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5"
              >
                <div className="flex items-center gap-2">
                  <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-blue-50 text-blue-600">
                    <Plus className="h-4 w-4" />
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-slate-900">เพิ่มลิงก์เฝ้าติดตาม 24 ชม.</h2>
                    <p className="text-xs text-slate-500">
                      ระบบ Cron จะเช็คคอมเมนต์ใหม่และส่งอีเมลแจ้งเตือนไม่ซ้ำ
                    </p>
                  </div>
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    ลิงก์โพสต์ที่ต้องการเฝ้าติดตาม *
                  </label>
                  <input
                    type="text"
                    required
                    value={watchUrl}
                    onChange={(e) => setWatchUrl(e.target.value)}
                    placeholder="https://www.youtube.com/watch?v=..."
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  {watchUrlPreview && (
                    <div className="mt-1.5 flex items-center gap-2 text-[11px]">
                      <span
                        className={`rounded border px-1.5 py-0.5 font-semibold ${
                          (PLATFORM_META[watchUrlPreview.platform] || PLATFORM_META.unknown).badgeClass
                        }`}
                      >
                        {(PLATFORM_META[watchUrlPreview.platform] || PLATFORM_META.unknown).label}
                      </span>
                      <span className="truncate text-slate-500">
                        {watchUrlPreview.valid ? watchUrlPreview.cleanedUrl : watchUrlPreview.error}
                      </span>
                    </div>
                  )}
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    ชื่อเรียกโพสต์ (ไม่บังคับ)
                  </label>
                  <input
                    type="text"
                    value={watchTitle}
                    onChange={(e) => setWatchTitle(e.target.value)}
                    placeholder="เช่น คลิปรีวิวสินค้า A"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                </div>

                <div>
                  <label className="mb-1 block text-xs font-semibold text-slate-700">
                    คีย์เวิร์ดที่ต้องการแจ้งเตือน (คั่นด้วยลูกน้ำ)
                  </label>
                  <input
                    type="text"
                    value={watchKeywords}
                    onChange={(e) => setWatchKeywords(e.target.value)}
                    placeholder="สนใจ, ราคา, CF (หากเว้นว่างจะแจ้งเตือนทุกคอมเมนต์ใหม่)"
                    className="w-full rounded-xl border border-slate-300 px-3 py-2 text-sm focus:border-blue-500 focus:outline-none"
                  />
                  <p className="mt-1 text-[11px] text-slate-500">
                    หากเว้นว่าง ระบบจะส่งอีเมลแจ้งเตือนทุกครั้งที่พบคอมเมนต์ใหม่
                  </p>
                </div>

                <div className="grid gap-3 sm:grid-cols-2">
                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      อีเมลรับแจ้งเตือน *
                    </label>
                    <div className="relative">
                      <Mail className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                      <input
                        type="email"
                        required
                        value={watchEmail}
                        onChange={(e) => setWatchEmail(e.target.value)}
                        placeholder="you@gmail.com"
                        className="w-full rounded-xl border border-slate-300 py-2 pr-3 pl-9 text-sm focus:border-blue-500 focus:outline-none"
                      />
                    </div>
                  </div>

                  <div>
                    <label className="mb-1 block text-xs font-semibold text-slate-700">
                      รอบเวลาตรวจสอบ
                    </label>
                    <div className="relative">
                      <Clock className="pointer-events-none absolute top-2.5 left-3 h-4 w-4 text-slate-400" />
                      <select
                        value={watchInterval}
                        onChange={(e) => setWatchInterval(Number(e.target.value))}
                        className="w-full rounded-xl border border-slate-300 bg-white py-2 pr-3 pl-9 text-sm focus:border-blue-500 focus:outline-none"
                      >
                        <option value={5}>ทุก 5 นาที</option>
                        <option value={15}>ทุก 15 นาที</option>
                        <option value={30}>ทุก 30 นาที</option>
                        <option value={60}>ทุก 60 นาที</option>
                      </select>
                    </div>
                  </div>
                </div>

                <button
                  type="submit"
                  disabled={isSubmittingWatch}
                  className="inline-flex w-full items-center justify-center gap-2 rounded-xl bg-blue-600 px-4 py-2.5 text-sm font-semibold text-white shadow-xs transition hover:bg-blue-700 disabled:opacity-60"
                >
                  {isSubmittingWatch ? (
                    <Loader2 className="h-4 w-4 animate-spin" />
                  ) : (
                    <BellRing className="h-4 w-4" />
                  )}
                  <span>เริ่มเฝ้าติดตาม 24 ชม.</span>
                </button>
              </form>

              {/* Watchlist Table / Status */}
              <div className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
                <div className="flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      รายการที่กำลังเฝ้าติดตาม ({watchlist.length})
                    </h2>
                    <p className="text-xs text-slate-500">
                      ป้องกันการส่งซ้ำด้วย <code className="rounded bg-slate-100 px-1">SeenComments (dedupeKey)</code>
                    </p>
                  </div>

                  <div className="flex items-center gap-2">
                    <button
                      type="button"
                      onClick={loadWatchlistData}
                      disabled={isLoadingWatchlist}
                      className="inline-flex items-center gap-1.5 rounded-xl border border-slate-300 px-3 py-2 text-xs font-semibold text-slate-700 hover:bg-slate-50"
                    >
                      <RefreshCw className={`h-3.5 w-3.5 ${isLoadingWatchlist ? 'animate-spin' : ''}`} />
                      <span>รีเฟรช</span>
                    </button>
                    <button
                      type="button"
                      onClick={() => handleRunCronNow(null)}
                      disabled={isRunningCron || watchlist.length === 0}
                      className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-3.5 py-2 text-xs font-semibold text-white hover:bg-slate-800 disabled:opacity-50"
                    >
                      {isRunningCron ? (
                        <Loader2 className="h-3.5 w-3.5 animate-spin" />
                      ) : (
                        <Play className="h-3.5 w-3.5" />
                      )}
                      <span>เช็คคอมเมนต์เดี๋ยวนี้ (Run Cron)</span>
                    </button>
                  </div>
                </div>

                {cronResult && (
                  <div className="rounded-xl border border-blue-200 bg-blue-50/70 p-3 text-xs text-blue-900">
                    <div className="font-semibold">
                      ผลการรันล่าสุด ({formatDateTime(cronResult.summary?.checkedAt)}):
                    </div>
                    <div className="mt-1">
                      ตรวจแล้ว {cronResult.summary?.checkedCount || 0} ลิงก์ • พบคอมเมนต์ใหม่{' '}
                      {cronResult.summary?.newCommentsFound || 0} รายการ • ส่งอีเมล{' '}
                      {cronResult.summary?.emailsSent || 0} ฉบับ
                    </div>
                  </div>
                )}

                {watchlist.length === 0 ? (
                  <div className="flex flex-col items-center justify-center rounded-xl border border-dashed border-slate-200 py-14 text-center">
                    <BellRing className="mb-2.5 h-8 w-8 text-slate-300" />
                    <p className="text-sm font-medium text-slate-700">ยังไม่มีลิงก์ใน Watchlist</p>
                    <p className="mt-1 text-xs text-slate-500">
                      เพิ่มลิงก์จากฟอร์มด้านซ้าย หรือกด &ldquo;เฝ้าติดตาม 24 ชม.&rdquo; จากผลการสแกน
                    </p>
                  </div>
                ) : (
                  <div className="space-y-3">
                    {watchlist.map((item) => {
                      const pMeta = PLATFORM_META[item.platform] || PLATFORM_META.unknown;
                      return (
                        <div
                          key={item.id}
                          className={`rounded-xl border p-4 transition ${
                            item.isActive
                              ? 'border-slate-200 bg-white'
                              : 'border-slate-200 bg-slate-50 opacity-75'
                          }`}
                        >
                          <div className="flex flex-wrap items-start justify-between gap-3">
                            <div className="min-w-0 flex-1">
                              <div className="flex flex-wrap items-center gap-2">
                                <span
                                  className={`rounded border px-2 py-0.5 text-[11px] font-semibold ${pMeta.badgeClass}`}
                                >
                                  {pMeta.label}
                                </span>
                                <span className="rounded-full bg-slate-100 px-2 py-0.5 text-[11px] font-medium text-slate-700">
                                  ทุก {item.intervalMinutes} นาที
                                </span>
                                <span className="rounded-full bg-blue-50 px-2 py-0.5 text-[11px] font-medium text-blue-700">
                                  เก็บประวัติ {item.seenCount || 0} เม้นต์
                                </span>
                              </div>
                              <h3 className="mt-1.5 truncate text-sm font-semibold text-slate-900">
                                {item.title || item.url}
                              </h3>
                              <a
                                href={item.url}
                                target="_blank"
                                rel="noreferrer"
                                className="mt-0.5 inline-flex max-w-full items-center gap-1 truncate text-xs text-blue-600 hover:underline"
                              >
                                <span className="truncate">{item.url}</span>
                                <ExternalLink className="h-3 w-3 shrink-0" />
                              </a>
                            </div>

                            <div className="flex items-center gap-2">
                              <button
                                type="button"
                                onClick={() => handleToggleWatch(item)}
                                className={`rounded-full px-3 py-1 text-xs font-semibold transition ${
                                  item.isActive
                                    ? 'bg-emerald-100 text-emerald-800 hover:bg-emerald-200'
                                    : 'bg-slate-200 text-slate-700 hover:bg-slate-300'
                                }`}
                              >
                                {item.isActive ? 'กำลังทำงาน (ON)' : 'พักอยู่ (OFF)'}
                              </button>
                              <button
                                type="button"
                                onClick={() => handleDeleteWatch(item.id)}
                                title="ลบรายการ"
                                className="rounded-lg p-1.5 text-slate-400 hover:bg-rose-50 hover:text-rose-600"
                              >
                                <Trash2 className="h-4 w-4" />
                              </button>
                            </div>
                          </div>

                          <div className="mt-3 flex flex-wrap items-center justify-between gap-2 border-t border-slate-100 pt-2.5 text-xs text-slate-600">
                            <div className="flex flex-wrap items-center gap-x-4 gap-y-1">
                              <span>
                                <strong className="text-slate-700">อีเมล:</strong> {item.notifyEmail}
                              </span>
                              <span>
                                <strong className="text-slate-700">คีย์เวิร์ด:</strong>{' '}
                                {item.keywords ? item.keywords : 'แจ้งเตือนทุกคอมเมนต์ใหม่'}
                              </span>
                            </div>
                            <span className="text-[11px] text-slate-400">
                              เช็คล่าสุด: {formatDateTime(item.lastCheckedAt)}
                            </span>
                          </div>
                          {item.lastMessage && (
                            <p className="mt-1.5 text-[11px] text-slate-500">{item.lastMessage}</p>
                          )}
                        </div>
                      );
                    })}
                  </div>
                )}
              </div>
            </div>
          </div>
        )}

        {/* ==================== TAB 3: SETUP & CODE.GS ==================== */}
        {activeTab === 'setup' && (
          <div className="space-y-6">
            {/* Connect Apps Script Web App URL */}
            <section className="rounded-2xl border border-slate-200 bg-white p-5 shadow-xs">
              <div className="flex flex-wrap items-start justify-between gap-4">
                <div>
                  <h2 className="text-base font-bold text-slate-900">
                    เชื่อมต่อ Google Apps Script Web App (Backend + Google Sheets)
                  </h2>
                  <p className="mt-1 text-xs text-slate-500">
                    ใส่ URL ที่ลงท้ายด้วย <code className="rounded bg-slate-100 px-1">/exec</code> จากการ Deploy หรือกำหนดผ่าน GitHub Secret{' '}
                    <code className="rounded bg-slate-100 px-1">VITE_APPS_SCRIPT_URL</code>
                  </p>
                </div>
                {getEnvAppsScriptUrl() && (
                  <span className="rounded-full bg-blue-50 px-3 py-1 text-xs font-medium text-blue-700">
                    พบค่าจาก Build Env: VITE_APPS_SCRIPT_URL
                  </span>
                )}
              </div>

              <div className="mt-4 flex flex-wrap gap-3">
                <input
                  type="url"
                  value={gasUrlInput}
                  onChange={(e) => setGasUrlInput(e.target.value)}
                  placeholder="https://script.google.com/macros/s/AKfycb.../exec"
                  className="min-w-[280px] flex-1 rounded-xl border border-slate-300 px-3.5 py-2.5 text-sm focus:border-blue-500 focus:outline-none"
                />
                <button
                  type="button"
                  disabled={isPinging}
                  onClick={handleSaveGasUrl}
                  className="inline-flex items-center gap-2 rounded-xl bg-blue-600 px-5 py-2.5 text-sm font-semibold text-white hover:bg-blue-700 disabled:opacity-60"
                >
                  {isPinging ? <Loader2 className="h-4 w-4 animate-spin" /> : <Globe className="h-4 w-4" />}
                  <span>บันทึก & ทดสอบการเชื่อมต่อ</span>
                </button>
              </div>

              {pingStatus && (
                <div
                  className={`mt-3 rounded-xl border px-3.5 py-2.5 text-xs ${
                    pingStatus.ok
                      ? 'border-emerald-200 bg-emerald-50 text-emerald-800'
                      : 'border-rose-200 bg-rose-50 text-rose-800'
                  }`}
                >
                  {pingStatus.ok
                    ? `เชื่อมต่อสำเร็จ: ${pingStatus.service} (${formatDateTime(pingStatus.timestamp)})`
                    : `เชื่อมต่อไม่สำเร็จ: ${pingStatus.error}`}
                </div>
              )}
            </section>

            <div className="grid gap-6 lg:grid-cols-12">
              {/* 4-Phase & Pre-launch Checklist */}
              <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-5">
                <h2 className="text-base font-bold text-slate-900">
                  Checklist ตรวจสอบก่อนใช้งานจริง (GitHub Pages + GAS)
                </h2>
                <div className="space-y-2.5">
                  {DEFAULT_CHECKLIST.map((item) => {
                    const checked = Boolean(checkedSteps[item.id]);
                    return (
                      <label
                        key={item.id}
                        className={`flex cursor-pointer items-start gap-3 rounded-xl border p-3 text-xs transition ${
                          checked
                            ? 'border-emerald-200 bg-emerald-50/50 text-emerald-900'
                            : 'border-slate-200 bg-slate-50/50 text-slate-700 hover:bg-slate-50'
                        }`}
                      >
                        <input
                          type="checkbox"
                          checked={checked}
                          onChange={() => toggleChecklistItem(item.id)}
                          className="mt-0.5 h-4 w-4 rounded border-slate-300 text-emerald-600 focus:ring-emerald-500"
                        />
                        <span className={checked ? 'line-through opacity-80' : ''}>{item.label}</span>
                      </label>
                    );
                  })}
                </div>

                <div className="rounded-xl border border-slate-200 bg-slate-900 p-4 text-xs text-slate-200">
                  <div className="mb-2 font-semibold text-white">
                    คำสั่ง Push ขึ้น GitHub Pages (Repo: BANK12384/SearchCM_PJ)
                  </div>
                  <pre className="overflow-x-auto leading-relaxed text-slate-300">
{`git add .
git commit -m "init commenttrack"
git push -u origin main`}
                  </pre>
                  <p className="mt-2 text-[11px] text-slate-400">
                    URL หลัง Deploy สำเร็จ:{' '}
                    <span className="text-blue-400">https://bank12384.github.io/SearchCM_PJ/</span>
                  </p>
                </div>
              </section>

              {/* Code.gs Viewer & Copy */}
              <section className="flex flex-col rounded-2xl border border-slate-200 bg-white p-5 shadow-xs lg:col-span-7">
                <div className="mb-3 flex flex-wrap items-center justify-between gap-3">
                  <div>
                    <h2 className="text-base font-bold text-slate-900">
                      ไฟล์ backend สำหรับ Google Apps Script (`apps-script/Code.gs`)
                    </h2>
                    <p className="text-xs text-slate-500">
                      รองรับ setupSheets(), doGet, doPost (text/plain), YouTube Innertube, r.jina.ai และ GmailApp Cron 5 นาที
                    </p>
                  </div>
                  <button
                    type="button"
                    onClick={handleCopyCodeGs}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-slate-900 px-4 py-2 text-xs font-semibold text-white hover:bg-slate-800"
                  >
                    {copiedCode ? (
                      <>
                        <Check className="h-3.5 w-3.5 text-emerald-400" />
                        <span>คัดลอกแล้ว</span>
                      </>
                    ) : (
                      <>
                        <Copy className="h-3.5 w-3.5" />
                        <span>คัดลอกโค้ด Code.gs</span>
                      </>
                    )}
                  </button>
                </div>

                <pre className="max-h-[460px] flex-1 overflow-auto rounded-xl border border-slate-200 bg-slate-950 p-4 font-mono text-[11px] leading-relaxed text-slate-200">
                  {codeGsSource}
                </pre>
              </section>
            </div>
          </div>
        )}
      </main>
    </div>
  );
}
