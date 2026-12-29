const cfg = window.AUREUS_CONFIG;
const configured = !cfg.url.includes("YOUR-PROJECT");
const db = configured ? supabase.createClient(cfg.url, cfg.key) : null;
const $ = s => document.querySelector(s);
const app = $("#app");
const esc = v => String(v ?? "").replace(/[&<>"']/g, c => ({"&":"&amp;","<":"&lt;",">":"&gt;",'"':"&quot;","'":"&#39;"}[c]));
let user = null, profile = null, timer = null, exam = null;

const show = html => { app.innerHTML = html; };
const say = text => { const m = $("#msg"); if (m) m.textContent = text; };
const unwrap = ({ data, error }) => { if (error) throw error; return data; };
const options = (list, all) => (all ? `<option value="">${all}</option>` : "") + list.map(v => `<option>${esc(v)}</option>`).join("");
const unique = (rows, k) => [...new Set(rows.map(r => r[k]).filter(Boolean))].sort();

// Supabase returns at most 1000 rows per request, so read in pages.
async function fetchAll(build) {
  const all = [];
  for (let from = 0; ; from += 1000) {
    const page = unwrap(await build().range(from, from + 999));
    all.push(...page);
    if (page.length < 1000) return all;
  }
}

const views = {
  "": () => show(`
    <h1>Study smarter.<br><span class="msg">Pass with distinction.</span></h1>
    <p><span style="border:1px solid #e6b84a;color:#e6b84a;border-radius:99px;padding:3px 14px;font-size:14px">For OAU students</span></p>
    <p class="muted">Timed exam practice for OAU students in every department.</p>
    <a class="btn" href="#/signup">Get started</a><a class="btn ghost" href="#/signin">Sign in</a>
    <div class="grid">
      <div class="card"><h3>Timed CBT practice</h3><p>Sit your courses the way you will write them.</p></div>
      <div class="card"><h3>Instant results</h3><p>See your score and an explanation for each answer.</p></div>
      <div class="card"><h3>Track progress</h3><p>Your attempts follow you on any device.</p></div>
    </div>`),

  signup: () => authForm(true),
  signin: () => authForm(false),

  async dashboard() {
    const attempts = unwrap(await db.from("attempts").select("*").order("created_at", { ascending: false }).limit(1000));
    const answered = attempts.reduce((n, a) => n + a.total, 0);
    const average = attempts.length ? Math.round(attempts.reduce((n, a) => n + 100 * a.score / a.total, 0) / attempts.length) : 0;
    show(`<h2>Welcome, ${esc(profile.full_name || "Scholar")}</h2>
      <div class="grid">
        <div class="card stat"><b>${attempts.length}</b>Practice attempts</div>
        <div class="card stat"><b>${average}%</b>Average score</div>
        <div class="card stat"><b>${answered}</b>Questions answered</div>
      </div>
      <a class="btn" href="#/practice">Start practising</a>
      <div class="card"><h3>Recent attempts</h3>${attempts.length ? `<div class="scroll"><table>${attempts.slice(0, 10).map(a =>
        `<tr><td>${esc(a.course)}</td><td>${a.score}/${a.total}</td><td class="muted">${new Date(a.created_at).toLocaleDateString()}</td></tr>`).join("")}</table></div>`
        : "<p class='muted'>Nothing yet. Your first attempt will show here.</p>"}</div>`);
  },

  async practice() {
    const index = await fetchAll(() => db.from("questions").select("department,course,year,topic").order("id"));
    if (!index.length) return show("<h2>No questions yet</h2><p>Check back soon.</p>");
    show(`<h2>Set up your practice</h2><form class="card" id="f">
      <label>Department<select name="department">${options(unique(index, "department"))}</select></label>
      <label>Course<select name="course"></select></label>
      <label>Year<select name="year"></select></label>
      <label>Topic<select name="topic"></select></label>
      <label>Number of questions<input name="count" type="number" min="1" max="100" value="20" required></label>
      <label>Time (minutes)<input name="minutes" type="number" min="1" max="180" value="15" required></label>
      <button>Start examination</button><p class="msg" id="msg"></p></form>`);
    const f = $("#f");
    const inCourse = () => index.filter(r => r.department === f.department.value && r.course === f.course.value);
    const fillCourse = () => { f.year.innerHTML = options(unique(inCourse(), "year"), "All years"); f.topic.innerHTML = options(unique(inCourse(), "topic"), "All topics"); };
    const fillDept = () => { f.course.innerHTML = options(unique(index.filter(r => r.department === f.department.value), "course")); fillCourse(); };
    f.department.onchange = fillDept; f.course.onchange = fillCourse; fillDept();
    f.onsubmit = async e => {
      e.preventDefault();
      try {
        const v = Object.fromEntries(new FormData(f));
        const rows = await fetchAll(() => {
          let q = db.from("questions").select("*").eq("department", v.department).eq("course", v.course).order("id");
          if (v.year) q = q.eq("year", Number(v.year));
          if (v.topic) q = q.eq("topic", v.topic);
          return q;
        });
        if (!rows.length) return say("No questions match. Try a different year or topic.");
        for (let i = rows.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [rows[i], rows[j]] = [rows[j], rows[i]]; }
        const questions = rows.slice(0, Number(v.count));
        exam = { course: v.course, questions, answers: {}, at: 0, ends: Date.now() + v.minutes * 60000 };
        location.hash = "#/exam";
      } catch (err) { say(err.message); }
    };
  },

  exam() {
    if (!exam) return location.hash = "#/practice";
    const draw = () => {
      const q = exam.questions[exam.at], n = exam.questions.length;
      show(`<p class="timer" id="clock"></p>
        <p class="muted">${esc(exam.course)} · Question ${exam.at + 1} of ${n}</p>
        <div class="card"><p class="q">${esc(q.question)}</p>${["A","B","C","D"].map(k =>
          `<label class="opt"><input type="radio" name="o" value="${k}" ${exam.answers[q.id] === k ? "checked" : ""}><span><b>${k}.</b> ${esc(q[k.toLowerCase()])}</span></label>`).join("")}</div>
        <button class="ghost" id="prev" ${exam.at ? "" : "disabled"}>Previous</button>
        <button class="ghost" id="next" ${exam.at < n - 1 ? "" : "disabled"}>Next</button>
        <button id="submit">Submit</button>`);
      app.querySelectorAll("[name=o]").forEach(r => r.onchange = () => exam.answers[q.id] = r.value);
      $("#prev").onclick = () => { exam.at--; draw(); };
      $("#next").onclick = () => { exam.at++; draw(); };
      $("#submit").onclick = () => { if (confirm("Submit your answers?")) finish(); };
      tick();
    };
    const tick = () => {
      const left = Math.max(0, Math.round((exam.ends - Date.now()) / 1000));
      const c = $("#clock"); if (c) c.textContent = `${Math.floor(left / 60)}:${String(left % 60).padStart(2, "0")}`;
      if (!left) finish();
    };
    clearInterval(timer); timer = setInterval(tick, 1000); draw();
  },

  async admin() {
    if (!profile.is_admin) return show("<h2>Admins only</h2>");
    const total = await db.from("questions").select("id", { count: "exact", head: true });
    const latest = unwrap(await db.from("questions").select("id,department,course,year,question,tier").order("id", { ascending: false }).limit(25));
    const field = (name, label, extra = "required") => `<label>${label}<input name="${name}" ${extra}></label>`;
    show(`<h2>Admin workspace</h2>
      <div class="card"><h3>Bulk upload</h3>
        <p class="muted">Word (.docx), PDF, text or CSV. Fields: Department, Course (or Subject), Year, Topic, Question, A, B, C, D, Correct, Explanation, Tier. Separate questions with ---</p>
        ${field("dept", "Department to use when a question has none", 'id="dept" placeholder="e.g. General"')}
        <input type="file" id="file" accept=".docx,.txt,.csv,.pdf"><div id="preview"></div></div>
      <form class="card" id="one"><h3>Add one question</h3>
        ${field("department", "Department")}${field("course", "Course (e.g. GST 101)")}${field("year", "Year", 'type="number"')}${field("topic", "Topic", "")}
        <label>Question<textarea name="question" required></textarea></label>
        ${field("a", "A")}${field("b", "B")}${field("c", "C")}${field("d", "D")}
        <label>Correct answer<select name="correct">${options(["A","B","C","D"])}</select></label>
        <label>Explanation<textarea name="explanation"></textarea></label>
        <label>Tier<select name="tier">${options(["Free","Premium"])}</select></label>
        <button>Save question</button></form>
      <p class="msg" id="msg"></p>
      <div class="card"><h3>Question bank (${total.count ?? 0})</h3><div class="scroll"><table>${latest.map(q =>
        `<tr><td>${esc(q.course)} ${esc(q.year)}</td><td>${esc(q.question.slice(0, 80))}</td><td>${esc(q.tier)}</td><td><button class="ghost" data-del="${q.id}">Delete</button></td></tr>`).join("")}</table></div></div>`);

    const save = async rows => {
      try {
        // One request, so either every question is saved or none is.
        unwrap(await db.from("questions").insert(rows));
        await views.admin(); say(`Saved ${rows.length} question(s).`);
      } catch (err) { say(err.message); }
    };
    $("#one").onsubmit = e => {
      e.preventDefault();
      const { good, errors } = AureusParser.check([Object.fromEntries(new FormData(e.target))]);
      errors.length ? say(errors[0]) : save(good);
    };
    $("#file").onchange = async e => {
      const file = e.target.files[0]; if (!file) return;
      try {
        const name = file.name.toLowerCase();
        const text = name.endsWith(".docx")
          ? (await mammoth.extractRawText({ arrayBuffer: await file.arrayBuffer() })).value.replace(/\n\n/g, "\n")
          : name.endsWith(".pdf") ? await pdfText(file)
          : await file.text();
        const rows = name.endsWith(".csv") ? AureusParser.csv(text) : AureusParser.blocks(text);
        const { good, errors } = AureusParser.check(rows, $("#dept").value.trim());
        $("#preview").innerHTML = `<p>${good.length} ready, ${errors.length} with problems.</p>
          <p class="msg">${errors.slice(0, 20).map(esc).join("<br>")}</p>
          <button id="import" ${good.length ? "" : "disabled"}>Import ${good.length} question(s)</button>`;
        $("#import").onclick = ev => { ev.target.disabled = true; save(good); };
      } catch (err) { say("Could not read that file: " + err.message); }
    };
    app.querySelectorAll("[data-del]").forEach(b => b.onclick = async () => {
      if (!confirm("Delete this question?")) return;
      const { error } = await db.from("questions").delete().eq("id", b.dataset.del);
      error ? say(error.message) : views.admin();
    });
  }
};

// Loads the PDF reader only when a PDF is chosen.
async function pdfText(file) {
  const base = "https://cdnjs.cloudflare.com/ajax/libs/pdf.js/4.10.38/";
  const pdfjs = await import(base + "pdf.min.mjs");
  pdfjs.GlobalWorkerOptions.workerSrc = base + "pdf.worker.min.mjs";
  const pdf = await pdfjs.getDocument({ data: await file.arrayBuffer() }).promise;
  let text = "";
  for (let i = 1; i <= pdf.numPages; i++) {
    const { items } = await (await pdf.getPage(i)).getTextContent();
    text += items.map(t => t.str + (t.hasEOL ? "\n" : "")).join("") + "\n";
  }
  if (!text.trim()) throw new Error("this PDF has no selectable text (it may be a scan)");
  return text;
}

async function finish() {
  if (!exam) return;
  clearInterval(timer);
  const done = exam; exam = null;
  const score = done.questions.filter(q => done.answers[q.id] === q.correct).length;
  const total = done.questions.length;
  show(`<h2>Your score: <span class="msg">${Math.round(100 * score / total)}%</span></h2><p>${score} of ${total} correct</p>
    <p class="msg" id="msg"></p><a class="btn" href="#/dashboard">Back to dashboard</a><h3>Answer review</h3>
    ${done.questions.map((q, i) => {
      const mine = done.answers[q.id];
      return `<div class="card ${mine === q.correct ? "right" : "wrong"}"><p class="q">${i + 1}. ${esc(q.question)}</p>
        <p>Your answer: ${mine ? `${mine}. ${esc(q[mine.toLowerCase()])}` : "None"}<br>Correct: ${q.correct}. ${esc(q[q.correct.toLowerCase()])}</p>
        <p class="muted">${esc(q.explanation)}</p></div>`;
    }).join("")}`);
  const { error } = await db.from("attempts").insert({ user_id: user.id, course: done.course, score, total });
  if (error) say("Your result could not be saved: " + error.message);
}

function authForm(isNew) {
  show(`<h2>${isNew ? "Create your account" : "Sign in"}</h2><form class="card" id="f">
    ${isNew ? '<label>Full name<input name="name" required></label>' : ""}
    <label>Email<input name="email" type="email" required></label>
    <label>Password<input name="password" type="password" minlength="8" required></label>
    <button>${isNew ? "Create account" : "Sign in"}</button><p class="msg" id="msg"></p></form>
    <p>${isNew ? 'Have an account? <a href="#/signin">Sign in</a>' : 'New here? <a href="#/signup">Create an account</a>'}</p>`);
  $("#f").onsubmit = async e => {
    e.preventDefault();
    const v = Object.fromEntries(new FormData(e.target));
    const { data, error } = isNew
      ? await db.auth.signUp({ email: v.email, password: v.password, options: { data: { full_name: v.name } } })
      : await db.auth.signInWithPassword({ email: v.email, password: v.password });
    if (error) return say(error.message);
    if (!data.session) return say("Check your email to confirm your account, then sign in.");
    location.hash = "#/dashboard";
  };
}

async function render() {
  clearInterval(timer);
  if (!configured) return show("<h2>Almost there</h2><p>Add your Supabase details in <b>config.js</b>. See README.md.</p>");
  try {
    const session = (await db.auth.getSession()).data.session;
    user = session?.user ?? null;
    profile = user ? unwrap(await db.from("profiles").select("*").eq("id", user.id).single()) : null;
    let page = location.hash.replace("#/", "");
    if (!user && ["dashboard","practice","exam","admin"].includes(page)) page = "signin";
    if (user && ["","signin","signup"].includes(page)) page = "dashboard";
    $("#nav").innerHTML = user
      ? `<a href="#/dashboard">Dashboard</a><a href="#/practice">Practice</a>${profile.is_admin ? '<a href="#/admin">Admin</a>' : ""}<a href="#" id="out">Sign out</a>`
      : '<a href="#/signin">Sign in</a><a href="#/signup">Sign up</a>';
    if (user) $("#out").onclick = async e => { e.preventDefault(); exam = null; await db.auth.signOut(); location.hash = "#/"; render(); };
    await (views[page] || views[""])();
  } catch (err) { show(`<h2>Something went wrong</h2><p>${esc(err.message)}</p>`); }
}
window.addEventListener("hashchange", render);
render();
