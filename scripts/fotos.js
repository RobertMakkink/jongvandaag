// Zoekt alsnog een rechtenvrije foto voor artikelen die er nog geen hebben.
//   npm run fotos            → alle artikelen zonder foto
//   npm run fotos -- 20      → maximaal 20
import { db } from "../src/db.js";
import { findPhoto } from "../src/images.js";
import { cat } from "../src/categories.js";

const max = Number(process.argv[2]) || 1000;
const rows = db.prepare("SELECT id, title, category, image_query FROM articles WHERE image IS NULL AND status != 'rejected' ORDER BY id DESC LIMIT ?").all(max);
let ok = 0;
for (const a of rows) {
  const query = a.image_query || cat(a.category).long;
  const photo = await findPhoto(query).catch(() => null);
  if (photo) {
    db.prepare("UPDATE articles SET image = ?, image_meta = ? WHERE id = ?").run(photo.file, photo.meta, a.id);
    ok++;
  }
  console.log(`${photo ? "✅" : "–"} ${a.title.slice(0, 70)} (${query})`);
}
console.log(`${ok} van ${rows.length} artikelen hebben nu een foto.`);
