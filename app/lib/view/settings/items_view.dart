import 'package:flutter/material.dart';
import 'package:provider/provider.dart';

import '../../data/store_repository.dart';
import '../../model/item.dart';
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
      body: ListView(
        padding: EdgeInsets.zero,
        children: [
          BrandHeader(
            title: 'Barang dan satuan',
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
            padding: const EdgeInsets.fromLTRB(
              MalasSpace.screen,
              MalasSpace.s8,
              MalasSpace.screen,
              MalasSpace.s24,
            ),
            child: switch (viewModel) {
              ItemsViewModel(isLoading: true) => const _Skeleton(),
              ItemsViewModel(items: [], errorMessage: final message?) => Column(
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
                  const SectionHeader(title: 'Barang'),
                  if (viewModel.items.isNotEmpty)
                    RowsCard(
                      rows: [
                        for (final item in viewModel.items)
                          _ItemRow(
                            item: item,
                            conversions: viewModel.conversionsFor(item),
                            onEdit: () => _edit(context, item),
                          ),
                      ],
                    ),
                ],
              ),
            },
          ),
        ],
      ),
    );
  }

  /// §4.2: a sheet instead of a dialog.
  Future<void> _edit(BuildContext context, Item item) {
    final viewModel = context.read<ItemsViewModel>();
    viewModel.clearError();
    return showModalBottomSheet<void>(
      context: context,
      isScrollControlled: true,
      builder: (_) => ChangeNotifierProvider.value(
        value: viewModel,
        child: _ItemSheet(item: item),
      ),
    );
  }
}

class _ItemRow extends StatelessWidget {
  const _ItemRow({
    required this.item,
    required this.conversions,
    required this.onEdit,
  });

  final Item item;
  final List<UnitConversion> conversions;
  final VoidCallback onEdit;

  @override
  Widget build(BuildContext context) {
    final baseUnit = item.unit ?? 'pcs';
    final bundleSummary = [
      for (final conversion in conversions)
        '1 ${conversion.unitName} = ${_formatMultiplier(conversion.multiplier)} ${conversion.baseUnit ?? 'pcs'}',
    ].join(' · ');
    final meta = bundleSummary.isEmpty
        ? baseUnit
        : '$baseUnit · $bundleSummary';
    return EntryRow(
      title: item.name,
      meta: meta,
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
            child: SkeletonBlock(
              height: MalasSize.row,
              radius: MalasRadius.lg,
            ),
          ),
      ],
    );
  }
}

class _ItemSheet extends StatefulWidget {
  const _ItemSheet({required this.item});

  final Item item;

  @override
  State<_ItemSheet> createState() => _ItemSheetState();
}

class _ItemSheetState extends State<_ItemSheet> {
  late final _nameController = TextEditingController(text: widget.item.name);
  late final _priceController = TextEditingController(
    text: widget.item.savedPrice?.toString() ?? '',
  );
  final _bundleNameController = TextEditingController();
  final _bundleMultiplierController = TextEditingController();
  final _bundlePriceController = TextEditingController();
  late String? _unit = widget.item.unit ?? 'pcs';
  bool _isSaving = false;

  @override
  void dispose() {
    _nameController.dispose();
    _priceController.dispose();
    _bundleNameController.dispose();
    _bundleMultiplierController.dispose();
    _bundlePriceController.dispose();
    super.dispose();
  }

  @override
  Widget build(BuildContext context) {
    final viewModel = context.watch<ItemsViewModel>();
    final errorMessage = viewModel.errorMessage;
    final conversions = viewModel.conversionsFor(widget.item);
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
            Text('Ubah barang', style: MalasText.titleScreen),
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
                labelText: 'Harga satuan',
                prefixText: 'Rp ',
              ),
            ),
            const SizedBox(height: MalasSpace.s20),
            Text('Satuan bundel', style: MalasText.titleSection),
            const SizedBox(height: MalasSpace.s8),
            for (final conversion in conversions)
              Padding(
                padding: const EdgeInsets.only(bottom: MalasSpace.s8),
                child: Row(
                  children: [
                    Expanded(
                      child: Text(
                        _describeConversion(conversion),
                        style: MalasText.bodyStrong,
                      ),
                    ),
                    IconButton(
                      tooltip: 'Hapus bundel',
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
                    controller: _bundleNameController,
                    decoration: const InputDecoration(labelText: 'Bundel'),
                  ),
                ),
                const SizedBox(width: MalasSpace.s8),
                Expanded(
                  child: TextField(
                    controller: _bundleMultiplierController,
                    keyboardType: const TextInputType.numberWithOptions(
                      decimal: true,
                    ),
                    decoration: const InputDecoration(labelText: 'Isi (pcs)'),
                  ),
                ),
              ],
            ),
            const SizedBox(height: MalasSpace.s8),
            Row(
              children: [
                Expanded(
                  child: TextField(
                    controller: _bundlePriceController,
                    keyboardType: TextInputType.number,
                    inputFormatters: [RupiahInputFormatter()],
                    style: MalasText.moneyRow,
                    decoration: const InputDecoration(
                      labelText: 'Harga bundel',
                      prefixText: 'Rp ',
                    ),
                  ),
                ),
                const SizedBox(width: MalasSpace.s8),
                LipButton(
                  label: 'Tambah',
                  variant: LipVariant.secondary,
                  isSmall: true,
                  onPressed: _isSaving ? null : _addBundle,
                ),
              ],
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
            const SizedBox(height: MalasSpace.s8),
            TextButton(
              onPressed: _isSaving ? null : _delete,
              style: TextButton.styleFrom(
                foregroundColor: MalasColors.textError,
              ),
              child: const Text('Hapus barang'),
            ),
            TextButton(
              onPressed: () => Navigator.of(context).pop(),
              child: const Text('Batal'),
            ),
          ],
        ),
      ),
    );
  }

  Future<void> _addBundle() async {
    setState(() => _isSaving = true);
    final isAdded = await context.read<ItemsViewModel>().saveUnitConversion(
      itemName: _nameController.text.trim().isEmpty
          ? widget.item.name
          : _nameController.text.trim(),
      unitName: _bundleNameController.text,
      multiplierText: _bundleMultiplierController.text,
      priceText: _bundlePriceController.text,
    );
    if (!mounted) return;
    if (isAdded) {
      _bundleNameController.clear();
      _bundleMultiplierController.clear();
      _bundlePriceController.clear();
    }
    setState(() => _isSaving = false);
  }

  Future<void> _save() async {
    setState(() => _isSaving = true);
    final isSaved = await context.read<ItemsViewModel>().saveItem(
      item: widget.item,
      name: _nameController.text,
      unit: _unit,
      priceText: _priceController.text,
    );
    if (!mounted) return;
    if (isSaved) {
      Navigator.of(context).pop();
    } else {
      setState(() => _isSaving = false);
    }
  }

  Future<void> _delete() async {
    setState(() => _isSaving = true);
    final isDeleted = await context.read<ItemsViewModel>().deleteItem(
      widget.item,
    );
    if (!mounted) return;
    if (isDeleted) {
      Navigator.of(context).pop();
    } else {
      setState(() => _isSaving = false);
    }
  }
}

String _describeConversion(UnitConversion conversion) {
  final base = conversion.baseUnit ?? 'pcs';
  final count = _formatMultiplier(conversion.multiplier);
  final price = conversion.savedPrice;
  if (price == null) return '1 ${conversion.unitName} = $count $base';
  return '1 ${conversion.unitName} = $count $base · ${formatRupiah(price)}';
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
