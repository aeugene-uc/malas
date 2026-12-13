# 3B. Beta test scenarios: Onboarding, Settings, Beranda, Catatan, Analisis, Tanya

Part A (Bicara, pack units, voice revision, Barang & Jasa by voice, Foto, Ketik) is in Section 3A.

**Who runs which case.**
- **Owner cases (beta, 4 cases):** B-01 sign up, B-09 check today's Masuk, B-21 Belum bayar then Bayar, and B-30 ask Tanya one question. A warung or UMKM owner runs these on their own Android phone, in their own words and with their own goods. Together with Part A's owner cases, they make up the short list each owner runs.
- **Team cases (the other 33):** the team runs these on real Android phones during the beta window.

The prices below are only examples. The observer marks each case Pass or Fail against its "Pass if" column, and writes any extra feedback on the feedback form.

**Shared preconditions.**
- **P1:** the beta APK is installed, the phone is online, and the tester is signed in to their own account.
- **P2:** P1 holds, and the account has at least 5 entries from the last 7 days. At least one is Belum lunas, and one has two or more items.

## Onboarding and Settings

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-01 | Fresh install, no account | 1. Open MALAS and tap Mulai. 2. Tap Daftar and enter Nama, Nomor HP and Kata sandi. 3. Read the consent line and tap Setuju dan mulai. 4. Enter Nama usaha and pick what the business is under "Usaha kamu apa?". | Beranda opens with the business name and the guided first entry ("Catat penjualan pertama"). | The tester reaches Beranda without help, in under 3 minutes. |
| B-02 | B-01 done | 1. Tap Lewati on the guided first entry. 2. Close and reopen the app. | The guide stays hidden, and the tester is still signed in. | Both hold. |
| B-03 | P1 | 1. Open Pengaturan from Beranda. 2. Change Jenis usaha, then Simpan. 3. Go back to Beranda. | "Tersimpan" shows, and the new type shows in Pengaturan. | The value persists after the app restarts. |
| B-04 | P1 | 1. In Pengaturan, open Hari tutup. 2. Pick the days the shop is closed, then Simpan. | The chosen days show on the Hari tutup row. | In Analisis, "Hari dicatat X dari Y" leaves those days out of Y. |
| B-05 | P1 | 1. In Pengaturan, open Metode pembayaran. 2. Add one the tester really uses (e.g. "QRIS BCA") with Tambah, then Simpan. 3. Record a sale paid that way. | The new method shows in the list and can be picked when recording. | The sale shows under that method in Analisis → Metode pembayaran. |
| B-06 | P1 | 1. In Pengaturan, remove a method with Hapus metode, then Simpan. | The method is gone from the list. Older entries paid that way keep their method. | Both hold. |
| B-07 | P1 | 1. Turn on Pengingat malam and set Jam pengingat to 2 minutes from now. 2. Leave the app. | A notification arrives at that time. | It arrives within 1 minute of the set time. |
| B-08 | P1 | 1. In Pengaturan, tap Keluar and confirm "Keluar dari akun?". 2. Sign in again with Masuk. | The sign-in screen shows. After Masuk, all of the tester's entries are back. | No entry is missing after signing back in. |

## Beranda

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-09 | P1, with today's sales and purchases recorded | 1. Open Beranda. 2. Compare Masuk hari ini and Keluar hari ini with the tester's own count of today's sales and spending. | Both totals match today's entries. | Both match to the rupiah. |
| B-10 | P2 | 1. Record a new sale. 2. Return to Beranda. | The sale is at the top of the recent rows, and Masuk hari ini has gone up by its total. | It shows without pulling to refresh. |
| B-11 | P2, with an unpaid entry | 1. Look at the Piutang and Utang cards on Beranda, including any Jatuh tempo shown. | The amounts equal the open Piutang and Utang in Catatan → Piutang/Utang. | They match. |
| B-12 | P2 | 1. Tap Lihat semua. | Catatan opens with every entry, newest first. | The tester finds a given entry from last week in under 30 seconds. |

## Catatan

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-13 | P2 | 1. In Catatan, type an item name in "Cari barang atau nama". 2. Then type a customer's name instead. | Only the entries with that item, then only those with that person, are listed. | No unrelated entry shows, and none is missing. |
| B-14 | P2 | 1. Switch the filter between Semua, Masuk, Keluar and Belum lunas. | Each filter lists only its kind. | Every filter is right. |
| B-15 | P2 | 1. Tap an entry with two or more items. | The detail sheet shows every item with its amount, the Total, Orang, and Dibayar (Lunas, or Sisa). | Every number matches what the tester recorded. |
| B-16 | An entry whose total was typed lower than quantity × price (e.g. 3 × Rp 10.000 saved as Rp 25.000) | 1. Open the entry. | The usual price (Rp 30.000) shows struck through next to the saved Rp 25.000. | The tester can tell a discount was given. |
| B-17 | P2 | 1. Open an entry and tap Ubah. 2. Change the quantity and Simpan. 3. Open it again and tap Riwayat → Lihat. | The entry shows the new total and a "Diubah 1x" tag. Riwayat lists the earlier total and when it changed. | Totals on Beranda and in Analisis update too. |
| B-18 | P2 | 1. Open yesterday's sale and tap Ulangi. 2. Simpan the draft. | A copy is saved with today's date. The original is unchanged. | Masuk hari ini goes up by the copy's total. |
| B-19 | P2, with a sale of 2 or more pieces | 1. Open the sale and tap Retur. 2. Return 1 piece and Simpan. | The original shows "Ada retur", and Masuk goes down by the returned amount. | Analisis Untung drops by the same amount. |
| B-20 | P2 | 1. Swipe an entry away to delete it. 2. Tap Batal on the "Dihapus" message. | The entry is removed, then comes back after Batal. | Totals return to what they were. |
| B-21 | P1 | 1. In Bicara, record a sale a customer has not paid for (e.g. "Bu Ani beli kopi 3 gelas harga 10 ribu, belum bayar") and tap Simpan. 2. Open Catatan → Piutang/Utang. 3. Tap Bayar on that customer, enter part of the amount and Simpan. 4. Tap Bayar again with the rest. | The customer is on the Piutang list with the full amount. After the first payment, Sisa goes down. After the second, the entry leaves the Piutang list and shows Lunas. | The Sisa is right to the rupiah after each payment. |
| B-22 | A Piutang row | 1. Tap Ingatkan. 2. Pick WhatsApp in the share sheet. | A polite reminder opens, ready to send, with the customer's name, the Sisa and the date. | The amount in the message equals the Sisa. |
| B-23 | An unpaid purchase (Utang) | 1. Open the Utang tab and pay it with Bayar. | The Utang total on Beranda goes down by the payment. | It matches. |

## Analisis

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-24 | P2 | 1. Open Analisis on this week. 2. Compare Untung, Masuk and Keluar with the tester's own sums. 3. Use Sebelumnya and Berikutnya to move between weeks, then switch to month and year. | Untung = Masuk − Keluar. Modal, Ambil pribadi, Pinjaman and Titipan are listed separately and are not counted in Untung. | The numbers match the tester's sums for every period checked. |
| B-25 | Entries on at least 3 different weekdays | 1. Scroll to "Masuk per hari dalam seminggu" and "Terlaris dan tersepi". | Hari terbaik, Hari tersepi, Barang terlaris and Barang tersepi are filled in. | The tester agrees with the best day and best-selling item. |
| B-26 | P2, sales paid by at least 2 methods | 1. Scroll to Metode pembayaran. | Cash in and out are split by method (e.g. Tunai, QRIS). | Each method's total matches its entries. |
| B-27 | An item with stock tracked in Barang & Jasa, then a sale of it | 1. Scroll to Stok barang. | The item's remaining stock = quantity bought − quantity sold. | The number matches a count of the shelf. |
| B-28 | P2 | 1. Tap Ekspor → PDF and open the file. 2. Tap Ekspor → Teks WhatsApp and send it to themselves. | The PDF holds Untung, Masuk per barang and Keluar per kategori for the period. The WhatsApp text holds the same totals. | Both match the Analisis screen. |
| B-29 | P2, with a long Ekspor list on a small phone | 1. Scroll through the whole PDF. | Nothing is cut off or overlapping. | The tester can read every line. |

## Tanya

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-30 | P1, with entries this month, Pro plan or within the trial | 1. Open Tanya and tap the "Untung bulan ini berapa?" suggestion. | An answer in one Indonesian sentence, with the figure underneath. | The figure equals Untung for this month in Analisis. |
| B-31 | P2 | 1. Ask "Siapa yang belum bayar?". 2. Follow up with "yang paling besar siapa?". | The first answer lists customers with Piutang. The follow-up names the largest without repeating the question. | Both answers match Catatan → Piutang/Utang. |
| B-32 | An item with stock tracked | 1. Ask "stok [item] tinggal berapa?" in the tester's own words. | The answer gives the remaining stock and its unit. | It equals Stok barang in Analisis. |
| B-33 | P2 | 1. Ask something the app cannot know (e.g. "harga cabai di pasar besok?"). | MALAS says it cannot answer from the records, and does not make up a number. | No made-up figure. |
| B-34 | Gratis plan after the trial | 1. Open Tanya and ask a question. | The "Tanya ada di paket Pro" sheet opens instead of an answer. | Nothing is charged, and the rest of the app still works. |

## Readability and layout

| ID | Precondition | Steps | Expected result | Pass if |
|---|---|---|---|---|
| B-35 | A phone 360 dp wide (most 6-inch Android phones), or display size set to Large. One sale with 4 items with long names (e.g. "Kopi susu gula aren ukuran besar") to a customer with a long name (e.g. "Ibu Sri Wahyuningsih Rahayu"), left unpaid. | 1. Read the sale on Beranda's recent rows. 2. Tap it in Catatan and read the detail sheet. 3. Find the customer on Piutang/Utang. 4. Find the item in Analisis Terlaris and Masuk barang per hari. 5. Ask Tanya about the item. | Every item and customer name can be read in full on each screen. Either the row wraps, or tapping it opens a detail that shows the whole name. | No name stays cut off with "…" and no way to read it. |
| B-36 | The same phone, and a draft with a clarification question that has long options | 1. Record a sale by voice that leaves the price unclear. 2. Read the option chips. | Each option is shown in full and can be tapped. | Every chip is readable. |
| B-37 | Auto-rotate on | 1. Turn the phone sideways on Beranda, Catatan, the detail sheet, Analisis, Tanya and Pengaturan. 2. Turn it back. | The content stays clear of the camera notch and the navigation bar on both sides. Nothing is cut off, and the app does not lock to portrait. | Every screen passes in both orientations. |

## Pass bar for this part

- **Owner cases** (B-01, B-09, B-21, B-30): this is where the beta's 100% and 90% bars apply. B-09, B-21 and B-30 involve money, so they must pass for every owner. Owner runs overall, Part A included, must pass at least 90% of the time.
- **Team cases:** the team runs these during the beta window and reports them in Week 14 as executed vs. planned. Readability cases B-35 to B-37 must pass on every phone the team has, including one 360 dp phone.
