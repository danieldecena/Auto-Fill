const list = document.getElementById("entries");
const status = document.getElementById("status");
const undo = document.getElementById("undo");
let entries = [];
let deleted = null;

async function save(message) {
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

loadEntries().then((saved) => {
  entries = saved;
  render();
});
