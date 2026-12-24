package id.deepede.malas

import android.Manifest
import android.content.pm.PackageManager
import android.media.AudioFormat
import android.media.AudioRecord
import android.media.MediaRecorder
import android.os.Build
import android.os.Handler
import android.os.Looper
import io.flutter.embedding.android.FlutterActivity
import io.flutter.embedding.engine.FlutterEngine
import io.flutter.plugin.common.EventChannel
import io.flutter.plugin.common.MethodChannel
import java.util.concurrent.atomic.AtomicBoolean

class MainActivity : FlutterActivity() {
    private val mainHandler = Handler(Looper.getMainLooper())
    private val isRecording = AtomicBoolean(false)

    @Volatile
    private var eventSink: EventChannel.EventSink? = null
    private var audioRecord: AudioRecord? = null
    private var recordingThread: Thread? = null
    private var pendingPermissionResult: MethodChannel.Result? = null

    override fun configureFlutterEngine(flutterEngine: FlutterEngine) {
        super.configureFlutterEngine(flutterEngine)
        val messenger = flutterEngine.dartExecutor.binaryMessenger

        MethodChannel(messenger, METHOD_CHANNEL).setMethodCallHandler { call, result ->
            when (call.method) {
                "requestPermission" -> requestRecordPermission(result)
                "start" -> result.success(startRecording())
                "stop" -> {
                    stopRecording()
                    result.success(null)
                }
                else -> result.notImplemented()
            }
        }

        EventChannel(messenger, STREAM_CHANNEL).setStreamHandler(
            object : EventChannel.StreamHandler {
                override fun onListen(arguments: Any?, events: EventChannel.EventSink?) {
                    eventSink = events
                }

                override fun onCancel(arguments: Any?) {
                    eventSink = null
                    stopRecording()
                }
            },
        )
    }

    override fun onRequestPermissionsResult(
        requestCode: Int,
        permissions: Array<out String>,
        grantResults: IntArray,
    ) {
        if (requestCode == RECORD_AUDIO_REQUEST_CODE) {
            val granted = grantResults.isNotEmpty() &&
                grantResults[0] == PackageManager.PERMISSION_GRANTED
            pendingPermissionResult?.success(granted)
            pendingPermissionResult = null
            return
        }
        super.onRequestPermissionsResult(requestCode, permissions, grantResults)
    }

    override fun onDestroy() {
        stopRecording()
        super.onDestroy()
    }

    private fun hasRecordPermission(): Boolean {
        if (Build.VERSION.SDK_INT < Build.VERSION_CODES.M) return true
        return checkSelfPermission(Manifest.permission.RECORD_AUDIO) ==
            PackageManager.PERMISSION_GRANTED
    }

    private fun requestRecordPermission(result: MethodChannel.Result) {
        if (hasRecordPermission()) {
            result.success(true)
            return
        }
        pendingPermissionResult?.success(false)
        pendingPermissionResult = result
        requestPermissions(arrayOf(Manifest.permission.RECORD_AUDIO), RECORD_AUDIO_REQUEST_CODE)
    }

    private fun startRecording(): Boolean {
        if (!hasRecordPermission()) return false
        stopRecording()

        val minBufferSize = AudioRecord.getMinBufferSize(
            SAMPLE_RATE,
            CHANNEL_CONFIG,
            AUDIO_FORMAT,
        )
        if (minBufferSize <= 0) return false
        val bufferSize = maxOf(minBufferSize * 2, CHUNK_BYTES * 2)

        val record = createAudioRecord(bufferSize) ?: return false
        try {
            record.startRecording()
        } catch (_: IllegalStateException) {
            record.release()
            return false
        }
        if (record.recordingState != AudioRecord.RECORDSTATE_RECORDING) {
            record.release()
            return false
        }

        audioRecord = record
        isRecording.set(true)
        val thread = Thread(
            { streamPcmLoop(record) },
            "malas-pcm-recorder",
        ).apply { isDaemon = true }
        recordingThread = thread
        thread.start()
        return true
    }

    private fun createAudioRecord(bufferSize: Int): AudioRecord? {
        for (source in AUDIO_SOURCES) {
            val candidate = try {
                AudioRecord(source, SAMPLE_RATE, CHANNEL_CONFIG, AUDIO_FORMAT, bufferSize)
            } catch (_: SecurityException) {
                return null
            } catch (_: IllegalArgumentException) {
                continue
            }
            if (candidate.state == AudioRecord.STATE_INITIALIZED) {
                return candidate
            }
            candidate.release()
        }
        return null
    }

    private fun streamPcmLoop(record: AudioRecord) {
        val chunk = ByteArray(CHUNK_BYTES)
        var offset = 0
        while (isRecording.get()) {
            val bytesRead = try {
                record.read(chunk, offset, CHUNK_BYTES - offset)
            } catch (_: IllegalStateException) {
                break
            }
            if (bytesRead < 0) break
            if (bytesRead == 0) continue
            offset += bytesRead
            if (offset >= CHUNK_BYTES) {
                val frame = chunk.copyOf(offset)
                offset = 0
                mainHandler.post { eventSink?.success(frame) }
            }
        }
        if (offset > 0) {
            val tail = chunk.copyOf(offset)
            mainHandler.post { eventSink?.success(tail) }
        }
    }

    private fun stopRecording() {
        isRecording.set(false)
        val record = audioRecord
        audioRecord = null
        if (record != null) {
            try {
                if (record.recordingState == AudioRecord.RECORDSTATE_RECORDING) {
                    record.stop()
                }
            } catch (_: IllegalStateException) {
                // Already stopped.
            }
            record.release()
        }
        val thread = recordingThread
        recordingThread = null
        if (thread != null && thread !== Thread.currentThread()) {
            try {
                thread.join(300)
            } catch (_: InterruptedException) {
                Thread.currentThread().interrupt()
            }
        }
    }

    companion object {
        private const val METHOD_CHANNEL = "id.deepede.malas/pcm_audio"
        private const val STREAM_CHANNEL = "id.deepede.malas/pcm_audio_stream"
        private const val RECORD_AUDIO_REQUEST_CODE = 4102
        private const val SAMPLE_RATE = 16000
        private const val CHANNEL_CONFIG = AudioFormat.CHANNEL_IN_MONO
        private const val AUDIO_FORMAT = AudioFormat.ENCODING_PCM_16BIT
        // 100 ms of 16 kHz mono 16-bit PCM (AssemblyAI recommends 50-1000 ms chunks).
        private const val CHUNK_BYTES = 3200
        private val AUDIO_SOURCES = intArrayOf(
            MediaRecorder.AudioSource.VOICE_RECOGNITION,
            MediaRecorder.AudioSource.MIC,
        )
    }
}
