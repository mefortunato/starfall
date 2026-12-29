"""Turns the soundtrack's source tracks into the game's looping files (client/public/music/<track>.mp3).

    python tools/music/make-loops.py <folder with the source tracks>      # needs numpy, and ffmpeg on the PATH

The sources are full tracks with their own intros and endings (SOURCES below names them). Each is cut to its
body, its last seconds are crossfaded into its first so that it repeats without a seam, and it is brought to
one common loudness with a single gain, which leaves the dynamics inside the track as they were.
"""
import pathlib
import re
import subprocess
import sys

import numpy as np

SOURCES = {  # game track -> source file (without .mp3)
    'base-calm': 'beyond_the_last_ridge',
    'base-gathering': 'the_iron_horizon',
    'base-extinction': 'before_the_iron_gates_fall',
    'battle-team': 'storming_the_broken_gate',
    'battle-aliens': 'maw_of_the_hive',
    'battle-camp': 'fangs_of_the_cavern',
}
OUT = pathlib.Path(__file__).resolve().parents[2] / 'client' / 'public' / 'music'
RATE = 48000
CROSSFADE = 4.0     # seconds of the end laid over the start
LOUDNESS = -16.0    # LUFS


def ffmpeg(*args, data=None):
    return subprocess.run(['ffmpeg', '-hide_banner', '-nostats', *args], input=data, capture_output=True, check=True)


def trim(a, drop_db):
    """Cuts the quiet start and end: what is more than drop_db under the track's typical loudness."""
    step = RATE // 2
    rms = np.array([np.sqrt(np.mean(a[i:i + step] ** 2)) for i in range(0, len(a) - step, step)])
    loud = np.nonzero(rms > np.median(rms) * 10 ** (-drop_db / 20))[0]
    return a[loud[0] * step:(loud[-1] + 1) * step]


def loop(a):
    n = int(CROSSFADE * RATE)
    t = np.linspace(0, np.pi / 2, n, dtype=np.float32)[:, None]
    head = a[:n] * np.sin(t) + a[-n:] * np.cos(t)
    return np.concatenate([head, a[n:-n]])


def main():
    src = pathlib.Path(sys.argv[1])
    OUT.mkdir(parents=True, exist_ok=True)
    raw = ['-f', 'f32le', '-ar', str(RATE), '-ac', '2']
    for track, name in SOURCES.items():
        pcm = ffmpeg('-i', str(src / f'{name}.mp3'), *raw, '-').stdout
        a = np.frombuffer(pcm, np.float32).reshape(-1, 2)
        a = loop(trim(a, 10 if track.startswith('battle') else 16)).astype(np.float32)
        data = a.tobytes()
        log = ffmpeg(*raw, '-i', '-', '-af', 'ebur128', '-f', 'null', '-', data=data).stderr.decode()
        gain = LOUDNESS - float(re.findall(r'I:\s+(-?[\d.]+) LUFS', log)[-1])
        ffmpeg('-y', *raw, '-i', '-', '-af', f'volume={gain:.2f}dB,alimiter=limit=0.84:level=false', '-ar', str(RATE), '-b:a', '128k',
               '-map_metadata', '-1', str(OUT / f'{track}.mp3'), data=data)
        print(f'{track}: {len(a) / RATE:.0f} s, {gain:+.1f} dB')


if __name__ == '__main__':
    main()
