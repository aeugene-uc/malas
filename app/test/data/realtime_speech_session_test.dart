import 'dart:async';
import 'dart:convert';
import 'dart:io';
import 'dart:typed_data';

import 'package:dio/dio.dart';
import 'package:flutter_test/flutter_test.dart';
import 'package:malas/data/api_client.dart';
import 'package:malas/data/draft_repository.dart';
import 'package:malas/data/mock_bodies.dart';
import 'package:malas/data/realtime_speech_session.dart';

import '../support/recording_adapter.dart';

class _FakePcmRecorder extends PcmAudioRecorder {
  bool isPermissionGranted = true;
  bool isStartOk = true;
  int startCount = 0;
  int stopCount = 0;
  final StreamController<Uint8List> controller =
      StreamController<Uint8List>.broadcast();

  @override
  Stream<Uint8List> get chunks => controller.stream;

  @override
  Future<bool> requestPermission() async => isPermissionGranted;

  @override
  Future<bool> start() async {
    startCount++;
    return isStartOk;
  }

  @override
  Future<void> stop() async {
    stopCount++;
  }
}

void main() {
  test('buildsAssemblyAiV3UriForIndonesianRealtimeAgent', () {
    final uri = buildAssemblyAiUri('temp-token-abc');

    expect(uri.scheme, 'wss');
    expect(uri.host, 'streaming.assemblyai.com');
    expect(uri.path, '/v3/ws');
    expect(uri.queryParameters, {
      'sample_rate': '16000',
      'speech_model': 'assemblyai-stt-3-7-realtime-agent',
      'language_codes': 'id',
      'token': 'temp-token-abc',
    });
  });

  test('parsesBeginTurnTerminationAndErrorFrames', () {
    expect(parseAssemblyAiEvent('{"type":"Begin","id":"s1"}'), isA<AssemblyAiBeginEvent>());
    expect(parseAssemblyAiEvent('{"type":"Termination"}'), isA<AssemblyAiTerminationEvent>());
    expect(
      parseAssemblyAiEvent('{"type":"Error","error":"bad audio"}'),
      isA<AssemblyAiErrorEvent>(),
    );
    expect(parseAssemblyAiEvent('{"type":"SpeechStarted"}'), isNull);
    expect(parseAssemblyAiEvent('not-json'), isNull);

    final turnEvent = parseAssemblyAiEvent(
      jsonEncode({
        'type': 'Turn',
        'turn_order': 2,
        'end_of_turn': true,
        'transcript': 'Jual kopi 5 gelas.',
      }),
    );
    expect(turnEvent, isA<AssemblyAiTurnEvent>());
    final turn = (turnEvent! as AssemblyAiTurnEvent).turn;
    expect(turn.turnOrder, 2);
    expect(turn.isEndOfTurn, isTrue);
    expect(turn.transcript, 'Jual kopi 5 gelas.');
  });

  test('streamsPcmChunksReceivesTurnsAndTerminatesCleanly', () async {
    final server = await HttpServer.bind(InternetAddress.loopbackIPv4, 0);
    addTearDown(server.close);

    final receivedBinary = <List<int>>[];
    final receivedControls = <Map<String, Object?>>[];
    Uri? seenAssemblyUri;

    server.listen((request) async {
      final ws = await WebSocketTransformer.upgrade(request);
      ws.add(jsonEncode({'type': 'Begin', 'id': 'sess-1'}));
      ws.listen((message) {
        if (message is List<int>) {
          receivedBinary.add(message);
          ws.add(
            jsonEncode({
              'type': 'Turn',
              'turn_order': 0,
              'end_of_turn': false,
              'transcript': 'Jual es teh',
            }),
          );
        } else if (message is String) {
          final parsed = jsonDecode(message) as Map<String, Object?>;
          receivedControls.add(parsed);
          if (parsed['type'] == 'ForceEndpoint') {
            ws.add(
              jsonEncode({
                'type': 'Turn',
                'turn_order': 0,
                'end_of_turn': true,
                'transcript': 'Jual es teh 3 gelas.',
              }),
            );
          } else if (parsed['type'] == 'Terminate') {
            ws.add(jsonEncode({'type': 'Termination'}));
            unawaited(ws.close());
          }
        }
      });
    });

    final adapter = RecordingAdapter(bodiesByRoute: mockBodiesByRoute);
    final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = adapter;
    final recorder = _FakePcmRecorder();
    addTearDown(recorder.controller.close);

    final session = AssemblyAiSpeechSession(
      draftRepository: DraftRepository(ApiClient(dio)),
      audioRecorder: recorder,
      connectWebSocket: (uri) {
        seenAssemblyUri = uri;
        return WebSocket.connect('ws://127.0.0.1:${server.port}/ws');
      },
    );
    addTearDown(session.dispose);

    final turns = <SpeechTurn>[];
    final sub = session.turns.listen(turns.add);
    addTearDown(sub.cancel);

    final startError = await session.start();
    expect(startError, isNull);
    expect(seenAssemblyUri?.queryParameters['token'], 'mock-speech-token');
    expect(seenAssemblyUri?.queryParameters['language_codes'], 'id');
    expect(
      seenAssemblyUri?.queryParameters['speech_model'],
      'assemblyai-stt-3-7-realtime-agent',
    );
    expect(recorder.startCount, 1);

    recorder.controller.add(Uint8List.fromList([1, 2, 3, 4]));
    await Future<void>.delayed(const Duration(milliseconds: 50));

    await session.stop();

    expect(receivedBinary, [
      [1, 2, 3, 4],
    ]);
    expect(
      receivedControls.map((control) => control['type']).toList(),
      ['ForceEndpoint', 'Terminate'],
    );
    expect(turns.map((turn) => (turn.transcript, turn.isEndOfTurn)).toList(), [
      ('Jual es teh', false),
      ('Jual es teh 3 gelas.', true),
    ]);
    expect(recorder.stopCount, 1);
  });

  test('returnsMicrophoneUnavailableWhenPermissionIsDenied', () async {
    final adapter = RecordingAdapter(bodiesByRoute: mockBodiesByRoute);
    final dio = Dio(BaseOptions(baseUrl: 'http://mock'))
      ..httpClientAdapter = adapter;
    final recorder = _FakePcmRecorder()..isPermissionGranted = false;
    addTearDown(recorder.controller.close);

    final session = AssemblyAiSpeechSession(
      draftRepository: DraftRepository(ApiClient(dio)),
      audioRecorder: recorder,
    );
    addTearDown(session.dispose);

    expect(await session.start(), 'Mikrofon tidak tersedia');
    expect(recorder.startCount, 0);
  });
}
