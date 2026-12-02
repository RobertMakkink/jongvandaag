// Geeft alle artikelen zonder foto alsnog een rechtenvrije foto (ook archief en artikelen die al online staan).
//   npm run fotos              → alle artikelen zonder foto
//   npm run fotos -- 200       → maximaal 200
// Opnieuw starten kan altijd: artikelen die al een foto hebben, worden overgeslagen.
import { db } from "../src/db.js";
import { findPhoto } from "../src/images.js";
import { cat } from "../src/categories.js";
import { sleep } from "../src/util.js";

const max = Number(process.argv[2]) || 100000;
const rows = db.prepare(`SELECT id, title, category, image_query FROM articles
  WHERE image IS NULL AND status != 'rejected'
  ORDER BY (status = 'published') DESC, archive ASC, COALESCE(news_date, published_at, created_at) DESC LIMIT ?`).all(max);
console.log(`${rows.length} artikelen zonder foto.`);

let ok = 0, done = 0;
const queue = [...rows];
await Promise.all(Array.from({ length: 3 }, async () => {
  while (queue.length) {
    const a = queue.shift();
    const photo = await findPhoto(a.image_query || cat(a.category).photo, cat(a.category).photo).catch(() => null);
    if (photo) {
      db.prepare("UPDATE articles SET image = ?, image_meta = ?, image_query = COALESCE(image_query, ?) WHERE id = ?").run(photo.file, photo.meta, cat(a.category).photo, a.id);
      ok++;
    }
    done++;
    if (done % 50 === 0 || done === rows.length) console.log(`${done}/${rows.length} bekeken, ${ok} met foto`);
    await sleep(250); // vriendelijk voor de gratis fotodiensten
  }
}));
console.log(`Klaar: ${ok} van ${rows.length} artikelen hebben nu een foto. De rest houdt de gekleurde cover.`);
