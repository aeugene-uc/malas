import 'package:flutter/material.dart';
import 'package:flutter/rendering.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/main.dart';
import 'package:malas/view/theme/brand_header.dart';
import 'package:malas/view/theme/malas_theme.dart';
import 'package:malas/view/theme/tokens.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';

void main() {
  testWidgets('aScreenStaysClearOfTheButtonBarAtTheSide', (tester) async {
    // A landscape phone with its button bar on the right, as on the Xiaomi.
    tester.view.physicalSize = const Size(2712, 1220);
    tester.view.devicePixelRatio = 1;
    tester.view.padding = const FakeViewPadding(top: 80, right: 140);
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        builder: keepClearOfSideInsets,
        home: const Scaffold(
          body: Align(
            alignment: Alignment.topRight,
            child: Text('harga belum ada'),
          ),
        ),
      ),
    );

    final textRight = tester.getTopRight(find.text('harga belum ada')).dx;
    expect(textRight, lessThanOrEqualTo(2712 - 140));
  });

  testWidgets('theStatusBarStaysWithEachScreen', (tester) async {
    tester.view.physicalSize = const Size(2712, 1220);
    tester.view.devicePixelRatio = 1;
    tester.view.padding = const FakeViewPadding(top: 80, right: 140);
    addTearDown(tester.view.reset);
    late EdgeInsets padding;

    await tester.pumpWidget(
      MaterialApp(
        builder: keepClearOfSideInsets,
        home: Builder(
          builder: (context) {
            padding = MediaQuery.paddingOf(context);
            return const SizedBox();
          },
        ),
      ),
    );

    expect(padding.top, 80);
    expect(padding.right, 0);
  });

  testWidgets('scrolledRowsStayOutFromUnderTheStatusBar', (tester) async {
    tester.view.physicalSize = const Size(1220, 2712);
    tester.view.devicePixelRatio = 1;
    tester.view.padding = const FakeViewPadding(top: 80);
    addTearDown(tester.view.reset);

    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: StatusBarBand(
            child: ListView(
              children: [
                for (var row = 0; row < 40; row++)
                  SizedBox(height: 100, child: Text('baris $row')),
              ],
            ),
          ),
        ),
      ),
    );
    await tester.drag(find.byType(ListView), const Offset(0, -330));
    await tester.pump();

    final rowUnderClock = tester.hitTestOnBinding(const Offset(600, 40));
    final hitTexts = rowUnderClock.path
        .map((entry) => entry.target)
        .whereType<RenderParagraph>();
    expect(hitTexts, isEmpty);
    final band = tester.getRect(
      find.byWidgetPredicate(
        (widget) => widget is ColoredBox && widget.color == MalasColors.bgBrand,
      ),
    );
    expect(band, const Rect.fromLTWH(0, 0, 1220, 80));
  });

  testWidgets('tanyaOnItsSideGivesTheAnswersTheHeadersRoom', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    tester.view.physicalSize = const Size(2712, 1220);
    tester.view.devicePixelRatio = 2.75;
    tester.view.padding = const FakeViewPadding(top: 80, right: 140);
    addTearDown(tester.view.reset);
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey(AppTab.tanya)));
    await tester.pumpAndSettle();

    expect(find.text('Tanya soal usahamu'), findsNothing);
    expect(tester.takeException(), isNull);

    tester.view.physicalSize = const Size(1220, 2712);
    await tester.pumpAndSettle();
    expect(find.text('Tanya soal usahamu'), findsOneWidget);
  });
}
