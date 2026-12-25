# Launch films

Three launch videos for Sulva Sites, each in a different style. Pictures, motion and music are all made here.

| Film | Style | Length | Shapes |
| --- | --- | --- | --- |
| `trailer` | Dark, grainy film trailer. One glowing word at a time. "Nobody lights a lamp to hide it." | 44 s | square, tall |
| `product` | Bright product film with a glossy 3D koi, the assistant, the booking form and prices | 58 s | wide, tall |
| `minimal` | White space and small type. "Get found. Get booked. Get paid." | 32 s | wide, tall |
| `viral` | Story for Reels, TikTok and Status: a booking lost overnight, rewound, and won by a website. "Send this to someone who still says DM for price." | 47 s | tall |
| `receipt` | Short: a till receipt for every sale "DM for price" lost today. Example figures. | 17 s | tall |
| `wall` | Short: THIS HOUSE IS NOT FOR SALE, corrected with a paintbrush. | 14 s | tall |
| `danfo` | Short: your customer's journey to pay you, by danfo. Everybody gets down. | 17 s | tall |
| `flyer` | Short: a customer keeps tapping the BOOK NOW on a flyer. | 15 s | tall |
| `calculator` | Shop short: how vendors calculate price, then the same perfume with its price on the page. | 17 s | tall |
| `shutter` | Shop short: "Back in 5 minutes", until the shutter opens on a real shop at 2am. | 16 s | tall |
| `var` | Shop short: two people paid for the last bottle. VAR check. | 17 s | tall |
| `airport` | Shop short: customers' questions on a delayed departures board. | 17 s | tall |
| `xmas-calculator`, `xmas-shutter`, `xmas-var`, `xmas-airport` | The same four in Christmas dress: new jokes, hats, lights and carols. In `shopshorts.html`, `X(a, b)` holds the two wordings. | 16 to 17 s | tall |

Finished files go to `promo/out/launch/sulva-<film>-<shape>.mp4` (not in git).

## Before posting

- **Booking** appears in all the films. Post them only once the booking feature and migration `044_bookings.sql` are live.
- **Prices** in `product.html` are the founding prices from `src/lib/marketing/pricing.ts`, which end on 8 April 2027. Update both together.
- Photos are the app's own Unsplash stock photos. Businesses, names and bookings shown are samples.

## Rendering

```bash
cd promo/launch && npm install && cd ../..
python promo/launch/score.py                          # music -> promo/audio/launch_*.wav (needs numpy)
node promo/launch/prepare.mjs http://localhost:3000   # pictures -> promo/launch/assets (see notes in the file)
node promo/launch/render.mjs trailer square stills 1.6,24.3
node promo/launch/render.mjs trailer square video
```

`CHROME` and `FFMPEG` can point at specific programs. Every frame is drawn by `render(t)` from the time alone.
To change words or timing, edit the scene's `.html`; the matching sounds are at the same times in `score.py`.

The `viral` film is timed to its voiceover. Its words are in `viral.json`; after changing them, run
`python promo/launch/viral.py <kokoro.onnx> <voices.bin>` (voice, timing and sound), then render. It reuses the booking
page filmed by `promo/tutorial/capture-admin.mjs`, by frame number, so check those pictures after refilming.

The shorts share `shorts.html`, and the shop ones `shopshorts.html` (their shop pictures come from `capture-shop.mjs`); their timings are in `shorts.json`. `python promo/launch/shorts.py` mixes their sound
from real recordings in `promo/audio/src`. Some of the songs need a credit in the caption: see `promo/audio/src/CREDITS.md`
and the ready-made captions in `shorts-captions.md`.

`var` must not suggest that two people paying at the same moment is prevented: stock drops when a payment is confirmed, and a
clash is only flagged on the order. That is why its two payments are four hours apart.
