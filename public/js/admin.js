// Redactie: vraag bevestiging bij afwijzen en verwijderen.
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[value=delete], form[action$='demo-weg'] button, .adm-actions button[value=reject]");
  if (b && !confirm(b.value === "reject" ? "Dit artikel afwijzen?" : "Zeker weten?")) e.preventDefault();
});

// Lijst keuren: alles op ✓ of later zetten
document.addEventListener("click", (e) => {
  const b = e.target.closest("[data-all]");
  if (!b) return;
  document.querySelectorAll(`.lr-choice input[value="${b.dataset.all}"]`).forEach((i) => { i.checked = true; });
});

// Snel keuren: sneltoetsen J = online, X = weg, L = later, E = bewerken
document.addEventListener("keydown", (e) => {
  const bar = document.querySelector(".quick-bar");
  if (!bar || e.target.closest("input, textarea, select") || e.metaKey || e.ctrlKey || e.altKey) return;
  const key = e.key.toLowerCase();
  const pick = { j: "approve", x: "reject", l: "later" }[key];
  if (pick) {
    e.preventDefault();
    const btn = bar.querySelector(`button[value="${pick}"]`);
    if (!btn) return;
    if (pick === "reject") { bar.requestSubmit(btn); return; } // geen bevestiging bij sneltoets
    btn.click();
  } else if (key === "e") {
    const edit = bar.querySelector("a");
    if (edit) location.href = edit.href;
  }
});

// Formulieren met data-confirm: eerst bevestigen
document.addEventListener("submit", (e) => {
  const f = e.target.closest("form[data-confirm]");
  if (f && !confirm(f.dataset.confirm)) e.preventDefault();
});

// Redactiepas: gekozen foto in de browser bijsnijden tot pasfoto (3:4) en klein maken
document.addEventListener("change", (e) => {
  const input = e.target.closest("input[data-pasfoto]");
  if (!input || !input.files || !input.files[0]) return;
  const veld = input.closest(".pas-fotoveld");
  const uit = veld.querySelector("input[name=photo]");
  const voorbeeld = veld.querySelector(".pas-preview");
  const lezer = new FileReader();
  lezer.onload = () => {
    const img = new Image();
    img.onload = () => {
      const W = 600, H = 800, c = document.createElement("canvas");
      c.width = W; c.height = H;
      const s = Math.max(W / img.naturalWidth, H / img.naturalHeight);
      const w = img.naturalWidth * s, h = img.naturalHeight * s;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, (W - w) / 2, (H - h) * 0.3, w, h); // iets naar boven, waar meestal het gezicht zit
      uit.value = c.toDataURL("image/jpeg", 0.88);
      voorbeeld.src = uit.value;
      voorbeeld.hidden = false;
    };
    img.onerror = () => { alert("Deze foto kan niet worden gelezen. Kies een JPG- of PNG-bestand."); input.value = ""; uit.value = ""; };
    img.src = lezer.result;
  };
  lezer.readAsDataURL(input.files[0]);
});
