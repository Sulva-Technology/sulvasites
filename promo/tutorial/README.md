# Tutorials

Two narrated films: **tutorial** (first visit to a live link) and **admin** (running the site from the dashboard).

## Tutorial: from first visit to a live link

A narrated walkthrough of the real signup, filmed from the app itself. Wide (YouTube, the website) and tall (Reels, TikTok, Status), plus captions (`.srt`).

Words live in `script.json`: `say` is spoken, `head` is the on-screen headline. Change a line, then run the steps again.

```bash
pip install kokoro-onnx soundfile numpy
python promo/tutorial/voice.py kokoro-v1.0.onnx voices-v1.0.bin   # 1. narration (models: thewh1teagle/kokoro-onnx releases)
node promo/tutorial/capture.mjs                                   # 2. films the signup (start the app as the file describes)
python promo/tutorial/mix.py                                      # 3. timeline, sound and captions
node promo/launch/render.mjs tutorial tall video                  # 4. promo/out/launch/sulva-tutorial-tall.mp4
```

- Film it again whenever the signup screens, prices or trial length change.
- "Amara Glam" is a sample business. Accounts, the build and the dashboard are answered with sample data; the site at the end is the Maison design's sample site.
- `previews/` holds complete thumbnails for Maison and Harbourline Homes. The ones in `public/template-previews` were saved without their photos.

## Admin: running your site

Same steps, with `admin` added. Words live in `admin.json`.

```bash
python promo/tutorial/voice.py kokoro-v1.0.onnx voices-v1.0.bin admin
node promo/tutorial/capture-admin.mjs     # start the app as the file describes
python promo/tutorial/mix.py admin
node promo/launch/render.mjs admin tall video
```

- `admin-db.mjs` stands in for the database, so the real app runs the whole walk: the edit made in the dashboard is what the public page then shows, and the booking is made on the public Book page.
- The Ask AI answer, billing and the confirmation email are sample answers.
- Two phone layout faults are hidden while filming, each marked in `capture-admin.mjs`: Ask AI covering Publish in the page editor, and the Inbox being wider than the screen. Remove those lines once the app is fixed.
