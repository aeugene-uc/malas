import 'dart:async';
import 'dart:convert';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:image_picker/image_picker.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_api_adapter.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/view/bicara/bicara_view.dart';
import 'package:malas/view/foto/foto_view.dart';
import 'package:malas/view/theme/lip.dart';
import 'package:malas/viewmodel/bicara_view_model.dart';
import 'package:malas/viewmodel/foto_view_model.dart';
import 'package:provider/provider.dart';

import '../support/fake_speech.dart';
import '../viewmodel/foto_view_model_test.dart' show FakeImagePicker;

/// The smallest valid PNG, so Image.memory can decode the picked photo.
final onePixelPng = base64Decode(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNkYAAAAAYAAjCB0C8AAAAASUVORK5CYII=',
);

void main() {
  late DraftRepository draftRepository;

  setUp(() {
    final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = MockApiAdapter(bodiesByRoute: mockBodiesByRoute);
    draftRepository = DraftRepository(ApiClient(dio));
  });

  testWidgets('bicaraBacaClosesTheScreenWithTheReadResult', (tester) async {
    final speech = FakeSpeech();
    final viewModel = BicaraViewModel(
      speech: speech,
      draftRepository: draftRepository,
      beepMuter: _SilentBeepMuter(),
    );
    await viewModel.startListening();
    speech.hear('jual nasi goreng 12', isFinal: true);
    await viewModel.stopListening();

    final popped = await _openReadAndWait(
      tester,
      ChangeNotifierProvider.value(value: viewModel, child: const BicaraView()),
    );

    expect(popped, isNotNull);
    expect(find.byType(BicaraView), findsNothing);
  });

  testWidgets('bicaraShowsReadingSpinnerDimmedTranscriptAndLoadingButton', (
    tester,
  ) async {
    final readGate = Completer<void>();
    final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = _GatedReadAdapter(readGate);
    final speech = FakeSpeech();
    final viewModel = BicaraViewModel(
      speech: speech,
      draftRepository: DraftRepository(ApiClient(dio)),
      beepMuter: _SilentBeepMuter(),
    );
    await viewModel.startListening();
    speech.hear('jual nasi goreng 12', isFinal: true);
    await viewModel.stopListening();

    AiReadResult? popped;
    await tester.pumpWidget(
      MaterialApp(
        home: Builder(
          builder: (context) => TextButton(
            onPressed: () async {
              popped = await Navigator.of(context).push<AiReadResult>(
                MaterialPageRoute(
                  builder: (_) => ChangeNotifierProvider.value(
                    value: viewModel,
                    child: const BicaraView(),
                  ),
                ),
              );
            },
            child: const Text('open'),
          ),
        ),
      ),
    );
    await tester.tap(find.text('open'));
    await tester.pumpAndSettle();

    await tester.tap(find.text('Baca'));
    await tester.pump();

    expect(find.text('Membaca…'), findsNWidgets(2));
    expect(find.byType(CircularProgressIndicator), findsNWidgets(2));
    final dimmed = tester.widget<Opacity>(
      find.ancestor(
        of: find.text('jual nasi goreng 12'),
        matching: find.byType(Opacity),
      ),
    );
    expect(dimmed.opacity, lessThan(1));
    final readingButton = tester.widget<LipButton>(
      find.widgetWithText(LipButton, 'Membaca…'),
    );
    expect(readingButton.isLoading, isTrue);
    expect(readingButton.onPressed, isNull);
    expect(find.text('Tambah'), findsNothing);

    readGate.complete();
    await tester.pumpAndSettle();

    expect(popped, isNotNull);
    expect(find.byType(BicaraView), findsNothing);
  });

  testWidgets('fotoBacaClosesTheScreenWithTheReadResult', (tester) async {
    final imagePicker = FakeImagePicker()..nextImageBytes = onePixelPng;
    final viewModel = FotoViewModel(
      imagePicker: imagePicker,
      draftRepository: draftRepository,
    );
    await viewModel.pickImage(ImageSource.camera);

    final popped = await _openReadAndWait(
      tester,
      ChangeNotifierProvider.value(value: viewModel, child: const FotoView()),
    );

    expect(popped, isNotNull);
    expect(find.byType(FotoView), findsNothing);
  });
}

/// Pushes [screen], taps Baca, lets the mock reply arrive, and returns what
/// the screen popped with.
Future<AiReadResult?> _openReadAndWait(
  WidgetTester tester,
  Widget screen,
) async {
  AiReadResult? popped;
  await tester.pumpWidget(
    MaterialApp(
      home: Builder(
        builder: (context) => TextButton(
          onPressed: () async {
            popped = await Navigator.of(context)
                .push<AiReadResult>(MaterialPageRoute(builder: (_) => screen));
          },
          child: const Text('open'),
        ),
      ),
    ),
  );
  await tester.tap(find.text('open'));
  await tester.pumpAndSettle();

  await tester.tap(find.text('Baca'));
  // On a phone the screen redraws as "Membaca…" before the reply arrives.
  await tester.pump();
  // The mock adapter answers on real async, which the test clock does not run.
  await tester.runAsync(
    () => Future<void>.delayed(const Duration(milliseconds: 200)),
  );
  await tester.pumpAndSettle();
  return popped;
}

// The real muter talks to an Android channel whose reply never arrives under
// the widget test's fake clock, so startListening would wait forever.
class _SilentBeepMuter extends SpeechBeepMuter {
  @override
  Future<void> mute() async {}

  @override
  Future<void> unmute() async {}
}

class _GatedReadAdapter implements HttpClientAdapter {
  _GatedReadAdapter(this.readGate);

  final MockApiAdapter _mock = MockApiAdapter(bodiesByRoute: mockBodiesByRoute);
  final Completer<void> readGate;

  @override
  Future<ResponseBody> fetch(
    RequestOptions options,
    Stream<Uint8List>? requestStream,
    Future<void>? cancelFuture,
  ) async {
    if (options.method == 'POST' && options.path.endsWith('/ai/read')) {
      await readGate.future;
    }
    return _mock.fetch(options, requestStream, cancelFuture);
  }

  @override
  void close({bool force = false}) {}
}
