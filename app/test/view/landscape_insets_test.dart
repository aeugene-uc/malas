import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/view/theme/malas_theme.dart';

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
}
