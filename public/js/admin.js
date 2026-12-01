// Redactie: vraag bevestiging bij afwijzen en verwijderen.
document.addEventListener("click", (e) => {
  const b = e.target.closest("button[value=reject], button[value=delete], form[action$='demo-weg'] button");
  if (b && !confirm(b.value === "reject" ? "Dit artikel afwijzen?" : "Zeker weten?")) e.preventDefault();
});
