import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:flutter/services.dart';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../data/api_client.dart';
import '../data/draft_repository.dart';
import '../model/draft.dart';

/// Silences Android's SpeechRecognizer activation chime while Bicara starts
/// or restarts listening, and restores stream volumes right after.
class SpeechBeepMuter {
  const SpeechBeepMuter();

  static const _channel = MethodChannel('id.deepede.malas/speech_audio');

  Future<void> mute() async {
    try {
      await _channel.invokeMethod<void>('muteBeep');
    } on MissingPluginException {
      // No native channel in unit tests or non-Android hosts.
    } on PlatformException {
      // Never block speech recognition if the OS refuses volume changes.
    }
  }

  Future<void> unmute() async {
    try {
      await _channel.invokeMethod<void>('unmuteBeep');
    } on MissingPluginException {
      // No native channel in unit tests or non-Android hosts.
    } on PlatformException {
      // Never block speech recognition if the OS refuses volume changes.
    }
  }
}

/// Bicara (§7.2): tap to start, tap to stop, "Tambah" adds another part.
/// Android ends a recognition at a pause, so until the owner taps Berhenti
/// each pause finishes a part and listening restarts silently. The parts are
/// joined with a space when they are read.
class BicaraViewModel extends ChangeNotifier {
  BicaraViewModel({
    required this._speech,
    required this._draftRepository,
    this._currentDrafts,
    SpeechBeepMuter? beepMuter,
    Duration? restartDelay,
  }) : _beepMuter = beepMuter ?? const SpeechBeepMuter(),
       _restartDelay = restartDelay ?? defaultRestartDelay;

  final SpeechToText _speech;
  final DraftRepository _draftRepository;

  /// Set when Bicara revises an open draft instead of starting a new one.
  final List<Draft>? _currentDrafts;
  final SpeechBeepMuter _beepMuter;
  final Duration _restartDelay;

  final List<String> _finishedParts = [];
  String _currentPart = '';
  bool _isListening = false;
  bool _isStopRequested = false;
  bool _isReading = false;
  bool _isDisposed = false;
  bool _isStartingListen = false;
  String? _errorMessage;
  Timer? _endFallback;
  Timer? _restartTimer;
  Timer? _unmuteTimer;

  /// The partial words the fallback kept as a part, until a late final
  /// result for them arrives or a new part is heard.
  String? _partKeptWithoutDone;

  /// Every part said so far, including the one still being recognised.
  List<String> get transcriptParts => [
    ..._finishedParts,
    if (_currentPart.trim().isNotEmpty) _currentPart.trim(),
  ];

  /// Continuous transcript with parts appended by a space instead of line breaks.
  String get transcript => transcriptParts.join(' ');

  bool get hasTranscript => transcriptParts.isNotEmpty;
  bool get isListening => _isListening;
  bool get isReading => _isReading;
  String? get errorMessage => _errorMessage;

  Future<void> startListening() async {
    _errorMessage = null;
    final isAvailable = await _speech.initialize();
    if (!isAvailable) {
      _errorMessage = 'Mikrofon tidak tersedia';
      notifyListeners();
      return;
    }
    // One recogniser serves the whole app and ignores the listeners passed to
    // a second initialize, so Bicara opened again would never hear a pause end.
    _speech
      ..statusListener = _onStatus
      ..errorListener = _onError;
    _isStopRequested = false;
    _isListening = true;
    notifyListeners();
    await _listen();
  }

  @override
  void dispose() {
    _isDisposed = true;
    _isStopRequested = true;
    _cancelTimers();
    unawaited(_beepMuter.unmute());
    if (_isListening) {
      unawaited(_speech.cancel());
    }
    super.dispose();
  }

  /// Commits any partial words immediately so an empty or dropped final result
  /// from Android on stop never wipes what was already heard.
  Future<void> stopListening() async {
    _isStopRequested = true;
    _cancelTimers();
    unawaited(_beepMuter.unmute());
    final keptPart = _currentPart.trim();
    if (keptPart.isNotEmpty) {
      _finishCurrentPart();
      _partKeptWithoutDone = keptPart;
    }
    await _speech.stop();
    _isListening = false;
    notifyListeners();
  }

  /// Returns null when the read failed or found nothing. The transcript stays,
  /// so the owner can try again or add what is missing.
  Future<AiReadResult?> read() async {
    _isReading = true;
    _errorMessage = null;
    notifyListeners();
    try {
      final readResult = await _draftRepository.readTranscript(
        transcript,
        currentDrafts: _currentDrafts,
      );
      // In a revision, no drafts means the owner removed every line by voice.
      if (readResult.drafts.isEmpty && _currentDrafts == null) {
        _errorMessage = nothingReadMessage;
        return null;
      }
      return readResult;
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return null;
    } finally {
      _isReading = false;
      notifyListeners();
    }
  }

  Future<void> _listen() async {
    if (_isDisposed || _isStopRequested || _isStartingListen) return;
    _isStartingListen = true;
    _unmuteTimer?.cancel();
    await _beepMuter.mute();
    if (_isDisposed || _isStopRequested) {
      _isStartingListen = false;
      await _beepMuter.unmute();
      return;
    }
    try {
      await _speech.listen(
        onResult: _onResult,
        listenOptions: SpeechListenOptions(
          localeId: 'id_ID',
          listenMode: ListenMode.dictation,
          listenFor: const Duration(minutes: 2),
          pauseFor: const Duration(seconds: 10),
        ),
      );
    } finally {
      _isStartingListen = false;
      _unmuteTimer?.cancel();
      _unmuteTimer = Timer(beepMuteWindow, () => unawaited(_beepMuter.unmute()));
    }
  }

  void _scheduleRestart() {
    if (_isDisposed || _isStopRequested) return;
    _restartTimer?.cancel();
    if (_restartDelay == Duration.zero) {
      unawaited(_listen());
      return;
    }
    _restartTimer = Timer(_restartDelay, () => unawaited(_listen()));
  }

  void _onResult(SpeechRecognitionResult result) {
    if (_isDisposed) return;
    final words = result.recognizedWords.trim();
    if (words.isEmpty) {
      // Android sometimes emits an empty final/partial result when stopping;
      // never overwrite words already heard.
      if (result.finalResult) {
        _finishCurrentPart();
        notifyListeners();
      }
      return;
    }
    final compWords = _comparable(words);
    final keptPart = _partKeptWithoutDone;
    if (keptPart != null && _finishedParts.isNotEmpty) {
      final compKept = _comparable(keptPart);
      if (compWords == compKept || compKept.startsWith(compWords)) {
        // Late duplicate or shorter echo of the part already committed on
        // stop / notListening: ignore so clicking mic again never duplicates.
        if (result.finalResult) _partKeptWithoutDone = null;
        return;
      }
      if (compWords.startsWith(compKept)) {
        // The final or extended words of the committed part arrived late.
        // Update that part in place rather than appending a second copy.
        _finishedParts[_finishedParts.length - 1] = words;
        _partKeptWithoutDone = result.finalResult ? null : words;
        _currentPart = '';
        notifyListeners();
        return;
      }
      // Genuinely new utterance: keep the old committed part and append below.
      _partKeptWithoutDone = null;
    }
    // If Android starts a brand new utterance in dictation mode without sending
    // finalResult or done for the previous one, commit _currentPart first so
    // the new words append instead of overwriting what was already heard.
    final prev = _currentPart.trim();
    if (prev.isNotEmpty && _isNewUtterance(prev, words)) {
      _finishCurrentPart();
      // If the recogniser only cut the words short and they grow back, they
      // complete this part instead of being added a second time.
      _partKeptWithoutDone = prev;
    }
    _currentPart = words;
    if (result.finalResult) _finishCurrentPart();
    notifyListeners();
  }

  void _onStatus(String status) {
    if (_isDisposed) return;
    if (status == SpeechToText.notListeningStatus) {
      // Commit any partial words right away so a subsequent utterance or
      // restart can never overwrite them, while keeping _partKeptWithoutDone
      // so a late final result updates in place instead of duplicating.
      final keptPart = _currentPart.trim();
      if (keptPart.isNotEmpty) {
        _finishCurrentPart();
        _partKeptWithoutDone = keptPart;
        notifyListeners();
      }
      // speech_to_text holds back "done" while the latest result is partial
      // and never sends it if Android drops the final one. Waiting briefly
      // lets a late final result arrive first before restarting.
      _endFallback?.cancel();
      _endFallback = Timer(missingDoneWait, _endWithoutDone);
    }
    if (status == SpeechToText.doneStatus) _onRecognitionEnded();
  }

  void _onError(SpeechRecognitionError error) {
    if (_isDisposed) return;
    if (_recoverableErrors.contains(error.errorMsg)) {
      // Android sometimes reports speech_timeout or no_match without sending
      // a following "done" status. Arm the fallback so listening still restarts.
      if (!_isStopRequested && _endFallback == null) {
        _endFallback = Timer(missingDoneWait, _endWithoutDone);
      }
      return;
    }
    _errorMessage = 'Suara tidak terbaca';
    _isStopRequested = true;
  }

  /// The recogniser reports "done" after every recognition, an error too.
  void _onRecognitionEnded() {
    _endFallback?.cancel();
    _endFallback = null;
    if (_isDisposed) return;
    _finishCurrentPart();
    if (_isStopRequested) {
      _isListening = false;
      unawaited(_beepMuter.unmute());
    }
    notifyListeners();
    if (!_isStopRequested) _scheduleRestart();
  }

  void _endWithoutDone() {
    final keptPart = _currentPart.trim();
    _onRecognitionEnded();
    if (keptPart.isNotEmpty) {
      _partKeptWithoutDone = keptPart;
    }
  }

  void _finishCurrentPart() {
    final finishedPart = _currentPart.trim();
    if (finishedPart.isNotEmpty) {
      final isDuplicateOfLast =
          _finishedParts.isNotEmpty &&
          _comparable(_finishedParts.last) == _comparable(finishedPart);
      if (!isDuplicateOfLast) {
        _finishedParts.add(finishedPart);
      }
    }
    _currentPart = '';
  }

  void _cancelTimers() {
    _endFallback?.cancel();
    _endFallback = null;
    _restartTimer?.cancel();
    _restartTimer = null;
    _unmuteTimer?.cancel();
    _unmuteTimer = null;
  }
}

/// Lowercase words without punctuation, since a recogniser may capitalise
/// and punctuate its final result but not its partial ones.
String _comparable(String words) => words
    .toLowerCase()
    .replaceAll(RegExp(r'[^\p{L}\p{N}\s]', unicode: true), '')
    .trim();

/// True when [next] looks like a new sentence rather than an incremental
/// update of [prev] (for example when Android dictation resets recognizedWords
/// after a pause without emitting finalResult).
bool _isNewUtterance(String prev, String next) {
  final compPrev = _comparable(prev);
  final compNext = _comparable(next);
  if (compPrev.isEmpty || compNext.isEmpty) return false;
  if (compNext.startsWith(compPrev)) return false;
  final prevWords = compPrev.split(RegExp(r'\s+'));
  final nextWords = compNext.split(RegExp(r'\s+'));
  final hasDigit = RegExp(r'\d');
  final isNumberGone =
      hasDigit.hasMatch(compPrev) && !hasDigit.hasMatch(compNext);
  if (compPrev.startsWith(compNext) || prevWords.first == nextWords.first) {
    // "jual es teh 3 gelas" then "jual": the next sale starts with the same
    // word. A rewrite keeps the number and loses a word at most.
    final droppedWords = prevWords.length - nextWords.length;
    final isBackToTheStart =
        !hasDigit.hasMatch(compNext) && nextWords.length <= 2;
    return (isNumberGone && droppedWords >= 2) ||
        (isBackToTheStart && droppedWords >= 3);
  }
  // A price heard and then words without a number is a new sentence arriving
  // word by word ("Rp20.000" then "terus"), never a rewrite of the price.
  if (isNumberGone) return true;
  // A lone word is often a price said after a pause ("Rp20.000"). The
  // recogniser may still rewrite it ("dua" to "20 ribu"), so it only counts as
  // finished once a longer sentence starts.
  return prevWords.length >= 2 || nextWords.length >= 3;
}

/// How long after "notListening" or a timeout error a missing "done" counts as
/// the end of a recognition segment.
const Duration missingDoneWait = Duration(milliseconds: 350);

/// Short cooldown before restarting Android's SpeechRecognizer so the previous
/// session finishes tearing down instead of failing with error_busy.
const Duration defaultRestartDelay = Duration(milliseconds: 150);

/// How long stream volume stays muted around SpeechRecognizer startListening
/// so the activation beep is silenced without muting the phone afterward.
const Duration beepMuteWindow = Duration(milliseconds: 600);

/// What Android reports on a pause or transient recognizer teardown, not a
/// fatal failure.
const _recoverableErrors = {
  'error_speech_timeout',
  'error_no_match',
  'error_busy',
  'error_recognizer_busy',
  'error_client',
};
