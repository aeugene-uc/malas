import 'dart:async';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/model/item.dart';
import 'package:malas/model/transaction.dart';
import 'package:malas/view/draft/draft_view.dart';
import 'package:malas/view/theme/lip.dart';
import 'package:malas/view/theme/parts.dart';
import 'package:malas/viewmodel/draft_view_model.dart';
import 'package:provider/provider.dart';

import '../support/app_fonts.dart';

void main() {
  testWidgets('showsEveryDraftWithItsWarningsAndAnEmptyTotal', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    expect(find.text('Masuk'), findsOneWidget);
    expect(find.text('Keluar'), findsOneWidget);
    expect(find.text('Masuk · Pak Budi'), findsOneWidget);
    expect(find.bySemanticsLabel('+Rp 180.000'), findsWidgets);
    expect(find.text('Es Teh'), findsOneWidget);
    expect(find.text('25'), findsOneWidget);
    expect(find.text('—'), findsOneWidget);
    expect(find.text('Tanpa barang'), findsOneWidget);
    expect(find.text('Kurang jelas, cek lagi'), findsOneWidget);
    expect(find.text('Belum dibayar'), findsOneWidget);
  });

  testWidgets('editingALineTotalUpdatesTheDraftTotal', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    await tester.tap(find.text('Es Teh'));
    await tester.pumpAndSettle();
    await tester.enterText(find.widgetWithText(TextField, 'Total'), '75.000');
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(find.bySemanticsLabel('+Rp 255.000'), findsOneWidget);
    expect(find.bySemanticsLabel('+Rp 75.000'), findsOneWidget);
  });

  testWidgets('simpanSavesAndNotifiesCaller', (tester) async {
    final adapter = _RecordingAdapter();
    var changeCount = 0;
    await _openDraftFromHost(tester, adapter, onChanged: () => changeCount++);

    await _typeEsTehPrice(tester);
    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();

    expect(adapter.savedCount, 3);
    expect(find.byType(DraftView), findsNothing);
    expect(find.text('Tersimpan'), findsOneWidget);
    expect(changeCount, 1);
  });

  testWidgets('tersimpanToastHasNoBatal', (tester) async {
    final adapter = _RecordingAdapter();
    await _openDraftFromHost(tester, adapter);

    await _typeEsTehPrice(tester);
    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsOneWidget);
    expect(find.text('Batal'), findsNothing);
  });

  testWidgets('tersimpanClosesByItselfAfterThreeSeconds', (tester) async {
    final adapter = _RecordingAdapter();
    await _openDraftFromHost(tester, adapter);

    await _typeEsTehPrice(tester);
    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();
    await tester.pump(const Duration(seconds: 4));
    await tester.pumpAndSettle();

    expect(find.text('Tersimpan'), findsNothing);
    expect(adapter.deletedCount, 0);
  });

  testWidgets('simpanShowsLoadingButtonWhileSaving', (tester) async {
    final saveGate = Completer<void>();
    final adapter = _RecordingAdapter()..saveGate = saveGate;
    await _openDraftFromHost(tester, adapter, drafts: [_retur()]);

    await tester.tap(find.text('Simpan'));
    await tester.pump();

    final button = tester.widget<LipButton>(
      find.widgetWithText(LipButton, 'Menyimpan…'),
    );
    expect(button.isLoading, isTrue);
    expect(find.byType(CircularProgressIndicator), findsOneWidget);

    saveGate.complete();
    await tester.pumpAndSettle();

    expect(find.byType(DraftView), findsNothing);
    expect(adapter.savedCount, 1);
  });

  testWidgets('aFailedSimpanKeepsTheDraftAndOffersCobaLagi', (tester) async {
    final adapter = _RecordingAdapter()..isSaveFailing = true;
    await _openDraftFromHost(tester, adapter);

    await _typeEsTehPrice(tester);
    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();

    expect(find.byType(DraftView), findsOneWidget);
    expect(find.text('Tidak ada koneksi'), findsOneWidget);
    expect(find.text('Coba lagi'), findsOneWidget);
  });

  testWidgets('aReturDraftReadsReturNotBelumDibayar', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [_retur()]);

    expect(find.text('Retur'), findsOneWidget);
    expect(find.text('Belum dibayar'), findsNothing);
    expect(find.bySemanticsLabel('\u2212Rp 30.000'), findsWidgets);
  });

  testWidgets('ubahBarisShowsDotsAndKeepsAReturLineNegative', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [_retur()]);

    await tester.tap(find.text('Nasi Goreng'));
    await tester.pumpAndSettle();
    expect(find.widgetWithText(TextField, '15.000'), findsOneWidget);
    expect(find.widgetWithText(TextField, '30.000'), findsOneWidget);

    await tester.enterText(find.widgetWithText(TextField, '30.000'), '45000');
    expect(find.widgetWithText(TextField, '45.000'), findsOneWidget);
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    final draftScreen = tester.element(find.byType(DraftView));
    expect(draftScreen.read<DraftViewModel>().drafts.single.total, -45000);
  });

  testWidgets('eachLineShowsItsCategoryAndWhetherItsItemIsNew', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    expect(find.text('Baru'), findsOneWidget);
    expect(find.text('Operasional'), findsOneWidget);
    expect(find.text('Penjualan'), findsNWidgets(3));
    expect(find.text('Belum ada harga'), findsOneWidget);
  });

  testWidgets('aLineShowsHargaBeliAndAHargaJualSaidWithIt', (tester) async {
    final draft = _retur();
    draft.lines.single
      ..priceKind = PriceKind.buy
      ..sellPrice = 15000;
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [draft]);

    expect(find.text('Harga beli'), findsOneWidget);
    expect(find.text('Harga jual'), findsNothing);
    expect(find.text('Harga jual Rp 15.000'), findsOneWidget);
  });

  testWidgets('aHargaJualForAnotherUnitNamesThatUnit', (tester) async {
    final draft = _retur();
    draft.lines.single
      ..sellPrice = 4000
      ..sellUnit = 'botol';
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [draft]);

    expect(find.text('Harga jual Rp 4.000 per botol'), findsOneWidget);
  });

  testWidgets('aSellPriceOnAMasukLineGetsNoTag', (tester) async {
    final draft = _retur();
    draft.lines.single.priceKind = PriceKind.sell;
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [draft]);

    expect(find.text('Harga jual'), findsNothing);
  });

  testWidgets('anUnpricedPurchaseAsksForAPriceWithoutALooseTagOrPlusSign', (
    tester,
  ) async {
    final draft = _retur()..direction = Direction.keluar;
    final unpaid = Draft(
      businessDate: null,
      direction: Direction.keluar,
      total: 0,
      personId: null,
      personName: null,
      dueDate: null,
      source: 'VOICE',
      inputId: null,
      note: null,
      paymentLabel: 'cash',
      lines: [
        draft.lines.single
          ..quantity = '2'
          ..unitPrice = null
          ..lineTotal = null,
      ],
      payments: [],
    );
    await _openDraftFromHost(
      tester,
      _RecordingAdapter(),
      drafts: [unpaid],
      clarifications: const [
        ReadClarification(
          draftIndex: 0,
          lineIndex: 0,
          field: ClarificationField.lineTotal,
          question: 'Berapa harga per kg?',
          options: [],
          isRupiahInput: true,
        ),
      ],
    );
    expect(find.text('Belum dibayar'), findsNothing);
    expect(find.bySemanticsLabel('+Rp 0'), findsNothing);

    await tester.enterText(find.widgetWithText(TextField, 'Harga'), '15000');
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(unpaid.total, 30000);
    expect(find.text('Berapa harga per kg?'), findsNothing);
  });

  testWidgets('bicaraIsNotCutOnASmallPhoneWithALargeFont', (tester) async {
    await loadAppFonts();
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [_retur()]);
    tester.view.physicalSize = const Size(360, 800);
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpAndSettle();

    final label = tester.renderObject<RenderParagraph>(find.text('Bicara'));
    expect(label.didExceedMaxLines, isFalse);
    expect(tester.takeException(), isNull);
  });

  // 2.0 is the largest font Android offers, 360 dp a common small phone.
  for (final fontScale in [1.0, 1.3, 2.0]) {
    testWidgets('aDraftIsReadableInFullOnASmallPhoneAtFont$fontScale', (
      tester,
    ) async {
      await loadAppFonts();
      tester.platformDispatcher.textScaleFactorTestValue = fontScale;
      addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
      await _openDraftFromHost(
        tester,
        _RecordingAdapter(),
        drafts: [_longNamedSale()],
      );
      tester.view.physicalSize = const Size(360, 2000);
      await tester.pumpAndSettle();

      for (final text in [
        'Masuk · Ibu Siti Nurhaliza Rahmawati',
        'Belum dibayar',
        'Nasi Goreng Spesial Telur Dadar',
        '9 porsi',
        'Harga jual Rp 1.250.000 per porsi',
        'Makanan dan minuman',
      ]) {
        _expectShownInFull(tester, text);
      }
      // An amount that runs off its row throws here.
      expect(tester.takeException(), isNull);
    });
  }

  testWidgets('anEverydayLineMovesItsAmountBelowOnlyWhenItMust', (
    tester,
  ) async {
    await loadAppFonts();
    await _openDraftFromHost(
      tester,
      _RecordingAdapter(),
      drafts: [_kopiSusuSale()],
    );
    final row = find.ancestor(
      of: find.text('Kopi Susu'),
      matching: find.byType(EntryRow),
    );
    Rect name() => tester.getRect(find.text('Kopi Susu'));
    Rect amount() => tester.getRect(
      find.descendant(of: row, matching: find.byType(MoneyText)),
    );

    tester.view.physicalSize = const Size(411, 800);
    await tester.pumpAndSettle();
    expect(amount().left, greaterThan(name().right));

    tester.view.physicalSize = const Size(360, 800);
    await tester.pumpAndSettle();
    expect(amount().top, greaterThan(name().bottom));
    _expectShownInFull(tester, 'Kopi Susu');
    _expectShownInFull(tester, 'Penjualan');
  });

  testWidgets('simpanStaysOffUntilEveryLineHasAPrice', (tester) async {
    final adapter = _RecordingAdapter();
    await _openDraftFromHost(tester, adapter);

    LipButton simpanButton() =>
        tester.widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'));
    expect(simpanButton().onPressed, isNull);
    await tester.tap(find.text('Simpan'));
    await tester.pumpAndSettle();
    expect(adapter.savedCount, 0);

    await _typeEsTehPrice(tester);

    expect(find.text('Belum ada harga'), findsNothing);
    expect(simpanButton().onPressed, isNotNull);
  });

  testWidgets('aBlankTotalWithQuantityAndHargaSatuanPricesTheLine', (
    tester,
  ) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    await tester.tap(find.text('Es Teh'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Harga satuan'),
      '5.000',
    );
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(find.text('Belum ada harga'), findsNothing);
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNotNull,
    );
  });

  testWidgets('tappingMinusRemovesALineAndUpdatesTotal', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    expect(find.text('Es Teh'), findsOneWidget);
    // Tap the minus button on the second line (Es Teh, which has no price).
    await tester.tap(find.byTooltip('Hapus baris').at(1));
    await tester.pumpAndSettle();

    expect(find.text('Es Teh'), findsNothing);
    expect(find.text('Belum ada harga'), findsNothing);
    // Removing the only unpriced line enables Simpan.
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNotNull,
    );
  });

  testWidgets('removingAllLinesDisablesSimpan', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [_retur()]);

    await tester.tap(find.byTooltip('Hapus baris'));
    await tester.pumpAndSettle();

    expect(find.text('Semua baris dihapus'), findsOneWidget);
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNull,
    );
  });

  testWidgets('titleCasesEditedItemNameAndDetachesOldItemId', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [_retur()]);

    await tester.tap(find.text('Nasi Goreng'));
    await tester.pumpAndSettle();
    await tester.enterText(
      find.widgetWithText(TextField, 'Nama'),
      'es teh manis',
    );
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(find.text('Es Teh Manis'), findsOneWidget);
    final draftScreen = tester.element(find.byType(DraftView));
    final line = draftScreen.read<DraftViewModel>().drafts.single.lines.single;
    expect(line.itemName, 'Es Teh Manis');
    expect(line.itemId, isNull);
  });

  group('input parsing', () {
    test('parseRupiahInputReadsWholeRupiahAndCapsOverflow', () {
      expect(parseRupiahInput('Rp 12.500'), 12500);
      expect(parseRupiahInput('12500'), 12500);
      expect(parseRupiahInput('  '), isNull);
      expect(parseRupiahInput('99999999999999999999'), isNull);
    });

    test('parseQuantityInputReadsACommaAndRejectsNonFinite', () {
      expect(parseQuantityInput('0,5'), '0.5');
      expect(parseQuantityInput('2'), '2');
      expect(parseQuantityInput('dua'), isNull);
      expect(parseQuantityInput('NaN'), isNull);
      expect(parseQuantityInput('Infinity'), isNull);
      expect(parseQuantityInput(''), isNull);
    });

    test('titleCaseWordsCapitalisesEachWord', () {
      expect(titleCaseWords('es teh manis'), 'Es Teh Manis');
      expect(titleCaseWords('coca-cola'), 'Coca-Cola');
      expect(titleCaseWords('pringles'), 'Pringles');
      expect(titleCaseWords('bayar QRIS'), 'Bayar QRIS');
      expect(titleCaseWords('   '), isNull);
    });

    test('formatBusinessDatePadsMonthAndDay', () {
      expect(formatBusinessDate(DateTime(2026, 3, 7)), '2026-03-07');
    });
  });

  testWidgets('tappingAnAnswerPricesTheLineAndTheQuestionGoes', (tester) async {
    await _openDraftFromHost(tester, _RecordingAdapter());

    expect(find.text('Es teh 25 gelas totalnya berapa?'), findsOneWidget);
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNull,
    );

    await tester.tap(find.text('Rp 75.000'));
    await tester.pumpAndSettle();

    expect(find.text('Es teh 25 gelas totalnya berapa?'), findsNothing);
    expect(find.text('Belum ada harga'), findsNothing);
    expect(find.bySemanticsLabel('+Rp 255.000'), findsWidgets);
    expect(
      tester
          .widget<LipButton>(find.widgetWithText(LipButton, 'Simpan'))
          .onPressed,
      isNotNull,
    );
  });

  testWidgets('changingQuantitySyncsLineTotalAutomatically', (tester) async {
    final draft = Draft.fromJson(const {
      'direction': 'IN',
      'total': 3500,
      'personId': null,
      'personName': null,
      'dueDate': null,
      'source': 'TYPED',
      'inputId': null,
      'note': null,
      'linkedTransactionId': null,
      'lines': [
        {
          'itemId': 'item-1',
          'itemName': 'Teh Pucuk Harum',
          'categoryId': 'cat-1',
          'quantity': '1',
          'unit': 'pcs',
          'unitPrice': 3500,
          'lineTotal': 3500,
        },
      ],
      'payments': <Object?>[],
    });
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [draft]);

    await tester.tap(find.text('Teh Pucuk Harum'));
    await tester.pumpAndSettle();

    await tester.enterText(find.widgetWithText(TextField, 'Jumlah'), '50');
    await tester.pump();

    final totalField = tester.widget<TextField>(
      find.widgetWithText(TextField, 'Total'),
    );
    expect(totalField.controller?.text, '175.000');

    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();
    expect(find.bySemanticsLabel('+Rp 175.000'), findsWidgets);
  });

  testWidgets('explicitlyOverridingTotalShowsStrikethroughComputedPrice', (
    tester,
  ) async {
    final draft = Draft.fromJson(const {
      'direction': 'IN',
      'total': 3500,
      'personId': null,
      'personName': null,
      'dueDate': null,
      'source': 'TYPED',
      'inputId': null,
      'note': null,
      'linkedTransactionId': null,
      'lines': [
        {
          'itemId': 'item-1',
          'itemName': 'Teh Pucuk Harum',
          'categoryId': 'cat-1',
          'quantity': '1',
          'unit': 'pcs',
          'unitPrice': 3500,
          'lineTotal': 3500,
        },
      ],
      'payments': <Object?>[],
    });
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: [draft]);

    await tester.tap(find.text('Teh Pucuk Harum'));
    await tester.pumpAndSettle();

    await tester.enterText(find.widgetWithText(TextField, 'Jumlah'), '50');
    await tester.pump();
    await tester.enterText(find.widgetWithText(TextField, 'Total'), '3.500');
    await tester.pump();

    final strikeInSheet = tester.widget<Text>(find.text('Rp 175.000'));
    expect(strikeInSheet.style?.decoration, TextDecoration.lineThrough);

    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    final strikeOnRow = tester.widget<Text>(find.text('Rp 175.000'));
    expect(strikeOnRow.style?.decoration, TextDecoration.lineThrough);
  });

  testWidgets('tappingAUnitChipFillsUnitSellPriceAndSyncsTotal', (
    tester,
  ) async {
    final line = DraftLine(
      itemId: 'item-1',
      itemName: 'Teh Pucuk Harum',
      categoryId: 'cat-1',
      quantity: '2',
      unit: 'pcs',
      unitPrice: 3500,
      lineTotal: 7000,
    );
    const conversions = [
      UnitConversion(
        id: 'uc-1',
        normalisedItemName: 'teh pucuk harum',
        unitName: 'dus',
        multiplier: 6,
        baseUnit: 'pcs',
        sellPrice: 20000,
        buyPrice: 18000,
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

    await tester.tap(find.text('dus'));
    await tester.pump();

    final unitField = tester.widget<TextField>(
      find.widgetWithText(TextField, 'Satuan'),
    );
    final priceField = tester.widget<TextField>(
      find.widgetWithText(TextField, 'Harga satuan'),
    );
    final totalField = tester.widget<TextField>(
      find.widgetWithText(TextField, 'Total'),
    );
    expect(unitField.controller?.text, 'dus');
    expect(priceField.controller?.text, '20.000');
    expect(totalField.controller?.text, '40.000');
  });

  testWidgets('aProposedPackAsksAndUbahTakesTheOwnersNumber', (tester) async {
    final drafts = AiReadResult.fromJson(
      mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
    ).drafts;
    final line = drafts.first.lines.first
      ..proposedUnitConversion = const ProposedUnitConversion(
        unit: 'dos',
        equals: 6,
        baseUnit: 'botol',
      );
    await _openDraftFromHost(tester, _RecordingAdapter(), drafts: drafts);

    expect(find.text('1 dos = 6 botol?'), findsOneWidget);
    expect(find.widgetWithText(LipButton, 'Bicara'), findsOneWidget);

    await tester.tap(find.text('Ubah'));
    await tester.pumpAndSettle();
    await tester.enterText(find.byType(TextField), '12');
    await tester.tap(find.text('Pakai'));
    await tester.pumpAndSettle();

    expect(find.text('1 dos = 6 botol?'), findsNothing);
    expect(line.unit, 'dos');
    expect(line.unitMultiplier, 12);
  });
}

/// The mock read leaves Es teh without a price, which keeps Simpan off.
Future<void> _typeEsTehPrice(WidgetTester tester) async {
  await tester.tap(find.text('Es Teh'));
  await tester.pumpAndSettle();
  await tester.enterText(find.widgetWithText(TextField, 'Total'), '75.000');
  await tester.tap(find.text('Pakai'));
  await tester.pumpAndSettle();
}

Future<void> _openDraftFromHost(
  WidgetTester tester,
  _RecordingAdapter adapter, {
  VoidCallback? onChanged,
  List<Draft>? drafts,
  List<ReadClarification> clarifications = const [],
}) async {
  // Tall enough that all three drafts are built, not scrolled off.
  tester.view.physicalSize = const Size(800, 2000);
  tester.view.devicePixelRatio = 1;
  addTearDown(tester.view.reset);
  final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
    ..httpClientAdapter = adapter;
  final readResult = AiReadResult.fromJson(
    mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
  );
  FlutterSecureStorage.setMockInitialValues({});
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider(create: (_) => DraftRepository(ApiClient(dio))),
        Provider(
          create: (_) =>
              UnsentDraftsStore(const FlutterSecureStorage())
                ..storeId = 'store-1',
        ),
      ],
      child: MaterialApp(
        home: Scaffold(
          body: Builder(
            builder: (context) => TextButton(
              onPressed: () => openDraftScreen(
                context,
                drafts: drafts ?? readResult.drafts,
                warnings: drafts == null ? readResult.warnings : const [],
                clarifications: drafts == null
                    ? readResult.clarifications
                    : clarifications,
                businessToday: '2026-11-11',
                onChanged: onChanged ?? () {},
              ),
              child: const Text('buka'),
            ),
          ),
        ),
      ),
    ),
  );
  await tester.tap(find.text('buka'));
  await tester.pumpAndSettle();
}

/// The mock adapter, counting saves and deletes, and able to drop every
/// save the way a lost connection does.
class _RecordingAdapter implements HttpClientAdapter {
  final MockApiAdapter _mock = MockApiAdapter(bodiesByRoute: mockBodiesByRoute);
  int savedCount = 0;
  int deletedCount = 0;
  bool isSaveFailing = false;
  Completer<void>? saveGate;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    final isSave =
        options.method == 'POST' && options.path.endsWith('/transactions');
    if (isSave && saveGate != null) await saveGate!.future;
    if (isSave && isSaveFailing) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      );
    }
    if (isSave) savedCount++;
    if (options.method == 'DELETE') deletedCount++;
    return _mock.fetch(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}

/// Nasi goreng taken back: 2 porsi at Rp 15.000, linked to trx-1.
/// The whole text is painted: no ellipsis, no word split over two lines, and
/// nothing hidden by the box around it.
void _expectShownInFull(WidgetTester tester, String text) {
  final paragraph = tester.renderObject<RenderParagraph>(find.text(text));
  expect(paragraph.didExceedMaxLines, isFalse, reason: '"$text" is cut');
  expect(
    paragraph.size.width,
    greaterThanOrEqualTo(paragraph.getMinIntrinsicWidth(double.infinity)),
    reason: '"$text" breaks inside a word',
  );
  expect(
    paragraph.size.height,
    greaterThanOrEqualTo(paragraph.getMaxIntrinsicHeight(paragraph.size.width)),
    reason: '"$text" is taller than its box',
  );
}

Draft _kopiSusuSale() {
  return Draft.fromJson(const {
    'direction': 'IN',
    'total': 75000,
    'personId': null,
    'personName': null,
    'dueDate': null,
    'source': 'VOICE',
    'inputId': null,
    'note': null,
    'linkedTransactionId': null,
    'lines': [
      {
        'itemId': 'item-1',
        'itemName': 'Kopi susu',
        'categoryId': 'cat-1',
        'categoryName': 'Penjualan',
        'quantity': '5',
        'unit': 'gelas',
        'unitPrice': 15000,
        'lineTotal': 75000,
      },
    ],
    'payments': <Object?>[],
  });
}

Draft _longNamedSale() {
  return Draft.fromJson(const {
    'direction': 'IN',
    'total': 11250000,
    'personId': null,
    'personName': 'Ibu Siti Nurhaliza Rahmawati',
    'dueDate': null,
    'source': 'VOICE',
    'inputId': null,
    'note': null,
    'linkedTransactionId': null,
    'lines': [
      {
        'itemId': 'item-1',
        'itemName': 'Nasi goreng spesial telur dadar',
        'categoryId': 'cat-1',
        'categoryName': 'Makanan dan minuman',
        'quantity': '9',
        'unit': 'porsi',
        'unitPrice': 1250000,
        'lineTotal': 11250000,
        'sellPrice': 1250000,
        'sellUnit': 'porsi',
      },
    ],
    'payments': <Object?>[],
  });
}

Draft _retur() {
  return Draft.fromJson(const {
    'direction': 'IN',
    'total': -30000,
    'personId': null,
    'personName': null,
    'dueDate': null,
    'source': 'TYPED',
    'inputId': null,
    'note': null,
    'linkedTransactionId': 'trx-1',
    'lines': [
      {
        'itemId': 'item-1',
        'itemName': 'Nasi goreng',
        'categoryId': 'cat-1',
        'quantity': '-2',
        'unit': 'porsi',
        'unitPrice': 15000,
        'lineTotal': -30000,
      },
    ],
    'payments': <Object?>[],
  });
}
