// Veilige mini-markdown: alinea's, ## tussenkopjes, - lijstjes, > citaten, **vet** en *cursief*.
import { esc } from "./util.js";

function inline(s) {
  return esc(s)
    .replace(/\*\*(.+?)\*\*/g, "<strong>$1</strong>")
    .replace(/(^|[\s(])\*(?!\s)(.+?)\*(?=[\s).,!?]|$)/g, "$1<em>$2</em>");
}

export function renderMarkdown(md) {
  const blocks = String(md || "").replace(/\r/g, "").split(/\n{2,}/);
  const out = [];
  for (const raw of blocks) {
    const b = raw.trim();
    if (!b) continue;
    const lines = b.split("\n");
    // Tussenkopje (eventueel met tekst of een lijstje eronder in hetzelfde blok)
    if (/^#{2,3}\s/.test(lines[0])) {
      out.push(`<h2>${inline(lines.shift().replace(/^#+\s*/, ""))}</h2>`);
      if (!lines.length) continue;
    }
    if (lines.every((l) => /^\s*[-*•]\s+/.test(l))) {
      out.push(`<ul>${lines.map((l) => `<li>${inline(l.replace(/^\s*[-*•]\s+/, ""))}</li>`).join("")}</ul>`);
      continue;
    }
    if (lines.every((l) => /^\s*\d+[.)]\s+/.test(l))) {
      out.push(`<ol>${lines.map((l) => `<li>${inline(l.replace(/^\s*\d+[.)]\s+/, ""))}</li>`).join("")}</ol>`);
      continue;
    }
    if (lines.every((l) => /^>\s?/.test(l))) {
      out.push(`<blockquote>${inline(lines.map((l) => l.replace(/^>\s?/, "")).join(" "))}</blockquote>`);
      continue;
    }
    out.push(`<p>${lines.map(inline).join("<br>")}</p>`);
  }
  return out.join("\n");
}

export function plainText(md) {
  return String(md || "").replace(/[#*>_`-]+/g, " ").replace(/\s+/g, " ").trim();
}
