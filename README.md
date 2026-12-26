# DudManga

แอปอ่านมังงะบน Android/iOS (React Native + Expo + TypeScript) ที่รวม **10 เว็บไซต์มังงะภาษาไทย** ไว้ในแอปเดียว พร้อมระบบเชื่อมเรื่องเดียวกัน ซิงค์ตอนข้ามเว็บ และอัปเดตแอปผ่านแอปโดยตรง (Self-Update)

## ฟีเจอร์หลัก
- **รวม 10 แหล่งมังงะ** — Themesia 6 เว็บ (`Go-Manga`, `Dark-Manga`, `Up-Manga`, `Sing-Manga`, `SlowManga`, `สดใสเมะ`) + JSON API (`Manga168`) + Custom HTML (`BlackCat`) + Next.js RSC (`BullyManga`) + Madara (`NanoManga`) (หน้าแรกเลือกดูทีละเว็บ หรือรวมเฉพาะเว็บที่เลือกเองได้ และจำที่เลือกไว้ ส่วนหมวดหมู่และค้นหาดูรวมทุกเว็บได้)
- **เลือกเว็บที่จะแสดง** — กดปุ่มเฟืองในหน้าแรกเพื่อเปิด/ปิดแต่ละเว็บ เว็บที่ปิดจะไม่โหลดในหน้าอัปเดตล่าสุด หมวดหมู่ และค้นหา และมีสวิตช์เลือกว่ากดเข้าการ์ดแล้วจะซิงค์ตอนกับทุกเว็บ หรือเฉพาะเว็บที่เลือกดูอยู่ ส่วนบุ๊กมาร์กและประวัติยังอยู่ครบ
- **แบล็กลิสต์** — กดค้างที่การ์ด (หรือปุ่มรูปตาในหน้าเรื่อง) เพื่อซ่อนเรื่องที่ไม่อยากเห็นจากทุกเว็บ เลิกซ่อนได้ในหน้าตั้งค่า
- **โหมด Performance (Android)** — สำหรับเครื่องไม่แรง เปิดได้ในหน้าตั้งค่า ตัดรูปยาวเป็นชิ้นแล้วต่อกัน และส่งรูปเข้าชิปกราฟิกก่อนเลื่อนถึง
- **แยกหมวดหมู่ 25 หมวด** — กรองต่อด้วยประเภท (มังงะ/มังฮวา/มันฮวา) และเว็บได้ โดยแสดงเว็บที่ตอบก่อนทันที
- **กรองเฉพาะมังงะญี่ปุ่น (`Manga`)** และ **Auto-refresh** เมื่อสลับกลับเข้าแอปเกิน 2 นาที
- **เชื่อมเรื่องเดียวกัน & ซิงค์ตอนข้ามเว็บ** — จับคู่ชื่ออังกฤษ/ไทยอัตโนมัติ (ตัด `'s`, รองรับชื่อไทย/prefix แบบปลอดภัยกันภาคแยกซ้อนกัน), เพิ่ม/ลบเว็บเชื่อมเองได้ (เรื่องที่เชื่อมไว้จะเป็นการ์ดเดียวในค้นหา), ค้นหาเทียบรูปในตอนล่าสุดที่มีตรงกันของเรื่องที่ชื่อหรือปกคล้ายกัน ถ้าเนื้อหาตรงกันจะรวมการ์ดให้เอง (390 เรื่องเช็คมาให้แล้วในแอป รวมทันทีไม่ต้องรอ), และซิงค์สถานะอ่านแล้วข้ามเว็บ
- **หน้าอ่านแนวตั้งเต็มจอ (Webtoon Reader)** — แคชสัดส่วนภาพ, prefetch ภาพล่วงหน้า, สลับเว็บอ่านตอนเดียวกัน (`⇄`), กดตอนถัดไป/ก่อนข้ามเว็บได้ต่อเนื่อง
- **คลัง & ประวัติในเครื่อง (`AsyncStorage`)** — บุ๊กมาร์กเรียงตามเรื่องที่มีตอนใหม่ล่าสุด มีป้าย "ใหม่" เมื่อยังมีตอนที่ไม่ได้อ่าน เรื่องที่อ่านตอนล่าสุดแล้วเป็นสีเทาในทุกหน้าที่เป็นการ์ด เรื่องที่บุ๊กมาร์กไว้มีป้าย "บุ๊กมาร์กแล้ว" ในหน้าอัปเดตล่าสุด หมวดหมู่ และค้นหา และประวัติการอ่านไม่ซ้ำข้ามเว็บ
- **วิดเจ็ตหน้าจอหลัก (Android)** — ปกเรื่องที่บุ๊กมาร์กไว้พร้อมเลขตอนล่าสุดและป้าย "ใหม่" (อ่านแล้วเป็นสีเทา) ยืดให้ใหญ่ขึ้นเพื่อดูหลายเรื่อง แตะปกเพื่อเปิดเรื่องนั้น และเช็กตอนใหม่เบื้องหลังราวทุก 1 ชั่วโมง
- **อัปเดตแอปผ่านแอปโดยตรง** — รองรับ **GitHub Releases API** (`nophaket16az/DudManga`) และเซิร์ฟเวอร์ Wi-Fi ภายในบ้าน (`npm run serve:update`)

## โครงสร้างโปรเจกต์
```text
├── App.tsx                         # Root navigation (Tabs + Stack + ErrorBoundary)
├── app.json                        # Expo config (name, version, versionCode, plugins)
├── assets/                         # App icons & splash screen assets
├── plugins/
│   ├── with-android-native-libs.js # Expo config plugin (extractNativeLibs, x86_64, ProGuard, CMake)
│   └── with-android-widget-links.js # Expo config plugin (opens the title tapped in the widget)
├── scripts/
│   ├── build-apk.ps1               # Build release APK on Windows (auto-downloads portable JDK 21 & SDK)
│   └── serve-update.mjs            # Local Wi-Fi OTA update server (/version.json + /DudManga.apk)
├── src/
│   ├── version.ts                  # APP_VERSION_NAME & APP_VERSION_CODE
│   ├── theme.ts                    # Dark theme palette & type badge colors
│   ├── components/                 # MangaCard, ReaderPageImage, UpdateModal, StateView, ErrorBoundary
│   ├── navigation/types.ts         # React Navigation route types
│   ├── screens/                    # Home, Search, Library, MangaDetail, Reader
│   ├── widget/                     # Android home screen widget (bookmarks)
│   └── services/                   # sources, parser, gomanga, seriesMatcher, storage, updater
├── tests/scraper.test.mjs          # Unit & live 10-source integration tests
└── .github/workflows/
    ├── ci.yml                      # TypeScript check on push/PR to main
    └── release.yml                 # Auto-build & publish DudManga.apk on tag v*
```

## เริ่มต้นพัฒนา (Development Setup)
```bash
npm install
npm start          # เปิด Expo Dev Server (สแกน QR ด้วย Expo Go)
npm run typecheck  # ตรวจ TypeScript
npm run test:scraper # รัน unit test + เทสต์ดึงข้อมูลสดจากทั้ง 10 เว็บ
```

## Build ไฟล์ APK บนเครื่อง Windows
```powershell
npm run build:apk
```
สคริปต์ [build-apk.ps1](scripts/build-apk.ps1) จะจัดการดาวน์โหลด JDK 21 + Android SDK/NDK แบบ portable ให้เอง (ถ้ายังไม่มี), รัน `expo prebuild` (ถ้ายังไม่มี `android/`), build ครบ 3 ABI (`arm64-v8a`, `armeabi-v7a`, `x86_64`), และตรวจสอบลายเซ็นออกมาเป็น `DudManga.apk`

## ปล่อยอัปเดตเวอร์ชันใหม่ (Automated GitHub Releases)
1. อัปเดตเวอร์ชันให้ตรงกันใน `app.json` (`expo.version` + `expo.android.versionCode`) และ `src/version.ts`
2. Commit & push พร้อม tag `vX.Y.Z`:
```bash
git add .
git commit -m "chore: release v1.2.2"
git tag -a v1.2.2 -m "DudManga v1.2.2"
git push origin main v1.2.2
```
3. GitHub Actions (`release.yml`) จะ build และปล่อย Release พร้อมไฟล์ `DudManga.apk` ให้อัตโนมัติ แอปบนมือถือจะแจ้งและกดดาวน์โหลดติดตั้งทับได้ทันที

## ใช้งานบน iPhone (iOS 16.4 ขึ้นไป)
- `ios.yml` build `DudManga.ipa` บนเครื่อง macOS ของ GitHub และแนบใน Release เดียวกับ APK
- ไฟล์นี้ยังไม่ได้เซ็น ให้ติดตั้งผ่าน AltStore หรือ Sideloadly ด้วย Apple ID ของตัวเอง (Apple ID ฟรีต้องต่ออายุทุก 7 วัน)
- push ขึ้น branch `ios/**` เพื่อ build และทดสอบเปิดอ่านบน iPhone จำลอง (`.maestro/read-chapter.yaml`) โดยไม่ปล่อย Release

## อัปเดตผ่าน Wi-Fi ภายในบ้าน
```bash
npm run serve:update
```
เปิดแอป DudManga → กดไอคอนดาวน์โหลดมุมขวาบน → วาง **Wi-Fi URL** ที่แสดงใน terminal (`http://192.168.x.x:8787/version.json`) → กด **บันทึก & เช็กอัปเดต**

## การเพิ่มเว็บมังงะ Themesia ใหม่
เพิ่มรายการใหม่ใน `src/services/sources.ts` (`SourceId`, `SOURCES`, `SOURCE_MAP`, `detectSourceFromUrl`) แอปจะดึงแคตตาล็อก ค้นหาผ่าน `ts_ac_do_search` และเชื่อมซิงค์ตอนกับเว็บอื่นให้อัตโนมัติ

> หมายเหตุ: โฟลเดอร์ `node_modules/`, `.expo/`, `android/` และไฟล์ `*.apk` ถูกตั้งค่าไว้ใน `.gitignore` เพราะสร้างใหม่ได้จากโค้ด/สคริปต์ และไฟล์ APK ถูกแจกจ่ายผ่าน GitHub Releases
