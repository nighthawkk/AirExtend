import math
import os
import subprocess
import sys
import wave
from pathlib import Path
import cv2
import numpy as np

DEMO_DIR = Path(__file__).resolve().parent
ASSETS_DIR = DEMO_DIR / "assets"
WORK_DIR = DEMO_DIR / "work"
PREVIEWS_DIR = DEMO_DIR / "previews"

FPS = 60
DURATION = 32.0
XFADE = 0.35
SAMPLE_RATE = 48000

SCENE_SPANS = [
    ("scene1", 4.35),
    ("scene2", 6.35),
    ("scene3", 6.35),
    ("scene4", 6.35),
    ("scene5", 5.35),
    ("scene6", 5.00),
]

FONT_BOLD = "C\\:/Windows/Fonts/segoeuib.ttf"
FONT_REG = "C\\:/Windows/Fonts/segoeui.ttf"


def find_ffmpeg() -> str:
    local_app = os.environ.get("LOCALAPPDATA", "")
    pkg_root = Path(local_app) / "Microsoft" / "WinGet" / "Packages"
    if pkg_root.exists():
        for exe in pkg_root.rglob("ffmpeg.exe"):
            return str(exe)
    return "ffmpeg"


def find_ffprobe(ffmpeg_path: str) -> str:
    p = Path(ffmpeg_path)
    probe = p.with_name("ffprobe.exe")
    return str(probe) if probe.exists() else "ffprobe"


def ease_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 1.0 - (1.0 - t) ** 3


def ease_in_out_cubic(t: float) -> float:
    t = max(0.0, min(1.0, t))
    return 4 * t * t * t if t < 0.5 else 1.0 - ((-2 * t + 2) ** 3) / 2.0


def synthesize_soundtrack(wav_path: Path) -> np.ndarray:
    """Synthesize a punchy 32s 120 BPM electronic trailer track and return 60fps amplitude envelope."""
    n_samples = int(DURATION * SAMPLE_RATE)
    t = np.arange(n_samples, dtype=np.float64) / SAMPLE_RATE

    # Chord progression every 2s: Am -> F -> C -> G (2 bars per chord = 8s cycle)
    chords = [
        [220.00, 261.63, 329.63, 440.00],  # Am
        [174.61, 220.00, 261.63, 349.23],  # F
        [130.81, 196.00, 261.63, 329.63],  # C
        [196.00, 246.94, 293.66, 392.00],  # G
    ]
    roots = [55.00, 43.65, 65.41, 49.00]  # Deep sub bass A1, F1, C2, G1

    left = np.zeros(n_samples, dtype=np.float64)
    right = np.zeros(n_samples, dtype=np.float64)

    # 1. Warm sub-bass + stereo pad
    for i in range(16):
        start_s = i * 2.0
        end_s = min(DURATION, start_s + 2.0)
        s0 = int(start_s * SAMPLE_RATE)
        s1 = int(end_s * SAMPLE_RATE)
        seg_t = t[s0:s1] - start_s
        chord = chords[i % 4]
        root = roots[i % 4]

        # Sidechain pump on every beat (0.5s)
        beat_phase = (seg_t % 0.5) / 0.5
        duck = 0.35 + 0.65 * np.minimum(1.0, beat_phase * 2.5)

        sub = np.sin(2 * np.pi * root * seg_t) + 0.3 * np.sin(2 * np.pi * (root * 2) * seg_t)
        pad_l = np.zeros_like(seg_t)
        pad_r = np.zeros_like(seg_t)
        for idx, freq in enumerate(chord):
            detune = 1.0 + (0.0025 if idx % 2 == 0 else -0.0025)
            pad_l += np.sin(2 * np.pi * freq * detune * seg_t) * 0.14
            pad_r += np.sin(2 * np.pi * freq * (2.0 - detune) * seg_t) * 0.14

        left[s0:s1] += (sub * 0.28 + pad_l) * duck
        right[s0:s1] += (sub * 0.28 + pad_r) * duck

    # 2. Driving arpeggio (8th notes, 0.25s each) from t=4s to t=30.5s
    rng = np.random.default_rng(42)
    step = 0.25
    n_steps = int(30.5 / step)
    for k in range(int(4.0 / step), n_steps):
        st = k * step
        s0 = int(st * SAMPLE_RATE)
        s1 = min(n_samples, int((st + 0.24) * SAMPLE_RATE))
        lt = t[s0:s1] - st
        chord = chords[int(st // 2.0) % 4]
        freq = chord[k % len(chord)] * (2.0 if (k // 4) % 2 == 1 else 1.0)
        env = np.exp(-lt * 14.0) * (1.0 - np.exp(-lt * 400.0))
        pluck = (np.sin(2 * np.pi * freq * lt) + 0.35 * np.sin(2 * np.pi * freq * 2.0 * lt)) * env * 0.16
        pan = 0.35 + 0.3 * ((k % 4) / 3.0)
        left[s0:s1] += pluck * (1.0 - pan) * 1.4
        right[s0:s1] += pluck * pan * 1.4

    # 3. Punchy Kick (beats 0, 2) + Crisp Clap/Snare (beats 1, 3) + 16th Hi-hats
    beat_dt = 0.5
    for b in range(int(30.5 / beat_dt)):
        bt = b * beat_dt
        s0 = int(bt * SAMPLE_RATE)
        if b % 2 == 0:
            # Kick
            klen = min(n_samples - s0, int(0.22 * SAMPLE_RATE))
            kt = np.arange(klen, dtype=np.float64) / SAMPLE_RATE
            f_inst = 48.0 + 115.0 * np.exp(-kt * 28.0)
            phase = 2 * np.pi * np.cumsum(f_inst) / SAMPLE_RATE
            kick = np.sin(phase) * np.exp(-kt * 11.0) * 0.55
            left[s0 : s0 + klen] += kick
            right[s0 : s0 + klen] += kick
        elif bt >= 4.0:
            # Snare/Clap
            slen = min(n_samples - s0, int(0.16 * SAMPLE_RATE))
            st = np.arange(slen, dtype=np.float64) / SAMPLE_RATE
            noise = rng.standard_normal(slen)
            body = np.sin(2 * np.pi * 190.0 * st) * np.exp(-st * 22.0)
            clap = (noise * np.exp(-st * 19.0) * 0.24 + body * 0.22)
            left[s0 : s0 + slen] += clap
            right[s0 : s0 + slen] += clap

    # 16th hi-hats from 4.0s to 30.0s
    for h in range(int(4.0 / 0.125), int(30.0 / 0.125)):
        ht = h * 0.125
        s0 = int(ht * SAMPLE_RATE)
        hlen = min(n_samples - s0, int(0.045 * SAMPLE_RATE))
        st = np.arange(hlen, dtype=np.float64) / SAMPLE_RATE
        hat_raw = rng.standard_normal(hlen)
        hat_hp = np.diff(hat_raw, prepend=0.0)
        amp = 0.10 if h % 2 == 0 else 0.055
        hat = hat_hp * np.exp(-st * 65.0) * amp
        left[s0 : s0 + hlen] += hat * 0.9
        right[s0 : s0 + hlen] += hat * 1.1

    # 4. Subtle transition whooshes before scene cuts
    for cut_t in [4.0, 10.0, 16.0, 22.0, 27.0]:
        s0 = max(0, int((cut_t - 0.55) * SAMPLE_RATE))
        s1 = min(n_samples, int((cut_t + 0.05) * SAMPLE_RATE))
        lt = np.linspace(0.0, 1.0, s1 - s0)
        noise = rng.standard_normal(s1 - s0)
        smooth = np.convolve(noise, np.ones(12) / 12.0, mode="same")
        riser = smooth * (lt ** 2.4) * 0.18
        left[s0:s1] += riser
        right[s0:s1] += riser

    # Smooth fade in & finale fade out
    fade_in = int(0.15 * SAMPLE_RATE)
    left[:fade_in] *= np.linspace(0.0, 1.0, fade_in)
    right[:fade_in] *= np.linspace(0.0, 1.0, fade_in)

    fade_start = int(30.2 * SAMPLE_RATE)
    fade_len = n_samples - fade_start
    fade_curve = np.linspace(1.0, 0.0, fade_len) ** 1.5
    left[fade_start:] *= fade_curve
    right[fade_start:] *= fade_curve

    # Soft saturate & normalize to -1.5 dBFS
    stereo = np.stack([left, right], axis=1)
    stereo = np.tanh(stereo * 0.95)
    peak = np.max(np.abs(stereo)) + 1e-9
    stereo = stereo / peak * 0.84

    pcm = (stereo * 32767.0).astype(np.int16)
    with wave.open(str(wav_path), "wb") as wf:
        wf.setnchannels(2)
        wf.setsampwidth(2)
        wf.setframerate(SAMPLE_RATE)
        wf.writeframes(pcm.tobytes())

    # Build 60fps RMS envelope for beat-reactive equalizer in Scene 4
    total_frames = int(DURATION * FPS)
    env_60 = np.zeros(total_frames, dtype=np.float64)
    hop = SAMPLE_RATE // FPS
    mono = np.mean(np.abs(stereo), axis=1)
    for f in range(total_frames):
        seg = mono[f * hop : (f + 1) * hop]
        env_60[f] = float(np.mean(seg)) if len(seg) else 0.0
    env_60 /= np.max(env_60) + 1e-9
    return env_60


def load_hero_cover(path: Path, width: int, height: int) -> np.ndarray:
    img = cv2.imread(str(path), cv2.IMREAD_COLOR)
    if img is None:
        raise FileNotFoundError(f"Missing hero image: {path}")
    ih, iw = img.shape[:2]
    scale = max(width / iw, height / ih) * 1.14
    nw, nh = int(round(iw * scale)), int(round(ih * scale))
    return cv2.resize(img, (nw, nh), interpolation=cv2.INTER_CUBIC)


def ken_burns_crop(src: np.ndarray, width: int, height: int, progress: float, zoom_dir: int = 1) -> np.ndarray:
    sh, sw = src.shape[:2]
    z = 1.0 + (0.09 * progress if zoom_dir > 0 else 0.09 * (1.0 - progress))
    crop_w = int(width / z)
    crop_h = int(height / z)
    max_x = max(0, sw - crop_w)
    max_y = max(0, sh - crop_h)
    cx = int(max_x * (0.35 + 0.30 * progress))
    cy = int(max_y * (0.45 + 0.10 * (1.0 - progress)))
    patch = src[cy : cy + crop_h, cx : cx + crop_w]
    return cv2.resize(patch, (width, height), interpolation=cv2.INTER_LINEAR)


def apply_scrim(frame: np.ndarray, is_portrait: bool) -> np.ndarray:
    h, w = frame.shape[:2]
    y = np.linspace(0.0, 1.0, h, dtype=np.float32)[:, None]
    # Smooth feathered darkening at top, bottom, and soft vignette center for crisp text without hard edges
    top_end = 0.42 if is_portrait else 0.48
    bot_start = 0.56 if is_portrait else 0.64
    top_alpha = np.clip((top_end - y) / top_end, 0.0, 1.0) ** 1.4 * 0.62
    bot_alpha = np.clip((y - bot_start) / (1.0 - bot_start), 0.0, 1.0) ** 1.4 * 0.68
    alpha = np.maximum(top_alpha, bot_alpha) + 0.16
    alpha = np.clip(alpha, 0.0, 0.80)[:, :, None]
    bg = np.array([18.0, 12.0, 10.0], dtype=np.float32)
    out = frame.astype(np.float32) * (1.0 - alpha) + bg * alpha
    return np.clip(out, 0, 255).astype(np.uint8)


def draw_rounded_rect(img: np.ndarray, x1: int, y1: int, x2: int, y2: int, r: int, color, thickness: int = -1) -> None:
    if thickness < 0:
        cv2.rectangle(img, (x1 + r, y1), (x2 - r, y2), color, -1)
        cv2.rectangle(img, (x1, y1 + r), (x2, y2 - r), color, -1)
        for cx, cy in [(x1 + r, y1 + r), (x2 - r, y1 + r), (x1 + r, y2 - r), (x2 - r, y2 - r)]:
            cv2.circle(img, (cx, cy), r, color, -1, cv2.LINE_AA)
    else:
        cv2.line(img, (x1 + r, y1), (x2 - r, y1), color, thickness, cv2.LINE_AA)
        cv2.line(img, (x1 + r, y2), (x2 - r, y2), color, thickness, cv2.LINE_AA)
        cv2.line(img, (x1, y1 + r), (x1, y2 - r), color, thickness, cv2.LINE_AA)
        cv2.line(img, (x2, y1 + r), (x2, y2 - r), color, thickness, cv2.LINE_AA)
        cv2.ellipse(img, (x1 + r, y1 + r), (r, r), 180, 0, 90, color, thickness, cv2.LINE_AA)
        cv2.ellipse(img, (x2 - r, y1 + r), (r, r), 270, 0, 90, color, thickness, cv2.LINE_AA)
        cv2.ellipse(img, (x1 + r, y2 - r), (r, r), 90, 0, 90, color, thickness, cv2.LINE_AA)
        cv2.ellipse(img, (x2 - r, y2 - r), (r, r), 0, 0, 90, color, thickness, cv2.LINE_AA)


def make_backdrop(w: int, h: int) -> np.ndarray:
    yy, xx = np.mgrid[0:h, 0:w].astype(np.float32)
    d1 = np.exp(-(((xx - w * 0.25) / (w * 0.45)) ** 2 + ((yy - h * 0.30) / (h * 0.40)) ** 2))
    d2 = np.exp(-(((xx - w * 0.78) / (w * 0.45)) ** 2 + ((yy - h * 0.72) / (h * 0.40)) ** 2))
    bg = np.zeros((h, w, 3), dtype=np.float32)
    bg[:, :, 0] = 16 + 48 * d1 + 65 * d2   # B
    bg[:, :, 1] = 11 + 36 * d1 + 20 * d2   # G
    bg[:, :, 2] = 9 + 12 * d1 + 24 * d2    # R
    return np.clip(bg, 0, 255).astype(np.uint8)


def draw_pill(img: np.ndarray, cx: int, cy: int, text: str, alpha: float, accent=(248, 189, 56), scale=0.72) -> None:
    if alpha <= 0.01:
        return
    (tw, th), _ = cv2.getTextSize(text, cv2.FONT_HERSHEY_SIMPLEX, scale, 2)
    pw = tw + 44
    ph = th + 26
    x1, y1 = cx - pw // 2, cy - ph // 2
    x2, y2 = cx + pw // 2, cy + ph // 2
    layer = img.copy()
    draw_rounded_rect(layer, x1, y1, x2, y2, ph // 2, (36, 24, 15), -1)
    draw_rounded_rect(layer, x1, y1, x2, y2, ph // 2, accent, 2)
    cv2.putText(layer, text, (cx - tw // 2, cy + th // 2 - 2), cv2.FONT_HERSHEY_SIMPLEX, scale, (250, 248, 245), 2, cv2.LINE_AA)
    cv2.addWeighted(layer, alpha, img, 1.0 - alpha, 0, img)


def render_scene_1(w: int, h: int, n_frames: int, hero1: np.ndarray, is_portrait: bool) -> list[np.ndarray]:
    frames = []
    for f in range(n_frames):
        p = f / max(1, n_frames - 1)
        frame = ken_burns_crop(hero1, w, h, p, zoom_dir=1)
        frame = apply_scrim(frame, is_portrait)
        bar_w = int((w * (0.46 if is_portrait else 0.24)) * ease_out_cubic(min(1.0, p * 2.2)))
        by = int(h * (0.48 if is_portrait else 0.56))
        if bar_w > 6:
            cv2.line(frame, (w // 2 - bar_w // 2, by), (w // 2 + bar_w // 2, by), (248, 189, 56), 5, cv2.LINE_AA)
        frames.append(frame)
    return frames


def render_scene_2(w: int, h: int, n_frames: int, backdrop: np.ndarray, is_portrait: bool) -> list[np.ndarray]:
    """Animated dual-screen extended display demo: cursor drags glowing window from PC monitor onto iPad."""
    frames = []
    if not is_portrait:
        pc_box = (int(w * 0.10), int(h * 0.30), int(w * 0.52), int(h * 0.78))
        pad_box = (int(w * 0.58), int(h * 0.36), int(w * 0.90), int(h * 0.76))
    else:
        pc_box = (int(w * 0.12), int(h * 0.29), int(w * 0.88), int(h * 0.52))
        pad_box = (int(w * 0.18), int(h * 0.56), int(w * 0.82), int(h * 0.77))

    pc_cx = (pc_box[0] + pc_box[2]) // 2
    pc_cy = (pc_box[1] + pc_box[3]) // 2
    pad_cx = (pad_box[0] + pad_box[2]) // 2
    pad_cy = (pad_box[1] + pad_box[3]) // 2

    for f in range(n_frames):
        t = f / FPS
        frame = backdrop.copy()

        # Draw PC monitor bezel & desktop
        draw_rounded_rect(frame, pc_box[0], pc_box[1], pc_box[2], pc_box[3], 18, (28, 22, 16), -1)
        draw_rounded_rect(frame, pc_box[0], pc_box[1], pc_box[2], pc_box[3], 18, (120, 100, 80), 3)
        draw_rounded_rect(frame, pc_box[0] + 14, pc_box[1] + 14, pc_box[2] - 14, pc_box[3] - 14, 10, (24, 18, 12), -1)

        # Draw iPad/Secondary Screen bezel & desktop
        draw_rounded_rect(frame, pad_box[0], pad_box[1], pad_box[2], pad_box[3], 22, (36, 26, 18), -1)
        draw_rounded_rect(frame, pad_box[0], pad_box[1], pad_box[2], pad_box[3], 22, (248, 189, 56), 3)
        draw_rounded_rect(frame, pad_box[0] + 12, pad_box[1] + 12, pad_box[2] - 12, pad_box[3] - 12, 14, (22, 16, 12), -1)

        # Animated wireless arc dots between PC and iPad
        for d in range(5):
            dp = ((t * 1.4 + d * 0.2) % 1.0)
            ax = int(pc_cx + (pad_cx - pc_cx) * dp)
            ay = int(pc_cy + (pad_cy - pc_cy) * dp - math.sin(dp * math.pi) * (34 if not is_portrait else 0))
            cv2.circle(frame, (ax, ay), 4, (248, 189, 56), -1, cv2.LINE_AA)

        # Animated window dragged from PC onto iPad between t=1.0 and t=3.4
        drag_p = ease_in_out_cubic((t - 1.0) / 2.4)
        wx = int(pc_cx + (pad_cx - pc_cx) * drag_p)
        wy = int(pc_cy + (pad_cy - pc_cy) * drag_p)
        ww = int((pc_box[2] - pc_box[0]) * 0.44)
        wh = int((pc_box[3] - pc_box[1]) * 0.56)
        if drag_p > 0.88:
            expand = ease_out_cubic((drag_p - 0.88) / 0.12)
            ww = int(ww + ((pad_box[2] - pad_box[0]) * 0.72 - ww) * expand)
            wh = int(wh + ((pad_box[3] - pad_box[1]) * 0.66 - wh) * expand)

        # Glowing trail
        if 0.02 < drag_p < 0.98:
            trail_layer = frame.copy()
            draw_rounded_rect(trail_layer, wx - ww // 2 - 8, wy - wh // 2 - 8, wx + ww // 2 + 8, wy + wh // 2 + 8, 16, (241, 102, 99), -1)
            cv2.addWeighted(trail_layer, 0.28, frame, 0.72, 0, frame)

        # App window card
        draw_rounded_rect(frame, wx - ww // 2, wy - wh // 2, wx + ww // 2, wy + wh // 2, 14, (58, 41, 24), -1)
        draw_rounded_rect(frame, wx - ww // 2, wy - wh // 2, wx + ww // 2, wy + wh // 2, 14, (248, 189, 56), 2)
        # Window top dots
        for k, col in enumerate([(113, 113, 248), (77, 211, 252), (172, 239, 134)]):
            cv2.circle(frame, (wx - ww // 2 + 20 + k * 16, wy - wh // 2 + 18), 5, col, -1, cv2.LINE_AA)
        # Mock UI lines inside window
        cv2.rectangle(frame, (wx - ww // 2 + 18, wy - wh // 2 + 38), (wx + ww // 2 - 18, wy - wh // 2 + 52), (248, 189, 56), -1)
        cv2.rectangle(frame, (wx - ww // 2 + 18, wy - wh // 2 + 66), (wx + ww // 4, wy - wh // 2 + 78), (180, 160, 140), -1)

        # Animated cursor arrow
        pts = np.array([[wx + 4, wy - wh // 2 + 14], [wx + 4, wy - wh // 2 + 40], [wx + 12, wy - wh // 2 + 33], [wx + 24, wy - wh // 2 + 32]], dtype=np.int32)
        cv2.fillPoly(frame, [pts], (255, 255, 255), cv2.LINE_AA)

        # Live telemetry badge
        badge_alpha = ease_out_cubic((t - 3.0) / 0.6) if t > 3.0 else 0.0
        draw_pill(frame, pad_cx, pad_box[3] + (42 if not is_portrait else 46), "60 FPS  |  5 ms  |  WIRELESS", badge_alpha)
        frames.append(frame)
    return frames


def render_scene_3(w: int, h: int, n_frames: int, hero2: np.ndarray, is_portrait: bool) -> list[np.ndarray]:
    frames = []
    pills = ["iPad", "iPhone", "Android", "Android TV", "Any Browser"]
    for f in range(n_frames):
        t = f / FPS
        p = f / max(1, n_frames - 1)
        frame = ken_burns_crop(hero2, w, h, p, zoom_dir=-1)
        frame = apply_scrim(frame, is_portrait)

        if not is_portrait:
            y = int(h * 0.78)
            xs = [int(w * (0.16 + 0.17 * i)) for i in range(5)]
            for i, label in enumerate(pills):
                a = ease_out_cubic((t - (0.7 + i * 0.32)) / 0.35)
                draw_pill(frame, xs[i], y, label, a, scale=0.68)
        else:
            coords = [
                (int(w * 0.32), int(h * 0.64)),
                (int(w * 0.68), int(h * 0.64)),
                (int(w * 0.24), int(h * 0.71)),
                (int(w * 0.53), int(h * 0.71)),
                (int(w * 0.80), int(h * 0.71)),
            ]
            for i, label in enumerate(pills):
                a = ease_out_cubic((t - (0.7 + i * 0.32)) / 0.35)
                draw_pill(frame, coords[i][0], coords[i][1], label, a, scale=0.64)
        frames.append(frame)
    return frames


def render_scene_4(w: int, h: int, n_frames: int, hero3: np.ndarray, env_60: np.ndarray, start_s: float, is_portrait: bool) -> list[np.ndarray]:
    frames = []
    n_bars = 24
    start_idx = int(start_s * FPS)
    for f in range(n_frames):
        t = f / FPS
        p = f / max(1, n_frames - 1)
        frame = ken_burns_crop(hero3, w, h, p, zoom_dir=1)
        frame = apply_scrim(frame, is_portrait)

        amp = float(env_60[min(len(env_60) - 1, start_idx + f)])
        total_bw = int(w * (0.72 if is_portrait else 0.48))
        bar_step = total_bw // n_bars
        bar_w = max(8, int(bar_step * 0.58))
        base_y = int(h * (0.71 if is_portrait else 0.78))
        x0 = (w - total_bw) // 2
        max_bh = int(h * (0.11 if is_portrait else 0.16))

        for b in range(n_bars):
            wave_shape = 0.45 + 0.55 * abs(math.sin(t * 6.5 + b * 0.45))
            center_weight = 1.0 - 0.45 * abs((b - n_bars / 2.0) / (n_bars / 2.0))
            bh = max(10, int(max_bh * amp * wave_shape * center_weight))
            bx = x0 + b * bar_step
            ratio = b / max(1, n_bars - 1)
            col = (
                int(248 * (1 - ratio) + 241 * ratio),
                int(189 * (1 - ratio) + 102 * ratio),
                int(56 * (1 - ratio) + 99 * ratio),
            )
            draw_rounded_rect(frame, bx, base_y - bh, bx + bar_w, base_y, bar_w // 2, col, -1)

        frames.append(frame)
    return frames


def render_scene_5(w: int, h: int, n_frames: int, hero4: np.ndarray, is_portrait: bool) -> list[np.ndarray]:
    frames = []
    steps = [
        "1. Install-AirExtend.bat",
        "2. Start-AirExtend.bat",
        "3. Scan QR & Connect",
    ]
    for f in range(n_frames):
        t = f / FPS
        p = f / max(1, n_frames - 1)
        frame = ken_burns_crop(hero4, w, h, p, zoom_dir=-1)
        frame = apply_scrim(frame, is_portrait)

        for i, label in enumerate(steps):
            a = ease_out_cubic((t - (0.4 + i * 0.45)) / 0.4)
            if not is_portrait:
                cx = int(w * (0.20 + i * 0.30))
                cy = int(h * 0.76)
                draw_pill(frame, cx, cy, label, a, scale=0.66)
            else:
                cy = int(h * (0.56 + i * 0.075))
                draw_pill(frame, w // 2, cy, label, a, scale=0.72)
        frames.append(frame)
    return frames


def render_scene_6(w: int, h: int, n_frames: int, backdrop: np.ndarray, is_portrait: bool) -> list[np.ndarray]:
    frames = []
    for f in range(n_frames):
        t = f / FPS
        frame = backdrop.copy()
        s = ease_out_cubic(min(1.0, t / 0.8))
        cx = w // 2
        cy = int(h * (0.37 if is_portrait else 0.34))
        unit = int((86 if is_portrait else 78) * (0.75 + 0.25 * s))

        # Subtle pulsing glow ring
        ring_r = int(unit * (1.75 + 0.08 * math.sin(t * 4.2)))
        glow_layer = frame.copy()
        cv2.circle(glow_layer, (cx, cy), ring_r, (248, 189, 56), 3, cv2.LINE_AA)
        cv2.addWeighted(glow_layer, 0.35, frame, 0.65, 0, frame)

        # Dual overlapping monitor vector mark matching AirExtend icon
        draw_rounded_rect(frame, cx - unit, cy - int(unit * 0.7), cx + int(unit * 0.25), cy + int(unit * 0.2), 14, (248, 189, 56), 5)
        draw_rounded_rect(frame, cx - int(unit * 0.25), cy - int(unit * 0.2), cx + unit, cy + int(unit * 0.7), 14, (24, 18, 12), -1)
        draw_rounded_rect(frame, cx - int(unit * 0.25), cy - int(unit * 0.2), cx + unit, cy + int(unit * 0.7), 14, (240, 232, 226), 5)
        cv2.arrowedLine(frame, (cx - int(unit * 0.05), cy + int(unit * 0.25)), (cx + int(unit * 0.75), cy + int(unit * 0.25)), (248, 189, 56), 5, cv2.LINE_AA, tipLength=0.28)
        frames.append(frame)
    return frames


def write_raw_clip(frames: list[np.ndarray], out_mp4: Path, w: int, h: int, ffmpeg_bin: str) -> None:
    cmd = [
        ffmpeg_bin,
        "-y",
        "-f",
        "rawvideo",
        "-vcodec",
        "rawvideo",
        "-pix_fmt",
        "bgr24",
        "-s",
        f"{w}x{h}",
        "-r",
        str(FPS),
        "-i",
        "pipe:0",
        "-c:v",
        "libx264",
        "-preset",
        "fast",
        "-crf",
        "16",
        "-pix_fmt",
        "yuv420p",
        str(out_mp4),
    ]
    proc = subprocess.Popen(cmd, stdin=subprocess.PIPE, stdout=subprocess.DEVNULL, stderr=subprocess.PIPE)
    assert proc.stdin is not None
    for frame in frames:
        proc.stdin.write(frame.tobytes())
    proc.stdin.close()
    _, err = proc.communicate()
    if proc.returncode != 0:
        raise RuntimeError(f"FFmpeg clip encode failed ({out_mp4}): {err.decode('utf-8', 'replace')}")


def build_filter_script(is_portrait: bool) -> str:
    """Compose 6 scenes with 0.35s crossfades and crisp Segoe UI FreeType typography."""
    # Offsets for 6 clips [4.35, 6.35, 6.35, 6.35, 5.35, 5.00] with 0.35s fade
    offsets = [4.0, 10.0, 16.0, 22.0, 27.0]
    parts = [
        f"[0:v][1:v]xfade=transition=fade:duration={XFADE}:offset={offsets[0]}[v1]",
        f"[v1][2:v]xfade=transition=fade:duration={XFADE}:offset={offsets[1]}[v2]",
        f"[v2][3:v]xfade=transition=fade:duration={XFADE}:offset={offsets[2]}[v3]",
        f"[v3][4:v]xfade=transition=fade:duration={XFADE}:offset={offsets[3]}[v4]",
        f"[v4][5:v]xfade=transition=fade:duration={XFADE}:offset={offsets[4]}[vbase]",
    ]

    if not is_portrait:
        texts = [
            (0.15, 3.85, "MAC SIDECAR.", 84, "h*0.33", FONT_BOLD, "0xF8FAFC"),
            (0.25, 3.85, "NOW FOR WINDOWS.", 84, "h*0.44", FONT_BOLD, "0x38BDF8"),
            (0.45, 3.85, "Zero cables. Zero paid apps.", 36, "h*0.62", FONT_REG, "0xCBD5E1"),
            (4.15, 9.85, "TRUE EXTENDED DISPLAY", 68, "h*0.10", FONT_BOLD, "0xF8FAFC"),
            (4.30, 9.85, "Drag windows straight onto any screen", 32, "h*0.19", FONT_REG, "0x94A3B8"),
            (10.15, 15.85, "ONE HOST. EVERY SCREEN.", 72, "h*0.12", FONT_BOLD, "0xF8FAFC"),
            (10.30, 15.85, "No App Store install - just scan a QR", 34, "h*0.21", FONT_REG, "0x7DD3FC"),
            (16.15, 21.85, "TOUCH. TYPE. LISTEN.", 74, "h*0.12", FONT_BOLD, "0xF8FAFC"),
            (16.30, 21.85, "Full control & live system audio over Wi-Fi", 34, "h*0.21", FONT_REG, "0xCBD5E1"),
            (22.15, 26.85, "READY IN 60 SECONDS", 72, "h*0.12", FONT_BOLD, "0xF8FAFC"),
            (22.30, 26.85, "1-click Windows setup - Wi-Fi or Hotspot", 34, "h*0.21", FONT_REG, "0x7DD3FC"),
            (27.20, 31.95, "AirExtend", 104, "h*0.54", FONT_BOLD, "0xF8FAFC"),
            (27.45, 31.95, "Mac Handoff-style second display for every device", 36, "h*0.67", FONT_REG, "0xCBD5E1"),
            (27.75, 31.95, "Free & Open Source  -  Try It Today", 34, "h*0.77", FONT_BOLD, "0x38BDF8"),
        ]
    else:
        texts = [
            (0.15, 3.85, "MAC SIDECAR.", 76, "h*0.28", FONT_BOLD, "0xF8FAFC"),
            (0.25, 3.85, "NOW FOR WINDOWS.", 74, "h*0.35", FONT_BOLD, "0x38BDF8"),
            (0.45, 3.85, "Zero cables. Zero paid apps.", 36, "h*0.54", FONT_REG, "0xCBD5E1"),
            (4.15, 9.85, "TRUE EXTENDED", 64, "h*0.14", FONT_BOLD, "0xF8FAFC"),
            (4.20, 9.85, "DISPLAY", 64, "h*0.19", FONT_BOLD, "0x38BDF8"),
            (4.35, 9.85, "Drag windows onto any screen", 32, "h*0.24", FONT_REG, "0x94A3B8"),
            (10.15, 15.85, "ONE HOST.", 68, "h*0.15", FONT_BOLD, "0xF8FAFC"),
            (10.25, 15.85, "EVERY SCREEN.", 68, "h*0.20", FONT_BOLD, "0x38BDF8"),
            (10.40, 15.85, "No app install - just scan a QR", 32, "h*0.26", FONT_REG, "0xCBD5E1"),
            (16.15, 21.85, "TOUCH. TYPE. LISTEN.", 64, "h*0.16", FONT_BOLD, "0xF8FAFC"),
            (16.30, 21.85, "Full control & live PC audio", 34, "h*0.22", FONT_REG, "0x7DD3FC"),
            (22.15, 26.85, "READY IN 60 SECONDS", 62, "h*0.16", FONT_BOLD, "0xF8FAFC"),
            (22.30, 26.85, "1-click setup - Wi-Fi or Hotspot", 34, "h*0.22", FONT_REG, "0xCBD5E1"),
            (27.20, 31.95, "AirExtend", 96, "h*0.50", FONT_BOLD, "0xF8FAFC"),
            (27.45, 31.95, "Mac Handoff-style second display", 36, "h*0.59", FONT_REG, "0xCBD5E1"),
            (27.55, 31.95, "for iPad, iPhone, Android & TV", 36, "h*0.63", FONT_REG, "0xCBD5E1"),
            (27.80, 31.95, "Free & Open Source", 40, "h*0.72", FONT_BOLD, "0x38BDF8"),
        ]

    cur = "vbase"
    for idx, (t0, t1, txt, size, y_expr, font, color) in enumerate(texts):
        nxt = "vout" if idx == len(texts) - 1 else f"vt{idx}"
        safe_txt = txt.replace(":", "\\:").replace("'", "\\'")
        parts.append(
            f"[{cur}]drawtext=fontfile='{font}':text='{safe_txt}':fontsize={size}:"
            f"fontcolor={color}:x=(w-text_w)/2:y={y_expr}:shadowcolor=black@0.75:shadowx=0:shadowy=4:"
            f"enable='between(t,{t0},{t1})'[{nxt}]"
        )
        cur = nxt

    return ";\n".join(parts)


def render_variant(
    variant_name: str,
    w: int,
    h: int,
    is_portrait: bool,
    ffmpeg_bin: str,
    wav_path: Path,
    env_60: np.ndarray,
    out_mp4: Path,
) -> None:
    print(f"\n=== Rendering {variant_name} ({w}x{h} @ {FPS}fps) ===")
    hero1 = load_hero_cover(ASSETS_DIR / "hero1.png", w, h)
    hero2 = load_hero_cover(ASSETS_DIR / "hero2.png", w, h)
    hero3 = load_hero_cover(ASSETS_DIR / "hero3.png", w, h)
    hero4 = load_hero_cover(ASSETS_DIR / "hero4.png", w, h)
    backdrop = make_backdrop(w, h)

    v_dir = WORK_DIR / variant_name
    v_dir.mkdir(parents=True, exist_ok=True)

    counts = [int(round(dur * FPS)) for _, dur in SCENE_SPANS]
    scenes = [
        render_scene_1(w, h, counts[0], hero1, is_portrait),
        render_scene_2(w, h, counts[1], backdrop, is_portrait),
        render_scene_3(w, h, counts[2], hero2, is_portrait),
        render_scene_4(w, h, counts[3], hero3, env_60, 16.0, is_portrait),
        render_scene_5(w, h, counts[4], hero4, is_portrait),
        render_scene_6(w, h, counts[5], backdrop, is_portrait),
    ]

    clip_paths = []
    for i, frames in enumerate(scenes):
        clip_path = v_dir / f"clip_{i + 1}.mp4"
        write_raw_clip(frames, clip_path, w, h, ffmpeg_bin)
        clip_paths.append(clip_path)
        print(f"  Rendered scene {i + 1} ({len(frames)} frames)")

    filter_graph = build_filter_script(is_portrait)
    filter_path = v_dir / "filter.txt"
    filter_path.write_text(filter_graph, encoding="utf-8")

    cmd = [ffmpeg_bin, "-y"]
    for cp in clip_paths:
        cmd.extend(["-i", str(cp)])
    cmd.extend(["-i", str(wav_path)])
    cmd.extend([
        "-filter_complex",
        filter_graph.replace("\n", " "),
        "-map",
        "[vout]",
        "-map",
        "6:a",
        "-c:v",
        "libx264",
        "-preset",
        "medium",
        "-crf",
        "18",
        "-pix_fmt",
        "yuv420p",
        "-c:a",
        "aac",
        "-b:a",
        "192k",
        "-ar",
        str(SAMPLE_RATE),
        "-movflags",
        "+faststart",
        "-shortest",
        str(out_mp4),
    ])
    res = subprocess.run(cmd, capture_output=True, text=True)
    if res.returncode != 0:
        raise RuntimeError(f"FFmpeg final compose failed ({variant_name}):\n{res.stderr}")
    print(f"  Saved: {out_mp4} ({out_mp4.stat().st_size / (1024 * 1024):.2f} MB)")


def main() -> int:
    ASSETS_DIR.mkdir(parents=True, exist_ok=True)
    WORK_DIR.mkdir(parents=True, exist_ok=True)
    PREVIEWS_DIR.mkdir(parents=True, exist_ok=True)

    ffmpeg_bin = find_ffmpeg()
    ffprobe_bin = find_ffprobe(ffmpeg_bin)
    print(f"Using FFmpeg: {ffmpeg_bin}")

    wav_path = ASSETS_DIR / "soundtrack.wav"
    print("Synthesizing 120 BPM trailer soundtrack...")
    env_60 = synthesize_soundtrack(wav_path)

    out_16x9 = DEMO_DIR / "AirExtend-Demo-16x9.mp4"
    out_9x16 = DEMO_DIR / "AirExtend-Reel-9x16.mp4"

    render_variant("16x9", 1920, 1080, False, ffmpeg_bin, wav_path, env_60, out_16x9)
    render_variant("9x16", 1080, 1920, True, ffmpeg_bin, wav_path, env_60, out_9x16)

    for tag, mp4 in [("16x9", out_16x9), ("9x16", out_9x16)]:
        probe = subprocess.run(
            [ffprobe_bin, "-v", "error", "-show_entries", "stream=codec_name,width,height,r_frame_rate,duration", "-of", "default=noprint_wrappers=1", str(mp4)],
            capture_output=True,
            text=True,
        )
        print(f"\n--- ffprobe {tag} ---\n{probe.stdout.strip()}")
        for sec in [2, 7, 19, 29]:
            prev_img = PREVIEWS_DIR / f"{tag}_t{sec}s.png"
            subprocess.run(
                [ffmpeg_bin, "-y", "-ss", str(sec), "-i", str(mp4), "-frames:v", "1", str(prev_img)],
                check=True,
                stdout=subprocess.DEVNULL,
                stderr=subprocess.DEVNULL,
            )

    print("\nAll demo videos and preview frames generated successfully!")
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
