// Runs in every page and frame: remembers the last field you clicked, and fills fields when the
// popup asks. It never sees your entries except while it is filling.
globalThis.fillAnything ??= (() => {
  const { matchField, isForbidden, matchOption, isYes, missedQuestion } = globalThis.FillMatcher;
  const TEXT_TYPES = new Set(["text", "email", "tel", "url", "number", "search", "password"]);
  const CONTROLS = "input, select, textarea, button, script, style, [contenteditable]";
  const LONGEST_NEARBY = 200;
  // A list the site draws itself: a type-ahead box, or a button that opens choices.
  const OWN_LIST = '[role="combobox"], button[aria-haspopup="listbox"]';
  const UNCHOSEN = /^\W*$|^\W*(select|choose|pick|please|none selected|search|type|start typing|enter)\b/i;

  // Safari does not run extensions inside embedded frames that have no address of their own
  // (about:blank, about:srcdoc). The page around them handles those, so if this copy does find
  // itself in one, it stays out of the way.
  let embedded = false;
  try {
    embedded = location.protocol === "about:" && !!window.frameElement;
  } catch {}

  let last = null;
  let lastAt = 0;
  let filling = false;

  // --- Finding fields ---

  function kindOf(el) {
    if (el.matches(OWN_LIST)) return "list";
    if (el.localName === "button") return pairOf(el) ? "yesno" : null;
    if (el.localName === "textarea") return "text";
    if (el.localName === "select") return el.multiple ? null : "select";
    if (el.localName === "input") {
      if (TEXT_TYPES.has(el.type)) return "text";
      return el.type === "radio" || el.type === "checkbox" ? el.type : null;
    }
    return el.isContentEditable && !el.parentElement?.isContentEditable ? "editable" : null;
  }

  const wordOn = (button) => button.textContent.trim().toLowerCase();
  const isYesOrNo = (el) => el.localName === "button" && /^(yes|no)$/.test(wordOn(el));

  // A question answered with two plain buttons, Yes and No: { box, buttons }, or null. These are the
  // only buttons ever clicked, so anything else beside them, or a button that submits, rules them out.
  function pairOf(button) {
    if (!isYesOrNo(button)) return null;
    let box = button.parentElement;
    for (let level = 0; level < 3 && box && !box.matches("form, fieldset, body"); level++, box = box.parentElement) {
      const buttons = [...box.querySelectorAll('button, a, [role="button"]')];
      if (buttons.length === 1) continue;
      const safe = buttons.length === 2 && buttons.every((b) => isYesOrNo(b) && !(b.form && b.type !== "button")) &&
        wordOn(buttons[0]) !== wordOn(buttons[1]) &&
        !box.querySelector('input:not([type="hidden"], [type="checkbox"]), select, textarea, [contenteditable]');
      return safe ? { box, buttons } : null;
    }
    return null;
  }

  // The document inside an embedded frame without an address, if this page may look into it.
  function innerDocument(el) {
    if (el.localName !== "iframe") return null;
    try {
      return el.contentWindow.location.protocol === "about:" ? el.contentDocument : null;
    } catch {
      return null;
    }
  }

  function allFields(root) {
    return [...root.querySelectorAll("*")].flatMap((el) => {
      const inner = el.shadowRoot || (innerDocument(el) && isVisible(el) && innerDocument(el));
      return [...(kindOf(el) ? [el] : []), ...(inner ? allFields(inner) : [])];
    });
  }

  function isVisible(el) {
    if (el.closest('[aria-hidden="true"], [inert]')) return false;
    if (!el.checkVisibility({ checkOpacity: true, checkVisibilityCSS: true })) return false;
    const box = el.getBoundingClientRect();
    const { scrollX, scrollY } = el.ownerDocument.defaultView;
    return box.width > 2 && box.height > 2 && box.right + scrollX > 0 && box.bottom + scrollY > 0;
  }

  // Sites often hide the real radio or checkbox and draw their own next to its label.
  const isReachable = (el) => isVisible(el) ||
    ((el.type === "radio" || el.type === "checkbox") && [...el.labels].some(isVisible));

  const isLocked = (el) => el.matches(":disabled") || el.readOnly || el.getAttribute("aria-disabled") === "true";

  // --- Describing a field ---

  function textOf(node) {
    const copy = node.cloneNode(true);
    if (copy.querySelectorAll) copy.querySelectorAll(CONTROLS).forEach((n) => n.remove());
    return copy.textContent.replace(/\s+/g, " ").trim();
  }

  function labelledBy(el) {
    const ids = (el.getAttribute("aria-labelledby") || "").split(/\s+/).filter(Boolean);
    return ids.map((id) => el.getRootNode().getElementById(id)).filter(Boolean).map(textOf).join(" ");
  }

  const labelOf = (el) => [...(el.labels || [])].map(textOf).join(" ").trim() || labelledBy(el);

  const hasControl = (node) => node.nodeType === Node.ELEMENT_NODE &&
    (node.matches("input, select, textarea") || node.querySelector("input, select, textarea") ||
      [node, ...node.querySelectorAll("button")].some(isYesOrNo));

  // The closest text before the field, stopping at the previous field.
  function textBefore(el) {
    let node = el;
    for (let level = 0; level < 5 && node && !node.matches("form, fieldset, body"); level++) {
      for (let prev = node.previousSibling; prev; prev = prev.previousSibling) {
        if (hasControl(prev)) return "";
        const text = textOf(prev);
        if (text) return text.length <= LONGEST_NEARBY ? text : "";
      }
      node = node.parentElement;
    }
    return "";
  }

  // The words right after a radio or checkbox that has no label of its own.
  function textAfter(el) {
    for (let next = el.nextSibling; next && !hasControl(next); next = next.nextSibling) {
      const text = textOf(next);
      if (text) return text;
    }
    return "";
  }

  function sectionOf(el) {
    const legend = el.closest("fieldset")?.querySelector("legend");
    if (legend) return textOf(legend);
    const before = [...el.getRootNode().querySelectorAll("h1, h2, h3, h4, h5, h6")]
      .filter((h) => h.compareDocumentPosition(el) & Node.DOCUMENT_POSITION_FOLLOWING);
    return before.length ? textOf(before.at(-1)) : "";
  }

  const choiceText = (el) => labelOf(el) || el.getAttribute("aria-label") || textAfter(el);

  // "Start typing..." says how to use the box, not what goes in it.
  function hintOf(el) {
    const hint = el.placeholder || el.getAttribute("aria-placeholder") || el.getAttribute("data-placeholder") || "";
    return /^\W*(start typing|type( here)?|search|select( one)?|choose( one)?)\W*$/i.test(hint) ? "" : hint;
  }

  function describe(el) {
    const isChoice = el.type === "checkbox";
    return {
      type: el.type,
      autocomplete: el.getAttribute("autocomplete"),
      label: isChoice ? choiceText(el) : labelOf(el),
      ariaLabel: el.getAttribute("aria-label"),
      placeholder: hintOf(el),
      name: el.getAttribute("name"),
      id: el.id,
      nearby: isChoice ? "" : textBefore(el),
      context: sectionOf(el),
      maxLength: el.maxLength
    };
  }

  function groupOf(radio) {
    if (!radio.name) return [radio];
    return [...radio.getRootNode().querySelectorAll('input[type="radio"]')]
      .filter((r) => r.name === radio.name && r.form === radio.form);
  }

  // A radio group's question is its legend or group label, or the text above the first choice.
  function describeGroup(group) {
    const box = group[0].closest('fieldset, [role="radiogroup"], [role="group"]');
    const boxIsThisGroup = box && [...box.querySelectorAll("input, select, textarea")].every((el) => group.includes(el));
    const boxText = boxIsThisGroup &&
      (labelledBy(box) || box.getAttribute("aria-label") || textOf(box.querySelector("legend") || document.createElement("i")));
    return { type: "radio", label: boxText || textBefore(group[0]), name: group[0].name, context: boxText ? "" : sectionOf(group[0]) };
  }

  function describePair({ box }) {
    const first = box.querySelector("input, button");
    const group = box.closest('[role="radiogroup"], [role="group"], fieldset');
    const onlyThis = group && [...group.querySelectorAll("button, input, select, textarea")].every((el) => box.contains(el));
    const groupText = onlyThis &&
      (labelledBy(group) || group.getAttribute("aria-label") || textOf(group.querySelector("legend") || document.createElement("i")));
    return { type: "radio", label: groupText || (first.localName === "input" && labelOf(first)) || textBefore(first), context: groupText ? "" : sectionOf(box) };
  }

  // --- Is it empty? ---

  const editableText = (el) => el.textContent.replace(/[\u200b\ufeff\s]+/g, "");

  function isPlaceholderChosen(select) {
    const option = select.selectedOptions[0];
    return !option || option.disabled || option.value === "" || UNCHOSEN.test(option.text);
  }

  // What a site-drawn list shows as chosen. Often that sits beside the box instead of in it.
  function shownIn(list) {
    if (list.localName !== "input") return list.hasAttribute("data-placeholder") ? "" : textOf(list);
    if (list.value) return list.value;
    let box = list.parentElement;
    for (let level = 0; level < 3 && box && !box.matches("label, form"); level++, box = box.parentElement) {
      if (box.querySelectorAll('input:not([type="hidden"]), select, textarea, label').length > 1) break;
      if (box.querySelector("label")) break;
      const text = textOf(box);
      if (text) return text;
    }
    return "";
  }

  // Sites mark the chosen button in their own ways, but it always looks or reads differently from the
  // other. Clicking a chosen button can clear it, so any difference counts as already answered.
  function lookOf(button) {
    const style = getComputedStyle(button);
    return JSON.stringify([
      ...["aria-pressed", "aria-checked", "aria-selected", "data-state"].map((name) => button.getAttribute(name)),
      ...["color", "backgroundColor", "backgroundImage", "borderTopColor", "borderTopWidth", "boxShadow", "fontWeight", "opacity"]
        .map((name) => style[name]),
      button.querySelectorAll("svg, img").length
    ]);
  }

  function isEmpty(el, kind) {
    if (kind === "yesno") {
      const [a, b] = pairOf(el).buttons;
      return lookOf(a) === lookOf(b);
    }
    if (kind === "text") return el.value === "";
    if (kind === "select") return isPlaceholderChosen(el);
    if (kind === "list") return UNCHOSEN.test(shownIn(el));
    if (kind === "radio") return !groupOf(el).some((r) => r.checked);
    if (kind === "checkbox") return !el.checked;
    return editableText(el) === "";
  }

  // --- Putting a value in. Each returns whether the value really stuck. ---

  function announce(el) {
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  // Uses the prototype's setter, so sites that watch the field (React and similar) notice the change.
  function setValue(el, text) {
    const { HTMLTextAreaElement, HTMLInputElement } = el.ownerDocument.defaultView;
    const proto = (el.localName === "textarea" ? HTMLTextAreaElement : HTMLInputElement).prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
  }

  function setText(el, text) {
    if (el.maxLength > 0 && text.length > el.maxLength) return false;
    setValue(el, text);
    announce(el);
    return el.value !== "";
  }

  function setSelect(el, value) {
    const options = [...el.options].map((o) => (o.disabled ? { text: "", value: "" } : { text: o.text, value: o.value }));
    const index = matchOption(value, options);
    if (index < 0) return false;
    el.selectedIndex = index;
    announce(el);
    return el.selectedIndex === index;
  }

  // click() on a radio or checkbox only selects it, and is the one thing every site listens for.
  function setRadio(group, value) {
    const choices = group.filter((r) => !isLocked(r) && isReachable(r));
    const index = matchOption(value, choices.map((r) => ({ text: choiceText(r), value: r.value })));
    if (index < 0) return false;
    choices[index].click();
    return choices[index].checked;
  }

  async function setPair(el, value) {
    const { buttons } = pairOf(el);
    const index = matchOption(value, buttons.map((b) => ({ text: wordOn(b), value: "" })));
    if (index < 0 || !buttons.every((b) => isReachable(b) && !isLocked(b))) return false;
    buttons[index].click();
    return until(() => el.isConnected && pairOf(el) && !isEmpty(el, "yesno"), 500);
  }

  function setCheckbox(el, value) {
    if (!isYes(value)) return false;
    if (!el.checked) el.click();
    return el.checked;
  }

  function setEditable(el, value) {
    const page = el.ownerDocument;
    const selection = page.getSelection();
    const cursor = selection.rangeCount && el.contains(selection.focusNode) ? selection.getRangeAt(0).cloneRange() : null;
    const before = el.textContent;
    el.focus({ preventScroll: true });
    if (cursor) {
      selection.removeAllRanges();
      selection.addRange(cursor);
    } else {
      selection.selectAllChildren(el);
    }
    if (selection.rangeCount) selection.collapseToEnd();
    page.execCommand("insertText", false, value);
    if (el.textContent === before) {
      el.append(value);
      announce(el);
    }
    return el.textContent !== before;
  }

  // --- Lists the site draws itself ---

  async function until(check, ms) {
    for (const end = Date.now() + ms; ;) {
      const found = check();
      if (found || Date.now() > end) return found;
      await new Promise((done) => setTimeout(done, 40));
    }
  }

  // While the popup is open the page is not the active window, and Safari may then move the focus
  // without telling the page. Tell it ourselves in that case.
  function moveFocus(el, on) {
    const [name, bubbling] = on ? ["focus", "focusin"] : ["blur", "focusout"];
    let told = false;
    const hear = () => { told = true; };
    el.addEventListener(name, hear);
    if (on) el.focus({ preventScroll: true });
    else el.blur();
    el.removeEventListener(name, hear);
    if (told) return;
    el.dispatchEvent(new FocusEvent(name, { composed: true }));
    el.dispatchEvent(new FocusEvent(bubbling, { bubbles: true, composed: true }));
  }

  // A whole mouse click. Sites differ on which part of it opens the list.
  function press(el) {
    const how = { bubbles: true, cancelable: true, composed: true, button: 0 };
    const pointer = { ...how, pointerId: 1, pointerType: "mouse", isPrimary: true };
    el.dispatchEvent(new PointerEvent("pointerdown", { ...pointer, buttons: 1 }));
    el.dispatchEvent(new MouseEvent("mousedown", { ...how, buttons: 1, detail: 1 }));
    el.dispatchEvent(new PointerEvent("pointerup", pointer));
    el.dispatchEvent(new MouseEvent("mouseup", { ...how, detail: 1 }));
    el.dispatchEvent(new MouseEvent("click", { ...how, detail: 1 }));
  }

  function pressDown(el) {
    const how = { key: "ArrowDown", code: "ArrowDown", keyCode: 40, bubbles: true, cancelable: true, composed: true };
    el.dispatchEvent(new KeyboardEvent("keydown", how));
    el.dispatchEvent(new KeyboardEvent("keyup", how));
  }

  // Opens the list, picks the choice that means the same as the value, and reports ok or nofit.
  // With keepText, a value that matches no choice stays typed in the box and the answer is "typed".
  async function pickFromList(el, value, keepText) {
    const page = el.ownerDocument;
    const openLists = () => [...page.querySelectorAll('[role="listbox"]')].filter((l) => l.checkVisibility());
    const others = new Set(openLists());
    const choices = () => {
      const ids = `${el.getAttribute("aria-controls") || ""} ${el.getAttribute("aria-owns") || ""}`.split(/\s+/);
      const own = ids.map((id) => id && el.getRootNode().getElementById(id)).filter(Boolean);
      return (own.length ? own : openLists().filter((l) => !others.has(l)))
        .flatMap((l) => [...l.querySelectorAll('[role="option"]')])
        .filter((o) => o.getAttribute("aria-disabled") !== "true" && o.checkVisibility());
    };
    const match = () => {
      const all = choices();
      return all[matchOption(value, all.map((o) => ({ text: textOf(o), value: o.getAttribute("data-value") || "" })))];
    };

    moveFocus(el, true);
    if (!choices().length) press(el);
    if (!(await until(() => choices().length, 400))) {
      pressDown(el);
      await until(() => choices().length, 300);
    }
    let choice = match();
    const canType = el.localName === "input" && !el.readOnly;
    if (!choice && canType) {
      setValue(el, value);
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
      // Some sites look choices up and leave the list closed when they arrive (Greenhouse's
      // Location does). The down arrow opens it, and is only pressed while nothing is showing.
      for (let tries = 0; !choice && tries < 4; tries++) {
        choice = await until(match, 700);
        if (!choice && !choices().length) pressDown(el);
      }
      if (!choice) choice = await until(match, 500);
    }
    if (choice) {
      press(choice);
      const stuck = await until(() => !isEmpty(el, "list"), 500);
      moveFocus(el, false);
      return stuck ? "ok" : "nofit";
    }
    if (canType && keepText) return "typed";
    if (canType) {
      setValue(el, "");
      el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    }
    moveFocus(el, false);
    return "nofit";
  }

  function put(el, kind, value) {
    if (kind === "text") return setText(el, value);
    if (kind === "select") return setSelect(el, value);
    if (kind === "radio") return setRadio(groupOf(el), value);
    if (kind === "yesno") return setPair(el, value);
    if (kind === "checkbox") return setCheckbox(el, value);
    return setEditable(el, value);
  }

  // Some pages submit themselves when a field changes. Nothing may be submitted while we work.
  async function withoutSubmitting(fields, work) {
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const windows = new Set([window, ...fields.map((el) => el.ownerDocument.defaultView)]);
    windows.forEach((w) => w.addEventListener("submit", stop, true));
    filling = true;
    try {
      return await work();
    } finally {
      filling = false;
      windows.forEach((w) => w.removeEventListener("submit", stop, true));
    }
  }

  // --- What the popup calls ---

  async function fillAll(entries) {
    const count = { filled: 0, already: 0, left: 0, missed: [] };
    if (embedded || innerWidth < 3 || innerHeight < 3) return count;
    const done = new Set();
    const fields = allFields(document);
    // Some sites keep a hidden checkbox behind the two buttons. The buttons set it.
    fields.filter((el) => kindOf(el) === "yesno").forEach((el) =>
      pairOf(el).box.querySelectorAll("input").forEach((input) => done.add(input)));
    return withoutSubmitting(fields, async () => {
      for (const el of fields) {
        const kind = kindOf(el);
        if (!kind || !el.isConnected || done.has(el) || isLocked(el) || !isReachable(el)) continue;
        if (kind === "radio") groupOf(el).forEach((r) => done.add(r));
        if (kind === "yesno") pairOf(el).buttons.forEach((b) => done.add(b));
        const field = kind === "radio" ? describeGroup(groupOf(el)) : kind === "yesno" ? describePair(pairOf(el)) : describe(el);
        if (isForbidden(field)) continue;

        const entry = matchField(field, entries);
        if (!isEmpty(el, kind)) {
          if (entry) count.already++;
        } else if (entry && (kind === "list" ? (await pickFromList(el, entry.value)) === "ok" : await put(el, kind, entry.value))) {
          count.filled++;
        } else if (kind !== "checkbox") {
          count.left++;
          const question = el.type !== "search" && missedQuestion(field, entries);
          if (question) count.missed.push(question);
        }
      }
      return count;
    });
  }

  // The last clicked field, if a pick there says which entry answers its question. Not for long free
  // text, search boxes, or a field that already holds something.
  function teachable() {
    const kind = last?.isConnected && kindOf(last);
    if (!kind || kind === "editable" || last.localName === "textarea" || last.type === "search") return null;
    if (isLocked(last) || !isReachable(last) || !isEmpty(last, kind)) return null;
    return kind === "radio" ? describeGroup(groupOf(last)) : describe(last);
  }

  // ok, none (no field clicked), blocked (never-fill), taken (already has something), nofit, typed
  async function insertInto(value) {
    const kind = last?.isConnected && kindOf(last);
    if (!kind || !isReachable(last)) return "none";
    const field = kind === "radio" ? describeGroup(groupOf(last)) : describe(last);
    if (isLocked(last) || isForbidden(field)) return "blocked";

    return withoutSubmitting([last], async () => {
      if (kind === "list") return isEmpty(last, kind) ? pickFromList(last, value, true) : "taken";
      if (kind === "text" && last.value !== "") {
        const at = last.selectionEnd;
        if (at === null) return "taken";
        return setText(last, last.value.slice(0, at) + value + last.value.slice(at)) ? "ok" : "nofit";
      }
      if (kind === "radio" && !isEmpty(last, kind)) return "taken";
      if (kind === "select" && !isEmpty(last, kind)) {
        // Whatever the page started on is not your choice, so it may be changed.
        const start = Math.max(0, [...last.options].findIndex((o) => o.defaultSelected));
        if (last.selectedIndex !== start) return "taken";
      }
      return put(last, kind, value) ? "ok" : "nofit";
    });
  }

  function remember(event) {
    let el = event.composedPath()[0];
    if (filling || el.nodeType !== Node.ELEMENT_NODE) return;
    while (!kindOf(el) && el.isContentEditable) el = el.parentElement;
    if (!kindOf(el) || kindOf(el) === "yesno") return;
    last = el;
    lastAt = Date.now();
  }

  const watched = new WeakSet();
  function watch(page) {
    if (watched.has(page)) return;
    watched.add(page);
    // Safari does not focus radios and checkboxes when they are clicked, so listen for both.
    page.addEventListener("focusin", remember, true);
    page.addEventListener("click", remember, true);
    // The pointer always crosses the edge of an embedded frame before it can click inside.
    page.addEventListener("mouseover", (event) => {
      const inner = innerDocument(event.target);
      if (inner) watch(inner);
    }, true);
  }
  if (!embedded) watch(document);

  // Picking from lists takes a moment, so the popup starts the work and then asks for the answer.
  let answer = null;
  function start(work, ifBroken) {
    if (filling) return;
    answer = null;
    work().catch((error) => { console.error(error); return ifBroken; }).then((result) => { answer = result; });
  }

  return {
    fillPage: (entries) => start(() => fillAll(entries), { filled: 0, already: 0, left: 0, missed: [] }),
    insert: (value) => start(() => insertInto(value), "nofit"),
    teachable,
    answer: () => answer,
    lastClickedAt: () => (last?.isConnected ? lastAt : 0)
  };
})();
