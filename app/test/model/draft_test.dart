import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/model/transaction.dart';

void main() {
  AiReadResult readMock() {
    return AiReadResult.fromJson(
      mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
    );
  }

  test('parsesTheAiReadMockIntoThreeDrafts', () {
    final result = readMock();

    expect(result.drafts, hasLength(3));
    expect(result.drafts[1].direction, Direction.keluar);
    expect(result.drafts[0].lines[1].quantity, '25');
    expect(result.drafts[0].lines[1].lineTotal, isNull);
    expect(result.drafts[2].payments, isEmpty);
    expect(result.warnings.single.code, 'UNCLEAR_READ');
    expect(result.warnings.single.lineIndex, 1);
  });

  test('sendsNoBusinessDateForHariIni', () {
    final draft = readMock().drafts.first;

    expect(draft.toJson().containsKey('businessDate'), isFalse);

    draft.businessDate = '2026-11-10';
    expect(draft.toJson()['businessDate'], '2026-11-10');
  });

  test('sendsTheReturLinkBackOnSimpan', () {
    final retur = Draft.fromJson(const {
      'direction': 'IN',
      'total': -30000,
      'personId': null,
      'personName': null,
      'dueDate': null,
      'source': 'TYPED',
      'inputId': null,
      'note': null,
      'linkedTransactionId': 'trx-1',
      'lines': <Object?>[],
      'payments': <Object?>[],
    });

    expect(retur.toJson()['linkedTransactionId'], 'trx-1');
    expect(readMock().drafts.first.toJson()['linkedTransactionId'], isNull);
  });

  test('dropsTheCategoryHintFromTheSaveBody', () {
    final line = DraftLine.fromJson(const {
      'itemId': null,
      'itemName': 'Gas',
      'categoryId': null,
      'categoryHint': 'Operasional',
      'quantity': null,
      'unit': null,
      'unitPrice': null,
      'lineTotal': 25000,
    });

    expect(line.toJson().containsKey('categoryHint'), isFalse);
  });

  test('recomputeTotalSumsKnownLinesAndKeepsAFullPaymentFull', () {
    final draft = readMock().drafts.first;

    draft.lines[1].lineTotal = 75000;
    draft.recomputeTotal(businessToday: '2026-11-11');

    expect(draft.total, 255000);
    expect(draft.payments.single.amount, 255000);
  });

  test('recomputeTotalLeavesAnOpenBalanceOpen', () {
    final bon = readMock().drafts[2];

    bon.lines.single.lineTotal = 35000;
    bon.recomputeTotal(businessToday: '2026-11-11');

    expect(bon.total, 35000);
    expect(bon.payments, isEmpty);
  });

  test('moveToDateCarriesTheSameDayPaymentAlong', () {
    final draft = readMock().drafts.first;

    draft.moveToDate(businessDate: '2026-11-10', businessToday: '2026-11-11');

    expect(draft.businessDate, '2026-11-10');
    expect(draft.payments.single.date, '2026-11-10');

    draft.moveToDate(businessDate: null, businessToday: '2026-11-11');

    expect(draft.businessDate, isNull);
    expect(draft.payments.single.date, '2026-11-11');
  });

  test('readsTheCategoryNameAndMarksAnItemTheStoreHasNotSeenAsNew', () {
    final drafts = AiReadResult.fromJson(
      mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
    ).drafts;
    final nasiGoreng = drafts[0].lines[0];
    final gas = drafts[1].lines.single;
    final lumpSum = drafts[2].lines.single;

    expect(nasiGoreng.categoryName, 'Penjualan');
    expect(nasiGoreng.isNewItem, isFalse);
    expect(gas.categoryName, 'Operasional');
    expect(gas.isNewItem, isTrue);
    expect(lumpSum.isNewItem, isFalse);
    expect(gas.toJson().containsKey('categoryName'), isFalse);
  });

  test('anUnpricedCashSaleIsPaidInFullOnceTheOwnerPricesIt', () {
    final sale = Draft.fromJson({
      ...readMock().drafts[2].toJson(),
      'total': 0,
      'payments': <Object?>[],
      'paymentLabel': 'QRIS',
    })..lines.single.lineTotal = null;
    sale.recomputeTotal(businessToday: '2026-11-11');
    expect(sale.payments, isEmpty);

    sale.lines.single.lineTotal = 45000;
    sale.recomputeTotal(businessToday: '2026-11-11');

    expect(sale.payments.single.amount, 45000);
    expect(sale.payments.single.label, 'QRIS');
    expect(sale.payments.single.date, '2026-11-11');
    expect(sale.toJson().containsKey('paymentLabel'), isFalse);
  });

  test('multiplyQuantityRoundsHalfUpLikeTheServer', () {
    expect(multiplyQuantity(quantity: '4', unitPrice: 5000), 20000);
    expect(multiplyQuantity(quantity: '0.333', unitPrice: 14000), 4662);
    expect(multiplyQuantity(quantity: '0.5', unitPrice: 3), 2);
    expect(multiplyQuantity(quantity: null, unitPrice: 5000), isNull);
    expect(multiplyQuantity(quantity: '4', unitPrice: null), isNull);
  });
}
