import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/main.dart';
import 'package:malas/view/bicara/bicara_view.dart';
import 'package:malas/view/theme/lip.dart';
import 'package:malas/view/theme/tokens.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';
import 'package:malas/viewmodel/bicara_view_model.dart';
import 'package:provider/provider.dart';

import '../support/app_fonts.dart';
import '../support/fake_speech.dart';

/// A small phone (360 dp) with the font at 1.3, as older owners often set it.
void main() {
  Future<void> openApp(WidgetTester tester) async {
    await loadAppFonts();
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1;
    tester.platformDispatcher.textScaleFactorTestValue = 1.3;
    addTearDown(tester.view.reset);
    addTearDown(tester.platformDispatcher.clearTextScaleFactorTestValue);
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
  }

  /// Where [label] is painted, once it is sure that all of it is: no
  /// ellipsis, and no letters outside the box around it.
  Rect paintedRect(WidgetTester tester, Finder label) {
    final paragraph = tester.renderObject<RenderParagraph>(label);
    expect(paragraph.didExceedMaxLines, isFalse, reason: '$label is cut');
    expect(
      paragraph.size.height,
      greaterThanOrEqualTo(paragraph.getMaxIntrinsicHeight(double.infinity)),
      reason: '$label is taller than its box',
    );
    return tester.getRect(label);
  }

  testWidgets('theBarsLabelsAreWholeAndApart', (tester) async {
    await openApp(tester);

    final rects = [
      for (final tab in [AppTab.beranda, AppTab.catatan])
        paintedRect(
          tester,
          find.descendant(
            of: find.byKey(ValueKey(tab)),
            matching: find.text(tab.label),
          ),
        ),
      paintedRect(tester, find.text('Bicara')),
      for (final tab in [AppTab.analisis, AppTab.tanya])
        paintedRect(
          tester,
          find.descendant(
            of: find.byKey(ValueKey(tab)),
            matching: find.text(tab.label),
          ),
        ),
    ];
    for (var i = 1; i < rects.length; i++) {
      expect(rects[i].left, greaterThan(rects[i - 1].right));
    }
    // Never smaller than with the normal font, which is 16 high.
    for (final rect in rects) {
      expect(rect.height, greaterThanOrEqualTo(15.9));
    }
  });

  testWidgets('fotoAndKetikAreWholeWhileBicaraListens', (tester) async {
    await openApp(tester);
    // Berhenti is the widest label the mic has in the sheet.
    final viewModel = BicaraViewModel(
      speech: FakeSpeech(),
      draftRepository: DraftRepository(buildApiClient(baseUrl: '')),
      beepMuter: _SilentBeepMuter(),
    );
    await viewModel.startListening();
    await tester.pumpWidget(
      MaterialApp(
        home: ChangeNotifierProvider.value(
          value: viewModel,
          child: const BicaraView(),
        ),
      ),
    );
    await tester.pump(const Duration(seconds: 1));

    final berhenti = paintedRect(tester, find.text('Berhenti'));
    expect(berhenti.height, greaterThanOrEqualTo(15.9));
    for (final label in ['Foto', 'Ketik']) {
      final button = tester.getRect(find.widgetWithText(LipButton, label));
      final text = paintedRect(tester, find.text(label));
      // 20 is the height of a button label with the normal font.
      expect(text.height, greaterThanOrEqualTo(19.9));
      expect(
        text.right,
        lessThanOrEqualTo(button.right - MalasSpace.s16 + 0.1),
      );
      expect(button.overlaps(berhenti), isFalse);
    }
    // No wave or restart timer may outlive the test.
    await viewModel.stopListening();
    await tester.pumpAndSettle();
  });
}

class _SilentBeepMuter extends SpeechBeepMuter {
  @override
  Future<void> mute() async {}

  @override
  Future<void> unmute() async {}
}
