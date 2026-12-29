const ROOT = "../Auto Fill Extension/Resources/";
const VALUES = {
  "First name": "Ada", "Last name": "Lovelace", "Full name": "Ada Lovelace", Email: "ada@example.com",
  Phone: "555-010-1234", Street: "12 Analytical Way", City: "Seattle", State: "Washington", ZIP: "98101",
  Country: "USA", LinkedIn: "linkedin.com/in/ada", Website: "https://example.com",
  "Current company": "Engine Co", "Job title": "Analyst"
};
const EXTRA = [
  { label: "Work authorization", value: "Yes", keywords: "authorized to work" },
  { label: "Visa", value: "No", keywords: "sponsorship" },
  { label: "Remote", value: "yes", keywords: "remote work" }
];

const frame = (id) => document.getElementById(id);
// Like Safari, leave out the embedded frame that has no address of its own.
const pageWindows = () => [frame("page").contentWindow];
const formDocuments = () => [frame("page").contentDocument, frame("page").contentDocument.getElementById("inner").contentDocument];
const wait = (ms = 60) => new Promise((done) => setTimeout(done, ms));
let store = {};
let optionsOpened = 0;
let privateTab = false;

const copy = (value) => (value === undefined ? undefined : JSON.parse(JSON.stringify(value)));
window.fakeBrowser = {
  tabs: { query: async () => [{ id: 1, incognito: privateTab }] },
  runtime: { openOptionsPage: async () => { optionsOpened++; } },
  storage: { local: {
    get: async (key) => (key in store ? { [key]: copy(store[key]) } : {}),
    set: async (values) => { Object.assign(store, copy(values)); }
  } },
  scripting: { executeScript: async ({ target, files, func, args = [] }) => {
    const code = files
      ? (await Promise.all(files.map((f) => fetch(ROOT + f).then((r) => r.text())))).join("\n")
      : `(${func})(...${JSON.stringify(args)})`;
    const frames = pageWindows()
      .map((win, frameId) => ({ win, frameId }))
      .filter(({ frameId }) => !target.frameIds || target.frameIds.includes(frameId))
      .map(({ win, frameId }) => ({ frameId, result: copy(win.eval(code)) }));
    // Safari lists a frame it will not run in, with an error in place of a result.
    return target.allFrames ? [{ frameId: 99, result: null, error: "Extension does not have access to this frame." }, ...frames] : frames;
  } }
};

async function open(id, file) {
  const html = await (await fetch(ROOT + file)).text();
  const el = frame(id);
  const loaded = new Promise((done) => { el.onload = done; });
  const base = new URL(ROOT, location.href).href;
  el.srcdoc = html.replace("<head>", `<head><base href="${base}"><script>window.browser = parent.fakeBrowser; window.close = () => {};<\/script>`);
  await loaded;
  await wait();
  return el.contentDocument;
}

const results = [];
function check(name, actual, expected) {
  const ok = JSON.stringify(actual) === JSON.stringify(expected);
  results.push({ name, ok, actual, expected });
}

function inputsIn(root) {
  return [...root.querySelectorAll("*")].flatMap((el) => [
    ...(el.hasAttribute("data-expect") ? [el] : []), ...(el.shadowRoot ? inputsIn(el.shadowRoot) : [])]);
}
function held(el) {
  if (el.matches(".list")) return el.querySelector(".shown").textContent.replace("Select...", "") + el.querySelector("input").value;
  if (el.matches(".yesno")) return el.querySelector(".on")?.textContent ?? "";
  if (el.matches(".opener")) return el.textContent;
  if (el.type === "radio" || el.type === "checkbox") return el.checked ? "on" : "off";
  return el.isContentEditable ? el.textContent : el.value;
}
const entryButton = (popup, label) => [...popup.querySelectorAll("#entries button")].find((b) => b.querySelector(".label").textContent === label);
const status = (popup) => popup.getElementById("status").textContent;
async function finished(popup) {
  do await wait(); while (status(popup) === "Filling...");
}

async function run() {
  const page = frame("page").contentDocument;

  // Settings: first run, then edit, add, delete, undo.
  let options = await open("options", "options.html");
  check("first run has 14 blank entries", [options.querySelectorAll(".entry").length, store.entries.filter((e) => e.value).length], [14, 0]);
  const type = (input, text) => { input.value = text; input.dispatchEvent(new Event("input", { bubbles: true })); };

  let popup = await open("popup", "popup.html");
  check("popup says entries are blank", [status(popup).startsWith("Your entries are blank"), popup.querySelectorAll("li button:enabled").length], [true, 0]);

  for (const row of options.querySelectorAll(".entry")) type(row.children[1], VALUES[row.children[0].value]);
  for (const extra of EXTRA) {
    options.getElementById("add").click();
    [extra.label, extra.value, extra.keywords].forEach((text, i) => type(options.querySelector(".entry:last-child").children[i], text));
  }
  await wait();
  check("edits and additions are saved", [store.entries.length, store.entries[0].value, store.entries.at(-1)], [17, "Ada", { label: "Remote", value: "yes", keywords: "remote work" }]);
  options.querySelector(".entry button").click();
  await wait();
  check("delete removes one entry", [store.entries.length, store.entries[0].label], [16, "Last name"]);
  options.getElementById("undo").click();
  await wait();
  check("undo puts it back in place", [store.entries.length, store.entries[0].label, store.entries[0].value], [17, "First name", "Ada"]);

  // An entry clicked before any field was.
  popup = await open("popup", "popup.html");
  entryButton(popup, "Email").click();
  await finished(popup);
  check("no field clicked yet", status(popup), "Click a field on the page first, then pick an entry.");

  // Fill page, pressed twice in a row.
  popup.getElementById("fill").click();
  popup.getElementById("fill").click();
  await finished(popup);
  window.fillStatus = status(popup);
  for (const doc of formDocuments()) {
    for (const el of inputsIn(doc)) {
      const name = el.dataset.label || (el.matches(".yesno") && `buttons: ${el.parentElement.textContent.trim().slice(0, 60)}`) || el.closest("label")?.textContent.trim().slice(0, 40) || el.outerHTML.slice(0, 70);
      check(`${name}`, held(el), el.dataset.expect);
    }
  }
  check("React-style field noticed the change", frame("page").contentWindow.reactSaw, "linkedin.com/in/ada");
  check("nothing submitted, no button or link clicked", [page.getElementById("submits").textContent, page.getElementById("clicks").textContent], ["0", "0"]);

  const missed = () => (store.missed || []).map((m) => m.question);
  check("unanswered questions are kept", missed(),
    ["City, State", "Middle name", "How did you hear about our website?", "Address line 2", "Do you like working in the evening?"]);

  check("a double press counts each question once", store.missed.map((m) => m.count), [1, 1, 1, 1, 1]);

  popup.getElementById("fill").click();
  await finished(popup);
  check("a second Fill page fills nothing new", status(popup).startsWith("Filled 0."), true);

  // Clicking an entry into the last clicked field.
  async function clickInto(el, label) {
    el.focus();
    el.click();
    entryButton(popup, label).click();
    await finished(popup);
    return [held(el), status(popup)];
  }
  const unsure = page.getElementById("unsure");
  check("entry goes into an unmatched field", await clickInto(unsure, "Phone"), ["555-010-1234", "Put in Phone."]);
  const phoneKeywords = () => store.entries.find((e) => e.label === "Phone").keywords;
  const learned = popup.getElementById("learned");
  check("the pick is remembered", [phoneKeywords().endsWith(', "City State"'), learned.hidden], [true, false]);
  popup.getElementById("forget").click();
  await wait();
  check("Undo forgets it", [phoneKeywords().includes('"City State"'), learned.hidden], [false, true]);
  unsure.setSelectionRange(3, 3);
  check("entry goes in at the cursor and removes nothing", await clickInto(unsure, "First name"), ["555Ada-010-1234", "Put in First name."]);
  check("adding to existing text teaches nothing", [JSON.stringify(store.entries).includes("City State"), learned.hidden], [false, true]);
  privateTab = true;
  unsure.value = "";
  await clickInto(unsure, "Phone");
  store.missed = [];
  popup.getElementById("fill").click();
  await finished(popup);
  check("nothing is remembered from a private window", [JSON.stringify(store.entries).includes("City State"), missed()], [false, []]);
  privateTab = false;
  check("password refused", await clickInto(page.getElementById("password"), "Email"), ["", "Fill Anything never fills that kind of field."]);
  const chosen = page.querySelector('select[data-expect="mx"]');
  check("dropdown on its starting choice can be changed", await clickInto(chosen, "Country"), ["us", "Put in Country."]);
  chosen.selectedIndex = 1;
  check("dropdown you chose is left alone", (await clickInto(chosen, "Country"))[1], "That field already has something in it.");
  check("value with no matching choice", (await clickInto(page.querySelector('select[data-expect="WA"]'), "Email"))[1], "That field already has something in it.");
  const lists = page.querySelectorAll(".list");
  const listInput = (i) => lists[i].querySelector("input");
  await clickInto(listInput(0), "City");
  check("a list that already has a choice is left alone", [held(lists[0]), status(popup)], ["United States+1", "That field already has something in it."]);
  await clickInto(listInput(4), "City");
  check("a value the list does not offer stays typed for you to pick", [held(lists[4]), status(popup)], ["Seattle", "Typed it in. Pick a choice from the list."]);
  const inner = page.getElementById("inner");
  inner.dispatchEvent(new MouseEvent("mouseover", { bubbles: true }));
  const innerInput = inner.contentDocument.querySelector("input");
  innerInput.value = "";
  check("entry goes into an embedded form", await clickInto(innerInput, "City"), ["Seattle", "Put in City."]);
  // Settings: questions that could not be filled.
  store.missed = [{ question: "Middle name", count: 3 }, { question: "Favorite color", count: 1 }, { question: "Email", count: 9 }];
  options = await open("options", "options.html");
  const asked = () => [...options.querySelectorAll(".missed")].map((el) => el.querySelector(".question").textContent);
  check("settings lists missed questions no entry covers", asked(), ["Middle name", "Favorite color"]);
  const [middle, color] = options.querySelectorAll(".missed");
  middle.querySelector("input").value = "King";
  middle.querySelector(".answer").click();
  await wait();
  check("an answer becomes an entry", [store.entries.at(-1), asked()], [{ label: '"Middle name"', value: "King", keywords: "" }, ["Favorite color"]]);
  options.getElementById("add").click();
  frame("options").contentWindow.dispatchEvent(new Event("focus"));
  await wait();
  check("a new row not filled in yet survives coming back to the page", options.querySelectorAll(".entry").length, store.entries.length + 1);
  options.querySelector(".entry:last-child button").click();
  await wait();
  color.querySelector(".ignore").click();
  await wait();
  check("an ignored question is hidden for good", [asked(), store.missed.find((m) => m.question === "Favorite color").ignored, options.getElementById("missed").hidden], [[], true, true]);
  store.entries[0].value = "Grace";
  frame("options").contentWindow.dispatchEvent(new Event("focus"));
  await wait();
  check("settings picks up what the popup learned", options.querySelector(".entry").children[1].value, "Grace");

  popup.getElementById("edit").click();
  await wait();
  check("Edit entries opens settings", optionsOpened, 1);
  check("still nothing submitted or clicked", [page.getElementById("submits").textContent, page.getElementById("clicks").textContent], ["0", "0"]);
}

window.addEventListener("load", () => run()
  .catch((error) => check(`stopped: ${error.stack}`, 0, 1))
  .then(() => {
    const failed = results.filter((r) => !r.ok);
    window.report = { total: results.length, failed, fillStatus: window.fillStatus };
    document.getElementById("verdict").textContent = failed.length ? `${failed.length} of ${results.length} failed` : `All ${results.length} passed`;
    document.getElementById("results").replaceChildren(...failed.map((f) => {
      const li = document.createElement("li");
      li.className = "bad";
      li.textContent = `${f.name}: got ${JSON.stringify(f.actual)}, wanted ${JSON.stringify(f.expected)}`;
      return li;
    }));
  }));
