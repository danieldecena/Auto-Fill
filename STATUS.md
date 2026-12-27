# Status

## Confirmed working

- Matching rules: 17 of 17 tests pass.
- Real popup, settings page and page filler against `test/form.html`, with stand-ins for Safari's
  extension functions: 64 of 64 checks pass in Safari 27.3 and in the built-in browser.
- The app builds, is signed, is installed in `~/Applications`, and is registered with Safari.

## Known broken

## Next Up

- Turn the extension on in Safari and try it from the toolbar; not yet seen running for real.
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
