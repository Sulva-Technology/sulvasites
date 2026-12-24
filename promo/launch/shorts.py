"""Sound for the four shorts: real recordings only (see audio/src/CREDITS.md).

  python3 shorts.py            writes ../audio/launch_<film>.wav
Event times come from shorts.json, which the pictures read too.
"""
import json, re, subprocess, sys
from pathlib import Path
import numpy as np

HERE = Path(__file__).parent; SRC = HERE.parent / "audio/src"; OUT = HERE.parent / "audio"; SR = 48000
E = json.loads((HERE / "shorts.json").read_text())


def load(name, start=0.0, dur=None, af=None):
    cmd = ["ffmpeg", "-nostdin", "-v", "error", "-ss", str(start)] + (["-t", str(dur)] if dur else []) + ["-i", str(SRC / f"{name}.mp3")]
    cmd += (["-af", af] if af else []) + ["-ac", "2", "-ar", str(SR), "-f", "f32le", "-"]
    return np.frombuffer(subprocess.run(cmd, check=True, stdin=subprocess.DEVNULL, capture_output=True).stdout, np.float32).reshape(-1, 2).copy()


def level(x, db):
    """Scale to an RMS level, measured on the louder half so gaps do not count."""
    p = np.sort((x**2).mean(1))[len(x) // 2:]
    return x * 10 ** (db / 20) / (np.sqrt(p.mean()) + 1e-9)


def edges(x, a=0.008, b=0.03):
    n, m = min(len(x), int(a * SR)), min(len(x), int(b * SR))
    x[:n] *= np.linspace(0, 1, n)[:, None]; x[len(x) - m:] *= np.linspace(1, 0, m)[:, None]
    return x


def hit(name, around, window=0.4):
    """Where the strongest drum hit falls close to a point in a song."""
    y = load(name, around - window, 2 * window).mean(1); h = 240
    e = np.log(1e-5 + np.array([np.abs(np.diff(y[k:k + 480])).mean() for k in range(0, len(y) - 480, h)]))
    return around - window + (int(np.argmax(e[4:] - e[:-4])) + 3) * h / SR


def bright(x, db):
    """Set the level of a scratchy sound by its treble, which is the part that cuts through music."""
    return np.clip(x * 10 ** (db / 20) / (np.sqrt((np.diff(x, axis=0) ** 2).mean()) + 1e-9), -.7, .7)


def dip(spans, dur, depth=0.5):
    """A gain curve that lowers the music while something prints or writes."""
    g = np.ones(int(dur * SR), np.float32)
    for a, b in spans: g[int(a * SR):int(b * SR)] = depth
    n = 1440; return np.convolve(np.pad(g, (n // 2, n - n // 2 - 1), "edge"), np.ones(n) / n, "valid")[:, None]


class Mix:
    def __init__(self, dur): self.x = np.zeros((int(dur * SR), 2), np.float32)

    def add(self, t, s, gain=0.0):
        a = max(0, int(t * SR)); s = s[: len(self.x) - a]; self.x[a:a + len(s)] += s * 10 ** (gain / 20)

    def save(self, film):
        x = edges(self.x, 0.004, 0.35); raw = OUT / f"_{film}.wav"
        cmd = ["ffmpeg", "-nostdin", "-v", "error", "-y", "-f", "f32le", "-ar", str(SR), "-ac", "2", "-i", "-"]
        subprocess.run(cmd + ["-c:a", "pcm_f32le", str(raw)], input=x.tobytes(), check=True)
        r = subprocess.run(["ffmpeg", "-nostdin", "-i", str(raw), "-af", "ebur128", "-f", "null", "-"], capture_output=True, text=True).stderr
        gain = -14 - float(re.findall(r"I:\s+(-[\d.]+) LUFS", r)[-1])
        subprocess.run(["ffmpeg", "-nostdin", "-v", "error", "-y", "-i", str(raw), "-af", f"volume={gain:.2f}dB,aresample=192000,alimiter=limit=0.83:level=0:attack=2:release=60,aresample=48000", "-c:a", "pcm_s16le", str(OUT / f"launch_{film}.wav")], check=True)
        raw.unlink(); print(film, f"{len(x) / SR:.2f} s, gain {gain:+.1f} dB")


def music(m, name, start, a, b, db, af=None, out=0.03):
    m.add(a, edges(level(load(name, start + a, b - a, af), db), 0.01, out))


def receipt():
    e = E["receipt"]; m = Mix(e["dur"])
    pr = load("printer", 0, 20); env = np.array([np.abs(pr[k:k + 2400]).mean() for k in range(0, len(pr) - 2400, 2400)])
    best = lambda d: int(np.argmax(np.convolve(env, np.ones(int(d * 20)), "valid"))) * 2400
    s0 = hit("afro-sax-freakout", 24 + e["r2"]) - e["r2"]
    music(m, "afro-sax-freakout", s0, 0, e["wont"], -19)
    music(m, "afro-sax-freakout", s0, e["r2"], e["dur"], -17)
    keys = ("l1", "l2", "l3", "l4", "total", "thanks", "wont"); m.x *= dip([(e[k], e[k] + .42) for k in keys] + [(e["r2"], e["r2"] + 1.5)], e["dur"])
    short, long = best(0.45), best(1.5)
    for k in keys: m.add(e[k], edges(bright(pr[short:short + int(0.44 * SR)].copy(), -29)))
    m.add(e["r2"], edges(bright(pr[long:long + int(1.5 * SR)].copy(), -32)))
    if (SRC / "tear.mp3").exists(): m.add(e["tear"] - 0.05, edges(level(load("tear", 0.3, 0.6), -16)))
    m.save("receipt")


def wall():
    e = E["wall"]; m = Mix(e["dur"]); s0 = hit("anya-ukwu", 12 + e["roll"]) - e["roll"]
    music(m, "anya-ukwu", s0, 0, e["roll"], -22, "highpass=f=220,lowpass=f=3200")
    music(m, "anya-ukwu", s0, e["roll"], e["dur"], -16, out=0.3)
    mk = load("marker", 0, 50); w = SR // 4; hf = np.array([np.sqrt((np.diff(mk[k:k + w], axis=0) ** 2).mean()) for k in range(0, len(mk) - w, w)])
    ev = (("x1", .35), ("w1", .75), ("x2", .35), ("w2", .95), ("x3", .3), ("w3", 1.05), ("w4", 1.15), ("new", 1.0), ("end", .6))
    m.x *= dip([(e[k], e[k] + d) for k, d in ev[:7]], e["dur"], .6); used = []
    for k, d in ev:  # the steadiest stretches of writing: no cap snaps, no squeals
        n = int(d * 4) + 1; free = [q for q in range(len(hf) - n) if all(abs(q - u) > 5 for u in used) and hf[q:q + n].min() > np.median(hf) * .4]
        q = min(free or range(len(hf) - n), key=lambda q: hf[q:q + n].max() / hf[q:q + n].min()); used.append(q)
        m.add(e[k], edges(bright(mk[q * w:q * w + int(d * SR)].copy(), -33 if e[k] < e["roll"] else -37)))
    if (SRC / "roller.mp3").exists(): m.add(e["roll"], edges(bright(load("roller", 1, 1.3), -31), .02, .15))
    m.add(e["post"] + .1, edges(level(load("tap", 0, .25, "lowpass=f=1800,atrim=0:0.25"), -14)))
    m.save("wall")


def danfo():
    e = E["danfo"]; m = Mix(e["dur"]); s0 = hit("garri-gwu", 6 + e["exp"]) - e["exp"]
    music(m, "garri-gwu", s0, 0, e["last"], -18)
    music(m, "garri-gwu", s0, e["exp"], e["dur"], -16, out=0.3)
    street = level(load("lagos-bus-stop", 20, e["dur"]), -25); n = int(e["last"] * SR); k = int(e["exp"] * SR)
    m.add(0, street[:n].copy()); m.add(e["last"], street[n:k].copy(), 5); m.add(e["exp"], street[k:].copy(), -4)
    m.save("danfo")


def flyer():
    e = E["flyer"]; m = Mix(e["dur"]); s0 = hit("one-night-in-africa", 20 + e["peel"]) - e["peel"]
    music(m, "one-night-in-africa", s0, 0, e["peel"], -24, "lowpass=f=420")
    music(m, "one-night-in-africa", s0, e["peel"], e["dur"], -16, out=0.3)
    tp = load("tap", 0, 12); env = np.array([np.abs(tp[k:k + 240]).max() for k in range(0, len(tp), 240)]); hits = []
    for k in np.argsort(-env):
        if all(abs(k - q) > 40 for q in hits): hits.append(int(k))
        if len(hits) == 10: break
    ev = ["tap1", "tap2", "tap3", "tap4", "tapB", "tapC"]
    for t, q in zip([e[k] for k in ev] + [e["open"] - .1, e["price"] + .45, e["time"] - .1, e["book"]], hits):
        a = max(0, q * 240 - 960); x = tp[a:a + int(.16 * SR)].copy(); m.add(t - .02, edges(x / np.abs(x).max() * (.5 if t < e["cant"] else .32), .002, .05))
    m.save("flyer")


for f in sys.argv[1:] or list(E): globals()[f]()
