package id.deepede.malas

import android.content.Context
import android.media.AudioManager
import android.os.Build
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.MethodChannel

class MainActivity : FlutterActivity() {
    private val mutedStreams = mutableSetOf<Int>()

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        MethodChannel(flutterEngine.dartExecutor.binaryMessenger, CHANNEL)
            .setMethodCallHandler { call, result ->
                when (call.method) {
                    "muteBeep" -> {
                        muteRecognitionBeep()
                        result.success(null)
                    }
                    "unmuteBeep" -> {
                        unmuteRecognitionBeep()
                        result.success(null)
                    }
                    else -> result.notImplemented()
                }
            }
    }

    override fun onPause() {
        unmuteRecognitionBeep()
        super.onPause()
    }

    override fun onDestroy() {
        unmuteRecognitionBeep()
        super.onDestroy()
    }

    private fun muteRecognitionBeep() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        for (stream in BEEP_STREAMS) {
            if (!mutedStreams.contains(stream) && !audioManager.isStreamMute(stream)) {
                try {
                    audioManager.adjustStreamVolume(stream, AudioManager.ADJUST_MUTE, 0)
                    mutedStreams.add(stream)
                } catch (_: SecurityException) {
                    // Some OEMs restrict muting system/notification in DND mode; skip safely.
                }
            }
        }
    }

    private fun unmuteRecognitionBeep() {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M || mutedStreams.isEmpty()) return
        val audioManager = getSystemService(Context.AUDIO_SERVICE) as? AudioManager ?: return
        val toRestore = mutedStreams.toList()
        mutedStreams.clear()
        for (stream in toRestore) {
            try {
                audioManager.adjustStreamVolume(stream, AudioManager.ADJUST_UNMUTE, 0)
            } catch (_: SecurityException) {
                // Ignore if OEM blocks adjusting stream volume in DND mode.
            }
        }
    }

    companion object {
        private const val CHANNEL = "id.deepede.malas/speech_audio"
        private val BEEP_STREAMS = intArrayOf(
            AudioManager.STREAM_MUSIC,
            AudioManager.STREAM_NOTIFICATION,
            AudioManager.STREAM_SYSTEM,
        )
    }
}
