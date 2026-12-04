import 'dart:io';

import 'package:flutter_test/flutter_test.dart';

/// Colours are written only in `view/theme/tokens.dart`, so swapping the
/// palette there changes the whole app (Eugene, #703).
void main() {
  test('noColourIsWrittenOutsideTheTokensFile', () {
    // Colors.transparent is "no colour", not a palette choice.
    final writtenColour = RegExp(
      r'(^|[^A-Za-z_])(Color\(|Color\.from|Colors\.(?!transparent\b)|PdfColor\()',
    );
    final offenders = <String>[
      for (final file in Directory('lib').listSync(recursive: true))
        if (file is File &&
            file.path.endsWith('.dart') &&
            !file.path.replaceAll(r'\', '/').endsWith('view/theme/tokens.dart'))
          for (final (index, line) in file.readAsLinesSync().indexed)
            if (writtenColour.hasMatch(line) &&
                !line.trimLeft().startsWith('//'))
              '${file.path}:${index + 1}: ${line.trim()}',
    ];

    expect(offenders, isEmpty);
  });
}
