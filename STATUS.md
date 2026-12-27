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

## Known broken

## Next Up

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
