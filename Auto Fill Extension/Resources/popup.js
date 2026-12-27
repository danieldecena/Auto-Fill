const status = document.getElementById("status");
const list = document.getElementById("entries");

const PROBLEMS = {
  none: () => "Click a field on the page first, then pick an entry.",
  blocked: () => "Fill Anything never fills that kind of field.",
  taken: () => "That field already has something in it.",
  nofit: (entry) => `"${entry.value}" doesn't fit that field.`
};

// Runs a function in the page's frames and returns [{ frameId, result }].
async function inPage(func, args = [], frameIds) {
  const [tab] = await browser.tabs.query({ active: true, currentWindow: true });
  const target = frameIds ? { tabId: tab.id, frameIds } : { tabId: tab.id, allFrames: true };
  // Tabs that were open before the extension was turned on do not have these yet.
  await browser.scripting.executeScript({ target, files: ["matcher.js", "content.js"] });
  return browser.scripting.executeScript({ target, func, args });
}

// Starts work in the page, then waits for every frame's answer.
async function answerFrom(func, args, frameIds) {
  await inPage(func, args, frameIds);
  for (const end = Date.now() + 60000; Date.now() < end;) {
    const frames = await inPage(() => globalThis.fillAnything.answer(), [], frameIds);
    if (frames.every(({ result }) => result)) return frames;
    await new Promise((done) => setTimeout(done, 150));
  }
  throw new Error("The page never answered.");
}

async function attempt(work) {
  try {
    status.textContent = "Filling...";
    status.textContent = await work();
  } catch (error) {
    console.error(error);
    status.textContent = "Can't reach this page. Check that Fill Anything is allowed on this website in Safari Settings, Extensions.";
  }
}

function summary({ filled, already, left }) {
  if (!filled && !already && !left) return "No fields to fill on this page.";
  const parts = [`Filled ${filled}.`];
  if (already) parts.push(`${already} already had something in ${already === 1 ? "it" : "them"}.`);
  if (left) parts.push(`Left ${left} blank.`);
  return parts.join(" ");
}

async function fillPage(entries) {
  const frames = await answerFrom((all) => globalThis.fillAnything.fillPage(all), [entries]);
  const total = { filled: 0, already: 0, left: 0 };
  for (const { result } of frames) {
    for (const key in total) total[key] += result?.[key] ?? 0;
  }
  return summary(total);
}

async function insert(entry) {
  const frames = await inPage(() => globalThis.fillAnything.lastClickedAt());
  const latest = frames.reduce((a, b) => ((b.result ?? 0) > (a.result ?? 0) ? b : a));
  if (!latest.result) return PROBLEMS.none();
  const [{ result }] = await answerFrom((value) => globalThis.fillAnything.insert(value), [entry.value], [latest.frameId]);
  if (result in PROBLEMS) return PROBLEMS[result](entry);
  window.close();
  if (result === "typed") return "Typed it in. Pick a choice from the list.";
  return `Put in ${entry.label}.`;
}

function row(entry) {
  const button = document.createElement("button");
  for (const [name, text] of [["label", entry.label], ["value", entry.value || "blank"]]) {
    const span = document.createElement("span");
    span.className = name;
    span.textContent = text;
    button.append(span);
  }
  button.disabled = !entry.value.trim();
  button.addEventListener("click", () => attempt(() => insert(entry)));
  const item = document.createElement("li");
  item.append(button);
  return item;
}

document.getElementById("edit").addEventListener("click", async () => {
  await browser.runtime.openOptionsPage();
  window.close();
});

loadEntries().then((entries) => {
  list.replaceChildren(...entries.map(row));
  const ready = entries.some((e) => e.value.trim());
  if (!ready) status.textContent = "Your entries are blank. Add your details with Edit entries.";
  document.getElementById("fill").addEventListener("click", () => attempt(() => fillPage(entries)));
});
