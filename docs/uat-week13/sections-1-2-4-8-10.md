# Week 13 — Beta Testing (UAT) Planning & Scenario
## Sections 1, 2, 4–8, and 10

---

## 1. Beta Testing Objectives and Scope

### 1.1 Objectives
MALAS is a voice-first, AI-assisted bookkeeping Android application built for Indonesian micro and small business owners (warung and UMKM). Following our Week 12 MVP demo and lecturer review, this beta User Acceptance Testing (UAT) phase validates MALAS with **real warung and UMKM owners on their own Android phones** before final release.

Specifically, beta testing aims to:
1. **Verify voice bookkeeping reliability in real shop conditions:** Confirm that an owner can speak everyday Indonesian transactions (including slang, quantities, open units, and credit/bon notes) and reach `Simpan` without typing manual corrections.
2. **Validate repeatability on unit price vs. line total:** Confirm that explicit per-unit phrases (such as *"jual kopi susu 5 gelas harga 15 ribu"*) produce the same per-unit calculation (5 × Rp 15.000 = Rp 75.000) every time they are repeated, while genuinely ambiguous phrases (such as *"beli gula 2 kilo 30 ribu"* or *"beli gula 2 kilo, harganya 30 ribu"*) trigger a clear choice chip instead of silently guessing.
3. **Validate post-MVP usability and AI fixes end-to-end:** Confirm pack/bundle unit conversions (*"1 dos = 6 botol"* saved with the owner's spoken base unit), `Harga beli` vs. `Harga jual` separation (including restocking sentences that mention both prices), voice draft revision (*"es tehnya jadi 12 gelas"*), voice item creation in `Barang & Jasa`, full-text readability on narrow phones (360 dp), and landscape side-inset safety.
4. **Verify accounting accuracy and daily usefulness:** Confirm that saved entries flow accurately into `Beranda`, `Catatan` (`Ubah`, `Ulangi`, `Retur`, `Piutang`/`Utang`, `Bayar`), `Analisis` (profit, payment methods, `Stok barang`, PDF/WhatsApp export), and `Tanya` without arithmetic discrepancies.
5. **Measure real-owner adoption friction and collect actionable defects:** Capture structured usability scores and categorized bug reports (P0–P3) to resolve before Week 14 UAT Results (**Sun 3 Jan 2027**).

### 1.2 Scope

#### In Scope
- **Account & Store Setup:** Registration/login (Indonesian phone number), first-run store setup (business type, timezone `Asia/Jakarta`, day-change hour, closed days, payment methods), and `Pengaturan`.
- **Transaction Capture (`Bicara`, `Foto`, `Ketik`):**
  - `Bicara` voice capture, continuous listening across pauses, open units (`gelas`, `botol`, `bungkus`, `mangkok`, `kali`, `dos`, etc.), explicit per-unit pricing (`harga X`, `masing-masing`, `@`, `harga jual`, `harga beli`), paired restocking sell prices (`jualnya X`), proposed unit conversion cards (`1 dos = 6 botol?`), clarification chips, and voice revision of open drafts.
  - `Foto` receipt (`Nota`) and handwritten notebook (`Buku catatan`) scanning into drafts, plus price-list photo import.
  - `Ketik` manual entry (paid, partial DP, and `Belum bayar` -> `Piutang`/`Utang`).
- **Catalog & Stock (`Barang & Jasa`):** Viewing, adding, and editing items (including mic-assisted item creation), `Hitung stok` toggle, and saved pack/unit conversions using the owner's spoken base unit.
- **Daily Overview & Ledger (`Beranda`, `Catatan`):** Daily `Masuk`/`Keluar` summary cards, smart alerts (price rises, due dates), ledger search/filters, `Ubah` (with edit history), `Ulangi`, `Retur`, `Batal`/restore, and `Piutang`/`Utang` settlement via `Bayar`.
- **Insights & Q&A (`Analisis`, `Tanya`):** Period summaries, weekday `Masuk` breakdown, payment-method totals, `Stok barang`, PDF/WhatsApp report export, and `Tanya` natural-language follow-up queries.
- **Mobile Ergonomics & Display:** Full-text readability without clipped names/labels on 360 dp screens and safe-area layout in landscape orientation.

#### Out of Scope
- iOS / Apple devices (current beta target is Android `arm64-v8a` only).
- Full offline transaction queueing and background sync (beyond local unsent-draft recovery after a failed save).
- Payment gateway / automated QRIS settlement or bank-statement auto-import.
- Multi-user / multi-cashier role-based access control.
- Real-time streaming draft updates at every speech pause (tracked as a post-beta enhancement).
- **Synthetic or developer-only testing:** Automated AI evaluation scripts and internal team checks serve as pre-beta quality gates only and **do not count** toward beta UAT tester participation.

### 1.3 Pre-Beta Entry Gate
Beta testing with external UMKM testers begins **only after** all three entry conditions pass:
1. **Repeatability Gate:** On the live server, *"jual kopi susu 5 gelas harga 15 ribu"* reads as 5 × Rp 15.000 = Rp 75.000 on **3/3 consecutive runs**, and *"beli gula 2 kilo, harganya 30 ribu"* asks a clarification question instead of silently doubling to Rp 60.000.
2. **Pre-Beta Team Pass:** All 54 non-owner team verification cases in Section 3 (21 in Part A and 33 in Part B, including full-text readability at 360 dp and landscape side-inset clearance) pass **100%** on real team Android phones before any owner receives the APK.
3. **Hosted Beta Build Ready:** Signed `arm64-v8a` release APK (`1.0.0+3`) is uploaded to `https://static.aeugene.me/malas.apk` and verified against `https://malas-api.aeugene.me`.

---

## 2. Features and Modules to Be Tested

The table below maps every MALAS module in scope to its core user behaviors and the corresponding Section 3 scenario groups (Part A: Capture & Drafts; Part B: App Flows, Insights & Layout).

| Module ID | Module / Screen | Key Behaviors Under Test | Section 3 Group |
| --- | --- | --- | --- |
| **M1** | **Onboarding & `Pengaturan`** | Phone sign-up/sign-in, store profile setup (business type, payment methods, closed days), settings persistence, landscape side-inset clearance. | Part B (`B-01`–`B-08`) |
| **M2** | **`Bicara` — Voice Capture & AI Pricing** | Everyday Indonesian speech -> draft(s); `harga satuan` vs. total repeatability; ambiguous price clarification chips (*"beli gula 2 kilo 30 ribu"* / *"beli gula 2 kilo, harganya 30 ribu"*); `Harga beli` vs. `Harga jual` separation & paired restock selling price (*"beli kopi 10 bungkus 10 ribu, jualnya 15 ribu"*); open spoken units (`gelas`, `botol`, `bungkus`, `mangkok`, `kali`, `dos`). | Part A (`A-01`–`A-08`) |
| **M3** | **Pack / Unit Conversion** | Spoken pack definitions (*"beli 2 dos aqua 80 ribu, 1 dos isi 6 botol"*) show the `"1 dos = 6 botol?"` card; `Ya` or `Ubah` persists the multiplier and spoken base unit (`botol`, not hardcoded `pcs`) on `Simpan`; saved `lusin` base unit preserved. | Part A (`A-09`–`A-11`) |
| **M4** | **Voice Draft Revision** | Tapping `Bicara` on an open draft and speaking a correction (*"es tehnya jadi 12 gelas"*, *"yang gula itu harga beli"*, *"hapus yang gas"*, *"yang ini bon Pak Budi"*) updates only the targeted line/field, recomputes totals deterministically, and saves cleanly. | Part A (`A-12`–`A-14`) |
| **M5** | **`Barang & Jasa` & `Hitung stok`** | Adding items by voice (`Bicara` in `Barang & Jasa` prefills name, open unit, and unit price), manual edit/delete, `Hitung stok` toggle, case-insensitive item matching. | Part A (`A-15`–`A-18`) |
| **M6** | **`Foto` & `Ketik` Capture** | Scanning a printed receipt (`Nota`) and handwritten page (`Buku catatan`) into editable drafts; manual `Ketik` entry for cash, partial DP, and `Belum bayar` (`Piutang`/`Utang`). | Part A (`A-19`–`A-24`) |
| **M7** | **`Beranda` (Home Overview)** | Today's `Masuk`/`Keluar` totals reflecting payment dates (not unpaid bon), recent entries, price-rise and due-date alert cards, full-text readability of long item/person names. | Part B (`B-09`–`B-12`) |
| **M8** | **`Catatan` (Ledger, `Piutang` & `Utang`)** | Chronological list, search and direction/unpaid/category filters, `Ubah` with edit history (`Diubah Nx`), `Ulangi`, `Retur` (cash & unpaid bon), `Batal`/restore, and `Bayar` partial/full settlement on `Piutang` and `Utang`. | Part B (`B-13`–`B-23`) |
| **M9** | **`Analisis` & Export** | Period totals (day/week/month), weekday `Masuk` chart, payment-method breakdown (Tunai/QRIS/Transfer), `Stok barang` balance across bundle conversions, PDF & WhatsApp summary export. | Part B (`B-24`–`B-29`) |
| **M10** | **`Tanya` (AI Financial Q&A)** | Natural-language Indonesian questions about totals, top sellers, spending categories, unpaid `Piutang`/`Utang`, and follow-up questions matching `Analisis` figures exactly. | Part B (`B-30`–`B-34`) |
| **M11** | **Readability & Responsive Layout** | Full wrapping of long item names, customer names, category/clarification chips at 360 dp; safe-area clearance in landscape mode. | Part B (`B-35`–`B-37`) |

---

## 4. Target Testers and User Segment

### 4.1 Target User Profile
**All beta testers must be real Indonesian warung or UMKM owners (or active daily shop operators) testing on their own personal Android smartphones.** Developer walkthroughs, teammate devices, and automated AI evaluations are excluded from beta tester counts.

### 4.2 Tester Composition & Recruitment Plan
We target **5 to 8 real UMKM testers** (minimum **5 completed guided sessions**, with at least **3 testers** continuing unassisted daily use for 3–5 business days). **Every team member recruits at least 1 real warung or UMKM owner** from family or local community networks, with tester names confirmed by **Sat 12 Dec 2026, 18:00 WIB**:

| Segment | Target Count | Typical Daily Bookkeeping Profile | Why This Segment Matters |
| --- | --- | --- | --- |
| **Warung Makan / Kedai Minuman / F&B** | 2–3 testers | High-frequency small sales (`porsi`, `gelas`, `mangkok`), mixed cash & QRIS, daily ingredient restocking (`kg`, `liter`, `tabung`). | Stress-tests `Bicara` speed, open units (`gelas`, `mangkok`), `harga satuan` vs. total, and `Piutang` bon tracking. |
| **Toko Kelontong / Sembako / Retail** | 2–3 testers | Bundle purchasing (`dos`, `dus`, `pak`, `lusin`) sold individually (`botol`, `bungkus`, `pcs`), both `Harga beli` and `Harga jual`. | Stress-tests `1 dos = 6 botol` pack conversions, `Harga beli` vs. `Harga jual` / `jualnya X`, and `Stok barang`. |
| **UMKM Jasa / Pre-Order (Laundry, Kue, Barbershop)** | 1–2 testers | Per-service or per-kg billing (`kali`, `kg`, `loyang`), orders with DP (`DP 300 ribu`), tempo / unpaid customer bills. | Stress-tests service units (`kali`), partial payments, due-date reminders, and `Ubah`/`Bayar` flows. |

### 4.3 Device & Environment Requirements
- **Hardware:** Tester's own Android smartphone (`arm64-v8a`, Android 8.0 / API 26 or newer, working microphone and camera, >= 100 MB free storage), including compact screens (~360 dp width) to validate full-text readability.
- **Connectivity:** Tester's normal cellular data (4G) or shop Wi-Fi.
- **Testing Context:** Conducted inside or immediately after real shop hours (with realistic ambient noise and natural Indonesian/local phrasing).

### 4.4 Onboarding, Privacy & Data Handling
- Each tester signs up with their own isolated store account so every shop's records stay strictly separated.
- **External AI Processing Disclosure:** Before testers record any real sales or scan receipts, facilitators explicitly inform them that voice transcripts and receipt photos are sent through our live server to an **external AI provider** to generate draft entries. Receipt photos are hashed (SHA-256) for duplicate detection and are **not written to disk**, and customer WhatsApp numbers are **never included in AI prompts**.
- Testers may continue using their account after beta or request full account deletion once UAT concludes.

---

## 5. Testing Schedule and Timeline

The beta window spans **Mon 14 Dec 2026 to Sun 3 Jan 2027**, aligning directly with the Week 13 Planning deadline (**Sun 13 Dec 2026**) and Week 14 UAT Results deadline (**Sun 3 Jan 2027**).

| Phase | Dates (WIB) | Key Activities | Deliverables / Gate | Owner(s) |
| --- | --- | --- | --- | --- |
| **0. Pre-Beta Gate, Recruitment & Plan Submission** | Thu 10 Dec – Sun 13 Dec 2026 | Verify live server price repeatability (`"jual kopi susu 5 gelas harga 15 ribu"` 3/3 and `"beli gula 2 kilo, harganya 30 ribu"` asks); complete 100% of Team Pre-Beta checks on real Android devices; publish beta APK `1.0.0+3`; **each team member confirms 1 named UMKM owner by Sat 12 Dec, 18:00 WIB**; submit Week 13 UAT Plan PDF by **Sun 13 Dec, 23:59 WIB**. | Pre-beta gate passed; APK `1.0.0+3` live; >= 5 named testers confirmed; Week 13 PDF submitted. | All Team (1 tester each), Eugene (APK & PDF), Obie (QA) |
| **1. Guided Beta Sessions (Onboarding + 7 Core Owner Tasks)** | Mon 14 Dec – Thu 17 Dec 2026 | Help each tester install `malas.apk` on their own Android phone; guide them through the focused **7 Core Owner Tasks** (`A-01` voice sale, `A-02` voice purchase, `A-12` voice draft revision, `B-01` sign up, `B-09` today's `Masuk`, `B-21` `Belum bayar` -> `Bayar`, `B-30` one `Tanya` question) in their own words and with their own goods; record pass/fail and whether voice sales finished without typing. | >= 5 completed guided owner logs; initial bug list filed in GitHub Issues. | Recruiting teammate + Obie & Felicia |
| **2. Unassisted Real-World Shop Usage** | Fri 18 Dec – Tue 22 Dec 2026 | Testers use MALAS independently during daily shop operations (target >= 3 consecutive business days per active tester), reporting friction or bugs via WhatsApp or the feedback form. | Real-world usage feedback; natural voice/photo/Tanya edge cases captured. | Obie (coord), Felicia (AI review), Testers |
| **3. Bug Triage, Hotfix Sprint & Re-Test** | Wed 23 Dec – Sun 27 Dec 2026 | Triage all reported bugs by severity (P0–P3); resolve all P0 blockers and high-impact P1 bugs; redeploy the live server and publish beta APK `1.0.0+4` if needed; re-verify fixed scenarios with affected testers. | 0 open P0 bugs; fix PRs linked to GitHub Issues; re-test pass confirmations. | Felicia (backend/AI), Grevi & Jason (Flutter), Eugene (deploy/APK), Obie (re-test) |
| **4. Closing Survey & Week 14 Results Assembly** | Mon 28 Dec 2026 – Sun 3 Jan 2027 | Collect final tester feedback forms; compile planned-vs-executed owner task results, bug severity & fix log, pass/fail rates against Section 8 criteria, and feedback synthesis; submit Week 14 UAT Results PDF by **Sun 3 Jan 2027, 23:59 WIB**. | Complete Week 14 Beta Testing (UAT) Results PDF submitted on eLearn. | Obie, Felicia, Eugene (assembly) |

---

## 6. Testing Environment and Tools

| Layer / Category | Tool / Endpoint | Configuration & Notes |
| --- | --- | --- |
| **Mobile App Distribution** | Direct HTTPS APK hosting: `https://static.aeugene.me/malas.apk` | Signed Flutter Android release build (`arm64-v8a`, version `1.0.0+3`). Direct HTTPS hosting allows Indonesian UMKM testers to install and update immediately on any Android phone without Play Console review delays or email whitelisting friction (Google Play Internal Testing remains an optional post-course release path). |
| **Live Backend & AI Server** | Live server: `https://malas-api.aeugene.me` | Express + TypeScript + Prisma on MariaDB with live AI reading connected to an external AI provider, timezone default `Asia/Jakarta`, day-change hour `04:00`, per-store data isolation, and idempotent saves. |
| **Tester Feedback Collection** | Structured Indonesian Feedback Form (Google Form / printed sheet, Section 10.1) + WhatsApp Support Group | Dual-channel: the form captures structured 1–5 ratings and key checks; WhatsApp lets busy warung owners share a screenshot + 1-line note immediately when something feels off. |
| **Bug Tracking & Triage** | GitHub Issues (`https://github.com/aeugene-uc/malas/issues`) & GitHub Projects Board | Every tester bug is logged with label `uat-bug`, severity (`P0-blocker`, `P1-major`, `P2-minor`, `P3-polish`), tester ID, device model, and linked fixing PR for full Week 14 traceability. |

---

## 7. Feedback and Bug Reporting Process

### 7.1 How Testers Submit Feedback and Bugs
To match how Indonesian UMKM owners communicate on their phones, testers have two low-friction channels:
1. **Structured Feedback Form (Post-Guided Session & End of Beta):** Completed right after the guided session (takes ~3–5 minutes) and at the end of Phase 2 using the form in Section 10.1.
2. **Instant WhatsApp Bug Report (Anytime During Beta):** Whenever a tester hits an error, wrong calculation, clipped text, or confusing screen, they send:
   - A screenshot (or screen recording) of the screen,
   - What they spoke or typed, and
   - One sentence on what they expected vs. what happened.

### 7.2 Internal Triage & Resolution Workflow
1. **Capture:** The session facilitator logs any WhatsApp report into GitHub Issues using the template in Section 10.2 with label `uat-bug` and a severity label.
2. **Reproduce & Assign:**
   - AI reading, pricing, or calculation issues -> **Felicia** (backend/AI).
   - Capture UI, draft screen, `Barang & Jasa`, readability, or layout issues -> **Grevi** or **Jason** (Flutter).
   - Deployment, APK hosting, or server availability issues -> **Eugene** / **Bryan**.
3. **Fix & Verify:** Developer opens a PR with a regression test that fails before the fix; after merge and live server / APK update, QA and the reporting tester re-run the failing scenario to mark it `Verified`.

### 7.3 Bug Severity Classification & Priority

| Severity | Label | Definition | MALAS Examples | Resolution Priority |
| --- | --- | --- | --- | --- |
| **P0 — Blocker** | `P0-blocker` | App crash, data loss, inability to sign in or `Simpan`, or wrong rupiah calculation saved to ledger. | Crash on `Simpan`; `5 gelas × Rp 15.000` saved as wrong total; `Masuk`/`Keluar` totals miscomputed on `Beranda`. | Immediate hotfix; **must be 0 open at beta close**. |
| **P1 — Major** | `P1-major` | Core feature fails or forces manual typing after `Bicara`, hurting a core owner task. | `harga X` read as total instead of per-unit; voice revision drops unrelated lines; `1 dos = 6 botol` fails to persist `botol`; `Tanya` contradicts `Analisis`. | Fix during Phase 3 hotfix sprint before closing UAT. |
| **P2 — Minor** | `P2-minor` | Non-blocking functional glitch or layout issue where the owner can still finish the task cleanly. | Minor spacing glitch on secondary screen; slow refresh requiring tab switch; unclear warning copy. | Fix in Phase 3 as capacity allows, or log for post-beta. |
| **P3 — Polish / Suggestion** | `P3-polish` | Cosmetic tweaks, wording preferences, or new feature requests beyond current scope. | Color/icon preference; request for multi-outlet support or automated WhatsApp broadcasts. | Log to post-beta backlog and summarize in Week 14 report. |

---

## 8. Success Criteria and Metrics

Beta execution follows a two-track split: the **Team Pre-Beta Suite** (54 non-owner cases across Section 3: 21 in Part A and 33 in Part B) must pass **100%** on real team phones before the APK is distributed, while the **Owner Beta pass bars** below apply to the focused **7 Core Owner Tasks** run by real UMKM owners in their own words (`A-01`, `A-02`, `A-12`, `B-01`, `B-09`, `B-21`, `B-30`).

Week 14 UAT Results will report an explicit **Pass / Fail** against these 5 measurable criteria:

| # | Criterion | Pass Bar (Target) | Measurement Method |
| --- | --- | --- | --- |
| **SC-1** | **Repeatable AI Price Reading** | On the live server before beta starts, *"jual kopi susu 5 gelas harga 15 ribu"* reads as 5 × Rp 15.000 = Rp 75.000 on **3/3 consecutive runs**, and *"beli gula 2 kilo, harganya 30 ribu"* asks a clarification question instead of silently doubling to Rp 60.000. | Live server verification log recorded before Phase 1. |
| **SC-2** | **Zero-Typing Voice Sale (Per Owner)** | >= **80%** of participating UMKM owners record at least one priced sale by voice (`A-01`: `Bicara` -> `Simpan`) **without typing a manual keyboard correction** (tapping a clarification chip or revising by voice counts as voice-only). | Facilitator observation during guided Part A voice tasks. |
| **SC-3** | **Real UMKM Owner Participation** | >= **5 real warung / UMKM owners** complete the 7 Core Owner Tasks on their own Android phones (each owner task executed by at least 3 owners), and >= **3 owners** log daily entries over >= **3 consecutive business days**. | Tester roster & execution tally sheet (Section 10.3). |
| **SC-4** | **Core Owner Task Pass Rate** | **100%** of planned Core Owner Tasks executed across the beta cohort, >= **90%** overall pass rate across all owner task runs, and **100%** pass rate on money/stock owner tasks (`A-01`, `A-02`, `B-09`, `B-21`, and `B-30` — with `B-30` scored on the rupiah figure, not the wording). | Planned vs. executed Owner Task tally sheet (Section 10.3). |
| **SC-5** | **Zero Unresolved Blockers & Arithmetic Integrity** | **0 unresolved P0 (Blocker)** bugs and **0 rupiah calculation mismatches** between `Simpan`, `Beranda`, `Catatan`, `Analisis`, and `Tanya` at beta close. | GitHub Issues `uat-bug` audit at end of Phase 3. |

---

## 10. Supporting Materials

### 10.1 Beta Tester Feedback Form Mockup (Indonesian — for UMKM Testers)

> **Formulir Umpan Balik Beta Testing — Aplikasi MALAS**
> *Terima kasih sudah mencoba MALAS di usaha Bapak/Ibu. Mohon isi singkat (±3 menit) agar kami bisa memperbaiki aplikasi. Catatan: rekaman suara dan foto nota diproses melalui penyedia AI eksternal untuk membuat draf transaksi; foto tidak disimpan permanen dan nomor WhatsApp pelanggan tidak pernah dikirim ke AI.*

**Bagian A — Profil Penguji & Perangkat**
- Nama / Inisial Usaha *(opsional)*: `_______________________`
- Jenis Usaha: `[ ] Warung Makan / Minuman`  `[ ] Toko Kelontong / Sembako`  `[ ] Jasa (Laundry / Potong Rambut / dll.)`  `[ ] Lainnya: _______`
- Merek & Tipe HP Android: `_______________________` (Versi Android: `_____`)
- Cara mencatat keuangan sebelum mencoba MALAS: `[ ] Buku tulis / nota`  `[ ] Ingatan saja`  `[ ] Excel / HP`  `[ ] Aplikasi lain`

**Bagian B — Pengalaman Penggunaan (Skala 1 = Sangat Sulit, 5 = Sangat Mudah)**
1. Kemudahan mendaftar dan mengatur profil toko di awal: `[1] [2] [3] [4] [5]`
2. Kemudahan mencatat transaksi dengan **Bicara** (suara): `[1] [2] [3] [4] [5]`
3. Ketepatan AI membaca **harga satuan vs. total** dan **satuan barang** (`gelas`, `dos`, `kg`, `bungkus`): `[1] [2] [3] [4] [5]`
4. Kemudahan mengubah draf dengan **Bicara** ulang (tanpa mengetik): `[1] [2] [3] [4] [5]`
5. Kemudahan memakai **Barang & Jasa** (termasuk tambah barang pakai suara) dan konversi paket (`1 dos = 6 botol`): `[1] [2] [3] [4] [5]`
6. Kejelasan tampilan angka, nama barang/pelanggan panjang, dan laporan di **Beranda / Catatan / Analisis / Tanya**: `[1] [2] [3] [4] [5]`

**Bagian C — Pemeriksaan Kunci**
- Apakah Bapak/Ibu berhasil mencatat minimal 1 transaksi penjualan dengan **Bicara** sampai **Simpan** tanpa perlu mengetik koreksi? `[ ] Ya`  `[ ] Tidak (sebutkan apa yang perlu diketik: _______)`
- Apakah ada nama barang, nama pelanggan, atau angka yang terpotong / sulit dibaca di layar HP Bapak/Ibu? `[ ] Tidak ada`  `[ ] Ada (di layar: _______)`
- Apakah mencatat dengan MALAS terasa **lebih cepat** dibandingkan cara biasa (buku/nota)? `[ ] Ya`  `[ ] Sama saja`  `[ ] Lebih lambat`

**Bagian D — Masukan Terbuka**
- Fitur apa yang paling membantu untuk usaha Bapak/Ibu? `_______________________`
- Kendala / kesalahan apa yang paling mengganggu saat mencoba MALAS? `_______________________`
- Jika aplikasi ini dirilis gratis/terjangkau, apakah Bapak/Ibu bersedia memakainya sehari-hari? `[ ] Ya`  `[ ] Mungkin`  `[ ] Belum`

---

### 10.2 Bug Report Template (GitHub Issue / WhatsApp Intake)

```markdown
### UAT Bug Report
- **Bug ID:** UAT-BUG-001
- **Tester ID & Business Type:** T-01 (Warung Kopi / Sembako / Jasa)
- **Device & OS:** e.g. Samsung Galaxy A15, Android 14 (arm64-v8a)
- **App Build & Server:** APK `1.0.0+3` / `malas-api.aeugene.me`
- **Related Scenario ID:** e.g. `A-01` or `B-21` (Section 3)
- **Severity:** [ ] P0-blocker  [ ] P1-major  [ ] P2-minor  [ ] P3-polish

#### Steps / Spoken Transcript
1. Screen where it happened: (e.g. `Bicara` -> `Draf`)
2. Exact words spoken or tapped: (e.g. `"jual kopi susu 5 gelas harga 15 ribu"`)
3. Steps to reproduce:

#### Expected Result
- e.g. 1 line `Kopi Susu`, `5 gelas × Rp 15.000 = Rp 75.000`.

#### Actual Result
- e.g. Total shown as `Rp 15.000` instead of `Rp 75.000`.

#### Evidence & Resolution (for Week 14 Report)
- **Screenshot / Video:** (attach link or file)
- **Status:** `[ ] Open`  `[ ] Fixed (PR #___)`  `[ ] Re-tested & Verified`
```

---

### 10.3 Week 14 Owner Beta Execution & Metrics Tally Sheet (Template)

*(Each team member populates 1 named UMKM owner below by Sat 12 Dec, 18:00 WIB before final PDF submission.)*

| Tester ID | Owner Name / Shop (Recruiter) | Business Type | Device Model (Android) | Guided Session Date | Owner Tasks Executed / Planned (7) | Owner Tasks Passed | Money Tasks Passed? (100% req) | Voice Sale Without Typing? (Y/N) | Ease-of-Use (1–5) | Days Used (Phase 2) | Bugs Filed (IDs) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-01 | *Named by Sat 12 Dec* | *Warung / F&B* | *Owner's Android* | *14–17 Dec* | `0 / 7` | `0` | *Y/N* | *Y/N* | `_/5` | `0` | *none* |
| T-02 | *Named by Sat 12 Dec* | *Kelontong / Sembako* | *Owner's Android* | *14–17 Dec* | `0 / 7` | `0` | *Y/N* | *Y/N* | `_/5` | `0` | *none* |
| T-03 | *Named by Sat 12 Dec* | *Warung / Kedai* | *Owner's Android* | *14–17 Dec* | `0 / 7` | `0` | *Y/N* | *Y/N* | `_/5` | `0` | *none* |
| T-04 | *Named by Sat 12 Dec* | *Kelontong / Retail* | *Owner's Android* | *14–17 Dec* | `0 / 7` | `0` | *Y/N* | *Y/N* | `_/5` | `0` | *none* |
| T-05 | *Named by Sat 12 Dec* | *Jasa / Pre-order* | *Owner's Android* | *14–17 Dec* | `0 / 7` | `0` | *Y/N* | *Y/N* | `_/5` | `0` | *none* |
| **Total / Avg** | **>= 5 real UMKM** | **Mixed UMKM** | **Own Android phones** | **14–17 Dec** | **Target: 100%** | **Target: >= 90%** | **Target: 100%** | **Target: >= 80% Y** | **Summary** | **>= 3 owners × >= 3 days** | **0 open P0** |
