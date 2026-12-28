// Reads bulk uploads: labelled blocks (Word/text) or CSV.
(function (root) {
  const KEYS = { department:"department", course:"course", subject:"course", year:"year", topic:"topic", question:"question",
    a:"a", b:"b", c:"c", d:"d", correct:"correct", answer:"correct", explanation:"explanation", tier:"tier" };

  function blocks(text) {
    return text.replace(/\r/g, "").split(/^\s*-{3,}\s*$/m).filter(b => b.trim()).map(block => {
      const row = {}; let last = null;
      for (const line of block.split("\n")) {
        const m = line.match(/^\s*([A-Za-z]+)\s*:\s?(.*)$/);
        const key = m && KEYS[m[1].toLowerCase()];
        if (key && !(key in row)) { row[key] = m[2].trim(); last = key; }
        else if (last && line.trim()) row[last] += "\n" + line.trim();
      }
      return row;
    });
  }

  function csv(text) {
    const rows = [[]]; let cell = "", quoted = false;
    text = text.replace(/^\uFEFF/, "").replace(/\r\n?/g, "\n");
    for (let i = 0; i < text.length; i++) {
      const c = text[i];
      if (quoted) {
        if (c === '"' && text[i+1] === '"') { cell += '"'; i++; }
        else if (c === '"') quoted = false;
        else cell += c;
      } else if (c === '"' && !cell) quoted = true;
      else if (c === ",") { rows.at(-1).push(cell); cell = ""; }
      else if (c === "\n") { rows.at(-1).push(cell); cell = ""; rows.push([]); }
      else cell += c;
    }
    rows.at(-1).push(cell);
    const head = rows.shift().map(h => KEYS[h.trim().toLowerCase()]);
    return rows.filter(r => r.some(v => v.trim())).map(r =>
      Object.fromEntries(head.map((h, i) => [h, (r[i] || "").trim()]).filter(([h]) => h)));
  }

  // Returns {good:[...], errors:["Question 3: ..."]}
  function check(rows, defaultDepartment) {
    const good = [], errors = [];
    rows.forEach((r, i) => {
      const q = { ...r };
      q.department = q.department || defaultDepartment || "";
      q.year = q.year ? Number(q.year) : null;
      q.correct = (q.correct || "").toUpperCase();
      q.tier = (q.tier || "free").toLowerCase();
      q.topic = q.topic || "General";
      q.explanation = q.explanation || "";
      const missing = ["department","course","question","a","b","c","d"].filter(k => !q[k]);
      let problem = missing.length ? "missing " + missing.join(", ")
        : !["A","B","C","D"].includes(q.correct) ? "Correct must be A, B, C or D"
        : !["free","premium"].includes(q.tier) ? "Tier must be Free or Premium"
        : q.year !== null && !Number.isInteger(q.year) ? "Year must be a number" : "";
      problem ? errors.push(`Question ${i + 1}: ${problem}`) : good.push(q);
    });
    return { good, errors };
  }

  const api = { blocks, csv, check };
  if (typeof module !== "undefined") module.exports = api; else root.AureusParser = api;
})(this);
