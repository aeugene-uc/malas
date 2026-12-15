import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/viewmodel/draft_view_model.dart';

void main() {
  late _ScriptedAdapter adapter;
  late DraftViewModel viewModel;

  setUp(() {
    adapter = _ScriptedAdapter();
    final readResult = AiReadResult.fromJson(
      mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
    );
    viewModel = DraftViewModel(
      draftRepository: DraftRepository(
        ApiClient(
          Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
        ),
      ),
      businessToday: '2026-11-01',
      drafts: readResult.drafts,
      warnings: readResult.warnings,
      clarifications: readResult.clarifications,
    );
  });

  test('aQuestionStaysOnItsLineWhenAnEarlierLineOrDraftGoes', () {
    viewModel.removeLine(draftIndex: 0, lineIndex: 0);

    expect(
      viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0).single.question,
      'Es teh 25 gelas totalnya berapa?',
    );

    // Gas is the only line of the second draft, so the draft goes too.
    viewModel.removeLine(draftIndex: 1, lineIndex: 0);

    expect(
      viewModel.clarificationsFor(draftIndex: 1, lineIndex: 0).single.question,
      'Pak Budi sudah bayar?',
    );
  });

  test('removingTheLineDropsItsQuestion', () {
    viewModel.removeLine(draftIndex: 0, lineIndex: 1);

    expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 1), isEmpty);
    expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0), isEmpty);
  });

  group('priceQuestions', () {
    const aqua = {'itemName': 'aqua', 'quantity': '1', 'unit': 'dus'};
    const gula = {'itemName': 'gula', 'quantity': '2', 'unit': 'kg'};

    DraftViewModel openRead({
      required List<Map<String, Object?>> lines,
      required List<Map<String, Object?>> clarifications,
    }) {
      final readResult = AiReadResult.fromJson({
        'drafts': [
          {
            'direction': 'OUT',
            'total': 0,
            'source': 'VOICE',
            'paymentLabel': 'cash',
            'lines': lines,
            'payments': <Object?>[],
          },
        ],
        'clarifications': clarifications,
      });
      return DraftViewModel(
        draftRepository: DraftRepository(ApiClient(Dio())),
        businessToday: '2026-12-12',
        drafts: readResult.drafts,
        clarifications: readResult.clarifications,
      );
    }

    Map<String, Object?> satuanOrTotal() => {
      'draftIndex': 0,
      'lineIndex': 0,
      'field': 'lineTotal',
      'question': 'Rp 30.000 itu harga per kg atau total?',
      'options': [
        {
          'label': 'Per kg (total Rp 60.000)',
          'value': '60000',
          'unitPrice': 30000,
        },
        {'label': 'Total Rp 30.000', 'value': '30000', 'unitPrice': null},
      ],
    };

    Map<String, Object?> priceInput() => {
      'draftIndex': 0,
      'lineIndex': 0,
      'field': 'lineTotal',
      'inputKind': 'rupiah',
      'question': 'Berapa harga per kg Gula?',
      'options': <Object?>[],
    };

    test('aPickedSavedItemWithAPriceAnswersThePriceQuestionToo', () {
      final viewModel = openRead(
        lines: [gula],
        clarifications: [
          {
            'draftIndex': 0,
            'lineIndex': 0,
            'field': 'itemName',
            'question': 'Gula yang mana?',
            'options': [
              {
                'label': 'Gula Pasir',
                'value': 'Gula Pasir',
                'itemId': 'item-pasir',
                'unitPrice': 16000,
                'lineTotal': 32000,
              },
              {'label': 'Gula Merah', 'value': 'Gula Merah'},
            ],
          },
          priceInput(),
        ],
      );
      ReadClarification whichItem() =>
          viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0).first;

      viewModel.answer(whichItem(), whichItem().options.first);

      final draft = viewModel.drafts.single;
      expect(draft.lines.single.itemId, 'item-pasir');
      expect((draft.total, draft.payments.single.amount), (32000, 32000));
      expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0), isEmpty);
      expect(viewModel.isCanSave, isTrue);
    });

    test('simpanWaitsForSatuanOrTotalAndSatuanKeepsTheUnitPrice', () {
      final viewModel = openRead(
        lines: [gula],
        clarifications: [satuanOrTotal()],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;
      expect(viewModel.isCanSave, isFalse);

      viewModel.answer(question, question.options.first);

      final line = viewModel.drafts.single.lines.single;
      expect((line.unitPrice, line.lineTotal), (30000, 60000));
      expect(viewModel.drafts.single.payments.single.amount, 60000);
      expect(viewModel.isCanSave, isTrue);
    });

    test('totalLeavesNoUnitPriceBehind', () {
      final viewModel = openRead(
        lines: [
          {...gula, 'unitPrice': 30000},
        ],
        clarifications: [satuanOrTotal()],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.last);

      final line = viewModel.drafts.single.lines.single;
      expect((line.unitPrice, line.lineTotal), (null, 30000));
    });

    test('aTypedPriceIsPerUnitExceptBelowOneUnit', () {
      for (final (quantity, unitPrice, lineTotal) in [
        ('2', 15000, 30000),
        ('1', 15000, 15000),
        ('0.5', null, 15000),
        (null, null, 15000),
      ]) {
        final viewModel = openRead(
          lines: [
            {...gula, 'quantity': quantity},
          ],
          clarifications: [priceInput()],
        );
        final question = viewModel
            .clarificationsFor(draftIndex: 0, lineIndex: 0)
            .single;
        expect(question.isRupiahInput, isTrue);

        viewModel.answerPrice(question, 15000);

        final line = viewModel.drafts.single.lines.single;
        expect((line.unitPrice, line.lineTotal), (unitPrice, lineTotal));
        expect(
          viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0),
          isEmpty,
        );
      }
    });

    test('aPriceTypedInTheEditorDropsTheQuestion', () {
      final viewModel = openRead(
        lines: [gula],
        clarifications: [satuanOrTotal()],
      );

      viewModel.editLine(
        draftIndex: 0,
        lineIndex: 0,
        edit: (line) => line.lineTotal = 28000,
      );

      expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 0), isEmpty);
    });

    Map<String, Object?> priceTarget() => {
      'draftIndex': 0,
      'lineIndex': 0,
      'field': 'priceTarget',
      'question': 'Rp 20.000 itu harga barang yang mana?',
      'amount': 20000,
      'options': [
        {
          'label': 'Aqua (1 dus)',
          'value': '0:0',
          'targetDraftIndex': 0,
          'targetLineIndex': 0,
        },
        {
          'label': 'Gula (2 kg)',
          'value': '0:1',
          'targetDraftIndex': 0,
          'targetLineIndex': 1,
        },
      ],
    };

    test('thePickedLineTakesThePriceAndSeveralUnitsAreAskedAbout', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.last);

      final lines = viewModel.drafts.single.lines;
      expect(lines.last.lineTotal, isNull);
      final followUp = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 1)
          .single;
      expect(followUp.options.map((option) => option.label), [
        'Per kg (total Rp 40.000)',
        'Total Rp 20.000',
      ]);

      viewModel.answer(followUp, followUp.options.first);
      expect((lines.last.unitPrice, lines.last.lineTotal), (20000, 40000));
      expect(lines.first.lineTotal, isNull);
    });

    test('theLineNotPickedGetsItsPriceFieldBack', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.first);

      final lines = viewModel.drafts.single.lines;
      expect(lines.first.lineTotal, 20000);
      final priceField = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 1)
          .single;
      expect(priceField.isRupiahInput, isTrue);
      expect(priceField.question, 'Berapa harga per kg Gula?');
      expect(viewModel.isCanSave, isFalse);

      viewModel.answerPrice(priceField, 15000);

      expect((lines.last.unitPrice, lines.last.lineTotal), (15000, 30000));
      expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 1), isEmpty);
      expect(viewModel.isCanSave, isTrue);
    });

    test('aLineNotPickedThatAlreadyHasAPriceIsNotAskedAgain', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );
      viewModel.editLine(
        draftIndex: 0,
        lineIndex: 1,
        edit: (line) => line.lineTotal = 30000,
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.single);

      expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 1), isEmpty);
    });

    test('aPickedSingleUnitLineIsPricedAtOnce', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.first);

      final line = viewModel.drafts.single.lines.first;
      expect((line.unitPrice, line.lineTotal), (20000, 20000));
    });

    test('removingALineKeepsTheSpokenPriceForTheLinesThatAreLeft', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );

      viewModel.removeLine(draftIndex: 0, lineIndex: 0);

      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;
      expect(question.options.single.label, 'Gula (2 kg)');
      viewModel.answer(question, question.options.single);
      expect(
        viewModel
            .clarificationsFor(draftIndex: 0, lineIndex: 0)
            .single
            .question,
        'Rp 20.000 itu harga per kg atau total?',
      );
    });

    test('aTypedPriceTakesItsLineOutOfTheQuestionAboutWhichItem', () {
      final viewModel = openRead(
        lines: [aqua, gula],
        clarifications: [priceTarget()],
      );

      viewModel.editLine(
        draftIndex: 0,
        lineIndex: 0,
        edit: (line) => line.lineTotal = 25000,
      );

      expect(
        viewModel
            .clarificationsFor(draftIndex: 0, lineIndex: 1)
            .single
            .options
            .map((option) => option.label),
        ['Gula (2 kg)'],
      );
    });

    test('aFotoAnswerAboutTheTotalKeepsTheUnitPriceItRead', () {
      final viewModel = openRead(
        lines: [
          {...gula, 'unitPrice': 16000},
        ],
        clarifications: [
          {
            'draftIndex': 0,
            'lineIndex': 0,
            'field': 'lineTotal',
            'question': 'Total gula 32.000 atau 30.000?',
            'options': [
              {'label': 'Rp 32.000', 'value': '32000'},
              {'label': 'Rp 30.000', 'value': '30000'},
            ],
          },
        ],
      );
      final question = viewModel
          .clarificationsFor(draftIndex: 0, lineIndex: 0)
          .single;

      viewModel.answer(question, question.options.first);

      final line = viewModel.drafts.single.lines.single;
      expect((line.unitPrice, line.lineTotal), (16000, 32000));
    });
  });

  test('answeringBelumBayarLeavesPakBudiUnpaidAndTheQuestionGoes', () {
    final question = viewModel
        .clarificationsFor(draftIndex: 2, lineIndex: 0)
        .single;

    viewModel.answer(question, question.options.first);

    expect(viewModel.drafts[2].payments, isEmpty);
    expect(viewModel.clarificationsFor(draftIndex: 2, lineIndex: 0), isEmpty);
  });

  test('kemarinCountsBackFromTheServersTodayAcrossAMonth', () {
    viewModel.selectDate(DateChoice.kemarin);

    expect(viewModel.businessDate, '2026-10-31');
    expect(
      viewModel.drafts.every((draft) => draft.businessDate == '2026-10-31'),
      isTrue,
    );
  });

  test('hariIniSendsNoDate', () {
    viewModel.selectDate(DateChoice.kemarin);
    viewModel.selectDate(DateChoice.hariIni);

    expect(viewModel.businessDate, isNull);
  });

  test('editLineUpdatesTheProvisionalTotal', () {
    viewModel.editLine(
      draftIndex: 0,
      lineIndex: 1,
      edit: (line) => line.lineTotal = 75000,
    );

    expect(viewModel.drafts.first.total, 255000);
  });

  test('isEveryLinePricedOnlyOnceTheOwnerTypesTheMissingPrice', () {
    expect(viewModel.isEveryLinePriced, isFalse);

    viewModel.editLine(
      draftIndex: 0,
      lineIndex: 1,
      edit: (line) => line.lineTotal = 75000,
    );

    expect(viewModel.isEveryLinePriced, isTrue);
  });

  test('aReviseReplacesTheDraftsAndTheirQuestions', () {
    final revised = AiReadResult.fromJson({
      'inputId': 'input-2',
      'drafts': [
        {
          'direction': 'IN',
          'total': 36000,
          'source': 'VOICE',
          'businessDate': '2026-10-31',
          'lines': [
            {
              'itemId': 'item-2',
              'itemName': 'Es teh',
              'categoryId': 'cat-1',
              'quantity': '12',
              'unit': 'gelas',
              'unitPrice': 3000,
              'lineTotal': 36000,
            },
          ],
          'payments': <Object>[],
        },
      ],
      'warnings': <Object>[],
    });

    expect(viewModel.dateChoice, DateChoice.hariIni);

    viewModel.revise(revised);

    expect(viewModel.drafts.single.lines.single.quantity, '12');
    expect(viewModel.warnings, isEmpty);
    expect(viewModel.clarificationsFor(draftIndex: 0, lineIndex: 1), isEmpty);
    expect(viewModel.dateChoice, DateChoice.kemarin);
  });

  test('aRevisedDraftSavesOnceWithItsOwnKey', () async {
    final saveAdapter = _ScriptedAdapter();
    final viewModel = _buildViewModel(saveAdapter);
    final readResult = AiReadResult.fromJson(
      mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
    );

    viewModel.revise(
      AiReadResult(
        inputId: 'input-2',
        drafts: [readResult.drafts.first],
        warnings: const [],
      ),
    );
    await viewModel.simpan();

    expect(saveAdapter.saveKeys, hasLength(1));
    expect(viewModel.isAllSaved, isTrue);
    expect(viewModel.isRevisable, isFalse);
  });

  test('yaCountsTheLineInTheProposedPack', () {
    final line = viewModel.drafts.first.lines.first
      ..proposedUnitConversion = const ProposedUnitConversion(
        unit: 'dos',
        equals: 6,
        baseUnit: 'botol',
      );

    viewModel.acceptUnitConversion(draftIndex: 0, lineIndex: 0);

    expect(line.unit, 'dos');
    expect(line.unitMultiplier, 6);
    expect(line.proposedUnitConversion, isNull);
    expect(line.toJson()['unitMultiplier'], 6);
    expect(line.toJson()['unitBaseUnit'], 'botol');
  });

  test('ubahKeepsTheOwnersPackSize', () {
    final line = viewModel.drafts.first.lines.first
      ..proposedUnitConversion = const ProposedUnitConversion(
        unit: 'dos',
        equals: 6,
        baseUnit: 'botol',
      );

    viewModel.acceptUnitConversion(draftIndex: 0, lineIndex: 0, equals: 12);

    expect(line.unitMultiplier, 12);
  });

  test('warningsForPicksTheLineItBelongsTo', () {
    expect(
      viewModel.warningsFor(draftIndex: 0, lineIndex: 1).single.code,
      'UNCLEAR_READ',
    );
    expect(viewModel.warningsFor(draftIndex: 0, lineIndex: 0), isEmpty);
  });

  test('simpanSavesEveryDraftEachWithItsOwnKey', () async {
    await viewModel.simpan();

    expect(viewModel.isAllSaved, isTrue);
    expect(adapter.saveKeys, hasLength(3));
    expect(adapter.saveKeys.toSet(), hasLength(3));
  });

  test('cobaLagiRetriesOnlyUnsavedDraftsWithTheSameKeys', () async {
    adapter.failSaveNumber = 2;

    await viewModel.simpan();

    expect(viewModel.isAllSaved, isFalse);
    expect(viewModel.errorMessage, 'Tidak ada koneksi');
    final keysOfFirstTry = List.of(adapter.saveKeys);

    await viewModel.simpan();

    expect(viewModel.isAllSaved, isTrue);
    expect(viewModel.errorMessage, isNull);
    expect(adapter.saveKeys.skip(keysOfFirstTry.length), [
      keysOfFirstTry[1],
      isNot(keysOfFirstTry[0]),
    ]);
  });

  test('opensOnTheChipForTheDraftsOwnDate', () {
    DraftViewModel openOn(String? businessDate) {
      final drafts = _readDrafts();
      for (final draft in drafts) {
        draft.businessDate = businessDate;
      }
      return _buildViewModel(adapter, drafts: drafts);
    }

    expect(openOn(null).dateChoice, DateChoice.hariIni);
    expect(openOn('2026-11-01').dateChoice, DateChoice.hariIni);
    expect(openOn('2026-10-31').dateChoice, DateChoice.kemarin);
    expect(openOn('2026-10-20').dateChoice, DateChoice.pilihTanggal);
  });

  group('kept on the phone (#25)', () {
    late UnsentDraftsStore store;

    setUp(() {
      FlutterSecureStorage.setMockInitialValues({});
      store = UnsentDraftsStore(const FlutterSecureStorage())
        ..storeId = 'store-1';
    });

    test('aFailedSimpanKeepsTheUnsavedDraftsWithTheirKeysAndDay', () async {
      final keptViewModel = _buildViewModel(adapter, store: store);
      adapter.failSaveNumber = 2;

      await keptViewModel.simpan();

      final kept = await store.load();
      expect(kept, hasLength(2));
      expect(kept.first.idempotencyKey, adapter.saveKeys[1]);
      expect(kept.first.draft.total, 25000);
      // Hari ini is pinned, so a retry tomorrow saves under today.
      expect(
        kept.every((unsent) => unsent.draft.businessDate == '2026-11-01'),
        isTrue,
      );
    });

    test('cobaLagiAfterReopeningSendsTheKeptKeysAndClearsThePhone', () async {
      const keys = ['key-a', 'key-b', 'key-c'];
      final drafts = _readDrafts();
      await store.keep([
        for (var index = 0; index < keys.length; index++)
          UnsentDraft(draft: drafts[index], idempotencyKey: keys[index]),
      ]);
      final reopened = _buildViewModel(
        adapter,
        drafts: drafts,
        store: store,
        idempotencyKeys: keys,
        isUnsent: true,
      );

      expect(reopened.errorMessage, DraftViewModel.unsentMessage);

      await reopened.simpan();

      expect(adapter.saveKeys, keys);
      expect(reopened.errorMessage, isNull);
      expect(await store.load(), isEmpty);
    });

    test('aRefusedDraftDoesNotHoldBackTheOnesAfterIt', () async {
      const keys = ['key-a', 'key-b', 'key-c'];
      final reopened = _buildViewModel(
        adapter..refusedKey = 'key-a',
        drafts: _readDrafts(),
        store: store,
        idempotencyKeys: keys,
        isUnsent: true,
      );

      await reopened.simpan();

      expect(adapter.saveKeys, keys);
      expect(
        reopened.errorMessage,
        'Catatan ini sudah disimpan dengan isi lain',
      );
      expect((await store.load()).single.idempotencyKey, 'key-a');
    });

    test('aDraftTheOwnerRemovesDoesNotComeBack', () async {
      final keptViewModel = _buildViewModel(adapter, store: store);
      adapter.failSaveNumber = 1;
      await keptViewModel.simpan();
      expect(await store.load(), hasLength(3));

      while (keptViewModel.drafts.length > 2) {
        keptViewModel.removeLine(draftIndex: 0, lineIndex: 0);
      }
      await pumpEventQueue();

      final keptKeys = [
        for (final unsent in await store.load()) unsent.idempotencyKey,
      ];
      expect(keptKeys, hasLength(2));
      expect(keptKeys, isNot(contains(adapter.saveKeys.first)));
    });

    test('aSpokenCorrectionReplacesTheKeptDraftOnceItIsSaved', () async {
      final keptViewModel = _buildViewModel(adapter, store: store);
      adapter.failSaveNumber = 1;
      await keptViewModel.simpan();

      keptViewModel.revise(
        AiReadResult.fromJson(
          mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
        ),
      );
      await pumpEventQueue();
      expect(await store.load(), hasLength(3));

      await keptViewModel.simpan();

      expect(keptViewModel.isAllSaved, isTrue);
      expect(await store.load(), isEmpty);
    });
  });
}

List<Draft> _readDrafts() {
  return AiReadResult.fromJson(
    mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>,
  ).drafts;
}

DraftViewModel _buildViewModel(
  _ScriptedAdapter adapter, {
  List<Draft>? drafts,
  UnsentDraftsStore? store,
  List<String>? idempotencyKeys,
  bool isUnsent = false,
}) {
  return DraftViewModel(
    draftRepository: DraftRepository(
      ApiClient(
        Dio(BaseOptions(baseUrl: 'http://mock'))..httpClientAdapter = adapter,
      ),
    ),
    businessToday: '2026-11-01',
    drafts: drafts ?? _readDrafts(),
    unsentDraftsStore: store,
    idempotencyKeys: idempotencyKeys,
    isUnsent: isUnsent,
  );
}

/// Answers saves with the mock body, and can fail one numbered save with no
/// response, the way a dropped connection looks.
class _ScriptedAdapter implements HttpClientAdapter {
  final List<String> saveKeys = [];
  int? failSaveNumber;
  String? refusedKey;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    saveKeys.add(options.headers['Idempotency-Key'] as String);
    if (saveKeys.length == failSaveNumber) {
      throw DioException.connectionError(
        requestOptions: options,
        reason: 'offline',
      );
    }
    if (saveKeys.last == refusedKey) {
      return _json(409, {
        'error': {
          'code': 'IDEMPOTENCY_CONFLICT',
          'message': 'Catatan ini sudah disimpan dengan isi lain',
        },
      });
    }
    return _json(201, mockBodiesByRoute['POST /transactions']!);
  }

  @override
  void close({bool force = false}) {}
}

ResponseBody _json(int statusCode, Object body) {
  return ResponseBody.fromString(
    jsonEncode(body),
    statusCode,
    headers: {
      Headers.contentTypeHeader: [Headers.jsonContentType],
    },
  );
}
