import 'package:dio/dio.dart';
import 'package:fake_async/fake_async.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/viewmodel/bicara_view_model.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../support/fake_speech.dart';
import '../support/recording_adapter.dart';

class _RecordingBeepMuter extends SpeechBeepMuter {
  int muteCount = 0;
  int unmuteCount = 0;

  @override
  Future<void> mute() async {
    muteCount++;
  }

  @override
  Future<void> unmute() async {
    unmuteCount++;
  }
}

void main() {
  late FakeSpeech speech;
  late RecordingAdapter adapter;
  late _RecordingBeepMuter beepMuter;

  BicaraViewModel buildViewModel({
    Map<String, Object>? bodiesByRoute,
    List<Draft>? currentDrafts,
    Duration restartDelay = Duration.zero,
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
      beepMuter: beepMuter,
      restartDelay: restartDelay,
    );
  }

  setUp(() {
    speech = FakeSpeech();
    beepMuter = _RecordingBeepMuter();
  });

  test('joinsEveryPartWithASpaceWhenRead', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual nasi goreng 12', isFinal: true);
    await viewModel.startListening();
    speech.hear('beli gas', isFinal: false);
    speech.hear('beli gas 25 ribu', isFinal: true);
    final readResult = await viewModel.read();

    expect(viewModel.transcript, 'jual nasi goreng 12 beli gas 25 ribu');
    expect(adapter.lastRequest.data, {
      'kind': 'VOICE',
      'transcript': 'jual nasi goreng 12 beli gas 25 ribu',
    });
    expect(readResult!.drafts, hasLength(3));
  });

  test('keepsTheFinalWordsThatArriveAfterStopOnce', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('es teh', isFinal: false);
    await viewModel.stopListening();
    speech.hear('es teh selawe', isFinal: true);
    speech.reportStatus(SpeechToText.doneStatus);

    expect(viewModel.transcriptParts, ['es teh selawe']);
    expect(viewModel.isListening, isFalse);
  });

  test('keepsListeningAfterAPauseUntilBerhenti', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual kopi 3', isFinal: false);
    speech.reportError('error_speech_timeout');
    speech.reportStatus(SpeechToText.doneStatus);
    await Future<void>.value();
    speech.hear('beli gula', isFinal: true);
    await viewModel.stopListening();
    speech.reportStatus(SpeechToText.doneStatus);

    expect(viewModel.transcriptParts, ['jual kopi 3', 'beli gula']);
    expect(speech.listenCount, 2);
    expect(viewModel.errorMessage, isNull);
    expect(viewModel.isListening, isFalse);
  });

  test('keepsListeningAfterAPauseWhenBicaraIsOpenedAgain', () async {
    final firstViewModel = buildViewModel();
    await firstViewModel.startListening();
    await firstViewModel.stopListening();
    firstViewModel.dispose();
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('beli aqua 1 dus harganya', isFinal: true);
    speech.reportStatus(SpeechToText.doneStatus);
    await pumpEventQueue();
    speech.hear('20 ribu', isFinal: true);

    expect(speech.listenCount, 3);
    expect(viewModel.transcript, 'beli aqua 1 dus harganya 20 ribu');
    speech.reportError('error_network');
    expect(viewModel.errorMessage, 'Suara tidak terbaca');
  });

  test('listensAgainWhenAndroidEndsWithoutSendingDone', () {
    fakeAsync((async) {
      final viewModel = buildViewModel();

      viewModel.startListening();
      async.flushMicrotasks();
      speech.hear('jual es teh 10', isFinal: false);
      speech.reportStatus(SpeechToText.notListeningStatus);
      async.elapse(missingDoneWait);
      speech.hear('beli gas', isFinal: true);

      expect(viewModel.transcriptParts, ['jual es teh 10', 'beli gas']);
      expect(speech.listenCount, 2);
      expect(viewModel.isListening, isTrue);
    });
  });

  test('lateFinalWordsCompleteThePartTheFallbackKept', () {
    fakeAsync((async) {
      final viewModel = buildViewModel();

      viewModel.startListening();
      async.flushMicrotasks();
      speech.hear('jual es teh 10', isFinal: false);
      speech.reportStatus(SpeechToText.notListeningStatus);
      async.elapse(missingDoneWait);
      speech.hear('Jual es teh 10 gelas 30 ribu.', isFinal: true);
      speech.hear('beli gas', isFinal: true);

      expect(viewModel.transcriptParts, [
        'Jual es teh 10 gelas 30 ribu.',
        'beli gas',
      ]);
    });
  });

  test('listensAgainOnceWhenDoneFollowsNotListening', () {
    fakeAsync((async) {
      final viewModel = buildViewModel();

      viewModel.startListening();
      async.flushMicrotasks();
      speech.hear('jual es teh 10', isFinal: true);
      speech.reportStatus(SpeechToText.notListeningStatus);
      speech.reportStatus(SpeechToText.doneStatus);
      async.elapse(missingDoneWait * 2);

      expect(viewModel.transcriptParts, ['jual es teh 10']);
      expect(speech.listenCount, 2);
    });
  });

  test('stopsWithAMessageWhenTheRecogniserFails', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual kopi 3', isFinal: false);
    speech.reportError('error_network');
    speech.reportStatus(SpeechToText.doneStatus);

    expect(viewModel.transcriptParts, ['jual kopi 3']);
    expect(speech.listenCount, 1);
    expect(viewModel.errorMessage, 'Suara tidak terbaca');
    expect(viewModel.isListening, isFalse);
  });

  test('keepsTheTranscriptAndShowsTheMessageWhenTheReadFails', () async {
    final viewModel = buildViewModel(bodiesByRoute: const {});

    await viewModel.startListening();
    speech.hear('jual kopi 3', isFinal: true);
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
      speech.hear('halo', isFinal: true);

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
      speech.hear('hapus semuanya', isFinal: true);

      expect((await viewModel.read())?.drafts, isEmpty);
      expect(viewModel.errorMessage, isNull);
    });
  });

  test('showsAMessageWhenTheMicrophoneIsUnavailable', () async {
    speech.isMicrophoneAvailable = false;
    final viewModel = buildViewModel();

    await viewModel.startListening();

    expect(viewModel.errorMessage, 'Mikrofon tidak tersedia');
    expect(viewModel.isListening, isFalse);
  });

  test('restartsAfterSpeechTimeoutEvenWithoutDoneOrNotListening', () {
    fakeAsync((async) {
      final viewModel = buildViewModel(restartDelay: defaultRestartDelay);

      viewModel.startListening();
      async.flushMicrotasks();
      speech.hear('jual kopi 2', isFinal: false);
      speech.reportError('error_speech_timeout');
      async.elapse(missingDoneWait + defaultRestartDelay);
      async.flushMicrotasks();

      expect(speech.listenCount, 2);
      expect(viewModel.isListening, isTrue);
      expect(viewModel.errorMessage, isNull);
    });
  });

  test('recoversFromErrorBusyWithoutStopping', () {
    fakeAsync((async) {
      final viewModel = buildViewModel(restartDelay: defaultRestartDelay);

      viewModel.startListening();
      async.flushMicrotasks();
      speech.reportError('error_busy');
      speech.reportStatus(SpeechToText.doneStatus);
      async.elapse(defaultRestartDelay);
      async.flushMicrotasks();

      expect(speech.listenCount, 2);
      expect(viewModel.isListening, isTrue);
      expect(viewModel.errorMessage, isNull);
    });
  });

  test('mutesBeepBeforeListenAndUnmutesAfterWindowAndOnStop', () {
    fakeAsync((async) {
      final viewModel = buildViewModel();

      viewModel.startListening();
      async.flushMicrotasks();
      expect(beepMuter.muteCount, 1);
      expect(beepMuter.unmuteCount, 0);

      async.elapse(beepMuteWindow);
      expect(beepMuter.unmuteCount, 1);

      viewModel.stopListening();
      async.flushMicrotasks();
      expect(beepMuter.unmuteCount, greaterThanOrEqualTo(2));
    });
  });

  test('doesNotClearTranscriptWhenAndroidSendsEmptyResultOnStop', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual teh pucuk 3 botol', isFinal: false);
    await viewModel.stopListening();
    speech.hear('', isFinal: true);
    speech.reportStatus(SpeechToText.doneStatus);

    expect(viewModel.transcript, 'jual teh pucuk 3 botol');
    expect(viewModel.isListening, isFalse);
  });

  test('appendsWhenDictationStartsANewSentenceWithoutFinalOrDone', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual teh pucuk 2 dus', isFinal: false);
    speech.hear('sama kopi 3 renceng', isFinal: false);
    await viewModel.stopListening();

    expect(
      viewModel.transcript,
      'jual teh pucuk 2 dus sama kopi 3 renceng',
    );
  });

  test('keepsAOneWordPriceWhenDictationStartsANewSentence', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('beli aqua 1 dus isi 6 harganya', isFinal: true);
    await viewModel.startListening();
    speech.hear('Rp20.000', isFinal: false);
    speech.hear('terus aku jual 2 botol', isFinal: false);
    await viewModel.stopListening();

    expect(
      viewModel.transcript,
      'beli aqua 1 dus isi 6 harganya Rp20.000 terus aku jual 2 botol',
    );
  });

  test('keepsAOneWordPriceWhenTheNextSentenceArrivesWordByWord', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('beli aqua 1 dus isi 6 harganya', isFinal: true);
    await viewModel.startListening();
    speech.hear('Rp20.000', isFinal: false);
    speech.hear('terus', isFinal: false);
    speech.hear('terus aku', isFinal: false);
    speech.hear('terus aku jual', isFinal: false);
    speech.hear('terus aku jual 2 botol', isFinal: false);
    await viewModel.stopListening();

    expect(
      viewModel.transcript,
      'beli aqua 1 dus isi 6 harganya Rp20.000 terus aku jual 2 botol',
    );
  });

  test('keepsTheFirstSaleWhenTheNextOneStartsWithTheSameWord', () async {
    for (final firstSale in [
      'jual es teh 3 gelas harga Rp5.000',
      'jual kopi 3',
      'jual es teh lima ribu',
    ]) {
      final viewModel = buildViewModel();
      await viewModel.startListening();

      speech.hear(firstSale, isFinal: false);
      speech.hear('jual', isFinal: false);
      speech.hear('jual mie', isFinal: false);
      speech.hear('jual mie goreng 2 bungkus', isFinal: false);
      await viewModel.stopListening();

      expect(viewModel.transcript, '$firstSale jual mie goreng 2 bungkus');
    }
  });

  test('neverRepeatsASaleTheRecogniserRewrites', () async {
    for (final (firstReading, secondReading, lastReading) in [
      // Cut short, then whole again.
      ('jual es teh 3 gelas', 'jual', 'jual es teh 3 gelas harga Rp5.000'),
      // Spoken numbers become digits, which takes fewer words.
      (
        'jual aqua seratus dua puluh lima ribu',
        'jual aqua Rp125.000',
        'jual aqua Rp125.000',
      ),
      ('jual kopi 3', 'jual kopi', 'jual kopi 13'),
      ('jual 2 kopi', 'jual dua kopi', 'jual 2 kopi susu'),
    ]) {
      final viewModel = buildViewModel();
      await viewModel.startListening();

      speech.hear(firstReading, isFinal: false);
      speech.hear(secondReading, isFinal: false);
      speech.hear(lastReading, isFinal: true);
      await viewModel.stopListening();

      expect(viewModel.transcript, lastReading);
    }
  });

  test('doesNotDuplicateWhenMicIsTappedAgainBeforeLateFinalArrives', () async {
    final viewModel = buildViewModel();

    await viewModel.startListening();
    speech.hear('jual teh pucuk 2 dus', isFinal: false);
    await viewModel.stopListening();
    // User taps the mic button again right away before Android delivers the
    // late finalResult from the previous session.
    await viewModel.startListening();
    speech.hear('jual teh pucuk 2 dus', isFinal: true);
    speech.hear('beli gula 2 kilo', isFinal: true);
    await viewModel.stopListening();

    expect(
      viewModel.transcript,
      'jual teh pucuk 2 dus beli gula 2 kilo',
    );
  });

  test('commitsOnNotListeningAndAppendsOnImmediateRestart', () {
    fakeAsync((async) {
      final viewModel = buildViewModel(restartDelay: defaultRestartDelay);

      viewModel.startListening();
      async.flushMicrotasks();
      speech.hear('jual teh pucuk 2 dus', isFinal: false);
      speech.reportStatus(SpeechToText.notListeningStatus);
      // Even before restart timer fires, sentence 1 is already committed.
      expect(viewModel.transcript, 'jual teh pucuk 2 dus');

      async.elapse(missingDoneWait + defaultRestartDelay);
      async.flushMicrotasks();
      expect(speech.listenCount, 2);

      speech.hear('beli gula 2 kilo', isFinal: false);
      expect(
        viewModel.transcript,
        'jual teh pucuk 2 dus beli gula 2 kilo',
      );
    });
  });
}
