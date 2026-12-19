"""Cuts the generated tracks into the game's loops and writes src/audio/music/*.mp3 and tracks.ts.

  D:/VoiceGen/env/Scripts/python.exe tools/music/loops.py TRACKS_DIR BATTLE MENU BOSS [OUT]
  (names without .wav, e.g. battle_12 menu_11 boss_13; OUT defaults to src/audio/music)

The battle track becomes two layers that play in step: `calm` is its sustained part with the top muffled (no drums),
`fight` is everything calm lacks. Both at full level give the whole track back. After Swat Sturm's music_layers.py.
"""
import json
import os
import sys

import librosa
import numpy as np
import soundfile as sf
from scipy.signal import butter, resample_poly, sosfiltfilt

HERE = os.path.dirname(os.path.abspath(__file__))
RATE = 32000                 # what the game decodes to; nothing above 16 kHz is kept
MARGIN = 0.4                 # seconds of the loop repeated on both sides, so a codec's delay never shows
XFADE = 0.12                 # seconds at the seam
LOUDNESS = -17.0             # RMS of every whole track, dB
PEAK = 0.9
LOOPS = {"battle": (32, 32), "menu": (0, 24), "boss": (32, 32)}   # first beat, length in bars


def rms_db(v):
    return 20 * np.log10(np.sqrt((v ** 2).mean()) + 1e-12)


def beat_grid(y, sr, bpm):
    """Time of beat 0 and the beat length, fitted over the whole track."""
    m = librosa.resample(y.mean(1).astype(np.float32), orig_sr=sr, target_sr=22050)
    o = librosa.onset.onset_strength(y=m, sr=22050, hop_length=64)
    _, b = librosa.beat.beat_track(onset_envelope=o, sr=22050, hop_length=64, bpm=bpm, tightness=800)
    t = librosa.frames_to_time(b, sr=22050, hop_length=64)
    i = np.arange(len(t))
    k = (t > 4) & (t < t[-1] - 4)
    beat, at = np.polyfit(i[k], t[k], 1)
    return at % beat, beat


def cut(path, bpm, kind):
    """The loop with half a second either side, its length in samples, and that half second."""
    y, sr = sf.read(path)
    first, beat = beat_grid(y, sr, bpm)
    off = abs(60 / beat - bpm) / bpm
    start, bars = LOOPS[kind]
    n, x = int(round(bars * 4 * beat * sr)), int(0.5 * sr)
    s0 = int((first + start * beat - 0.01) * sr)
    print(f"{kind}: {60 / beat:.2f} BPM, loop {n / sr:.2f} s from {s0 / sr:.2f} s of {len(y) / sr:.1f}")
    if off > 0.004:
        print(f"  ! the beat is not the {bpm} asked for; listen to the seam")
    if s0 < x:
        y, s0 = np.concatenate([np.zeros((x - s0, 2)), y]), x
    seg = y[s0 - x:s0 + n + x]
    if len(seg) < n + 2 * x:
        raise SystemExit(f"{kind}: the track is too short for the loop")
    return seg, n, x, sr


def seam(seg, n, x, sr):
    """Cut the loop and blend its start with what followed its end, so the last bar runs into the first."""
    out, c = seg[x:x + n].copy(), int(XFADE * sr)
    t = np.linspace(0, np.pi / 2, c)[:, None]
    out[:c] = seg[x:x + c] * np.sin(t) + seg[x + n:x + n + c] * np.cos(t)
    return out


def sustained(seg, sr):
    out = []
    for ch in seg.T.astype(np.float32):
        s = librosa.stft(ch, n_fft=4096, hop_length=1024)
        h, _ = librosa.decompose.hpss(s, kernel_size=(17, 31), margin=1.0, power=2.0)
        out.append(librosa.istft(h, hop_length=1024, length=len(ch)))
    return sosfiltfilt(butter(2, 1800, "lp", fs=sr, output="sos"), np.array(out).T, axis=0)


def write(out, name, loop, sr, gain):
    """The loop on a whole number of samples at RATE, with a margin of itself on both sides."""
    m = int(0.25 * sr)
    wrapped = np.concatenate([loop[-m:], loop, loop[:m]])
    n = int(round(len(loop) * RATE / sr))
    g = np.gcd(RATE, sr)
    low = resample_poly(wrapped, RATE // g, sr // g, axis=0)
    a = int(round(m * RATE / sr))
    low = low[a:a + n] * gain
    k = int(MARGIN * RATE)
    data = np.concatenate([low[-k:], low, low[:k]])
    path = os.path.join(out, name + ".mp3")
    with sf.SoundFile(path, "w", RATE, 2, format="MP3", subtype="MPEG_LAYER_III",
                      bitrate_mode="VARIABLE", compression_level=0.35) as f:
        f.write(np.clip(data, -1, 1).astype(np.float32))
    print(f"  {name}: {os.path.getsize(path) / 1024:.0f} KB, rms {rms_db(low):.1f} dB, peak {np.abs(low).max():.2f}")
    return {"lead": MARGIN, "loop": n / RATE}


def main():
    if len(sys.argv) < 5:
        raise SystemExit(__doc__)
    tracks = sys.argv[1]
    names = dict(zip(("battle", "menu", "boss"), sys.argv[2:5]))
    out = sys.argv[5] if len(sys.argv) > 5 else os.path.join(HERE, "../../src/audio/music")
    with open(os.path.join(HERE, "jobs.json"), encoding="utf-8") as f:
        jobs = {j["name"]: j for j in json.load(f)}

    info = {}
    for kind, name in names.items():
        seg, n, x, sr = cut(os.path.join(tracks, name + ".wav"), jobs[name]["bpm"], kind)
        whole = seam(seg, n, x, sr)
        gain = min(10 ** ((LOUDNESS - rms_db(whole)) / 20), PEAK / np.abs(whole).max())
        if kind == "battle":
            calm = sustained(seg, sr)
            info["calm"] = write(out, "calm", seam(calm, n, x, sr), sr, gain)
            info["fight"] = write(out, "fight", seam(seg - calm, n, x, sr), sr, gain)
        else:
            info[kind] = write(out, kind, whole, sr, gain)

    ids = ("menu", "calm", "fight", "boss")
    with open(os.path.join(out, "tracks.ts"), "w", encoding="utf-8", newline="\n") as f:
        f.write("// Written by tools/music/loops.py together with the files it names. Do not edit by hand.\n")
        f.writelines(f"import {i} from './{i}.mp3?url';\n" for i in ids)
        f.write("\nexport type MusicTrackId = 'menu' | 'calm' | 'fight' | 'boss';\n\n")
        f.write("/** Seconds: where the loop starts in the file, and how long it is. */\n")
        f.write("export const MUSIC_TRACKS: Record<MusicTrackId, { url: string; lead: number; loop: number }> = {\n")
        f.writelines(f"  {i}: {{ url: {i}, lead: {info[i]['lead']}, loop: {info[i]['loop']} }},\n" for i in ids)
        f.write("};\n")


if __name__ == "__main__":
    main()
