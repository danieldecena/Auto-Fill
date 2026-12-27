// The entries a fresh install starts with, and the one place entries are read and saved.
const DEFAULT_ENTRIES = [
  { label: "First name", keywords: "given name, forename, fname, first" },
  { label: "Last name", keywords: "surname, family name, lname, last" },
  { label: "Full name", keywords: "name, your name, legal name, first and last name, first last name, first last" },
  { label: "Email", keywords: "email address, mail" },
  { label: "Phone", keywords: "phone number, mobile, mobile number, mobile phone, cell, cell phone, tel, telephone, telephone number, contact number" },
  { label: "Street", keywords: "street address, address, address 1, address line 1, mailing address, home address" },
  { label: "City", keywords: "town, city name, town or city, location, current location" },
  { label: "State", keywords: "province, region, state or province" },
  { label: "ZIP", keywords: "zip code, postal, postal code, postcode, post code" },
  { label: "Country", keywords: "country name, country or region, country region" },
  { label: "LinkedIn", keywords: "linkedin url, linkedin profile" },
  { label: "Website", keywords: "website url, personal website, personal site, portfolio, portfolio url, homepage, web address" },
  { label: "Current company", keywords: "company, company name, employer, employer name, current employer, organization, organisation" },
  { label: "Job title", keywords: "current title, current job title, position title, current position, current role, occupation" }
].map((entry) => ({ ...entry, value: "" }));

async function loadEntries() {
  const { entries } = await browser.storage.local.get("entries");
  if (entries) return entries;
  await saveEntries(DEFAULT_ENTRIES);
  return DEFAULT_ENTRIES;
}

function saveEntries(entries) {
  return browser.storage.local.set({ entries });
}

// Questions Fill page could not answer: [{ question, count, ignored }]. Only the question is kept,
// never what was typed.
const MOST_MISSED = 100;

async function loadMissed() {
  return (await browser.storage.local.get("missed")).missed || [];
}

function saveMissed(missed) {
  return browser.storage.local.set({ missed });
}

const sameQuestion = (a, b) => a.toLowerCase() === b.toLowerCase();

function mergeMissed(missed, questions) {
  const asked = questions.filter((q, i) => questions.findIndex((other) => sameQuestion(q, other)) === i);
  const seen = asked.map((question) => {
    const old = missed.find((m) => sameQuestion(m.question, question));
    return { ...old, question, count: (old?.count || 0) + 1 };
  });
  const rest = missed.filter((m) => !asked.some((q) => sameQuestion(q, m.question)));
  return [...seen, ...rest].slice(0, MOST_MISSED);
}

if (typeof module !== "undefined") module.exports = { DEFAULT_ENTRIES, mergeMissed };
