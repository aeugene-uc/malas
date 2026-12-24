import 'dart:async';

import 'package:malas/data/realtime_speech_session.dart';

/// Stands in for [AssemblyAiSpeechSession] in unit and widget tests.
class FakeSpeech implements SpeechSession {
  String? startError;
  Completer<String?>? startGate;
  void Function()? onStop;
  int startCount = 0;
  int stopCount = 0;
  int disposeCount = 0;

  final StreamController<SpeechTurn> _turnsController =
      StreamController<SpeechTurn>.broadcast(sync: true);
  final StreamController<String> _errorsController =
      StreamController<String>.broadcast(sync: true);
  final StreamController<void> _closedController =
      StreamController<void>.broadcast(sync: true);

  @override
  Stream<SpeechTurn> get turns => _turnsController.stream;

  @override
  Stream<String> get errors => _errorsController.stream;

  @override
  Stream<void> get closed => _closedController.stream;

  @override
  Future<String?> start() async {
    startCount++;
    if (startGate != null) {
      return startGate!.future;
    }
    return startError;
  }

  @override
  Future<void> stop() async {
    stopCount++;
    onStop?.call();
  }

  @override
  Future<void> dispose() async {
    disposeCount++;
    await _turnsController.close();
    await _errorsController.close();
    await _closedController.close();
  }

  void hear(String words, {required bool isFinal, int turnOrder = 0}) {
    _turnsController.add(
      SpeechTurn(
        turnOrder: turnOrder,
        transcript: words,
        isEndOfTurn: isFinal,
      ),
    );
  }

  void reportError(String message) => _errorsController.add(message);

  void reportUnexpectedClose() => _closedController.add(null);
}
