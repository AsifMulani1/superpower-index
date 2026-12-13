/* Campaign layer for the permanent Superpower Index page.
   A campaign link adds ?campaign=<key> (plus its usual utm_* tags). The page then shows
   that campaign's ribbon and passes every tag on to the quiz, so attribution survives.
   The indexed page content never changes per campaign: Google always sees one page.
   To add a campaign, add a key here. Nothing else changes. */
window.SP_CAMPAIGNS = {
  cinema: { ribbon: "Saw us at the movies? Your child's report is 4 taps away.", city: null },
  standee: { ribbon: "Hello from the lobby! Scan done. Now 4 quick taps.", city: null }
};

(() => {
  const params = new URLSearchParams(location.search);
  const KEEP = ["campaign", "city", "ch", "utm_source", "utm_medium", "utm_campaign", "utm_term", "utm_content", "gclid", "fbclid"];

  /* Pass the campaign and its tags on to every link into the quiz. */
  const carry = new URLSearchParams();
  KEEP.forEach(k => { const v = params.get(k); if (v) carry.set(k, v.slice(0, 200)); });
  const c = window.SP_CAMPAIGNS[params.get("campaign")];
  if (c && c.city && !carry.has("city")) carry.set("city", c.city);
  if (!carry.has("ch") && params.get("campaign")) carry.set("ch", params.get("campaign"));
  if (carry.toString()) {
    document.querySelectorAll("a[data-quiz]").forEach(a => {
      a.setAttribute("href", a.getAttribute("href").split("?")[0] + "?" + carry.toString());
    });
  }

  /* Show the campaign's ribbon, if it has one. */
  const ribbon = document.getElementById("ribbon");
  if (c && c.ribbon && ribbon) { ribbon.querySelector("span").textContent = c.ribbon; ribbon.hidden = false; }
})();
