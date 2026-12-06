import 'dart:async';

import 'package:flutter/foundation.dart';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

import '../data/draft_repository.dart';
import '../data/api_client.dart';
import '../model/draft.dart';

/// Bicara (§7.2): tap to start, tap to stop, "Tambah" adds another part.
/// Android ends a recognition at a short pause, so until the owner taps
/// Berhenti each pause finishes a part and listening starts again. The parts
/// are joined with a newline when they are read.
class BicaraViewModel extends ChangeNotifier {
  BicaraViewModel({required this._speech, required this._draftRepository});

  final SpeechToText _speech;
  final DraftRepository _draftRepository;

  final List<String> _finishedParts = [];
  String _currentPart = '';
  bool _isListening = false;
  bool _isStopRequested = false;
  bool _isReading = false;
  bool _isDisposed = false;
  String? _errorMessage;
  Timer? _endFallback;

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
    final isAvailable = await _speech.initialize(
      onStatus: _onStatus,
      onError: _onError,
    );
    if (!isAvailable) {
      _errorMessage = 'Mikrofon tidak tersedia';
      notifyListeners();
      return;
    }
    _isStopRequested = false;
    _partKeptWithoutDone = null;
    _isListening = true;
    notifyListeners();
    await _listen();
  }

  @override
  void dispose() {
    _isDisposed = true;
    _isStopRequested = true;
    _endFallback?.cancel();
    if (_isListening) {
      unawaited(_speech.cancel());
    }
    super.dispose();
  }

  /// The recogniser still delivers the final words of this part after it
  /// stops, so the part is finished by [_onResult] or [_onStatus], not here.
  Future<void> stopListening() async {
    _isStopRequested = true;
    await _speech.stop();
    _isListening = false;
    notifyListeners();
  }

  /// Returns null when the read failed. The transcript stays, so the owner
  /// can try again once there is signal.
  Future<AiReadResult?> read() async {
    _isReading = true;
    _errorMessage = null;
    notifyListeners();
    try {
      return await _draftRepository.readTranscript(transcript);
    } on ApiException catch (error) {
      _errorMessage = error.message;
      return null;
    } finally {
      _isReading = false;
      notifyListeners();
    }
  }

  Future<void> _listen() async {
    await _speech.listen(
      onResult: _onResult,
      listenOptions: SpeechListenOptions(
        localeId: 'id_ID',
        listenMode: ListenMode.dictation,
      ),
    );
  }

  void _onResult(SpeechRecognitionResult result) {
    if (_isDisposed) return;
    final words = result.recognizedWords;
    final keptPart = _partKeptWithoutDone;
    if (result.finalResult && keptPart != null) {
      _partKeptWithoutDone = null;
      // The final words of the part the fallback ended came in late, after
      // listening restarted. They complete that part, not start a new one.
      if (_comparable(words).startsWith(_comparable(keptPart))) {
        _finishedParts[_finishedParts.length - 1] = words.trim();
        _currentPart = '';
        notifyListeners();
        return;
      }
    }
    _currentPart = words;
    if (result.finalResult) _finishCurrentPart();
    notifyListeners();
  }

  void _onStatus(String status) {
    if (status == SpeechToText.notListeningStatus) {
      // speech_to_text holds back "done" while the latest result is partial
      // and never sends it if Android drops the final one, which left
      // Bicara silent after a sentence. Waiting a moment lets a late final
      // result arrive first.
      _endFallback?.cancel();
      _endFallback = Timer(missingDoneWait, _endWithoutDone);
    }
    if (status == SpeechToText.doneStatus) _onRecognitionEnded();
  }

  void _onError(SpeechRecognitionError error) {
    if (!_silenceErrors.contains(error.errorMsg)) {
      _errorMessage = 'Suara tidak terbaca';
      _isStopRequested = true;
    }
  }

  /// The recogniser reports "done" after every recognition, an error too.
  void _onRecognitionEnded() {
    _endFallback?.cancel();
    _endFallback = null;
    if (_isDisposed) return;
    _finishCurrentPart();
    if (_isStopRequested) _isListening = false;
    notifyListeners();
    if (!_isStopRequested) _listen();
  }

  void _endWithoutDone() {
    final keptPart = _currentPart.trim();
    _onRecognitionEnded();
    _partKeptWithoutDone = keptPart.isEmpty ? null : keptPart;
  }

  void _finishCurrentPart() {
    final finishedPart = _currentPart.trim();
    if (finishedPart.isNotEmpty) _finishedParts.add(finishedPart);
    _currentPart = '';
  }
}

/// Lowercase words without punctuation, since a recogniser may capitalise
/// and punctuate its final result but not its partial ones.
String _comparable(String words) => words
    .toLowerCase()
    .replaceAll(RegExp(r'[^\p{L}\p{N}\s]', unicode: true), '')
    .trim();

/// How long after "notListening" a missing "done" counts as the end.
const Duration missingDoneWait = Duration(seconds: 1);

/// What Android reports when the owner simply paused, not a failure.
const _silenceErrors = {'error_speech_timeout', 'error_no_match'};
