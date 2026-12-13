import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/draft_repository.dart';
import '../../data/store_repository.dart';
import '../../data/unsent_drafts_store.dart';
import '../../model/draft.dart';
import '../../model/item.dart';
import '../../model/transaction.dart';
import '../../viewmodel/draft_view_model.dart';
import '../bicara/bicara_view.dart';
import '../format.dart';
import '../theme/brand_header.dart';
import '../theme/icons.dart';
import '../theme/lip.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';

/// Opens the draft screen for what a read (Bicara, Foto) or Ketik produced.
/// After Simpan it shows a brief Tersimpan toast (#734) on the caller's
/// screen; changing or deleting an entry goes through Catatan. [onChanged]
/// runs after a save so the caller can reload what it shows.
/// [idempotencyKeys] and [isUnsent] reopen drafts kept on the phone after a
/// failed Simpan (#25).
Future<void> openDraftScreen(
  BuildContext context, {
  required List<Draft> drafts,
  List<ReadWarning> warnings = const [],
  List<ReadClarification> clarifications = const [],
  required String businessToday,
  required VoidCallback onChanged,
  List<String>? idempotencyKeys,
  bool isUnsent = false,
  bool isCopyOfEntry = false,
  String? editingTransactionId,
}) async {
  final viewModel = DraftViewModel(
    draftRepository: context.read<DraftRepository>(),
    businessToday: businessToday,
    drafts: drafts,
    warnings: warnings,
    clarifications: clarifications,
    // A failed edit is retried on the screen; kept on the phone it would
    // come back as a new entry.
    unsentDraftsStore: editingTransactionId == null
        ? context.read<UnsentDraftsStore>()
        : null,
    editingTransactionId: editingTransactionId,
    idempotencyKeys: idempotencyKeys,
    isUnsent: isUnsent,
    isCopyOfEntry: isCopyOfEntry,
  );
  final isSaved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      builder: (_) => ChangeNotifierProvider.value(
        value: viewModel,
        child: Consumer<DraftViewModel>(
          builder: (_, viewModel, child) => AskBeforeDiscard(
            isLost: viewModel.isLostOnClosing,
            child: child!,
          ),
          child: const DraftView(),
        ),
      ),
    ),
  );
  viewModel.dispose();
  if (!context.mounted || isSaved != true) return;
  onChanged();
  showTersimpanToast(context);
}

/// Brief "Tersimpan" confirmation (#734). Changing or deleting an entry goes
/// through Catatan (Ubah, Hapus).
void showTersimpanToast(BuildContext context) {
  ScaffoldMessenger.of(context).showSnackBar(
    const SnackBar(
      content: Text('Tersimpan'),
      duration: Duration(seconds: 3),
      persist: false,
    ),
  );
}

/// Spec §7.3, §8.2: every draft from one input, each line as name, quantity
/// and total. Tapping a line opens the rest. Nothing is saved before Simpan.
class DraftView extends StatelessWidget {
  const DraftView({super.key});

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<DraftViewModel>();
    final activeDate = viewModel.businessDate ?? viewModel.businessToday;
    return Scaffold(
      body: StatusBarBand(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            BrandHeader(
              title: 'Draf',
              subtitle: formatEntryDate(activeDate),
              height: _formHeaderHeight,
              // Passing an action suppresses coins so this form screen keeps
              // hills only (DESIGN.md §5.4).
              actions: [
                IconButton(
                  tooltip: 'Tutup',
                  color: MalasColors.textOnBrand,
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const Icon(MalasIcons.x),
                ),
              ],
              controls: const _DateChips(),
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                MalasSpace.screen,
                MalasSpace.s8,
                MalasSpace.screen,
                MalasSpace.s24,
              ),
              child: viewModel.drafts.isEmpty
                  ? Padding(
                      padding: const EdgeInsets.symmetric(
                        vertical: MalasSpace.s32,
                      ),
                      child: Center(
                        child: Text(
                          'Semua baris dihapus',
                          style: MalasText.bodySecondary,
                        ),
                      ),
                    )
                  : Column(
                      crossAxisAlignment: CrossAxisAlignment.stretch,
                      children: [
                        for (
                          var draftIndex = 0;
                          draftIndex < viewModel.drafts.length;
                          draftIndex++
                        )
                          Padding(
                            padding: EdgeInsets.only(
                              bottom: draftIndex < viewModel.drafts.length - 1
                                  ? MalasSpace.s24
                                  : 0,
                            ),
                            child: _DraftSection(draftIndex: draftIndex),
                          ),
                      ],
                    ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: const _SimpanBar(),
    );
  }
}

/// Android's back gesture is easy to make by accident, so back and Tutup ask
/// first while [isLost].
class AskBeforeDiscard extends StatelessWidget {
  const AskBeforeDiscard({
    super.key,
    required this.isLost,
    required this.child,
  });

  final bool isLost;
  final Widget child;

  @override
  Widget build(BuildContext context) {
    return PopScope(
      canPop: !isLost,
      onPopInvokedWithResult: (isClosed, _) async {
        if (isClosed || !await _confirmDiscard(context)) return;
        if (context.mounted) Navigator.of(context).pop();
      },
      child: child,
    );
  }

  Future<bool> _confirmDiscard(BuildContext context) async {
    // §4.2: a sheet, primary for the action and a text button for Batal.
    final isConfirmed = await showModalBottomSheet<bool>(
      context: context,
      builder: (sheetContext) => SafeArea(
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            MalasSpace.screen,
            MalasSpace.s20,
            MalasSpace.screen,
            MalasSpace.s20,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Text('Buang draf ini?', style: MalasText.titleScreen),
              const SizedBox(height: MalasSpace.s24),
              LipButton(
                label: 'Buang',
                onPressed: () => Navigator.of(sheetContext).pop(true),
              ),
              const SizedBox(height: MalasSpace.s8),
              TextButton(
                onPressed: () => Navigator.of(sheetContext).pop(false),
                child: const Text('Batal'),
              ),
            ],
          ),
        ),
      ),
    );
    return isConfirmed ?? false;
  }
}

class _DateChips extends StatelessWidget {
  const _DateChips();

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<DraftViewModel>();
    final pickedDate = viewModel.dateChoice == DateChoice.pilihTanggal
        ? viewModel.businessDate
        : null;
    return SingleChildScrollView(
      scrollDirection: Axis.horizontal,
      child: Row(
        children: [
          _OnBrandLipChip(
            label: 'Hari ini',
            isSelected: viewModel.dateChoice == DateChoice.hariIni,
            onPressed: () => viewModel.selectDate(DateChoice.hariIni),
          ),
          const SizedBox(width: MalasSpace.s8),
          _OnBrandLipChip(
            label: 'Kemarin',
            isSelected: viewModel.dateChoice == DateChoice.kemarin,
            onPressed: () => viewModel.selectDate(DateChoice.kemarin),
          ),
          const SizedBox(width: MalasSpace.s8),
          _OnBrandLipChip(
            label: pickedDate == null
                ? 'Pilih tanggal'
                : formatEntryDate(pickedDate),
            isSelected: viewModel.dateChoice == DateChoice.pilihTanggal,
            onPressed: () => _pickDate(context, viewModel),
          ),
        ],
      ),
    );
  }

  Future<void> _pickDate(BuildContext context, DraftViewModel viewModel) async {
    final today = DateTime.parse(viewModel.businessToday);
    final picked = await showDatePicker(
      context: context,
      initialDate: today,
      firstDate: today.subtract(const Duration(days: 365)),
      // A future date is rejected by the server, so it can't be picked.
      lastDate: today,
    );
    if (picked == null) return;
    viewModel.selectDate(
      DateChoice.pilihTanggal,
      pickedDate: formatBusinessDate(picked),
    );
  }
}

/// DESIGN.md §2 chip on brand: pressed violet with dark lip when idle, white
/// with deep lip when selected.
class _OnBrandLipChip extends StatelessWidget {
  const _OnBrandLipChip({
    required this.label,
    required this.isSelected,
    required this.onPressed,
  });

  final String label;
  final bool isSelected;
  final VoidCallback onPressed;

  @override
  Widget build(BuildContext context) {
    return Semantics(
      selected: isSelected,
      child: LipPressable(
        onPressed: onPressed,
        fill: isSelected
            ? MalasColors.bgOnBrandAction
            : MalasColors.bgBrandPressed,
        lip: isSelected ? MalasColors.borderLip : MalasColors.decoGelap2,
        borderRadius: BorderRadius.circular(MalasRadius.chip),
        child: SizedBox(
          height: MalasSize.buttonKecil,
          child: Padding(
            padding: const EdgeInsets.symmetric(horizontal: MalasSpace.s16),
            child: Center(
              child: Text(
                label,
                style: MalasText.labelChip.copyWith(
                  color: isSelected
                      ? MalasColors.textOnBrandAction
                      : MalasColors.textOnBrand,
                ),
              ),
            ),
          ),
        ),
      ),
    );
  }
}

class _DraftSection extends StatelessWidget {
  const _DraftSection({required this.draftIndex});

  final int draftIndex;

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<DraftViewModel>();
    final draft = viewModel.drafts[draftIndex];
    final isMasuk = draft.direction == Direction.masuk;
    final personName = draft.personName;
    final paymentTag = _paymentTag(draft);
    final draftWarnings = viewModel.warningsFor(draftIndex: draftIndex);
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        SectionHeader(
          title: [isMasuk ? 'Masuk' : 'Keluar', ?personName].join(' · '),
          trailing: _draftMoney(draft.direction, draft.total),
          isShownInFull: true,
        ),
        if (paymentTag != null) ...[
          Align(alignment: Alignment.centerLeft, child: paymentTag),
          const SizedBox(height: MalasSpace.s12),
        ],
        if (draftWarnings.isNotEmpty) ...[
          _WarningList(warnings: draftWarnings),
          const SizedBox(height: MalasSpace.s12),
        ],
        if (draft.lines.isNotEmpty)
          RowsCard(
            rows: [
              for (
                var lineIndex = 0;
                lineIndex < draft.lines.length;
                lineIndex++
              )
                _DraftLineRow(draftIndex: draftIndex, lineIndex: lineIndex),
            ],
          ),
      ],
    );
  }
}

/// A Retur carries no payments: the server works out on Simpan how much
/// cancels the original's open balance and how much is cash back (S6). So
/// only a draft that isn't a Retur reads Belum dibayar.
Widget? _paymentTag(Draft draft) {
  if (draft.linkedTransactionId != null) return const TagChip('Retur');
  // A paid sale with no price yet has a label but no payment to show.
  if (draft.payments.isEmpty && draft.paymentLabel == null) {
    return const TagChip('Belum dibayar', tone: TagTone.piutang);
  }
  return null;
}

class _DraftLineRow extends StatelessWidget {
  const _DraftLineRow({required this.draftIndex, required this.lineIndex});

  final int draftIndex;
  final int lineIndex;

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<DraftViewModel>();
    final draft = viewModel.drafts[draftIndex];
    final lineWarnings = viewModel.warningsFor(
      draftIndex: draftIndex,
      lineIndex: lineIndex,
    );
    final lineClarifications = viewModel.clarificationsFor(
      draftIndex: draftIndex,
      lineIndex: lineIndex,
    );
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        DraftLineEntry(
          direction: draft.direction,
          line: draft.lines[lineIndex],
          onRemove: () => viewModel.removeLine(
            draftIndex: draftIndex,
            lineIndex: lineIndex,
          ),
          onEdited: (edit) => viewModel.editLine(
            draftIndex: draftIndex,
            lineIndex: lineIndex,
            edit: edit.applyTo,
          ),
        ),
        if (lineWarnings.isNotEmpty)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              MalasSpace.s16,
              0,
              MalasSpace.s16,
              MalasSpace.s12,
            ),
            child: _WarningList(warnings: lineWarnings),
          ),
        if (draft.lines[lineIndex].proposedUnitConversion case final proposal?)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              MalasSpace.s16,
              0,
              MalasSpace.s16,
              MalasSpace.s12,
            ),
            child: _UnitProposalCard(
              proposal: proposal,
              onAccepted: (equals) => viewModel.acceptUnitConversion(
                draftIndex: draftIndex,
                lineIndex: lineIndex,
                equals: equals,
              ),
            ),
          ),
        for (final clarification in lineClarifications)
          Padding(
            padding: const EdgeInsets.fromLTRB(
              MalasSpace.s16,
              0,
              MalasSpace.s16,
              MalasSpace.s12,
            ),
            child: _ClarificationCard(
              clarification: clarification,
              onAnswered: (option) => viewModel.answer(clarification, option),
              onPriced: (price) => viewModel.answerPrice(clarification, price),
            ),
          ),
      ],
    );
  }
}

/// The AI's question about a line, answered with one tap.
class _ClarificationCard extends StatelessWidget {
  const _ClarificationCard({
    required this.clarification,
    required this.onAnswered,
    required this.onPriced,
  });

  final ReadClarification clarification;
  final ValueChanged<ClarificationOption> onAnswered;
  final ValueChanged<int> onPriced;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(MalasSpace.s16),
      decoration: BoxDecoration(
        color: MalasColors.bgHighlight,
        borderRadius: BorderRadius.circular(MalasRadius.lg),
        border: Border.all(
          color: MalasColors.borderAttention,
          width: MalasSize.cardStroke,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(clarification.question, style: MalasText.bodyStrong),
          const SizedBox(height: MalasSpace.s12),
          if (clarification.isRupiahInput)
            _PriceField(onPriced: onPriced)
          else
            Wrap(
              spacing: MalasSpace.s8,
              runSpacing: MalasSpace.s8,
              children: [
                for (final option in clarification.options)
                  SelectChip(
                    label: option.label,
                    isSelected: false,
                    onPressed: () => onAnswered(option),
                  ),
              ],
            ),
        ],
      ),
    );
  }
}

/// The price the read did not hear, typed by the owner.
class _PriceField extends StatefulWidget {
  const _PriceField({required this.onPriced});

  final ValueChanged<int> onPriced;

  @override
  State<_PriceField> createState() => _PriceFieldState();
}

class _PriceFieldState extends State<_PriceField> {
  final _controller = TextEditingController();

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  void _submit() {
    final price = parseRupiahInput(_controller.text);
    if (price == null || price <= 0) return;
    widget.onPriced(price);
  }

  @override
  Widget build(BuildContext context) {
    return Row(
      children: [
        Expanded(
          child: TextField(
            controller: _controller,
            keyboardType: TextInputType.number,
            inputFormatters: [RupiahInputFormatter()],
            textInputAction: TextInputAction.done,
            onSubmitted: (_) => _submit(),
            decoration: const InputDecoration(
              labelText: 'Harga',
              prefixText: 'Rp ',
            ),
          ),
        ),
        const SizedBox(width: MalasSpace.s8),
        LipButton(label: 'Pakai', isSmall: true, onPressed: _submit),
      ],
    );
  }
}

/// A pack size the AI heard, kept for the item once the owner says Ya.
class _UnitProposalCard extends StatelessWidget {
  const _UnitProposalCard({required this.proposal, required this.onAccepted});

  final ProposedUnitConversion proposal;

  /// Null keeps the AI's number; Ubah passes the owner's.
  final ValueChanged<double?> onAccepted;

  @override
  Widget build(BuildContext context) {
    return Container(
      padding: const EdgeInsets.all(MalasSpace.s16),
      decoration: BoxDecoration(
        color: MalasColors.bgHighlight,
        borderRadius: BorderRadius.circular(MalasRadius.lg),
        border: Border.all(
          color: MalasColors.borderAttention,
          width: MalasSize.cardStroke,
        ),
      ),
      child: Column(
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Text(
            '1 ${proposal.unit} = ${_formatEquals(proposal.equals)} ${proposal.baseUnit}?',
            style: MalasText.bodyStrong,
          ),
          const SizedBox(height: MalasSpace.s12),
          Wrap(
            spacing: MalasSpace.s8,
            runSpacing: MalasSpace.s8,
            children: [
              SelectChip(
                label: 'Ya',
                isSelected: false,
                onPressed: () => onAccepted(null),
              ),
              SelectChip(
                label: 'Ubah',
                isSelected: false,
                onPressed: () => _askEquals(context),
              ),
            ],
          ),
        ],
      ),
    );
  }

  Future<void> _askEquals(BuildContext context) async {
    final equals = await showDialog<double>(
      context: context,
      builder: (_) => _EqualsDialog(proposal: proposal),
    );
    if (equals != null) onAccepted(equals);
  }
}

/// Ubah on a proposed pack: the owner types how many base units it holds.
class _EqualsDialog extends StatefulWidget {
  const _EqualsDialog({required this.proposal});

  final ProposedUnitConversion proposal;

  @override
  State<_EqualsDialog> createState() => _EqualsDialogState();
}

class _EqualsDialogState extends State<_EqualsDialog> {
  late final _controller = TextEditingController(
    text: _formatEquals(widget.proposal.equals),
  );

  @override
  void dispose() {
    _controller.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    return AlertDialog(
      title: Text('1 ${widget.proposal.unit} ='),
      content: TextField(
        controller: _controller,
        autofocus: true,
        keyboardType: const TextInputType.numberWithOptions(decimal: true),
        decoration: InputDecoration(suffixText: widget.proposal.baseUnit),
      ),
      actions: [
        TextButton(
          onPressed: () => Navigator.of(context).pop(),
          child: const Text('Batal'),
        ),
        TextButton(
          onPressed: () {
            final typed = double.tryParse(
              _controller.text.trim().replaceAll(',', '.'),
            );
            if (typed == null || typed <= 0) return;
            Navigator.of(context).pop(typed);
          },
          child: const Text('Pakai'),
        ),
      ],
    );
  }
}

/// One draft line as the owner sees it: tap to change it, minus to drop it.
/// Bicara's draft and Ketik show lines the same way.
class DraftLineEntry extends StatelessWidget {
  const DraftLineEntry({
    super.key,
    required this.direction,
    required this.line,
    required this.onRemove,
    required this.onEdited,
  });

  final Direction direction;
  final DraftLine line;
  final VoidCallback onRemove;
  final void Function(LineEdit edit) onEdited;

  @override
  Widget build(BuildContext context) {
    final lineTotal = line.lineTotal;
    final expectedTotal = multiplyQuantity(
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    );
    final isPriceOverridden =
        lineTotal != null &&
        expectedTotal != null &&
        lineTotal.abs() != expectedTotal.abs();
    final quantityText = describeQuantity(line);
    final (tone, icon) = _toneForDraftLine(direction, line);
    return EntryRow(
      // A bare amount ("bon Pak Budi 30 ribu") has no item.
      title: line.itemName ?? 'Tanpa barang',
      meta: quantityText,
      money: lineTotal == null
          ? Text(
              '—',
              style: MalasText.moneyRow.copyWith(color: MalasColors.textMeta),
            )
          : Column(
              crossAxisAlignment: CrossAxisAlignment.end,
              mainAxisSize: MainAxisSize.min,
              children: [
                if (isPriceOverridden)
                  Text(
                    formatRupiah(expectedTotal),
                    style: MalasText.labelTag.copyWith(
                      color: MalasColors.textMeta,
                      decoration: TextDecoration.lineThrough,
                    ),
                  ),
                _draftMoney(direction, lineTotal),
              ],
            ),
      tone: tone,
      icon: icon,
      tags: [
        if (lineTotal == null)
          const TagChip(
            'Belum ada harga',
            tone: TagTone.perhatian,
            isShownInFull: true,
          ),
        if (line.isNewItem) const TagChip('Baru', tone: TagTone.piutang),
        // The Masuk/Keluar header already implies harga jual/beli.
        if (line.priceKind case final priceKind?
            when priceKind != _usualPriceKind(direction))
          TagChip(switch (priceKind) {
            PriceKind.sell => 'Harga jual',
            PriceKind.buy => 'Harga beli',
          }),
        if (line.sellPrice case final sellPrice?)
          TagChip(
            'Harga jual ${formatRupiah(sellPrice)}'
            '${line.sellUnit == null ? '' : ' per ${line.sellUnit}'}',
            isShownInFull: true,
          ),
        if (line.categoryName case final categoryName?)
          TagChip(categoryName, isShownInFull: true),
      ],
      trailing: IconButton(
        tooltip: 'Hapus baris',
        color: MalasColors.textMeta,
        constraints: const BoxConstraints(
          minWidth: MalasSize.touch,
          minHeight: MalasSize.touch,
        ),
        onPressed: onRemove,
        icon: const Icon(MalasIcons.minus, size: 20),
      ),
      onTap: () => _openEditor(context),
      isShownInFull: true,
    );
  }

  Future<void> _openEditor(BuildContext context) async {
    final edited = await showLineEditor(context, line, direction: direction);
    if (edited != null) onEdited(edited);
  }
}

/// Ubah baris as a sheet; null when the owner closes it without Pakai.
Future<LineEdit?> showLineEditor(
  BuildContext context,
  DraftLine line, {
  Direction? direction,
}) async {
  var unitConversions = const <UnitConversion>[];
  try {
    final storeRepository = context.read<StoreRepository>();
    final all = await storeRepository.fetchUnitConversions();
    final key = (line.itemName ?? '')
        .trim()
        .toLowerCase()
        .replaceAll(RegExp(r'\s+'), ' ');
    if (key.isNotEmpty) {
      unitConversions = [
        for (final conversion in all)
          if (conversion.normalisedItemName == key) conversion,
      ];
    }
  } on ProviderNotFoundException {
    // Isolated widget tests open DraftView without a StoreRepository.
  } on ApiException {
    // Keep editing usable offline without saved unit conversions.
  }
  if (!context.mounted) return null;
  return showModalBottomSheet<LineEdit>(
    context: context,
    isScrollControlled: true,
    clipBehavior: Clip.antiAlias,
    builder: (_) => LineEditorSheet(
      line: line,
      direction: direction,
      unitConversions: unitConversions,
    ),
  );
}

/// Flat attention card matching Beranda's _AttentionCard look (DESIGN.md §3).
class _WarningList extends StatelessWidget {
  const _WarningList({required this.warnings});

  final List<ReadWarning> warnings;

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (final (index, warning) in warnings.indexed) ...[
          if (index > 0) const SizedBox(height: MalasSpace.s8),
          Container(
            constraints: const BoxConstraints(minHeight: MalasSize.row),
            padding: const EdgeInsets.symmetric(
              horizontal: MalasSpace.s16,
              vertical: MalasSpace.s12,
            ),
            decoration: BoxDecoration(
              color: MalasColors.bgHighlight,
              borderRadius: BorderRadius.circular(MalasRadius.lg),
              border: Border.all(
                color: MalasColors.borderAttention,
                width: MalasSize.cardStroke,
              ),
            ),
            child: Row(
              children: [
                const Icon(
                  MalasIcons.warningFill,
                  size: _warningIconSize,
                  color: MalasColors.borderAttentionLip,
                ),
                const SizedBox(width: MalasSpace.s12),
                Expanded(
                  child: Text(warning.message, style: MalasText.bodyStrong),
                ),
              ],
            ),
          ),
        ],
      ],
    );
  }
}

class _SimpanBar extends StatelessWidget {
  const _SimpanBar();

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<DraftViewModel>();
    final errorMessage = viewModel.errorMessage;
    return DecoratedBox(
      decoration: const BoxDecoration(
        color: MalasColors.bgSurface,
        border: Border(
          top: BorderSide(
            color: MalasColors.borderCard,
            width: MalasSize.cardStroke,
          ),
        ),
      ),
      child: SafeArea(
        top: false,
        child: Padding(
          padding: const EdgeInsets.fromLTRB(
            MalasSpace.screen,
            MalasSpace.s12,
            MalasSpace.screen,
            MalasSpace.s20,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              if (errorMessage != null)
                Padding(
                  padding: const EdgeInsets.only(bottom: MalasSpace.s8),
                  child: Text(
                    errorMessage,
                    style: MalasText.bodySecondary.copyWith(
                      color: MalasColors.textError,
                    ),
                  ),
                ),
              Row(
                children: [
                  // Its own width, so a large font never cuts "Bicara".
                  LipButton(
                    label: 'Bicara',
                    icon: MalasIcons.microphone,
                    variant: LipVariant.secondary,
                    onPressed: viewModel.isRevisable
                        ? () => _revise(context, viewModel)
                        : null,
                  ),
                  const SizedBox(width: MalasSpace.s8),
                  Expanded(
                    child: LipButton(
                      label: viewModel.isSaving
                          ? 'Menyimpan…'
                          : (errorMessage == null ? 'Simpan' : 'Coba lagi'),
                      isLoading: viewModel.isSaving,
                      onPressed: viewModel.isSaving || !viewModel.isCanSave
                          ? null
                          : () => _simpan(context, viewModel),
                    ),
                  ),
                ],
              ),
            ],
          ),
        ),
      ),
    );
  }

  /// "es tehnya jadi 12 gelas": Bicara reads the words against the drafts
  /// on screen and the revised drafts replace them.
  Future<void> _revise(BuildContext context, DraftViewModel viewModel) async {
    final readResult = await Navigator.of(context).push(
      BicaraView.route(hasOtherModes: false, currentDrafts: viewModel.drafts),
    );
    if (readResult != null) viewModel.revise(readResult);
  }

  Future<void> _simpan(BuildContext context, DraftViewModel viewModel) async {
    await viewModel.simpan();
    if (viewModel.isAllSaved && context.mounted) {
      Navigator.of(context).pop(true);
    }
  }
}

/// What the owner typed in the line editor. Applied only when they tap
/// Pakai, so closing the sheet changes nothing.
class LineEdit {
  const LineEdit({
    required this.itemName,
    required this.quantity,
    required this.unit,
    required this.unitPrice,
    required this.lineTotal,
  });

  final String? itemName;
  final String? quantity;
  final String? unit;
  final int? unitPrice;
  final int? lineTotal;

  void applyTo(DraftLine line) {
    final formattedName = titleCaseWords(itemName);
    // Renaming or clearing an item detaches the old saved item id so Simpan
    // records the new name. Case alone is no rename: saved names may predate
    // Title Case, and the server matches names without case.
    if (formattedName?.toLowerCase() != line.itemName?.toLowerCase()) {
      line.itemId = null;
    }
    final isNegative = (line.lineTotal ?? 0) < 0;
    final signedQuantity = switch (quantity) {
      final q? when isNegative && !q.startsWith('-') => '-$q',
      _ => quantity,
    };
    final computed = multiplyQuantity(
      quantity: signedQuantity,
      unitPrice: unitPrice,
    );
    final signedComputed = computed == null
        ? null
        : isNegative
        ? -computed.abs()
        : computed.abs();
    line
      ..itemName = formattedName
      ..quantity = signedQuantity
      ..unit = unit
      ..unitPrice = unitPrice
      // A blank Total with a quantity and Harga satuan is their product, as
      // the server computes it on Simpan.
      ..lineTotal = lineTotal ?? signedComputed;
  }
}

/// Spec §7.3: tapping a line shows the rest of it. An empty field saves as
/// empty, flagged by the server, except an empty price, which keeps Simpan
/// off (F17).
class LineEditorSheet extends StatefulWidget {
  const LineEditorSheet({
    super.key,
    required this.line,
    this.direction,
    this.unitConversions = const [],
  });

  final DraftLine line;
  final Direction? direction;
  final List<UnitConversion> unitConversions;

  @override
  State<LineEditorSheet> createState() => _LineEditorSheetState();
}

class _LineEditorSheetState extends State<LineEditorSheet> {
  late final TextEditingController _nameController;
  late final TextEditingController _quantityController;
  late final TextEditingController _unitController;
  late final TextEditingController _unitPriceController;
  late final TextEditingController _lineTotalController;
  bool _isTotalOverridden = false;
  bool _isSyncingTotal = false;

  @override
  void initState() {
    super.initState();
    final line = widget.line;
    _nameController = TextEditingController(text: line.itemName ?? '');
    _quantityController = TextEditingController(text: line.quantity ?? '');
    _unitController = TextEditingController(text: line.unit ?? '');
    _unitPriceController = TextEditingController(
      text: _groupedOrEmpty(line.unitPrice),
    );
    _lineTotalController = TextEditingController(
      text: _groupedOrEmpty(line.lineTotal),
    );
    final initialComputed = multiplyQuantity(
      quantity: line.quantity,
      unitPrice: line.unitPrice,
    );
    _isTotalOverridden =
        line.lineTotal != null &&
        initialComputed != null &&
        line.lineTotal!.abs() != initialComputed.abs();
    _quantityController.addListener(_syncTotalFromInputs);
    _unitPriceController.addListener(_syncTotalFromInputs);
    _lineTotalController.addListener(_onTotalChanged);
  }

  int? get _computedTotal => multiplyQuantity(
    quantity: parseQuantityInput(_quantityController.text),
    unitPrice: parseRupiahInput(_unitPriceController.text),
  );

  void _syncTotalFromInputs() {
    if (_isTotalOverridden) {
      if (mounted) setState(() {});
      return;
    }
    final computed = _computedTotal;
    if (computed == null) {
      if (mounted) setState(() {});
      return;
    }
    final formatted = groupThousands(computed.abs());
    if (_lineTotalController.text == formatted) {
      if (mounted) setState(() {});
      return;
    }
    _isSyncingTotal = true;
    _lineTotalController.value = TextEditingValue(
      text: formatted,
      selection: TextSelection.collapsed(offset: formatted.length),
    );
    _isSyncingTotal = false;
    if (mounted) setState(() {});
  }

  void _onTotalChanged() {
    if (_isSyncingTotal) return;
    final typed = parseRupiahInput(_lineTotalController.text);
    final computed = _computedTotal;
    final nextOverridden =
        typed != null && computed != null && typed != computed.abs();
    if (nextOverridden != _isTotalOverridden) {
      setState(() => _isTotalOverridden = nextOverridden);
    } else if (mounted) {
      setState(() {});
    }
  }

  void _selectUnitChip(String unitName, {UnitConversion? conversion}) {
    if (unitName.trim().toLowerCase() == _unitController.text.trim().toLowerCase()) {
      return;
    }
    _unitController.text = unitName;
    final unitPrice = switch (widget.direction) {
      Direction.keluar => conversion?.buyPrice,
      _ => conversion?.sellPrice,
    };
    _isTotalOverridden = false;
    if (unitPrice != null) {
      final formatted = groupThousands(unitPrice);
      _unitPriceController.value = TextEditingValue(
        text: formatted,
        selection: TextSelection.collapsed(offset: formatted.length),
      );
    } else {
      _unitPriceController.clear();
      _lineTotalController.clear();
    }
    setState(() {});
  }

  /// A Retur line is negative, and the field shows only digits and dots,
  /// so the sign comes back from the line being edited.
  int? _withOriginalSign(int? typedTotal) {
    final isNegative = (widget.line.lineTotal ?? 0) < 0;
    return isNegative && typedTotal != null ? -typedTotal : typedTotal;
  }

  @override
  void dispose() {
    _quantityController.removeListener(_syncTotalFromInputs);
    _unitPriceController.removeListener(_syncTotalFromInputs);
    _lineTotalController.removeListener(_onTotalChanged);
    _nameController.dispose();
    _quantityController.dispose();
    _unitController.dispose();
    _unitPriceController.dispose();
    _lineTotalController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final keyboardInset = MediaQuery.viewInsetsOf(context).bottom;
    final safeBottom = MediaQuery.paddingOf(context).bottom;
    final computed = _computedTotal;
    final typedTotal = parseRupiahInput(_lineTotalController.text);
    final showStrikethrough =
        _isTotalOverridden &&
        computed != null &&
        typedTotal != null &&
        typedTotal != computed.abs();
    final activeUnit = _unitController.text.trim().toLowerCase();
    return SingleChildScrollView(
      padding: EdgeInsets.fromLTRB(
        MalasSpace.screen,
        MalasSpace.s12,
        MalasSpace.screen,
        MalasSpace.s20 + keyboardInset + safeBottom,
      ),
      child: Column(
        mainAxisSize: MainAxisSize.min,
        crossAxisAlignment: CrossAxisAlignment.stretch,
        children: [
          Center(
            child: Container(
              width: _handleWidth,
              height: _handleHeight,
              decoration: BoxDecoration(
                color: MalasColors.borderCard,
                borderRadius: BorderRadius.circular(MalasRadius.xs),
              ),
            ),
          ),
          const SizedBox(height: MalasSpace.s16),
          Text('Ubah baris', style: MalasText.titleSection),
          const SizedBox(height: MalasSpace.s16),
          TextField(
            controller: _nameController,
            decoration: const InputDecoration(labelText: 'Nama'),
          ),
          const SizedBox(height: MalasSpace.s12),
          Row(
            children: [
              Expanded(
                child: TextField(
                  controller: _quantityController,
                  keyboardType: const TextInputType.numberWithOptions(
                    decimal: true,
                  ),
                  decoration: const InputDecoration(labelText: 'Jumlah'),
                ),
              ),
              const SizedBox(width: MalasSpace.s12),
              Expanded(
                child: TextField(
                  controller: _unitController,
                  decoration: const InputDecoration(labelText: 'Satuan'),
                  onChanged: (_) => setState(() {}),
                ),
              ),
            ],
          ),
          if (widget.unitConversions.isNotEmpty) ...[
            const SizedBox(height: MalasSpace.s8),
            Builder(
              builder: (context) {
                final baseUnit =
                    (widget.unitConversions.first.baseUnit ?? 'pcs')
                        .trim()
                        .toLowerCase();
                final hasBaseConversion = widget.unitConversions.any(
                  (c) => c.unitName.trim().toLowerCase() == baseUnit,
                );
                return Wrap(
                  spacing: MalasSpace.s8,
                  runSpacing: MalasSpace.s8,
                  children: [
                    if (!hasBaseConversion)
                      SelectChip(
                        label: baseUnit,
                        isSelected: activeUnit == baseUnit || activeUnit.isEmpty,
                        onPressed: () => _selectUnitChip(baseUnit),
                      ),
                    for (final conversion in widget.unitConversions)
                      SelectChip(
                        label: conversion.unitName,
                        isSelected:
                            activeUnit == conversion.unitName.toLowerCase(),
                        onPressed: () => _selectUnitChip(
                          conversion.unitName,
                          conversion: conversion,
                        ),
                      ),
                  ],
                );
              },
            ),
          ],
          const SizedBox(height: MalasSpace.s12),
          TextField(
            controller: _unitPriceController,
            keyboardType: TextInputType.number,
            inputFormatters: [RupiahInputFormatter()],
            style: MalasText.moneyRow,
            decoration: const InputDecoration(labelText: 'Harga satuan'),
          ),
          const SizedBox(height: MalasSpace.s12),
          if (showStrikethrough)
            Padding(
              padding: const EdgeInsets.only(bottom: MalasSpace.s4),
              child: Row(
                children: [
                  Text(
                    formatRupiah(computed.abs()),
                    style: MalasText.bodySecondary.copyWith(
                      color: MalasColors.textMeta,
                      decoration: TextDecoration.lineThrough,
                    ),
                  ),
                ],
              ),
            ),
          TextField(
            controller: _lineTotalController,
            keyboardType: TextInputType.number,
            inputFormatters: [RupiahInputFormatter()],
            style: MalasText.moneyRow,
            decoration: const InputDecoration(labelText: 'Total'),
          ),
          const SizedBox(height: MalasSpace.s20),
          LipButton(
            label: 'Pakai',
            onPressed: () => Navigator.of(context).pop(
              LineEdit(
                itemName: _emptyToNull(_nameController.text),
                quantity: parseQuantityInput(_quantityController.text),
                unit: _emptyToNull(_unitController.text),
                unitPrice: parseRupiahInput(_unitPriceController.text),
                lineTotal: _withOriginalSign(
                  parseRupiahInput(_lineTotalController.text),
                ),
              ),
            ),
          ),
        ],
      ),
    );
  }
}

PriceKind _usualPriceKind(Direction direction) => switch (direction) {
  Direction.masuk => PriceKind.sell,
  Direction.keluar => PriceKind.buy,
};

MoneyText _draftMoney(Direction direction, int amount) {
  final effect = direction == Direction.masuk ? amount : -amount;
  return MoneyText(
    effect.abs(),
    sign: switch (effect) {
      0 => MoneySign.neutral,
      < 0 => MoneySign.keluar,
      _ => MoneySign.masuk,
    },
  );
}

(CategoryTone, IconData) _toneForDraftLine(
  Direction direction,
  DraftLine line,
) {
  final name = (line.itemName ?? '').toLowerCase();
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
  if (direction == Direction.masuk) {
    return (CategoryTone.penjualan, MalasIcons.storefrontFill);
  }
  return (CategoryTone.lainnya, MalasIcons.receiptFill);
}

String? _emptyToNull(String text) {
  final trimmed = text.trim();
  return trimmed.isEmpty ? null : trimmed;
}

/// "2 porsi", "0.5 kg", or null for a bare amount.
@visibleForTesting
String? describeQuantity(DraftLine line) {
  final quantity = line.quantity;
  if (quantity == null) return null;
  final unit = line.unit;
  return unit == null ? quantity : '$quantity $unit';
}

/// A typed rupiah amount, read as whole rupiah: "12.500", "12500" and
/// "Rp 12.500" are all 12500. Empty means no amount.
String _groupedOrEmpty(int? amount) =>
    amount == null ? '' : groupThousands(amount.abs());

int? parseRupiahInput(String text) {
  final digits = text.replaceAll(RegExp(r'[^0-9]'), '');
  if (digits.isEmpty || digits.length > maxRupiahDigits) return null;
  return int.tryParse(digits);
}

/// A typed quantity as the decimal string the API carries. A comma is the
/// Indonesian decimal mark, so "0,5" is "0.5". Anything outside the server's
/// decimal format is treated as empty, and the server flags the line.
String? parseQuantityInput(String text) {
  final normalised = text.trim().replaceAll(',', '.');
  if (normalised.isEmpty) return null;
  if (!_quantityPattern.hasMatch(normalised)) return null;
  return normalised;
}

final _quantityPattern = RegExp(r'^-?\d{1,6}(\.\d{1,3})?$');

/// A picked calendar date as `YYYY-MM-DD`.
String formatBusinessDate(DateTime date) {
  final month = date.month.toString().padLeft(2, '0');
  final day = date.day.toString().padLeft(2, '0');
  return '${date.year}-$month-$day';
}

const _formHeaderHeight = 216.0;
const _warningIconSize = 20.0;
const _handleWidth = 40.0;
const _handleHeight = 5.0;

/// 6.0 reads "6", 1.5 stays "1.5".
String _formatEquals(double equals) => equals == equals.roundToDouble()
    ? equals.toInt().toString()
    : equals.toString();
