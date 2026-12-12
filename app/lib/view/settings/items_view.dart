import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/store_repository.dart';
import '../../model/item.dart';
import '../bicara/bicara_view.dart';
import '../../viewmodel/items_view_model.dart';
import '../format.dart';
import '../theme/brand_header.dart';
import '../theme/icons.dart';
import '../theme/lip.dart';
import '../theme/parts.dart';
import '../theme/tokens.dart';

class ItemsView extends StatelessWidget {
  const ItemsView({super.key});

  static Route<void> route() {
    return MaterialPageRoute(
      builder: (context) => ChangeNotifierProvider(
        create: (context) =>
            ItemsViewModel(storeRepository: context.read<StoreRepository>())
              ..load(),
        child: const ItemsView(),
      ),
    );
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<ItemsViewModel>();
    return Scaffold(
      body: StatusBarBand(
        child: ListView(
          padding: EdgeInsets.zero,
          children: [
            BrandHeader(
              title: 'Barang & Jasa',
              height: _formHeaderHeight,
              actions: [
                IconButton(
                  tooltip: 'Tutup',
                  color: MalasColors.textOnBrand,
                  onPressed: () => Navigator.of(context).pop(),
                  icon: const Icon(MalasIcons.x),
                ),
              ],
            ),
            Padding(
              padding: EdgeInsets.fromLTRB(
                MalasSpace.screen,
                MalasSpace.s8,
                MalasSpace.screen,
                MalasSpace.s24 + MediaQuery.paddingOf(context).bottom,
              ),
              child: switch (viewModel) {
                ItemsViewModel(isLoading: true) => const _Skeleton(),
                ItemsViewModel(items: [], errorMessage: final message?) =>
                  Column(
                    crossAxisAlignment: CrossAxisAlignment.stretch,
                    children: [
                      Text(
                        message,
                        textAlign: TextAlign.center,
                        style: MalasText.body,
                      ),
                      const SizedBox(height: MalasSpace.s16),
                      LipButton(label: 'Coba lagi', onPressed: viewModel.load),
                    ],
                  ),
                _ => Column(
                  crossAxisAlignment: CrossAxisAlignment.stretch,
                  children: [
                    Row(
                      children: [
                        Expanded(
                          child: LipButton(
                            label: 'Tambah',
                            icon: MalasIcons.plus,
                            variant: LipVariant.secondary,
                            isSmall: true,
                            onPressed: () => _openItemSheet(context, null),
                          ),
                        ),
                        const SizedBox(width: MalasSpace.s8),
                        Expanded(
                          child: LipButton(
                            label: 'Bicara',
                            icon: MalasIcons.microphone,
                            variant: LipVariant.secondary,
                            isSmall: true,
                            onPressed: () => _addBySpeech(context),
                          ),
                        ),
                      ],
                    ),
                    const SizedBox(height: MalasSpace.s16),
                    const SectionHeader(title: 'Barang'),
                    if (viewModel.items.isNotEmpty)
                      RowsCard(
                        rows: [
                          for (final item in viewModel.items)
                            _ItemRow(
                              item: item,
                              conversions: viewModel.conversionsFor(item),
                              stock: viewModel.stockFor(item),
                              onEdit: () => _openItemSheet(context, item),
                            ),
                        ],
                      ),
                  ],
                ),
              },
            ),
          ],
        ),
      ),
    );
  }

  /// The owner says the item; the sheet opens filled in for them to check.
  Future<void> _addBySpeech(BuildContext context) async {
    final viewModel = context.read<ItemsViewModel>();
    final readResult = await Navigator.of(context)
        .push(BicaraView.route(hasOtherModes: false));
    if (readResult == null || !context.mounted) return;
    final prefill = viewModel.prefillFrom(readResult);
    if (prefill == null) {
      ScaffoldMessenger.of(context).showSnackBar(
        const SnackBar(content: Text('Nama barang tidak terdengar')),
      );
      return;
    }
    await _openItemSheet(context, prefill.savedItem, prefill: prefill);
  }

  /// §4.2: a sheet instead of a dialog.
  Future<void> _openItemSheet(
    BuildContext context,
    Item? item, {
    ItemPrefill? prefill,
  }) {
    final viewModel = context.read<ItemsViewModel>();
    viewModel.clearError();
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      useSafeArea: true,
      constraints: BoxConstraints(
        maxHeight: MediaQuery.sizeOf(context).height * 0.85,
      ),
      builder: (_) => ChangeNotifierProvider.value(
        value: viewModel,
        child: _ItemSheet(item: item, prefill: prefill),
      ),
    );
  }
}

class _ItemRow extends StatelessWidget {
  const _ItemRow({
    required this.item,
    required this.conversions,
    required this.stock,
    required this.onEdit,
  });

  final Item item;
  final List<UnitConversion> conversions;
  final StockRow? stock;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final baseUnit = item.unit ?? 'pcs';
    final parts = <String>[baseUnit];
    if (!item.trackStock) {
      parts.add('Jasa');
    } else if (stock != null) {
      final unit = stock!.baseUnit ?? baseUnit;
      parts.add('Stok ${_formatMultiplier(stock!.remaining)} $unit');
    }
    for (final conversion in conversions) {
      parts.add(
        '1 ${conversion.unitName} = ${_formatMultiplier(conversion.multiplier)} ${conversion.baseUnit ?? 'pcs'}',
      );
    }
    return EntryRow(
      title: item.name,
      meta: parts.join(' · '),
      tone: CategoryTone.penjualan,
      icon: MalasIcons.storefrontFill,
      money: switch (item.savedPrice) {
        final price? => MoneyText(price),
        null => Text('harga belum ada', style: MalasText.bodySecondary),
      },
      onTap: onEdit,
    );
  }
}

/// §4.3: skeleton blocks at row size instead of a spinner.
class _Skeleton extends StatelessWidget {
  const _Skeleton();

  @override
  Widget build(BuildContext context) {
    return Column(
      crossAxisAlignment: CrossAxisAlignment.stretch,
      children: [
        for (var index = 0; index < _skeletonRowCount; index++)
          const Padding(
            padding: EdgeInsets.only(bottom: MalasSpace.s12),
            child: SkeletonBlock(height: MalasSize.row, radius: MalasRadius.lg),
          ),
      ],
    );
  }
}

class _ItemSheet extends StatefulWidget {
  const _ItemSheet({required this.item, required this.prefill});

  final Item? item;
  final ItemPrefill? prefill;

  @override
  State<_ItemSheet> createState() => _ItemSheetState();
}

class _ItemSheetState extends State<_ItemSheet> {
  late final _nameController = TextEditingController(
    text: widget.item?.name ?? widget.prefill?.name ?? '',
  );
  late final _priceController = TextEditingController(
    text: switch (_hasConversion
        ? widget.item?.savedPrice
        : widget.prefill?.price ?? widget.item?.savedPrice) {
      final price? => groupThousands(price),
      null => '',
    },
  );
  late final _unitNameController = TextEditingController(
    text: widget.prefill?.conversion?.unit ?? '',
  );
  late final _unitMultiplierController = TextEditingController(
    text: switch (widget.prefill?.conversion) {
      final conversion? => _formatMultiplier(conversion.equals),
      null => '1',
    },
  );
  final _unitSellPriceController = TextEditingController();
  final _unitBuyPriceController = TextEditingController();
  late String? _unit =
      widget.item?.unit ??
      widget.prefill?.conversion?.baseUnit ??
      widget.prefill?.unit ??
      'pcs';
  late bool _trackStock = widget.item?.trackStock ?? true;
  Item? _createdItem;
  bool _isSaving = false;

  Item? get _activeItem => widget.item ?? _createdItem;

  /// A spoken pack size ("1 dos isi 6 botol"): the price heard is the pack's,
  /// not the base unit's, so it isn't put in Harga dasar.
  bool get _hasConversion => widget.prefill?.conversion != null;

  @override
  void dispose() {
    _nameController.dispose();
    _priceController.dispose();
    _unitNameController.dispose();
    _unitMultiplierController.dispose();
    _unitSellPriceController.dispose();
    _unitBuyPriceController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<ItemsViewModel>();
    final errorMessage = viewModel.errorMessage;
    final activeItem = _activeItem;
    final conversions = activeItem == null
        ? const <UnitConversion>[]
        : viewModel.conversionsFor(activeItem);
    final keyboardHeight = MediaQuery.viewInsetsOf(context).bottom;
    final unitOptions = [
      ...units,
      if (_unit != null && !units.contains(_unit)) _unit!,
    ];
    return SafeArea(
      child: SingleChildScrollView(
        padding: EdgeInsets.fromLTRB(
          MalasSpace.screen,
          MalasSpace.s12,
          MalasSpace.screen,
          MalasSpace.s20 + keyboardHeight,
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
            const SizedBox(height: MalasSpace.s20),
            Text(
              activeItem == null ? 'Tambah barang' : 'Ubah barang',
              style: MalasText.titleScreen,
            ),
            const SizedBox(height: MalasSpace.s16),
            TextField(
              controller: _nameController,
              textCapitalization: TextCapitalization.words,
              decoration: const InputDecoration(labelText: 'Nama'),
            ),
            const SizedBox(height: MalasSpace.s16),
            DropdownButtonFormField<String?>(
              initialValue: _unit,
              decoration: const InputDecoration(labelText: 'Satuan dasar'),
              icon: const Icon(MalasIcons.caretDown, size: 20),
              onChanged: (unit) => setState(() => _unit = unit),
              items: [
                const DropdownMenuItem(value: null, child: Text('-')),
                for (final unit in unitOptions)
                  DropdownMenuItem(value: unit, child: Text(unit)),
              ],
            ),
            const SizedBox(height: MalasSpace.s16),
            TextField(
              controller: _priceController,
              keyboardType: TextInputType.number,
              inputFormatters: [RupiahInputFormatter()],
              style: MalasText.moneyRow,
              decoration: const InputDecoration(
                labelText: 'Harga dasar',
                prefixText: 'Rp ',
              ),
            ),
            const SizedBox(height: MalasSpace.s12),
            Row(
              children: [
                Expanded(child: Text('Hitung stok', style: MalasText.body)),
                Switch(
                  value: _trackStock,
                  onChanged: _isSaving
                      ? null
                      : (value) => setState(() => _trackStock = value),
                ),
              ],
            ),
            const SizedBox(height: MalasSpace.s20),
            Text('Satuan & harga', style: MalasText.titleSection),
            const SizedBox(height: MalasSpace.s8),
            for (final conversion in conversions)
              Padding(
                padding: const EdgeInsets.only(bottom: MalasSpace.s8),
                child: Row(
                  children: [
                    Expanded(
                      child: InkWell(
                        onTap: _isSaving
                            ? null
                            : () => _editConversion(conversion),
                        borderRadius: BorderRadius.circular(MalasRadius.sm),
                        child: Padding(
                          padding: const EdgeInsets.symmetric(vertical: 4),
                          child: Column(
                            crossAxisAlignment: CrossAxisAlignment.start,
                            children: [
                              Text(
                                '1 ${conversion.unitName} = ${_formatMultiplier(conversion.multiplier)} ${conversion.baseUnit ?? 'pcs'}',
                                style: MalasText.bodyStrong,
                              ),
                              if (_priceSummary(conversion) case final summary?)
                                Text(summary, style: MalasText.bodySecondary),
                            ],
                          ),
                        ),
                      ),
                    ),
                    IconButton(
                      tooltip: 'Ubah satuan',
                      color: MalasColors.textMeta,
                      onPressed: _isSaving
                          ? null
                          : () => _editConversion(conversion),
                      icon: const Icon(Icons.edit_outlined, size: 20),
                    ),
                    IconButton(
                      tooltip: 'Hapus satuan',
                      color: MalasColors.textError,
                      onPressed: _isSaving
                          ? null
                          : () => viewModel.deleteUnitConversion(conversion.id),
                      icon: const Icon(MalasIcons.trash, size: 20),
                    ),
                  ],
                ),
              ),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _unitNameController,
                    decoration: const InputDecoration(labelText: 'Satuan'),
                  ),
                ),
                const SizedBox(width: MalasSpace.s8),
                Expanded(
                  child: TextField(
                    controller: _unitMultiplierController,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: InputDecoration(
                      labelText: 'Isi (${_unit ?? 'pcs'})',
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: MalasSpace.s8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _unitSellPriceController,
                    keyboardType: TextInputType.number,
                    inputFormatters: [RupiahInputFormatter()],
                    style: MalasText.moneyRow,
                    decoration: const InputDecoration(
                      labelText: 'Harga jual',
                      prefixText: 'Rp ',
                    ),
                  ),
                ),
                const SizedBox(width: MalasSpace.s8),
                Expanded(
                  child: TextField(
                    controller: _unitBuyPriceController,
                    keyboardType: TextInputType.number,
                    inputFormatters: [RupiahInputFormatter()],
                    style: MalasText.moneyRow,
                    decoration: const InputDecoration(
                      labelText: 'Harga beli',
                      prefixText: 'Rp ',
                    ),
                  ),
                ),
              ],
            ),
            const SizedBox(height: MalasSpace.s8),
            LipButton(
              label: 'Tambah satuan',
              variant: LipVariant.secondary,
              isSmall: true,
              onPressed: _isSaving ? null : _addUnit,
            ),
            if (errorMessage != null) ...[
              const SizedBox(height: MalasSpace.s12),
              Text(
                errorMessage,
                style: MalasText.bodySecondary.copyWith(
                  color: MalasColors.textError,
                ),
              ),
            ],
            const SizedBox(height: MalasSpace.s24),
            LipButton(label: 'Simpan', onPressed: _isSaving ? null : _save),
            if (activeItem != null) ...[
              const SizedBox(height: MalasSpace.s8),
              TextButton(
                onPressed: _isSaving ? null : _delete,
                style: TextButton.styleFrom(
                  foregroundColor: MalasColors.textError,
                ),
                child: const Text('Hapus barang'),
              ),
            ],
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Batal'),
            ),
          ],
        ),
      ),
    );
  }

  void _editConversion(UnitConversion conversion) {
    setState(() {
      _unitNameController.text = conversion.unitName;
      _unitMultiplierController.text = _formatMultiplier(conversion.multiplier);
      _unitSellPriceController.text = switch (conversion.sellPrice) {
        final price? => groupThousands(price),
        null => '',
      };
      _unitBuyPriceController.text = switch (conversion.buyPrice) {
        final price? => groupThousands(price),
        null => '',
      };
    });
  }

  Future<void> _addUnit() async {
    final viewModel = context.read<ItemsViewModel>();
    setState(() => _isSaving = true);
    var targetItem = _activeItem;
    if (targetItem == null) {
      targetItem = await viewModel.createItem(
        name: _nameController.text,
        unit: _unit,
        priceText: _priceController.text,
        trackStock: _trackStock,
      );
      if (!mounted) return;
      if (targetItem == null) {
        setState(() => _isSaving = false);
        return;
      }
      _createdItem = targetItem;
    }
    final isAdded = await viewModel.saveUnitConversion(
      itemName: _nameController.text.trim().isEmpty
          ? targetItem.name
          : _nameController.text.trim(),
      unitName: _unitNameController.text,
      multiplierText: _unitMultiplierController.text,
      sellPriceText: _unitSellPriceController.text,
      buyPriceText: _unitBuyPriceController.text,
      baseUnit: _unit ?? 'pcs',
    );
    if (!mounted) return;
    if (isAdded) {
      _unitNameController.clear();
      _unitMultiplierController.text = '1';
      _unitSellPriceController.clear();
      _unitBuyPriceController.clear();
    }
    setState(() => _isSaving = false);
  }

  Future<void> _save() async {
    final viewModel = context.read<ItemsViewModel>();
    setState(() => _isSaving = true);
    final activeItem = _activeItem;
    Item? savedItem;
    final bool isSaved;
    if (activeItem == null) {
      savedItem = await viewModel.createItem(
        name: _nameController.text,
        unit: _unit,
        priceText: _priceController.text,
        trackStock: _trackStock,
      );
      if (savedItem != null) {
        _createdItem = savedItem;
      }
      isSaved = savedItem != null;
    } else {
      isSaved = await viewModel.saveItem(
        item: activeItem,
        name: _nameController.text,
        unit: _unit,
        priceText: _priceController.text,
        trackStock: _trackStock,
      );
      savedItem = activeItem;
    }
    if (!mounted) return;
    if (!isSaved) {
      setState(() => _isSaving = false);
      return;
    }
    if (_unitNameController.text.trim().isNotEmpty && savedItem != null) {
      final unitSaved = await viewModel.saveUnitConversion(
        itemName: _nameController.text.trim().isEmpty
            ? savedItem.name
            : _nameController.text.trim(),
        unitName: _unitNameController.text,
        multiplierText: _unitMultiplierController.text,
        sellPriceText: _unitSellPriceController.text,
        buyPriceText: _unitBuyPriceController.text,
        baseUnit: _unit ?? 'pcs',
      );
      if (!mounted) return;
      if (!unitSaved) {
        setState(() => _isSaving = false);
        return;
      }
    }
    Navigator.of(context).pop();
  }

  Future<void> _delete() async {
    final activeItem = _activeItem;
    if (activeItem == null || !await _confirmDelete(activeItem)) return;
    if (!mounted) return;
    setState(() => _isSaving = true);
    final isDeleted = await context.read<ItemsViewModel>().deleteItem(
      activeItem,
    );
    if (!mounted) return;
    if (isDeleted) {
      Navigator.of(context).pop();
    } else {
      setState(() => _isSaving = false);
    }
  }

  /// An entry only links to its item, so its name goes with the item.
  Future<bool> _confirmDelete(Item item) async {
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
              Text('Hapus ${item.name}?', style: MalasText.titleScreen),
              const SizedBox(height: MalasSpace.s8),
              Text(
                'Nama "${item.name}" juga hilang dari catatan lama.',
                style: MalasText.body,
              ),
              const SizedBox(height: MalasSpace.s24),
              LipButton(
                label: 'Hapus',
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

String? _priceSummary(UnitConversion conversion) {
  final parts = <String>[
    if (conversion.sellPrice case final sell?) 'Jual ${formatRupiah(sell)}',
    if (conversion.buyPrice case final buy?) 'Beli ${formatRupiah(buy)}',
  ];
  return parts.isEmpty ? null : parts.join(' · ');
}

String _formatMultiplier(double value) {
  return value == value.roundToDouble()
      ? value.toInt().toString()
      : value.toString();
}

const _formHeaderHeight = 150.0;
const _skeletonRowCount = 3;

/// §4.2 sheet handle.
const _handleWidth = 40.0;
const _handleHeight = 5.0;
