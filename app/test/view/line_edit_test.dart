import 'package:flutter_test/flutter_test.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/view/draft/draft_view.dart';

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
}
