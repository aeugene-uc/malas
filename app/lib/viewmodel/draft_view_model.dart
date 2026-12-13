import 'dart:async';
import 'dart:convert';

import 'package:flutter/foundation.dart';

import '../data/api_client.dart';
import '../data/draft_repository.dart';
import '../data/unsent_drafts_store.dart';
import '../model/draft.dart';
import '../view/format.dart';

/// The date chip at the top of the draft screen (spec §7.3).
enum DateChoice { hariIni, kemarin, pilihTanggal }

typedef _LinePosition = ({int draftIndex, int lineIndex});

/// The draft screen: the owner checks every draft from one read, fixes what
/// is wrong, and saves them all with Simpan (spec §7.3).
class DraftViewModel extends ChangeNotifier {
  /// [idempotencyKeys] and [isUnsent] reopen drafts kept on the phone after
  /// a failed Simpan, with the keys they were first sent with (#25).
  /// [isCopyOfEntry] is for Ubah, Ulangi and Retur, whose entry stays saved
  /// when the screen closes.
  DraftViewModel({
    required this._draftRepository,
    required this._businessToday,
    required List<Draft> drafts,
    List<ReadWarning> warnings = const [],
    List<ReadClarification> clarifications = const [],
    this._unsentDraftsStore,
    this.editingTransactionId,
    List<String>? idempotencyKeys,
    bool isUnsent = false,
    this._isCopyOfEntry = false,
  }) : drafts = List<Draft>.of(drafts),
       _openedDraftsJson = jsonEncode(drafts),
       _isKeptOnThePhone = isUnsent,
       _warnings = List<ReadWarning>.of(warnings),
       _clarifications = List<ReadClarification>.of(clarifications),
       _idempotencyKeys = idempotencyKeys != null
           ? List<String>.of(idempotencyKeys)
           : [for (final _ in drafts) generateIdempotencyKey()],
       _saveResults = List<SaveResult?>.filled(
         drafts.length,
         null,
         growable: true,
       ),
       _errorMessage = isUnsent ? unsentMessage : null;

  /// Shown on drafts reopened from the phone, so Simpan reads Coba lagi.
  static const String unsentMessage = 'Belum tersimpan';

  final DraftRepository _draftRepository;

  /// Null when the drafts need not outlive the screen.
  final UnsentDraftsStore? _unsentDraftsStore;

  /// Today's business date as the server computed it (from `GET /home`).
  /// Kemarin is counted from this, never from the phone's clock.
  final String _businessToday;

  final List<Draft> drafts;
  final bool _isCopyOfEntry;
  final String _openedDraftsJson;
  bool _isKeptOnThePhone;

  /// Closing the screen would lose what the owner said or changed here.
  bool get isLostOnClosing {
    if (drafts.isEmpty || _isSaving || _isKeptOnThePhone) return false;
    return !_isCopyOfEntry || jsonEncode(drafts) != _openedDraftsJson;
  }

  final List<ReadWarning> _warnings;

  List<ReadWarning> get warnings => _warnings;

  /// Unanswered questions from the read; an answered one goes away.
  final List<ReadClarification> _clarifications;

  List<ReadClarification> clarificationsFor({
    required int draftIndex,
    required int lineIndex,
  }) => [
    for (final clarification in _clarifications)
      if (clarification.draftIndex == draftIndex &&
          clarification.lineIndex == lineIndex)
        clarification,
  ];

  /// Bicara on the draft screen sends the drafts as they are now, so it
  /// can't revise once any of them has been saved.
  bool get isRevisable =>
      !_isSaving && _saveResults.every((result) => result == null);

  /// The server answers a revise with the whole revised read; it replaces
  /// everything on the screen, and each draft gets a fresh Simpan key.
  void revise(AiReadResult readResult) {
    drafts
      ..clear()
      ..addAll(readResult.drafts);
    _warnings
      ..clear()
      ..addAll(readResult.warnings);
    _clarifications
      ..clear()
      ..addAll(readResult.clarifications);
    _revisedKeys.addAll(_idempotencyKeys);
    _idempotencyKeys
      ..clear()
      ..addAll([for (final _ in drafts) generateIdempotencyKey()]);
    _saveResults
      ..clear()
      ..addAll([for (final _ in drafts) null]);
    _dateChoice = _chipFor(
      businessDate: businessDate,
      businessToday: _businessToday,
    );
    _errorMessage = null;
    notifyListeners();
  }

  /// "1 dos = 6 botol?" Ya: the line is counted in dos, and Simpan saves the
  /// conversion to the item. [equals] is the owner's own number after Ubah.
  void acceptUnitConversion({
    required int draftIndex,
    required int lineIndex,
    double? equals,
  }) {
    final line = drafts[draftIndex].lines[lineIndex];
    final proposal = line.proposedUnitConversion;
    if (proposal == null) return;
    line
      ..unit = proposal.unit
      ..unitMultiplier = equals ?? proposal.equals
      ..unitBaseUnit = proposal.baseUnit
      ..proposedUnitConversion = null;
    notifyListeners();
  }

  void answer(ReadClarification clarification, ClarificationOption option) {
    if (clarification.field == ClarificationField.priceTarget) {
      _answerPriceTarget(clarification, option);
      return;
    }
    final draft = drafts[clarification.draftIndex];
    if (clarification.asksUnitOrTotal) {
      draft.lines[clarification.lineIndex].unitPrice = option.unitPrice;
    }
    draft.answer(
      field: clarification.field,
      lineIndex: clarification.lineIndex,
      option: option,
      businessToday: _businessToday,
    );
    _clarifications.remove(clarification);
    if (option.lineTotal != null) {
      _dropPriceQuestions(
        draftIndex: clarification.draftIndex,
        lineIndex: clarification.lineIndex,
      );
    }
    notifyListeners();
  }

  void answerPrice(ReadClarification clarification, int price) {
    editLine(
      draftIndex: clarification.draftIndex,
      lineIndex: clarification.lineIndex,
      edit: (line) => line.setTypedPrice(price),
    );
  }

  /// "Rp 20.000 itu harga barang yang mana?": the picked line takes the price.
  /// With more than one unit it can still be per unit or the total, so the
  /// owner is asked that next.
  void _answerPriceTarget(
    ReadClarification clarification,
    ClarificationOption option,
  ) {
    final price = clarification.amount;
    final draftIndex = option.targetDraftIndex;
    final lineIndex = option.targetLineIndex;
    if (price == null || draftIndex == null || lineIndex == null) return;
    _clarifications.remove(clarification);
    _askPriceOfLinesNotPicked(clarification, option);
    final line = drafts[draftIndex].lines[lineIndex];
    final perUnitTotal = multiplyQuantity(
      quantity: line.quantity,
      unitPrice: price,
    );
    if (perUnitTotal == null || perUnitTotal <= price) {
      editLine(
        draftIndex: draftIndex,
        lineIndex: lineIndex,
        edit: (line) => line.setTypedPrice(price),
      );
      return;
    }
    _dropPriceQuestions(draftIndex: draftIndex, lineIndex: lineIndex);
    final unit = line.unit ?? 'satuan';
    final priceText = formatRupiah(price);
    _clarifications.add(
      ReadClarification(
        draftIndex: draftIndex,
        lineIndex: lineIndex,
        field: ClarificationField.lineTotal,
        question: '$priceText itu harga per $unit atau total?',
        options: [
          ClarificationOption(
            label: 'Per $unit (total ${formatRupiah(perUnitTotal)})',
            value: '$perUnitTotal',
            categoryId: null,
            unitPrice: price,
          ),
          ClarificationOption(
            label: 'Total $priceText',
            value: '$price',
            categoryId: null,
          ),
        ],
      ),
    );
    notifyListeners();
  }

  /// The server leaves out the price field of every line offered in "itu
  /// harga barang yang mana?", so each line that was not picked and still has
  /// no price gets it back here. Otherwise it shows "Belum ada harga" with
  /// nothing to type into, and Simpan stays off.
  void _askPriceOfLinesNotPicked(
    ReadClarification clarification,
    ClarificationOption picked,
  ) {
    for (final option in clarification.options) {
      final draftIndex = option.targetDraftIndex;
      final lineIndex = option.targetLineIndex;
      if (identical(option, picked) ||
          draftIndex == null ||
          lineIndex == null) {
        continue;
      }
      if (draftIndex >= drafts.length ||
          lineIndex >= drafts[draftIndex].lines.length) {
        continue;
      }
      final line = drafts[draftIndex].lines[lineIndex];
      final isAskedAlready = _clarifications.any(
        (other) =>
            other.draftIndex == draftIndex &&
            other.lineIndex == lineIndex &&
            other.field == ClarificationField.lineTotal,
      );
      if (line.lineTotal != null || isAskedAlready) continue;
      _clarifications.add(
        ReadClarification(
          draftIndex: draftIndex,
          lineIndex: lineIndex,
          field: ClarificationField.lineTotal,
          question: missingPriceQuestion(line),
          options: const [],
          isRupiahInput: true,
        ),
      );
    }
  }

  void _dropPriceQuestions({required int draftIndex, required int lineIndex}) {
    final pricedLine = (draftIndex: draftIndex, lineIndex: lineIndex);
    _LinePosition? positionIfUnpriced(_LinePosition line) =>
        line == pricedLine ? null : line;

    _replaceClarifications(
      (clarification) => switch (clarification.field) {
        ClarificationField.lineTotal => _moveWithItsLine(
          clarification,
          positionIfUnpriced,
        ),
        ClarificationField.priceTarget => _movePriceTarget(
          clarification,
          positionIfUnpriced,
        ),
        _ => clarification,
      },
    );
  }

  /// Set by Ubah: Simpan replaces this entry instead of adding one.
  final String? editingTransactionId;

  /// One key per draft, made when the draft opens, so every retry of its
  /// Simpan reuses it and the server can't record it twice.
  final List<String> _idempotencyKeys;

  /// Keys of drafts a spoken correction replaced. What the phone kept under
  /// them goes at the next Simpan, not before, so closing the app in between
  /// still loses nothing.
  final List<String> _revisedKeys = [];
  final List<SaveResult?> _saveResults;

  late DateChoice _dateChoice = _chipFor(
    businessDate: businessDate,
    businessToday: _businessToday,
  );
  bool _isSaving = false;
  bool _isDisposed = false;
  String? _errorMessage;

  String get businessToday => _businessToday;
  DateChoice get dateChoice => _dateChoice;
  bool get isSaving => _isSaving;

  /// The server's message from a failed Simpan. The drafts stay open, and
  /// Simpan again is Coba lagi.
  String? get errorMessage => _errorMessage;

  bool get isAllSaved =>
      drafts.isNotEmpty && _saveResults.every((result) => result != null);

  /// F17: a line with no price would save a wrong total, so Simpan waits
  /// until the owner types one.
  bool get isEveryLinePriced => drafts.every(
    (draft) => draft.lines.every((line) => line.lineTotal != null),
  );

  /// Simpan needs at least one draft with priced lines.
  bool get isCanSave =>
      drafts.isNotEmpty &&
      drafts.every((draft) => draft.lines.isNotEmpty) &&
      isEveryLinePriced;

  /// The date the drafts will save under; null means Hari ini.
  String? get businessDate => drafts.isEmpty ? null : drafts.first.businessDate;

  void selectDate(DateChoice choice, {String? pickedDate}) {
    final businessDate = switch (choice) {
      DateChoice.hariIni => null,
      DateChoice.kemarin => addDaysToDate(_businessToday, -1),
      DateChoice.pilihTanggal =>
        pickedDate ?? (throw ArgumentError('pilihTanggal needs a pickedDate')),
    };
    for (final draft in drafts) {
      draft.moveToDate(
        businessDate: businessDate,
        businessToday: _businessToday,
      );
    }
    _dateChoice = choice;
    notifyListeners();
  }

  /// Applies the owner's change to one line, then brings the draft's
  /// provisional total back in step with its lines.
  void editLine({
    required int draftIndex,
    required int lineIndex,
    required void Function(DraftLine line) edit,
  }) {
    final draft = drafts[draftIndex];
    final line = draft.lines[lineIndex];
    edit(line);
    // A typed price answers the price question; a later tap on it would
    // overwrite what the owner typed.
    if (line.lineTotal != null) {
      _dropPriceQuestions(draftIndex: draftIndex, lineIndex: lineIndex);
    }
    draft.recomputeTotal(businessToday: _businessToday);
    notifyListeners();
  }

  /// Removes one line from a draft and keeps warnings, totals and payments
  /// aligned. Dropping the last line of a draft removes that draft too.
  void removeLine({required int draftIndex, required int lineIndex}) {
    final draft = drafts[draftIndex];
    if (lineIndex < 0 || lineIndex >= draft.lines.length) return;
    draft.lines.removeAt(lineIndex);
    if (draft.lines.isEmpty) {
      drafts.removeAt(draftIndex);
      final droppedKey = _idempotencyKeys.removeAt(draftIndex);
      unawaited(_unsentDraftsStore?.forget([droppedKey]));
      _saveResults.removeAt(draftIndex);
      _warnings.removeWhere((warning) => warning.draftIndex == draftIndex);
      for (var index = 0; index < _warnings.length; index++) {
        final warning = _warnings[index];
        if (warning.draftIndex > draftIndex) {
          _warnings[index] = ReadWarning(
            code: warning.code,
            message: warning.message,
            draftIndex: warning.draftIndex - 1,
            lineIndex: warning.lineIndex,
          );
        }
      }
    } else {
      draft.recomputeTotal(businessToday: _businessToday);
      _warnings.removeWhere(
        (warning) =>
            warning.draftIndex == draftIndex && warning.lineIndex == lineIndex,
      );
      for (var index = 0; index < _warnings.length; index++) {
        final warning = _warnings[index];
        final warningLineIndex = warning.lineIndex;
        if (warning.draftIndex == draftIndex &&
            warningLineIndex != null &&
            warningLineIndex > lineIndex) {
          _warnings[index] = ReadWarning(
            code: warning.code,
            message: warning.message,
            draftIndex: warning.draftIndex,
            lineIndex: warningLineIndex - 1,
          );
        }
      }
    }
    _dropClarificationsOfRemovedLine(
      draftIndex: draftIndex,
      lineIndex: lineIndex,
      // The last line going takes its draft with it.
      isDraftRemoved: draft.lines.isEmpty,
    );
    notifyListeners();
  }

  /// Questions follow their line when an earlier line or draft goes.
  void _dropClarificationsOfRemovedLine({
    required int draftIndex,
    required int lineIndex,
    required bool isDraftRemoved,
  }) {
    _LinePosition? positionAfterRemoval(_LinePosition line) {
      if (line.draftIndex != draftIndex) {
        final isDraftMoved = isDraftRemoved && line.draftIndex > draftIndex;
        return isDraftMoved
            ? (draftIndex: line.draftIndex - 1, lineIndex: line.lineIndex)
            : line;
      }
      if (isDraftRemoved || line.lineIndex == lineIndex) return null;
      final isLineMoved = line.lineIndex > lineIndex;
      return isLineMoved
          ? (draftIndex: draftIndex, lineIndex: line.lineIndex - 1)
          : line;
    }

    _replaceClarifications(
      (clarification) => clarification.field == ClarificationField.priceTarget
          ? _movePriceTarget(clarification, positionAfterRemoval)
          : _moveWithItsLine(clarification, positionAfterRemoval),
    );
  }

  /// A question that comes back null is dropped.
  void _replaceClarifications(
    ReadClarification? Function(ReadClarification) replace,
  ) {
    final replaced = [
      for (final clarification in _clarifications) ?replace(clarification),
    ];
    _clarifications
      ..clear()
      ..addAll(replaced);
  }

  /// Null when the line of the question has no position any more.
  ReadClarification? _moveWithItsLine(
    ReadClarification clarification,
    _LinePosition? Function(_LinePosition) positionOf,
  ) {
    final position = positionOf((
      draftIndex: clarification.draftIndex,
      lineIndex: clarification.lineIndex,
    ));
    if (position == null) return null;
    return clarification.movedTo(
      draftIndex: position.draftIndex,
      lineIndex: position.lineIndex,
    );
  }

  /// The spoken price still needs a line while one option is left, so only the
  /// options whose line went are dropped, and the card moves to the first line
  /// that is left.
  ReadClarification? _movePriceTarget(
    ReadClarification clarification,
    _LinePosition? Function(_LinePosition) positionOf,
  ) {
    final options = <ClarificationOption>[];
    for (final option in clarification.options) {
      final draftIndex = option.targetDraftIndex;
      final lineIndex = option.targetLineIndex;
      if (draftIndex == null || lineIndex == null) continue;
      final position = positionOf((
        draftIndex: draftIndex,
        lineIndex: lineIndex,
      ));
      if (position == null) continue;
      options.add(
        option.aimedAt(
          draftIndex: position.draftIndex,
          lineIndex: position.lineIndex,
        ),
      );
    }
    if (options.isEmpty) return null;
    return clarification.movedTo(
      draftIndex: options.first.targetDraftIndex!,
      lineIndex: options.first.targetLineIndex!,
      options: options,
    );
  }

  List<ReadWarning> warningsFor({required int draftIndex, int? lineIndex}) {
    return [
      for (final warning in _warnings)
        if (warning.draftIndex == draftIndex && warning.lineIndex == lineIndex)
          warning,
    ];
  }

  /// Saves every draft not saved yet, in order. Without signal it stops, but
  /// an entry the server refuses does not hold back the ones after it.
  /// Calling it again retries only the drafts still unsaved.
  Future<void> simpan() async {
    if (_isSaving) return;
    _isSaving = true;
    _errorMessage = null;
    notifyListeners();
    try {
      for (var index = 0; index < drafts.length; index++) {
        if (_saveResults[index] != null) continue;
        try {
          _saveResults[index] = await _save(index);
        } on ApiException catch (error) {
          _errorMessage ??= error.message;
          final isOffline = error.statusCode == null;
          if (isOffline) break;
        }
      }
    } finally {
      _isSaving = false;
      if (!_isDisposed) notifyListeners();
      await _keepUnsavedOnThePhone();
    }
  }

  Future<SaveResult> _save(int index) {
    return switch (editingTransactionId) {
      final transactionId? => _draftRepository.edit(
        transactionId,
        drafts[index],
      ),
      null => _draftRepository.save(
        drafts[index],
        idempotencyKey: _idempotencyKeys[index],
      ),
    };
  }

  @override
  void dispose() {
    _isDisposed = true;
    super.dispose();
  }

  /// Drops this screen's drafts from the phone, when the owner changes the
  /// entry they belong to (Ketik makes a new save with a new key).
  Future<void> forgetUnsent() async {
    await _unsentDraftsStore?.forget(_idempotencyKeys);
  }

  /// Spec §5.7, #25: what failed stays on the phone with its key until it is
  /// saved, so closing the app loses nothing. Hari ini is pinned to its day,
  /// so a retry tomorrow still saves under the day the sale happened.
  Future<void> _keepUnsavedOnThePhone() async {
    final store = _unsentDraftsStore;
    if (store == null) return;
    final savedKeys = <String>[];
    final unsaved = <UnsentDraft>[];
    for (var index = 0; index < drafts.length; index++) {
      final idempotencyKey = _idempotencyKeys[index];
      if (_saveResults[index] != null) {
        savedKeys.add(idempotencyKey);
        continue;
      }
      final draft = drafts[index];
      final pinned = Draft.fromJson(draft.toJson())
        ..businessDate = draft.businessDate ?? _businessToday;
      unsaved.add(UnsentDraft(draft: pinned, idempotencyKey: idempotencyKey));
    }
    _isKeptOnThePhone = unsaved.isNotEmpty;
    if (unsaved.isNotEmpty) await store.keep(unsaved);
    await store.forget([...savedKeys, ..._revisedKeys]);
    _revisedKeys.clear();
  }
}

/// The chip a draft opens on: a read that heard "kemarin", or a draft kept
/// from an earlier day, already carries its date.
DateChoice _chipFor({
  required String? businessDate,
  required String businessToday,
}) {
  if (businessDate == null || businessDate == businessToday) {
    return DateChoice.hariIni;
  }
  if (businessDate == addDaysToDate(businessToday, -1)) {
    return DateChoice.kemarin;
  }
  return DateChoice.pilihTanggal;
}

/// Calendar arithmetic on a `YYYY-MM-DD` date, done in UTC so no time zone
/// or daylight change can shift it.
String addDaysToDate(String date, int days) {
  final moved = DateTime.parse('${date}T00:00:00Z').add(Duration(days: days));
  return moved.toIso8601String().substring(0, 10);
}
