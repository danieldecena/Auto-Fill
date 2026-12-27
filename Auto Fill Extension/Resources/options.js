const list = document.getElementById("entries");
const status = document.getElementById("status");
const undo = document.getElementById("undo");
let entries = [];
let missed = [];
let deleted = null;

// What storage held when this page last read or wrote it. Anything else there came from the popup.
let known = "";
const note = () => { known = JSON.stringify([entries, missed]); };

async function save(message) {
  note();
  await saveEntries(entries);
  status.textContent = message;
}

function row(entry) {
  const div = document.createElement("div");
  div.className = "entry";
  for (const [key, name] of [["label", "Label"], ["value", "Value"], ["keywords", "Keywords"]]) {
    const input = document.createElement("input");
    input.value = entry[key];
    input.placeholder = name;
    input.autocomplete = "off";
    input.setAttribute("aria-label", `${name} for ${entry.label || "new entry"}`);
    input.addEventListener("input", () => {
      entry[key] = input.value;
      save("Saved.");
    });
    div.append(input);
  }
  const remove = document.createElement("button");
  remove.textContent = "Delete";
  remove.setAttribute("aria-label", `Delete ${entry.label || "new entry"}`);
  remove.addEventListener("click", () => {
    deleted = { entry, index: entries.indexOf(entry) };
    entries.splice(deleted.index, 1);
    undo.hidden = false;
    render();
    save(`Deleted ${entry.label || "entry"}.`);
  });
  div.append(remove);
  return div;
}

function render() {
  list.replaceChildren(...entries.map(row));
}

async function saveQuestions() {
  note();
  await saveMissed(missed);
  renderMissed();
}

function question(item) {
  const div = document.createElement("div");
  div.className = "missed";
  const text = document.createElement("div");
  const wording = document.createElement("span");
  wording.className = "question";
  wording.textContent = item.question;
  const count = document.createElement("span");
  count.className = "count";
  count.textContent = item.count === 1 ? " seen once" : ` seen ${item.count} times`;
  text.append(wording, count);
  const input = document.createElement("input");
  input.placeholder = "Your answer";
  input.autocomplete = "off";
  input.setAttribute("aria-label", `Answer for ${item.question}`);
  const button = (name, label, work) => {
    const el = document.createElement("button");
    el.className = name;
    el.textContent = label;
    el.setAttribute("aria-label", `${label} ${item.question}`);
    el.addEventListener("click", work);
    return el;
  };
  const answer = button("answer", "Save", async () => {
    if (!input.value.trim()) return input.focus();
    entries.push({ label: `"${item.question}"`, value: input.value, keywords: "" });
    render();
    await save(`Added ${item.question}.`);
    missed = missed.filter((m) => m !== item);
    await saveQuestions();
  });
  input.addEventListener("keydown", (e) => { if (e.key === "Enter") answer.click(); });
  div.append(text, input, answer, button("ignore", "Ignore", () => {
    item.ignored = true;
    return saveQuestions();
  }));
  return div;
}

function renderMissed() {
  const open = missed
    .filter((m) => !m.ignored && FillMatcher.missedQuestion({ label: m.question }, entries))
    .sort((a, b) => b.count - a.count);
  document.getElementById("missed").hidden = !open.length;
  document.getElementById("questions").replaceChildren(...open.map(question));
}

document.getElementById("add").addEventListener("click", () => {
  entries.push({ label: "", value: "", keywords: "" });
  render();
  list.lastElementChild.querySelector("input").focus();
});

undo.addEventListener("click", () => {
  entries.splice(deleted.index, 0, deleted.entry);
  undo.hidden = true;
  render();
  save(`Restored ${deleted.entry.label || "entry"}.`);
});

// The popup saves too. Read again on coming back here, or the next edit would undo what it learned.
async function refresh() {
  const before = known;
  const [saved, questions] = [await loadEntries(), await loadMissed()];
  if (known !== before || JSON.stringify([saved, questions]) === known) return;
  entries = saved;
  missed = questions;
  note();
  render();
  renderMissed();
}

window.addEventListener("focus", refresh);
refresh();
