import 'dart:async';

import 'package:flutter/foundation.dart';

import '../data/api_client.dart';
import '../data/draft_repository.dart';
import '../data/realtime_speech_session.dart';
import '../model/draft.dart';

/// Bicara (§7.2): tap to start, tap to stop, "Tambah" opens another streaming
/// session and appends its turns. AssemblyAI Streaming v3 stays connected
/// across pauses and emits numbered turns until the owner taps Berhenti.
class BicaraViewModel extends ChangeNotifier {
  BicaraViewModel({
    required this._speech,
    required this._draftRepository,
    this._currentDrafts,
  }) {
    _turnsSub = _speech.turns.listen(_onTurn);
    _errorsSub = _speech.errors.listen(_onError);
    _closedSub = _speech.closed.listen((_) => _onClosed());
  }

  final SpeechSession _speech;
  final DraftRepository _draftRepository;

  /// Set when Bicara revises an open draft instead of starting a new one.
  final List<Draft>? _currentDrafts;

  late final StreamSubscription<SpeechTurn> _turnsSub;
  late final StreamSubscription<String> _errorsSub;
  late final StreamSubscription<void> _closedSub;

  final List<String> _finishedParts = [];
  String _currentPart = '';
  int? _activeTurnOrder;
  bool _isListening = false;
  bool _isStarting = false;
  bool _isStopRequested = false;
  bool _isReading = false;
  bool _isDisposed = false;
  String? _errorMessage;

  /// Every turn said so far, including the one still being transcribed.
  List<String> get transcriptParts => [
    ..._finishedParts,
    if (_currentPart.trim().isNotEmpty) _currentPart.trim(),
  ];

  /// Continuous transcript with turns joined by a space.
  String get transcript => transcriptParts.join(' ');

  bool get hasTranscript => transcriptParts.isNotEmpty;
  bool get isListening => _isListening;
  bool get isReading => _isReading;
  String? get errorMessage => _errorMessage;

  Future<void> startListening() async {
    if (_isDisposed || _isListening || _isStarting) return;
    _isStarting = true;
    _isStopRequested = false;
    _errorMessage = null;
    _activeTurnOrder = null;

    final startError = await _speech.start();
    _isStarting = false;

    if (_isDisposed || _isStopRequested) {
      if (startError == null) {
        unawaited(_speech.stop());
      }
      return;
    }

    if (startError != null) {
      _errorMessage = startError;
      _isListening = false;
      notifyListeners();
      return;
    }

    _isListening = true;
    notifyListeners();
  }

  @override
  void dispose() {
    _isDisposed = true;
    _isStopRequested = true;
    unawaited(_turnsSub.cancel());
    unawaited(_errorsSub.cancel());
    unawaited(_closedSub.cancel());
    unawaited(_speech.dispose());
    super.dispose();
  }

  /// Flushes the active realtime session and keeps whatever words were heard
  /// even if no final turn arrives before teardown.
  Future<void> stopListening() async {
    _isStopRequested = true;
    if (_isListening) {
      await _speech.stop();
    }
    _finishCurrentPart();
    _activeTurnOrder = null;
    _isListening = false;
    if (!_isDisposed) {
      notifyListeners();
    }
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

  void _onTurn(SpeechTurn turn) {
    if (_isDisposed) return;
    final words = turn.transcript.trim();
    if (_activeTurnOrder != null && turn.turnOrder != _activeTurnOrder) {
      _finishCurrentPart();
    }
    _activeTurnOrder = turn.turnOrder;
    // ForceEndpoint on a quiet stream can emit an empty final turn; keep
    // whatever partial words were already shown rather than wiping them.
    if (words.isNotEmpty) {
      _currentPart = words;
    }
    if (turn.isEndOfTurn) {
      _finishCurrentPart();
      _activeTurnOrder = null;
    }
    notifyListeners();
  }

  void _onError(String message) {
    if (_isDisposed) return;
    _finishCurrentPart();
    _activeTurnOrder = null;
    _errorMessage = message;
    _isListening = false;
    notifyListeners();
  }

  void _onClosed() {
    if (_isDisposed || _isStopRequested || !_isListening) return;
    _finishCurrentPart();
    _activeTurnOrder = null;
    _errorMessage ??= 'Suara tidak terbaca';
    _isListening = false;
    notifyListeners();
  }

  void _finishCurrentPart() {
    final finishedPart = _currentPart.trim();
    if (finishedPart.isNotEmpty) {
      _finishedParts.add(finishedPart);
    }
    _currentPart = '';
  }
}
