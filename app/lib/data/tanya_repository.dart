import '../model/tanya_answer.dart';
import 'api_client.dart';

/// Tanya (§7.8, Pro). The server picks one of five query functions, runs it
/// in code and returns the figures with the model's wording.
class TanyaRepository {
  TanyaRepository(this._apiClient);

  final ApiClient _apiClient;

  /// [history] carries the sliding window of recent Q&A turns for multi-turn
  /// follow-ups; [previousQuestion] stays for backward compatibility.
  Future<TanyaAnswer> ask(
    String question, {
    String? previousQuestion,
    List<Map<String, String>> history = const [],
  }) async {
    final body = await _apiClient.post(
      '/ai/ask',
      body: {
        'question': question,
        'previousQuestion': ?previousQuestion,
        if (history.isNotEmpty) 'history': history,
      },
    );
    return TanyaAnswer.fromJson(body as Map<String, Object?>);
  }
}
