import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/api_client.dart';
import '../../data/draft_repository.dart';
import '../../data/store_repository.dart';
import '../../data/unsent_drafts_store.dart';
import '../../model/account.dart';
import '../../model/draft.dart';
import '../../model/item.dart';
import '../../model/transaction.dart';
import '../../viewmodel/ketik_view_model.dart';
import '../../viewmodel/session_view_model.dart';
import '../draft/draft_view.dart';
import '../format.dart';
import '../theme/brand_header.dart';
import '../theme/icons.dart';
import '../theme/lip.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';

/// Opens Ketik. A saved amount shows the Tersimpan toast (#734) on the
/// caller's screen, and [onChanged] runs after the save.
Future<void> openKetik(
  BuildContext context, {
  required String businessToday,
  required VoidCallback onChanged,
}) async {
  final isSaved = await Navigator.of(context).push<bool>(
    MaterialPageRoute(
      builder: (_) => ChangeNotifierProvider(
        create: (routeContext) => KetikViewModel(
          storeRepository: routeContext.read<StoreRepository>(),
          draftRepository: routeContext.read<DraftRepository>(),
          businessToday: businessToday,
          unsentDraftsStore: routeContext.read<UnsentDraftsStore>(),
        )..loadCategories(),
        child: Consumer<KetikViewModel>(
          builder: (_, viewModel, child) => AskBeforeDiscard(
            isLost: viewModel.isLostOnClosing,
            child: child!,
          ),
          child: const KetikView(),
        ),
      ),
    ),
  );
  if (isSaved != true || !context.mounted) return;
  onChanged();
  showTersimpanToast(context);
}

class KetikView extends StatelessWidget {
  const KetikView({super.key});

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<KetikViewModel>();
    final errorMessage = viewModel.errorMessage;
    final isLoadingCategories =
        viewModel.isLoading && viewModel.categoriesForDirection.isEmpty;
    final isSaving =
        viewModel.isLoading && viewModel.categoriesForDirection.isNotEmpty;
    final isMasuk = viewModel.direction == Direction.masuk;
    final amountColor = isMasuk
        ? MalasColors.textMasuk
        : MalasColors.textPrimary;
    const underline = UnderlineInputBorder(
      borderSide: BorderSide(
        color: MalasColors.bgBrand,
        width: MalasSize.cardStroke,
      ),
    );
    return Scaffold(
      body: StatusBarBand(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            // §5.4: a form keeps only the header hills; the action hides the
            // coins.
            BrandHeader(
              title: 'Ketik',
              height: _formHeaderHeight,
              actions: [
                IconButton(
                  tooltip: 'Tutup',
                  color: MalasColors.textOnBrand,
                  onPressed: () => Navigator.of(context).maybePop(),
                  icon: const Icon(MalasIcons.x),
                ),
              ],
            ),
            Padding(
              padding: const EdgeInsets.fromLTRB(
                MalasSpace.screen,
                MalasSpace.s8,
                MalasSpace.screen,
                MalasSpace.s24,
              ),
              child: Column(
                crossAxisAlignment: CrossAxisAlignment.stretch,
                children: [
                  SegmentedSelector(
                    labels: const ['Masuk', 'Keluar'],
                    selectedIndex: isMasuk ? 0 : 1,
                    onSelected: (index) => viewModel.selectDirection(
                      index == 0 ? Direction.masuk : Direction.keluar,
                    ),
                  ),
                  const SizedBox(height: MalasSpace.s24),
                  Text('Barang', style: MalasText.bodySecondary),
                  const SizedBox(height: MalasSpace.s8),
                  if (viewModel.hasLines) ...[
                    RowsCard(
                      rows: [
                        for (final (index, line) in viewModel.lines.indexed)
                          DraftLineEntry(
                            direction: viewModel.direction,
                            line: line,
                            onRemove: () => viewModel.removeLine(index),
                            onEdited: (edit) => viewModel.editLine(
                              lineIndex: index,
                              edit: edit.applyTo,
                            ),
                          ),
                      ],
                    ),
                    const SizedBox(height: MalasSpace.s8),
                  ],
                  Align(
                    alignment: Alignment.centerLeft,
                    child: TextButton.icon(
                      onPressed: () => _addItem(context, viewModel),
                      icon: const Icon(MalasIcons.plus, size: 20),
                      label: const Text('Tambah barang'),
                    ),
                  ),
                  if (viewModel.hasLines) ...[
                    const SizedBox(height: MalasSpace.s16),
                    Row(
                      children: [
                        Expanded(
                          child: Text('Total', style: MalasText.bodySecondary),
                        ),
                        Text(
                          formatRupiah(viewModel.total),
                          style: MalasText.moneyRow.copyWith(
                            color: amountColor,
                          ),
                        ),
                      ],
                    ),
                  ] else ...[
                    const SizedBox(height: MalasSpace.s24),
                    Text('Jumlah', style: MalasText.bodySecondary),
                    const SizedBox(height: MalasSpace.s8),
                    TextField(
                      autofocus: true,
                      keyboardType: TextInputType.number,
                      inputFormatters: [RupiahInputFormatter()],
                      style: MalasText.moneyHero.copyWith(color: amountColor),
                      decoration: InputDecoration(
                        filled: false,
                        hintText: '0',
                        hintStyle: MalasText.moneyHero.copyWith(
                          color: MalasColors.textDisabled,
                        ),
                        prefixText: isMasuk ? '+Rp ' : '−Rp ',
                        prefixStyle: MalasText.rpHero.copyWith(
                          color: amountColor,
                        ),
                        contentPadding: const EdgeInsets.only(
                          bottom: MalasSpace.s8,
                        ),
                        border: underline,
                        enabledBorder: underline,
                        focusedBorder: underline,
                      ),
                      onChanged: (text) =>
                          viewModel.setAmount(parseRupiahInput(text)),
                    ),
                  ],
                  if (isLoadingCategories ||
                      viewModel.categoriesForDirection.isNotEmpty) ...[
                    const SizedBox(height: MalasSpace.s24),
                    Text('Kategori', style: MalasText.bodySecondary),
                    const SizedBox(height: MalasSpace.s12),
                    Wrap(
                      spacing: MalasSpace.s8,
                      runSpacing: MalasSpace.s8,
                      children: [
                        if (isLoadingCategories)
                          for (final width in _categorySkeletonWidths)
                            SkeletonBlock(
                              width: width,
                              height: MalasSize.touch,
                              radius: MalasRadius.chip,
                            )
                        else
                          for (final category
                              in viewModel.categoriesForDirection)
                            SelectChip(
                              label: category.name,
                              isSelected: category.id == viewModel.categoryId,
                              onPressed: () =>
                                  viewModel.selectCategory(category.id),
                            ),
                      ],
                    ),
                  ],
                  const SizedBox(height: MalasSpace.s24),
                  Text('Pembayaran', style: MalasText.bodySecondary),
                  const SizedBox(height: MalasSpace.s12),
                  _PaymentMethodChips(viewModel: viewModel),
                  const SizedBox(height: MalasSpace.s24),
                  TextField(
                    textCapitalization: TextCapitalization.words,
                    decoration: const InputDecoration(labelText: 'Nama'),
                    onChanged: viewModel.setPersonName,
                  ),
                  const SizedBox(height: MalasSpace.s24),
                  Text('Tanggal', style: MalasText.bodySecondary),
                  const SizedBox(height: MalasSpace.s12),
                  _KetikDateChips(viewModel: viewModel),
                ],
              ),
            ),
          ],
        ),
      ),
      bottomNavigationBar: DecoratedBox(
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
              MalasSpace.s16,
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
                LipButton(
                  label: isSaving
                      ? 'Menyimpan…'
                      : (errorMessage == null ? 'Simpan' : 'Coba lagi'),
                  isLoading: isSaving,
                  onPressed: _buttonAction(context, viewModel),
                ),
              ],
            ),
          ),
        ),
      ),
    );
  }

  VoidCallback? _buttonAction(BuildContext context, KetikViewModel viewModel) {
    if (viewModel.isLoading) return null;
    if (viewModel.isMissingCategories) return viewModel.loadCategories;
    if (!viewModel.canSave) return null;
    return () => _simpan(context, viewModel);
  }

  /// A line without a price opens Ubah baris at once, since Simpan waits
  /// for it.
  Future<void> _addItem(BuildContext context, KetikViewModel viewModel) async {
    final picked = await showModalBottomSheet<_PickedItem>(
      context: context,
      isScrollControlled: true,
      clipBehavior: Clip.antiAlias,
      builder: (_) => _ItemPickerSheet(items: viewModel.itemsForDirection),
    );
    if (picked == null) return;
    switch (picked) {
      case _SavedItem(:final item):
        viewModel.addSavedItem(item);
      case _NewItem(:final name):
        viewModel.addNewItem(name);
    }
    final lastIndex = viewModel.lines.length - 1;
    final line = viewModel.lines[lastIndex];
    if (line.lineTotal != null || !context.mounted) return;
    final edited = await showLineEditor(
      context,
      line,
      direction: viewModel.direction,
    );
    if (edited == null) return;
    viewModel.editLine(lineIndex: lastIndex, edit: edited.applyTo);
  }

  Future<void> _simpan(BuildContext context, KetikViewModel viewModel) async {
    await viewModel.simpan();
    if (viewModel.isSaved && context.mounted) {
      Navigator.of(context).pop(true);
    }
  }
}

const _formHeaderHeight = 150.0;

class _PaymentMethodChips extends StatefulWidget {
  const _PaymentMethodChips({required this.viewModel});

  final KetikViewModel viewModel;

  @override
  State<_PaymentMethodChips> createState() => _PaymentMethodChipsState();
}

class _PaymentMethodChipsState extends State<_PaymentMethodChips> {
  final List<String> _extraMethods = [];

  List<String> _methods(BuildContext context) {
    final storeMethods =
        context.watch<SessionViewModel?>()?.account?.store.paymentMethods ??
        Store.defaultPaymentMethods;
    final result = [...storeMethods];
    for (final extra in _extraMethods) {
      if (!result.any((m) => m.toLowerCase() == extra.toLowerCase())) {
        result.add(extra);
      }
    }
    return result;
  }

  Future<void> _addMethod(BuildContext context) async {
    final controller = TextEditingController();
    final added = await showDialog<String>(
      context: context,
      builder: (dialogContext) => AlertDialog(
        title: const Text('Tambah pembayaran'),
        content: TextField(
          controller: controller,
          autofocus: true,
          maxLength: 30,
          textCapitalization: TextCapitalization.words,
          decoration: const InputDecoration(labelText: 'Nama metode'),
          onSubmitted: (value) => Navigator.of(dialogContext).pop(value.trim()),
        ),
        actions: [
          TextButton(
            onPressed: () => Navigator.of(dialogContext).pop(),
            child: const Text('Batal'),
          ),
          TextButton(
            onPressed: () =>
                Navigator.of(dialogContext).pop(controller.text.trim()),
            child: const Text('Tambah'),
          ),
        ],
      ),
    );
    controller.dispose();
    if (added == null || added.isEmpty || !context.mounted) return;
    final current = _methods(context);
    final updated = [
      ...current,
      if (!current.any((m) => m.toLowerCase() == added.toLowerCase())) added,
    ];
    setState(() => _extraMethods.add(added));
    widget.viewModel.selectPaymentLabel(added);
    final session = context.read<SessionViewModel?>();
    final account = session?.account;
    if (account == null) return;
    try {
      final store = await context.read<StoreRepository>().savePaymentMethods(
        storeId: account.store.id,
        paymentMethods: updated,
      );
      await session!.enter(Account(user: account.user, store: store));
    } on ApiException {
      // Keep local selection even if offline.
    }
  }

  @override
  Widget build(BuildContext context) {
    final methods = _methods(context);
    final selected = widget.viewModel.paymentLabel;
    return Wrap(
      spacing: MalasSpace.s8,
      runSpacing: MalasSpace.s8,
      children: [
        for (final method in methods)
          SelectChip(
            label: method,
            isSelected:
                selected != null &&
                (selected.toLowerCase() == method.toLowerCase() ||
                    (selected.toLowerCase() == 'cash' &&
                        method.toLowerCase() == 'tunai')),
            onPressed: () => widget.viewModel.selectPaymentLabel(method),
          ),
        SelectChip(
          label: 'Belum bayar',
          isSelected: selected == null,
          onPressed: () => widget.viewModel.selectPaymentLabel(null),
        ),
        SelectChip(
          label: '+ Tambah',
          isSelected: false,
          onPressed: () => _addMethod(context),
        ),
      ],
    );
  }
}
const _categorySkeletonWidths = [96.0, 120.0, 88.0, 132.0, 104.0];

class _KetikDateChips extends StatelessWidget {
  const _KetikDateChips({required this.viewModel});

  final KetikViewModel viewModel;

  @override
  Widget build(BuildContext context) {
    final yesterday = viewModel.businessYesterday;
    final businessDate = viewModel.businessDate;
    final isPicked = businessDate != null && businessDate != yesterday;
    return Wrap(
      spacing: MalasSpace.s8,
      runSpacing: MalasSpace.s8,
      children: [
        SelectChip(
          label: 'Hari ini',
          isSelected: businessDate == null,
          onPressed: () => viewModel.selectDate(null),
        ),
        SelectChip(
          label: 'Kemarin',
          isSelected: businessDate == yesterday,
          onPressed: () => viewModel.selectDate(yesterday),
        ),
        SelectChip(
          label: isPicked ? formatEntryDate(businessDate) : 'Pilih tanggal',
          isSelected: isPicked,
          onPressed: () => _pickDate(context),
        ),
      ],
    );
  }

  Future<void> _pickDate(BuildContext context) async {
    final today = DateTime.parse(viewModel.businessToday);
    final picked = await showDatePicker(
      context: context,
      initialDate: today,
      firstDate: today.subtract(const Duration(days: 365)),
      // A future date is rejected by the server, so it can't be picked.
      lastDate: today,
    );
    if (picked == null) return;
    viewModel.selectDate(formatBusinessDate(picked));
  }
}

sealed class _PickedItem {
  const _PickedItem();
}

class _SavedItem extends _PickedItem {
  const _SavedItem(this.item);

  final Item item;
}

class _NewItem extends _PickedItem {
  const _NewItem(this.name);

  final String name;
}

/// The store's saved items for this direction, searched by name, or the
/// typed name as a new item.
class _ItemPickerSheet extends StatefulWidget {
  const _ItemPickerSheet({required this.items});

  final List<Item> items;

  @override
  State<_ItemPickerSheet> createState() => _ItemPickerSheetState();
}

class _ItemPickerSheetState extends State<_ItemPickerSheet> {
  String _query = '';

  @override
  Widget build(BuildContext context) {
    final query = _query.trim().toLowerCase();
    final matches = [
      for (final item in widget.items)
        if (item.name.toLowerCase().contains(query)) item,
    ];
    final newName = titleCaseWords(_query);
    final isNewName =
        newName != null &&
        !widget.items.any((item) => item.name.toLowerCase() == query);
    return Padding(
      padding: EdgeInsets.only(bottom: MediaQuery.viewInsetsOf(context).bottom),
      child: SafeArea(
        child: ConstrainedBox(
          constraints: BoxConstraints(
            maxHeight: MediaQuery.sizeOf(context).height * 0.7,
          ),
          child: Column(
            mainAxisSize: MainAxisSize.min,
            crossAxisAlignment: CrossAxisAlignment.stretch,
            children: [
              Padding(
                padding: const EdgeInsets.fromLTRB(
                  MalasSpace.screen,
                  MalasSpace.s24,
                  MalasSpace.screen,
                  MalasSpace.s8,
                ),
                child: TextField(
                  autofocus: true,
                  textCapitalization: TextCapitalization.words,
                  decoration: const InputDecoration(
                    labelText: 'Nama barang',
                    prefixIcon: Icon(MalasIcons.magnifyingGlass),
                  ),
                  onChanged: (text) => setState(() => _query = text),
                ),
              ),
              Flexible(
                child: ListView(
                  shrinkWrap: true,
                  children: [
                    if (isNewName)
                      ListTile(
                        leading: const Icon(MalasIcons.plus),
                        title: Text('Tambah "$newName"'),
                        onTap: () =>
                            Navigator.of(context).pop(_NewItem(newName)),
                      ),
                    for (final item in matches)
                      ListTile(
                        title: Text(item.name),
                        trailing: Text(
                          item.savedPrice == null
                              ? '—'
                              : formatRupiah(item.savedPrice!),
                          style: MalasText.bodySecondary,
                        ),
                        onTap: () =>
                            Navigator.of(context).pop(_SavedItem(item)),
                      ),
                  ],
                ),
              ),
            ],
          ),
        ),
      ),
    );
  }
}
