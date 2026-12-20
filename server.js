require("dotenv").config();
const express = require("express");
const helmet = require("helmet");
const bcrypt = require("bcryptjs");
const jwt = require("jsonwebtoken");
const { Pool } = require("pg");
const path = require("path");

const app = express();
const PORT = process.env.PORT || 3000;
const pool = new Pool({
  connectionString: process.env.DATABASE_URL,
  ssl: process.env.NODE_ENV === "production" ? { rejectUnauthorized: false } : false
});

app.use(helmet({ contentSecurityPolicy: false }));
app.use(express.json({ limit: "1mb" }));
app.use(express.urlencoded({ extended: true }));
app.use(express.static(path.join(__dirname, "public")));

const clean = (v, max=500) => String(v ?? "").trim().slice(0, max);
const money = n => Number.isFinite(Number(n)) && Number(n) >= 0;
const auth = (req,res,next) => {
  const token = (req.headers.authorization || "").replace(/^Bearer\s+/i, "");
  try {
    if (!token) throw new Error("Token tidak ada");
    req.admin = jwt.verify(token, process.env.JWT_SECRET);
    next();
  } catch { res.status(401).json({ error: "Sesi admin tidak valid. Silakan login kembali." }); }
};

async function initDb() {
  await pool.query(`
    CREATE TABLE IF NOT EXISTS admins (
      id SERIAL PRIMARY KEY, username TEXT UNIQUE NOT NULL,
      password_hash TEXT NOT NULL, created_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS products (
      id SERIAL PRIMARY KEY, name TEXT NOT NULL, category TEXT NOT NULL,
      price BIGINT NOT NULL CHECK(price >= 0), image_url TEXT DEFAULT '',
      description TEXT DEFAULT '', specs TEXT DEFAULT '',
      status TEXT NOT NULL DEFAULT 'available' CHECK(status IN ('available','sold')),
      created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
    );
    CREATE TABLE IF NOT EXISTS orders (
      id BIGSERIAL PRIMARY KEY, order_code TEXT UNIQUE NOT NULL,
      product_id INTEGER REFERENCES products(id) ON DELETE SET NULL,
      product_name TEXT NOT NULL, price BIGINT NOT NULL,
      buyer_name TEXT NOT NULL, buyer_whatsapp TEXT NOT NULL,
      note TEXT DEFAULT '', status TEXT NOT NULL DEFAULT 'pending'
        CHECK(status IN ('pending','confirmed','completed','cancelled')),
      created_at TIMESTAMPTZ DEFAULT NOW(), updated_at TIMESTAMPTZ DEFAULT NOW()
    );
  `);
  const username = process.env.ADMIN_USERNAME || "admin";
  const password = process.env.ADMIN_PASSWORD;
  if (!password || password.length < 10) {
    console.warn("PERINGATAN: ADMIN_PASSWORD belum diatur atau kurang dari 10 karakter. Atur env sebelum production.");
  } else {
    const hash = await bcrypt.hash(password, 12);
    await pool.query(
      `INSERT INTO admins(username,password_hash) VALUES($1,$2)
       ON CONFLICT(username) DO NOTHING`, [username, hash]
    );
  }
  const count = await pool.query("SELECT COUNT(*)::int AS n FROM products");
  if (count.rows[0].n === 0) {
    await pool.query(
      `INSERT INTO products(name,category,price,image_url,description,specs)
       VALUES
       ('Contoh Akun Mobile Legends','Mobile Legends',150000,'https://images.unsplash.com/photo-1542751371-adc38448a05e?w=900','Contoh produk. Ganti melalui dashboard admin.','Rank: Mythic | Skin: 20'),
       ('Contoh Akun Free Fire','Free Fire',100000,'https://images.unsplash.com/photo-1511512578047-dfb367046420?w=900','Contoh produk. Ganti melalui dashboard admin.','Level: 60 | Koleksi: 15')`
    );
  }
}

app.get("/api/health", (req,res) => res.json({ ok:true, service:"WANZSTORE API" }));

app.get("/api/config", (req,res) => res.json({
  storeName: process.env.STORE_NAME || "WANZSTORE",
  whatsapp: process.env.ADMIN_WHATSAPP || ""
}));

app.get("/api/products", async (req,res) => {
  try {
    const q = clean(req.query.q, 80);
    const category = clean(req.query.category, 60);
    const values = [];
    let where = "WHERE status='available'";
    if (q) { values.push(`%${q}%`); where += ` AND (name ILIKE $${values.length} OR description ILIKE $${values.length})`; }
    if (category && category !== "Semua") { values.push(category); where += ` AND category=$${values.length}`; }
    const result = await pool.query(`SELECT * FROM products ${where} ORDER BY created_at DESC`, values);
    res.json(result.rows);
  } catch (e) { console.error(e); res.status(500).json({error:"Gagal mengambil produk"}); }
});

app.get("/api/products/:id", async (req,res) => {
  try {
    const r = await pool.query("SELECT * FROM products WHERE id=$1 AND status='available'", [req.params.id]);
    if (!r.rowCount) return res.status(404).json({error:"Produk tidak ditemukan atau sudah terjual"});
    res.json(r.rows[0]);
  } catch { res.status(500).json({error:"Gagal mengambil detail produk"}); }
});

app.post("/api/orders", async (req,res) => {
  const buyer = clean(req.body.buyerName, 80);
  const phone = clean(req.body.buyerWhatsapp, 25).replace(/[^\d+]/g, "");
  const note = clean(req.body.note, 500);
  const productId = Number(req.body.productId);
  if (!buyer || phone.replace(/\D/g,"").length < 9 || !Number.isInteger(productId)) {
    return res.status(400).json({error:"Nama, nomor WhatsApp, dan produk wajib diisi dengan benar."});
  }
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const p = await client.query("SELECT * FROM products WHERE id=$1 AND status='available' FOR UPDATE", [productId]);
    if (!p.rowCount) { await client.query("ROLLBACK"); return res.status(409).json({error:"Maaf, produk sudah tidak tersedia."}); }
    const product = p.rows[0];
    const code = "WZ" + Date.now().toString(36).toUpperCase() + Math.random().toString(36).slice(2,6).toUpperCase();
    const o = await client.query(
      `INSERT INTO orders(order_code,product_id,product_name,price,buyer_name,buyer_whatsapp,note)
       VALUES($1,$2,$3,$4,$5,$6,$7) RETURNING *`,
      [code, product.id, product.name, product.price, buyer, phone, note]
    );
    await client.query("COMMIT");
    res.status(201).json({order:o.rows[0], adminWhatsapp:process.env.ADMIN_WHATSAPP || ""});
  } catch(e) {
    await client.query("ROLLBACK"); console.error(e); res.status(500).json({error:"Pesanan gagal dibuat"});
  } finally { client.release(); }
});

app.post("/api/admin/login", async (req,res) => {
  try {
    const username = clean(req.body.username, 80);
    const password = String(req.body.password || "");
    const r = await pool.query("SELECT * FROM admins WHERE username=$1", [username]);
    if (!r.rowCount || !(await bcrypt.compare(password, r.rows[0].password_hash))) {
      return res.status(401).json({error:"Username atau password salah"});
    }
    const token = jwt.sign({id:r.rows[0].id, username}, process.env.JWT_SECRET, {expiresIn:"8h"});
    res.json({token, username});
  } catch(e) { console.error(e); res.status(500).json({error:"Login gagal"}); }
});

app.get("/api/admin/me", auth, (req,res) => res.json({username:req.admin.username}));

app.get("/api/admin/products", auth, async (req,res) => {
  try { res.json((await pool.query("SELECT * FROM products ORDER BY created_at DESC")).rows); }
  catch { res.status(500).json({error:"Gagal mengambil produk"}); }
});

app.post("/api/admin/products", auth, async (req,res) => {
  const {name,category,price,image_url,description,specs} = req.body;
  if (!clean(name,120) || !clean(category,60) || !money(price)) return res.status(400).json({error:"Nama, kategori, dan harga wajib valid"});
  try {
    const r = await pool.query(
      `INSERT INTO products(name,category,price,image_url,description,specs)
       VALUES($1,$2,$3,$4,$5,$6) RETURNING *`,
      [clean(name,120),clean(category,60),Number(price),clean(image_url,1000),clean(description,3000),clean(specs,1500)]
    );
    res.status(201).json(r.rows[0]);
  } catch(e) { console.error(e); res.status(500).json({error:"Gagal menyimpan produk"}); }
});

app.put("/api/admin/products/:id", auth, async (req,res) => {
  const {name,category,price,image_url,description,specs,status} = req.body;
  if (!clean(name,120) || !clean(category,60) || !money(price) || !["available","sold"].includes(status)) return res.status(400).json({error:"Data produk tidak valid"});
  try {
    const r = await pool.query(
      `UPDATE products SET name=$1,category=$2,price=$3,image_url=$4,description=$5,specs=$6,status=$7,updated_at=NOW()
       WHERE id=$8 RETURNING *`,
      [clean(name,120),clean(category,60),Number(price),clean(image_url,1000),clean(description,3000),clean(specs,1500),status,req.params.id]
    );
    if (!r.rowCount) return res.status(404).json({error:"Produk tidak ditemukan"});
    res.json(r.rows[0]);
  } catch(e) { console.error(e); res.status(500).json({error:"Gagal memperbarui produk"}); }
});

app.delete("/api/admin/products/:id", auth, async (req,res) => {
  try {
    const r = await pool.query("DELETE FROM products WHERE id=$1 RETURNING id", [req.params.id]);
    if (!r.rowCount) return res.status(404).json({error:"Produk tidak ditemukan"});
    res.json({ok:true});
  } catch { res.status(500).json({error:"Gagal menghapus produk"}); }
});

app.get("/api/admin/orders", auth, async (req,res) => {
  try { res.json((await pool.query("SELECT * FROM orders ORDER BY created_at DESC LIMIT 300")).rows); }
  catch { res.status(500).json({error:"Gagal mengambil pesanan"}); }
});

app.patch("/api/admin/orders/:id", auth, async (req,res) => {
  const status = req.body.status;
  if (!["pending","confirmed","completed","cancelled"].includes(status)) return res.status(400).json({error:"Status tidak valid"});
  const client = await pool.connect();
  try {
    await client.query("BEGIN");
    const current = await client.query("SELECT * FROM orders WHERE id=$1 FOR UPDATE", [req.params.id]);
    if (!current.rowCount) { await client.query("ROLLBACK"); return res.status(404).json({error:"Pesanan tidak ditemukan"}); }
    const order = current.rows[0];
    await client.query("UPDATE orders SET status=$1,updated_at=NOW() WHERE id=$2", [status,req.params.id]);
    if (status === "completed" && order.product_id) {
      await client.query("UPDATE products SET status='sold',updated_at=NOW() WHERE id=$1", [order.product_id]);
    }
    if (status === "cancelled" && order.product_id) {
      await client.query("UPDATE products SET status='available',updated_at=NOW() WHERE id=$1 AND status='sold'", [order.product_id]);
    }
    await client.query("COMMIT");
    res.json({ok:true});
  } catch(e) { await client.query("ROLLBACK"); console.error(e); res.status(500).json({error:"Gagal mengubah status"}); }
  finally { client.release(); }
});

app.get("*", (req,res) => res.sendFile(path.join(__dirname,"public","index.html")));

initDb().then(() => app.listen(PORT, () => console.log(`WANZSTORE berjalan di port ${PORT}`)))
  .catch(e => { console.error("Database gagal diinisialisasi:", e); process.exit(1); });
