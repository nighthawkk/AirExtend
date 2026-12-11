"""
Streams default Windows speaker output (WASAPI loopback) as continuous raw s16le 48kHz stereo PCM
to stdout, emitting silence frames when Windows speakers are idle so WebRTC A/V clocks stay synced.
Requires: pip install PyAudioWPatch
"""
import audioop
import sys
import threading
import time
import pyaudiowpatch as pyaudio

TARGET_RATE = 48000
TARGET_CHANNELS = 2
CHUNK_FRAMES = 960  # 20ms at 48kHz
CHUNK_BYTES = CHUNK_FRAMES * TARGET_CHANNELS * 2  # 3840 bytes
SILENCE_CHUNK = b"\x00" * CHUNK_BYTES


def main() -> int:
    p = pyaudio.PyAudio()
    stream = None
    try:
        wasapi_info = p.get_host_api_info_by_type(pyaudio.paWASAPI)
        default_speakers = p.get_device_info_by_index(wasapi_info["defaultOutputDevice"])

        if not default_speakers.get("isLoopbackDevice", False):
            for loopback in p.get_loopback_device_info_generator():
                if default_speakers["name"] in loopback["name"]:
                    default_speakers = loopback
                    break

        if not default_speakers.get("isLoopbackDevice", False):
            sys.stderr.write("No WASAPI loopback device found.\n")
            return 2

        dev_rate = int(default_speakers.get("defaultSampleRate", TARGET_RATE)) or TARGET_RATE
        dev_channels = min(2, int(default_speakers.get("maxInputChannels", TARGET_CHANNELS)) or TARGET_CHANNELS)
        sys.stderr.write(
            f"WASAPI loopback: {default_speakers['name']} ({dev_rate}Hz, {dev_channels}ch -> 48000Hz, 2ch)\n"
        )
        sys.stderr.flush()

        pcm_buf = bytearray()
        buf_lock = threading.Lock()
        rate_state = None
        logged_signal = False

        def callback(in_data, frame_count, time_info, status):
            nonlocal rate_state, logged_signal
            data = in_data
            if not logged_signal:
                peak = audioop.max(data, 2)
                if peak > 25:
                    logged_signal = True
                    sys.stderr.write(f"WASAPI audio signal active (peak={peak})\n")
                    sys.stderr.flush()
            if dev_channels == 1:
                data = audioop.tostereo(data, 2, 1.0, 1.0)
            if dev_rate != TARGET_RATE:
                data, rate_state = audioop.ratecv(data, 2, TARGET_CHANNELS, dev_rate, TARGET_RATE, rate_state)
            with buf_lock:
                pcm_buf.extend(data)
                # Cap buffered audio to ~200ms to prevent drift
                max_buf = CHUNK_BYTES * 10
                if len(pcm_buf) > max_buf:
                    del pcm_buf[: len(pcm_buf) - max_buf]
            return (None, pyaudio.paContinue)

        dev_chunk = max(256, int(dev_rate * 0.02))
        stream = p.open(
            format=pyaudio.paInt16,
            channels=dev_channels,
            rate=dev_rate,
            input=True,
            input_device_index=default_speakers["index"],
            frames_per_buffer=dev_chunk,
            stream_callback=callback,
        )
        stream.start_stream()

        next_tick = time.perf_counter()
        while stream.is_active():
            next_tick += 0.02
            with buf_lock:
                if len(pcm_buf) >= CHUNK_BYTES:
                    out_chunk = bytes(pcm_buf[:CHUNK_BYTES])
                    del pcm_buf[:CHUNK_BYTES]
                else:
                    out_chunk = SILENCE_CHUNK
            try:
                sys.stdout.buffer.write(out_chunk)
                sys.stdout.buffer.flush()
            except BrokenPipeError:
                return 0
            sleep_for = next_tick - time.perf_counter()
            if sleep_for > 0:
                time.sleep(sleep_for)
            elif sleep_for < -0.1:
                next_tick = time.perf_counter()
        return 0
    except KeyboardInterrupt:
        return 0
    finally:
        if stream is not None:
            try:
                stream.stop_stream()
                stream.close()
            except Exception:
                pass
        p.terminate()


if __name__ == "__main__":
    raise SystemExit(main())
