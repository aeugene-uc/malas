import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/model/item.dart';
import 'package:malas/model/transaction.dart';
import 'package:malas/view/draft/draft_view.dart';
import 'package:malas/view/theme/parts.dart';

void main() {
  DraftLine savedNasiGoreng() => DraftLine(
    itemId: 'item-1',
    itemName: 'nasi goreng',
    categoryId: 'cat-1',
    quantity: '1',
    unit: null,
    unitPrice: null,
    lineTotal: null,
  );

  LineEdit edit(String itemName) => LineEdit(
    itemName: itemName,
    quantity: '1',
    unit: null,
    unitPrice: 15000,
    lineTotal: null,
  );

  test('aSavedNameOnlyTitleCasedStaysTheSavedItem', () {
    final line = savedNasiGoreng();

    edit('nasi goreng').applyTo(line);

    expect(line.itemName, 'Nasi Goreng');
    expect(line.itemId, 'item-1');
    expect(line.isNewItem, isFalse);
  });

  test('aRenamedItemIsNoLongerTheSavedItem', () {
    final line = savedNasiGoreng();

    edit('mie goreng').applyTo(line);

    expect(line.itemId, isNull);
    expect(line.isNewItem, isTrue);
  });

  test('returLineEditKeepsNegativeQuantityAndDoesNotDoubleNegateClearedTotal', () {
    final returLine = DraftLine(
      itemId: 'item-1',
      itemName: 'Kopi Susu',
      categoryId: 'cat-1',
      quantity: '-2',
      unit: 'gelas',
      unitPrice: 10000,
      lineTotal: -20000,
    );

    const LineEdit(
      itemName: 'Kopi Susu',
      quantity: '1',
      unit: 'gelas',
      unitPrice: 10000,
      lineTotal: null,
    ).applyTo(returLine);

    expect(returLine.quantity, '-1');
    expect(returLine.lineTotal, -10000);
  });

  testWidgets(
    'lineEditorSheetUsesBaseUnitChipAndNeverFillsOppositeDirectionPrice',
    (tester) async {
      final line = DraftLine(
        itemId: 'item-aqua',
        itemName: 'Aqua',
        categoryId: 'cat-in',
        quantity: '1',
        unit: 'botol',
        unitPrice: 3000,
        lineTotal: 3000,
      );
      const conversions = [
        UnitConversion(
          id: 'conv-1',
          normalisedItemName: 'aqua',
          unitName: 'dos',
          multiplier: 6,
          baseUnit: 'botol',
          sellPrice: null,
          buyPrice: 40000,
        ),
      ];

      await tester.pumpWidget(
        MaterialApp(
          home: Scaffold(
            body: LineEditorSheet(
              line: line,
              direction: Direction.masuk,
              unitConversions: conversions,
            ),
          ),
        ),
      );
      await tester.pumpAndSettle();

      // Base chip shows 'botol', not hardcoded 'pcs'.
      expect(find.widgetWithText(SelectChip, 'botol'), findsOneWidget);
      expect(find.widgetWithText(SelectChip, 'pcs'), findsNothing);

      // Tapping 'dos' on Masuk does NOT fill buyPrice (40.000); clears stale price instead.
      await tester.tap(find.widgetWithText(SelectChip, 'dos'));
      await tester.pumpAndSettle();

      final priceField = tester.widget<TextField>(
        find.widgetWithText(TextField, 'Harga satuan'),
      );
      expect(priceField.controller?.text, '');
    },
  );
}
