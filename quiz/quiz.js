/* Superpower quiz: grade band, one tap per question, unlock, report.
   Every question, answer, power, school and word comes from the quiz GEMS last published in the
   CRM, read through the Worker at /superpower-profile/api/content. Nothing about the quiz is in
   this file. Submissions go to the Worker at /superpower-profile/api/submit, never to the CRM. */
(() => {
  const LIVE_HOST = "gemseducationindia.com";
  const API = "/superpower-profile/api/";
  const LIVE = isLive(location.hostname);
  const TRACKING = ["utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

  /* ---------- Scoring: pure, no DOM. Mirrors gems_crm/superpower/scoring.py ---------- */
  /* The power picked most wins. A tie is broken by the answer path, so every power comes out
     top about as often as any other; the streak is the next most picked, looking on from the
     winner in answer order. Same taps, same result, always. */
  function rank(powers, picks) {
    const order = [...new Set(powers)];
    const count = p => powers.filter(x => x === p).length;
    const most = Math.max(...order.map(count));
    const tied = order.filter(p => count(p) === most);
    const top = tied[picks.reduce((a, b) => a + b, 0) % tied.length];
    const rest = order.filter(p => p !== top);
    if (!rest.length) return [top, null];
    const runnerUp = Math.max(...rest.map(count));
    const start = order.indexOf(top);
    const onward = order.slice(start + 1).concat(order.slice(0, start));
    return [top, onward.find(p => count(p) === runnerUp)];
  }

  class Report {
    constructor(quiz, band, picks, campus) {
      this.quiz = quiz; this.band = band; this.picks = picks; this.campus = campus;
      this.set = quiz.bands[band].set;
      this.powers = quiz.sets[this.set].map((q, i) => q.options[picks[i]].power);
      [this.top, this.streak] = rank(this.powers, picks);
    }
    get power() { return this.quiz.powers[this.top]; }
    get text() { return this.power.texts[this.set]; }
    get streakLine() {
      if (!this.streak) return `A pure ${this.top}: every answer pointed the same way.`;
      return `with ${article(this.streak)} ${this.streak} streak: ${this.quiz.powers[this.streak].streak}.`;
    }
  }

  /* ---------- Where the visitor came from ---------- */
  class Visit {
    constructor(params, quiz) {
      this.params = params; this.quiz = quiz;
      const campaign = quiz.campaigns[params.get("campaign")] || {};
      const city = params.get("city") || campaign.city;
      this.city = quiz.cities.find(c => c.key === city) || null;
      this.channel = (params.get("ch") || params.get("utm_medium") || "web").slice(0, 40);
      this.live = LIVE;
    }
    tracking() {
      const t = {};
      TRACKING.forEach(k => { const v = this.params.get(k); if (v) t[k] = v.slice(0, 200); });
      return Object.assign(t, { landing_page: location.pathname + location.search, referrer: document.referrer.slice(0, 300) });
    }
    campusesFor(band) {
      const cities = this.city ? [this.city] : this.quiz.cities;
      return cities.flatMap(city => city.campuses.map(c => Object.assign({ city: city.name }, c)))
        .filter(c => band >= c.bands[0] && band <= c.bands[1]);
    }
  }

  /* ---------- Sending the lead ---------- */
  class Sender {
    constructor(visit) { this.visit = visit; }
    async send(lead, report, sid) {
      if (!this.visit.live) return { preview: true };
      const body = Object.assign({
        submission_id: sid,   // one per unlock, kept across retries, so a retry never files a second enquiry
        version: report.quiz.version, band: report.band, answers: report.picks,
        first_name: lead.name, mobile: lead.mobile, email: lead.email, campus: lead.campus,
        city: this.visit.city && this.visit.city.key, channel: this.visit.channel, consent: true
      }, this.visit.tracking());
      for (const wait of [0, 1500, 4000]) {
        if (wait) await new Promise(r => setTimeout(r, wait));
        try {
          const r = await fetch(API + "submit", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) });
          if (r.ok) return { ok: true };
          if (r.status < 500) return { ok: false, retry: false };
        } catch (e) { /* network: try again */ }
      }
      return { ok: false, retry: true };
    }
  }

  /* ---------- Screens ---------- */
  class Quiz {
    constructor(root, quiz, visit) {
      this.root = root; this.quiz = quiz; this.visit = visit; this.sender = new Sender(visit);
      this.band = null; this.picks = []; this.report = null;
    }
    start() { this.track("sp_start"); this.gradeScreen(); }

    get questions() { return this.quiz.sets[this.quiz.bands[this.band].set]; }
    get taps() { return 1 + (this.band === null ? Math.max(...Object.values(this.quiz.sets).map(s => s.length)) : this.questions.length); }

    paint(step, html) {
      const steps = this.taps + 1;
      this.root.innerHTML = `<div class="dots" aria-label="Step ${step} of ${steps}">${Array.from({ length: steps }, (_, i) => `<i class="${i < step ? "on" : ""}"></i>`).join("")}</div>${html}`;
      this.root.focus({ preventScroll: true });
      window.scrollTo({ top: 0 });
    }

    gradeScreen() {
      this.paint(1, `<p class="kicker">Tap 1 of ${this.taps}</p><h1>How old is your child?</h1>
        <div class="grades">${this.quiz.bands.map((b, i) => `<button type="button" class="tile grade" data-g="${i}">${esc(b.name)}</button>`).join("")}</div>`);
      this.on("[data-g]", b => { this.band = +b.dataset.g; this.picks = []; this.track("sp_grade", { grade: this.quiz.bands[this.band].name }); this.questionScreen(0); });
    }

    questionScreen(n) {
      const q = this.questions[n], last = n === this.questions.length - 1;
      this.paint(n + 2, `<p class="kicker">Tap ${n + 2} of ${this.taps} · ${esc(this.quiz.bands[this.band].name)}</p><h1>${esc(q.question)}</h1>
        <div class="options">${q.options.map((o, i) =>
          `<button type="button" class="tile opt" data-o="${i}"><span class="ic" aria-hidden="true">${o.picture ? `<img src="${esc(o.picture)}" alt="">` : String.fromCharCode(65 + i)}</span><span>${esc(o.label)}</span></button>`).join("")}</div>
        <button type="button" class="back" data-back>Back</button>`);
      this.on("[data-o]", b => {
        b.classList.add("picked");
        this.picks[n] = +b.dataset.o;
        this.track("sp_answer", { question: n + 1 });
        setTimeout(() => (last ? this.unlockScreen() : this.questionScreen(n + 1)), 180);
      });
      this.on("[data-back]", () => (n === 0 ? this.gradeScreen() : this.questionScreen(n - 1)));
    }

    unlockScreen(error) {
      const campuses = this.visit.campusesFor(this.band);
      const v = this.lead || {};
      this.paint(this.taps + 1, `<p class="kicker">Last step</p><h1>Your report is ready!</h1>
        <p class="sub">Where should we send it? You'll see it right here too.</p>
        <form id="unlock" novalidate>
          ${error ? `<p class="err" role="alert">${error}</p>` : ""}
          <label for="f-name">Your name</label><input id="f-name" name="name" autocomplete="name" required maxlength="60" value="${esc(v.name || "")}">
          <label for="f-mobile">Mobile (WhatsApp)</label>
          <div class="phone"><span>+91</span><input id="f-mobile" name="mobile" inputmode="numeric" autocomplete="tel-national" required maxlength="11" value="${esc(v.mobile || "")}"></div>
          <label for="f-email">Email</label><input id="f-email" name="email" type="email" autocomplete="email" required maxlength="80" value="${esc(v.email || "")}">
          ${this.campusField(campuses, v.campus)}
          <label class="tick"><input id="f-ok" type="checkbox" required ${v.ok ? "checked" : ""}><span>${esc(this.quiz.wording.consent)}</span></label>
          <button class="go" type="submit">Unlock my report</button>
        </form>
        <button type="button" class="back" data-back>Back</button>`);
      if (!error) this.track("sp_form_shown");
      this.on("[data-back]", () => this.questionScreen(this.questions.length - 1));
      this.root.querySelector("#unlock").addEventListener("submit", e => { e.preventDefault(); this.submit(campuses); });
    }

    campusField(campuses, chosen) {
      if (campuses.length === 1) return `<p class="campus-one">Nearest school: <b>${esc(campuses[0].name)}</b></p><input type="hidden" id="f-campus" value="${esc(campuses[0].id)}">`;
      if (!campuses.length) return `<p class="campus-one">We'll match you with the nearest GEMS school for ${esc(this.quiz.bands[this.band].name)}.</p><input type="hidden" id="f-campus" value="">`;
      return `<label for="f-campus">Nearest GEMS school</label><select id="f-campus" required><option value="">Choose a school</option>${
        campuses.map(c => `<option value="${esc(c.id)}" ${c.id === chosen ? "selected" : ""}>${esc(this.visit.city ? c.name : c.city + " · " + c.name)}</option>`).join("")}</select>`;
    }

    read() {
      const f = id => this.root.querySelector(id);
      return { name: f("#f-name").value.trim(), mobile: f("#f-mobile").value.replace(/\D/g, "").replace(/^0/, ""),
        email: f("#f-email").value.trim(), campus: f("#f-campus").value, ok: f("#f-ok").checked };
    }

    problem(lead, campuses) {
      if (lead.name.length < 2) return "Please add your name.";
      if (!/^[6-9]\d{9}$/.test(lead.mobile)) return "Please check the mobile number: 10 digits, starting with 6, 7, 8 or 9.";
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/.test(lead.email) || /\.\.|\.@|@\./.test(lead.email)) return "Please check the email address.";
      if (campuses.length > 1 && !lead.campus) return "Please choose your nearest GEMS school.";
      if (!lead.ok) return "Please tick the box so we can send your report.";
      return "";
    }

    async submit(campuses) {
      this.lead = this.read();
      const issue = this.problem(this.lead, campuses);
      if (issue) return this.unlockScreen(issue);
      const campus = campuses.find(c => c.id === this.lead.campus) || null;
      this.report = new Report(this.quiz, this.band, this.picks, campus);
      this.sid = submissionId();
      this.track("sp_unlock", { power: this.report.top });
      const sending = this.sender.send(this.lead, this.report, this.sid);
      await this.readingScreen();
      this.reportScreen(await sending);
    }

    readingScreen() {
      const r = this.report;
      this.paint(this.taps + 1, `<div class="reading"><div class="orb" style="--c:${esc(r.power.colour)}">${badge(r)}</div>
        <h1>Reading your answers…</h1><ul class="checks">
        <li>${esc(this.quiz.bands[r.band].name)} milestones</li><li>${r.picks.length} answers matched</li><li>${this.quiz.paths} answer paths checked</li>
        <li>${r.campus ? "Matching " + esc(r.campus.name) : "Matching your nearest school"}</li></ul></div>`);
      const steps = [...this.root.querySelectorAll(".checks li")];
      steps.forEach((li, i) => setTimeout(() => li.classList.add("done"), 450 + i * 600));
      return new Promise(res => setTimeout(res, 3000));
    }

    reportScreen(sent) {
      const r = this.report, w = this.quiz.wording, brand = r.campus ? r.campus.colour : this.quiz.colour;
      const share = w.share.replace("{power}", `${article(r.top)} ${r.top}`).replace("{link}", `https://${LIVE_HOST}/superpower-profile/`);
      this.paint(this.taps + 1, `<article class="report" style="--c:${esc(r.power.colour)};--brand:${esc(brand)}">
        <header><p class="kicker">${esc(this.quiz.bands[r.band].name)} · ${esc(this.quiz.profile_name)}</p>
          <div class="badge">${badge(r)}</div><h1>The ${esc(r.top)}</h1>${r.power.tagline ? `<p class="tagline">${esc(r.power.tagline)}</p>` : ""}<p>${esc(r.streakLine)}</p></header>
        <section><h2>At this age</h2><p>${esc(r.text.look)}</p></section>
        <section><h2>Try this week</h2><p>${esc(r.text.try)}</p></section>
        <section><h2>Where it grows at GEMS</h2><p>${esc(r.power.grows)}${r.campus ? `. Ask about it on a visit to ${esc(r.campus.name)}.` : "."}</p></section>
        <section class="invite"><h2>${esc(w.invite_heading)}</h2><p>${esc(w.invite)}</p></section>
        <p class="status" role="status">${this.status(sent)}</p>
        ${sent.ok || sent.preview ? "" : `<button type="button" class="go retry" data-retry>Try sending again</button>`}
        <a class="go share" href="https://wa.me/?text=${encodeURIComponent(share)}" target="_blank" rel="noopener">Share on WhatsApp</a>
        <button type="button" class="back" data-again>Try for another child</button>
        <p class="fine">${esc(w.fine_print)}</p>
      </article>`);
      this.track("sp_report", { power: r.top });
      this.on("[data-again]", () => { this.lead = Object.assign({}, this.lead); this.gradeScreen(); });
      this.on("[data-retry]", async b => {
        b.disabled = true; b.textContent = "Sending…";
        this.reportScreen(await this.sender.send(this.lead, this.report, this.sid));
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
  /* One test for "this is the real site", used both to read the live quiz and to send results. */
  function isLive(host) { return host === LIVE_HOST || host === "www." + LIVE_HOST; }
  function article(word) { return /^[AEIOU]/i.test(word) ? "an" : "a"; }
  function esc(s) { return String(s).replace(/[&<>"']/g, c => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c])); }
  function badge(r) {
    return `<span class="ic" aria-hidden="true">${r.power.icon ? `<img src="${esc(r.power.icon)}" alt="">` : esc(r.top.charAt(0))}</span>`;
  }

  /* The live quiz on the GEMS site; anywhere else, the preview copy beside this file. */
  async function load() {
    const r = await fetch(LIVE ? API + "content" : "preview-content.json", { cache: "no-cache" });
    if (!r.ok) throw new Error("content " + r.status);
    return r.json();
  }

  function closed(root) {
    root.innerHTML = `<h1>Back soon</h1><p class="sub">The quiz is taking a short break. Please scan again in a little while.</p>`;
  }

  window.SP_rank = rank;   // exposed for the parity test
  const root = document.getElementById("quiz");
  if (!root) return;
  load().then(data => {
    if (!data.enabled || !data.quiz) return closed(root);
    document.querySelectorAll("[data-profile-name]").forEach(el => { el.textContent = data.quiz.profile_name; });
    new Quiz(root, data.quiz, new Visit(new URLSearchParams(location.search), data.quiz)).start();
  }).catch(() => closed(root));
})();
