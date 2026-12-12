import 'package:flutter/material.dart';

import '../../model/transaction.dart';
import '../format.dart';
import 'icons.dart';
import 'tokens.dart';

/// §1.2: money is a prefix and a number on one baseline, 4 apart. Masuk is
/// green `+Rp`, Keluar `−Rp` (U+2212), anything else plain `Rp`.
enum MoneySign { masuk, keluar, neutral }

enum MoneySize { hero, large, row }

class MoneyText extends StatelessWidget {
  const MoneyText(
    this.amount, {
    super.key,
    this.sign = MoneySign.neutral,
    this.size = MoneySize.row,
    this.color,
  });

  /// From an entry's effect on the owner's money: a Retur turns the sign.
  factory MoneyText.forEntry(
    Transaction entry, {
    MoneySize size = MoneySize.row,
  }) {
    final effect = entry.direction == Direction.masuk
        ? entry.total
        : -entry.total;
    return MoneyText(
      effect.abs(),
      sign: effect < 0 ? MoneySign.keluar : MoneySign.masuk,
      size: size,
    );
  }

  final int amount;
  final MoneySign sign;
  final MoneySize size;

  /// Overrides the sign's colour, e.g. white on brand.
  final Color? color;

  @override
  Widget build(BuildContext context) {
    final (numberStyle, prefixStyle) = switch (size) {
      MoneySize.hero => (MalasText.moneyHero, MalasText.rpHero),
      MoneySize.large => (MalasText.moneyLarge, MalasText.rpLarge),
      MoneySize.row => (MalasText.moneyRow, MalasText.rpRow),
    };
    final prefix = switch (sign) {
      MoneySign.masuk => '+Rp',
      MoneySign.keluar => amount == 0 ? 'Rp' : '−Rp',
      MoneySign.neutral => 'Rp',
    };
    final textColor =
        color ??
        (sign == MoneySign.masuk
            ? MalasColors.textMasuk
            : MalasColors.textPrimary);
    return Semantics(
      container: true,
      label: '$prefix ${groupThousands(amount)}',
      excludeSemantics: true,
      child: Row(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.baseline,
        textBaseline: TextBaseline.alphabetic,
        children: [
          Text(prefix, style: prefixStyle.copyWith(color: textColor)),
          const SizedBox(width: MalasSpace.s4),
          Text(
            groupThousands(amount),
            style: numberStyle.copyWith(color: textColor),
          ),
        ],
      ),
    );
  }
}

/// The tone and icon a row shows for an entry. Categories are named by the
/// owner, so this matches on common words and falls back on direction.
(CategoryTone, IconData) toneFor(Transaction entry) {
  final name = [
    for (final line in entry.lines) ...[?line.category?.name, ?line.item?.name],
  ].join(' ').toLowerCase();
  bool has(List<String> words) => words.any(name.contains);
  if (has(['minum', 'teh', 'kopi', 'jus', 'es '])) {
    return (CategoryTone.minuman, MalasIcons.coffeeFill);
  }
  if (has(['gas', 'listrik', 'bensin', 'air'])) {
    return (CategoryTone.merah, MalasIcons.fireFill);
  }
  if (has(['bahan', 'beras', 'gula', 'minyak', 'telur', 'sayur'])) {
    return (CategoryTone.bahan, MalasIcons.basketFill);
  }
  if (has(['makan', 'nasi', 'goreng', 'mie', 'ayam'])) {
    return (CategoryTone.makanan, MalasIcons.bowlFoodFill);
  }
  if (entry.direction == Direction.masuk) {
    return (CategoryTone.penjualan, MalasIcons.storefrontFill);
  }
  return (CategoryTone.lainnya, MalasIcons.receiptFill);
}

/// §2: category tiles are information, so flat (no lip).
class CategoryTile extends StatelessWidget {
  const CategoryTile({super.key, required this.tone, required this.icon});

  final CategoryTone tone;
  final IconData icon;

  @override
  Widget build(BuildContext context) {
    return Container(
      width: MalasSize.categoryTile,
      height: MalasSize.categoryTile,
      decoration: BoxDecoration(
        color: tone.base,
        borderRadius: BorderRadius.circular(MalasRadius.sm),
      ),
      child: Icon(icon, size: 20, color: MalasColors.iconOnInk),
    );
  }
}

/// §3 tag variants.
enum TagTone {
  netral(MalasColors.bgSecondary, MalasColors.textPrimary),
  piutang(MalasColors.bgSelected, MalasColors.textBrandDark),
  lunas(MalasColors.bgMasukSoft, MalasColors.textMasuk),
  lewat(MalasColors.bgErrorSoft, MalasColors.textError),
  perhatian(MalasColors.bgHighlight, MalasColors.textPrimary);

  const TagTone(this.fill, this.text);

  final Color fill;
  final Color text;
}

class TagChip extends StatelessWidget {
  const TagChip(
    this.label, {
    super.key,
    this.tone = TagTone.netral,
    this.isShownInFull = false,
  });

  final String label;
  final TagTone tone;

  /// See [EntryRow.isShownInFull].
  final bool isShownInFull;

  @override
  Widget build(BuildContext context) {
    return Container(
      constraints: const BoxConstraints(minHeight: 24),
      padding: const EdgeInsets.symmetric(horizontal: MalasSpace.s8),
      decoration: BoxDecoration(
        color: tone.fill,
        borderRadius: BorderRadius.circular(MalasRadius.xs),
      ),
      // Both factors 1: the tag hugs its label instead of filling the row, and
      // grows with a large font instead of cutting the letters.
      child: Center(
        widthFactor: 1,
        heightFactor: 1,
        child: Text(
          label,
          maxLines: isShownInFull ? null : 1,
          overflow: isShownInFull ? null : TextOverflow.ellipsis,
          style: MalasText.labelTag.copyWith(color: tone.text),
        ),
      ),
    );
  }
}

/// §3 Entry Row: tile, title and meta, money on the right. The whole row is
/// the tap target.
class EntryRow extends StatelessWidget {
  const EntryRow({
    super.key,
    required this.title,
    required this.money,
    required this.tone,
    required this.icon,
    this.meta,
    this.tags = const [],
    this.trailing,
    this.onTap,
    this.isShownInFull = false,
  });

  final String title;
  final String? meta;
  final Widget money;
  final CategoryTone tone;
  final IconData icon;
  final List<Widget> tags;
  final Widget? trailing;
  final VoidCallback? onTap;

  /// For what the owner checks before Simpan: on a small phone with a large
  /// font a cut name hides a wrong item. The text wraps, and the money moves
  /// below it when the two don't fit side by side.
  final bool isShownInFull;

  @override
  Widget build(BuildContext context) {
    final meta = this.meta;
    final trailing = this.trailing;
    // A row that opens a detail keeps to one line, since the detail shows
    // it in full. A row with nowhere to go wraps instead (#110).
    final isWrapping = onTap == null || isShownInFull;
    final maxLines = isWrapping ? null : 1;
    final overflow = isWrapping ? null : TextOverflow.ellipsis;
    final text = Column(
      crossAxisAlignment: CrossAxisAlignment.start,
      children: [
        Text(
          title,
          maxLines: maxLines,
          overflow: overflow,
          style: MalasText.titleItem,
        ),
        if (meta != null)
          Text(
            meta,
            maxLines: maxLines,
            overflow: overflow,
            style: MalasText.bodySecondary,
          ),
        if (tags.isNotEmpty) ...[
          const SizedBox(height: MalasSpace.s4),
          Wrap(
            spacing: MalasSpace.s4,
            runSpacing: MalasSpace.s4,
            children: tags,
          ),
        ],
      ],
    );
    return InkWell(
      onTap: onTap,
      child: ConstrainedBox(
        constraints: const BoxConstraints(minHeight: MalasSize.row),
        child: Padding(
          padding: const EdgeInsets.symmetric(
            vertical: 14,
            horizontal: MalasSpace.s16,
          ),
          child: Row(
            children: [
              CategoryTile(tone: tone, icon: icon),
              const SizedBox(width: MalasSpace.s12),
              if (isShownInFull)
                Expanded(
                  child: _SideBySideOrStacked(text: text, money: money),
                )
              else ...[
                Expanded(child: text),
                const SizedBox(width: MalasSpace.s12),
                money,
              ],
              if (trailing != null) ...[
                const SizedBox(width: MalasSpace.s4),
                trailing,
              ],
            ],
          ),
        ),
      ),
    );
  }
}

/// Text left and money right, or the money below when they don't both fit.
class _SideBySideOrStacked extends StatelessWidget {
  const _SideBySideOrStacked({required this.text, required this.money});

  final Widget text;
  final Widget money;

  @override
  Widget build(BuildContext context) {
    return OverflowBar(
      alignment: MainAxisAlignment.spaceBetween,
      spacing: MalasSpace.s12,
      overflowSpacing: MalasSpace.s4,
      children: [
        text,
        // Only millions at the largest font are wider than the row. Smaller
        // digits are still right, cut ones are not.
        FittedBox(fit: BoxFit.scaleDown, child: money),
      ],
    );
  }
}

/// §3: one flat card holding rows, 2px dividers inset to the text column and
/// none after the last row.
class RowsCard extends StatelessWidget {
  const RowsCard({super.key, required this.rows});

  final List<Widget> rows;

  @override
  Widget build(BuildContext context) {
    return Card(
      clipBehavior: Clip.antiAlias,
      child: Column(
        children: [
          for (final (index, row) in rows.indexed) ...[
            if (index > 0)
              const Divider(
                indent:
                    MalasSpace.s16 + MalasSize.categoryTile + MalasSpace.s12,
              ),
            row,
          ],
        ],
      ),
    );
  }
}

/// §3 section header: title left, total right.
class SectionHeader extends StatelessWidget {
  const SectionHeader({
    super.key,
    required this.title,
    this.trailing,
    this.isShownInFull = false,
  });

  final String title;
  final Widget? trailing;

  /// See [EntryRow.isShownInFull].
  final bool isShownInFull;

  @override
  Widget build(BuildContext context) {
    final trailing = this.trailing;
    if (isShownInFull && trailing != null) {
      return Padding(
        padding: const EdgeInsets.only(bottom: MalasSpace.s12),
        child: _SideBySideOrStacked(
          text: Text(title, style: MalasText.titleSection),
          money: trailing,
        ),
      );
    }
    return Padding(
      padding: const EdgeInsets.only(bottom: MalasSpace.s12),
      child: Row(
        crossAxisAlignment: CrossAxisAlignment.end,
        children: [
          Expanded(
            child: Text(
              title,
              maxLines: 1,
              overflow: TextOverflow.ellipsis,
              style: MalasText.titleSection,
            ),
          ),
          ?trailing,
        ],
      ),
    );
  }
}

/// One entry as a §3 row: the item name as title, quantity and person as
/// meta, money by its effect.
class EntryRowFor extends StatelessWidget {
  const EntryRowFor({super.key, required this.entry, this.onTap});

  final Transaction entry;
  final VoidCallback? onTap;

  @override
  Widget build(BuildContext context) {
    final (tone, icon) = toneFor(entry);
    final lines = entry.lines;
    final names = [
      for (final line in lines) line.item?.name ?? line.category?.name ?? '',
    ].where((name) => name.isNotEmpty);
    final person = entry.person?.name;
    final firstLine = lines.length == 1 ? lines.single : null;
    final quantity = firstLine?.quantity;
    final meta = [
      if (quantity != null) [quantity, ?firstLine?.unit].join(' '),
      if (lines.length > 1) '${lines.length} barang',
      if (names.isNotEmpty) ?person,
    ].join(' · ');
    return EntryRow(
      title: names.isEmpty ? (person ?? '') : names.join(', '),
      meta: meta.isEmpty ? null : meta,
      money: MoneyText.forEntry(entry),
      tone: tone,
      icon: icon,
      onTap: onTap,
      tags: [
        if (!entry.isFullyPaid)
          TagChip(
            'Sisa ${formatRupiah(entry.remaining)}',
            tone: TagTone.piutang,
          ),
        if (entry.editCount > 0) TagChip('Diubah ${entry.editCount}x'),
        if (entry.hasRetur) const TagChip('Ada retur'),
      ],
    );
  }
}

/// A choice among several, e.g. a category or a closed day. Choices are
/// information, not actions, so they're flat (§2): no lip, a tick and the
/// brand outline when selected.
class SelectChip extends StatelessWidget {
  const SelectChip({
    super.key,
    required this.label,
    required this.isSelected,
    required this.onPressed,
  });

  final String label;
  final bool isSelected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    final foreground = isSelected
        ? MalasColors.textBrandDark
        : MalasColors.textPrimary;
    return Semantics(
      selected: isSelected,
      button: true,
      child: Material(
        color: isSelected ? MalasColors.bgSelected : MalasColors.bgSurface,
        shape: RoundedRectangleBorder(
          borderRadius: BorderRadius.circular(MalasRadius.chip),
          side: BorderSide(
            color: isSelected ? MalasColors.bgBrand : MalasColors.borderCard,
            width: MalasSize.cardStroke,
          ),
        ),
        child: InkWell(
          onTap: onPressed,
          borderRadius: BorderRadius.circular(MalasRadius.chip),
          // A long clarification option or category name wraps inside the
          // chip instead of cutting off (#110).
          child: Container(
            constraints: const BoxConstraints(minHeight: MalasSize.touch),
            padding: const EdgeInsets.symmetric(
              horizontal: MalasSpace.s16,
              vertical: MalasSpace.s8,
            ),
            child: Row(
              mainAxisSize: MainAxisSize.min,
              mainAxisAlignment: MainAxisAlignment.center,
              children: [
                if (isSelected) ...[
                  Icon(MalasIcons.check, size: 16, color: foreground),
                  const SizedBox(width: MalasSpace.s4),
                ],
                Flexible(
                  child: Text(
                    label,
                    style: MalasText.labelChip.copyWith(color: foreground),
                  ),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }
}

/// One track with equal segments: Masuk/Keluar, Piutang/Utang,
/// Minggu/Bulan/Tahun. On the brand header the track is the darker brand tone
/// with a white selected pill; on the tinted page the track is white with a
/// hairline and a brand selected pill.
class SegmentedSelector extends StatelessWidget {
  const SegmentedSelector({
    super.key,
    required this.labels,
    required this.selectedIndex,
    required this.onSelected,
    this.values,
    this.isOnBrand = false,
  });

  final List<String> labels;

  /// A second line under each label, e.g. a total. Same length as [labels].
  final List<String>? values;
  final int selectedIndex;
  final ValueChanged<int> onSelected;
  final bool isOnBrand;

  @override
  Widget build(BuildContext context) {
    final values = this.values;
    return Container(
      padding: const EdgeInsets.all(MalasSpace.s4),
      decoration: BoxDecoration(
        color: isOnBrand ? MalasColors.bgBrandPressed : MalasColors.bgSurface,
        borderRadius: BorderRadius.circular(MalasRadius.md),
        border: isOnBrand
            ? null
            : Border.all(color: MalasColors.borderCardSoft),
      ),
      child: Row(
        children: [
          for (final (index, label) in labels.indexed)
            Expanded(
              child: _Segment(
                label: label,
                value: values?[index],
                isSelected: index == selectedIndex,
                isOnBrand: isOnBrand,
                onTap: () => onSelected(index),
              ),
            ),
        ],
      ),
    );
  }
}

class _Segment extends StatelessWidget {
  const _Segment({
    required this.label,
    required this.value,
    required this.isSelected,
    required this.isOnBrand,
    required this.onTap,
  });

  final String label;
  final String? value;
  final bool isSelected;
  final bool isOnBrand;
  final VoidCallback onTap;

  @override
  Widget build(BuildContext context) {
    final value = this.value;
    final foreground = isSelected
        ? (isOnBrand ? MalasColors.textOnBrandAction : MalasColors.textOnBrand)
        : (isOnBrand ? MalasColors.textOnBrand : MalasColors.textSecondary);
    final selectedFill = isOnBrand ? MalasColors.bgSurface : MalasColors.bgBrand;
    return Semantics(
      selected: isSelected,
      button: true,
      child: GestureDetector(
        onTap: onTap,
        behavior: HitTestBehavior.opaque,
        child: AnimatedContainer(
          duration: MediaQuery.disableAnimationsOf(context)
              ? Duration.zero
              : const Duration(milliseconds: 150),
          constraints: const BoxConstraints(
            minHeight: MalasSize.touch - MalasSpace.s8,
          ),
          padding: const EdgeInsets.symmetric(
            horizontal: MalasSpace.s8,
            vertical: MalasSpace.s4,
          ),
          alignment: Alignment.center,
          decoration: BoxDecoration(
            color: isSelected ? selectedFill : null,
            borderRadius: BorderRadius.circular(MalasRadius.md - MalasSpace.s4),
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            children: [
              Text(
                label,
                maxLines: 1,
                overflow: TextOverflow.ellipsis,
                style: MalasText.labelChip.copyWith(color: foreground),
              ),
              if (value != null)
                Text(
                  value,
                  maxLines: 1,
                  overflow: TextOverflow.ellipsis,
                  style: MalasText.labelTag.copyWith(
                    color: foreground,
                    fontFeatures: const [FontFeature.tabularFigures()],
                  ),
                ),
            ],
          ),
        ),
      ),
    );
  }
}

/// §4.3 loading: a grey block at the real size of what is coming, with a
/// soft pulse (still when the phone asks for less motion). Build loading
/// states from these instead of a spinner.
class SkeletonBlock extends StatefulWidget {
  const SkeletonBlock({
    super.key,
    this.width,
    required this.height,
    this.radius = MalasRadius.sm,
  });

  final double? width;
  final double height;
  final double radius;

  @override
  State<SkeletonBlock> createState() => _SkeletonBlockState();
}

class _SkeletonBlockState extends State<SkeletonBlock>
    with SingleTickerProviderStateMixin {
  late final _pulse = AnimationController(
    vsync: this,
    duration: const Duration(milliseconds: 900),
    lowerBound: 0.45,
  );

  @override
  void didChangeDependencies() {
    super.didChangeDependencies();
    if (MediaQuery.disableAnimationsOf(context)) {
      _pulse.stop();
      _pulse.value = 1;
    } else if (!_pulse.isAnimating) {
      _pulse.repeat(reverse: true);
    }
  }

  @override
  void dispose() {
    _pulse.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return ExcludeSemantics(
      child: FadeTransition(
        opacity: _pulse,
        child: Container(
          width: widget.width,
          height: widget.height,
          decoration: BoxDecoration(
            color: MalasColors.bgSkeleton,
            borderRadius: BorderRadius.circular(widget.radius),
          ),
        ),
      ),
    );
  }
}
