const test = require("node:test");
const assert = require("node:assert/strict");
const { DEFAULT_ENTRIES, mergeMissed } = require("../Auto Fill Extension/Resources/defaults.js");
const { matchField, isForbidden, matchOption, isYes, missedQuestion, learn } = require("../Auto Fill Extension/Resources/matcher.js");

// Every starter entry filled in, so a wrong match shows up as a wrong label.
const entries = DEFAULT_ENTRIES.map((e) => ({ ...e, value: `value of ${e.label}` }));
const match = (field, list = entries) => matchField(field, list)?.label ?? null;

function expectLabels(cases) {
  for (const [text, expected] of cases) {
    assert.equal(match({ label: text }), expected, `label "${text}"`);
  }
}

test("plain labels find their entry", () => {
  expectLabels([
    ["First name", "First name"],
    ["Legal First Name *", "First name"],
    ["Last Name / Surname", "Last name"],
    ["Name", "Full name"],
    ["Your full name", "Full name"],
    ["First and last name", "Full name"],
    ["E-mail address (required)", "Email"],
    ["Confirm email", "Email"],
    ["Phone (mobile)", "Phone"],
    ["What is your phone number?", "Phone"],
    ["Street Address", "Street"],
    ["Address line 1", "Street"],
    ["Location (City)", "City"],
    ["Current location", "City"],
    ["What city do you live in?", "City"],
    ["State / Province", "State"],
    ["Zip / Postal Code", "ZIP"],
    ["Country/Region", "Country"],
    ["LinkedIn Profile URL", "LinkedIn"],
    ["LINKEDIN", "LinkedIn"],
    ["Personal website", "Website"],
    ["Current employer", "Current company"],
    ["Current job title", "Job title"]
  ]);
});

test("the more specific keyword wins", () => {
  assert.equal(match({ label: "Company name" }), "Current company");
  assert.equal(match({ label: "Email address" }), "Email");
  assert.equal(match({ label: "First name" }), "First name");
});

test("anything unsure stays blank", () => {
  for (const text of [
    "City, State", "First name last name", "LinkedIn or website", "Email or phone number",
    "Middle name", "Preferred name", "School name", "Username", "User name", "Title",
    "Address line 2", "Address 2", "Apartment", "Company website", "Company size",
    "Country code", "Phone number country code", "Phone extension", "Work phone",
    "Emergency contact phone number", "Reference email address", "Manager's name",
    "Previous employer", "City of birth", "Preferred work location", "Country of citizenship",
    "How did you hear about our website?", "Please state your reason for applying",
    "Do you have a LinkedIn account?", "Search", "Hotel", "Message", ""
  ]) {
    assert.equal(match({ label: text }), null, `label "${text}"`);
  }
});

test("code-style names and ids are understood", () => {
  for (const [name, expected] of [
    ["firstName", "First name"], ["first_name", "First name"], ["firstname", "First name"],
    ["job_application[last_name]", "Last name"], ["candidate[email]", "Email"],
    ["zipCode", "ZIP"], ["linkedInUrl", "LinkedIn"], ["address1", "Street"],
    ["address2", null], ["question_8812", null], ["className", null]
  ]) {
    assert.equal(match({ name }), expected, `name "${name}"`);
    assert.equal(match({ id: name }), expected, `id "${name}"`);
  }
});

test("evidence is used strongest first", () => {
  const order = ["label", "ariaLabel", "placeholder", "name", "id"];
  const texts = ["First name", "Email", "City", "Phone", "Country"];
  for (let i = 0; i < order.length; i++) {
    const field = Object.fromEntries(order.slice(i).map((key, j) => [key, texts[i + j]]));
    assert.equal(match(field), texts[i], `${order[i]} should win`);
  }
  assert.equal(match({ autocomplete: "email", label: "First name" }), "Email");
});

test("autocomplete values", () => {
  for (const [autocomplete, expected] of [
    ["given-name", "First name"], ["family-name", "Last name"], ["name", "Full name"],
    ["section-a shipping street-address", "Street"], ["address-line1", "Street"],
    ["address-level2", "City"], ["address-level1", "State"], ["postal-code", "ZIP"],
    ["country", "Country"], ["country-name", "Country"], ["home tel", "Phone"],
    ["tel-national", "Phone"], ["url", "Website"], ["organization", "Current company"],
    ["organization-title", "Job title"]
  ]) {
    assert.equal(match({ autocomplete }), expected, autocomplete);
  }
});

test("autocomplete that names something else blocks weaker evidence", () => {
  assert.equal(match({ autocomplete: "address-line2", label: "Address" }), null);
  assert.equal(match({ autocomplete: "bday", label: "Name" }), null);
});

test("autocomplete that says nothing useful falls through", () => {
  for (const autocomplete of ["off", "on", "", "nope", "username"]) {
    assert.equal(match({ autocomplete, label: "Email" }), "Email", autocomplete);
  }
});

test("nearby text only counts when the field has no text of its own", () => {
  assert.equal(match({ nearby: "City" }), "City");
  assert.equal(match({ label: "Apartment", nearby: "Address" }), null);
});

test("a section about someone else blocks a match", () => {
  assert.equal(match({ label: "Phone", context: "Emergency contact" }), null);
  assert.equal(match({ label: "Name", context: "Professional references" }), null);
  assert.equal(match({ label: "Name", context: "Reference Librarian application" }), "Full name");
});

test("a blank entry wins its own field instead of letting another entry in", () => {
  const list = entries.map((e) => (e.label === "First name" ? { ...e, value: " " } : e));
  assert.equal(match({ label: "First name" }, list), null);
});

test("two entries with the same keyword tie, so the field stays blank", () => {
  const list = [...entries, { label: "Second phone", keywords: "phone", value: "x" }];
  assert.equal(match({ label: "Phone" }, list), null);
});

test("the user's own keywords match inside long questions", () => {
  const list = [...entries,
    { label: "Work authorization", keywords: "authorized to work", value: "Yes" },
    { label: "Visa", keywords: "sponsorship", value: "No" },
    { label: "Emergency phone", keywords: "emergency contact phone", value: "555" }];
  assert.equal(match({ label: "Are you legally authorized to work in the country where this job is?" }, list), "Work authorization");
  assert.equal(match({ label: "Will you require visa sponsorship now or in the future?" }, list), "Visa");
  assert.equal(match({ label: "Emergency contact phone" }, list), "Emergency phone");
});

test("never-fill fields are recognised", () => {
  for (const field of [
    { type: "password" }, { type: "hidden" }, { autocomplete: "current-password" },
    { autocomplete: "one-time-code" }, { autocomplete: "billing cc-number" }, { autocomplete: "cc-csc" },
    { label: "Password" }, { name: "userPassword" }, { id: "passwd1" }, { label: "PIN" },
    { label: "Card number" }, { name: "cardNumber" }, { name: "cardnumber" }, { placeholder: "CVV" },
    { name: "cvc" }, { label: "Credit card" }, { label: "Security code" }, { label: "Name on card" },
    { label: "Expiration date" }, { placeholder: "MM / YY" }, { name: "cc_exp_month" },
    { label: "Social Security Number" }, { name: "ssn" }, { name: "applicantSSN" }, { label: "SSN (last 4)" },
    { label: "Verification code" }, { label: "Enter the 6-digit code" }, { name: "otp" }, { name: "otpCode" },
    { ariaLabel: "Digit 1" }, { label: "One-time passcode" }, { label: "Authentication code" }, { label: "Code" },
    { nearby: "Social security number" }, { label: "Number", nearby: "", name: "x", maxLength: 1 }
  ]) {
    assert.equal(isForbidden(field), true, JSON.stringify(field));
  }
});

test("ordinary fields are not mistaken for never-fill ones", () => {
  for (const field of [
    { label: "First name" }, { name: "className" }, { label: "ZIP code" }, { label: "Postal code" },
    { label: "Promo code" }, { label: "Shipping address" }, { label: "Opinion" }, { label: "Business card title" },
    { name: "accountName" }, { label: "Phone", maxLength: 10 }, { label: "Visa expiration date" }
  ]) {
    assert.equal(isForbidden(field), false, JSON.stringify(field));
  }
});

test("dropdown options", () => {
  const pick = (value, texts) => matchOption(value, texts.map((t) => (Array.isArray(t) ? { text: t[0], value: t[1] } : { text: t, value: t })));
  assert.equal(pick("California", ["Select...", "CA", "WA"]), 1);
  assert.equal(pick("wa", ["California", "Washington"]), 1);
  assert.equal(pick("Washington", [["WA - Washington", "1"], ["DC - Washington DC", "2"]]), 0);
  assert.equal(pick("United States", ["Canada", "United States Minor Outlying Islands", "United States of America"]), 2);
  assert.equal(pick("USA", [["United States (+1)", "1"], ["Uganda", "2"]]), 0);
  assert.equal(pick("Male", ["Female", "Male"]), 1);
  assert.equal(pick("Yes", ["No", "Yes, I am authorized"]), 1);
  assert.equal(pick("Yes", ["Yes, now", "Yes, later"]), -1);
  assert.equal(pick("Canada", [["Kanada", "canada"], ["USA", "usa"]]), 0);
  assert.equal(pick("USA", ["United States Minor Outlying Islands+1", "United States+1", "Uruguay+598"]), 1);
  assert.equal(pick("Mars", ["Canada", "USA"]), -1);
});

test("yes values", () => {
  for (const v of ["yes", "Yes ", "TRUE"]) assert.equal(isYes(v), true, v);
  for (const v of ["no", "", "555", "yes please"]) assert.equal(isYes(v), false, v);
});

test("wording in quotes matches only that whole question", () => {
  const list = [...entries, { label: "Tenure", keywords: '"Years of experience"', value: "7" }];
  assert.equal(match({ label: "Years of experience" }, list), "Tenure");
  assert.equal(match({ label: "Years of experience * (required)" }, list), "Tenure");
  assert.equal(match({ label: "Years of experience with SQL" }, list), null);
  assert.equal(match({ label: "Total years of experience" }, list), null);
  assert.equal(match({ label: "Phone type" }, [...entries, { label: "\u201cPhone type\u201d", keywords: "", value: "x" }]), "\u201cPhone type\u201d");
});

test("a question no entry covers is reported as missed", () => {
  assert.equal(missedQuestion({ label: "Middle  name * (required)" }, entries), "Middle name");
  assert.equal(missedQuestion({ nearby: "Favorite color" }, entries), "Favorite color");
  assert.equal(missedQuestion({ label: 'What does "agile" mean?' }, entries), "What does agile mean?");
});

test("questions that should not be reported", () => {
  const blank = DEFAULT_ENTRIES.map((e) => ({ ...e, value: "" }));
  assert.equal(missedQuestion({ label: "Website" }, blank), "", "a blank entry already covers it");
  assert.equal(missedQuestion({ label: "Password" }, entries), "", "never filled");
  assert.equal(missedQuestion({ label: "SSN" }, entries), "", "never filled");
  assert.equal(missedQuestion({ name: "question_8812" }, entries), "", "no wording a person can read");
  assert.equal(missedQuestion({ label: "x ".repeat(150) }, entries), "", "too long to be a question");
  assert.equal(missedQuestion({ autocomplete: "bday", label: "Birthday" }, entries), "", "answering would not help");
  assert.equal(missedQuestion({ label: "Phone", context: "Emergency contact" }, entries), "", "about someone else");
});

test("picking an entry teaches it the question", () => {
  const phone = entries.find((e) => e.label === "Phone");
  const field = { label: "Best way to reach you, daytime" };
  const taught = learn(field, phone, entries);
  assert.equal(match(field, taught), "Phone");
  assert.ok(taught.find((e) => e.label === "Phone").keywords.endsWith(', "Best way to reach you daytime"'));
  assert.equal(match({ label: "Best way to reach you daytime or evening" }, taught), null);
  assert.equal(match(field), null, "the list passed in is not changed");
});

test("a later pick moves the wording to the new entry", () => {
  const field = { label: "City, State" };
  const wrong = learn(field, entries.find((e) => e.label === "Phone"), entries);
  const right = learn(field, wrong.find((e) => e.label === "City"), wrong);
  assert.equal(match(field, right), "City");
  assert.equal(right.find((e) => e.label === "Phone").keywords, entries.find((e) => e.label === "Phone").keywords);
});

test("picks that teach nothing", () => {
  const email = entries.find((e) => e.label === "Email");
  for (const field of [{ label: "Email" }, { label: "First name" }, { label: "Password" }, { name: "q_12" },
    { label: "Email", context: "References" }]) {
    assert.equal(learn(field, email, entries), null, JSON.stringify(field));
  }
});

test("missed questions are counted, newest first, and capped", () => {
  const once = mergeMissed([], ["Middle name", "Favorite color"]);
  assert.deepEqual(once, [{ question: "Middle name", count: 1 }, { question: "Favorite color", count: 1 }]);
  const twice = mergeMissed(once, ["favorite color", "Favorite color"]);
  assert.deepEqual(twice, [{ question: "favorite color", count: 2 }, { question: "Middle name", count: 1 }]);
  assert.equal(mergeMissed([{ question: "A b", count: 1, ignored: true }], ["A b"])[0].ignored, true);
  const many = mergeMissed([{ question: "old", count: 1 }], Array.from({ length: 100 }, (_, i) => `q ${i}`));
  assert.equal(many.length, 100);
  assert.ok(!many.some((m) => m.question === "old"));
});
