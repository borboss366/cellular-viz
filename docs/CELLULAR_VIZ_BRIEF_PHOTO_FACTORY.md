# Photo Factory: guests send a photo, the user lets it in, a factory shows it

Owner, 12 Dec. **Status: not started.** It waits behind controls
stage 3; nothing here is picked up until the user names it.

## What the user asked for (12 Dec)

- A QR code he can show on top of a scene.
- A page behind the code where a guest uploads a photo or a video,
  with a line of text.
- Each upload is approved by him before anyone sees it, in the
  monitor window.
- An approved upload goes through a factory, "similar to the sushi
  factory, where the photo process is shown in the comical way with
  some parts of the uploaded images", and ends in the centre of the
  screen with the guest's text.
- With no uploads, photos from a folder he filled beforehand (he
  called this part optional; see "The folder comes first" for why it
  is not).

## Four parts, and what each may know

| Part | Where it runs | What it is |
|---|---|---|
| **The inbox** | a small server on the Mac | takes uploads, holds them until a verdict, hands out approved ones |
| **The guest's page** | the guest's phone, served by the inbox | pick or take a photo, write a line, send |
| **The desk** | a panel in the monitor window | the waiting uploads, yes or no, the QR switch |
| **The scene** | a hosted scene like any other | the factory; reads only approved items |

The rule that holds them together: **nothing a guest sent is
reachable by the stage or the scene until the user said yes.** The
scene has no way to ask for a waiting item; only the desk has.

## Guests' photos are private data

The repo's standing rule for recordings and logs applies in full.

- Uploads live in a folder **outside the repo** on the Mac
  (`~/cv-shows/photos/<date>/`). Never committed, never copied to
  the box, never in a pull request, a note, a screenshot in a
  report, or an agent's context. No builder opens a guest's file.
- A rejected upload is deleted at once. One command empties
  everything from a night.
- The guest's page says, above the send button, that the photo will
  be shown on the projector to everyone in the room.
- The phone strips the photo's location and camera data before it
  sends (see "The guest's page").
- Tests and development use **made test pictures only** (drawn by a
  script: colour cards, a face made of circles, a very bright card,
  a very dark one, a tall one, a wide one). They may be committed.

## The inbox

One Node file, no packages, started by hand with the show. It
listens on the home network, because phones must reach it; it is the
first thing in this repo that does, so it is small and strict.

- `POST /send`: one image or one video as the raw body, the text in
  a header or a query field. No multipart, so no parser to get
  wrong. Refused unless the type is on the list (JPEG, PNG, WebP;
  MP4 and MOV in step 14) and the size is under the cap (photo
  5 MB, video 40 MB). The file is checked by its first bytes, never
  by its name or declared type, and stored under a name the server
  makes.
- Text: at most 80 characters, control characters removed. It is
  only ever drawn as text into a picture; it is never put into a
  page as HTML.
- A phone has one upload waiting at a time, and at most ten in a
  night unless the user raises it. At most 30 waiting in all; beyond
  that the page says "try again in a minute".
- `GET /approved`: the list for the scene (id, kind, picture
  address, text). `GET /approved/<id>`: the file, with the headers a
  WebGL texture needs when the scene is served from another address.
- The desk's addresses (`/waiting`, `/verdict`) answer **only to the
  Mac itself** (127.0.0.1). A phone on the network cannot list,
  see or approve anything.
- It serves the guest's page and nothing else from disk. No folder
  listings, no path taken from a request.
- When the show is served from the Mac (`CELLULAR_VIZ_BRIEF_SETS.md`,
  stage 2), the inbox becomes a part of that server. Until then it
  runs beside it on its own port.

**Limit, stated:** it works for phones on the same network as the
Mac. At home that is the wifi. Anywhere else (the work party) this
needs a decision about the network before the night, not a code
change on the night. No public address, no tunnel to the internet.

## The guest's page

One page, made for a thumb, in English with no instructions longer
than a line.

- "Take a photo" and "Choose from the phone", then the line of text,
  then Send.
- Before sending, the phone draws the photo to a canvas at 1600 px
  on the long side and sends that as JPEG. This turns it the right
  way up, makes iPhone formats into JPEG, removes location and
  camera data, and keeps uploads small on a busy wifi.
- After sending: "Sent. Waiting for the host." It does not tell the
  guest about a rejection; it just stays quiet. (A guest who is told
  "rejected" tries again harder.)
- When approved, the page says "You're in the queue" and, if cheap,
  "on screen now".

## The QR code

A layer of the **stage**, above both slots, so it can sit on any
scene and is not dimmed by a fader. A corner, about a sixth of the
screen's height, dark code on a light plate, with one line under it
("send a photo"). On or off from the desk and from the controller.

- The code holds the inbox's address on the home network. The inbox
  works that out at start and the desk shows it in letters, so a
  wrong address is seen before the party.
- Drawn by code in the repo, with nothing fetched from the internet
  at show time.
- A second code that joins the wifi can be shown beside it (a switch
  at the desk; the wifi's name and password come from a file outside
  the repo).
- The same picture in the monitor, as everything else on the stage.

This is the first thing that is drawn over the scenes. It is built
as "a stage layer above the slots", so the overlays planned later
have a place to go, but nothing more general than this one layer is
built now.

## The desk

A panel in the monitor window, as the stage rule says (everything
from the controller or the monitor).

- The oldest waiting upload, large enough to judge, with its text.
  A video plays muted and looped. How many wait behind it.
- **Yes** and **No**, as two big buttons and two keys. Yes sends it
  to the scene's queue. No deletes it.
- "Take it off": an approved item now on screen or in the queue is
  removed at once and the scene drops it at its next frame. Mistakes
  happen at 1 am.
- QR on or off; wifi code on or off; "pause uploads" (the guest's
  page says "closed for a moment").
- The waiting picture is shown **only in the monitor**. It is never
  in the stage window's pixels, and the monitor's copy of the stage
  does not include the desk.
- On the controller: the scene declares `approve`, `reject`, `qr`
  (a switch) and `next` as its controls, so they land on the lower
  row's scene page like any scene's actions. Yes and No on the
  controller act on the item the desk is showing; with the monitor
  closed they do nothing.

## The scene

A hosted scene, built with the `webgl-scene` skill, with Sushi
Factory as its relative: a line that carries things past stations,
on the beat.

- **In:** the photo drops onto the belt as a print.
- **Stations**, each a bar or two, each its own module (see "The
  seams"), each using the photo itself:
  it is cut into strips that travel separately; a strip is stamped,
  another is dipped in colour; a machine inspects one piece far too
  closely (a zoomed part of the photo on a little screen); the
  pieces are pressed together again, at first in the wrong order,
  then right. The builder proposes the stations in the plan; the
  ask is comic machines handling real pieces of the picture, not a
  slideshow with transitions.
- **Out:** the finished photo arrives in the centre, large, the
  right way up, uncropped, with the guest's text under it, and holds
  for 4 bars. Then it leaves for a wall of small finished prints at
  the edge, and the next one starts.
- **The beat** moves the belt, the stamps and the presses. The
  scene's amount is the factory's pace.
- **A photo is somebody's face.** In the centre it is shown as sent:
  no distortion, no colour change, no flashing. The comedy happens
  to the pieces on the way, not to the finished picture.
- **Brightness:** the scene does not control what is in a photo. It
  limits the print's peak light and never fills the screen with one;
  the centre print takes at most 60% of the height. The box's gates
  run on the made test pictures, the bright card included.
- **Queue:** approved items in order. A new approval goes next, not
  into the middle of the one being made. With nothing new, the scene
  goes round the folder and earlier items, never the same one twice
  in a row.
- **Video (steps 14-15):** the stations work on its first frame; in the
  centre it plays once, muted, at most 10 s.

## The folder comes first

The user called the folder optional. It is the cheapest part and the
one the rest stands on: the scene has to be built, tuned and tested
without a phone in the room, so it needs pictures from somewhere.

- `~/cv-shows/photos/folder/`: anything the user puts there is
  approved by being there. A text file with the same name gives its
  line.
- The inbox serves it through the same `/approved` list, so the
  scene has one source and does not know the difference.
- In the repo, the made test pictures take the folder's place for
  the box.

Pictures "from the internet" are **not** built: unknown content and
unknown rights on a projector. The Mac's camera as a source is
possible later through the same guest's page opened on the Mac.

## The seams: what lets one part change without the others

The user, 12 Dec: "step by step and granular, so the changes can
easily be done to any of the parts." So the parts meet only at five
small agreements. Each is written down in one file
(`docs/PHOTO_FACTORY_SEAMS.md`, made in step 1) with an example and
a test. A pull request that stays on one side of a seam cannot break
the other side; one that changes a seam says so in its title and
changes both sides and the file together.

| Seam | Between | What it is |
|---|---|---|
| **The list** | any source of pictures → the scene | `{ v: 1, items: [{ id, kind: 'photo' or 'video', src, text, w, h }] }`. The scene knows nothing else about where a picture came from. A file on disk, the folder, the inbox and a test all give the same shape. |
| **Send** | the guest's page → the inbox | one `POST` with the file as the body and the text beside it; the answer is `{ id, state }`. A different page (a kiosk, the Mac's camera, a script) is a new sender, not a change to the inbox. |
| **Verdict** | the desk → the inbox | `waiting` gives the oldest item; `verdict` takes `{ id, say: 'yes' or 'no' or 'off' }`. A different desk (a page on the phone in his pocket, the controller alone) is a new caller. |
| **Overlay** | the desk or controller → the stage | one message on the show's channel: `{ type: 'overlay', v: 1, name, on, src, kind, place, text }`. The stage shows a named picture or video in a named place (`corner`, `centre`) and knows nothing about QR codes or guests. |
| **Station** | the scene → each machine on the belt | one small module per station with the same four entries (`name`, `bars`, `start(piece)`, `draw(piece, beat)`), and a list that names the stations in order. |

What this buys, part by part:

- **A station** is added, removed, reordered or redrawn by touching
  its own file and one line of the list. The belt, the entry and the
  centre do not change.
- **The finish** (the centre, the text, the wall of prints) is one
  module after the last station, changed alone.
- **The scene** can be thrown away and rebuilt as something that is
  not a factory, on the same list.
- **The inbox's rules** (sizes, limits, types) change without the
  page, the desk or the scene knowing.
- **The guest's page** is restyled or reworded with no server change.
- **The QR code** is one user of the overlay; the next thing drawn
  over the scenes uses the same message.

## Steps

Small on purpose. Each is one pull request, touches one part, and
ends with something the user can see or run. He can stop after any
step, reorder the ones marked free, or ask for a change to a
finished part without reopening the others.

**The scene, on pictures from a file (no server, no phones)**

1. **The seams file and the test pictures.** `PHOTO_FACTORY_SEAMS.md`
   with the five agreements; the script that draws the test
   pictures; a list file in the list's shape pointing at them.
   *Seen:* the pictures and the list open in a browser.
2. **The belt, the entry and the finish, no stations.** A hosted
   scene that takes the list, drops each picture on the belt, carries
   it across, and shows it in the centre with its text for 4 bars.
   In the test set. *Seen:* a plain but complete run, on the beat.
3. **The station seam and the first station** (cutting into strips
   and joining them again). *Seen:* one machine working on real
   pieces of the picture.
4. **One station per pull request**, free order, as many as wanted:
   the stamp, the colour dip, the inspector with its little screen,
   the press that first gets the order wrong. The user says after
   each whether it stays.
5. **The wall of finished prints** and the going-round when nothing
   is new. Free: can come any time after 2.

**Pictures from the Mac**

6. **The inbox, folder only.** The server with `/approved` in the
   list's shape, serving `~/cv-shows/photos/folder/`. The scene's
   list address moves from the file to the server; nothing else in
   the scene changes. *Seen:* ten of his photos through the factory.

**Guests**

7. **Send.** `/send`, storage outside the repo, the checks and the
   limits. No page yet: tested with a script. Nothing sent is
   visible anywhere.
8. **Verdict.** `waiting` and `verdict`, Mac only. Tested with a
   script: a sent picture appears in `/approved` after a yes, is
   deleted after a no, leaves after an off.
9. **The desk** in the monitor window, on the verdict seam.
   *Seen:* yes and no with a mouse and two keys.
10. **The guest's page**, on the send seam. *Seen:* a photo from a
    phone on the wifi arrives at the desk.
11. **The overlay layer on the stage**, with a test picture.
    Free: any time after 2.
12. **The QR code** as the overlay's first user, and its switch at
    the desk.
13. **The scene's controls** (`approve`, `reject`, `qr`, `next`) on
    the controller's scene page.

**Video**

14. **Video in:** accepted, checked, cut short and made playable.
15. **Video at the desk and in the finish.**

**After that (the user, 12 Dec): an approved photo or video over any
scene**, "in case I need to show something without interrupting".

16. **Show one over the scenes.** At the desk, any approved item
    (a guest's or one from the folder) has a "show" button: it fades
    in on the stage's overlay layer, in the centre, with its text,
    over whatever both slots are doing, and fades out on a second
    press or after a set number of bars. The scenes underneath keep
    running and the faders keep working.
    - It is the overlay seam's second user: the same message with
      `place: 'centre'`. That is why the seam carries `kind`,
      `place` and `text` from step 11 on, so this step adds no
      change to the stage's side of it beyond drawing a video.
    - Only approved items can be shown. The desk cannot put a
      waiting one on the stage.
    - A video plays muted, once, and leaves at its end.
    - It does not need the factory scene to be in a slot, or to
      exist: it depends on steps 6, 8, 9 and 11 only.
17. **From the controller:** show and hide the item the desk has
    selected, on a button the user picks.

**Later, only if asked:** the wifi code, the Mac's camera as a
sender, a wall mode, the night as an album for the guests.

A whole evening's feature is steps 1 to 13. A first look at the
scene is steps 1 to 3.

## Checks

- A request that is too large, of a type not on the list, with a
  false type, or with a path in it is refused, and nothing is
  written. Tested with made files.
- From another machine on the network, `/waiting` and `/verdict`
  are refused.
- A waiting item's address does not answer on `/approved/<id>`.
- Text with markup in it arrives on screen as those letters.
- The scene with no inbox running shows the test pictures or an
  empty, working factory; it never stops or goes black.
- The stage's pixels never contain a waiting item (the monitor's
  copy of the stage is compared while one waits).
- The box's usual gates on the scene with the made pictures.

## Open, for the user

- Is one approval enough for a video, or does he want to see it to
  the end before Yes? (Default: the desk plays it; Yes works at any
  moment.)
- Should a guest's name be asked for? (Default: no; the line of
  text is theirs to sign.)
