import 'package:flutter/material.dart';

import '../../model/analytics.dart';
import '../format.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';

/// F18: Pemasukan across the period, by weekday and by item per weekday.
class WeekdaySections extends StatelessWidget {
  const WeekdaySections({super.key, required this.analysis});

  final WeekdayAnalysis analysis;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        _Highlights(analysis: analysis),
        const SizedBox(height: MalasSpace.s24),
        _TotalsChart(bucket: analysis.totalsBucket, totals: analysis.totals),
        const SizedBox(height: MalasSpace.s24),
        _WeekdayBars(weekdays: analysis.weekdays),
        if (analysis.items.isNotEmpty) ...[
          const SizedBox(height: MalasSpace.s24),
          _ItemWeekdayTable(items: analysis.items),
        ],
      ],
    );
  }
}

class _Highlights extends StatelessWidget {
  const _Highlights({required this.analysis});

  final WeekdayAnalysis analysis;

  @override
  Widget build(BuildContext context) {
    final bestItem = analysis.bestItem;
    final worstItem = analysis.worstItem;
    final bestWeekday = analysis.bestWeekday;
    final worstWeekday = analysis.worstWeekday;
    final rows = [
      if (bestItem != null)
        _HighlightRow(
          label: 'Barang terlaris',
          name: bestItem.name,
          amount: formatRupiah(bestItem.masuk),
        ),
      if (worstItem != null)
        _HighlightRow(
          label: 'Barang tersepi',
          name: worstItem.name,
          amount: formatRupiah(worstItem.masuk),
        ),
      if (bestWeekday != null)
        _HighlightRow(
          label: 'Hari terbaik',
          name: formatIsoWeekday(bestWeekday.weekday),
          amount: '${formatRupiah(bestWeekday.averageMasuk)}/hari',
        ),
      if (worstWeekday != null)
        _HighlightRow(
          label: 'Hari tersepi',
          name: formatIsoWeekday(worstWeekday.weekday),
          amount: '${formatRupiah(worstWeekday.averageMasuk)}/hari',
        ),
    ];
    if (rows.isEmpty) return const SizedBox.shrink();
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionHeader(title: 'Terlaris dan tersepi'),
        RowsCard(rows: rows),
      ],
    );
  }
}

class _HighlightRow extends StatelessWidget {
  const _HighlightRow({
    required this.label,
    required this.name,
    required this.amount,
  });

  final String label;
  final String name;
  final String amount;

  @override
  Widget build(BuildContext context) {
    return Padding(
      padding: const EdgeInsets.symmetric(
        horizontal: MalasSpace.s16,
        vertical: MalasSpace.s12,
      ),
      child: Row(
        children: [
          Expanded(
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.start,
              children: [
                Text(label, style: MalasText.bodySecondary),
                Text(name, style: MalasText.bodyStrong),
              ],
            ),
          ),
          const SizedBox(width: MalasSpace.s12),
          Text(amount, style: MalasText.rpRow),
        ],
      ),
    );
  }
}

/// One bar per day, or per month for a year.
class _TotalsChart extends StatelessWidget {
  const _TotalsChart({required this.bucket, required this.totals});

  final TotalsBucket bucket;
  final List<BucketTotal> totals;

  @override
  Widget build(BuildContext context) {
    if (totals.isEmpty) return const SizedBox.shrink();
    final highest = totals
        .map((total) => total.masuk)
        .reduce((a, b) => a > b ? a : b);
    final hasLabelPerBar = totals.length <= _maxLabelledBars;
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader(
          title: bucket == TotalsBucket.month
              ? 'Masuk per bulan'
              : 'Masuk per hari',
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(MalasSpace.s16),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                SizedBox(
                  height: _chartHeight,
                  child: Row(
                    crossAxisAlignment: CrossAxisAlignment.end,
                    children: [
                      for (final total in totals)
                        Expanded(
                          child: Semantics(
                            container: true,
                            label:
                                '${_bucketLabel(total)} ${formatRupiah(total.masuk)}',
                            child: Padding(
                              padding: const EdgeInsets.symmetric(
                                horizontal: _barGap / 2,
                              ),
                              child: _Bar(
                                fraction: highest > 0
                                    ? total.masuk / highest
                                    : 0,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ),
                const SizedBox(height: MalasSpace.s8),
                if (hasLabelPerBar)
                  Row(
                    children: [
                      for (final total in totals)
                        Expanded(
                          child: FittedBox(
                            fit: BoxFit.scaleDown,
                            child: Text(
                              _barLabel(total),
                              style: MalasText.bodySecondary,
                            ),
                          ),
                        ),
                    ],
                  )
                else
                  Row(
                    mainAxisAlignment: MainAxisAlignment.spaceBetween,
                    children: [
                      Text(
                        _bucketLabel(totals.first),
                        style: MalasText.bodySecondary,
                      ),
                      Text(
                        _bucketLabel(totals.last),
                        style: MalasText.bodySecondary,
                      ),
                    ],
                  ),
              ],
            ),
          ),
        ),
      ],
    );
  }

  /// Under each bar a month of days shows only the day: twelve "15 Nov"s
  /// run together, and the period stepper already names the month.
  String _barLabel(BucketTotal total) =>
      bucket == TotalsBucket.day && totals.length > DateTime.daysPerWeek
      ? '${total.from.day}'
      : _bucketLabel(total);

  /// "Jan" for a month, "Sen" in a week, "15 Nov" in a month of days.
  String _bucketLabel(BucketTotal total) {
    final from = total.from;
    if (bucket == TotalsBucket.month) return formatMonthShort(from.month);
    if (totals.length <= DateTime.daysPerWeek) {
      return formatIsoWeekdayShort(from.weekday);
    }
    return '${from.day} ${formatMonthShort(from.month)}';
  }
}

class _Bar extends StatelessWidget {
  const _Bar({required this.fraction});

  final double fraction;

  @override
  Widget build(BuildContext context) {
    // A day with any Masuk keeps a sliver, so it never reads as empty.
    final heightFactor = fraction > 0 ? fraction.clamp(0.03, 1.0) : 0.0;
    return FractionallySizedBox(
      heightFactor: heightFactor,
      alignment: Alignment.bottomCenter,
      child: DecoratedBox(
        decoration: BoxDecoration(
          color: MalasColors.masuk,
          borderRadius: BorderRadius.circular(MalasRadius.xs / 2),
        ),
      ),
    );
  }
}

/// Senin to Minggu, by the average per recorded day.
class _WeekdayBars extends StatelessWidget {
  const _WeekdayBars({required this.weekdays});

  final List<WeekdayMasuk> weekdays;

  @override
  Widget build(BuildContext context) {
    final highest = weekdays
        .map((weekday) => weekday.averageMasuk)
        .fold(0, (a, b) => a > b ? a : b);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader(
          title: 'Masuk per hari dalam seminggu',
          trailing: Text('Rata-rata', style: MalasText.bodySecondary),
        ),
        Card(
          child: Padding(
            padding: const EdgeInsets.symmetric(
              horizontal: MalasSpace.s16,
              vertical: MalasSpace.s8,
            ),
            child: Column(
              children: [
                for (final weekday in weekdays)
                  _WeekdayRow(weekday: weekday, highest: highest),
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _WeekdayRow extends StatelessWidget {
  const _WeekdayRow({required this.weekday, required this.highest});

  final WeekdayMasuk weekday;
  final int highest;

  @override
  Widget build(BuildContext context) {
    final isRecorded = weekday.daysRecorded > 0;
    // A retur bigger than that weekday's sales makes its average negative.
    final fraction = highest > 0
        ? (weekday.averageMasuk / highest).clamp(0.0, 1.0)
        : 0.0;
    return MergeSemantics(
      child: Padding(
        padding: const EdgeInsets.symmetric(vertical: MalasSpace.s8),
        child: Row(
          children: [
            SizedBox(
              width: _weekdayLabelWidth,
              child: Text(
                formatIsoWeekdayShort(weekday.weekday),
                style: MalasText.bodyStrong,
              ),
            ),
            Expanded(
              child: ClipRRect(
                borderRadius: BorderRadius.circular(MalasRadius.sm),
                child: LinearProgressIndicator(
                  value: fraction,
                  minHeight: _weekdayBarHeight,
                  backgroundColor: MalasColors.bgSecondary,
                  valueColor: const AlwaysStoppedAnimation(MalasColors.masuk),
                ),
              ),
            ),
            SizedBox(
              width: _weekdayAmountWidth,
              child: Align(
                alignment: Alignment.centerRight,
                child: FittedBox(
                  fit: BoxFit.scaleDown,
                  // In full: "1jt" for 1.000.000 and 1.040.000 hides the
                  // best day this list is there to show.
                  child: Text(
                    isRecorded ? formatRupiah(weekday.averageMasuk) : '–',
                    style: MalasText.rpRow,
                  ),
                ),
              ),
            ),
          ],
        ),
      ),
    );
  }
}

/// Each item on its own line, then its Masuk on each weekday, shaded by
/// size so the busy days stand out.
class _ItemWeekdayTable extends StatelessWidget {
  const _ItemWeekdayTable({required this.items});

  final List<ItemWeekdayMasuk> items;

  @override
  Widget build(BuildContext context) {
    final highest = items
        .expand((item) => item.masukByWeekday)
        .fold(0, (a, b) => a > b ? a : b);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        const SectionHeader(title: 'Masuk barang per hari'),
        Card(
          child: Padding(
            padding: const EdgeInsets.all(MalasSpace.s12),
            child: Column(
              crossAxisAlignment: CrossAxisAlignment.stretch,
              children: [
                ExcludeSemantics(
                  child: Row(
                    children: [
                      for (
                        var weekday = DateTime.monday;
                        weekday <= DateTime.sunday;
                        weekday++
                      )
                        Expanded(
                          child: Text(
                            formatIsoWeekdayShort(weekday),
                            style: MalasText.bodySecondary,
                            textAlign: TextAlign.center,
                          ),
                        ),
                    ],
                  ),
                ),
                for (final item in items) ...[
                  const SizedBox(height: MalasSpace.s12),
                  Text(item.name, style: MalasText.bodyStrong),
                  const SizedBox(height: MalasSpace.s4),
                  Row(
                    children: [
                      for (final (index, amount) in item.masukByWeekday.indexed)
                        Expanded(
                          child: Semantics(
                            container: true,
                            label:
                                '${item.name} ${formatIsoWeekday(index + 1)} ${formatRupiah(amount)}',
                            child: ExcludeSemantics(
                              child: _AmountCell(
                                amount: amount,
                                fraction: highest > 0 ? amount / highest : 0,
                              ),
                            ),
                          ),
                        ),
                    ],
                  ),
                ],
              ],
            ),
          ),
        ),
      ],
    );
  }
}

class _AmountCell extends StatelessWidget {
  const _AmountCell({required this.amount, required this.fraction});

  final int amount;
  final double fraction;

  @override
  Widget build(BuildContext context) {
    return Container(
      height: _cellHeight,
      margin: const EdgeInsets.symmetric(horizontal: _barGap / 2),
      padding: const EdgeInsets.symmetric(horizontal: 2),
      alignment: Alignment.center,
      decoration: BoxDecoration(
        color: amount > 0
            ? Color.lerp(
                MalasColors.bgMasukSoft,
                MalasColors.masuk,
                fraction * _strongestShade,
              )
            : MalasColors.bgSecondary,
        borderRadius: BorderRadius.circular(MalasRadius.xs),
      ),
      child: FittedBox(
        fit: BoxFit.scaleDown,
        child: Text(
          amount > 0 ? formatRupiahShort(amount) : '–',
          style: MalasText.labelTag.copyWith(color: MalasColors.textPrimary),
        ),
      ),
    );
  }
}

const _chartHeight = 120.0;
const _barGap = 2.0;

/// A week or a year labels every bar; a month of days labels its ends.
const _maxLabelledBars = 12;
const _weekdayLabelWidth = 44.0;
const _weekdayBarHeight = 10.0;
const _weekdayAmountWidth = 116.0;
const _cellHeight = 32.0;

/// Past this the darkest cell's text gets hard to read on the green.
const _strongestShade = 0.45;
