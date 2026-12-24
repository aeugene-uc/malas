import 'dart:async';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/viewmodel/bicara_view_model.dart';

import '../support/fake_speech.dart';
import '../support/recording_adapter.dart';

void main() {
  late FakeSpeech speech;
  late RecordingAdapter adapter;

  BicaraViewModel buildViewModel({
    Map<String, Object>? bodiesByRoute,
    List<Draft>? currentDrafts,
  }) {
    adapter = RecordingAdapter(
      bodiesByRoute: bodiesByRoute ?? mockBodiesByRoute,
    );
    final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = adapter;
    return BicaraViewModel(
      speech: speech,
      draftRepository: DraftRepository(ApiClient(dio)),
      currentDrafts: currentDrafts,
    );
  }

  setUp(() {
    speech = FakeSpeech();
  });

  test('streamsMultipleTurnsAcrossPausesWithoutRestartingTheSession', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual kopi', isFinal: false, turnOrder: 0);
    expect(viewModel.transcript, 'jual kopi');
    speech.hear('Jual kopi 3 gelas.', isFinal: true, turnOrder: 0);
    speech.hear('beli gula', isFinal: false, turnOrder: 1);
    speech.hear('Beli gula 2 kilo.', isFinal: true, turnOrder: 1);
    await viewModel.stopListening();

    expect(viewModel.transcriptParts, [
      'Jual kopi 3 gelas.',
      'Beli gula 2 kilo.',
    ]);
    expect(viewModel.transcript, 'Jual kopi 3 gelas. Beli gula 2 kilo.');
    expect(speech.startCount, 1);
    expect(speech.stopCount, 1);
    expect(viewModel.errorMessage, isNull);
    expect(viewModel.isListening, isFalse);
  });

  test('joinsEveryTambahSessionWithASpaceWhenRead', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual nasi goreng 12', isFinal: true, turnOrder: 0);
    await viewModel.stopListening();

    await viewModel.startListening();
    speech.hear('beli gas', isFinal: false, turnOrder: 0);
    speech.hear('beli gas 25 ribu', isFinal: true, turnOrder: 0);
    await viewModel.stopListening();

    final readResult = await viewModel.read();

    expect(speech.startCount, 2);
    expect(viewModel.transcript, 'jual nasi goreng 12 beli gas 25 ribu');
    expect(adapter.lastRequest.data, {
      'kind': 'VOICE',
      'transcript': 'jual nasi goreng 12 beli gas 25 ribu',
    });
    expect(readResult!.drafts, hasLength(3));
  });

  test('keepsFlushedFinalWordsDeliveredDuringStopWithoutDuplicating', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('es teh', isFinal: false, turnOrder: 0);
    speech.onStop = () {
      speech.hear('Es teh selawe.', isFinal: true, turnOrder: 0);
    };
    await viewModel.stopListening();

    expect(viewModel.transcriptParts, ['Es teh selawe.']);
    expect(viewModel.isListening, isFalse);
  });

  test('keepsPartialWordsWhenStopEmitsAnEmptyFinalTurnOrNone', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual teh pucuk 3 botol', isFinal: false, turnOrder: 0);
    speech.onStop = () {
      speech.hear('', isFinal: true, turnOrder: 0);
    };
    await viewModel.stopListening();

    expect(viewModel.transcript, 'jual teh pucuk 3 botol');
    expect(viewModel.isListening, isFalse);
  });

  test('commitsPreviousTurnIfANewTurnOrderArrivesBeforeEndOfTurn', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('beli aqua 1 dus', isFinal: false, turnOrder: 0);
    speech.hear('jual 2 botol', isFinal: true, turnOrder: 1);
    await viewModel.stopListening();

    expect(viewModel.transcriptParts, ['beli aqua 1 dus', 'jual 2 botol']);
  });

  test('stopsAndPreservesPartialWordsWhenSessionErrorsOrDrops', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual kopi 3', isFinal: false, turnOrder: 0);
    speech.reportError('Suara tidak terbaca');

    expect(viewModel.transcriptParts, ['jual kopi 3']);
    expect(viewModel.errorMessage, 'Suara tidak terbaca');
    expect(viewModel.isListening, isFalse);

    await viewModel.startListening();
    speech.hear('beli gula', isFinal: false, turnOrder: 0);
    speech.reportUnexpectedClose();

    expect(viewModel.transcriptParts, ['jual kopi 3', 'beli gula']);
    expect(viewModel.errorMessage, 'Suara tidak terbaca');
    expect(viewModel.isListening, isFalse);
  });

  test('showsAMessageWhenMicrophoneOrTokenStartFails', () async {
    speech.startError = 'Mikrofon tidak tersedia';
    final viewModel = buildViewModel();

    await viewModel.startListening();

    expect(viewModel.errorMessage, 'Mikrofon tidak tersedia');
    expect(viewModel.isListening, isFalse);
  });

  test('stopsCleanlyWhenBerhentiIsTappedWhileConnecting', () async {
    final gate = Completer<String?>();
    speech.startGate = gate;
    final viewModel = buildViewModel();

    final startFuture = viewModel.startListening();
    await viewModel.stopListening();
    gate.complete(null);
    await startFuture;

    expect(viewModel.isListening, isFalse);
    expect(speech.stopCount, 1);
  });

  test('keepsTheTranscriptAndShowsTheMessageWhenTheReadFails', () async {
    final viewModel = buildViewModel(bodiesByRoute: const {});

    await viewModel.startListening();
    speech.hear('jual kopi 3', isFinal: true, turnOrder: 0);
    await viewModel.stopListening();
    final readResult = await viewModel.read();

    expect(readResult, isNull);
    expect(viewModel.errorMessage, contains('/ai/read'));
    expect(viewModel.transcriptParts, ['jual kopi 3']);
    expect(viewModel.isReading, isFalse);
  });

  group('aReadWithNoDrafts', () {
    const emptyRead = {
      'POST /ai/read': {
        'inputId': 'input-1',
        'drafts': <Object>[],
        'warnings': <Object>[],
      },
    };

    test('keepsTheTranscriptAndOpensNoDraft', () async {
      final viewModel = buildViewModel(bodiesByRoute: emptyRead);

      await viewModel.startListening();
      speech.hear('halo', isFinal: true, turnOrder: 0);
      await viewModel.stopListening();

      expect(await viewModel.read(), isNull);
      expect(viewModel.errorMessage, nothingReadMessage);
      expect(viewModel.transcriptParts, ['halo']);
    });

    test('emptiesTheOpenDraftWhenTheOwnerRemovedEveryLine', () async {
      final viewModel = buildViewModel(
        bodiesByRoute: emptyRead,
        currentDrafts: const [],
      );

      await viewModel.startListening();
      speech.hear('hapus semuanya', isFinal: true, turnOrder: 0);
      await viewModel.stopListening();

      expect((await viewModel.read())?.drafts, isEmpty);
      expect(viewModel.errorMessage, isNull);
    });
  });
}
