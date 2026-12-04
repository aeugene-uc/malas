import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/view/theme/lip.dart';

void main() {
  testWidgets('aLoadingButtonShowsASpinnerAndIgnoresTaps', (tester) async {
    var tapCount = 0;
    await tester.pumpWidget(
      MaterialApp(
        home: Scaffold(
          body: LipButton(
            label: 'Simpan',
            isLoading: true,
            onPressed: () => tapCount++,
          ),
        ),
      ),
    );

    await tester.tap(find.text('Simpan'));
    await tester.pump();

    expect(find.byType(CircularProgressIndicator), findsOneWidget);
    expect(tapCount, 0);
  });
}
