// Runs in every page and frame: remembers the last field you clicked, and fills fields when the
// popup asks. It never sees your entries except while it is filling.
globalThis.fillAnything ??= (() => {
  const { matchField, isForbidden, matchOption, isYes } = globalThis.FillMatcher;
  const TEXT_TYPES = new Set(["text", "email", "tel", "url", "number", "search", "password"]);
  const CONTROLS = "input, select, textarea, button, script, style, [contenteditable]";
  const LONGEST_NEARBY = 200;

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
    if (el.localName === "textarea") return "text";
    if (el.localName === "select") return el.multiple ? null : "select";
    if (el.localName === "input") {
      if (TEXT_TYPES.has(el.type)) return "text";
      return el.type === "radio" || el.type === "checkbox" ? el.type : null;
    }
    return el.isContentEditable && !el.parentElement?.isContentEditable ? "editable" : null;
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
    (node.matches("input, select, textarea") || node.querySelector("input, select, textarea"));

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

  function describe(el) {
    const isChoice = el.type === "checkbox";
    return {
      type: el.type,
      autocomplete: el.getAttribute("autocomplete"),
      label: isChoice ? choiceText(el) : labelOf(el),
      ariaLabel: el.getAttribute("aria-label"),
      placeholder: el.placeholder || el.getAttribute("aria-placeholder") || el.getAttribute("data-placeholder"),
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

  // --- Is it empty? ---

  const editableText = (el) => el.textContent.replace(/[\u200b\ufeff\s]+/g, "");

  function isPlaceholderChosen(select) {
    const option = select.selectedOptions[0];
    return !option || option.disabled || option.value === "" ||
      /^\W*$|^\W*(select|choose|pick|please|none selected)\b/i.test(option.text);
  }

  function isEmpty(el, kind) {
    if (kind === "text") return el.value === "";
    if (kind === "select") return isPlaceholderChosen(el);
    if (kind === "radio") return !groupOf(el).some((r) => r.checked);
    if (kind === "checkbox") return !el.checked;
    return editableText(el) === "";
  }

  // --- Putting a value in. Each returns whether the value really stuck. ---

  function announce(el) {
    el.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
    el.dispatchEvent(new Event("change", { bubbles: true }));
  }

  function setText(el, text) {
    if (el.maxLength > 0 && text.length > el.maxLength) return false;
    // The prototype's setter, so sites that watch the field (React and similar) notice the change.
    const { HTMLTextAreaElement, HTMLInputElement } = el.ownerDocument.defaultView;
    const proto = (el.localName === "textarea" ? HTMLTextAreaElement : HTMLInputElement).prototype;
    Object.getOwnPropertyDescriptor(proto, "value").set.call(el, text);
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

  function put(el, kind, value) {
    if (kind === "text") return setText(el, value);
    if (kind === "select") return setSelect(el, value);
    if (kind === "radio") return setRadio(groupOf(el), value);
    if (kind === "checkbox") return setCheckbox(el, value);
    return setEditable(el, value);
  }

  // Some pages submit themselves when a field changes. Nothing may be submitted while we work.
  function withoutSubmitting(fields, work) {
    const stop = (e) => { e.preventDefault(); e.stopImmediatePropagation(); };
    const windows = new Set([window, ...fields.map((el) => el.ownerDocument.defaultView)]);
    windows.forEach((w) => w.addEventListener("submit", stop, true));
    filling = true;
    try {
      return work();
    } finally {
      filling = false;
      windows.forEach((w) => w.removeEventListener("submit", stop, true));
    }
  }

  // --- What the popup calls ---

  function fillPage(entries) {
    const count = { filled: 0, already: 0, left: 0 };
    if (embedded || innerWidth < 3 || innerHeight < 3) return count;
    const done = new Set();
    const fields = allFields(document);
    return withoutSubmitting(fields, () => {
      for (const el of fields) {
        const kind = kindOf(el);
        if (!kind || done.has(el) || isLocked(el) || !isReachable(el)) continue;
        if (kind === "radio") groupOf(el).forEach((r) => done.add(r));
        const field = kind === "radio" ? describeGroup(groupOf(el)) : describe(el);
        if (isForbidden(field)) continue;

        const entry = matchField(field, entries);
        // Type-ahead boxes only accept a choice from their own list, so typed text may not count.
        const picksFromList = kind === "text" && el.getAttribute("role") === "combobox";
        if (!isEmpty(el, kind)) {
          if (entry) count.already++;
        } else if (entry && !picksFromList && put(el, kind, entry.value)) {
          count.filled++;
        } else if (kind !== "checkbox") {
          count.left++;
        }
      }
      return count;
    });
  }

  // ok, none (no field clicked), blocked (never-fill), taken (already has something), nofit
  function insert(value) {
    const kind = last?.isConnected && kindOf(last);
    if (!kind || !isReachable(last)) return "none";
    const field = kind === "radio" ? describeGroup(groupOf(last)) : describe(last);
    if (isLocked(last) || isForbidden(field)) return "blocked";

    return withoutSubmitting([last], () => {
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
    if (!kindOf(el)) return;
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

  return { fillPage, insert, lastClickedAt: () => (last?.isConnected ? lastAt : 0) };
})();
