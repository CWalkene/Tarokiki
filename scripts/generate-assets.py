"""
生成 Tarokiki 粉丝站占位音频（96kbps 轻量 .mp3）与暖奶油粉紫梦境风封面/画廊素材（.webp）。
仅依赖 Python 标准库 + ffmpeg，零外部网络请求。
"""

import math
import random
import struct
import subprocess
import tempfile
import wave
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
PUBLIC = ROOT / "public"
AUDIO_DIR = PUBLIC / "audio"
COVERS_DIR = PUBLIC / "images" / "covers"
GALLERY_DIR = PUBLIC / "images" / "gallery"

SAMPLE_RATE = 44100


def midi_to_freq(midi: float) -> float:
    return 440.0 * (2.0 ** ((midi - 69.0) / 12.0))


def render_dreamy_track(
    out_mp3: Path,
    chords: list[list[int]],
    melody: list[tuple[float, float, int]],
    seed: int,
    duration: float = 18.0,
) -> None:
    """合成温柔月光钢琴/八音盒 + 暖雾和声 Pad 的 18 秒立体声试听曲，编码为 96kbps MP3。"""
    rng = random.Random(seed)
    total_samples = int(SAMPLE_RATE * duration)
    left = [0.0] * total_samples
    right = [0.0] * total_samples
    chord_len = duration / len(chords)

    for idx, chord in enumerate(chords):
        start_s = int(idx * chord_len * SAMPLE_RATE)
        end_s = min(total_samples, int((idx + 1) * chord_len * SAMPLE_RATE))
        span = max(1, end_s - start_s)
        freqs = [midi_to_freq(n) for n in chord]
        phases_l = [rng.uniform(0, math.tau) for _ in freqs]
        phases_r = [rng.uniform(0, math.tau) for _ in freqs]

        for i in range(span):
            t = i / SAMPLE_RATE
            u = i / span
            env = (
                math.sin(math.pi * min(1.0, u / 0.18) * 0.5)
                if u < 0.18
                else (
                    math.sin(math.pi * max(0.0, (1.0 - u) / 0.22) * 0.5)
                    if u > 0.78
                    else 1.0
                )
            )
            val_l = 0.0
            val_r = 0.0
            for j, f in enumerate(freqs):
                detune = 1.0 + (0.0018 if j % 2 == 0 else -0.0016)
                val_l += math.sin(math.tau * f * t + phases_l[j]) * 0.65
                val_l += math.sin(math.tau * f * 2.0 * t + phases_l[j]) * 0.09
                val_r += math.sin(math.tau * f * detune * t + phases_r[j]) * 0.65
                val_r += math.sin(math.tau * f * 2.0 * detune * t + phases_r[j]) * 0.09
            scale = 0.11 * env / len(freqs)
            pos = start_s + i
            left[pos] += val_l * scale
            right[pos] += val_r * scale

    for start_t, note_dur, midi in melody:
        if start_t >= duration:
            continue
        start_s = int(start_t * SAMPLE_RATE)
        end_s = min(total_samples, int((start_t + note_dur) * SAMPLE_RATE))
        f = midi_to_freq(midi)
        pan = 0.5 + 0.22 * math.sin(start_t * 1.3 + seed)
        for i in range(end_s - start_s):
            t = i / SAMPLE_RATE
            attack = min(1.0, t / 0.02)
            decay = math.exp(-t * 2.1)
            overtone = math.exp(-t * 5.0)
            sample = (
                math.sin(math.tau * f * t) * 0.72
                + math.sin(math.tau * f * 2.0 * t) * 0.20 * overtone
                + math.sin(math.tau * f * 3.0 * t) * 0.08 * overtone
            ) * attack * decay * 0.22
            pos = start_s + i
            left[pos] += sample * (1.0 - pan * 0.45)
            right[pos] += sample * (0.55 + pan * 0.45)

    delay_l = int(0.36 * SAMPLE_RATE)
    delay_r = int(0.48 * SAMPLE_RATE)
    for i in range(delay_r, total_samples):
        left[i] += right[i - delay_l] * 0.24
        right[i] += left[i - delay_r] * 0.21

    fade_in = int(0.6 * SAMPLE_RATE)
    fade_out = int(1.2 * SAMPLE_RATE)
    peak = max(max(abs(x) for x in left), max(abs(x) for x in right), 1e-6)
    norm = 0.78 / peak

    pcm = bytearray(total_samples * 4)
    for i in range(total_samples):
        gain = norm
        if i < fade_in:
            gain *= i / fade_in
        elif i > total_samples - fade_out:
            gain *= max(0.0, (total_samples - i) / fade_out)
        sl = max(-1.0, min(1.0, left[i] * gain))
        sr = max(-1.0, min(1.0, right[i] * gain))
        struct.pack_into("<hh", pcm, i * 4, int(sl * 32767), int(sr * 32767))

    with tempfile.NamedTemporaryFile(suffix=".wav", delete=False) as tmp:
        wav_path = Path(tmp.name)

    try:
        with wave.open(str(wav_path), "wb") as wf:
            wf.setnchannels(2)
            wf.setsampwidth(2)
            wf.setframerate(SAMPLE_RATE)
            wf.writeframes(pcm)

        out_mp3.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(wav_path),
                "-codec:a",
                "libmp3lame",
                "-b:a",
                "96k",
                "-ar",
                "44100",
                str(out_mp3),
            ],
            check=True,
        )
    finally:
        if wav_path.exists():
            wav_path.unlink()


def render_editorial_webp(
    out_webp: Path,
    width: int,
    height: int,
    palette: tuple[tuple[int, int, int], tuple[int, int, int], tuple[int, int, int], tuple[int, int, int]],
    seed: int,
    motif: str = "moonlight",
) -> None:
    """渲染暖奶油玫瑰/丁香/晴蓝/香槟金梦境胶片艺术图并编码为轻量 WebP。"""
    rng = random.Random(seed)
    c0, c1, c2, c3 = palette

    orbs = [
        (rng.uniform(0.16, 0.42), rng.uniform(0.16, 0.44), rng.uniform(0.32, 0.50), c1, 0.72),
        (rng.uniform(0.58, 0.86), rng.uniform(0.24, 0.56), rng.uniform(0.34, 0.52), c2, 0.68),
        (rng.uniform(0.28, 0.72), rng.uniform(0.62, 0.88), rng.uniform(0.34, 0.54), c3, 0.74),
    ]
    stars = [
        (rng.uniform(0.08, 0.92), rng.uniform(0.08, 0.92), rng.uniform(0.0028, 0.0085), rng.uniform(0.5, 0.95))
        for _ in range(28)
    ]
    hero_stars = [
        (rng.uniform(0.22, 0.78), rng.uniform(0.20, 0.76), rng.uniform(0.036, 0.064))
        for _ in range(3)
    ]

    cx = rng.uniform(0.44, 0.56)
    cy = rng.uniform(0.42, 0.54)
    ring_r = rng.uniform(0.21, 0.28)
    wave_phase = rng.uniform(0, math.tau)
    aspect = width / height

    buf = bytearray(width * height * 3)
    idx = 0

    for y in range(height):
        ny = y / height
        for x in range(width):
            nx = x / width
            grad = 0.52 * nx + 0.48 * ny
            r = c0[0] * (1.0 - grad) + c1[0] * grad
            g = c0[1] * (1.0 - grad) + c1[1] * grad
            b = c0[2] * (1.0 - grad) + c1[2] * grad

            for ox, oy, rad, col, alpha in orbs:
                dx = (nx - ox) * aspect
                dy = ny - oy
                w = math.exp(-(dx * dx + dy * dy) / (rad * rad)) * alpha
                r = r * (1.0 - w) + col[0] * w
                g = g * (1.0 - w) + col[1] * w
                b = b * (1.0 - w) + col[2] * w

            ribbon_y = 0.54 + 0.12 * math.sin(nx * 3.8 + wave_phase) + 0.05 * math.cos(nx * 6.4 - wave_phase)
            ribbon = math.exp(-((ny - ribbon_y) ** 2) / 0.005) * 0.30
            r = r * (1.0 - ribbon) + 255.0 * ribbon
            g = g * (1.0 - ribbon) + 250.0 * ribbon
            b = b * (1.0 - ribbon) + 247.0 * ribbon

            dx = (nx - cx) * aspect
            dy = ny - cy
            dist = math.sqrt(dx * dx + dy * dy)

            if motif == "moonlight":
                ring = math.exp(-((dist - ring_r) ** 2) / 0.00018) * 0.55
                moon = math.exp(-(dist * dist) / (ring_r * ring_r * 0.48)) * 0.28
                glow = ring + moon
            elif motif == "stage":
                beam1 = math.exp(-((nx - 0.34 - ny * 0.14) ** 2) / 0.015) * (1.0 - ny * 0.5) * 0.34
                beam2 = math.exp(-((nx - 0.66 + ny * 0.14) ** 2) / 0.015) * (1.0 - ny * 0.5) * 0.30
                ring = math.exp(-((dist - ring_r) ** 2) / 0.00022) * 0.35
                glow = beam1 + beam2 + ring
            else:
                ring = math.exp(-((dist - ring_r) ** 2) / 0.00016) * 0.44
                ring2 = math.exp(-((dist - ring_r * 0.68) ** 2) / 0.00016) * 0.32
                glow = ring + ring2

            if glow > 0.001:
                gc = min(0.84, glow)
                r = r * (1.0 - gc) + 255.0 * gc
                g = g * (1.0 - gc) + 251.0 * gc
                b = b * (1.0 - gc) + 248.0 * gc

            noise = (((x * 374761393 + y * 668265263 + seed * 1442695041) & 255) / 255.0 - 0.5) * 4.2
            buf[idx] = max(0, min(255, int(r + noise)))
            buf[idx + 1] = max(0, min(255, int(g + noise)))
            buf[idx + 2] = max(0, min(255, int(b + noise)))
            idx += 3

    def add_glow_pixel(px: int, py: int, intensity: float) -> None:
        if 0 <= px < width and 0 <= py < height and intensity > 0.01:
            p = (py * width + px) * 3
            a = min(0.95, intensity)
            buf[p] = min(255, int(buf[p] * (1.0 - a) + 255.0 * a))
            buf[p + 1] = min(255, int(buf[p + 1] * (1.0 - a) + 251.0 * a))
            buf[p + 2] = min(255, int(buf[p + 2] * (1.0 - a) + 248.0 * a))

    for sx, sy, sr, bright in stars:
        cx_i = int(sx * width)
        cy_i = int(sy * height)
        rad_px = max(2, int(sr * min(width, height)))
        for dy in range(-rad_px * 2, rad_px * 2 + 1):
            for dx in range(-rad_px * 2, rad_px * 2 + 1):
                d2 = (dx * dx + dy * dy) / max(1.0, float(rad_px * rad_px))
                add_glow_pixel(cx_i + dx, cy_i + dy, math.exp(-d2 * 1.4) * bright)

    for sx, sy, size in hero_stars:
        cx_i = int(sx * width)
        cy_i = int(sy * height)
        arm = max(10, int(size * min(width, height)))
        for dy in range(-arm, arm + 1):
            for dx in range(-arm, arm + 1):
                ux = abs(dx) / arm
                uy = abs(dy) / arm
                core = math.exp(-(ux * ux + uy * uy) * 18.0)
                spike_x = math.exp(-uy * 26.0) * max(0.0, 1.0 - ux) ** 1.7
                spike_y = math.exp(-ux * 26.0) * max(0.0, 1.0 - uy) ** 1.7
                add_glow_pixel(cx_i + dx, cy_i + dy, core * 0.9 + (spike_x + spike_y) * 0.72)

    with tempfile.NamedTemporaryFile(suffix=".ppm", delete=False) as tmp:
        ppm_path = Path(tmp.name)

    try:
        with open(ppm_path, "wb") as f:
            f.write(f"P6\n{width} {height}\n255\n".encode("ascii"))
            f.write(buf)

        out_webp.parent.mkdir(parents=True, exist_ok=True)
        subprocess.run(
            [
                "ffmpeg",
                "-y",
                "-loglevel",
                "error",
                "-i",
                str(ppm_path),
                "-c:v",
                "libwebp",
                "-quality",
                "82",
                str(out_webp),
            ],
            check=True,
        )
    finally:
        if ppm_path.exists():
            ppm_path.unlink()


# 暖奶油 #fff7f2、玫瑰粉 #e8a4bd、丁香紫 #b89ac4、浅晴蓝 #b4d4e0、香槟金 #e8c898 色系
TRACK_SPECS = [
    (
        "voyaging-stars-farewell",
        [[53, 60, 64, 67], [55, 62, 67, 71], [57, 64, 67, 72], [53, 60, 65, 69]],
        [(0.4, 2.2, 76), (1.8, 1.8, 79), (3.1, 2.5, 81), (5.0, 2.0, 79), (6.4, 1.8, 76), (8.2, 2.6, 74), (10.5, 2.2, 72), (12.6, 2.0, 76), (14.4, 3.0, 79)],
        ((255, 244, 240), (236, 176, 200), (194, 166, 208), (242, 212, 176)),
        301,
        "moonlight",
    ),
    (
        "the-moored-boat",
        [[51, 58, 62, 65], [53, 60, 63, 67], [55, 62, 65, 70], [51, 58, 63, 67]],
        [(0.5, 2.0, 79), (2.0, 2.0, 77), (3.5, 2.2, 75), (5.4, 2.2, 77), (7.4, 2.5, 82), (9.8, 2.0, 79), (11.6, 2.2, 75), (13.8, 3.2, 74)],
        ((252, 243, 246), (186, 214, 226), (228, 186, 208), (244, 224, 214)),
        302,
        "ripple",
    ),
    (
        "when-blue-falls-into-night",
        [[46, 53, 58, 62], [48, 55, 58, 63], [51, 58, 62, 65], [46, 53, 57, 62]],
        [(0.4, 2.4, 74), (2.4, 2.2, 77), (4.4, 2.4, 79), (6.6, 2.2, 82), (8.8, 2.6, 79), (11.0, 2.2, 77), (13.2, 2.2, 74), (15.0, 2.8, 70)],
        ((244, 242, 250), (176, 204, 224), (190, 166, 208), (236, 198, 216)),
        303,
        "moonlight",
    ),
    (
        "ode-to-nameless-martyr",
        [[48, 55, 60, 64], [45, 52, 57, 60], [53, 60, 64, 69], [55, 59, 62, 67]],
        [(0.4, 2.4, 72), (2.2, 2.0, 76), (4.0, 2.6, 79), (6.2, 2.2, 76), (8.2, 2.4, 74), (10.4, 2.2, 72), (12.6, 2.4, 71), (14.8, 3.0, 72)],
        ((254, 244, 238), (234, 196, 164), (218, 174, 202), (244, 218, 210)),
        304,
        "stage",
    ),
    (
        "eversinging-song",
        [[55, 62, 66, 71], [52, 59, 62, 67], [48, 55, 59, 64], [50, 57, 62, 66]],
        [(0.3, 1.8, 79), (1.6, 1.8, 83), (3.0, 2.2, 81), (4.8, 2.0, 79), (6.6, 2.4, 78), (8.8, 2.0, 79), (10.8, 2.2, 83), (12.8, 2.2, 86), (14.8, 3.0, 83)],
        ((255, 246, 244), (240, 186, 208), (238, 212, 174), (196, 222, 232)),
        305,
        "ripple",
    ),
    (
        "whispered-whims-of-the-wind",
        [[50, 57, 61, 66], [52, 59, 64, 68], [54, 61, 66, 69], [57, 61, 64, 69]],
        [(0.3, 1.8, 74), (1.5, 1.8, 78), (2.8, 2.4, 81), (4.8, 1.9, 83), (6.5, 2.4, 81), (8.6, 2.0, 78), (10.4, 2.2, 76), (12.4, 2.2, 78), (14.6, 3.0, 81)],
        ((248, 248, 250), (186, 218, 228), (244, 206, 220), (242, 226, 198)),
        306,
        "ripple",
    ),
    (
        "nights-bright",
        [[52, 59, 63, 66], [56, 61, 64, 68], [57, 64, 68, 71], [59, 63, 66, 71]],
        [(0.3, 1.6, 76), (1.4, 1.6, 80), (2.6, 2.0, 83), (4.4, 1.8, 81), (6.0, 2.0, 80), (7.8, 2.0, 78), (9.6, 2.0, 80), (11.4, 2.2, 83), (13.6, 3.4, 85)],
        ((246, 240, 248), (194, 168, 210), (180, 210, 226), (236, 184, 206)),
        307,
        "stage",
    ),
    (
        "jazz-cat-acoustic",
        [[50, 57, 60, 64], [55, 59, 64, 69], [48, 55, 59, 64], [57, 60, 64, 67]],
        [(0.4, 1.8, 76), (1.7, 1.6, 79), (3.0, 2.0, 77), (4.7, 1.8, 76), (6.2, 2.2, 74), (8.4, 1.8, 72), (10.0, 2.0, 76), (12.0, 2.2, 79), (14.2, 3.2, 81)],
        ((255, 246, 238), (238, 204, 166), (234, 184, 204), (212, 188, 222)),
        308,
        "moonlight",
    ),
]

GALLERY_SPECS = [
    ("frame-01.webp", 640, 840, ((255, 244, 242), (236, 174, 198), (196, 168, 208), (244, 214, 182)), 401, "stage"),
    ("frame-02.webp", 720, 720, ((248, 242, 248), (196, 170, 212), (236, 186, 206), (186, 214, 226)), 402, "moonlight"),
    ("frame-03.webp", 640, 840, ((255, 245, 240), (238, 204, 170), (234, 176, 198), (210, 188, 222)), 403, "stage"),
    ("frame-04.webp", 920, 640, ((246, 244, 250), (182, 210, 224), (196, 168, 210), (242, 202, 218)), 404, "moonlight"),
    ("frame-05.webp", 720, 720, ((250, 248, 248), (184, 216, 226), (242, 194, 212), (240, 216, 184)), 405, "ripple"),
    ("frame-06.webp", 920, 640, ((255, 246, 240), (240, 206, 170), (236, 182, 202), (198, 216, 228)), 406, "stage"),
]


def clean_dir(directory: Path) -> None:
    if directory.exists():
        for f in directory.iterdir():
            if f.is_file():
                f.unlink()


def main() -> None:
    clean_dir(AUDIO_DIR)
    clean_dir(COVERS_DIR)
    clean_dir(GALLERY_DIR)

    # 清理不再使用的旧主页大图
    for obsolete in (PUBLIC / "images" / "hero-starlight.webp", PUBLIC / "images" / "artist-portrait.webp"):
        if obsolete.exists():
            obsolete.unlink()

    print("Generating warm editorial audio tracks (96kbps MP3) & covers (WebP)...")
    for track_id, chords, melody, palette, seed, motif in TRACK_SPECS:
        audio_path = AUDIO_DIR / f"{track_id}.mp3"
        cover_path = COVERS_DIR / f"{track_id}.webp"
        render_dreamy_track(audio_path, chords, melody, seed)
        render_editorial_webp(cover_path, 520, 520, palette, seed, motif)
        print(f"  + {track_id}: {audio_path.stat().st_size // 1024}KB mp3, {cover_path.stat().st_size // 1024}KB webp")

    print("Generating gallery editorial frames (WebP)...")
    for filename, w, h, palette, seed, motif in GALLERY_SPECS:
        p = GALLERY_DIR / filename
        render_editorial_webp(p, w, h, palette, seed, motif)
        print(f"  + gallery/{filename}: {p.stat().st_size // 1024}KB")

    print("All assets generated successfully.")


if __name__ == "__main__":
    main()
