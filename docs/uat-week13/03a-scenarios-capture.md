# 3A. Beta test scenarios: Bicara, Pack Units, Voice Revision, Barang & Jasa, Foto, Ketik

Part A covers transaction capture and catalog management (Modules M2 to M6). Part B (Onboarding, Settings, Beranda, Catatan, Analisis, Tanya, and readability) is in Section 3B.

**Who runs which case.**
- **Owner cases (beta, 3 cases):** A-01 record a priced sale by voice, A-02 record a purchase by voice, and A-12 revise one draft line by voice. A warung or UMKM owner runs these on their own Android phone, in their own words and with their own goods. Together with Part B's 4 owner cases (B-01, B-09, B-21, B-30), they make up the focused 7-task list each owner runs.
- **Team cases (the other 21):** the team runs these on real Android phones during the beta window.

The items and prices below are examples. During guided sessions, owners speak their own shop items and prices. The observer marks each case Pass or Fail against its "Pass if" column and records extra notes on the feedback form.

**Shared preconditions.**
- **P1:** the beta APK is installed, the phone is online, and the tester is signed in to their own account.
- **P2:** P1 holds, and the account has at least 5 entries from the last 7 days, including at least 2 saved items in Barang & Jasa.

## Bicara: Voice Capture and AI Pricing (M2)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-01 | P1 (Owner case) | 1. Tap Bicara on Beranda. 2. Speak a real priced sale in natural Indonesian (e.g. "jual kopi susu 5 gelas harga 15 ribu" or an item from the owner's shop). 3. Review the draft and tap Simpan. | A Masuk draft opens with the right item name, quantity, spoken unit, per-unit price, and multiplied total (Rp 75.000). After Simpan, Masuk hari ini on Beranda increases by the same total. | The owner reaches Simpan without typing a manual keyboard correction, and the saved total matches the spoken sale to the rupiah. |
| A-02 | P1 (Owner case) | 1. Tap Bicara on Beranda. 2. Speak a real stock purchase or expense in natural Indonesian (e.g. "beli gula 2 kilo harga beli 16 ribu" or the owner's own restock). 3. Review the draft and tap Simpan. | A Keluar draft opens with the right item, quantity, unit, and total (Rp 32.000). After Simpan, Keluar hari ini on Beranda increases by the same total. | The saved Keluar total matches the spoken purchase to the rupiah. |
| A-03 | P1 | 1. Speak "jual kopi susu 5 gelas harga 15 ribu" in Bicara and check the draft. 2. Close the draft with X, tap Buang, and repeat the exact same sentence two more times (3 consecutive runs). | All 3 runs open with 5 gelas × Rp 15.000 = Rp 75.000 and no ambiguous-price question. | 3 out of 3 consecutive runs produce the exact same Rp 75.000 total on the live server. |
| A-04 | P1, and Gula has no saved price yet | 1. Speak "beli gula 2 kilo 30 ribu" in Bicara. 2. Read the question and tap "Per kg (total Rp 60.000)". 3. Close the draft with X, tap Buang, speak "beli gula 2 kilo, harganya 30 ribu", and tap "Total Rp 30.000". | Both sentences ask "Rp 30.000 itu harga per kg atau total?". The line has no price and Simpan stays off until a choice is tapped. | The first draft totals Rp 60.000 and the second Rp 30.000, and neither can be saved before a tap. |
| A-05 | P1 | 1. Speak "jual kopi susu 5 gelas total harga 60 ribu" in Bicara. 2. Close the draft with X, tap Buang, and speak "nasi 2, 25 ribu aja". | The first draft shows a total of Rp 60.000 (not Rp 300.000). The second shows a total of Rp 25.000 (not Rp 50.000). | Both stay as line totals without multiplying. |
| A-06 | P1 | 1. Speak "beli kopi 10 bungkus 10 ribu, jualnya 15 ribu" in Bicara. 2. Check the draft tags and tap Simpan. 3. Open Barang & Jasa and inspect Kopi. | The Keluar draft records 10 bungkus at Rp 10.000 (total Rp 100.000) and displays a Harga jual Rp 15.000 tag. In Barang & Jasa, Kopi keeps buy price Rp 10.000 and sell price Rp 15.000. | Buy and sell prices stay separate and neither overwrites the other. |
| A-07 | P1 | 1. Tap the mic in Bicara and speak one item, pause for 3 seconds, then speak a second item without tapping the mic again. 2. Tap the mic to stop. | The mic keeps listening across the pause, appends the second item to the first without wiping earlier text, and does not replay the start chime repeatedly or duplicate words on stop. | Both items appear once in the transcript and in the resulting draft. |
| A-08 | P1 | 1. Speak sales using open everyday units (e.g. "es teh 3 gelas harga 5 ribu", "mie goreng 2 bungkus harga 4 ribu", "cuci motor 1 kali 15 ribu"). | Each line keeps the exact spoken unit (gelas, bungkus, kali) instead of rewriting it to generic pcs. | Every spoken unit is preserved on the draft and after Simpan. |

## Pack and Unit Conversion (M3)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-09 | P1 | 1. Speak "beli 2 dos aqua harga 40 ribu, 1 dos isi 6 botol" in Bicara. 2. Check the pack-size confirmation card ("1 dos = 6 botol?"). 3. Tap Ya, then Simpan. 4. Open Barang & Jasa → Aqua. | The confirmation card appears on the draft. After tapping Ya and Simpan, Barang & Jasa shows Aqua with the conversion 1 dos = 6 botol (using botol as the base unit). | The saved conversion uses botol, not pcs, and remains after reopening the app. |
| A-10 | P1 | 1. Speak "beli 1 dos teh pucuk 40 ribu, 1 dos isi 6 botol" in Bicara. 2. On the "1 dos = 6 botol?" card, tap Ubah, change 6 to 12, confirm, then Simpan. | Barang & Jasa saves 1 dos = 12 botol for Teh Pucuk. | The edited multiplier (12) is what gets saved. |
| A-11 | P2, with an item that has a saved conversion (e.g. 1 lusin = 12 pcs) | 1. Speak "jual [item] 4 lusin" in Bicara and Simpan. 2. Open Analisis → Stok barang. | The draft keeps 4 lusin (not rewritten to 48 pcs), and Stok barang deducts 48 base units using the saved conversion. | Both the displayed unit (lusin) and the converted stock deduction are accurate. |

## Voice Draft Revision (M4)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-12 | P1 (Owner case) | 1. Record a 2-item sale in Bicara (e.g. "jual es teh 5 gelas harga 5 ribu sama kopi 2 gelas harga 10 ribu"). 2. On the open draft, tap Bicara and speak a change to one line (e.g. "es tehnya jadi 12 gelas"). 3. Tap Simpan. | Only Es Teh updates to 12 gelas (Rp 60.000). Kopi stays at 2 gelas (Rp 20.000), and the draft total recomputes to Rp 80.000. | The targeted line updates, the untouched line stays intact, and the owner finishes without typing. |
| A-13 | P1 | 1. Open a 2-item draft (e.g. Gula and Gas). 2. Tap Bicara and say "hapus yang gas". 3. Tap Bicara again and say "yang gula itu harga beli". | Gas is removed while Gula remains, and Gula switches to Harga beli with the matching tag. | Only the requested change applies at each step. |
| A-14 | P1 | 1. Open a draft for a cash sale. 2. Tap Bicara and say "yang ini bon Pak Budi". 3. Tap Simpan. | The draft sets Orang to Pak Budi and payment status to Belum bayar. After Simpan, the sale appears under Catatan → Piutang/Utang for Pak Budi. | Masuk hari ini does not increase, and Piutang increases by the draft total. |

## Barang & Jasa and Hitung stok (M5)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-15 | P1 | 1. Open Barang & Jasa from Pengaturan or the menu. 2. Tap the mic button to add an item by voice and speak "kopi susu 15 ribu per gelas". 3. Review the prefilled form and tap Simpan. | The form prefills Nama "Kopi Susu", Satuan "gelas", and Harga jual Rp 15.000. After Simpan, Kopi Susu appears in Barang & Jasa. | Name, unit, and price prefill accurately and persist after Simpan. |
| A-16 | P1 | 1. In Barang & Jasa, tap Tambah and add an item with two units (e.g. botol and dos), each with separate buy and sell prices. 2. Edit the dos sell price, then delete an unused unit. | Both units save with independent buy and sell prices; edits persist; deleting an unused unit removes it cleanly. | All create, edit, and delete changes match after closing and reopening Barang & Jasa. |
| A-17 | P1 | 1. In Barang & Jasa, add a service item (e.g. "Cuci Setrika", unit "kg") and turn Hitung stok off, then Simpan. 2. Record a sale of that service and open Analisis → Stok barang. | The service saves and appears in Masuk sales totals, while Stok barang omits it because Hitung stok is off. | Sales totals include the service, and Stok barang does not list negative stock for it. |
| A-18 | P2, with saved item "Es Teh" | 1. Open a draft and tap Ubah baris. 2. Type "es teh" in lowercase and pick/apply it. | The app matches the existing saved item "Es Teh" case-insensitively instead of creating a duplicate item. | Barang & Jasa still has only one "Es Teh" entry. |

## Foto Capture (M6)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-19 | P1, with a clear printed shop receipt (3 or more items) | 1. Tap Foto → Nota and photograph the receipt. 2. Compare every line and the total on the draft against the paper receipt, then tap Simpan. | Every readable item, quantity, price, and printed total appears on the draft. If the printed total is lower than the sum of lines, the difference is shown as a discount. | The draft total matches the receipt total, and any unclear number is flagged rather than guessed. |
| A-20 | P1, with a handwritten shop notebook page (3 or more lines) | 1. Tap Foto → Buku catatan and photograph the page. 2. Review the generated draft(s). | Legible lines populate with names and amounts; illegible or missing prices stay blank and flagged for the owner to confirm. | No illegible line is filled with a fabricated number. |
| A-21 | P1, with a photo in the phone's gallery of a notebook page where one price can't be read | 1. Tap Foto → Buku catatan → Galeri and pick the photo. 2. Tap Baca. 3. Find the line with the unreadable price on the draft. | That line shows Belum ada harga and "Kurang jelas, cek lagi", and Simpan stays off. The other lines match the page. | The unreadable price is left empty, not guessed, and the draft can't be saved without it. |

## Ketik Capture (M6)

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| A-22 | P2, with a saved item that has unit prices and a custom payment method | 1. Tap Ketik, choose Masuk, and pick the saved item and a unit chip. 2. Change Jumlah from 1 to 4. 3. Pick a custom payment method (e.g. QRIS) and tap Simpan. | Total updates automatically to 4 × Harga satuan as Jumlah changes. After Simpan, the entry appears under that payment method in Analisis → Metode pembayaran. | Auto-synced total and payment method both match. |
| A-23 | P1 | 1. In Ketik, enter 3 × Rp 10.000 (auto-total Rp 30.000). 2. Manually edit Total to Rp 25.000 and tap Simpan. 3. Open the saved entry in Catatan. | Both the draft and the saved entry detail show Rp 30.000 struck through next to Rp 25.000. | The overridden discount is clearly visible and Rp 25.000 is the amount counted in Beranda and Analisis. |
| A-24 | P1 | 1. In Ketik, record a Masuk sale of Rp 50.000 to "Ibu Sari" marked Belum bayar, then Simpan. 2. In Bicara, say "jual kue 1 loyang 100 ribu ke Pak Anton, DP 40 ribu", then Simpan. | The first sale adds Rp 0 to Masuk hari ini and Rp 50.000 to Piutang. The second adds Rp 40.000 to Masuk hari ini and Rp 60.000 to Piutang. | Both cash and Piutang totals match to the rupiah on Beranda and in Catatan → Piutang/Utang. |

## Pass bar for this part

- **Owner cases** (A-01, A-02, A-12): together with Part B's 4 owner cases (B-01, B-09, B-21, B-30), these carry the beta pass bars in Section 8. Real warung or UMKM owners run them on their own Android phones. A-01 and A-02 involve money, so they must pass 100% of runs to the rupiah; at least 80% of owners must complete A-01 without typing a manual keyboard correction; and all owner runs combined across Parts A and B must pass at least 90% of the time.
- **Team cases** (the other 21 cases, including A-03 repeatability 3/3 on the live server): the team runs these during the beta window and reports them in Week 14 as executed vs. planned.
