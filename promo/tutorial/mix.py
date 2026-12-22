"""Builds the tutorial's timeline, soundtrack and captions from the narration and the filmed screens.
Usage: python promo/tutorial/mix.py [tutorial|admin]  (after voice.py and the capture)"""
import json, re, sys
from pathlib import Path
import numpy as np, soundfile as sf

HERE = Path(__file__).resolve().parent
sys.path.insert(0, str(HERE.parent / "launch"))
from score import SR, Track, bass, bell, boom, hat, kick, pad, pluck, popp, tick, whoosh, key  # noqa: E402

LEAD, GAP = 0.15, 0.4
FILM = sys.argv[1] if len(sys.argv) > 1 else "tutorial"
ADMIN = FILM == "admin"
SCRIPT, ASSETS = (HERE / "admin.json", HERE / "assets/admin") if ADMIN else (HERE / "script.json", HERE / "assets")
script, vo, shots = json.loads(SCRIPT.read_text()), json.loads((ASSETS / "voice.json").read_text()), json.loads((ASSETS / "shots.json").read_text())["beats"]
PAGES = {"login", "tabs", "live1", "edit1", "edit2", "svc", "book", "conf", "bill", "help"} if ADMIN else {"biz1", "look1", "cont1", "plan", "acct", "code", "build", "dash", "site"}
TYPED = {"login", "ai1", "edit2", "svc"} if ADMIN else {"biz1", "acct", "code"}
t, beats = 0.0, []
for b in script:
    d = max(vo[b["id"]] + LEAD + GAP, shots.get(b["id"], {}).get("len", 0) + 0.12, 5.0 if b["id"] == "end" else 0)
    d = round(d * 30) / 30
    beats.append({**{k: b[k] for k in ("id", "step", "head")}, "t0": round(t, 4), "t1": round(t + d, 4), "page": b["id"] in PAGES}); t += d
total = round(t, 4)
(ASSETS / "timeline.json").write_text(json.dumps({"total": total, "beats": beats}, indent=1))

s, voice = Track(total), np.zeros(int(total * SR))
for b in beats:
    x, sr = sf.read(ASSETS / f"voice/{b['id']}.wav")
    x = np.interp(np.arange(int(len(x) * SR / sr)) * sr / SR, np.arange(len(x)), x); i = int((b["t0"] + LEAD) * SR); n = min(len(x), len(voice) - i); voice[i:i + n] += x[:n]
prog = [(45, 57, 61, 64, 68), (42, 54, 57, 61, 64), (38, 50, 57, 61, 66), (40, 52, 56, 59, 66)]; B = 0.6
for bar in range(int(total / (4 * B)) + 1):
    t0, ch = bar * 4 * B, prog[bar % 4]
    if t0 > total - 3: break
    s.add(pad(ch, 4 * B + 0.5, 0.3, 0.6, 900), t0, 0.5, wet=0.4)
    for i in range(8): s.add(pluck(ch[1 + (i * 3 + bar) % 4] + 12, 0.45, 0.6), t0 + i * B / 2, 0.2, pan=0.5 * np.sin(i * 1.7), wet=0.4)
    if bar >= 2:
        for i in range(4): s.add(kick(0.3), t0 + i * B, 0.26); s.add(hat(0.04), t0 + (i + 0.5) * B, 0.08); s.add(bass(ch[0] - 12 if ch[0] > 41 else ch[0], 0.2), t0 + (i + 0.5) * B, 0.22)
music = s
fx = Track(total)
for b in beats:
    sh = shots.get(b["id"])
    if b["page"]: fx.add(whoosh(0.45, 1800), b["t0"] - 0.05 if b["t0"] else 0, 0.35)
    if not sh: continue
    for tp in sh["taps"]: fx.add(tick(900, 0.08), b["t0"] + tp["t"], 0.7)
    if b["id"] in TYPED:
        for f in sh["frames"][1::2]: fx.add(key(), b["t0"] + f["t"], 0.12)
T0 = {b["id"]: b["t0"] for b in beats}
chime = [("live1", 0.3), ("conf", shots["conf"]["taps"][-1]["t"] + 0.3)] if ADMIN else [("link", 0.9)]
for id, at in chime:
    for m, d in ((81, 0), (85, 0.15), (88, 0.3)): fx.add(bell(m, 1.6), T0[id] + at + d, 0.3, wet=0.6)
if not ADMIN:
    for d in (2.45, 3.3, 4.15): fx.add(popp(480), T0["cont2"] + d, 0.5)
    for d in (0.3, 2.0, 3.3, 4.9): fx.add(popp(520), T0["share"] + d, 0.5)
fx.add(boom(3), T0["end"], 0.4, wet=0.4); fx.add(bell(88, 3), T0["end"] + 0.3, 0.25, wet=0.8)
# duck the music under the voice
env = np.convolve(np.abs(voice), np.ones(SR // 4) / (SR // 4), "same"); duck = 1 - 0.62 * np.clip(env / 0.02, 0, 1)
def stereo(tr, wet=0.35):  # dry plus a light tail
    m = tr.dry + tr.duckable; w = np.zeros_like(m)
    for k, (d, g) in enumerate(((0.031, .5), (0.047, .42), (0.071, .34), (0.103, .26), (0.149, .2), (0.211, .14))): i = int(d * SR); w[i:, k % 2] += tr.wet[:-i, k % 2] * g; w[i:, 1 - k % 2] += tr.wet[:-i, 1 - k % 2] * g * 0.6
    return m + w * wet
mus = stereo(music); mus *= 0.075 / np.sqrt(np.mean(mus**2)); f = stereo(fx); f *= 0.16 / np.percentile(np.abs(f[np.abs(f) > 1e-4]), 99)
mix = voice[:, None] * 1.35 + mus * duck[:, None] + f; k = int(0.8 * SR); mix[-k:] *= np.linspace(1, 0, k)[:, None]
mix = np.tanh(mix * 1.1); mix *= 0.89 / np.abs(mix).max()
(HERE.parent / "audio").mkdir(exist_ok=True); sf.write(HERE.parent / f"audio/launch_{FILM}.wav", mix, SR, subtype="PCM_16")

# captions
stamp = lambda x: f"{int(x // 3600):02d}:{int(x % 3600 // 60):02d}:{int(x % 60):02d},{int(x % 1 * 1000):03d}"
rows = []
for b, sc in zip(beats, script):
    say = sc["say"].replace("sulva sites dot com", "sulvasites.com").replace("tap, ", "tap ").replace("tick, ", "tick ")
    parts, cur = [], ""
    for w in re.split(r"(?<=[.?!,]) ", say):
        if cur and len(cur) + len(w) > 46: parts.append(cur); cur = w
        else: cur = f"{cur} {w}".strip()
    parts.append(cur); tot, a = sum(map(len, parts)), b["t0"] + LEAD
    for p in parts: z = a + vo[b["id"]] * len(p) / tot; rows.append((a, z, p)); a = z
out = HERE.parent / "out/launch"; out.mkdir(parents=True, exist_ok=True)
(out / f"sulva-{FILM}.srt").write_text("\n".join(f"{i}\n{stamp(a)} --> {stamp(z)}\n{p}\n" for i, (a, z, p) in enumerate(rows, 1)))
print("total", total, "s,", len(rows), "captions"); print(" ".join(f"{b['id']}@{b['t0']:.1f}" for b in beats))
