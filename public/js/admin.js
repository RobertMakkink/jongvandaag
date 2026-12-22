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

// Menu in- en uitklappen (telefoon)
document.addEventListener("click", (e) => {
  const knop = e.target.closest(".adm-menu-knop");
  if (!knop) return;
  const open = knop.closest(".adm-top").classList.toggle("open");
  knop.setAttribute("aria-expanded", String(open));
});
document.addEventListener("keydown", (e) => {
  const top = document.querySelector(".adm-top.open");
  if (e.key !== "Escape" || !top) return;
  top.classList.remove("open");
  top.querySelector(".adm-menu-knop").setAttribute("aria-expanded", "false");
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
      const r = zonderZwarteBalken(img);
      const W = 600, H = 800, c = document.createElement("canvas");
      c.width = W; c.height = H;
      const s = Math.max(W / r.w, H / r.h);
      const w = r.w * s, h = r.h * s;
      const ctx = c.getContext("2d");
      ctx.fillStyle = "#fff";
      ctx.fillRect(0, 0, W, H);
      ctx.drawImage(img, r.x, r.y, r.w, r.h, (W - w) / 2, (H - h) * 0.3, w, h); // iets naar boven, waar meestal het gezicht zit
      uit.value = c.toDataURL("image/jpeg", 0.88);
      voorbeeld.src = uit.value;
      voorbeeld.hidden = false;
    };
    img.onerror = () => { alert("Deze foto kan niet worden gelezen. Kies een JPG- of PNG-bestand."); input.value = ""; uit.value = ""; };
    img.src = lezer.result;
  };
  lezer.readAsDataURL(input.files[0]);
});

// Een schermafbeelding van een foto heeft vaak zwarte balken (galerij op de telefoon). Die snijden we eerst weg.
// Alleen echt zwarte, volle rijen en kolommen tellen, zodat een donker shirt of een donkere achtergrond blijft staan.
function zonderZwarteBalken(img) {
  const nw = img.naturalWidth, nh = img.naturalHeight, heel = { x: 0, y: 0, w: nw, h: nh };
  const k = Math.min(1, 400 / Math.max(nw, nh));
  const cw = Math.max(1, Math.round(nw * k)), ch = Math.max(1, Math.round(nh * k));
  const c = document.createElement("canvas");
  c.width = cw; c.height = ch;
  const ctx = c.getContext("2d", { willReadFrequently: true });
  ctx.drawImage(img, 0, 0, cw, ch);
  const d = ctx.getImageData(0, 0, cw, ch).data;
  const zwart = (x, y) => { const i = (y * cw + x) * 4; return d[i] + d[i + 1] + d[i + 2] < 36; };
  const rij = (y) => { let n = 0; for (let x = 0; x < cw; x++) if (zwart(x, y)) n++; return n >= cw * 0.98; };
  const kolom = (x, y0, y1) => { let n = 0; for (let y = y0; y < y1; y++) if (zwart(x, y)) n++; return n >= (y1 - y0) * 0.98; };
  let boven = 0, onder = ch, links = 0, rechts = cw;
  while (boven < ch - 1 && rij(boven)) boven++;
  while (onder > boven + 1 && rij(onder - 1)) onder--;
  while (links < cw - 1 && kolom(links, boven, onder)) links++;
  while (rechts > links + 1 && kolom(rechts - 1, boven, onder)) rechts--;
  if (onder - boven < ch * 0.25 || rechts - links < cw * 0.25) return heel; // bijna alles zwart: niets wegsnijden
  // Een pixel extra van elke weggesneden kant, tegen een donker randje van de verkleining
  const x0 = links ? links + 1 : 0, y0 = boven ? boven + 1 : 0;
  const x1 = rechts < cw ? rechts - 1 : cw, y1 = onder < ch ? onder - 1 : ch;
  return { x: x0 / k, y: y0 / k, w: (x1 - x0) / k, h: (y1 - y0) / k };
}

// Adres voor de NFC-chip: in één tik selecteren en kopiëren
document.addEventListener("focusin", (e) => {
  const veld = e.target.closest("input[data-kopieer]");
  if (!veld) return;
  veld.select();
  navigator.clipboard?.writeText(veld.value).catch(() => {});
});
