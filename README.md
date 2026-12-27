<img src="public/logo.svg" alt="" width="64">

# BlurBean

**Share the Moment. Protect Their Privacy.**

[Open BlurBean](https://blurbean.pdougher9.workers.dev)

Blur your children's faces before sharing a photo. BlurBean runs in your browser, with no sign-in and no photo uploads.

1. **Choose Photo** opens a JPG, PNG, WebP or HEIC/HEIF image.
2. Tap individual faces or choose **Blur All**. Pinch to zoom and pan with two fingers. Tap the zoom level to fit the photo again.
3. Use **Draw** to trace any missed faces or identifying details. Lift your finger to close the shape. If no faces are found, Draw opens automatically. **Undo** reverses the last edit, including **Clear**.
4. Review the edges and save a full-resolution JPG. The original stays untouched.

### Saving to Photos

On a phone, tap **Save or Share** to preview the cleaned JPG. Tap **Share Photo** to open your device’s share sheet. On iPhone, look for **Save Image**. On Android, choose a photos app if offered. Available destinations depend on the browser, operating system and installed apps. Canceling leaves your edits intact.

If file sharing is unavailable, press and hold the preview for the browser's image options or use **Download JPG**. **Download Photo** also starts a regular file download directly from the editor. This may put the file in Downloads rather than the photo library.

## What stays private

**Your photo stays on your device.** The site serves the editor and its models. The browser runs face detection, head tracing, blurring and export locally. No photo or face data goes to Cloudflare, an AI service or the app developer. There is no account, saved project or third-party analytics script. Cloudflare can see normal web request information such as your IP address.

**One shared export count.** “Photos Blurred” counts the first download request or completed share handoff per opened photo. The browser sends an empty request to increment the home page total. A preview alone, a long press or a canceled share does not trigger that request. The app stores one number. It sends no image, filename, face coordinates, metadata, cookies or user ID with the request. Repeat downloads of the same open photo don’t count again. Reopening it starts a new session.

The count is approximate. It starts when the counter goes live, refreshes every 15 seconds on the visible home page and cannot verify that a download finished. A counter outage never blocks export. Loading the editor, models and export module requires a connection unless they are cached. Missed increments are never queued. Anyone can call the public endpoint directly, so the figure cannot measure unique photos or people.

**The download replaces the original metadata.** The new JPG omits the source GPS coordinates, capture time, camera details, comments and embedded thumbnails. Every export receives the same fictional camera tags, `Generic` and `Cam 001`. Dimensions and JPEG encoding information remain.

**Review before sharing.** Local AI can miss faces. Blur is a visual privacy aid and cannot guarantee anonymity. Clothing, reflections, backgrounds and the account that posts the photo can still identify people.

HEIC/HEIF opens with the native browser decoder when available. Otherwise BlurBean loads [libheif-js](https://github.com/catdad-experiments/libheif-js) from the same site and decodes the primary still image in a local worker. Live Photo motion and HDR are not preserved.

Supports images up to 32 megapixels and 16,384 pixels per side. Transparent areas become white.

## Nerd out

Open **How Privacy Works → Nerd Out** for the short version. The editor uses plain HTML, CSS and JavaScript with local machine learning and a small Rust module.

```mermaid
flowchart TD
  Host[Cloudflare Worker] -->|Static files and models| Editor
  subgraph Browser [Your device]
    Editor[Photo editor] --> Detect[BlazeFace]
    Detect --> Trace[Face and hair segmentation]
    Editor --> Draw[Freehand outline]
    Trace --> Blur[Soft blur on Canvas]
    Draw --> Blur
    Blur --> JPEG[Full-resolution JPG]
    JPEG --> Rust[Rust metadata cleanup]
    Rust --> Save[Save or share]
  end
  Save -. Empty POST on first export .-> Counter[Shared count on Cloudflare]
```

### How a photo becomes a protected copy

| Step | What happens in your browser |
| --- | --- |
| Find faces | [BlazeFace](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) scans the preview and overlapping crops, then [the editor](public/app.js) removes duplicate detections. It doesn't read text, identify people or estimate ages. |
| Trace heads | [Selfie Multiclass](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite) labels hair and facial skin in a 256 × 256 crop. We keep the connected head region, fill holes and soften the edges. A warning flags the approximate oval fallback. |
| Draw by hand | The browser turns your pointer path into a mask. This works even if the models fail to load. |
| Apply blur | [The blur code](public/blur.js) averages a crop into a 16 × 16 grid of colors, applies Gaussian smoothing and blends it along the mask. This discards detail but retains coarse colors and shape. |
| Export | The browser renders the masks over the original at full resolution and encodes a new JPG at quality 0.97. [Rust compiled to WebAssembly](clean.rs) removes JPEG application and comment segments in place and inserts the fixed camera tags. Unsupported encodings stop the download. |

Edits use a preview up to 1,400 pixels on its longest side. For a 4032 × 3024 photo, the preview canvas holds about 5.6 MiB of RGBA pixels versus 46.5 MiB at full size. The original stays in memory for export until reset or page closure. BlurBean doesn't save it to browser storage.

### Verify the network traffic

Open your browser's Network panel, choose a photo and export a copy. You’ll see requests for site files, models and WebAssembly. [The counter client](public/counter.js) reads `GET /api/exports` and sends a bodyless `POST /api/exports` on the first export. [The Worker](worker.js) rejects nonempty requests and uses a single SQLite-backed Durable Object to store the total. No image processing happens there.

## Run locally

With Node.js and npm installed, run these commands from the project directory.

```sh
npm ci
npm start
```

Open http://127.0.0.1:4178. Wrangler runs the Worker and counter locally with separate development storage. To rebuild the included Rust binary, install the wasm32-unknown-unknown target with rustup and run `sh build.sh` after npm ci.

## Deploy

After the setup above, use an authenticated Cloudflare account and run `npx wrangler@4.177.0 deploy`. The Worker serves static files from `public/` and the counter endpoint. The first deployment creates the Durable Object binding. Use a distinct Worker name in `wrangler.jsonc` for your own deployment.

## Browser tests

With the local server running, use a second terminal. The fixture is the public-domain NASA portrait of Eileen Collins distributed by scikit-image.

```sh
curl -fsSL https://raw.githubusercontent.com/scikit-image/scikit-image/v0.22.0/skimage/data/astronaut.png -o astronaut.png
npx playwright install chromium webkit
npm test
node test-heic.mjs
node test-pinch.mjs
```

The browser suite stubs the OS share sheet to check cancellation, fallback, counter behavior and byte-for-byte equality with the download. Check the available save actions on target devices before release.

The HEIF fallback uses [libheif](https://github.com/strukturag/libheif) via libheif-js. The install script copies its license to `public/libheif-license.txt`.

BlurBean uses Google MediaPipe Tasks Vision, distributed under the [Apache License 2.0](public/mediapipe-license.txt).
