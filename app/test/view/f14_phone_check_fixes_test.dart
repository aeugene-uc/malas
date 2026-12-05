import 'package:flutter/material.dart';
import 'package:flutter/services.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/view/theme/brand_header.dart';
import 'package:malas/view/theme/icons.dart';
import 'package:malas/view/theme/malas_theme.dart';
import 'package:malas/view/theme/parts.dart';
import 'package:malas/view/theme/tokens.dart';

void main() {
  testWidgets('empty Keluar MoneyText formats zero as Rp 0 without minus sign', (
    tester,
  ) async {
    await tester.pumpWidget(
      const MaterialApp(
        home: Scaffold(
          body: Column(
            children: [
              MoneyText(0, sign: MoneySign.keluar),
              MoneyText(15000, sign: MoneySign.keluar),
            ],
          ),
        ),
      ),
    );

    expect(find.text('Rp'), findsOneWidget);
    expect(find.text('0'), findsOneWidget);
    expect(find.text('−Rp'), findsOneWidget);
    expect(find.text('15.000'), findsOneWidget);
  });

  testWidgets('purple headers use light status-bar icons', (tester) async {
    await tester.pumpWidget(
      MaterialApp(
        theme: buildMalasTheme(),
        home: const Scaffold(body: BrandHeader(title: 'Beranda')),
      ),
    );

    final region = tester.widget<AnnotatedRegion<SystemUiOverlayStyle>>(
      find.descendant(
        of: find.byType(BrandHeader),
        matching: find.byType(AnnotatedRegion<SystemUiOverlayStyle>),
      ),
    );
    expect(region.value, SystemUiOverlayStyle.light);
    expect(
      buildMalasTheme().appBarTheme.systemOverlayStyle,
      SystemUiOverlayStyle.light,
    );
  });

  testWidgets('narrow Sisa tag does not clip or overflow on 360 dp screen', (
    tester,
  ) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);

    await tester.pumpWidget(
      MaterialApp(
        theme: buildMalasTheme(),
        home: const Scaffold(
          body: EntryRow(
            title: 'Beras Premium 50kg',
            meta: 'Bu Sari',
            money: MoneyText(15000000, sign: MoneySign.masuk),
            tone: CategoryTone.bahan,
            icon: MalasIcons.basketFill,
            tags: [
              TagChip('Sisa Rp 15.000.000', tone: TagTone.piutang),
            ],
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    final text = tester.widget<Text>(
      find.descendant(
        of: find.byType(TagChip),
        matching: find.byType(Text),
      ),
    );
    expect(text.maxLines, 1);
    expect(text.overflow, TextOverflow.ellipsis);
  });
}
