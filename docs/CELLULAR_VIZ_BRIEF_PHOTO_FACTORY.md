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
  MP4 and MOV in stage 3) and the size is under the cap (photo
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
- **Stations**, each a bar or two, each using the photo itself:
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
- **Video (stage 3):** the stations work on its first frame; in the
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

## Stages

Each is one pull request, shown working before the next.

1. **The folder and the scene.** The inbox with only the folder and
   `/approved`; the made test pictures; the factory scene in the
   test set, running on the folder. No phones yet. *Seen:* the user
   puts ten photos in the folder and watches a set.
2. **Guests.** `/send`, the guest's page, the desk in the monitor,
   the QR layer on the stage, the controller's four controls.
   *Seen:* a photo sent from a phone on the wifi appears at the
   desk, never on the stage; Yes puts it through the factory; No
   deletes the file; "take it off" removes one mid-show.
3. **Video.** Accepting, checking and playing it; a short clip is
   cut and made playable on the Mac with ffmpeg if needed.
4. **Later, only if asked:** the wifi code, the camera, a wall mode
   that shows the night's prints, saving the night as an album for
   the guests.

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
