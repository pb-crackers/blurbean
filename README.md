<img src="public/logo.svg" alt="" width="64">

# Veilpic

[Open Veilpic](https://veilpic.pdougher9.workers.dev)

Blur your children's faces before sharing a photo. Veilpic runs in your browser, with no sign-in and no photo uploads.

1. Choose a JPG, PNG or WebP photo.
2. Tap the faces you want to blur, or choose **Blur all**. Check for missed faces, especially in groups.
3. Choose **Draw** to trace around a missed face, name tag or school logo. Lift your finger or release the mouse to close the shape. **Undo shape** removes the most recent drawing.
4. Adjust **Size** and check the edges. **Download JPG** saves a full-resolution copy and leaves the original untouched.

## What stays private

**Your photo stays on your device.** The site serves the editor and its models. The browser runs face detection, head tracing, blurring and export locally. No photo or face data goes to Cloudflare, an AI service or the app developer. There is no account, saved project or analytics script. The host can receive normal web request information such as an IP address.

**The download replaces the original metadata.** The new JPG omits the source GPS coordinates, capture time, camera details, comments and embedded thumbnails. Every export receives the same fictional camera tags, `Generic` and `Cam 001`. Dimensions and JPEG encoding information remain.

**Review before sharing.** Local AI can miss faces. Blur is a visual privacy aid and cannot guarantee anonymity. Clothing, reflections, backgrounds and the account that posts the photo can still identify people.

Supports images up to 32 megapixels and 16,384 pixels per side. Transparent areas become white.

## Run

With Node, npm and Python 3 installed, run these commands in this directory.

```sh
npm ci
cp node_modules/@mediapipe/tasks-vision/vision_bundle.mjs public/
cp -R node_modules/@mediapipe/tasks-vision/wasm public/
npm start
```

Open http://127.0.0.1:4178. Only the contents of public/ are needed to serve the editor. Use a static host with application/wasm MIME support. No application server, analytics or third-party runtime requests are required. A host can still log requests for static assets.

To rebuild the included Rust binary, install the wasm32-unknown-unknown target with rustup and run `sh build.sh` after npm ci. This also copies the MediaPipe runtime.

## How it works

The locally served [MediaPipe BlazeFace model](https://storage.googleapis.com/mediapipe-models/face_detector/blaze_face_short_range/float16/1/blaze_face_short_range.tflite) scans the full image and overlapping crops for smaller faces without identifying people or estimating ages. Small, turned or distant faces can be missed. If WebGL or detection is unavailable, place blurs manually.

A local [MediaPipe multiclass segmenter](https://storage.googleapis.com/mediapipe-models/image_segmenter/selfie_multiclass_256x256/float32/1/selfie_multiclass_256x256.tflite) estimates the connected face and hair around each selected point. If tracing fails, a warning indicates an approximate oval. Check profiles, overlapping people, hats and long hair especially carefully.

The editor averages each head crop into a 16×16 color grid, applies Gaussian smoothing and feathers the blur around the outline. It flattens the result at original resolution. The blur retains coarse colors and shape and cannot guarantee anonymity or prevent recognition. The original remains available in memory for edits until reset or page closure. The app does not save photos to browser storage.

The browser encodes a new JPG at quality 0.97. Rust removes application and comment segments from this baseline JPEG and inserts a fixed fictional EXIF make and model. Unsupported encodings fail closed. Dimensions and encoding information remain. This does not prevent matching the background to the original, identification from context or tracking by social platforms.

## Deploy

After the setup above, use an authenticated Cloudflare account and run `npx wrangler@4.177.0 deploy`. The Worker serves static files from `public/`. Use a distinct Worker name in `wrangler.jsonc` for your own deployment.

## Browser tests

With the local server running, use a second terminal. The fixture is the public-domain NASA portrait of Eileen Collins distributed by scikit-image.

```sh
curl -fsSL https://raw.githubusercontent.com/scikit-image/scikit-image/v0.22.0/skimage/data/astronaut.png -o astronaut.png
npx playwright install chromium webkit
npm test
```

Veilpic uses Google MediaPipe Tasks Vision, distributed under the [Apache License 2.0](public/mediapipe-license.txt).
