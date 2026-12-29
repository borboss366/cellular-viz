# Photo Factory: the seams

The brief (`docs/CELLULAR_VIZ_BRIEF_PHOTO_FACTORY.md`, "The seams") splits
the Photo Factory into parts that meet only at five small agreements.
This page writes each one down with an example. A pull request that
changes a seam says so in its title, and changes both sides and this
page together.

Made in step 1 (#515). Both factory scenes read the same list: 56 The
Night Shift and 57 The Darkroom. Only the list is built and tested so
far. Each of the other four gets its test with the step that builds it.

## Guests' photos stay out

Uploads live outside the repo, on the Mac only. No builder, test, still
or clip uses one. Everything is built and tested on the **made test
pictures** in `experiments/assets/photo-factory/`, drawn by script
(`tools/made-pictures/make.mjs`, with the drawing in
`tools/made-pictures/draw.js`):

| File | What it tests |
|---|---|
| `colour-card.jpg` (800×600) | colours and a grey ramp: a colour change or banding shows |
| `face.jpg` (640×800) | a face made of circles: any distortion of the finished picture shows at once |
| `bright.jpg` (800×600) | almost all white: the limit on the print's peak light |
| `dark.jpg` (800×600) | almost all black, and no line of text |
| `tall.jpg` (450×1000) | taller than any frame: fitted uncropped at most 60 % of the height |
| `wide.jpg` (1200×400) | wider than any frame; its line is exactly 80 characters, the cap |
| `clip.mp4` (640×360, 6 s, H.264, no sound) | the one made test clip: a bouncing ball, a turning wheel and the time, so a frozen or skipped frame shows |

The stage's server (`qa/conduct-serve.mjs`) serves `.mp4` from
`experiments/assets/<folder>/` as `video/mp4`, with ranges, for the clip.

## 1. The list: any source of pictures → the scene

```json
{ "v": 1, "items": [
  { "id": "face", "kind": "photo", "src": "face.jpg", "text": "happy new year from table 4!", "w": 640, "h": 800 },
  { "id": "clip", "kind": "video", "src": "clip.mp4", "text": "a made test clip, six seconds", "w": 640, "h": 360 }
] }
```

- `id`: letters, digits, `_` and `-`, at most 64, unique in the list.
- `kind`: `photo` or `video`.
- `src`: a file beside the list, a path on the list's own server
  (`/approved/<id>`, the inbox in step 6), or an `http(s)` address
  with its `//host`. Never another scheme, a `.` or `..` step, a
  backslash, `//host` alone, an encoded dot, slash or backslash, or an
  address the browser cannot parse.
- `text`: the guest's line, drawn only as text into a picture, never
  put into a page as HTML. Cleaned on reading: control characters, line
  breaks and bidirectional overrides removed, at most 80 characters.
  Markup stays as its letters.
- `w`, `h`: the picture's size in pixels, so a scene can make room
  before the file arrives.

The code is `experiments/photo-factory-list.mjs`: `checkList(list)`
and `loadList(url)`. A list of another version or shape is refused
whole. A bad item is skipped and counted, and the rest still play. Each
`src` is made absolute against the list's own address (after any
redirect; a relative list address is read against the page's). The scene knows
nothing else about where a picture came from: the made pictures' file
today, the folder and the inbox later, all give this shape.
Test: `qa/runner/test/photo-factory-list.test.mjs`.

## 2. Send: the guest's page → the inbox (step 7)

One `POST /send` with the file as the raw body and the line in a query
field. The answer is `{ "id": "k3x9", "state": "waiting" }`. Another
sender (a kiosk, the Mac's camera, a script) is a new caller, not a
change to the inbox.

## 3. Verdict: the desk → the inbox (step 8)

`GET /waiting` gives the oldest waiting item. `POST /verdict` takes
`{ "id": "k3x9", "say": "yes" }`, where `say` is `yes`, `no` or `off`.
Both answer only to the Mac itself (127.0.0.1).

## 4. Overlay: the desk or controller → the stage (step 11)

One message on the show's channel:
`{ "type": "overlay", "v": 1, "name": "qr", "on": true, "src": "…", "kind": "photo", "place": "corner", "text": "send a photo" }`.
`place` is `corner` or `centre`. The stage knows nothing about QR codes
or guests.

## 5. Station: the scene → each machine on the belt (56 only)

One small module per station with the same four entries: `name`,
`bars`, `start(piece)`, `draw(piece, beat)`. A list names the stations
in order. 57 The Darkroom has no stations.
