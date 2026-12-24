import 'dart:async';
import 'dart:convert';
import 'dart:io';

import 'package:flutter/services.dart';

import 'api_client.dart';
import 'draft_repository.dart';

const String assemblyAiWsUrl = 'wss://streaming.assemblyai.com/v3/ws';
const String assemblyAiSpeechModel = 'assemblyai-stt-3-7-realtime-agent';
const String assemblyAiLanguageCode = 'id';
const int assemblyAiSampleRate = 16000;

const Duration _connectTimeout = Duration(seconds: 10);
const Duration _terminateWait = Duration(milliseconds: 600);

/// One turn update from AssemblyAI Streaming v3. Each event for the same
/// [turnOrder] carries the full text heard in that turn so far.
class SpeechTurn {
  const SpeechTurn({
    required this.turnOrder,
    required this.transcript,
    required this.isEndOfTurn,
  });

  final int turnOrder;
  final String transcript;
  final bool isEndOfTurn;
}

/// A realtime speech-to-text stream driven by [BicaraViewModel].
abstract class SpeechSession {
  Stream<SpeechTurn> get turns;
  Stream<String> get errors;
  Stream<void> get closed;

  /// Returns null once streaming starts, or an Indonesian message when it
  /// could not start.
  Future<String?> start();

  Future<void> stop();
  Future<void> dispose();
}

/// Streams 16 kHz mono 16-bit PCM frames from Android's AudioRecord.
class PcmAudioRecorder {
  const PcmAudioRecorder();

  static const _methods = MethodChannel('id.deepede.malas/pcm_audio');
  static const _stream = EventChannel('id.deepede.malas/pcm_audio_stream');

  Stream<Uint8List> get chunks => _stream
      .receiveBroadcastStream()
      .where((event) => event is Uint8List)
      .cast<Uint8List>();

  Future<bool> requestPermission() async {
    try {
      return await _methods.invokeMethod<bool>('requestPermission') ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }

  Future<bool> start() async {
    try {
      return await _methods.invokeMethod<bool>('start') ?? false;
    } on MissingPluginException {
      return false;
    } on PlatformException {
      return false;
    }
  }

  Future<void> stop() async {
    try {
      await _methods.invokeMethod<void>('stop');
    } on MissingPluginException {
      // No native audio channel in unit tests or non-Android hosts.
    } on PlatformException {
      // Best-effort teardown so stop always completes.
    }
  }
}

typedef WebSocketConnector = Future<WebSocket> Function(Uri uri);

/// Streams live microphone audio directly to AssemblyAI Streaming v3 using a
/// short-lived token minted by the MALAS backend.
class AssemblyAiSpeechSession implements SpeechSession {
  AssemblyAiSpeechSession({
    required this._draftRepository,
    PcmAudioRecorder? audioRecorder,
    WebSocketConnector? connectWebSocket,
  }) : _audio = audioRecorder ?? const PcmAudioRecorder(),
       _connectWebSocket = connectWebSocket ?? _defaultConnect;

  final DraftRepository _draftRepository;
  final PcmAudioRecorder _audio;
  final WebSocketConnector _connectWebSocket;

  final StreamController<SpeechTurn> _turnsController =
      StreamController<SpeechTurn>.broadcast();
  final StreamController<String> _errorsController =
      StreamController<String>.broadcast();
  final StreamController<void> _closedController =
      StreamController<void>.broadcast();

  WebSocket? _socket;
  StreamSubscription<Object?>? _socketSub;
  StreamSubscription<Uint8List>? _audioSub;
  Completer<void>? _terminationCompleter;
  bool _isStopping = false;
  bool _isDisposed = false;

  @override
  Stream<SpeechTurn> get turns => _turnsController.stream;

  @override
  Stream<String> get errors => _errorsController.stream;

  @override
  Stream<void> get closed => _closedController.stream;

  @override
  Future<String?> start() async {
    if (_isDisposed) return 'Suara tidak terbaca';
    _isStopping = false;

    final hasPermission = await _audio.requestPermission();
    if (!hasPermission) return 'Mikrofon tidak tersedia';
    if (_isDisposed || _isStopping) return null;

    final SpeechToken speechToken;
    try {
      speechToken = await _draftRepository.fetchSpeechToken();
    } on ApiException catch (error) {
      return error.message;
    }
    if (_isDisposed || _isStopping) return null;

    final WebSocket socket;
    try {
      socket = await _connectWebSocket(
        buildAssemblyAiUri(speechToken.token),
      ).timeout(_connectTimeout);
    } on Object {
      return 'Suara tidak terbaca';
    }

    if (_isDisposed || _isStopping) {
      await _closeQuietly(socket);
      return null;
    }

    _socket = socket;
    _terminationCompleter = Completer<void>();
    _socketSub = socket.listen(
      _handleSocketMessage,
      onError: (_) => _handleUnexpectedEnd(isError: true),
      onDone: () => _handleUnexpectedEnd(isError: false),
      cancelOnError: true,
    );

    // Subscribe before starting native capture so the platform EventSink is
    // registered before the recorder thread emits its first frame.
    _audioSub = _audio.chunks.listen(_sendAudioChunk);
    final isRecordingStarted = await _audio.start();
    if (!isRecordingStarted) {
      await stop();
      return 'Mikrofon tidak tersedia';
    }
    return null;
  }

  @override
  Future<void> stop() async {
    _isStopping = true;
    await _stopAudio();

    final socket = _socket;
    final termination = _terminationCompleter;
    if (socket != null && socket.readyState == WebSocket.open) {
      try {
        socket.add(jsonEncode(const {'type': 'ForceEndpoint'}));
        socket.add(jsonEncode(const {'type': 'Terminate'}));
      } on Object {
        // Socket may already be closing on a dropped network.
      }
      if (termination != null && !termination.isCompleted) {
        await termination.future.timeout(
          _terminateWait,
          onTimeout: () {},
        );
      }
    }

    await _teardownSocket();
  }

  @override
  Future<void> dispose() async {
    if (_isDisposed) return;
    _isDisposed = true;
    await stop();
    await _turnsController.close();
    await _errorsController.close();
    await _closedController.close();
  }

  void _sendAudioChunk(Uint8List chunk) {
    final socket = _socket;
    if (_isStopping || socket == null || socket.readyState != WebSocket.open) {
      return;
    }
    if (chunk.isEmpty) return;
    try {
      socket.add(chunk);
    } on Object {
      _handleUnexpectedEnd(isError: true);
    }
  }

  void _handleSocketMessage(Object? rawMessage) {
    final event = parseAssemblyAiEvent(rawMessage);
    if (event == null) return;
    switch (event) {
      case AssemblyAiTurnEvent(:final turn):
        if (!_turnsController.isClosed) _turnsController.add(turn);
      case AssemblyAiTerminationEvent():
        if (_terminationCompleter != null &&
            !_terminationCompleter!.isCompleted) {
          _terminationCompleter!.complete();
        }
      case AssemblyAiErrorEvent():
        _handleUnexpectedEnd(isError: true);
      case AssemblyAiBeginEvent():
        break;
    }
  }

  void _handleUnexpectedEnd({required bool isError}) {
    if (_terminationCompleter != null && !_terminationCompleter!.isCompleted) {
      _terminationCompleter!.complete();
    }
    if (_isStopping || _isDisposed) return;
    _isStopping = true;
    unawaited(_stopAudio());
    unawaited(_teardownSocket());
    if (isError && !_errorsController.isClosed) {
      _errorsController.add('Suara tidak terbaca');
    } else if (!_closedController.isClosed) {
      _closedController.add(null);
    }
  }

  Future<void> _stopAudio() async {
    final sub = _audioSub;
    _audioSub = null;
    await sub?.cancel();
    await _audio.stop();
  }

  Future<void> _teardownSocket() async {
    final sub = _socketSub;
    _socketSub = null;
    await sub?.cancel();
    final socket = _socket;
    _socket = null;
    _terminationCompleter = null;
    if (socket != null) {
      await _closeQuietly(socket);
    }
  }
}

Future<WebSocket> _defaultConnect(Uri uri) => WebSocket.connect(uri.toString());

Future<void> _closeQuietly(WebSocket socket) async {
  try {
    await socket.close();
  } on Object {
    // Ignore errors while closing an already dropped socket.
  }
}

/// Builds the AssemblyAI Streaming v3 WebSocket URI pinned to Indonesian on
/// `assemblyai-stt-3-7-realtime-agent`.
Uri buildAssemblyAiUri(String token) {
  return Uri.parse(assemblyAiWsUrl).replace(
    queryParameters: {
      'sample_rate': '$assemblyAiSampleRate',
      'speech_model': assemblyAiSpeechModel,
      'language_codes': assemblyAiLanguageCode,
      'token': token,
    },
  );
}

sealed class AssemblyAiEvent {
  const AssemblyAiEvent();
}

class AssemblyAiBeginEvent extends AssemblyAiEvent {
  const AssemblyAiBeginEvent();
}

class AssemblyAiTurnEvent extends AssemblyAiEvent {
  const AssemblyAiTurnEvent(this.turn);

  final SpeechTurn turn;
}

class AssemblyAiTerminationEvent extends AssemblyAiEvent {
  const AssemblyAiTerminationEvent();
}

class AssemblyAiErrorEvent extends AssemblyAiEvent {
  const AssemblyAiErrorEvent(this.message);

  final String message;
}

/// Parses one JSON frame from AssemblyAI v3 into a typed event. Returns null
/// for non-text frames or informational events such as `SpeechStarted`.
AssemblyAiEvent? parseAssemblyAiEvent(Object? rawMessage) {
  if (rawMessage is! String) return null;
  final Object? decoded;
  try {
    decoded = jsonDecode(rawMessage);
  } on FormatException {
    return null;
  }
  if (decoded is! Map<Object?, Object?>) return null;
  final type = decoded['type'];
  return switch (type) {
    'Begin' => const AssemblyAiBeginEvent(),
    'Termination' => const AssemblyAiTerminationEvent(),
    'Error' => AssemblyAiErrorEvent(
      decoded['error'] is String ? decoded['error'] as String : 'error',
    ),
    'Turn' => _parseTurnEvent(decoded),
    _ => null,
  };
}

AssemblyAiTurnEvent? _parseTurnEvent(Map<Object?, Object?> map) {
  final rawOrder = map['turn_order'];
  final rawTranscript = map['transcript'];
  final rawEndOfTurn = map['end_of_turn'];
  if (rawOrder is! num || rawTranscript is! String || rawEndOfTurn is! bool) {
    return null;
  }
  return AssemblyAiTurnEvent(
    SpeechTurn(
      turnOrder: rawOrder.toInt(),
      transcript: rawTranscript,
      isEndOfTurn: rawEndOfTurn,
    ),
  );
}
