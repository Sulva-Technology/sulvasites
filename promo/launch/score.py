"""Original scores for the three launch films, made in code (no samples, nothing to license).
Usage: python promo/launch/score.py  ->  promo/audio/launch_<film>.wav"""
import wave
from pathlib import Path
import numpy as np

SR = 48000
OUT = Path(__file__).resolve().parent.parent / "audio"
OUT.mkdir(exist_ok=True)
rng = np.random.default_rng(7)
T = lambda d: np.arange(int(d * SR)) / SR
hz = lambda m: 440 * 2 ** ((m - 69) / 12)


def band(x, lo=0, hi=1e9, soft=0.25):
    f = np.fft.rfftfreq(len(x), 1 / SR) + 1e-9
    g = 1 / (1 + (f / hi) ** (1 / soft * 2)) / (1 + (max(lo, 1e-9) / f) ** (1 / soft * 2))
    return np.fft.irfft(np.fft.rfft(x) * g, len(x))


class Track:
    def __init__(self, d):
        self.n = int(d * SR); self.dry = np.zeros((self.n, 2)); self.wet = np.zeros((self.n, 2)); self.duckable = np.zeros((self.n, 2)); self.d = np.ones(self.n)

    def add(self, x, t, g=1.0, pan=0.0, wet=0.2, duck=False):
        i = int(t * SR)
        if i >= self.n: return
        x = x[: self.n - i]; st = np.stack([x * np.sqrt((1 - pan) / 2), x * np.sqrt((1 + pan) / 2)], 1) * g
        (self.duckable if duck else self.dry)[i : i + len(x)] += st
        self.wet[i : i + len(x)] += st * wet

    def pump(self, t, depth=0.5, rel=0.16):
        i = int(t * SR); x = 1 - depth * np.exp(-T(0.6) / rel); j = min(self.n, i + len(x)); self.d[i:j] = np.minimum(self.d[i:j], x[: j - i])

    def save(self, name, fade=0.6, room=2.4, wet=0.5):
        L = int(room * SR); ir = rng.standard_normal((L, 2)) * np.exp(-T(room) * 6.9 / room)[:, None]
        for c in (0, 1): ir[:, c] = band(ir[:, c], 180, 5200)
        ir /= np.sqrt((ir**2).sum(0)); N = 2 ** int(np.ceil(np.log2(self.n + L)))
        rv = np.stack([np.fft.irfft(np.fft.rfft(self.wet[:, c], N) * np.fft.rfft(ir[:, c], N), N)[: self.n] for c in (0, 1)], 1)
        m = self.dry + self.duckable * self.d[:, None] + rv * wet
        m = np.stack([band(m[:, c], 28, 17000) for c in (0, 1)], 1)
        m /= np.percentile(np.abs(m), 99.7) + 1e-9; m = np.tanh(m * 0.95); m *= 0.89 / np.abs(m).max()
        k = int(fade * SR); m[-k:] *= np.linspace(1, 0, k)[:, None] ** 1.5
        with wave.open(str(OUT / f"launch_{name}.wav"), "wb") as w:
            w.setnchannels(2); w.setsampwidth(2); w.setframerate(SR); w.writeframes((m * 32767).astype("<i2").tobytes())
        print("ok", name, round(self.n / SR, 1), "s")


# ---------- instruments ----------
def env(d, a=0.005, r=0.1):
    t = T(d); return np.clip(t / a, 0, 1) * np.clip((d - t) / r, 0, 1)
def piano(m, d=3.0, soft=1.0):
    t = T(d); f = hz(m); x = sum(np.sin(2 * np.pi * f * k * np.sqrt(1 + 0.0004 * k * k) * t + k) * np.exp(-t * (0.9 + 0.75 * k)) / k ** (1.25 + soft * 0.5) for k in range(1, 9))
    return (x + 0.06 * band(rng.standard_normal(len(t)), 300, 2200) * np.exp(-t * 60)) * env(d, 0.004, 0.3)
def pluck(m, d=0.7, br=1.0):
    t = T(d); f = hz(m); return (np.sin(2 * np.pi * f * t + 1.6 * br * np.exp(-t * 14) * np.sin(2 * np.pi * f * 3 * t)) * np.exp(-t * 7) + 0.25 * np.sin(4 * np.pi * f * t) * np.exp(-t * 12)) * env(d, 0.002, 0.1)
def pad(notes, d, a=0.8, r=1.0, hi=1400):
    t = T(d); x = np.zeros(len(t))
    for m in notes:
        for dt in (-0.07, 0.0, 0.08):
            p = hz(m + dt) * t + rng.random(); x += 2 * (p % 1) - 1
    return band(x / len(notes) / 3, 60, hi) * env(d, a, r)
def bass(m, d, hi=420):
    t = T(d); p = hz(m) * t; return (np.sin(2 * np.pi * p) + 0.35 * band(2 * (p % 1) - 1, 30, hi)) * env(d, 0.008, 0.06)
def kick(d=0.45, g=1.0): t = T(d); return np.tanh(2.0 * np.sin(2 * np.pi * (48 * t + 9.5 * (1 - np.exp(-t * 28)))) * np.exp(-t * 7.5)) * env(d, 0.001, 0.05) * g
def hat(d=0.06): t = T(d); return band(rng.standard_normal(len(t)), 7500, 16000) * np.exp(-t * 70)
def clap(): t = T(0.3); return band(rng.standard_normal(len(t)), 900, 7000) * (np.exp(-t * 20) + 0.6 * np.exp(-np.abs(t - 0.012) * 400)) * 0.8
def boom(d=3.5): t = T(d); return np.tanh(1.8 * np.sin(2 * np.pi * (32 * t + 12 * (1 - np.exp(-t * 9)))) * np.exp(-t * 1.3)) + 0.5 * band(rng.standard_normal(len(t)), 40, 900) * np.exp(-t * 5)
def braam(m, d=2.6): x = pad([m, m + 12, m + 7], d, 0.03, 1.4, 900); return np.tanh(3.2 * x) * np.exp(-T(d) * 0.7)
def riser(d, lo=300, hi=9000):
    n = rng.standard_normal(int(d * SR)); k = 12; o = np.zeros(len(n)); w = len(n) // k
    for i in range(k + 1):
        c = lo * (hi / lo) ** (i / k); win = np.clip(1 - np.abs(np.arange(len(n)) - i * w) / w, 0, 1); o += band(n, c * 0.6, c * 1.6) * win
    return o * (T(d) / d) ** 2
def whoosh(d=0.6, c=1600): n = band(rng.standard_normal(int(d * SR)), c * 0.4, c * 2); return n * np.sin(np.pi * T(d) / d) ** 3
def tick(f=2600, d=0.05): t = T(d); return (np.sin(2 * np.pi * f * t) * 0.6 + band(rng.standard_normal(len(t)), 2500, 9000)) * np.exp(-t * 130)
def key(): return tick(1500 + rng.random() * 900, 0.04) * (0.6 + rng.random() * 0.5)
def popp(f=520): t = T(0.16); return np.sin(2 * np.pi * (f * t + 60 * t * t * 8)) * np.exp(-t * 30) * env(0.16, 0.002, 0.03)
def bell(m, d=2.4): t = T(d); f = hz(m); return sum(np.sin(2 * np.pi * f * r * t) * np.exp(-t * (2 + i * 1.6)) / (i + 1) for i, r in enumerate((1, 2.76, 5.4))) * env(d, 0.002, 0.3)
def shutter(): x = np.zeros(int(0.16 * SR)); a = tick(3400); x[: len(a)] += a; j = int(0.07 * SR); x[j : j + len(a)] += a * 0.7; return x


def trailer():
    s = Track(44)
    s.add(pad([26, 38, 45], 4.0, 1.6, 0.15, 260), 0, 1.4, wet=0.5)
    s.add(band(rng.standard_normal(int(3.45 * SR)), 200, 1600) * env(3.45, 1.4, 0.05), 0, 0.05)
    for t, m in ((0.4, 62), (0.85, 65), (1.2, 69), (2.3, 67), (2.85, 62)): s.add(piano(m, 2.6), t, 0.55, wet=0.7)
    s.add(riser(0.55), 3.4, 0.25)
    for t in (4.0, 8.4): s.add(boom(), t, 0.95, wet=0.4)
    s.add(boom(2), 5.9, 0.4)
    for t, d, ch in ((4, 3.4, (38, 50, 57, 62, 65)), (7.4, 3.0, (34, 46, 53, 58, 62)), (10.4, 2.8, (41, 48, 53, 57, 60)), (13.2, 2.8, (36, 48, 55, 60, 64))): s.add(pad(ch, d + 0.7, 0.35, 0.8, 1000), t, 1.1, wet=0.5)
    for i in range(24):
        t = 4 + i * 0.5; s.add(tick(2100 if i % 2 else 2700), t, 0.16, pan=0.4 if i % 2 else -0.4)
        if i % 4 == 0: s.add(kick(), t, 0.5); s.add(kick(), t + 0.25, 0.28)
    for t, m in ((4.15, 69), (5.1, 65), (6.0, 67), (7.55, 65), (8.55, 62), (9.25, 58), (10.8, 60), (11.7, 65)): s.add(piano(m, 2.4), t, 0.42, wet=0.6)
    for i in range(4): s.add(shutter(), 10.45 + i * 0.12, 0.3, pan=(-0.6, 0.6)[i % 2])
    s.add(whoosh(0.5), 12.85, 0.6)
    for t in (13.37, 14.22, 14.92, 15.52): s.add(whoosh(0.4, 3800), t - 0.05, 0.32); s.add(kick(), t - 0.12, 0.45)
    s.add(whoosh(1.3, 500), 15.8, 0.8, wet=0.6); s.add(boom(4), 16.0, 0.75, wet=0.6); s.add(pad([26, 38], 2.4, 0.2, 0.8, 220), 16, 1.2)
    s.add(piano(62, 3), 18.35, 0.5, wet=0.9); s.add(piano(61, 3), 19.1, 0.5, wet=0.9)
    s.add(piano(65, 2), 20.8, 0.55, wet=0.8); s.add(piano(69, 2), 21.4, 0.65, wet=0.8); s.add(riser(1.4), 20.6, 0.6); s.add(pad([38, 50, 57], 1.5, 1.3, 0.05, 1600), 20.5, 0.9)
    prog = [(38, 50, 57, 62, 65, 69), (34, 46, 53, 58, 62, 65), (41, 48, 53, 57, 60, 65), (36, 48, 55, 60, 64, 67), (38, 50, 57, 62, 65, 74)]
    for b, ch in enumerate(prog):
        t0 = 22 + b * 2; s.add(boom(2.4), t0, 0.7 if b else 1.0, wet=0.3); s.add(braam(ch[0], 2.4), t0, 0.75, wet=0.3); s.add(pad(ch, 2.3, 0.04, 0.4, 2600), t0, 1.3, wet=0.4, duck=True)
        for i in range(8):
            t = t0 + i * 0.25; s.add(pluck(ch[2 + (i * 2) % 4] + 12, 0.5), t, 0.3, pan=0.5 * (-1) ** i, wet=0.4, duck=True); s.add(hat(), t, 0.22, pan=0.2); s.add(hat(), t + 0.125, 0.1, pan=-0.3)
            s.add(bass(ch[0], 0.22), t, 0.5, duck=True)
        for t in (0, 0.75, 1.0, 1.625): s.add(kick(), t0 + t, 0.95); s.pump(t0 + t)
        for t in (0.5, 1.5): s.add(clap(), t0 + t, 0.55, wet=0.3)
    s.add(tick(), 27.0, 0.6); s.add(bell(81), 27.42, 0.4, wet=0.6)
    for i in range(12): s.add(clap(), 30.4 + i * 0.14, 0.15 + i * 0.035)
    s.add(riser(1.6), 30.45, 0.5); s.add(boom(4), 32.2, 1.0, wet=0.6)
    for t, ch in ((32.2, (29, 41, 53, 57, 60, 65)), (34.0, (34, 46, 53, 58, 62, 65)), (36.2, (36, 48, 55, 60, 64)), (38.5, (29, 41, 53, 60, 65, 69))): s.add(pad(ch, 2.6 if t < 38 else 5.4, 0.25, 1.2, 1500), t, 1.0, wet=0.6)
    for t, m in ((32.45, 69), (32.85, 72), (34.3, 74), (34.7, 77), (35.4, 72), (36.45, 67), (37.1, 72), (38.5, 77), (39.3, 81), (40.0, 84), (40.7, 77)): s.add(piano(m, 3), t, 0.5, wet=0.7)
    s.add(boom(4.5), 38.5, 0.9, wet=0.6); s.add(bell(89, 4), 38.55, 0.18, wet=1)
    s.save("trailer", 0.9, 3.2, 0.55)


def product():
    s = Track(58); B = 0.5
    prog = [(45, 57, 61, 64, 68), (42, 54, 57, 61, 64), (38, 50, 57, 61, 66), (40, 52, 56, 59, 66)]
    s.add(pad(prog[0], 6, 1.2, 1, 700), 0, 0.7, wet=0.5); s.add(pad(prog[1], 5.6, 0.6, 1, 800), 5.8, 0.7, wet=0.5)
    s.add(popp(420), 0.15, 0.5)
    for i in range(34): s.add(key(), 1.15 + i * 1.75 / 34, 0.2, pan=rng.random() * 0.4 - 0.2)
    for t in (2.95, 3.15, 3.37, 3.59, 4.3): s.add(popp(480 + 60 * rng.random()), t, 0.5)
    for t in (5.45, 10.85, 22.75, 28.4, 31.4, 37.8, 44.8, 49.4, 53.7): s.add(whoosh(0.8, 1300), t, 0.4, wet=0.4)
    for i in range(8): s.add(pluck(69 + (0, 2, 4, 7, 9, 12, 14, 16)[i], 0.4), 6.1 + i * 0.13, 0.3, pan=i / 8 - 0.4); s.add(tick(900), 8.1 + i * 0.16, 0.3)
    s.add(riser(1.0, 400, 7000), 10.2, 0.25)
    for b in range(21):  # 11.2 s to 53.2 s, 2 s bars
        t0 = 11.2 + b * 2; ch = prog[b % 4]; night = 31.4 <= t0 + 0.5 < 37.8; thin = b < 2
        s.add(pad(ch, 2.5, 0.08, 0.5, 900 if night else 1700), t0, 0.75, wet=0.4, duck=True)
        for i in range(16):
            t = t0 + i * B / 4
            if i % 2 == 0 or (i * 5 + b) % 7 == 0: s.add(pluck(ch[1 + (i * 3 + b) % 4] + (12 if not night else 0), 0.45, 0.8), t, 0.34, pan=0.55 * np.sin(i * 1.7), wet=0.45, duck=True)
            if not thin and i % 4 == 2: s.add(hat(0.08), t, 0.2, pan=0.2)
            elif not thin: s.add(hat(0.03), t, 0.06, pan=-0.2)
        for i in range(4):
            if not thin: s.add(kick(0.35), t0 + i * B, 0.62); s.pump(t0 + i * B, 0.4)
            s.add(bass(ch[0] - 12 if ch[0] > 41 else ch[0], 0.2), t0 + i * B + 0.25, 0.55, duck=True)
            if not thin and i % 2: s.add(clap(), t0 + i * B, 0.26, wet=0.3)
    s.add(boom(3), 11.2, 0.4, wet=0.4); s.add(bell(88), 12.5, 0.25, wet=0.8)
    for i in range(6): s.add(popp(440), 15.7 + i * 0.42, 0.4); s.add(bell(76 + (0, 2, 5, 7, 9, 12)[i], 1.2), 15.72 + i * 0.42, 0.24, wet=0.6)
    for i in range(38): s.add(key(), 24.3 + i * 1.9 / 38, 0.2)
    s.add(tick(700, 0.08), 26.5, 0.7)
    for i in range(3): s.add(bell(81 + 4 * i, 0.9), 27.4 + i * 0.4, 0.3, wet=0.5)
    s.add(bell(93, 1.6), 29.55, 0.3, wet=0.7); s.add(boom(3), 28.7, 0.35, wet=0.3); s.add(boom(3), 31.6, 0.55, wet=0.4)
    for i in range(7): s.add(whoosh(0.35, 2800), 32.75 + i * 0.62, 0.16); s.add(bell((81, 85, 88)[(0, 1, 2, 0, 1, 2, 0)[i]], 0.9), 33.7 + i * 0.62, 0.26, wet=0.6)
    for i, t in enumerate((40.7, 41.9, 43.3)): s.add(tick(800, 0.08), t - 0.05, 0.4); s.add(bell(81 + (0, 4, 7)[i], 1.2), t, 0.34, wet=0.6)
    for i in range(3): s.add(popp(460 + i * 60), 50.5 + i * 0.25, 0.4)
    s.add(boom(4), 53.9, 0.6, wet=0.5); s.add(pad((45, 57, 61, 64, 69, 73), 4.1, 0.1, 1.8, 1600), 53.9, 1.0, wet=0.6)
    for i, m in enumerate((69, 73, 76, 81, 85)): s.add(bell(m, 2.5), 54.9 + i * 0.16, 0.26, wet=0.8)
    s.save("product", 0.6, 2.0, 0.42)


def minimal():
    s = Track(32)
    for t, m in ((0.3, 64), (0.45, 67), (0.6, 71), (1.8, 62), (1.92, 66), (2.1, 69)): s.add(piano(m, 2.4), t, 0.6, wet=0.6)
    for i in range(27): s.add(key(), 3.05 + i * 1.25 / 27, 0.3)
    s.add(whoosh(1.4, 900), 4.7, 0.35, wet=0.6)
    for i in range(9): s.add(bell(76 + (0, 3, 7, 10, 12, 15, 10, 7, 3)[i], 1.4), 4.85 + i * 0.17, 0.12, pan=np.sin(i * 2.1) * 0.8, wet=0.9)
    for t, m in ((6.7, 59), (6.9, 64), (7.1, 67)): s.add(piano(m, 2.6), t, 0.55, wet=0.6)
    for t in (9.15, 9.95, 10.35, 10.7): s.add(shutter(), t, 0.55, wet=0.3)
    s.add(piano(57, 2.6), 9.1, 0.55, wet=0.6); s.add(piano(60, 2.6), 9.2, 0.5, wet=0.6)
    for i in range(6): s.add(whoosh(0.16, 2600), 11.5 + i * 0.2, 0.5); s.add(kick(0.2), 11.6 + i * 0.2, 0.3)
    for t, m in ((13.6, 60), (13.8, 64), (14.05, 67)): s.add(piano(m, 3), t, 0.5, wet=0.7)
    for t in (14.7, 15.1, 15.5): s.add(tick(1200, 0.06), t, 0.45, wet=0.5)
    for t, m in ((17.0, 64), (17.35, 67), (17.55, 71)): s.add(piano(m, 2), t, 0.6, wet=0.5)
    s.add(riser(1.5, 300, 9000), 17.1, 0.5)
    prog = [(40, 52, 59, 64, 67, 71), (36, 48, 55, 60, 64, 71), (43, 50, 55, 59, 62, 71), (38, 50, 57, 62, 66, 69)]; B = 0.6
    for b in range(4):  # 100 BPM groove, then the wordmark on 26.4
        n = 4 if b < 3 else 1; t0 = 18.6 + b * 4 * B; ch = prog[b]
        s.add(pad(ch, n * B + 0.4, 0.04, 0.4, 2000), t0, 1.0, wet=0.35, duck=True)
        for i in range(n * 4):
            t = t0 + i * B / 4; s.add(hat(0.05), t, 0.2 if i % 4 == 2 else 0.08, pan=0.25 * (-1) ** i)
            if i % 2 == 0 or i % 8 == 5: s.add(pluck(ch[2 + (i * 3) % 4] + 12, 0.45), t, 0.32, pan=0.5 * np.sin(i), wet=0.4, duck=True)
        for i in range(n):
            t = t0 + i * B; s.add(kick(), t, 0.95); s.pump(t); s.add(bass(ch[0], 0.24), t + 0.3, 0.7, duck=True)
            if i % 2: s.add(clap(), t, 0.5, wet=0.25)
            s.add(whoosh(0.3, 2400), t - 0.12, 0.2)
        s.add(kick(), t0 + 0.45 * B * 4, 0.5)
    s.add(tick(800, 0.08), 21.75, 0.5); s.add(bell(88, 1.4), 22.85, 0.4, wet=0.6)
    s.add(boom(4.5), 26.45, 1.1, wet=0.5); s.add(pad((40, 52, 59, 64, 68, 71, 76), 5.5, 0.03, 3.2, 2400), 26.45, 1.4, wet=0.6)
    for t, m in ((26.45, 76), (27.6, 80), (28.0, 83), (28.7, 88)): s.add(piano(m, 3), t, 0.6, wet=0.7)
    s.save("minimal", 0.9, 2.6, 0.5)


if __name__ == "__main__":
    trailer(); product(); minimal()
