import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/analytics.dart';

void main() {
  // Sunday 15 Nov 2026.
  final sunday = DateTime(2026, 11, 15, 22, 30);

  group('PeriodRange', () {
    test('aWeekRunsMondayToSundayEvenOnASunday', () {
      final week = PeriodRange.containing(
        period: AnalyticsPeriod.minggu,
        date: sunday,
      );

      expect(week.from, DateTime.utc(2026, 11, 9));
      expect(week.to, DateTime.utc(2026, 11, 15));
      expect(week.fromWire, '2026-11-09');
    });

    test('aMonthEndsOnItsLastDay', () {
      final month = PeriodRange.containing(
        period: AnalyticsPeriod.bulan,
        date: DateTime(2026, 2, 10),
      );

      expect(month.from, DateTime.utc(2026, 2, 1));
      expect(month.to, DateTime.utc(2026, 2, 28));
    });

    test('previousAndNextStepAcrossAYearEnd', () {
      final january = PeriodRange.containing(
        period: AnalyticsPeriod.bulan,
        date: DateTime(2027, 1, 20),
      );

      expect(january.previous.from, DateTime.utc(2026, 12, 1));
      expect(january.previous.next.from, january.from);
    });

    test('aYearRunsJanuaryToDecember', () {
      final year = PeriodRange.containing(
        period: AnalyticsPeriod.tahun,
        date: sunday,
      );

      expect(year.fromWire, '2026-01-01');
      expect(year.to, DateTime.utc(2026, 12, 31));
      expect(year.contains(DateTime(2026, 12, 31, 23)), isTrue);
      expect(year.contains(DateTime(2027, 1, 1)), isFalse);
    });
  });

  test('readsTheSummaryWithANullChangeForAZeroPreviousPeriod', () {
    final summary = AnalyticsSummary.fromJson(
      mockBodiesByRoute['GET /analytics/summary']! as Map<String, Object?>,
    );

    expect(summary.untung, 3430000);
    expect(summary.changes.masuk, 0.12);
    expect(summary.changes.untung, isNull);
    expect(summary.notCountedInProfit.ambilPribadi, 600000);
    expect(summary.notCountedInProfit.isEmpty, isFalse);
  });

  test('readsTheUncategorisedRowWithNoIdAndTheRowKind', () {
    final uncategorised = RankedRow.fromJson({
      'id': null,
      'name': 'Tanpa kategori',
      'kind': 'category',
      'amount': 50000,
      'share': 0.1,
    });
    final gas = RankedRow.fromJson({
      'id': 'item-3',
      'name': 'Gas',
      'kind': 'item',
      'amount': 750000,
      'share': 0.14,
    });

    expect(uncategorised.id, isNull);
    expect(uncategorised.isItem, isFalse);
    expect(gas.isItem, isTrue);
  });

  group('WeekdayAnalysis', () {
    WeekdayMasuk weekday(int number, {required int masuk, required int days}) {
      return WeekdayMasuk(
        weekday: number,
        masuk: masuk,
        daysRecorded: days,
        averageMasuk: days == 0 ? 0 : masuk ~/ days,
      );
    }

    WeekdayAnalysis analysisOf(List<WeekdayMasuk> weekdays) {
      return WeekdayAnalysis(
        weekdays: weekdays,
        items: const [],
        totalsBucket: TotalsBucket.day,
        totals: const [],
      );
    }

    test('ranksWeekdaysByTheAveragePerRecordedDayNotTheirTotal', () {
      final analysis = analysisOf([
        // Five Mondays add up to the most, but each one is quiet.
        weekday(1, masuk: 2500000, days: 5),
        weekday(5, masuk: 1800000, days: 2),
        weekday(6, masuk: 1200000, days: 2),
      ]);

      expect(analysis.bestWeekday!.weekday, 5);
      expect(analysis.worstWeekday!.weekday, 1);
    });

    test('leavesWeekdaysWithNothingRecordedOutOfTheWorst', () {
      final analysis = analysisOf([
        weekday(1, masuk: 900000, days: 1),
        weekday(2, masuk: 0, days: 0),
        weekday(3, masuk: 400000, days: 1),
      ]);

      expect(analysis.worstWeekday!.weekday, 3);
    });

    test('hasNoWorstWhenOnlyOneWeekdayOrItemWasRecorded', () {
      final analysis = analysisOf([
        weekday(1, masuk: 900000, days: 1),
        weekday(2, masuk: 0, days: 0),
      ]);

      expect(analysis.bestWeekday!.weekday, 1);
      expect(analysis.worstWeekday, isNull);
      expect(analysis.worstItem, isNull);
    });

    test('readsTheMockBodyWithSevenWeekdaysAndItemsBestFirst', () {
      final analysis = WeekdayAnalysis.fromJson(
        mockBodiesByRoute['GET /analytics/by-weekday']! as Map<String, Object?>,
      );

      expect(analysis.weekdays, hasLength(7));
      expect(analysis.bestItem!.name, 'Nasi goreng');
      expect(analysis.worstItem!.name, 'Mie goreng');
      expect(analysis.bestItem!.masukByWeekday, hasLength(7));
      expect(analysis.totalsBucket, TotalsBucket.day);
      expect(analysis.totals.first.from, DateTime(2026, 11, 1));
    });
  });
}
