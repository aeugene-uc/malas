import 'item.dart';

/// Analisis periods (§7.6). Profit shows only for a week or longer, so every
/// period here can show Untung.
enum AnalyticsPeriod {
  minggu('minggu', 'Minggu'),
  bulan('bulan', 'Bulan'),
  tahun('tahun', 'Tahun');

  const AnalyticsPeriod(this.wireValue, this.label);

  final String wireValue;
  final String label;
}

/// One period on the calendar: a Monday-to-Sunday week, a month or a year.
/// Dates are calendar dates with no time zone, so they can't shift a day.
class PeriodRange {
  const PeriodRange._({
    required this.period,
    required this.from,
    required this.to,
  });

  /// The period of [period]'s kind that contains [date].
  factory PeriodRange.containing({
    required AnalyticsPeriod period,
    required DateTime date,
  }) {
    final day = DateTime.utc(date.year, date.month, date.day);
    return switch (period) {
      AnalyticsPeriod.minggu => PeriodRange._(
        period: period,
        from: day.subtract(Duration(days: day.weekday - DateTime.monday)),
        to: day.add(Duration(days: DateTime.sunday - day.weekday)),
      ),
      AnalyticsPeriod.bulan => PeriodRange._(
        period: period,
        from: DateTime.utc(day.year, day.month),
        to: DateTime.utc(day.year, day.month + 1, 0),
      ),
      AnalyticsPeriod.tahun => PeriodRange._(
        period: period,
        from: DateTime.utc(day.year),
        to: DateTime.utc(day.year, 12, 31),
      ),
    };
  }

  final AnalyticsPeriod period;
  final DateTime from;
  final DateTime to;

  PeriodRange get previous => PeriodRange.containing(
    period: period,
    date: from.subtract(const Duration(days: 1)),
  );

  PeriodRange get next => PeriodRange.containing(
    period: period,
    date: to.add(const Duration(days: 1)),
  );

  /// `"YYYY-MM-DD"`, as the API takes dates.
  String get fromWire => _formatWireDate(from);

  bool contains(DateTime date) {
    final day = DateTime.utc(date.year, date.month, date.day);
    return !day.isBefore(from) && !day.isAfter(to);
  }
}

String _formatWireDate(DateTime date) {
  final month = date.month.toString().padLeft(2, '0');
  final day = date.day.toString().padLeft(2, '0');
  return '${date.year}-$month-$day';
}

/// `GET /analytics/summary`, computed by the server per §10.
class AnalyticsSummary {
  const AnalyticsSummary({
    required this.masuk,
    required this.keluar,
    required this.untung,
    required this.notCountedInProfit,
    required this.changes,
    required this.daysRecorded,
    required this.daysInPeriod,
    required this.piutangAtEnd,
    required this.utangAtEnd,
    required this.editedEntryCount,
    this.paymentMethods = const [],
    this.stock = const [],
  });

  factory AnalyticsSummary.fromJson(Map<String, Object?> json) {
    final changeJson = json['change'] as Map<String, Object?>;
    final notCountedJson = json['notCountedInProfit'] as Map<String, Object?>;
    final rawMethods = json['paymentMethods'] as List<Object?>? ?? const [];
    final rawStock = json['stock'] as List<Object?>? ?? const [];
    return AnalyticsSummary(
      masuk: json['masuk'] as int,
      keluar: json['keluar'] as int,
      untung: json['untung'] as int?,
      notCountedInProfit: NotCountedInProfit.fromJson(notCountedJson),
      changes: SummaryChanges.fromJson(changeJson),
      daysRecorded: json['daysRecorded'] as int,
      daysInPeriod: json['daysInPeriod'] as int,
      piutangAtEnd: json['piutangAtEnd'] as int,
      utangAtEnd: json['utangAtEnd'] as int,
      editedEntryCount: json['editedEntryCount'] as int? ?? 0,
      paymentMethods: [
        for (final row in rawMethods)
          PaymentMethodSummary.fromJson(row as Map<String, Object?>),
      ],
      stock: [
        for (final row in rawStock)
          StockRow.fromJson(row as Map<String, Object?>),
      ],
    );
  }

  final int masuk;
  final int keluar;

  /// Null for a single day (§7.6), which Analisis never asks for.
  final int? untung;
  final NotCountedInProfit notCountedInProfit;
  final SummaryChanges changes;
  final int daysRecorded;
  final int daysInPeriod;
  final int piutangAtEnd;
  final int utangAtEnd;

  /// Entries changed after they were saved. The PDF states it (§15), so a
  /// report someone else reads shows how much was corrected.
  final int editedEntryCount;
  final List<PaymentMethodSummary> paymentMethods;
  final List<StockRow> stock;
}

/// Cash in and cash out grouped by payment method label for the selected period.
class PaymentMethodSummary {
  const PaymentMethodSummary({
    required this.label,
    required this.masuk,
    required this.keluar,
    required this.net,
  });

  factory PaymentMethodSummary.fromJson(Map<String, Object?> json) {
    return PaymentMethodSummary(
      label: json['label'] as String,
      masuk: json['masuk'] as int,
      keluar: json['keluar'] as int,
      net: json['net'] as int,
    );
  }

  final String label;
  final int masuk;
  final int keluar;
  final int net;
}

/// Money that moved but is not income or cost (§4.2, §7.6), each on its own
/// line so it never inflates Masuk or Keluar.
class NotCountedInProfit {
  const NotCountedInProfit({
    required this.modal,
    required this.ambilPribadi,
    required this.pinjaman,
    required this.titipan,
  });

  factory NotCountedInProfit.fromJson(Map<String, Object?> json) {
    return NotCountedInProfit(
      modal: json['modal'] as int,
      ambilPribadi: json['ambilPribadi'] as int,
      pinjaman: json['pinjaman'] as int,
      titipan: json['titipan'] as int,
    );
  }

  final int modal;
  final int ambilPribadi;
  final int pinjaman;
  final int titipan;

  bool get isEmpty =>
      modal == 0 && ambilPribadi == 0 && pinjaman == 0 && titipan == 0;
}

/// The change from the previous period as a fraction (`0.12` is +12%). Null
/// when the previous period was zero, never infinity.
class SummaryChanges {
  const SummaryChanges({
    required this.masuk,
    required this.keluar,
    required this.untung,
  });

  factory SummaryChanges.fromJson(Map<String, Object?> json) {
    return SummaryChanges(
      masuk: (json['masuk'] as num?)?.toDouble(),
      keluar: (json['keluar'] as num?)?.toDouble(),
      untung: (json['untung'] as num?)?.toDouble(),
    );
  }

  final double? masuk;
  final double? keluar;
  final double? untung;
}

/// One row of a ranked list: an item for money in, a category or expense
/// item for money out, with its share of the period's total.
class RankedRow {
  const RankedRow({
    required this.id,
    required this.name,
    required this.amount,
    required this.share,
    this.isItem = false,
  });

  factory RankedRow.fromJson(Map<String, Object?> json) {
    return RankedRow(
      id: json['id'] as String?,
      name: json['name'] as String,
      amount: json['amount'] as int,
      share: (json['share'] as num).toDouble(),
      isItem: json['kind'] == 'item',
    );
  }

  /// Null for "Tanpa kategori", which is no real category and can't be
  /// filtered on.
  final String? id;
  final String name;
  final int amount;

  /// A fraction of the period's total, `0.25` for a quarter.
  final double share;

  /// Money out lists categories and expense items together (§7.6), so each
  /// row says which it is: `kind: "item"`, otherwise a category.
  final bool isItem;
}

/// `GET /analytics/by-weekday`: Pemasukan by weekday, by item per weekday,
/// and per day or month across the period. The server computes every
/// figure; this only picks the best and worst of them.
class WeekdayAnalysis {
  const WeekdayAnalysis({
    required this.weekdays,
    required this.items,
    required this.totalsBucket,
    required this.totals,
  });

  factory WeekdayAnalysis.fromJson(Map<String, Object?> json) {
    final weekdaysJson = json['weekdays'] as List<Object?>;
    final itemsJson = json['items'] as List<Object?>;
    final totalsJson = json['totals'] as Map<String, Object?>;
    final totalRowsJson = totalsJson['rows'] as List<Object?>;
    return WeekdayAnalysis(
      weekdays: [
        for (final weekdayJson in weekdaysJson)
          WeekdayMasuk.fromJson(weekdayJson as Map<String, Object?>),
      ],
      items: [
        for (final itemJson in itemsJson)
          ItemWeekdayMasuk.fromJson(itemJson as Map<String, Object?>),
      ],
      totalsBucket: TotalsBucket.fromWire(totalsJson['bucket'] as String),
      totals: [
        for (final totalJson in totalRowsJson)
          BucketTotal.fromJson(totalJson as Map<String, Object?>),
      ],
    );
  }

  /// Senin to Minggu, always seven.
  final List<WeekdayMasuk> weekdays;

  /// Highest Masuk first.
  final List<ItemWeekdayMasuk> items;
  final TotalsBucket totalsBucket;
  final List<BucketTotal> totals;

  ItemWeekdayMasuk? get bestItem => items.isEmpty ? null : items.first;

  /// Null with fewer than two items, where the best is also the worst.
  ItemWeekdayMasuk? get worstItem => items.length < 2 ? null : items.last;

  /// Ranked by the average per recorded day, so a month with five Mondays
  /// does not win on count alone.
  WeekdayMasuk? get bestWeekday {
    final recorded = _recordedWeekdays;
    if (recorded.isEmpty) return null;
    return recorded.reduce(
      (best, weekday) =>
          weekday.averageMasuk > best.averageMasuk ? weekday : best,
    );
  }

  WeekdayMasuk? get worstWeekday {
    final recorded = _recordedWeekdays;
    if (recorded.length < 2) return null;
    return recorded.reduce(
      (worst, weekday) =>
          weekday.averageMasuk < worst.averageMasuk ? weekday : worst,
    );
  }

  List<WeekdayMasuk> get _recordedWeekdays =>
      weekdays.where((weekday) => weekday.daysRecorded > 0).toList();
}

class WeekdayMasuk {
  const WeekdayMasuk({
    required this.weekday,
    required this.masuk,
    required this.daysRecorded,
    required this.averageMasuk,
  });

  factory WeekdayMasuk.fromJson(Map<String, Object?> json) {
    return WeekdayMasuk(
      weekday: json['weekday'] as int,
      masuk: json['masuk'] as int,
      daysRecorded: json['daysRecorded'] as int,
      averageMasuk: json['averageMasuk'] as int,
    );
  }

  /// 1 for Senin to 7 for Minggu, as [DateTime.weekday] numbers days.
  final int weekday;
  final int masuk;
  final int daysRecorded;
  final int averageMasuk;
}

class ItemWeekdayMasuk {
  const ItemWeekdayMasuk({
    required this.id,
    required this.name,
    required this.masuk,
    required this.masukByWeekday,
  });

  factory ItemWeekdayMasuk.fromJson(Map<String, Object?> json) {
    final masukByWeekdayJson = json['masukByWeekday'] as List<Object?>;
    return ItemWeekdayMasuk(
      id: json['id'] as String,
      name: json['name'] as String,
      masuk: json['masuk'] as int,
      masukByWeekday: [for (final amount in masukByWeekdayJson) amount as int],
    );
  }

  final String id;
  final String name;
  final int masuk;

  /// Seven amounts, Senin first.
  final List<int> masukByWeekday;
}

/// What one bar of the totals chart covers.
enum TotalsBucket {
  day('day'),
  month('month');

  const TotalsBucket(this.wireValue);

  factory TotalsBucket.fromWire(String wireValue) =>
      values.firstWhere((bucket) => bucket.wireValue == wireValue);

  final String wireValue;
}

class BucketTotal {
  const BucketTotal({required this.from, required this.masuk});

  factory BucketTotal.fromJson(Map<String, Object?> json) {
    return BucketTotal(
      from: DateTime.parse(json['from'] as String),
      masuk: json['masuk'] as int,
    );
  }

  /// The bucket's first day, read as a calendar date with no time zone.
  final DateTime from;
  final int masuk;
}
