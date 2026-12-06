import 'package:flutter/services.dart';

import '../model/transaction.dart';

/// Money as spec §5.8 shows it: `Rp 12.500`, a dot between thousands.
String formatRupiah(int amount) {
  final sign = amount < 0 ? '-' : '';
  return '${sign}Rp ${groupThousands(amount.abs())}';
}

/// An entry's total by what it did to the owner's money: Masuk adds and
/// Keluar takes away. A Retur has a negative total, so it turns the sign.
String formatEntryTotal(Transaction entry) {
  final effect = entry.direction == Direction.masuk
      ? entry.total
      : -entry.total;
  return '${effect < 0 ? '-' : '+'}${formatRupiah(effect.abs())}';
}

/// `1200000` as `1.200.000`.
String groupThousands(int amount) {
  final digits = amount.toString();
  final groupedDigits = StringBuffer();
  for (var index = 0; index < digits.length; index++) {
    final digitsLeft = digits.length - index;
    if (index > 0 && digitsLeft % 3 == 0) groupedDigits.write('.');
    groupedDigits.write(digits[index]);
  }
  return groupedDigits.toString();
}

/// Groups a rupiah amount with dots while it is typed, so "1200000" reads
/// "1.200.000" (§5.8). The cursor stays after the same digit.
class RupiahInputFormatter extends TextInputFormatter {
  @override
  TextEditingValue formatEditUpdate(
    TextEditingValue oldValue,
    TextEditingValue newValue,
  ) {
    final digits = _digitsOf(newValue.text);
    if (digits.isEmpty) return TextEditingValue.empty;
    if (digits.length > maxRupiahDigits) return oldValue;
    final parsed = int.tryParse(digits);
    if (parsed == null) return oldValue;
    final text = groupThousands(parsed);
    final cursor = newValue.selection.isValid
        ? newValue.selection.end
        : newValue.text.length;
    final digitsBeforeCursor = _digitsOf(newValue.text.substring(0, cursor))
        .length;
    var offset = 0;
    var digitsPassed = 0;
    while (offset < text.length && digitsPassed < digitsBeforeCursor) {
      if (text[offset] != '.') digitsPassed++;
      offset++;
    }
    return TextEditingValue(
      text: text,
      selection: TextSelection.collapsed(offset: offset),
    );
  }

  String _digitsOf(String text) => text.replaceAll(RegExp(r'[^0-9]'), '');
}

/// Matches the backend's 12-digit MAX_MONEY bound so pasted numbers never
/// overflow 64-bit integers.
const int maxRupiahDigits = 12;

const List<String> _weekdayShortNames = [
  'Sen',
  'Sel',
  'Rab',
  'Kam',
  'Jum',
  'Sab',
  'Min',
];

/// The short Indonesian weekday of a `YYYY-MM-DD` business date, as in
/// "Belum dicatat: Sel, Rab". The date is read as a calendar date, with no
/// time zone, so it can't shift a day.
String formatWeekdayShort(String businessDate) {
  final date = DateTime.parse(businessDate);
  return formatIsoWeekdayShort(date.weekday);
}

/// "Sen" for 1 (Monday) to "Min" for 7, as [DateTime.weekday] numbers days.
String formatIsoWeekdayShort(int weekday) {
  return _weekdayShortNames[weekday - DateTime.monday];
}

/// "Senin" for 1 (Monday) to "Minggu" for 7.
String formatIsoWeekday(int weekday) {
  const weekdayNames = [
    'Senin',
    'Selasa',
    'Rabu',
    'Kamis',
    'Jumat',
    'Sabtu',
    'Minggu',
  ];
  return weekdayNames[weekday - DateTime.monday];
}

/// "Nasi goreng 2 porsi, Es teh 4 gelas", with the person first when there
/// is one. Beranda, Catatan and Piutang/Utang all describe entries this way.
String describeEntry(Transaction entry) {
  final lineDescriptions = entry.lines.map(describeLine).join(', ');
  final person = entry.person;
  if (person == null) return lineDescriptions;
  return lineDescriptions.isEmpty
      ? person.name
      : '${person.name} · $lineDescriptions';
}

/// "Nasi goreng 2 porsi". A bare amount is named by its category.
String describeLine(TransactionLine line) {
  // A bare amount has no item, so its category is the only name it has.
  final name = line.item?.name ?? line.category?.name ?? '';
  final quantity = line.quantity;
  if (quantity == null) return name;
  final unit = line.unit;
  return unit == null ? '$name $quantity' : '$name $quantity $unit';
}

/// "Min, 15 Nov".
String formatEntryDate(String businessDate) {
  final date = DateTime.parse(businessDate);
  final weekday = formatWeekdayShort(businessDate);
  return '$weekday, ${date.day} ${formatMonthShort(date.month)}';
}

/// "Jan" for 1 to "Des" for 12.
String formatMonthShort(int month) => _monthShortNames[month - 1];

const _monthShortNames = [
  'Jan',
  'Feb',
  'Mar',
  'Apr',
  'Mei',
  'Jun',
  'Jul',
  'Agu',
  'Sep',
  'Okt',
  'Nov',
  'Des',
];

/// Money where a full `Rp 1.250.000` does not fit, as owners say it:
/// "1,3jt", "650rb", "900".
String formatRupiahShort(int amount) {
  final sign = amount < 0 ? '-' : '';
  final size = amount.abs();
  // From 999.500 up, "1000rb" would read worse than "1jt".
  if (size >= 999500) {
    final millions = (size / 100000).round() / 10;
    final text = millions == millions.roundToDouble()
        ? millions.toInt().toString()
        : millions.toStringAsFixed(1).replaceAll('.', ',');
    return '$sign${text}jt';
  }
  if (size >= 1000) return '$sign${(size / 1000).round()}rb';
  return '$sign$size';
}
