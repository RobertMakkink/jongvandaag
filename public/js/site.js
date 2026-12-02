// Kleine extra's: zoeken met suggesties, "jouw plek", donker/licht, delen.
(function () {
  const $ = (s, el = document) => el.querySelector(s);
  const $$ = (s, el = document) => [...el.querySelectorAll(s)];
  const store = {
    get(k) { try { return localStorage.getItem(k); } catch (e) { return null; } },
    set(k, v) { try { localStorage.setItem(k, v); } catch (e) { /* privémodus */ } },
  };

  // Licht/donker
  const toggle = $("[data-theme-toggle]");
  if (toggle) toggle.addEventListener("click", () => {
    const root = document.documentElement;
    const dark = root.dataset.theme ? root.dataset.theme === "dark" : matchMedia("(prefers-color-scheme: dark)").matches;
    root.dataset.theme = dark ? "light" : "dark";
    store.set("jv-theme", root.dataset.theme);
  });

  // Zoekpaneel
  const panel = $("[data-searchpanel]");
  $$("[data-open-search]").forEach((opener) => opener.addEventListener("click", () => {
    if (!panel) return;
    panel.hidden = !panel.hidden;
    if (!panel.hidden) { window.scrollTo({ top: 0 }); $("input", panel).focus(); }
  }));

  // Rubriekenbalk: de actieve rubriek in beeld schuiven
  const bar = $("[data-catbar] .catbar-track");
  const on = bar && $(".cat-chip.on", bar);
  if (on) bar.scrollLeft = on.offsetLeft - bar.clientWidth / 2 + on.clientWidth / 2;

  // Plaatsen-suggesties
  let index = null;
  const loadIndex = () => index ? Promise.resolve(index) : fetch("/api/places.json").then((r) => r.json()).then((d) => (index = d));
  const norm = (s) => s.toLowerCase().normalize("NFKD").replace(/[̀-ͯ]/g, "").replace(/['’]/g, "");
  const TYPES = { p: "provincie", g: "gemeente", w: "woonplaats" };
  $$("[data-place-search]").forEach((input) => {
    const box = input.parentElement.querySelector("[data-suggest]");
    if (!box) return;
    let sel = -1;
    const render = (q) => {
      const k = norm(q.trim());
      if (k.length < 2 || !index) { box.hidden = true; return; }
      const hits = index.filter((r) => norm(r[0]).startsWith(k))
        .sort((a, b) => ("pgw".indexOf(a[2]) - "pgw".indexOf(b[2])) || a[0].length - b[0].length)
        .slice(0, 7);
      if (!hits.length) { box.hidden = true; return; }
      sel = -1;
      box.innerHTML = hits.map((r) => `<a href="/${r[1]}"><span>${r[0].replace(/[<>&]/g, "")}</span><small>${TYPES[r[2]]}${r[3] && r[2] !== "p" ? " · " + r[3].replace(/[<>&]/g, "") : ""}</small></a>`).join("");
      box.hidden = false;
    };
    input.addEventListener("focus", () => loadIndex());
    input.addEventListener("input", () => loadIndex().then(() => render(input.value)));
    input.addEventListener("keydown", (e) => {
      const links = $$("a", box);
      if (box.hidden || !links.length) return;
      if (e.key === "ArrowDown" || e.key === "ArrowUp") {
        e.preventDefault();
        sel = (sel + (e.key === "ArrowDown" ? 1 : -1) + links.length) % links.length;
        links.forEach((l, i) => l.classList.toggle("on", i === sel));
      } else if (e.key === "Enter" && sel >= 0) {
        e.preventDefault();
        location.href = links[sel].href;
      } else if (e.key === "Escape") box.hidden = true;
    });
    document.addEventListener("click", (e) => { if (!input.parentElement.contains(e.target)) box.hidden = true; });
  });

  // Jouw plek
  $$("[data-set-place]").forEach((btn) => {
    const mine = store.get("jv-place") === btn.dataset.setPlace;
    if (mine) btn.textContent = "✓ Dit is jouw plek";
    btn.addEventListener("click", () => {
      store.set("jv-place", btn.dataset.setPlace);
      store.set("jv-place-name", btn.dataset.placeName || "");
      btn.textContent = "✓ Dit is jouw plek";
    });
  });
  const my = $("[data-myplace]");
  const slug = store.get("jv-place");
  // "Mijn plek" in de menubalk onderin
  const myLink = $("[data-myplace-link]");
  if (myLink && slug) {
    myLink.href = "/" + slug;
    const name = store.get("jv-place-name");
    if (name) $("[data-myplace-label]", myLink).textContent = name;
  }
  if (my && slug) {
    fetch(`/api/plek/${encodeURIComponent(slug)}.json`).then((r) => r.ok ? r.json() : null).then((d) => {
      if (!d) return;
      const esc = (s) => String(s || "").replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));
      my.innerHTML = `<div class="myplace-head"><h2>📍 Nieuws uit ${esc(d.name)}</h2><a class="more" href="/${esc(d.slug)}">Alles uit ${esc(d.name)} →</a></div>` +
        (d.items.length
          ? `<div class="myplace-grid">${d.items.map((i) => `<a class="myplace-item" href="${esc(i.url)}"><img src="${esc(i.img)}" alt="" loading="lazy">${esc(i.title)}</a>`).join("")}</div>`
          : `<p class="muted">Nog geen nieuws uit ${esc(d.name)}. <a href="/tip">Tip ons!</a></p>`);
      my.hidden = false;
    }).catch(() => {});
  }

  // "x min geleden" laten meelopen
  const ago = (iso) => {
    const s = Math.max(0, (Date.now() - new Date(iso).getTime()) / 1000);
    if (s < 60) return "net binnen";
    if (s < 3600) return Math.floor(s / 60) + " min geleden";
    if (s < 86400) return Math.floor(s / 3600) + " uur geleden";
    const d = Math.floor(s / 86400);
    return d === 1 ? "gisteren" : d < 7 ? d + " dagen geleden" : null;
  };
  const tick = () => $$("time[data-ago]").forEach((t) => { const v = ago(t.getAttribute("datetime")); if (v) t.textContent = v; });
  tick();
  setInterval(tick, 60000);

  // Pagina's live bijwerken: elke 10 seconden nieuwe berichten (en 112 in de buurt)
  const lists = $$("[data-live-list]");
  const near = $("[data-live-incidents]");
  if (lists.length || near) {
    const pollLists = () => {
      if (document.hidden) return;
      lists.forEach((el) => {
        const q = new URLSearchParams({ lijst: el.dataset.liveList, sinds: el.dataset.since || "", vorm: el.dataset.variant || "row" });
        if (near && el === lists[0]) q.set("buurt", near.dataset.liveIncidents);
        fetch(`/api/nieuw?${q}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
          if (d.incidents != null && near) { const b = $(".near-body", near); if (b) b.innerHTML = d.incidents; }
          if (!d.items?.length) return;
          const tmp = document.createElement(el.tagName === "OL" ? "ol" : "div");
          tmp.innerHTML = d.items.map((i) => i.html).join("");
          [...tmp.children].reverse().forEach((node) => {
            if (el.querySelector(`[data-id="${node.dataset.id}"]`)) return;
            node.classList.add("is-new");
            el.prepend(node);
          });
          el.dataset.since = d.items.map((i) => i.at).sort().pop();
          // Niet eindeloos groeien
          const max = el.tagName === "OL" ? 9 : 60;
          while (el.children.length > max) el.lastElementChild.remove();
        }).catch(() => {});
      });
    };
    setInterval(pollLists, 10000);
  }

  // Liveblog: elke 20 seconden nieuwe updates ophalen
  const live = $("[data-live]");
  if (live) {
    const list = $(".live-list", live);
    let last = Number(live.dataset.last || 0);
    const poll = () => fetch(`/api/live/${live.dataset.live}?na=${last}`, { cache: "no-store" }).then((r) => r.json()).then((d) => {
      if (d.ended) { live.removeAttribute("data-live"); clearInterval(timer); }
      if (!d.updates?.length) return;
      const tmp = document.createElement("ol");
      tmp.innerHTML = d.updates.map((u) => u.html).join("");
      [...tmp.children].reverse().forEach((li) => { li.classList.add("fresh"); list.prepend(li); });
      last = Math.max(last, ...d.updates.map((u) => u.id));
      const head = $(".live-head", live);
      if (head && d.last) head.lastChild.textContent = ` · laatste update ${d.last}`;
    }).catch(() => {});
    const timer = setInterval(() => { if (!document.hidden) poll(); }, 20000);
  }

  // Bezoek tellen (zonder cookies): één klein seintje per pagina
  try {
    const hit = JSON.stringify({ p: location.pathname, r: document.referrer || "" });
    if (!(navigator.sendBeacon && navigator.sendBeacon("/api/hit", hit))) fetch("/api/hit", { method: "POST", body: hit, keepalive: true }).catch(() => {});
  } catch (e) { /* niet erg */ }

  // Delen
  const share = $("[data-share]");
  if (share) {
    const copy = $("[data-copy-link]", share);
    if (copy) copy.addEventListener("click", () => {
      navigator.clipboard?.writeText(share.dataset.url).then(() => { copy.classList.add("done"); copy.setAttribute("aria-label", "Link gekopieerd"); });
    });
    const native = $("[data-native-share]", share);
    if (native && navigator.share) {
      native.hidden = false;
      native.addEventListener("click", () => navigator.share({ title: share.dataset.title, url: share.dataset.url }).catch(() => {}));
    }
  }
})();
