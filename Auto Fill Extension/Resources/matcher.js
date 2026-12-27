// Decides which saved entry, if any, belongs in a field, and which fields are never filled.
// Works on plain descriptions of fields and never touches the page, so it can be tested alone.
//
// A field is { type, autocomplete, label, ariaLabel, placeholder, name, id, nearby, context, maxLength },
// all optional. "context" is the heading of the section the field sits in.
globalThis.FillMatcher ??= (() => {
  const words = (s) => new Set(s.split(/\s+/));

  // Words that add nothing: "Please enter your ... (required)".
  const FILLER = words(`
    your you my me our the a an of for in to is are what whats which do does and or as with on at here
    please enter type provide add select choose required optional confirm confirmation verify repeat again
    current primary main legal full personal home number no num address location residence residency live
    reside applicant candidate customer member guest user account contact billing shipping job application
    field fields input text value form profile url link e g eg ex example`);

  // The vocabulary of the starter entries. Keywords made only of these are everyday words that turn up
  // in unrelated questions, so they are held to stricter rules than keywords the user makes up.
  const COMMON = words(`
    first given forename fname last surname family lname name names email mail phone mobile cell cellphone tel
    telephone street 1 line mailing city town state province region zip code postal post postcode country
    linkedin linked website personal site web portfolio homepage company employer organization
    organisation title position role occupation`);

  // The field is about someone or something else.
  const OTHER = new RegExp("\\b(" + [
    "emergency", "references?", "referrer", "referred", "referral", "recruiters?", "managers?", "supervisors?",
    "spouse", "partner", "mothers?", "fathers?", "parents?", "guardian", "child", "pets?", "friends?",
    "school", "university", "college", "beneficiary", "previous", "former", "past", "prior",
    "extension", "ext", "user ?name", "(country|dial|dialing|dialling|area) code"
  ].join("|") + ")\\b");
  const OTHER_SECTION = new RegExp("^((your|professional|personal|additional|job) )*(" + [
    "references?", "referrals?", "emergency contacts?", "previous (employment|employers?|jobs?)",
    "education", "spouse", "next of kin", "beneficiar(y|ies)"
  ].join("|") + ")( (information|details))?( \\d+)?$");

  const NEVER = new RegExp([
    "pass ?(word|code|wd|phrase)", "\\bpwd", "\\bpin\\b",
    "\\b(credit|debit|payment|bank|atm) ?card", "\\bon (the |your )?card\\b",
    "\\bcard ?(number|num|no|holder|security|code|cvv|cvc|csc|exp|verification)",
    "\\bcc ?(number|num|no|name|type|exp|month|year|cvv|cvc|csc|code)\\b", "\\b(cvv|cvc|csc)",
    "^(card )?exp(iry|iration)?( date| month| year)*$", "^mm yy(yy)?$",
    "\\bssn", "social ?(security|insurance)", "\\bitin\\b", "\\btax(payer)? id",
    "\\b(verification|verify|authentication|authenticator|auth|security|confirmation|access|login|sms|activation|recovery|backup) ?(code|token)",
    "\\bone ?time ?(code|token)", "\\botp", "\\b(2fa|mfa|totp|captcha)\\b", "\\bdigit code\\b", "^digit \\d+"
  ].join("|"));
  const NEVER_AUTOCOMPLETE = /^(cc-.+|one-time-code|(current|new)-password)$/;

  const AUTOCOMPLETE = {
    "given-name": "first name", "family-name": "last name", name: "full name", email: "email",
    tel: "phone", "tel-national": "phone", "street-address": "street", "address-line1": "street",
    "address-level2": "city", "address-level1": "state", "postal-code": "zip", country: "country",
    "country-name": "country", url: "website", organization: "company", "organization-title": "job title"
  };
  const AUTOCOMPLETE_OTHER = /^(additional-name|honorific-.+|nickname|address-line[23]|address-level[34]|tel-.+|bday.*|sex|language|photo|impp|transaction-.+)$/;

  const STATES = `alabama al,alaska ak,arizona az,arkansas ar,california ca,colorado co,connecticut ct,delaware de,
    district of columbia dc,florida fl,georgia ga,hawaii hi,idaho id,illinois il,indiana in,iowa ia,kansas ks,
    kentucky ky,louisiana la,maine me,maryland md,massachusetts ma,michigan mi,minnesota mn,mississippi ms,
    missouri mo,montana mt,nebraska ne,nevada nv,new hampshire nh,new jersey nj,new mexico nm,new york ny,
    north carolina nc,north dakota nd,ohio oh,oklahoma ok,oregon or,pennsylvania pa,rhode island ri,
    south carolina sc,south dakota sd,tennessee tn,texas tx,utah ut,vermont vt,virginia va,washington wa,
    west virginia wv,wisconsin wi,wyoming wy`.split(",").map((s) => {
      const parts = s.trim().split(" ");
      const code = parts.pop();
      return [parts.join(" "), code];
    });
  const SAME = [...STATES,
    ["united states", "united states of america", "usa", "us", "u s", "u s a"],
    ["united kingdom", "uk", "great britain", "u k"]];

  // "job_application[firstName]" -> job application first name; "address1" -> address 1
  function tokens(text) {
    return (text || "")
      .replace(/['’]/g, "")
      .replace(/([a-z0-9])([A-Z])/g, "$1 $2")
      .replace(/([A-Z])([A-Z][a-z])/g, "$1 $2")
      .toLowerCase()
      .replace(/([a-z])(\d)/g, "$1 $2")
      .replace(/(\d)([a-z])/g, "$1 $2")
      .split(/[^\p{L}\p{N}]+/u)
      .filter(Boolean);
  }

  // Where a keyword sits in the text. Compared with spaces removed, so "zip code", "zipCode" and
  // "zipcode" are the same, but always on word edges, so "tel" is not found in "hotel".
  function findRuns(toks, keyword) {
    const runs = [];
    for (let start = 0; start < toks.length; start++) {
      let joined = "";
      for (let end = start; end < toks.length && joined.length < keyword.length; end++) {
        joined += toks[end];
        if (joined === keyword) runs.push({ start, end: end + 1, length: keyword.length });
      }
    }
    return runs;
  }

  // Wording in quotes has to be the whole question, not just part of it. Learned wording is always
  // quoted, so "Years of experience" is never found inside "Years of experience with SQL".
  const QUOTED = /^\s*["\u201c\u201d].*["\u201c\u201d]\s*$/;
  const whole = (toks) => toks.filter((t) => t !== "required" && t !== "optional").join("");

  function keywordsOf(entry) {
    return [entry.label, ...(entry.keywords || "").split(",")]
      .map((phrase) => {
        const toks = tokens(phrase);
        const exact = QUOTED.test(phrase);
        return {
          exact,
          compact: exact ? whole(toks) : toks.join(""),
          common: toks.every((t) => COMMON.has(t) || FILLER.has(t)),
          oneWord: phrase.toLowerCase().split(/[^\p{L}\p{N}]+/u).filter((w) => w.length > 1).length <= 1
        };
      })
      .filter((k) => k.compact);
  }

  const overlap = (a, b) => a.start < b.end && b.start < a.end;

  // undefined: this text says nothing. null: it is ambiguous. Otherwise the winning entry.
  function matchText(text, entries, aboutSomeoneElse) {
    const toks = tokens(text);
    const runsOf = (k) => {
      if (!k.exact) return findRuns(toks, k.compact);
      return whole(toks) === k.compact ? [{ start: 0, end: toks.length, length: k.compact.length }] : [];
    };
    const strong = [];
    const weak = [];
    for (const entry of entries) {
      const found = keywordsOf(entry).flatMap((k) => runsOf(k).map((run) => ({ ...run, ...k, entry })));
      const extraWords = toks.some((t, i) => !FILLER.has(t) && !found.some((r) => r.start <= i && i < r.end));
      for (const run of found) {
        if (run.common && (aboutSomeoneElse || (run.oneWord && !run.exact && extraWords))) weak.push(run);
        else strong.push(run);
      }
    }
    if (!strong.length) return undefined;
    const best = strong.reduce((a, b) => (b.length > a.length ? b : a));
    const rivals = strong.concat(best.common ? weak : []).filter((r) => r.entry !== best.entry);
    if (rivals.some((r) => !overlap(r, best) || (r.length === best.length && strong.includes(r)))) return null;
    return best.entry;
  }

  function matchField(field, entries) {
    const usable = (entry) => (entry && (entry.value || "").trim() ? entry : null);

    const auto = (field.autocomplete || "").toLowerCase().trim().split(/\s+/).pop();
    if (Object.hasOwn(AUTOCOMPLETE, auto)) return usable(matchText(AUTOCOMPLETE[auto], entries, false));
    if (AUTOCOMPLETE_OTHER.test(auto)) return null;

    const own = [field.label, field.ariaLabel, field.placeholder];
    const levels = [...own, field.name, field.id];
    if (!own.some((t) => tokens(t).length)) levels.push(field.nearby);

    const aboutSomeoneElse = levels.some((t) => OTHER.test(tokens(t).join(" "))) ||
      OTHER_SECTION.test(tokens(field.context).join(" "));
    for (const text of levels) {
      const entry = matchText(text, entries, aboutSomeoneElse);
      if (entry !== undefined) return usable(entry);
    }
    return null;
  }

  function isForbidden(field) {
    if (field.type === "password" || field.type === "hidden") return true;
    if ((field.autocomplete || "").toLowerCase().split(/\s+/).some((t) => NEVER_AUTOCOMPLETE.test(t))) return true;
    const texts = [field.label, field.ariaLabel, field.placeholder, field.name, field.id, field.nearby]
      .flatMap((t) => [tokens(t).join(" "), (t || "").toLowerCase()]);
    if (texts.some((t) => NEVER.test(t))) return true;
    const main = tokens(field.label || field.ariaLabel || field.placeholder || field.name).join(" ");
    if (/^(enter )?(the |your )?code$/.test(main)) return true;
    // One-character boxes are how sites split up a verification code.
    return field.maxLength === 1 && !/\binitial\b/.test(main);
  }

  // --- Learning ---

  const LONGEST_QUESTION = 200;

  // The question as a person reads it, or "" if there is none worth keeping.
  function questionOf(field) {
    if (isForbidden(field)) return "";
    const text = [field.label, field.ariaLabel, field.placeholder, field.nearby].find((t) => tokens(t).length) || "";
    const question = text.replace(/["\u201c\u201d]/g, "").replace(/\((required|optional)\)/gi, "")
      .replace(/\s+/g, " ").replace(/^[\s*]+|[\s*:]+$/g, "");
    return question.length <= LONGEST_QUESTION ? question : "";
  }

  // An entry left blank on purpose still covers its question.
  const covered = (field, entries) =>
    matchField(field, entries.map((e) => ({ ...e, value: (e.value || "").trim() || "blank" })));

  // The question, if no entry covers it and answering it would fill this field next time.
  function missedQuestion(field, entries) {
    const question = questionOf(field);
    if (!question || covered(field, entries)) return "";
    const answer = { label: `"${question}"`, value: "x" };
    return matchField(field, [...entries, answer]) === answer ? question : "";
  }

  // The entries with this field's wording added to the picked one, or null if there is nothing to
  // learn. Wording learned earlier for another entry moves, so a later pick corrects a wrong one.
  function learn(field, picked, entries) {
    const question = questionOf(field);
    if (!question) return null;
    const wording = `"${question.replace(/\s*,\s*/g, " ")}"`;
    const without = (keywords) => (keywords || "").split(",").filter((k) => k.trim().toLowerCase() !== wording.toLowerCase()).join(",");
    const others = entries.map((e) => (e === picked ? e : { ...e, keywords: without(e.keywords) }));
    if (covered(field, others)) return null;
    const taught = { ...picked, keywords: [picked.keywords, wording].filter(Boolean).join(", ") };
    const all = others.map((e) => (e === picked ? taught : e));
    return matchField(field, all) === taught ? all : null;
  }

  // Index of the option that means the same as the value, or -1.
  function matchOption(value, options) {
    const wanted = tokens(value).join(" ");
    if (!wanted) return -1;
    const forms = SAME.find((group) => group.includes(wanted)) || [wanted];
    // Country lists often carry a dialling code: "United States +1".
    const texts = options.map((o) => tokens(o.text.replace(/\(?\+\d[\d\s-]*\)?\s*$/, "")).join(" "));
    const exact = texts.findIndex((t) => forms.includes(t));
    if (exact >= 0) return exact;
    const byValue = options.findIndex((o) => !/^\d*$/.test(o.value) && forms.includes(tokens(o.value).join(" ")));
    if (byValue >= 0) return byValue;
    const starts = texts.flatMap((t, i) => (forms.some((f) => t.startsWith(f + " ")) ? [i] : []));
    return starts.length === 1 ? starts[0] : -1;
  }

  const isYes = (value) => /^\s*(yes|true)\s*$/i.test(value || "");

  return { matchField, isForbidden, matchOption, isYes, missedQuestion, learn };
})();

if (typeof module !== "undefined") module.exports = globalThis.FillMatcher;
