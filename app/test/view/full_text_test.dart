import 'package:flutter/material.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/view/theme/icons.dart';
import 'package:malas/view/theme/malas_theme.dart';
import 'package:malas/view/theme/parts.dart';
import 'package:malas/view/theme/tokens.dart';

// #110: every name is readable in full somewhere. A row that opens a detail
// may cut its name to one line; a row with nowhere to go may not.
const _longName =
    'Kopi susu gula aren ukuran besar, es teh manis jumbo, roti bakar cokelat';

Future<void> _pumpRow(WidgetTester tester, {VoidCallback? onTap}) async {
  tester.view.physicalSize = const Size(360, 800);
  tester.view.devicePixelRatio = 1.0;
  addTearDown(tester.view.resetPhysicalSize);
  addTearDown(tester.view.resetDevicePixelRatio);
  await tester.pumpWidget(
    MaterialApp(
      theme: buildMalasTheme(),
      home: Scaffold(
        body: EntryRow(
          title: _longName,
          meta: 'Pak Budi Santoso dari warung sebelah pasar',
          money: const MoneyText(150000, sign: MoneySign.masuk),
          tone: CategoryTone.minuman,
          icon: MalasIcons.receiptFill,
          onTap: onTap,
        ),
      ),
    ),
  );
}

void main() {
  testWidgets('rowWithNoDetailShowsItsWholeTitleAndMeta', (tester) async {
    await _pumpRow(tester);

    expect(tester.takeException(), isNull);
    final title = tester.widget<Text>(find.text(_longName));
    expect(title.maxLines, isNull);
    expect(title.overflow, isNull);
    expect(tester.getSize(find.text(_longName)).height, greaterThan(30));
  });

  testWidgets('rowThatOpensADetailKeepsItsTitleToOneLine', (tester) async {
    await _pumpRow(tester, onTap: () {});

    final title = tester.widget<Text>(find.text(_longName));
    expect(title.maxLines, 1);
    expect(title.overflow, TextOverflow.ellipsis);
  });

  testWidgets('longChipLabelWrapsInsteadOfCuttingOff', (tester) async {
    tester.view.physicalSize = const Size(360, 800);
    tester.view.devicePixelRatio = 1.0;
    addTearDown(tester.view.resetPhysicalSize);
    addTearDown(tester.view.resetDevicePixelRatio);
    await tester.pumpWidget(
      MaterialApp(
        theme: buildMalasTheme(),
        home: Scaffold(
          body: Wrap(
            children: [
              SelectChip(label: _longName, isSelected: false, onPressed: () {}),
            ],
          ),
        ),
      ),
    );

    expect(tester.takeException(), isNull);
    final label = tester.widget<Text>(find.text(_longName));
    expect(label.maxLines, isNull);
    expect(
      tester.getSize(find.byType(SelectChip)).height,
      greaterThan(MalasSize.touch),
    );
  });
}
