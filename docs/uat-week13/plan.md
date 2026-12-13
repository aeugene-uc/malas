# Week 13 – Beta Testing (UAT) Planning & Scenario

**Project:** MALAS (Making Accounting Light And Simple)
**Team:** DEE PEDE
**GitHub repository:** <https://github.com/aeugene-uc/malas>
**Android beta APK (arm64-v8a):** <https://static.aeugene.me/malas.apk>

## Team

| Name | Role |
| --- | --- |
| Amadeus Eugene Dirgantara | Project Manager |
| Felicia Sword | Product Owner, Backend (AI) |
| Bryan Fernando Dinata | Backend |
| Jason Tio | Frontend |
| Alvaro Grevi Kumesan | Frontend |
| Obie Zuriel | QA |

## 1. Beta testing objectives and scope

MALAS is an Android bookkeeping app for Indonesian warung and UMKM owners. Owners record sales and spending by speaking, by photo or by typing. This beta test checks whether owners can use it in their own shop, on their own phone.

**Objectives**

1. Check that an owner can record a sale by voice without typing a correction.
2. Check that every saved amount is right, from the draft to Beranda, Catatan, Analisis and Tanya.
3. Find where owners get stuck or confused, and which bugs they meet in daily use.
4. Learn whether owners find MALAS faster than how they keep records now.

**In scope:** every feature in Section 2, on Android phones.

**Out of scope:** iPhone, full offline use, automatic QRIS or bank payments, and several users in one store.

## 2. Features and modules to be tested

| Feature | What is tested | Cases |
| --- | --- | --- |
| Onboarding and Pengaturan | Sign up, sign in, business profile, closed days, payment methods, evening reminder | B-01 to B-08 |
| Bicara | Recording by voice, price per unit or total, buy and sell prices, pauses, everyday units | A-01 to A-08 |
| Pack units | "1 dos = 6 botol", changing the pack size, stock counted in base units | A-09 to A-11 |
| Draft revision by voice | Changing, removing or marking one line unpaid by speaking | A-12 to A-14 |
| Barang & Jasa | Adding and editing items and units, adding by voice, Hitung stok | A-15 to A-18 |
| Foto | Receipt, notebook page and a photo from the gallery | A-19 to A-21 |
| Ketik | Typed entries, discounts, unpaid sales | A-22 to A-24 |
| Beranda | Today's Masuk and Keluar, recent entries, Piutang and Utang | B-09 to B-12 |
| Catatan | Search, filters, Ubah, Ulangi, Retur, Batal, Bayar, Ingatkan | B-13 to B-23 |
| Analisis | Untung, best days and items, payment methods, stock, PDF and WhatsApp export | B-24 to B-29 |
| Tanya | Questions about the shop's own numbers | B-30 to B-34 |
| Readability and layout | Long names, small screens, landscape | B-35 to B-37 |

## 3. Beta testing scenarios

The cases are in two groups.

- **Owner tasks (7 cases):** warung and UMKM owners run these in the order listed, starting with a new account, in their own words and with their own goods and prices.
- **Team cases (54 cases):** the team runs these on real Android phones during the beta window, to cover the details of every feature.

The items and prices in the steps are examples. Each case is marked Pass or Fail against its "Pass if" column.

**Preconditions**

- **P1:** the beta APK is installed, the phone is online, and the tester is signed in to their own account.
- **P2:** P1 holds, and the account has at least 5 entries from the last 7 days and 2 saved items. At least one entry is unpaid, and one has two or more items.

<!-- scenarios -->

## 4. Target testers and user segment

The testers are our target market: people who run a warung or a small business (UMKM), test on their own Android phone, and keep records today in a notebook, on receipts or from memory.

| Segment | How they record today | What they test best |
| --- | --- | --- |
| Warung makan, kedai minuman | Many small sales a day, cash and QRIS, daily restocking | Fast voice entry, price per unit, unpaid customers |
| Toko kelontong, sembako | Buy by the dos or lusin, sell by the piece | Pack units, buy and sell prices, stock |
| Jasa and pre-order (laundry, kue, barbershop) | Price per service or per kg, orders with a down payment | Service units, part payments, due dates |

Teammates, and friends who do not run a shop, are not beta testers. The team's own checks are reported separately.

**Phone:** Android 8.0 or newer, with a working microphone and camera, on the tester's usual mobile data or Wi-Fi.

**Privacy:** each tester has a separate account. Before recording anything real, testers are told that their spoken words (as text) and receipt photos go to an external AI provider to create the draft. The report names no tester. Testers can ask for their account to be deleted after the beta.

## 5. Testing schedule and timeline

| Dates | Activity | Result | In charge |
| --- | --- | --- | --- |
| Until Sun 13 Dec 2026 | Finish this plan and find testers | Plan submitted | All |
| Mon 14 Dec | Team runs the 7 owner tasks on a team phone | All 7 pass before any owner gets the APK | Obie, Eugene |
| Tue 15 – Thu 17 Dec | Guided sessions: install the app and run the 7 owner tasks. A teammate observes and notes the results | Task results, feedback forms, first bug list | All |
| Fri 18 – Tue 22 Dec | Owners use MALAS alone in daily work. The team runs the 54 team cases | Daily-use feedback, team case results | Obie, Felicia |
| Wed 23 – Sun 27 Dec | Fix bugs by severity, release an update, test the fixes again | Fixed and retested bugs | Felicia, Bryan, Jason, Grevi |
| Mon 28 Dec – Sun 3 Jan 2027 | Closing feedback and Week 14 report | Results report submitted | All |

## 6. Testing environment and tools

| Need | Tool |
| --- | --- |
| Installing the app | Android APK by direct link: <https://static.aeugene.me/malas.apk>. Testers install and update it without a Play Store account |
| Server | Live server at <https://malas-api.aeugene.me>, with a separate store for each tester |
| Feedback | Feedback form in Indonesian (Section 10.1), online or on paper |
| Quick reports from testers | WhatsApp |
| Bug tracker | GitHub Issues: <https://github.com/aeugene-uc/malas/issues> |

## 7. Feedback and bug reporting mechanism

1. **Tester reports.** Testers fill in the feedback form after the guided session and at the end of the beta. At any other time they send a WhatsApp message with a screenshot, what they said or tapped, and what they expected.
2. **Team records.** The teammate who receives a report logs it in GitHub Issues with the template in Section 10.2 and gives it a severity.
3. **Team fixes.** Felicia and Bryan take server and AI bugs. Jason and Grevi take app bugs.
4. **Team retests.** Obie runs the failed case again, and the tester confirms it when possible.

| Severity | Meaning | Example | When it is fixed |
| --- | --- | --- | --- |
| P0 Blocker | Crash, lost data, cannot sign in or save, or a wrong amount saved | 5 × Rp 15.000 saved as Rp 15.000 | At once |
| P1 Major | A main feature fails, or the owner has to type after Bicara | A voice change removes another line | Before the beta ends |
| P2 Minor | The task can still be finished | A screen needs a refresh | If time allows |
| P3 Suggestion | Wording, look or a new feature | A different icon | Listed for later |

## 8. Success criteria and metrics

| No. | Criterion | Target | Measured by |
| --- | --- | --- | --- |
| 1 | Price reading is repeatable | "jual kopi susu 5 gelas harga 15 ribu" gives Rp 75.000 in 3 out of 3 tries. An unclear price ("beli gula 2 kilo 30 ribu") is asked about, never guessed | Check on the live server |
| 2 | Voice sale without typing | At least 80% of owners save a priced sale by voice without typing a correction. Tapping an answer counts as no typing | Observation in the guided session |
| 3 | Owner tasks pass | At least 90% of all owner task runs pass | Results sheet (Section 10.3) |
| 4 | Amounts are right | 100% of owner runs of the money tasks A-01, A-02, B-09, B-21 and B-30 match to the rupiah. B-30 is judged on the amount, not the wording | Results sheet (Section 10.3) |
| 5 | No blockers left | No open P0 bug when the beta ends | GitHub Issues |

## 9. GitHub repository link

<https://github.com/aeugene-uc/malas>

## 10. Supporting materials

### 10.1 Feedback form (in Indonesian, for testers)

**Formulir Umpan Balik Aplikasi MALAS**

Terima kasih sudah mencoba MALAS. Ucapan Anda (dalam bentuk teks) dan foto nota diproses oleh penyedia AI eksternal untuk membuat draf catatan.

| No. | Pertanyaan | Jawaban |
| --- | --- | --- |
| 1 | Jenis usaha | ☐ Warung makan/minuman  ☐ Kelontong/sembako  ☐ Jasa  ☐ Lainnya: …………………… |
| 2 | Merek dan tipe HP | ……………………………… |
| 3 | Cara mencatat selama ini | ☐ Buku/nota  ☐ Ingatan  ☐ Excel/HP  ☐ Aplikasi lain |
| 4 | Mendaftar dan mengatur toko (1 = sangat sulit, 5 = sangat mudah) | 1 / 2 / 3 / 4 / 5 |
| 5 | Mencatat dengan Bicara (1–5) | 1 / 2 / 3 / 4 / 5 |
| 6 | Mengubah draf dengan Bicara (1–5) | 1 / 2 / 3 / 4 / 5 |
| 7 | Membaca angka dan laporan (1–5) | 1 / 2 / 3 / 4 / 5 |
| 8 | Berhasil menyimpan penjualan dengan Bicara tanpa mengetik? | ☐ Ya  ☐ Tidak, yang diketik: …………………… |
| 9 | Ada tulisan yang terpotong atau sulit dibaca? | ☐ Tidak  ☐ Ada, di layar: …………………… |
| 10 | Dibanding cara biasa, MALAS terasa | ☐ Lebih cepat  ☐ Sama saja  ☐ Lebih lambat |
| 11 | Apa yang paling membantu? | ……………………………… |
| 12 | Apa yang paling mengganggu? | ……………………………… |
| 13 | Mau memakai MALAS sehari-hari? | ☐ Ya  ☐ Mungkin  ☐ Belum |

### 10.2 Bug report template

| Field | To fill in |
| --- | --- |
| Bug ID | |
| Tester ID and business type | |
| Phone and Android version | |
| App version | |
| Related case | e.g. A-01 or B-21 |
| Severity | P0 / P1 / P2 / P3 |
| What was said or tapped | |
| Expected result | |
| Actual result | |
| Screenshot or video | |
| Status | Open / Fixed / Retested |

### 10.3 Results sheet

One row per owner, filled in during the beta. Testers are listed by ID only.

| Tester ID | Business type | Phone | B-01 | A-01 | A-02 | A-12 | B-21 | B-09 | B-30 | Typed a correction? | Bug IDs |
| --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- | --- |
| | | | | | | | | | | | |
| | | | | | | | | | | | |
| | | | | | | | | | | | |
