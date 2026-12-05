# Proyecta — MVP acceptance criteria

Status: **scope agreed; implementation in progress**  
Target: **Windows first**  
Offline rule: **core app and projection work without Internet; browser clients use a local network or hotspot**

## A. Song library

- [ ] Create, edit, and delete a song with title, author, lyrics, and manually entered chords.
- [ ] Search songs by title, author, and lyric text.
- [ ] Split lyrics into slides at blank paragraphs.
- [ ] Reorder slides manually after splitting.
- [ ] Save the library locally and reopen it without Internet.

## B. Service planning

- [ ] Create, open, and save a service.
- [ ] Add songs and custom text slides; remove and reorder service entries.
- [ ] Add the same song more than once as separate service entries.
- [ ] Keep service-entry notes private from the public projection.

## C. Projection

- [ ] Keep preview and live content independent.
- [ ] Open a full-screen projector window on a second Windows monitor when available.
- [ ] Navigate live slides with keyboard controls and move between service entries.
- [ ] Blank and restore the public projection without losing live position.
- [ ] Apply a basic readable theme to lyrics and images.
- [ ] Support images both as service entries and as slide backgrounds.

## D. Stage view and cues

- [ ] Show the current lyric, manually entered chords, next slide/item, and service notes.
- [ ] Allow the operator to send private stage indications; chat is out of scope.
- [ ] Stage indications, chords, and service notes never appear on the public projector.
- [ ] Open the stage view in a local window and from a browser on the same LAN.

## E. LAN remote and alerts

- [ ] Control the service from a browser on the same local network without Internet.
- [ ] Choose each alert's destination: projector, stage, or both.
- [ ] If no local network is available, local desktop and projector workflows remain usable; browser control is unavailable.

## F. Release gates

- [ ] No runtime dependency on cloud APIs, remote fonts, or Internet-hosted assets.
- [ ] Network listening is explicit and limited to the intended local-network feature.
- [ ] The user can distinguish whether a cue is public or stage-only before sending it.

## Current implementation slice

Implemented in the current prototype: Rust song/service model, local library persistence, song search and editing, paragraph-to-slide splitting, manual slide reorder, chords, service ordering/repetition, notes, preview/live selection, keyboard navigation, black screen, alert destinations, and separate projector/stage windows. The desktop projector window targets a second monitor when one is detected.

Still incomplete: manual validation of the LAN server and browser clients on a second device, image importing/rendering and slide backgrounds, editable service names/metadata, and polished packaging/installers. Do not mark the MVP complete until each checklist item is manually verified on Windows with two monitors and on a second device over a LAN without Internet.
