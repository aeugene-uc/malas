# Week 13 — Beta Testing (UAT) Planning & Scenario
## Sections 1, 2, 4–8, and 10 (Issue #123)

> **Handoff note for Assembly (#126):** This draft covers Sections 1, 2, 4, 5, 6, 7, 8, and 10 of the Week 13 UAT Planning & Scenario report (due **Sun 13 Dec 2026, 23:59 WIB**). Section 3 (Step-by-Step Beta Test Scenarios) is authored in `#124` (Part A) and `#125` (Part B), and Section 9 (GitHub Repository Link & final PDF assembly with full team roster) is finalized in `#126`.

---

## 1. Beta Testing Objectives and Scope

### 1.1 Objectives
MALAS is a voice-first, AI-assisted bookkeeping Android application built for Indonesian micro and small business owners (warung and UMKM). Following our Week 12 MVP demo and lecturer review, this beta User Acceptance Testing (UAT) phase validates MALAS with **real warung and UMKM owners on their own Android phones** before final release.

Specifically, beta testing aims to:
1. **Verify voice bookkeeping reliability in real shop conditions:** Confirm that an owner can speak everyday Indonesian transactions (including slang, quantities, open units, and credit/bon notes) and reach `Simpan` without typing manual corrections.
2. **Validate repeatability on unit price vs. line total:** Confirm that explicit per-unit phrases (such as *"jual kopi susu 5 gelas harga 15 ribu"*) produce the same per-unit calculation on repeated runs, while genuinely ambiguous amounts (such as *"beli gula 2 kilo 30 ribu"*) trigger a clear choice chip instead of silently guessing.
3. **Validate Sprint 3 lecturer-feedback fixes end-to-end:** Confirm pack/bundle unit conversions (*"1 dos = 6 botol"* saved with the owner's spoken base unit), `harga jual` vs. `harga beli` separation (including restocking sentences that mention both prices), voice draft revision (*"es tehnya jadi 12 gelas"*), voice item creation in `Barang & Jasa`, full-text readability on narrow phones (360 dp), and landscape side-inset safety.
4. **Verify accounting accuracy and daily usefulness:** Confirm that saved entries flow accurately into `Beranda`, `Catatan` (`Ubah`, `Ulangi`, `Retur`, `Piutang`/`Utang`, `Bayar`), `Analisis` (profit, payment methods, `Stok barang`, PDF/WhatsApp export), and `Tanya` without arithmetic discrepancies.
5. **Measure real-owner adoption friction and collect actionable defects:** Capture structured usability scores and categorized bug reports (P0–P3) to resolve before Week 14 UAT Results (**Sun 3 Jan 2027**).

### 1.2 Scope

#### In Scope
- **Account & Store Setup:** Registration/login (Indonesian phone number), first-run store setup (`businessTypes`, timezone `Asia/Jakarta`, day-change hour, closed days, payment methods), and `Pengaturan`.
- **Transaction Capture (`Bicara`, `Foto`, `Ketik`):**
  - `Bicara` voice capture, continuous listening across pauses, open units (`gelas`, `botol`, `bungkus`, `mangkok`, `kali`, `dos`, etc.), explicit per-unit pricing (`harga X`, `masing-masing`, `@`, `harga jual`, `harga beli`), paired restocking sell prices (`jualnya X`), proposed unit conversion cards (`1 dos = 6 botol?`), clarification chips, and voice revision of open drafts (`currentDrafts`).
  - `Foto` receipt (`Nota`) and handwritten notebook (`Buku catatan`) OCR into drafts, plus price-list photo import.
  - `Ketik` manual entry (paid, partial DP, and `Belum bayar` -> `Piutang`/`Utang`).
- **Catalog & Stock (`Barang & Jasa`):** Viewing, adding, editing items (including mic-assisted item creation), `Hitung stok` toggle, and unit conversion persistence (`unitMultiplier` + `unitBaseUnit`).
- **Daily Overview & Ledger (`Beranda`, `Catatan`):** Daily `Masuk`/`Keluar` summary cards, smart alerts (price rises, due dates), ledger search/filters, `Ubah` (with edit history), `Ulangi`, `Retur`, `Batal`/restore, and `Piutang`/`Utang` settlement via `Bayar`.
- **Insights & Q&A (`Analisis`, `Tanya`):** Period summaries, weekday `Masuk` breakdown, payment-method totals, `Stok barang`, PDF/WhatsApp report export, and `Tanya` natural-language follow-up queries.
- **Mobile Ergonomics & Display:** Full-text readability without clipped names/labels on 360 dp screens and safe-area layout in landscape orientation.

#### Out of Scope
- iOS / Apple devices (current beta target is Android `arm64-v8a` only).
- Full offline transaction queueing and background sync (beyond local unsent-draft recovery after a failed save).
- Payment gateway / automated QRIS settlement or bank-statement auto-import.
- Multi-user / multi-cashier role-based access control.
- Future live-draft-at-each-pause streaming UI (tracked separately after `#108` phone verification).
- **Synthetic or developer-only testing:** Automated AI eval scripts (`V01`–`V42`) and internal team emulator checks serve as pre-beta quality gates only and **do not count** toward beta UAT tester participation.

### 1.3 Pre-Beta Entry Gate
Beta testing with external UMKM testers begins **only after** all three entry conditions pass:
1. **Repeatability Gate (`#122`, `#960`):** `V27` (*"jual kopi susu 5 gelas harga 15 ribu"*) passes **3/3 consecutive runs** on the live VPS backend (Claude Haiku via Meridian), and *"beli gula 2 kilo, harganya 30 ribu"* asks a clarification instead of silently doubling to Rp 60.000.
2. **Pre-Beta Team Pass (`#949`, `#951`):** All non-owner team verification cases in Section 3 Part A (`#124`) and Part B (`#125`, 33 team cases including `B-35`–`B-37` full-text readability at 360 dp and landscape side insets) pass **100%** on real team Android phones before any owner receives the APK.
3. **Hosted Beta Build Ready:** Signed `arm64-v8a` release APK (`1.0.0+3`) is uploaded to `https://static.aeugene.me/malas.apk` and verified against `https://malas-api.aeugene.me`.

---

## 2. Features and Modules to Be Tested

The table below maps every MALAS module in scope to its core user behaviors and the corresponding Section 3 scenario groups (`#124` Part A and `#125` Part B).

| Module ID | Module / Screen | Key Behaviors Under Test | Section 3 Owner |
| --- | --- | --- | --- |
| **M1** | **Onboarding & `Pengaturan`** | Phone sign-up/sign-in, store profile setup (`businessTypes`, payment methods, closed days), settings persistence, landscape side-inset clearance. | Part B (`#125`) |
| **M2** | **`Bicara` — Voice Capture & AI Pricing** | Everyday Indonesian speech -> draft(s); `harga satuan` vs. `lineTotal` repeatability (`V27`); ambiguous price clarification chips (`beli gula 2 kilo 30 ribu`); `harga beli` vs. `harga jual` separation & paired restock `sellPrice` (`beli kopi 10 bungkus 10 ribu, jualnya 15 ribu`); open spoken units (`gelas`, `botol`, `bungkus`, `mangkok`, `kali`, `dos`). | Part A (`#124`) |
| **M3** | **Pack / Unit Conversion (`proposedUnitConversion`)** | Spoken pack definitions (`beli 2 dos aqua 80 ribu, 1 dos isi 6 botol`) show the `"1 dos = 6 botol?"` card; `Ya` or `Ubah` persists `unitMultiplier` and spoken `unitBaseUnit` (`botol`, not hardcoded `pcs`) on `Simpan`; saved `lusin` base unit preserved. | Part A (`#124`) |
| **M4** | **Voice Draft Revision (`currentDrafts`)** | Tapping `Bicara` on an open draft and speaking a correction (`es tehnya jadi 12 gelas`, `yang gula itu harga beli`, `hapus yang gas`, `yang ini bon Pak Budi`) updates only the targeted line/field, recomputes totals deterministically, and saves cleanly. | Part A (`#124`) |
| **M5** | **`Barang & Jasa` & `Hitung stok`** | Adding items by voice (`Bicara` in `Barang & Jasa` prefills name, open unit, and unit price), manual edit/delete, `Hitung stok` toggle, case-insensitive item matching. | Part A (`#124`) |
| **M6** | **`Foto` & `Ketik` Capture** | Scanning a printed receipt (`Nota`) and handwritten page (`Buku catatan`) into editable drafts; manual `Ketik` entry for cash, partial DP, and `Belum bayar` (`Piutang`/`Utang`). | Part A (`#124`) |
| **M7** | **`Beranda` (Home Overview)** | Today's `Masuk`/`Keluar` totals reflecting payment dates (not unpaid bon), recent entries, price-rise and due-date alert cards, full-text readability of long item/person names. | Part B (`#125`) |
| **M8** | **`Catatan` (Ledger, `Piutang` & `Utang`)** | Chronological list, search and direction/unpaid/category filters, `Ubah` with edit history (`Diubah Nx`), `Ulangi`, `Retur` (cash & unpaid bon), `Batal`/restore, and `Bayar` partial/full settlement on `Piutang` and `Utang`. | Part B (`#125`) |
| **M9** | **`Analisis` & Export** | Period totals (day/week/month), weekday `Masuk` chart, payment-method breakdown (Tunai/QRIS/Transfer), `Stok barang` balance across bundle conversions, PDF & WhatsApp summary export. | Part B (`#125`) |
| **M10** | **`Tanya` (AI Financial Q&A)** | Natural-language Indonesian questions about totals, top sellers, spending categories, unpaid `Piutang`/`Utang`, and follow-up questions matching `Analisis` figures exactly. | Part B (`#125`) |
| **M11** | **Readability & Responsive Layout** | Full wrapping of long item names, customer names, category/clarification chips at 360 dp (`#110`); safe-area clearance in landscape mode (`#114`). | Part B (`#125`) |

---

## 4. Target Testers and User Segment

### 4.1 Target User Profile
In line with MALAS's target market and lecturer UAT requirements (`#936`), **all beta testers must be real Indonesian warung or UMKM owners (or active daily shop operators) testing on their own personal Android smartphones**. Developer walkthroughs, teammate devices, and automated AI evals are excluded from tester counts.

### 4.2 Tester Composition & Recruitment Plan
We target **5 to 8 real UMKM testers** (minimum **5 completed guided sessions**, with at least **3 testers** continuing unassisted daily use for 3–5 business days) recruited through team family/community UMKM networks in Surabaya and surrounding areas:

| Segment | Target Count | Typical Daily Bookkeeping Profile | Why This Segment Matters |
| --- | --- | --- | --- |
| **Warung Makan / Kedai Minuman / F&B** | 2–3 testers | High-frequency small sales (`porsi`, `gelas`, `mangkok`), mixed cash & QRIS, daily ingredient restocking (`kg`, `liter`, `tabung`). | Stress-tests `Bicara` speed, open units (`gelas`, `mangkok`), `harga satuan` vs. total, and `Piutang` bon tracking. |
| **Toko Kelontong / Sembako / Retail** | 2–3 testers | Bundle purchasing (`dos`, `dus`, `pak`, `lusin`) sold individually (`botol`, `bungkus`, `pcs`), both `harga beli` and `harga jual`. | Stress-tests `1 dos = 6 botol` pack conversions, `harga beli` vs. `harga jual` / `jualnya X`, and `Stok barang`. |
| **UMKM Jasa / Pre-Order (Laundry, Kue, Barbershop)** | 1–2 testers | Per-service or per-kg billing (`kali`, `kg`, `loyang`), orders with DP (`DP 300 ribu`), tempo / unpaid customer bills. | Stress-tests service units (`kali`), partial payments, due-date reminders, and `Ubah`/`Bayar` flows. |

### 4.3 Device & Environment Requirements
- **Hardware:** Tester's own Android smartphone (`arm64-v8a`, Android 8.0 / API 26 or newer, working microphone and camera, >= 100 MB free storage). Including at least two compact screens (~360 dp width) ensures real verification of text readability (`#110`).
- **Connectivity:** Tester's normal cellular data (4G) or shop Wi-Fi.
- **Testing Context:** Conducted inside or immediately after real shop hours (with realistic ambient noise and natural Indonesian/local phrasing).

### 4.4 Onboarding, Privacy & Data Handling
- Each tester signs up with their own store account (or a dedicated beta account created during onboarding) so real store data is isolated per `storeId`.
- Testers are informed upfront that voice transcripts and receipt photos are processed by the backend AI service to generate drafts (photos are hashed for duplicate checks and not stored on disk; customer WhatsApp numbers are never placed in AI prompts per spec §15).
- Testers may keep using their account after beta or request full account deletion at the end of UAT.

---

## 5. Testing Schedule and Timeline

The beta window spans **Mon 14 Dec 2026 to Sun 3 Jan 2027**, aligning directly with the Week 13 Planning deadline (**Sun 13 Dec 2026**) and Week 14 UAT Results deadline (**Sun 3 Jan 2027**).

| Phase | Dates (WIB) | Key Activities | Deliverables / Gate | Owner(s) |
| --- | --- | --- | --- | --- |
| **0. Pre-Beta Gate & Plan Submission** | Thu 10 Dec – Sun 13 Dec 2026 | Merge & deploy `#122` (`V27` 3/3 on VPS Haiku); complete real-device smoke check on `main`; publish beta APK `1.0.0+3`; assemble & submit Week 13 UAT Plan PDF by **Sun 13 Dec, 23:59 WIB**; confirm 5–8 UMKM testers. | `V27` 3/3 VPS Haiku pass; APK `1.0.0+3` live; Week 13 PDF submitted. | Felicia, Grevi, Jason, Obie, Eugene |
| **1. Guided Beta Sessions (Onboarding + Core Owner Tasks)** | Mon 14 Dec – Thu 17 Dec 2026 | Help each tester install `malas.apk` on their own Android phone; guide them through the focused **~8 Core Owner Tasks** (`#949`: Part A `A-` voice sale, purchase, pack/revision + Part B `B-01` sign up, `B-09` today's `Masuk`, `B-21` `Belum bayar` -> `Bayar`, `B-30` one `Tanya` question) in their own words and with their own goods; record pass/fail and whether voice sales completed without keyboard edits. | >= 5 completed guided UAT session logs; initial bug list filed in GitHub Issues. | Obie, Felicia, All Team (recruited testers) |
| **2. Unassisted Real-World Shop Usage** | Fri 18 Dec – Tue 22 Dec 2026 | Testers use MALAS independently during daily shop operations (target >= 3 consecutive business days per active tester), reporting friction or bugs via WhatsApp or the feedback form. | Real-world usage feedback; production-like voice/photo/Tanya edge cases captured. | Obie (coord), Felicia (AI logs), Testers |
| **3. Bug Triage, Hotfix Sprint & Re-Test** | Wed 23 Dec – Sun 27 Dec 2026 | Triage all reported bugs by severity (P0–P3); fix all P0 blockers and high-impact P1 bugs (backend prompt/rules or Flutter UI); redeploy VPS and ship beta APK `1.0.0+4` if Flutter changed; re-verify fixed scenarios with affected testers. | 0 open P0 bugs; fix PRs linked to GitHub Issues; re-test pass confirmations. | Felicia (backend/AI), Grevi & Jason (Flutter), Eugene (deploy/APK), Obie (re-test) |
| **4. Closing Survey & Week 14 Results Assembly** | Mon 28 Dec 2026 – Sun 3 Jan 2027 | Collect final tester feedback forms; compile planned-vs-executed scenario table, bug severity & fix log, pass/fail rates vs. Section 8 metrics, and feedback synthesis; submit Week 14 UAT Results PDF by **Sun 3 Jan 2027, 23:59 WIB**. | Complete Week 14 Beta Testing (UAT) Results PDF submitted on eLearn. | Obie, Felicia, Eugene (assembly) |

---

## 6. Testing Environment and Tools

| Layer / Category | Tool / Endpoint | Configuration & Notes |
| --- | --- | --- |
| **Mobile App Distribution** | Direct HTTPS APK hosting: `https://static.aeugene.me/malas.apk` | Signed Flutter release build (`arm64-v8a`, version `1.0.0+3`). Direct HTTPS hosting allows Indonesian UMKM testers to install/update immediately on any Android phone without Google Play Console review delays or tester email whitelisting friction (Google Play Internal Testing remains an optional post-course distribution path). |
| **Backend API Server** | Live VPS: `https://malas-api.aeugene.me` | Express + TypeScript + Prisma (`malas-api.service`), timezone default `Asia/Jakarta`, day-change hour `04:00`. |
| **Database** | MariaDB (`malas_dev` / production beta schema on VPS) | Per-store tenant isolation (`storeId`), idempotent `POST /transactions` saves, UTC timestamp storage. |
| **Live AI Inference Path** | Claude Haiku via local Meridian proxy (`127.0.0.1:3456` on VPS) | Identical model path used by testers and the final demo; all pre-beta AI pass bars are verified on this VPS path rather than Gemini alone. |
| **Tester Feedback Collection** | Structured Indonesian Feedback Form (Google Form / printed sheet, see Section 10.1) + WhatsApp Support Group | Dual-channel: Google Form captures structured 1–5 ratings and scenario checks; WhatsApp lets busy warung owners drop a screenshot + 1-line note immediately when something feels off. |
| **Bug Tracking & Triage** | GitHub Issues (`https://github.com/aeugene-uc/malas/issues`) & Sprint 3 Project Board | Every tester bug is logged with label `uat-bug`, severity (`P0-blocker`, `P1-major`, `P2-minor`, `P3-polish`), tester ID, device model, and linked fixing PR so Week 14 has full traceability. |
| **Internal Coordination** | Multiplayr (`DEPD/App/App`) | Real-time triage between QA, backend/AI, Flutter, and PM during hotfix windows. |

---

## 7. Feedback and Bug Reporting Process

### 7.1 How Testers Submit Feedback and Bugs
To match how Indonesian UMKM owners actually communicate on their phones, testers have two low-friction channels:
1. **Structured Feedback Form (Post-Guided Session & End of Beta):** Completed right after the guided UAT session (takes ~5 minutes) and again at the end of Phase 2 using the form template in Section 10.1.
2. **Instant WhatsApp Bug Report (Anytime During Beta):** Whenever a tester hits an error, wrong AI calculation, clipped text, or confusing screen, they send:
   - A screenshot (or screen recording) of the screen,
   - What they spoke or typed, and
   - One sentence on what they expected vs. what happened.

### 7.2 Internal Triage & Resolution Workflow
1. **Capture (within 12 hours):** The session facilitator (Obie, Felicia, or the recruiting teammate) transcribes any WhatsApp bug into a GitHub Issue using the template in Section 10.2 and labels it `uat-bug` + severity.
2. **Reproduce & Assign (within 24 hours):**
   - AI reading / pricing / calculation issues -> assigned to **Felicia** (backend/AI).
   - Capture UI, draft screen, `Barang & Jasa`, readability, or layout issues -> assigned to **Grevi** or **Jason** (Flutter).
   - Deployment, APK hosting, or infrastructure issues -> assigned to **Eugene** / **Bryan**.
3. **Fix & Verify:** Developer opens a PR (`Closes #N`) with a regression test that fails before the fix, PM reviews/merges and deploys to VPS (and builds an updated APK if Flutter changed), and QA/tester re-runs the failing scenario to mark it `Verified`.

### 7.3 Bug Severity Classification & SLA

| Severity | Label | Definition | MALAS Examples | Target Fix SLA |
| --- | --- | --- | --- | --- |
| **P0 — Blocker** | `P0-blocker` | App crash, data loss, inability to log in or `Simpan`, or wrong rupiah calculation saved to ledger. | Crash on `Simpan`; `5 gelas × Rp 15.000` saved as wrong total; `Masuk`/`Keluar` totals miscomputed on `Beranda`. | Fix & deploy within **24 hours** (must be 0 open at beta close). |
| **P1 — Major** | `P1-major` | Core feature fails or requires manual workaround (e.g., typing a fix after `Bicara`), breaking a Section 8 pass bar. | `harga X` read as total instead of per-unit; voice revision wipes unrelated lines; `1 dos = 6 botol` fails to persist `botol`; `Tanya` contradicts `Analisis`. | Fix & deploy within **48 hours** (<= 2 open at beta close, documented with workaround). |
| **P2 — Minor** | `P2-minor` | Non-blocking functional glitch or UI issue where the owner can still finish the task cleanly. | Minor label truncation on secondary screen; slow refresh requiring tab switch; non-critical warning wording unclear. | Fix during Phase 3 hotfix sprint as capacity allows. |
| **P3 — Polish / Suggestion** | `P3-polish` | Cosmetic tweaks, copy improvements, or new feature requests beyond current scope. | Color/icon preference; request for multi-outlet support or WhatsApp auto-blast. | Log to post-beta backlog and summarize in Week 14 feedback report. |

---

## 8. Success Criteria and Metrics

Following the two-track UAT split (`#949`, `#951`), the **Team Pre-Beta Suite** (all non-owner `A-` and `B-` scenarios, including 33 team cases in Part B) acts as a mandatory 100% pre-beta entry gate, while the **Owner Beta pass bars** below apply specifically to the focused **~8 Core Owner Tasks** run by real UMKM owners in their own words (Part A `A-` owner voice tasks + Part B `B-01`, `B-09`, `B-21`, `B-30`).

Week 14 UAT Results will be evaluated directly against the quantitative and qualitative exit criteria below:

| # | Metric / Criterion | Pass Bar (Target) | Measurement Method |
| --- | --- | --- | --- |
| **SC-1** | **Pre-Beta AI Repeatability (`#936`, `#960`)** | `V27` (*"jual kopi susu 5 gelas harga 15 ribu"*) passes **3/3 consecutive runs (100%)** on live VPS Claude Haiku; *"beli gula 2 kilo, harganya 30 ribu"* asks a clarification instead of saving Rp 60.000; full lecturer-feedback suite `V27`–`V42` >= **90%** line accuracy on VPS Haiku. | Live VPS eval log captured before opening Phase 1 (`#122`). |
| **SC-2** | **Zero-Typing Voice Sale Completion (`#936`)** | >= **80%** of real UMKM testers successfully record a priced sale using `Bicara` -> `Simpan` **without typing a manual keyboard correction** (tapping a clarification chip or revising by voice counts as voice-only). | Facilitator observation during guided Part A owner voice tasks (`#124`). |
| **SC-3** | **Real Tester Participation (`#936`)** | >= **5 real warung / UMKM owners** complete the ~8 Core Owner Tasks on their own Android phones (each owner case run by at least 3 owners), and >= **3 testers** log real transactions across >= **3 consecutive business days**. | Signed/logged tester roster (Section 10.3) and store activity check. |
| **SC-4** | **Owner Beta Task Execution & Pass Rate (`#949`, `#951`)** | **100%** of planned Core Owner Tasks executed across the beta cohort; >= **90%** overall pass rate across all owner task runs (matching spec §2's 90% bar); **100%** pass rate on money/stock owner cases (`B-09`, `B-21`, `B-30`, and Part A voice sale/purchase -> `Simpan`). | Planned vs. executed Owner Task sheet (Section 10.3). |
| **SC-5** | **Pre-Beta Team Suite & Lecturer-Feedback Verification** | **100%** of Team Pre-Beta cases (Part A team cases + Part B 33 team cases, including `B-35`–`B-37` full-text readability at 360 dp and landscape) pass on team phones **before** APK distribution; all 5 lecturer-feedback focus areas (`harga satuan` vs. total, `1 dos = 6 botol`, voice draft revision, mic add in `Barang & Jasa`, full-text readability) verified on real phones. | Pre-beta team checklist + owner feedback form checks. |
| **SC-6** | **Defect & Arithmetic Integrity Gate** | **0 unresolved P0 (Blocker)** bugs, **<= 2 unresolved P1 (Major)** bugs, and **0 money/calculation mismatches** between `Simpan`, `Beranda`, `Catatan`, `Analisis`, and `Tanya`. | GitHub Issues `uat-bug` audit at end of Phase 3. |
| **SC-7** | **Performance & App Stability** | Median live `/ai/read` latency <= **5.0 seconds** on tester mobile networks; **0 unhandled app crashes** during guided sessions. | Timing notes from guided sessions + backend request logs. |
| **SC-8** | **Owner Satisfaction & Perceived Speed** | Average overall ease-of-use rating >= **4.0 / 5.0**, and >= **80%** of testers answer **"Ya"** to *"Apakah MALAS lebih cepat daripada mencatat manual di buku/nota?"*. | Post-beta Indonesian Feedback Form (Section 10.1). |

---

## 10. Supporting Materials

### 10.1 Beta Tester Feedback Form Mockup (Indonesian — for UMKM Testers)

> **Formulir Umpan Balik Beta Testing — Aplikasi MALAS**
> *Terima kasih sudah mencoba MALAS di usaha Bapak/Ibu. Mohon isi singkat (±3 menit) agar kami bisa memperbaiki aplikasi.*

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
- **Related Scenario ID:** e.g. TC-A01 (Section 3)
- **Severity:** [ ] P0-blocker  [ ] P1-major  [ ] P2-minor  [ ] P3-polish

#### Steps / Spoken Transcript
1. Screen where it happened: (e.g. `Bicara` -> `Draf`)
2. Exact words spoken or tapped: (e.g. `"jual kopi susu 5 gelas harga 15 ribu"`)
3. Steps to reproduce:

#### Expected Result
- e.g. 1 line `Kopi Susu`, `5 gelas × Rp 15.000 = Rp 75.000`.

#### Actual Result
- e.g. `lineTotal` shown as `Rp 15.000` instead of `Rp 75.000`.

#### Evidence & Resolution (for Week 14 Report)
- **Screenshot / Video:** (attach link or file)
- **Status:** `[ ] Open`  `[ ] Fixed (PR #___)`  `[ ] Re-tested & Verified`
```

---

### 10.3 Week 14 Owner Beta Execution & Metrics Tally Sheet (Template)

| Tester ID | Business Type | Device Model (Android) | Guided Session Date | Owner Tasks Executed / Planned (~8) | Owner Tasks Passed | Money Tasks Passed? (100% req) | Voice Sale Without Typing? (Y/N) | Ease-of-Use (1–5) | Faster Than Manual? (Y/N) | Days Used (Phase 2) | Bugs Filed (IDs) |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| T-01 | *TBD* | *TBD* | *TBD* | `0 / 8` | `0` | *Y/N* | *Y/N* | `_/5` | *Y/N* | `0` | *none* |
| T-02 | *TBD* | *TBD* | *TBD* | `0 / 8` | `0` | *Y/N* | *Y/N* | `_/5` | *Y/N* | `0` | *none* |
| T-03 | *TBD* | *TBD* | *TBD* | `0 / 8` | `0` | *Y/N* | *Y/N* | `_/5` | *Y/N* | `0` | *none* |
| T-04 | *TBD* | *TBD* | *TBD* | `0 / 8` | `0` | *Y/N* | *Y/N* | `_/5` | *Y/N* | `0` | *none* |
| T-05 | *TBD* | *TBD* | *TBD* | `0 / 8` | `0` | *Y/N* | *Y/N* | `_/5` | *Y/N* | `0` | *none* |
| **Total / Avg** | **>= 5 real UMKM** | **Own Android phones** | **14–17 Dec** | **Target: 100%** | **Target: >= 90%** | **Target: 100%** | **Target: >= 80% Y** | **Target: >= 4.0** | **Target: >= 80% Y** | **>= 3 testers × >= 3 days** | **0 open P0** |
