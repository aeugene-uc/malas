import 'package:flutter_test/flutter_test.dart';
import 'package:speech_to_text/speech_recognition_error.dart';
import 'package:speech_to_text/speech_recognition_result.dart';
import 'package:speech_to_text/speech_to_text.dart';

/// Stands in for the platform recogniser. A test says what was heard.
class FakeSpeech extends Fake implements SpeechToText {
  bool isMicrophoneAvailable = true;
  int listenCount = 0;
  bool _isInitialized = false;
  SpeechResultListener? _onResult;

  @override
  SpeechStatusListener? statusListener;

  @override
  SpeechErrorListener? errorListener;

  @override
  Future<bool> initialize({
    SpeechErrorListener? onError,
    SpeechStatusListener? onStatus,
    dynamic debugLogging = false,
    Duration finalTimeout = SpeechToText.defaultFinalTimeout,
    List<SpeechConfigOption>? options,
  }) async {
    // Like the plugin, one recogniser serves the whole app and keeps the
    // listeners of the first initialize that worked.
    if (_isInitialized) return true;
    statusListener = onStatus;
    errorListener = onError;
    _isInitialized = isMicrophoneAvailable;
    return isMicrophoneAvailable;
  }

  @override
  Future<dynamic> listen({
    SpeechResultListener? onResult,
    Duration? listenFor,
    Duration? pauseFor,
    String? localeId,
    SpeechSoundLevelChange? onSoundLevelChange,
    dynamic cancelOnError = false,
    dynamic partialResults = true,
    dynamic onDevice = false,
    ListenMode listenMode = ListenMode.confirmation,
    dynamic sampleRate = 0,
    SpeechListenOptions? listenOptions,
  }) async {
    listenCount++;
    _onResult = onResult;
  }

  @override
  Future<void> stop() async {}

  void hear(String words, {required bool isFinal}) {
    final resultType = isFinal ? ResultType.finalResult : ResultType.partial;
    _onResult!(
      SpeechRecognitionResult([
        SpeechRecognitionWords(words, null, 1),
      ], resultType.value),
    );
  }

  void reportStatus(String status) => statusListener!(status);

  void reportError(String errorMsg) =>
      errorListener!(SpeechRecognitionError(errorMsg, true));
}
