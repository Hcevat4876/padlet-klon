const express = require('express');
const { Pool } = require('pg');
const crypto = require('crypto');
const path = require('path');
const app = express();

app.set('view engine', 'ejs');
app.set('views', path.join(__dirname, 'views'));
app.use(express.urlencoded({ extended: true }));
app.use(express.json());

// Veritabanı Bağlantısı (Render'ın verdiği External/Internal DATABASE_URL buraya gelecek)
const databaseUrl = process.env.DATABASE_URL || 'postgres://localhost:5432/padlet_clone';
const pool = new Pool({
  connectionString: databaseUrl,
  ssl: process.env.DATABASE_URL ? { rejectUnauthorized: false } : false // Render'da SSL zorunludur
});

// Veritabanı Tablolarını Otomatik Oluşturma (İlk çalıştırmada tetiklenir)
const initDB = async () => {
    try {
        await pool.query(`
            CREATE TABLE IF NOT EXISTS boards (
                id SERIAL PRIMARY KEY,
                title TEXT NOT NULL,
                admin_token TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS posts (
                id SERIAL PRIMARY KEY,
                board_id INT NOT NULL,
                content TEXT NOT NULL
            );
            CREATE TABLE IF NOT EXISTS comments (
                id SERIAL PRIMARY KEY,
                post_id INT NOT NULL,
                content TEXT NOT NULL
            );
        `);
        console.log('PostgreSQL Tabloları Hazır.');
    } catch (err) {
        console.error('Veritabanı Hazırlama Hatası:', err);
    }
};
initDB();

// 1. Ana Sayfa: Yeni Tahta Oluşturma Ekranı
app.get('/', (req, res) => {
    res.send(`<div style="font-family:sans-serif;text-align:center;margin-top:100px;"><h2>🚀 Anonim Dijital Tahta Olustur (PostgreSQL)</h2><form action="/create-board" method="POST"><input type="text" name="title" placeholder="Tahta Adi" required style="padding:10px;width:300px;border:1px solid #ccc;border-radius:4px;"/><button type="submit" style="padding:10px 20px;background:#007bff;color:white;border:none;border-radius:4px;cursor:pointer;margin-left:5px;">Olustur</button></form></div>`);
});

// Tahta Oluşturma POST
app.post('/create-board', async (req, res) => {
    const adminToken = crypto.randomBytes(16).toString('hex');
    const result = await pool.query(
        'INSERT INTO boards (title, admin_token) VALUES ($1, $2) RETURNING id', 
        [req.body.title, adminToken]
    );
    const boardId = result.rows[0].id;
    
    res.send(`<div style="font-family:sans-serif;max-width:600px;margin:50px auto;padding:20px;border:1px solid #ddd;border-radius:8px;background:#f9f9f9;"><h2>🎉 Tahta Olusturuldu!</h2><hr><p><strong>Kullanici Linki (Herkes Icin):</strong><br><a href="/board/${boardId}" target="_blank">http://${req.headers.host}/board/${boardId}</a></p><p style="background:#fff3cd;padding:10px;border-left:5px solid #ffc107;"><strong>Admin & Projeksiyon Linki (Silme Yetkili):</strong><br><a href="/board/${boardId}/admin/${adminToken}" target="_blank">http://${req.headers.host}/board/${boardId}/admin/${adminToken}</a></p></div>`);
});

// 2. Tahta Detay Sayfası Gösterimi
async function handleBoardRender(req, res, isAdmin = false) {
    try {
        const boardResult = await pool.query('SELECT * FROM boards WHERE id = $1', [req.params.id]);
        const board = boardResult.rows[0];
        
        if (!board) return res.status(404).send('Tahta bulunamadi.');
        if (isAdmin && board.admin_token !== req.params.adminToken) return res.status(403).send('Yetkisiz erisim.');

        // Postları çek
        const postsResult = await pool.query('SELECT * FROM posts WHERE board_id = $1 ORDER BY id DESC', [board.id]);
        const posts = postsResult.rows;
        
        // Her postun yorumlarını çek ve içine ekle
        for (let post of posts) {
            const commentsResult = await pool.query('SELECT * FROM comments WHERE post_id = $1 ORDER BY id ASC', [post.id]);
            post.comments = commentsResult.rows;
        }

        res.render('board', { board, posts, isAdmin, adminToken: req.params.adminToken || '' });
    } catch (e) { 
        console.error(e);
        res.status(500).send('Hata olustur.'); 
    }
}

app.get('/board/:id', (req, res) => handleBoardRender(req, res, false));
app.get('/board/:id/admin/:adminToken', (req, res) => handleBoardRender(req, res, true));

// 3. Post Ekleme
app.post('/board/:id/post', async (req, res) => {
    await pool.query('INSERT INTO posts (board_id, content) VALUES ($1, $2)', [req.params.id, req.body.content]);
    res.redirect(req.header('Referer') || `/board/${req.params.id}`);
});

// 4. Yorum Ekleme
app.post('/post/:postId/comment', async (req, res) => {
    await pool.query('INSERT INTO comments (post_id, content) VALUES ($1, $2)', [req.params.postId, req.body.content]);
    res.redirect(req.header('Referer'));
});

// 5. Post Silme
app.post('/board/:id/admin/:adminToken/delete/:postId', async (req, res) => {
    const boardResult = await pool.query('SELECT * FROM boards WHERE id = $1', [req.params.id]);
    const board = boardResult.rows[0];

    if (board && board.admin_token === req.params.adminToken) {
        await pool.query('DELETE FROM posts WHERE id = $1', [req.params.postId]);
        await pool.query('DELETE FROM comments WHERE delete_id = $1', [req.params.postId]); // İlgili yorumları sil
    }
    res.redirect(`/board/${req.params.id}/admin/${req.params.adminToken}`);
});

app.listen(process.env.PORT || 3000, () => console.log('Sunucu 3000 portunda aktif.'));