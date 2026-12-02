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
