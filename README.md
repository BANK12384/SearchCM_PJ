# CommentTrack — ระบบเช็คและเฝ้าติดตามคอมเมนต์ 24 ชม.

เว็บแอปพลิเคชันสำหรับสแกนคอมเมนต์พร้อมกันหลายลิงก์ (Instagram, TikTok, Facebook, YouTube), คัดกรองขยะ UI ออกจากข้อความหน้าเว็บ, จัดหมวดหมู่เจตนาผู้คอมเมนต์, และเฝ้าติดตามคอมเมนต์ใหม่ตลอด 24 ชั่วโมงพร้อมแจ้งเตือนผ่าน Gmail โดยใช้ **Vite + React + Tailwind CSS v4** และ **Google Sheets + Google Apps Script** (Deploy ขึ้น GitHub Pages ฟรี ไม่เสียค่าเซิร์ฟเวอร์)

---

## โครงสร้างโปรเจกต์

- `src/App.jsx` — หน้าหลักของเว็บ (Batch Scan, Copy-Paste Scanner, Watchlist 24 ชม., หน้าตั้งค่าและ Code.gs)
- `src/utils/urlCleaner.js` — ล้างพารามิเตอร์ขยะ (`?igsh`, `?si`, `?dlrf`, `?srtk`, `?fbclid`, `?utm_*`) และระบุแพลตฟอร์ม
- `src/utils/commentParser.js` — Pipeline กรองขยะ UI, แยกชื่อผู้คอมเมนต์, จัดกลุ่มเจตนา, ตัดคนเม้นต์ซ้ำ และ Export CSV/Sheets
- `src/services/scannerService.js` — ดึงข้อมูลแบบขนานด้วย `Promise.allSettled` (oEmbed, Apps Script, `r.jina.ai`)
- `src/services/appsScriptClient.js` — เชื่อมต่อ Google Apps Script ด้วย `Content-Type: text/plain;charset=utf-8` (พร้อมโหมด Local fallback)
- `apps-script/Code.gs` — โค้ด Backend สำหรับ Google Sheets (`AllComments`, `MonitoredLinks`, `SeenComments`) + Cron ทุก 5 นาที + `GmailApp.sendEmail()`
- `.github/workflows/deploy.yml` — CI/CD Build & Deploy อัตโนมัติขึ้น GitHub Pages

---

## การรันทดสอบในเครื่อง (Local Development)

```bash
npm install
npm run dev
```

หรือทดสอบรัน Unit Tests และ Build:

```bash
npm test
npm run build
```

---

## การติดตั้ง Backend (Google Sheets + Apps Script)

1. สร้างไฟล์ **Google Sheets** ใหม่ 1 ไฟล์
2. เปิดเมนู **Extensions > Apps Script** แล้วคัดลอกโค้ดทั้งหมดจาก `apps-script/Code.gs` ไปวาง (สามารถกดคัดลอกได้จากแท็บ **ติดตั้งระบบ & Code.gs** ในหน้าเว็บ)
3. รันฟังก์ชัน `setupSheets` ครั้งแรกเพื่อสร้าง 3 แท็บอัตโนมัติ (`AllComments`, `MonitoredLinks`, `SeenComments`)
4. กด **Deploy > New deployment > Web app**
   - Execute as: **Me**
   - Who has access: **Anyone**
   - คัดลอก **Web App URL** (ลงท้ายด้วย `/exec`)
5. เปิดเมนู **Triggers (รูปนาฬิกา)** > **Add Trigger** > เลือก `checkCommentsCron` > **Time-driven > Minutes timer > Every 5 minutes**

---

## การ Deploy ขึ้น GitHub Pages (`BANK12384/SearchCM_PJ`)

1. ไปที่ GitHub Repository **Settings > Secrets and variables > Actions** เพิ่ม Repository Secret:
   - Name: `VITE_APPS_SCRIPT_URL`
   - Value: Web App URL (`/exec`) จากขั้นตอนก่อนหน้า
2. ไปที่ **Settings > Pages > Source** เลือก **GitHub Actions**
3. Push โค้ดขึ้น Branch `main`:
   ```bash
   git add .
   git commit -m "init commenttrack"
   git push -u origin main
   ```
4. เข้าใช้งานได้ทันทีที่ `https://bank12384.github.io/SearchCM_PJ/`
