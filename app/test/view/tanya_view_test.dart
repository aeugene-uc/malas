import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/auth_repository.dart';
import 'package:malas/main.dart';
import 'package:malas/viewmodel/app_shell_view_model.dart';

void main() {
  testWidgets('aTypedQuestionGetsAnAnswerWithCodesFigures', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey(AppTab.tanya)));
    await tester.pumpAndSettle();

    await tester.enterText(find.byType(TextField), 'Apa yang paling laku?');
    await tester.tap(find.byTooltip('Kirim'));
    await tester.pumpAndSettle();

    expect(find.text('Apa yang paling laku?'), findsOneWidget);
    expect(
      find.text(
        'Paling laku minggu ini: 42 porsi (Rp 630.000) dan 30 gelas '
        '(Rp 90.000).',
      ),
      findsOneWidget,
    );
    expect(find.text('5 hari dicatat'), findsOneWidget);
    expect(find.bySemanticsLabel('Rp 630.000'), findsOneWidget);
    expect(find.bySemanticsLabel('Rp 90.000'), findsOneWidget);
  });

  testWidgets('tappingAnExampleQuestionSendsItImmediately', (tester) async {
    FlutterSecureStorage.setMockInitialValues({AuthRepository.tokenKey: 't'});
    await tester.pumpWidget(
      MalasApp(
        apiClient: buildApiClient(baseUrl: ''),
        scheduleReminder: (_) async {},
      ),
    );
    await tester.pumpAndSettle();
    await tester.tap(find.byKey(const ValueKey(AppTab.tanya)));
    await tester.pumpAndSettle();

    expect(find.text('Tanya soal usahamu'), findsOneWidget);
    expect(find.text('Mau tahu apa hari ini?'), findsOneWidget);
    expect(find.text('Untung bulan ini berapa?'), findsOneWidget);
    expect(find.text('Barang paling laku minggu ini?'), findsOneWidget);
    expect(find.text('Siapa yang belum bayar?'), findsOneWidget);
    expect(find.text('Keluar hari ini berapa?'), findsOneWidget);

    await tester.tap(find.text('Untung bulan ini berapa?'));
    await tester.pumpAndSettle();

    expect(find.text('Mau tahu apa hari ini?'), findsNothing);
    expect(find.text('Untung bulan ini berapa?'), findsOneWidget);
    expect(find.text('5 hari dicatat'), findsOneWidget);
  });
}
