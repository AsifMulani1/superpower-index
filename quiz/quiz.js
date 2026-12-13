/* Superpower Index quiz: grade, three taps, unlock, report.
   Content lives in content.js. Submissions go to the Worker at /superpower-index/api/submit,
   which forwards server to server into the GEMS CRM; no browser talks to the CRM. */
(() => {
  const C = window.SP_CONTENT;
  const CITIES = (window.SP_CAMPUSES || { cities: {} }).cities;
  const LIVE_HOST = "gemseducationindia.com";
  const API = "/superpower-index/api/submit";
  const TRACKING = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

  /* ---------- Scoring and report: pure, no DOM ---------- */
  class Report {
    constructor(grade, picks, campus) {
      this.grade = grade;
      this.picks = picks;               // option index per question
      this.campus = campus;
      this.age = C.age_of_grade[grade];
      this.powers = picks.map((p, i) => C.banks[this.age][i].options[p][1]);
      [this.top, this.streak] = Report.rank(this.powers, picks);
    }
    /* A power picked twice or three times wins. When all three differ, the answers take
       turns by answer path, so every power comes out top about equally often. The concept's
       "first answer weighs most" rule made Captain the top power in only 6% of paths,
       because Captain is never an option in question 1. Same taps, same report, always. */
    static rank(powers, picks) {
      const count = {};
      powers.forEach(p => { count[p] = (count[p] || 0) + 1; });
      const twice = Object.keys(count).find(p => count[p] > 1);
      if (twice) return [twice, count[twice] === 3 ? null : powers.find(p => p !== twice)];
      const turn = (picks[0] + picks[1] + picks[2]) % 3;
      return [powers[turn], powers[(turn + 1) % 3]];
    }
    get code() { return this.grade * 64 + this.picks[0] * 16 + this.picks[1] * 4 + this.picks[2] + 1; }
    get power() { return C.powers[this.top]; }
    get streakLine() {
      if (!this.streak) return `A pure ${this.power.name}: all three answers pointed the same way.`;
      const s = C.powers[this.streak];
      return `with ${article(s.name)} ${s.name} streak: ${s.streak}.`;
    }
  }

  /* ---------- Where the visitor came from ---------- */
  class Visit {
    constructor(params) {
      this.params = params;
      this.city = CITIES[params.get("city")] ? params.get("city") : null;
      this.channel = (params.get("ch") || params.get("utm_medium") || "web").slice(0, 40);
      this.live = location.hostname === LIVE_HOST || location.hostname === "www." + LIVE_HOST;
    }
    tracking() {
      const t = {};
      TRACKING.forEach(k => { const v = this.params.get(k); if (v) t[k] = v.slice(0, 200); });
      return Object.assign(t, { landing_page: location.pathname + location.search, referrer: document.referrer.slice(0, 300) });
    }
    campusesFor(grade) {
      const cities = this.city ? [this.city] : Object.keys(CITIES);
      return cities.flatMap(id => CITIES[id].campuses.map(c => Object.assign({ city: CITIES[id].name }, c)))
        .filter(c => grade >= c.bands[0] && grade <= c.bands[1]);
    }
  }

  /* ---------- Sending the lead ---------- */
  class Sender {
    constructor(visit) { this.visit = visit; }
    async send(lead, report, sid) {
      if (!this.visit.live) return { preview: true };
      const body = Object.assign({
        submission_id: sid,   // one per unlock, kept across retries, so a retry never files a second enquiry
        first_name: lead.name, mobile: lead.mobile, email: lead.email, campus: lead.campus,
        city: this.visit.city, channel: this.visit.channel, consent: true,
        grade_band: C.grades[report.grade], power: report.power.name,
        streak: report.streak ? C.powers[report.streak].name : "", report_code: report.code
      }, this.visit.tracking());
      for (const wait of [0, 1500, 4000]) {
        if (wait) await new Promise(r => setTimeout(r, wait));
        try {
          const r = await fetch(API, { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          if (r.ok) return { ok: true };
          if (r.status < 500) return { ok: false, retry: false };
        } catch (e) { /* network: try again */ }
      }
      return { ok: false, retry: true };
    }
  }

  /* ---------- Screens ---------- */
  class Quiz {
    constructor(root, visit) {
      this.root = root; this.visit = visit; this.sender = new Sender(visit);
      this.grade = null; this.picks = []; this.report = null;
    }
    start() { this.track("sp_start"); this.gradeScreen(); }

    paint(step, html) {
      this.root.innerHTML = `<div class="dots" aria-label="Step ${step} of 5">${[1, 2, 3, 4, 5].map(i => `<i class="${i <= step ? "on" : ""}"></i>`).join("")}</div>${html}`;
      this.root.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }

    gradeScreen() {
      this.paint(1, `<p class="kicker">Tap 1 of 4</p><h1>Your child is in…</h1>
        <div class="grades">${C.grades.map((g, i) => `<button type="button" class="tile grade" data-g="${i}">${g}</button>`).join("")}</div>`);
      this.on("[data-g]", b => { this.grade = +b.dataset.g; this.picks = []; this.track("sp_grade", { grade: C.grades[this.grade] }); this.questionScreen(0); });
    }

    questionScreen(n) {
      const q = C.banks[C.age_of_grade[this.grade]][n];
      this.paint(n + 2, `<p class="kicker">Tap ${n + 2} of 4 · ${C.grades[this.grade]}</p><h1>${q.q}</h1>
        <div class="options">${q.options.map(([label, p], i) =>
          `<button type="button" class="tile opt" data-o="${i}"><span class="ic" aria-hidden="true">${"ABCD"[i]}</span><span>${label}</span></button>`).join("")}</div>
        <button type="button" class="back" data-back>Back</button>`);
      this.on("[data-o]", b => {
        b.classList.add("picked");
        this.picks[n] = +b.dataset.o;
        this.track("sp_answer", { question: n + 1 });
        setTimeout(() => (n < 2 ? this.questionScreen(n + 1) : this.unlockScreen()), 180);
      });
      this.on("[data-back]", () => (n === 0 ? this.gradeScreen() : this.questionScreen(n - 1)));
    }

    unlockScreen(error) {
      const campuses = this.visit.campusesFor(this.grade);
      const v = this.lead || {};
      this.paint(5, `<p class="kicker">Last step</p><h1>Your report is ready!</h1>
        <p class="sub">Where should we send it? You'll see it right here too.</p>
        <form id="unlock" novalidate>
          ${error ? `<p class="err" role="alert">${error}</p>` : ""}
          <label for="f-name">Your name</label><input id="f-name" name="name" autocomplete="name" required maxlength="60" value="${esc(v.name || "")}">
          <label for="f-mobile">Mobile (WhatsApp)</label>
          <div class="phone"><span>+91</span><input id="f-mobile" name="mobile" inputmode="numeric" autocomplete="tel-national" required maxlength="11" value="${esc(v.mobile || "")}"></div>
          <label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="80" value="${esc(v.email || "")}">
          ${this.campusField(campuses, v.campus)}
          <label class="tick"><input id="f-ok" type="checkbox" required ${v.ok ? "checked" : ""}><span>Send me the report, and GEMS may contact me about admissions. No child's name or photo is asked for, and answers are never used for ad targeting.</span></label>
          <button class="go" type="submit">Unlock my report</button>
        </form>
        <button type="button" class="back" data-back>Back</button>`);
      if (!error) this.track("sp_form_shown");
      this.on("[data-back]", () => this.questionScreen(2));
      this.root.querySelector("#unlock").addEventListener("submit", e => { e.preventDefault(); this.submit(campuses); });
    }

    campusField(campuses, chosen) {
      if (campuses.length === 1) return `<p class="campus-one">Nearest school: <b>${campuses[0].name}</b></p><input type="hidden" id="f-campus" value="${campuses[0].id}">`;
      if (!campuses.length) return `<p class="campus-one">We'll match you with the nearest GEMS school for ${C.grades[this.grade]}.</p><input type="hidden" id="f-campus" value="">`;
      return `<label for="f-campus">Nearest GEMS school</label><select id="f-campus" required><option value="">Choose a school</option>${
        campuses.map(c => `<option value="${c.id}" ${c.id === chosen ? "selected" : ""}>${this.visit.city ? c.name : c.city + " · " + c.name}</option>`).join("")}</select>`;
    }

    read() {
      const f = id => this.root.querySelector(id);
      return { name: f("#f-name").value.trim(), mobile: f("#f-mobile").value.replace(/\D/g, "").replace(/^0/, ""),
        email: f("#f-email").value.trim(), campus: f("#f-campus").value, ok: f("#f-ok").checked };
    }

    problem(lead, campuses) {
      if (lead.name.length < 2) return "Please add your name.";
      if (!/^[6-9]\d{9}$/.test(lead.mobile)) return "Please check the mobile number: 10 digits, starting with 6, 7, 8 or 9.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lead.email)) return "Please check the email address.";
      if (campuses.length > 1 && !lead.campus) return "Please choose your nearest GEMS school.";
      if (!lead.ok) return "Please tick the box so we can send your report.";
      return "";
    }

    async submit(campuses) {
      this.lead = this.read();
      const issue = this.problem(this.lead, campuses);
      if (issue) return this.unlockScreen(issue);
      const campus = campuses.find(c => c.id === this.lead.campus) || null;
      this.report = new Report(this.grade, this.picks, campus);
      this.sid = submissionId();
      this.track("sp_unlock", { power: this.report.power.name });
      const sending = this.sender.send(this.lead, this.report, this.sid);
      await this.readingScreen();
      this.reportScreen(await sending);
    }

    readingScreen() {
      const r = this.report;
      this.paint(5, `<div class="reading"><div class="orb" style="--c:${r.power.color}">${icon(r.top)}</div>
        <h1>Reading your answers…</h1><ul class="checks">
        <li>${C.grades[r.grade]} milestones</li><li>3 answers matched</li><li>1 of 512 profiles</li>
        <li>${r.campus ? "Matching " + r.campus.name : "Matching your nearest school"}</li></ul></div>`);
      const steps = [...this.root.querySelectorAll(".checks li")];
      steps.forEach((li, i) => setTimeout(() => li.classList.add("done"), 450 + i * 600));
      return new Promise(res => setTimeout(res, 3000));
    }

    reportScreen(sent) {
      const r = this.report, p = r.power, brand = r.campus ? C.brands[r.campus.brand] : "#0B2457";
      const share = `My child is ${article(p.name)} ${p.name}! What's your child's superpower? Free 20-second test by GEMS: https://${LIVE_HOST}/superpower-index/`;
      this.paint(5, `<article class="report" style="--c:${p.color};--brand:${brand}">
        <header><p class="kicker">${C.grades[r.grade]} · Superpower Index</p>
          <div class="badge">${icon(r.top)}</div><h1>The ${p.name}</h1><p>${r.streakLine}</p></header>
        <section><h2>At this age</h2><p>${p.look[r.age]}</p></section>
        <section><h2>Try this week</h2><p>${p.tryit[r.age]}</p></section>
        <section><h2>Where it grows at GEMS</h2><p>${p.grows}${r.campus ? `. Ask about it on a visit to ${r.campus.name}.` : "."}</p></section>
        <section class="invite"><h2>Want the full picture?</h2><p>On a visit to a GEMS school, your child plays a short question game and you get a profile across all six powers.</p></section>
        <p class="status" role="status">${this.status(sent)}</p>
        ${sent.ok || sent.preview ? "" : `<button type="button" class="go retry" data-retry>Try sending again</button>`}
        <a class="go share" href="https://wa.me/?text=${encodeURIComponent(share)}" target="_blank" rel="noopener">Share on WhatsApp</a>
        <button type="button" class="back" data-again>Try for another child</button>
        <p class="fine">A snapshot of interests today, not a test of ability. Report ${r.code} of 512, signed off by the GEMS academic team.</p>
      </article>`);
      this.track("sp_report", { power: p.name, code: r.code });
      this.on("[data-again]", () => { this.lead = Object.assign({}, this.lead); this.gradeScreen(); });
      this.on("[data-retry]", async b => {
        b.disabled = true; b.textContent = "Sending…";
        const again = await this.sender.send(this.lead, this.report, this.sid);
        this.reportScreen(again);
      });
    }

    status(sent) {
      if (sent.preview) return "Preview: nothing was sent. On the live site this report goes to your WhatsApp and email as a PDF.";
      if (sent.ok) return "Sent! Your PDF report is on its way to WhatsApp and email.";
      return "We couldn't send your report just now, so GEMS hasn't received your details yet. Check your connection and try again. Your report stays on this page.";
    }

    on(sel, fn) { this.root.querySelectorAll(sel).forEach(el => el.addEventListener("click", () => fn(el))); }
    track(event, data) { (window.dataLayer = window.dataLayer || []).push(Object.assign({ event, sp_channel: this.visit.channel }, data)); }
  }

  /* ---------- Helpers ---------- */
  function submissionId() {
    if (window.crypto && crypto.randomUUID) return crypto.randomUUID();
    return Date.now().toString(36) + Math.random().toString(36).slice(2, 12);
  }
  function article(word) { return /^[AEIOU]/.test(word) ? "an" : "a"; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function icon(p) {
    const svg = {
      IN: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="5"><circle cx="24" cy="24" r="14" stroke-dasharray="5.5 5.5"/><circle cx="24" cy="24" r="6"/></svg>',
      EX: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4"><circle cx="24" cy="24" r="18"/><path d="M30 18l-4 10-8 2 4-10z" fill="currentColor"/></svg>',
      ST: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="M6 12c6-2 12-2 18 2v24c-6-4-12-4-18-2zM42 12c-6-2-12-2-18 2v24c6-4 12-4 18-2z"/></svg>',
      MA: '<svg viewBox="0 0 48 48" fill="currentColor"><circle cx="16" cy="34" r="7"/><rect x="20" y="8" width="4.5" height="27"/><path d="M24 8c8 2 12 6 12 13-3-4-7-5-12-5z"/></svg>',
      CA: '<svg viewBox="0 0 48 48" fill="none" stroke="currentColor" stroke-width="4" stroke-linejoin="round"><path d="M12 42V6"/><path d="M12 8h24l-6 8 6 8H12z" fill="currentColor"/></svg>',
      CH: '<svg viewBox="0 0 48 48" fill="currentColor"><path d="M28 4L10 27h12l-4 17 20-25H26z"/></svg>'
    };
    return `<span class="ic" aria-hidden="true">${svg[p]}</span>`;
  }

  window.SP_Report = Report;   // exposed for tests
  const root = document.getElementById("quiz");
  if (root) new Quiz(root, new Visit(new URLSearchParams(location.search))).start();
})();
