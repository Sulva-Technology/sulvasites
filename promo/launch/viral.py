"""Voice, timing and soundtrack for the "viral" film. Words live in viral.json.
Usage: python promo/launch/viral.py <kokoro.onnx> <voices.bin> [voice]"""
import json, re, sys
from pathlib import Path
import numpy as np
from kokoro_onnx import Kokoro
from score import SR, T, Track, band, bell, boom, clap, env, hat, hz, kick, pad, pluck, popp, riser, tick, whoosh, rng

HERE = Path(__file__).resolve().parent
A = HERE / "assets/viral"; A.mkdir(parents=True, exist_ok=True)
k = Kokoro(sys.argv[1], sys.argv[2]); voice = sys.argv[3] if len(sys.argv) > 3 else "af_heart"
PAUSE = {"hook": .25, "ask": .55, "wait": .45, "morn": .7, "gone": .75, "all": .3, "rew": 1.15, "again": .3, "book": .55, "notif": 1.5, "every": .12, "need": .4, "cta": .45, "share": 1.0}
GAP = {"wait": .38, "gone": .3, "book": .38, "notif": .45, "every": .13, "again": .25}
t, beats, clips = 0.12, [], []
for b in json.loads((HERE / "viral.json").read_text()):
    t0, ps = t if beats else 0, []
    for i, (say, show) in enumerate(b["p"]):
        x, sr = k.create(say, voice=voice, speed=1.22, lang="en-us")
        loud = np.where(np.abs(x) > 0.012)[0]; x = x[max(0, loud[0] - 200): loud[-1] + 1200]
        x[:200] *= np.linspace(0, 1, 200); x[-900:] *= np.linspace(1, 0, 900); x = x * (0.1 / np.sqrt(np.mean(x[np.abs(x) > 0.01] ** 2)))
        d = len(x) / sr; clips.append((t, np.interp(np.arange(int(d * SR)) * sr / SR, np.arange(len(x)), x)))
        ps.append({"t": round(t, 3), "d": round(d, 3), "show": show}); t += d + (GAP.get(b["id"], .16) if i < len(b["p"]) - 1 else 0)
    t += PAUSE[b["id"]] * .82; beats.append({"id": b["id"], "t0": round(t0, 3), "t1": round(t, 3), "p": ps})
total = round(np.ceil(t * 30) / 30, 4)
(A / "timeline.json").write_text(json.dumps({"total": total, "beats": beats}, indent=1))
B = {b["id"]: b for b in beats}; P = lambda id, i=0: B[id]["p"][i]["t"]

m, fx, vo = Track(total), Track(total), np.zeros(int(total * SR))
for a, x in clips: i = int(a * SR); vo[i:i + len(x)] += x[: len(vo) - i]
def log(n, d=.34):  # log drum: a bass note that dips in pitch
    q = T(d); f = hz(n) * (1 + .9 * np.exp(-q * 38)); return np.tanh(2.2 * np.sin(2 * np.pi * np.cumsum(f) / SR)) * np.exp(-q * 6) * env(d, .002, .05)
# act one: night, low drone and a clock
r0, on = B["rew"]["t0"], B["again"]["t0"]
m.add(pad([33, 45, 52], r0, .4, .2, 320), 0, 1.0, wet=.4)
for i in range(int(r0 / .5)):
    m.add(tick(1900 if i % 2 else 2500), i * .5, .22, pan=.3 if i % 2 else -.3)
    if i % 4 == 0: m.add(kick(.4), i * .5, .34); m.add(kick(.4), i * .5 + .22, .2)
# act two: bright, log drums and shakers at 112 bpm
q = 60 / 112 / 4; prog = [(45, 57, 61, 64, 68), (42, 54, 57, 61, 64), (38, 50, 57, 61, 66), (40, 52, 56, 59, 66)]
for bar in range(int((total - on) / (16 * q)) + 1):
    b0, ch = on + bar * 16 * q, prog[bar % 4]
    m.add(pad(ch, 16 * q + .4, .05, .5, 1700), b0, .7, wet=.4)
    for s in (0, 4, 8, 12): m.add(kick(.35), b0 + s * q, .5)
    for s in (4, 12): m.add(clap(), b0 + s * q, .22, wet=.3)
    for s in range(16): m.add(hat(.05), b0 + s * q, .16 if s % 4 == 2 else .07, pan=.25)
    for s, n in ((0, 0), (3, 0), (6, 7), (10, 0), (11, 12), (14, 7)): m.add(log(ch[0] - 12 + n if ch[0] > 41 else ch[0] + n), b0 + s * q, .62)
    for s, n in ((0, 1), (3, 3), (6, 2), (8, 4), (11, 3), (14, 2)): m.add(pluck(ch[n] + 12, .5, .8), b0 + s * q, .26, pan=.4 * (-1) ** s, wet=.4)
# effects, each on its picture
fx.add(boom(2.6), .02, .9, wet=.3)
ding = lambda a, g=.4: (fx.add(bell(88, .7), a, g), fx.add(bell(93, .8), a + .09, g))
ding(P("ask", 1) - .1); ding(P("wait", 1)); fx.add(popp(520), P("morn") + .7, .6); ding(P("gone") - .15, .5)
fx.add(boom(3), P("gone", 1) + .25, 1.0, wet=.4)
for i in range(4): fx.add(popp(440 + 60 * i), P("all", 1) + B["all"]["p"][1]["d"] * (.02 + .25 * i), .55, pan=(-.4, .4)[i % 2])
for i in range(8): fx.add(popp(420 + 30 * i), P("all", 2) + i * .17, .28, pan=.5 * (-1) ** i)
rw = r0 + .1; n = T(on - rw); en = np.clip(n / .02, 0, 1) * np.clip((n[-1] - n) / .05, 0, 1); fx.add(np.sin(2 * np.pi * np.cumsum(500 + 1700 * (n / n[-1]) + 260 * np.sin(2 * np.pi * 17 * n)) / SR) * .25 * en + band(rng.standard_normal(len(n)), 1500, 7000) * .12 * en, rw, .6)
fx.add(riser(on - rw), rw, .4); fx.add(boom(2), on, .7, wet=.3); fx.add(whoosh(.5, 1800), P("again", 1) - .15, .7)
for i in (0, 1, 2): fx.add(tick(900, .08), P("book", i) + .3, .8)
cash = P("notif", 1) + B["notif"]["p"][1]["d"] + .15; ding(P("notif") - .05, .5)
for i, n2 in enumerate((81, 85, 88, 93)): fx.add(bell(n2, 1.3), cash + i * .07, .34, wet=.5)
for p in B["every"]["p"]: fx.add(whoosh(.22, 3200), p["t"] - .1, .55)
for id in ("need", "cta", "share"): fx.add(whoosh(.4, 1600), B[id]["t0"] - .15, .5)
fx.add(popp(520), P("share", 1), .6)
st = lambda tr: tr.dry + tr.duckable + sum(np.pad(tr.wet[:-int(d * SR)], ((int(d * SR), 0), (0, 0)))[:, ::(-1) ** i] * g for i, (d, g) in enumerate(((.031, .2), (.047, .17), (.071, .13), (.103, .1), (.149, .08))))
M, F = st(m), st(fx); i = int(on * SR)
M[:i] *= .05 / np.sqrt(np.mean(M[:i] ** 2)); M[i:] *= .1 / np.sqrt(np.mean(M[i:] ** 2)); g0, g1 = int(r0 * SR), i; M[g0:g1] *= .15
F *= .3 / np.percentile(np.abs(F[np.abs(F) > 1e-4]), 99.5)
duck = 1 - .55 * np.clip(np.convolve(np.abs(vo), np.ones(SR // 6) / (SR // 6), "same") / .02, 0, 1)
mix = vo[:, None] * 1.5 + M * duck[:, None] + F * (.45 + .55 * duck[:, None]); e = int(.25 * SR); mix[-e:] *= np.linspace(1, 0, e)[:, None]
mix = np.tanh(mix * 1.15); mix *= .89 / np.abs(mix).max()
import soundfile as sf
(HERE.parent / "audio").mkdir(exist_ok=True); sf.write(HERE.parent / "audio/launch_viral.wav", mix, SR, subtype="PCM_16")
print(total, " ".join(f"{b['id']}@{b['t0']:.1f}" for b in beats))
