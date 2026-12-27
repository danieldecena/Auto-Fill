# Status

## Confirmed working

- Matching rules: 17 of 17 tests pass.
- Real popup, settings page and page filler against `test/form.html`, with stand-ins for Safari's
  extension functions: 64 of 64 checks pass in Safari 27.3 and in the built-in browser.
- From the real toolbar in Safari (21:10 on 2026-12-26): Fill page filled every matching field that
  had a saved value on the page itself, left existing text alone, and submitted nothing.
- The app builds, is signed, is installed in `~/Applications`, and is registered with Safari.
- 2026-12-27: reinstalled from `46a5606` (the installed copy was older than the code); installed
  scripts match the repo byte for byte. Harness: 72 of 72 in the built-in browser. In a background
  Safari tab it stayed on "Running..." with an empty console, likely timer throttling (not confirmed).

- 2026-12-27, learning: 24 of 24 matching tests and 82 of 82 harness checks in Chromium. From the real
  toolbar in Safari Technology Preview: a pick is learned, Undo forgets it, and Fill page uses it.
- 2026-12-27, blocked frames: with one on the page the popup waited a minute, said it could not reach
  the page, and lost the missed questions. Fixed; the same change finished in 7.6 seconds in
  Technology Preview. Not yet installed.

## Known broken

## Next Up

- Install the blocked-frame fix and check "Couldn't fill" from the real toolbar.
- Confirm the embedded-form fix and one entry click from the real toolbar.
- See `TASKS.md`.

## Decision log

### 2026-12-26

- Decided: live inside the Xcode project Daniel made in `Workshop OS/Auto Fill`, replacing the
  template's sample files. The app keeps the name Auto Fill; Safari shows Fill Anything.
- Decided: each frame remembers when a field was last clicked, and the popup asks all frames and
  picks the latest. The plan had a token kept in storage; this needs no storage and cannot mix up tabs.
- Decided: type-ahead boxes (role combobox) are left blank by Fill page, since typed text often
  does not count as a choice there. Clicking an entry still works on them.
- Decided: a section headed "Emergency contact", "References" and similar blocks starter entries,
  so nobody else's phone field gets Daniel's number.
- Corrected: the first real run left an embedded form empty. Safari does not run extensions in
  frames with no address of their own (about:srcdoc, about:blank), and the harness had wrongly
  run code there. The page around such a frame now fills it, and the harness behaves like Safari.

### 2026-12-27

- Decided: picking an entry for an unknown question teaches it at once, with Undo, because Daniel
  wants it automatic. Learned wording matches only that whole question, which makes that safe:
  "Years of experience" must not answer "Years of experience with SQL".
- Decided: picks in long text boxes, search boxes and fields that already hold text teach nothing.
- Decided: Fill page lists questions it had no entry for on the settings page, wording only.
