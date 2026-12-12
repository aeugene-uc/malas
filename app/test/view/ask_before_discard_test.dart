import 'package:dio/dio.dart';
import 'package:flutter/material.dart';
import 'package:flutter_secure_storage/flutter_secure_storage.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/store_repository.dart';
import 'package:malas/data/unsent_drafts_store.dart';
import 'package:malas/model/draft.dart';
import 'package:malas/view/draft/draft_view.dart';
import 'package:malas/view/ketik/ketik_view.dart';
import 'package:provider/provider.dart';

import '../support/signal_adapter.dart';

void main() {
  testWidgets('backAndTutupAskBeforeANewReadIsLost', (tester) async {
    await _open(tester, _openDraft);

    await _goBack(tester);
    expect(find.text('Buang draf ini?'), findsOneWidget);
    await _tap(tester, find.text('Batal'));
    expect(find.byType(DraftView), findsOneWidget);

    await _tap(tester, find.byTooltip('Tutup'));
    await _tap(tester, find.text('Buang'));
    expect(find.byType(DraftView), findsNothing);
  });

  testWidgets('aReadWithEveryLineRemovedClosesAtOnce', (tester) async {
    await _open(tester, _openDraft);
    await _tap(tester, find.byTooltip('Hapus baris'));

    await _goBack(tester);

    expect(find.byType(DraftView), findsNothing);
  });

  testWidgets('aSavedEntryAsksOnlyAfterAChange', (tester) async {
    await _open(tester, (context) => _openDraft(context, isCopyOfEntry: true));
    await _goBack(tester);
    expect(find.byType(DraftView), findsNothing);

    await _tap(tester, find.text('buka'));
    await _tap(tester, find.text('Kemarin'));
    await _goBack(tester);

    expect(find.text('Buang draf ini?'), findsOneWidget);
  });

  testWidgets('aDraftKeptOnThePhoneClosesAtOnce', (tester) async {
    final signal = SignalAdapter()..isOffline = true;
    await _open(tester, _openDraft, signal: signal);
    await _tap(tester, find.text('Simpan'));
    expect(find.text('Coba lagi'), findsOneWidget);

    await _goBack(tester);

    expect(find.byType(DraftView), findsNothing);
    expect(
      await const FlutterSecureStorage().read(
        key: UnsentDraftsStore.storageKey,
      ),
      isNotNull,
    );
  });

  testWidgets('aKeptDraftReopenedLaterClosesAtOnce', (tester) async {
    await _open(tester, (context) => _openDraft(context, isUnsent: true));

    await _goBack(tester);

    expect(find.byType(DraftView), findsNothing);
  });

  testWidgets('ketikAsksOnceAnAmountIsTyped', (tester) async {
    void open(BuildContext context) =>
        openKetik(context, businessToday: '2026-11-11', onChanged: () {});
    await _open(tester, open);
    await _tap(tester, find.byTooltip('Tutup'));
    expect(find.byType(KetikView), findsNothing);

    await _tap(tester, find.text('buka'));
    await tester.enterText(find.byType(TextField).first, '50000');
    await tester.pump();
    await _goBack(tester);

    expect(find.text('Buang draf ini?'), findsOneWidget);
    await _tap(tester, find.text('Buang'));
    expect(find.byType(KetikView), findsNothing);
  });
}

Future<void> _openDraft(
  BuildContext context, {
  bool isCopyOfEntry = false,
  bool isUnsent = false,
}) {
  final body = mockBodiesByRoute['POST /ai/read']! as Map<String, Object?>;
  // The last mock draft is one line with a price.
  final draft = AiReadResult.fromJson(body).drafts.last;
  return openDraftScreen(
    context,
    drafts: [draft],
    isCopyOfEntry: isCopyOfEntry,
    isUnsent: isUnsent,
    businessToday: '2026-11-11',
    onChanged: () {},
  );
}

Future<void> _open(
  WidgetTester tester,
  void Function(BuildContext context) open, {
  SignalAdapter? signal,
}) async {
  FlutterSecureStorage.setMockInitialValues({});
  final apiClient = ApiClient(
    Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = signal ?? SignalAdapter(),
  );
  await tester.pumpWidget(
    MultiProvider(
      providers: [
        Provider(create: (_) => StoreRepository(apiClient)),
        Provider(create: (_) => DraftRepository(apiClient)),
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
              onPressed: () => open(context),
              child: const Text('buka'),
            ),
          ),
        ),
      ),
    ),
  );
  await _tap(tester, find.text('buka'));
}

Future<void> _tap(WidgetTester tester, Finder target) async {
  await tester.tap(target);
  await tester.pumpAndSettle();
}

/// Android's back button or gesture.
Future<void> _goBack(WidgetTester tester) async {
  await tester.binding.handlePopRoute();
  await tester.pumpAndSettle();
}
