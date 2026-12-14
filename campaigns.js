/* Campaign layer for the permanent Superpower page.
   A campaign link adds ?campaign=<key> (plus its usual utm_* tags). The page passes every tag on
   to the quiz, so attribution survives, and shows that campaign's ribbon. Campaigns and their
   ribbons are edited in the CRM (GEMS Superpower Settings > Campaigns) and arrive with the
   published quiz. The indexed page content never changes per campaign: Google sees one page. */
(() => {
  const params = new URLSearchParams(location.search);
  const KEEP = ["campaign", "city", "ch", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];
  const key = params.get("campaign");

  /* Pass the campaign and its tags on to every link into the quiz. */
  const carry = new URLSearchParams();
  KEEP.forEach(k => { const v = params.get(k); if (v) carry.set(k, v.slice(0, 200)); });
  if (!carry.has("ch") && key) carry.set("ch", key);
  if (carry.toString()) {
    document.querySelectorAll("a[data-quiz]").forEach(a => {
      a.setAttribute("href", a.getAttribute("href").split("?")[0] + "?" + carry.toString());
    });
  }
  if (!key || document.documentElement.dataset.launch === "soon") return;

  /* Show the campaign's ribbon, if the published quiz gives it one. */
  const host = location.hostname;
  const live = host === "gemseducationindia.com" || host === "www.gemseducationindia.com";
  fetch(live ? "/superpower-profile/api/content" : "quiz/preview-content.json")
    .then(r => (r.ok ? r.json() : null))
    .then(data => {
      const campaign = data && data.quiz && data.quiz.campaigns[key];
      const ribbon = document.getElementById("ribbon");
      if (!campaign || !campaign.ribbon || !ribbon) return;
      ribbon.querySelector("span").textContent = campaign.ribbon;
      ribbon.hidden = false;
    })
    .catch(() => {});
})();
