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

  test('sendsTheSpokenPriceKindBackAndNoneWhenNoneWasSaid', () {
    DraftLine readLine(Object? priceKind) => DraftLine.fromJson({
      'itemName': 'Kopi',
      'quantity': null,
      'unit': null,
      'unitPrice': 10000,
      'lineTotal': 10000,
      'priceKind': priceKind,
    });

    expect(readLine('BUY').toJson()['priceKind'], 'BUY');
    expect(readLine('SELL').toJson()['priceKind'], 'SELL');
    expect(readLine(null).toJson().containsKey('priceKind'), isFalse);
  });

  test('sendsTheUnitASellPriceIsFor', () {
    final restock = DraftLine.fromJson(const {
      'itemName': 'Sprite',
      'unit': 'dus',
      'sellPrice': 4000,
      'sellUnit': 'botol',
    });

    expect(restock.toJson()['sellUnit'], 'botol');
  });

  test('sendsASellPriceSaidOnAPurchaseAndNoneWhenNoneWasSaid', () {
    final restock = DraftLine.fromJson(const {
      'itemName': 'Kopi',
      'quantity': '10',
      'unit': 'bungkus',
      'unitPrice': 1000,
      'lineTotal': 10000,
      'priceKind': 'BUY',
      'sellPrice': 15000,
    });

    expect(restock.toJson()['sellPrice'], 15000);
    expect(
      (restock..sellPrice = null).toJson().containsKey('sellPrice'),
      isFalse,
    );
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

  test('keepsASpokenPaymentUntilEveryPriceIsFilledIn', () {
    // "kue sama roti, DP 20 ribu": both prices are still asked.
    Draft orderWithDp(int dp) {
      final line = readMock().drafts[2].lines.single.toJson()
        ..['lineTotal'] = null;
      return Draft.fromJson({
        ...readMock().drafts[2].toJson(),
        'total': 0,
        'lines': [line, line],
        'payments': [
          {'date': '2026-11-11', 'amount': dp, 'label': 'cash'},
        ],
      });
    }

    final order = orderWithDp(20000);
    final paidAmounts = <int>[];
    for (final (index, lineTotal) in [(0, null), (0, 5000), (1, 40000)]) {
      order.lines[index].lineTotal = lineTotal;
      order.recomputeTotal(businessToday: '2026-11-11');
      paidAmounts.add(order.payments.single.amount);
    }
    expect(order.total, 45000);
    expect(paidAmounts, [20000, 20000, 20000]);

    // "bayar 50 ribu" for Rp 45.000 is change, not more Masuk.
    final sale = orderWithDp(50000);
    sale.lines[0].lineTotal = 5000;
    sale.lines[1].lineTotal = 40000;
    sale.recomputeTotal(businessToday: '2026-11-11');
    expect(sale.payments.single.amount, 45000);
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

  group('clarifications', () {
    test('readsTheQuestionsAndSkipsAFieldThisAppDoesNotKnow', () {
      final body = {
        ...mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
      };
      body['clarifications'] = [
        ...body['clarifications']! as List<Object?>,
        {
          'draftIndex': 0,
          'lineIndex': 0,
          'field': 'dueDate',
          'question': 'Kapan jatuh tempo?',
          'options': <Object>[],
        },
      ];

      final clarifications = AiReadResult.fromJson(body).clarifications;

      expect(clarifications, hasLength(2));
      expect(clarifications.first.field, ClarificationField.lineTotal);
      expect(clarifications.first.options.first.value, '75000');
    });

    test('aMissingListReadsAsNoQuestions', () {
      final body = {
        ...mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
      }..remove('clarifications');

      expect(AiReadResult.fromJson(body).clarifications, isEmpty);
    });

    test('aPickedLineTotalPricesTheLineAndKeepsTheFullPaymentFull', () {
      final draft = readMock().drafts.first;

      draft.answer(
        field: ClarificationField.lineTotal,
        lineIndex: 1,
        option: _option('75000'),
        businessToday: '2026-11-11',
      );

      expect(draft.lines[1].lineTotal, 75000);
      expect(draft.total, 255000);
      expect(draft.payments.single.amount, 255000);
    });

    test('unpaidDropsThePaymentAndQrisPaysTheTotalInFull', () {
      final draft = readMock().drafts.first;

      draft.answer(
        field: ClarificationField.payment,
        lineIndex: 0,
        option: _option('unpaid'),
        businessToday: '2026-11-11',
      );

      expect(draft.payments, isEmpty);

      draft.answer(
        field: ClarificationField.payment,
        lineIndex: 0,
        option: _option('qris'),
        businessToday: '2026-11-11',
      );

      expect(draft.payments.single.amount, 180000);
      expect(draft.payments.single.label, 'qris');
    });

    test('flippingTheDirectionLeavesTheCategoryToTheServer', () {
      final draft = readMock().drafts[1];

      draft.answer(
        field: ClarificationField.direction,
        lineIndex: 0,
        option: _option('IN'),
        businessToday: '2026-11-11',
      );

      expect(draft.direction, Direction.masuk);
      expect(draft.lines.single.categoryId, isNull);
      expect(draft.lines.single.categoryName, isNull);
    });

    test('aCategoryTheServerMatchedMovesTheLineAndAnUnmatchedOneDoesNot', () {
      final draft = readMock().drafts[1];

      draft.answer(
        field: ClarificationField.category,
        lineIndex: 0,
        option: _option('Bahan', categoryId: 'cat-fixed-4'),
        businessToday: '2026-11-11',
      );

      expect(draft.lines.single.categoryId, 'cat-fixed-4');
      expect(draft.lines.single.categoryName, 'Bahan');

      draft.answer(
        field: ClarificationField.category,
        lineIndex: 0,
        option: _option('Entah'),
        businessToday: '2026-11-11',
      );

      expect(draft.lines.single.categoryId, 'cat-fixed-4');
    });

    test('aPickedPackSizeIsSentWithTheUnitItCountsIn', () {
      final draft = readMock().drafts.first;

      draft.answer(
        field: ClarificationField.unitConversion,
        lineIndex: 1,
        option: ClarificationOption.fromJson(const {
          'label': '24 botol',
          'value': '24',
          'categoryId': null,
          'baseUnit': 'botol',
        }),
        businessToday: '2026-11-11',
      );

      final line = draft.lines[1].toJson();
      expect((line['unitMultiplier'], line['unitBaseUnit']), (24, 'botol'));
    });

    test('aPickedSavedItemBringsItsIdAndPrice', () {
      final draft = readMock().drafts.first;

      draft.answer(
        field: ClarificationField.itemName,
        lineIndex: 1,
        option: ClarificationOption.fromJson(const {
          'label': 'Nasi Uduk',
          'value': 'Nasi Uduk',
          'categoryId': null,
          'itemId': 'item-uduk',
          'unitPrice': 12000,
          'lineTotal': 24000,
        }),
        businessToday: '2026-11-11',
      );

      final line = draft.lines[1];
      expect(
        (line.itemName, line.itemId, line.unitPrice, line.lineTotal),
        ('Nasi Uduk', 'item-uduk', 12000, 24000),
      );
      expect(
        draft.total,
        draft.lines.fold(0, (sum, each) => sum + (each.lineTotal ?? 0)),
      );
    });

    test('aPickedItemNameIsTitleCasedAndNoLongerTheSavedItem', () {
      final draft = readMock().drafts.first;

      draft.answer(
        field: ClarificationField.itemName,
        lineIndex: 1,
        option: _option('es jeruk'),
        businessToday: '2026-11-11',
      );

      expect(draft.lines[1].itemName, 'Es Jeruk');
      expect(draft.lines[1].itemId, isNull);
    });
  });
}

ClarificationOption _option(String value, {String? categoryId}) {
  return ClarificationOption(
    label: value,
    value: value,
    categoryId: categoryId,
  );
}
