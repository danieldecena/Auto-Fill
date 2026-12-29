# Auto Fill: the Fill Anything Safari extension

A Mac app (Xcode project "Auto Fill") whose only job is to carry a Safari extension named
Fill Anything. It fills web forms from entries saved in the extension. No libraries, no network
requests, no background script.

## Where things are (`Auto Fill Extension/Resources/`)

- `matcher.js`: which entry belongs in a field, which fields are never filled, and what a pick or an
  unanswered question teaches. Touches no page.
- `content.js`: finds, describes and fills fields; remembers the last field clicked.
- `popup.*`: Fill page and the entry list. `options.*`: the settings page.
- `defaults.js`: the 14 starter entries, and loading and saving entries and missed questions.

## Commands

```sh
node --test test/*.test.js      # matching rules
zsh scripts/install-app.sh      # build, sign, copy to ~/Applications, register with Safari
/opt/homebrew/bin/python3 -m http.server 8791 --bind 127.0.0.1   # then open /test/harness.html
```

## Rules

- Never fill passwords, cards, SSNs, verification codes, or hidden, disabled or read-only fields,
  from either button. Never submit, never click a button or link. Never replace existing text.
  One exception, Fill page only: a question answered by exactly two plain buttons, Yes and No, that
  cannot submit and look alike (any difference counts as already answered). See `pairOf`.
  A change to these needs a case in `test/matcher.test.js` or `test/form.html`.
- When unsure, leave the field blank. Starter-entry words (`COMMON` in `matcher.js`) are held to
  stricter rules than keywords the user adds; a new starter keyword needs its words added there.
- `matcher.js` and `content.js` can be loaded into the same page twice. Keep everything inside the
  `??=` wrapper; a top-level `const` would fail the second time.
- Learned wording is always in quotes, and quoted wording must be the whole question. It is saved
  without asking, so it must never match part of a longer question.
- Keep only the wording of a question, never what was typed, and nothing from a private window.
- Radios and checkboxes are set with `click()`, because React only listens for that.
- A page script that calls `form.submit()` directly on change cannot be blocked from an extension;
  every other kind of submit is stopped while filling.
- After changing anything in `Resources/`, run the install script: Safari runs the copy inside the
  installed app. Reload open pages afterwards.
