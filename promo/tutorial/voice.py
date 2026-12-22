"""Narration for the tutorial, one file per line of the script.
Usage: python promo/tutorial/voice.py <kokoro.onnx> <voices.bin> [tutorial|admin] [voice]
Model: Kokoro 82M (Apache 2.0), from github.com/thewh1teagle/kokoro-onnx releases."""
import json, sys
from pathlib import Path
import numpy as np, soundfile as sf
from kokoro_onnx import Kokoro

HERE = Path(__file__).resolve().parent
ADMIN = "admin" in sys.argv[3:4]
SCRIPT, ASSETS = (HERE / "admin.json", HERE / "assets/admin") if ADMIN else (HERE / "script.json", HERE / "assets")
OUT = ASSETS / "voice"; OUT.mkdir(parents=True, exist_ok=True)
k = Kokoro(sys.argv[1], sys.argv[2]); voice = sys.argv[4] if len(sys.argv) > 4 else "af_heart"
durs = {}
for b in json.loads(SCRIPT.read_text()):
    x, sr = k.create(b["say"], voice=voice, speed=0.98, lang="en-us")
    loud = np.where(np.abs(x) > 0.01)[0]; x = x[max(0, loud[0] - 400): loud[-1] + 2400]
    n = 360; x[:n] *= np.linspace(0, 1, n); x[-1200:] *= np.linspace(1, 0, 1200)
    x = x * (0.09 / np.sqrt(np.mean(x[np.abs(x) > 0.01] ** 2)))
    sf.write(OUT / f"{b['id']}.wav", x, sr); durs[b["id"]] = round(len(x) / sr, 2)
(ASSETS / "voice.json").write_text(json.dumps(durs, indent=1)); print(durs, round(sum(durs.values()), 1))
