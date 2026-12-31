const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const http = require('http');
const multer = require('multer');
const playlist = require('./playlist');
const gm = require('./gamemodes');
const sim = require('./simulate');
const fxMod = require('./fx');
const transferFactory = require('./transfer');
const gatewayBridge = require('./gateway-bridge');
const { Server } = require('socket.io');
const { DatabaseSync } = require('node:sqlite'); // module natif Node (>= 22.5), zero dependance npm

const app = express();
// Necessaire derriere le proxy d'Infomaniak pour que req.ip reflete le vrai
// client (X-Forwarded-For) plutot que l'adresse interne du proxy - sans ca,
// toutes les requetes semblent venir de la meme IP et la limitation de
// tentatives de connexion ci-dessous bloquerait tout le monde en meme temps.
app.set('trust proxy', true);
const server = http.createServer(app); // utilise seulement en lancement autonome (voir la fin du fichier)
let io = null; // Socket.IO est cree par createIo() : sur ce serveur HTTP, ou celui de la passerelle

// SECURITE (voir README, section Securite). La gestion (routes /api et pilotage Socket.IO) exige le jeton animateur,
// remis par /api/login, ou le droit « admin » de node-gateway. Derriere la passerelle, AUCUN en-tete CORS n'est envoye.
// En lancement autonome (node server.js), le CORS reste ouvert (le front peut etre servi ailleurs, ?buzz=).
app.use((req, res, next) => {
  res.header('Referrer-Policy', 'strict-origin-when-cross-origin'); // YouTube refuse l'integration (erreur 153) sans referent
  if (!gatewayBridge.behindGateway(req)) {
    res.header('Access-Control-Allow-Origin', '*');
    res.header('Access-Control-Allow-Methods', 'GET, POST, PUT, DELETE, OPTIONS');
    res.header('Access-Control-Allow-Headers', 'Content-Type, X-Manager-Token');
    if (req.method === 'OPTIONS') return res.sendStatus(204);
  }
  next();
});
app.use(express.json());

// Routes HTTP de gestion : animateur connecte exige. Restent publiques : le classement, le partage d'une partie
// (lien secret), la connexion par mot de passe et la route de pont. Les telephones n'appellent que /api/games/share/:token.
const PUBLIC_API = (p, method) => p === '/login' || p === '/auth/gateway'
  || (method === 'GET' && (p === '/leaderboard' || /^\/games\/share\/[^/]+$/.test(p)));
app.use('/api', (req, res, next) => {
  if (PUBLIC_API(req.path.replace(/\/+$/, '').toLowerCase(), req.method) || isManagerRequest(req)) return next();
  res.status(401).json({ error: 'Connexion requise : mot de passe animateur ou droit admin sur la passerelle.' });
});
// Fichiers envoyes : jamais interpretes (nosniff) ni executes meme si un contenu actif s'y glissait (sandbox).
app.use('/uploads', (req, res, next) => {
  res.set({ 'X-Content-Type-Options': 'nosniff', 'Content-Security-Policy': "default-src 'none'; sandbox" });
  next();
});
app.use(express.static(path.join(__dirname, 'public')));

// Gestionnaire et ecran d'affichage (le front statique a la racine du depot) servis par le quiz lui-meme
// sous /gestion/ : une seule adresse pour tout (en autonome : /gestion/ ; derriere la passerelle :
// /quiz/gestion/). LISTE BLANCHE stricte : jamais le code du serveur (server/), la base de donnees ni
// les fichiers de configuration du depot. Les medias de questions (medias/, pictures/) restent servis.
const FRONT_ROOT = path.join(__dirname, '..');
const FRONT_FILES = new Set(['index.html', 'main.js', 'main.css', 'jquery.js', 'qrcode.min.js', 'socket.io.min.js']);
const FRONT_DIRS = new Set(['pictures', 'medias']);
app.use('/gestion', (req, res, next) => {
  // On decide sur le chemin DECODE et NORMALISE : sinon "medias/../server/server.js" (ou sa forme
  // encodee %2e%2e) passerait la liste blanche sur son premier segment, puis serait resolu par
  // express.static vers server/ (qui est bien DANS la racine servie).
  let decoded;
  try { decoded = decodeURIComponent(req.path); } catch (e) { return res.status(404).send('Not found'); }
  if (decoded.includes(String.fromCharCode(0)) || decoded.includes(String.fromCharCode(92)) || decoded.split('/').some((seg) => seg === '..' || seg === '.')) {
    return res.status(404).send('Not found');
  }
  const parts = decoded.split('/').filter(Boolean);
  const allowed = parts.length === 0
    || (parts.length === 1 && FRONT_FILES.has(parts[0]))
    || FRONT_DIRS.has(parts[0]);
  if (!allowed) return res.status(404).send('Not found');
  next();
}, express.static(FRONT_ROOT, { index: 'index.html', dotfiles: 'ignore' }));

// ---- Base de donnees (historique des parties + epreuves/scenarios) ----
const dataDir = process.env.QUIZ_DATA_DIR || path.join(__dirname, 'data'); // surcharge : essais automatiques
if (!fs.existsSync(dataDir)) fs.mkdirSync(dataDir);
const db = new DatabaseSync(path.join(dataDir, 'quiz.db'));
db.exec('PRAGMA journal_mode = WAL');
db.exec(`
  CREATE TABLE IF NOT EXISTS games (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    started_at INTEGER,
    ended_at INTEGER,
    epreuves_played TEXT,
    share_token TEXT
  );
  CREATE TABLE IF NOT EXISTS game_teams (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    game_id INTEGER NOT NULL,
    team_name TEXT NOT NULL,
    score INTEGER NOT NULL DEFAULT 0,
    FOREIGN KEY(game_id) REFERENCES games(id)
  );
  CREATE TABLE IF NOT EXISTS epreuves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    response_type TEXT NOT NULL,
    category TEXT,
    default_points INTEGER NOT NULL DEFAULT 10,
    timer_enabled INTEGER NOT NULL DEFAULT 0,
    timer_seconds INTEGER NOT NULL DEFAULT 30,
    host_note TEXT
  );
  CREATE TABLE IF NOT EXISTS questions (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    epreuve_id INTEGER NOT NULL,
    order_index INTEGER NOT NULL,
    text TEXT,
    images TEXT,
    audio_path TEXT, video_path TEXT,
    qcm_options TEXT,
    qcm_correct_index INTEGER,
    host_note TEXT,
    FOREIGN KEY(epreuve_id) REFERENCES epreuves(id)
  );
  CREATE TABLE IF NOT EXISTS scenarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    name TEXT NOT NULL,
    show_menu_on_display INTEGER NOT NULL DEFAULT 1
  );
  CREATE TABLE IF NOT EXISTS scenario_epreuves (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    scenario_id INTEGER NOT NULL,
    epreuve_id INTEGER NOT NULL,
    order_index INTEGER NOT NULL,
    response_type_override TEXT,
    default_points_override INTEGER,
    FOREIGN KEY(scenario_id) REFERENCES scenarios(id),
    FOREIGN KEY(epreuve_id) REFERENCES epreuves(id)
  );
  CREATE TABLE IF NOT EXISTS settings (
    key TEXT PRIMARY KEY,
    value TEXT
  );
`);

// Migration legere pour les bases deja existantes (creees avant l'ajout du
// timer/de la note animateur) : CREATE TABLE IF NOT EXISTS n'ajoute pas de
// colonnes a une table qui existe deja, donc on les ajoute nous-memes si absentes.
function ensureColumn(table, column, definition) {
  const columns = db.prepare(`PRAGMA table_info(${table})`).all();
  if (!columns.some((c) => c.name === column)) {
    db.exec(`ALTER TABLE ${table} ADD COLUMN ${column} ${definition}`);
  }
}
db.exec('CREATE TABLE IF NOT EXISTS game_snapshot (id INTEGER PRIMARY KEY CHECK (id = 1), data TEXT NOT NULL, saved_at INTEGER NOT NULL)'); // instantane de la partie en cours (reprise apres coupure)
db.exec(`CREATE TABLE IF NOT EXISTS fx_library (
  key TEXT PRIMARY KEY, name TEXT NOT NULL, media TEXT, sound TEXT, animation TEXT, jingle TEXT, duration INTEGER NOT NULL DEFAULT 4000, caption TEXT
)`); // effets d'ecran personnalises (voir fx.js)
ensureColumn('scenarios', 'description', 'TEXT'); // petit descriptif pour choisir le scenario (animateur seulement)
ensureColumn('scenarios', 'fx_rules', 'TEXT'); // JSON : effets automatiques du scenario (voir fx.js normalizeRules)
ensureColumn('epreuves', 'timer_enabled', 'INTEGER NOT NULL DEFAULT 0');
ensureColumn('epreuves', 'timer_seconds', 'INTEGER NOT NULL DEFAULT 30');
ensureColumn('epreuves', 'host_note', 'TEXT');
ensureColumn('epreuves', 'description', 'TEXT'); // petit descriptif pour choisir l'epreuve (visible de l'animateur seulement)
ensureColumn('questions', 'host_note', 'TEXT');
ensureColumn('questions', 'media_url', 'TEXT'); // lien YouTube/Spotify joue via lecteur integre (voir playlist.js)
ensureColumn('questions', 'media_start', 'INTEGER'); // debut de lecture en secondes (YouTube)
ensureColumn('questions', 'media_show', 'INTEGER NOT NULL DEFAULT 0'); // 1 = afficher la video YouTube (sinon son seul)
ensureColumn('questions', 'hint', 'TEXT'); // indice/anecdote, distinct de host_note (la reponse)
ensureColumn('scenarios', 'show_menu_on_display', 'INTEGER NOT NULL DEFAULT 1');
ensureColumn('scenarios', 'vote_settings', 'TEXT'); // JSON : reglages par defaut du vote de l'epreuve suivante (voir normalizeVoteSettings)
ensureColumn('epreuves', 'mode_settings', 'TEXT'); // JSON : mode de jeu + modificateurs (voir gamemodes.js)
ensureColumn('questions', 'teaser', 'TEXT'); // annonce du theme, montree avant la question (joker / pari)
ensureColumn('scenario_epreuves', 'mode_override', 'TEXT'); // JSON partiel : surcharge des reglages de mode pour ce scenario
ensureColumn('questions', 'difficulty', 'INTEGER'); // 1 facile, 2 moyen, 3 difficile (indicatif, animateur seulement)
ensureColumn('scenario_epreuves', 'duration_override', 'INTEGER'); // duree prevue (minutes) propre a ce scenario
ensureColumn('scenario_epreuves', 'pick_count', 'INTEGER'); // pioche : ne jouer que N questions tirees au hasard
ensureColumn('scenario_epreuves', 'vote_group', 'INTEGER'); // etapes de meme numero = options d'une meme etape de vote
ensureColumn('scenario_epreuves', 'vote_last', 'INTEGER'); // vote d'etape reserve aux equipes ayant le moins de points
ensureColumn('epreuves', 'tags', 'TEXT'); // JSON : etiquettes libres (tableau de textes courts)
ensureColumn('games', 'scenario_name', 'TEXT'); // scenario joue (historique par scenario)
ensureColumn('games', 'epreuves_played', 'TEXT');
ensureColumn('games', 'share_token', 'TEXT');

const insertGame = db.prepare('INSERT INTO games (started_at, ended_at, epreuves_played, share_token) VALUES (?, ?, ?, ?)');
const insertGameTeam = db.prepare('INSERT INTO game_teams (game_id, team_name, score) VALUES (?, ?, ?)');
const topTeamsStmt = db.prepare(`
  SELECT gt.team_name, gt.score, date(g.ended_at / 1000, 'unixepoch', 'localtime') AS game_date
  FROM game_teams gt
  JOIN games g ON g.id = gt.game_id
  ORDER BY gt.score DESC
  LIMIT 10
`);

app.get('/api/leaderboard', (req, res) => {
  res.json(topTeamsStmt.all());
});

// ---- Historique des parties ----
const listGamesStmt = db.prepare('SELECT * FROM games WHERE ended_at IS NOT NULL ORDER BY ended_at DESC');
const listGameTeamsStmt = db.prepare('SELECT team_name, score FROM game_teams WHERE game_id=? ORDER BY score DESC');
const getGameByTokenStmt = db.prepare('SELECT * FROM games WHERE share_token=?');
const deleteGameTeamsStmt = db.prepare('DELETE FROM game_teams WHERE game_id=?');
const deleteGameStmt = db.prepare('DELETE FROM games WHERE id=?');

function parseGameRow(g) {
  return {
    id: g.id,
    started_at: g.started_at,
    ended_at: g.ended_at,
    epreuves_played: g.epreuves_played ? JSON.parse(g.epreuves_played) : [],
    scenario_name: g.scenario_name || null,
    share_token: g.share_token,
    teams: listGameTeamsStmt.all(g.id)
  };
}

app.get('/api/games', (req, res) => {
  res.json(listGamesStmt.all().map(parseGameRow));
});

// Vue publique (page de resultats partagee par lien unique, voir server/public/result.html) :
// pas d'authentification, mais un token opaque non devinable (crypto.randomUUID) sert de cle d'acces.
app.get('/api/games/share/:token', (req, res) => {
  const game = getGameByTokenStmt.get(req.params.token);
  if (!game) return res.status(404).json({ error: 'not found' });
  res.json(parseGameRow(game));
});

app.delete('/api/games/:id', (req, res) => {
  deleteGameTeamsStmt.run(req.params.id);
  deleteGameStmt.run(req.params.id);
  res.json({ ok: true });
});

// ---- Epreuves / questions ----
const listEpreuvesStmt = db.prepare('SELECT * FROM epreuves ORDER BY id');
const insertEpreuveStmt = db.prepare('INSERT INTO epreuves (name, response_type, category, default_points, timer_enabled, timer_seconds, host_note, mode_settings, description) VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?)');
const updateEpreuveStmt = db.prepare('UPDATE epreuves SET name=?, response_type=?, category=?, default_points=?, timer_enabled=?, timer_seconds=?, host_note=?, mode_settings=?, description=? WHERE id=?');
const deleteEpreuveStmt = db.prepare('DELETE FROM epreuves WHERE id=?');
const deleteQuestionsForEpreuveStmt = db.prepare('DELETE FROM questions WHERE epreuve_id=?');
const deleteScenarioEpreuvesForEpreuveStmt = db.prepare('DELETE FROM scenario_epreuves WHERE epreuve_id=?');

const listQuestionsForEpreuveStmt = db.prepare('SELECT * FROM questions WHERE epreuve_id=? ORDER BY order_index');
const nextOrderIndexStmt = db.prepare('SELECT COALESCE(MAX(order_index), -1) + 1 AS next FROM questions WHERE epreuve_id=?');
const insertQuestionStmt = db.prepare('INSERT INTO questions (epreuve_id, order_index, text, images, audio_path, video_path, qcm_options, qcm_correct_index, host_note, hint, media_url, media_start, teaser) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
const updateQuestionStmt = db.prepare('UPDATE questions SET text=?, images=?, audio_path=?, video_path=?, qcm_options=?, qcm_correct_index=?, host_note=?, hint=?, media_url=?, media_start=?, teaser=? WHERE id=?');
const updateQuestionOrderStmt = db.prepare('UPDATE questions SET order_index=? WHERE id=?');
const getQuestionStmt = db.prepare('SELECT * FROM questions WHERE id=?');
function cleanTags(raw) {
  let a = raw;
  if (typeof a === 'string') { try { a = JSON.parse(a); } catch (e) { a = a.split(','); } }
  if (!Array.isArray(a)) return [];
  const out = [];
  a.forEach((t) => { const v = String(t || '').trim().replace(/\s+/g, ' ').slice(0, 30); if (v && !out.some((x) => x.toLowerCase() === v.toLowerCase())) out.push(v); });
  return out.slice(0, 12);
}
const setTagsStmt = db.prepare('UPDATE epreuves SET tags=? WHERE id=?');
const setDifficultyStmt = db.prepare('UPDATE questions SET difficulty=? WHERE id=?');
const cleanDifficulty = (v) => { const n = parseInt(v, 10); return n >= 1 && n <= 3 ? n : null; };
const setLinkExtrasStmt = db.prepare('UPDATE scenario_epreuves SET duration_override=?, pick_count=?, vote_group=?, vote_last=? WHERE id=?');
const cleanPosInt = (v, max) => { const n = parseInt(v, 10); return n > 0 ? Math.min(max, n) : null; };
const deleteQuestionStmt = db.prepare('DELETE FROM questions WHERE id=?');

function parseQuestionRow(q) {
  return {
    ...q,
    images: q.images ? JSON.parse(q.images) : [],
    qcm_options: q.qcm_options ? JSON.parse(q.qcm_options) : null
  };
}


// Lien YouTube/Spotify d'une question : normalise en lien canonique, ou null si absent/invalide.
function normalizeMedia(url, start) {
  const p = url ? playlist.parseMediaUrl(url) : null;
  if (!p || (p.kind === 'playlist' || p.kind === 'album')) return { url: null, start: null };
  return { url: playlist.canonicalUrl(p), start: p.provider === 'youtube' ? Math.max(0, parseInt(start, 10) || 0) : null };
}

function shuffled(a) {
  const r = a.slice();
  for (let i = r.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [r[i], r[j]] = [r[j], r[i]]; }
  return r;
}

// Cree une epreuve complete (une question par morceau) depuis une playlist YouTube ou Spotify.
// Corps : url, name?, response_type?, default_points?, timer_seconds?, limit?, shuffle?,
// start ('zero' | 'random' | secondes), question_text?, dry_run? (n'enregistre rien, renvoie les morceaux).
app.post('/api/import-playlist', async (req, res) => {
  const b = req.body || {};
  try {
    const pl = await playlist.fetchPlaylist(b.url);
    let tracks = b.shuffle ? shuffled(pl.tracks) : pl.tracks;
    const limit = Math.min(Math.max(parseInt(b.limit, 10) || 0, 0), 200);
    if (limit) tracks = tracks.slice(0, limit);
    if (b.dry_run) return res.json({ name: pl.name, total: pl.tracks.length, tracks });
    const responseType = ['buzzer', 'qcm', 'direct'].includes(b.response_type) ? b.response_type : 'buzzer';
    const label = (t) => (t.artist ? t.artist + ' — ' : '') + t.title;
    const epreuveId = Number(insertEpreuveStmt.run(
      (b.name || pl.name).toString().slice(0, 120), responseType, 'Musique', Number(b.default_points) || 10,
      1, Number(b.timer_seconds) || 30, null, null
    ).lastInsertRowid);
    const questionText = (b.question_text || 'Quel est ce morceau ?').toString();
    tracks.forEach((t, i) => {
      const p = playlist.parseMediaUrl(t.url);
      let start = 0;
      if (p.provider === 'youtube') {
        if (b.start === 'random' && t.duration > 60) start = Math.floor(t.duration * (0.15 + Math.random() * 0.4));
        else if (Number(b.start) > 0) start = Math.min(Number(b.start), Math.max(0, (t.duration || 1e9) - 20));
      }
      let options = null, correct = null;
      if (responseType === 'qcm') {
        const others = shuffled(tracks.filter((o) => o !== t)).slice(0, 3).map(label);
        options = shuffled([label(t), ...others]);
        correct = options.indexOf(label(t));
      }
      insertQuestionStmt.run(
        epreuveId, i, questionText, '[]', null, null,
        options ? JSON.stringify(options) : null, correct,
        label(t), null, playlist.canonicalUrl(p), p.provider === 'youtube' ? start : null, null
      );
    });
    res.json({ id: epreuveId, name: pl.name, count: tracks.length });
  } catch (e) {
    res.status(400).json({ error: e.message || 'Import impossible' });
  }
});

function cleanDescription(d) { return typeof d === 'string' && d.trim() ? d.trim().slice(0, 500) : null; }

app.get('/api/epreuves', (req, res) => {
  const epreuves = listEpreuvesStmt.all();
  res.json(epreuves.map((e) => ({ ...e, mode_settings: gm.normalizeModeSettings(e.mode_settings), questions: listQuestionsForEpreuveStmt.all(e.id).map(parseQuestionRow) })));
});

app.post('/api/epreuves', (req, res) => {
  const { name, response_type, category, default_points, timer_enabled, timer_seconds, host_note, mode_settings, description } = req.body || {};
  if (!name || !['buzzer', 'qcm', 'direct'].includes(response_type)) return res.status(400).json({ error: 'invalid' });
  const id = insertEpreuveStmt.run(
    name, response_type, category || null, Number(default_points) || 10,
    timer_enabled ? 1 : 0, Number(timer_seconds) || 30, host_note || null,
    JSON.stringify(gm.normalizeModeSettings(mode_settings)), cleanDescription(description)
  ).lastInsertRowid;
  if (req.body.tags !== undefined) setTagsStmt.run(JSON.stringify(cleanTags(req.body.tags)), id);
  res.json({ id });
});

app.put('/api/epreuves/:id', (req, res) => {
  const { name, response_type, category, default_points, timer_enabled, timer_seconds, host_note, mode_settings, description } = req.body || {};
  // Sans mode_settings dans la requete (ancien client), on conserve les reglages existants.
  const existing = db.prepare('SELECT mode_settings FROM epreuves WHERE id=?').get(req.params.id);
  const modeJson = JSON.stringify(gm.normalizeModeSettings(mode_settings !== undefined ? mode_settings : (existing && existing.mode_settings)));
  updateEpreuveStmt.run(
    name, response_type, category || null, Number(default_points) || 10,
    timer_enabled ? 1 : 0, Number(timer_seconds) || 30, host_note || null, modeJson,
    description === undefined ? ((db.prepare('SELECT description FROM epreuves WHERE id=?').get(req.params.id) || {}).description || null) : cleanDescription(description),
    req.params.id
  );
  if (req.body && req.body.tags !== undefined) setTagsStmt.run(JSON.stringify(cleanTags(req.body.tags)), req.params.id);
  res.json({ ok: true });
});

app.delete('/api/epreuves/:id', (req, res) => {
  const epName = (db.prepare('SELECT name FROM epreuves WHERE id = ?').get(req.params.id) || {}).name;
  if (epName) trashSave('epreuve ' + epName, { epreuves: [Number(req.params.id)] });
  deleteQuestionsForEpreuveStmt.run(req.params.id);
  deleteScenarioEpreuvesForEpreuveStmt.run(req.params.id);
  deleteEpreuveStmt.run(req.params.id);
  res.json({ ok: true });
});

app.post('/api/epreuves/:id/questions', (req, res) => {
  const { text, images, audio_path, video_path, qcm_options, qcm_correct_index, host_note, hint, media_url, media_start, teaser } = req.body || {};
  const media = normalizeMedia(media_url, media_start);
  const showVideo = req.body && req.body.media_show ? 1 : 0;
  const orderIndex = nextOrderIndexStmt.get(req.params.id).next;
  const id = insertQuestionStmt.run(
    req.params.id, orderIndex, text || null,
    JSON.stringify(images || []), audio_path || null, video_path || null,
    qcm_options ? JSON.stringify(qcm_options) : null,
    typeof qcm_correct_index === 'number' ? qcm_correct_index : null,
    host_note || null, hint || null, media.url, media.start, (teaser || '').trim() || null
  ).lastInsertRowid;
  if (req.body && req.body.difficulty !== undefined) setDifficultyStmt.run(cleanDifficulty(req.body.difficulty), id);
  if (showVideo) db.prepare('UPDATE questions SET media_show=1 WHERE id=?').run(id);
  res.json({ id });
});

app.put('/api/questions/:id', (req, res) => {
  const { text, images, audio_path, video_path, qcm_options, qcm_correct_index, host_note, hint, media_url, media_start, teaser } = req.body || {};
  const media = normalizeMedia(media_url, media_start);
  updateQuestionStmt.run(
    text || null, JSON.stringify(images || []), audio_path || null, video_path || null,
    qcm_options ? JSON.stringify(qcm_options) : null,
    typeof qcm_correct_index === 'number' ? qcm_correct_index : null,
    host_note || null, hint || null, media.url, media.start, (teaser || '').trim() || null,
    req.params.id
  );
  if (req.body && req.body.difficulty !== undefined) setDifficultyStmt.run(cleanDifficulty(req.body.difficulty), req.params.id);
  db.prepare('UPDATE questions SET media_show=? WHERE id=?').run(req.body && req.body.media_show && media.url ? 1 : 0, req.params.id);
  res.json({ ok: true });
});

// Echange l'order_index de deux questions voisines (boutons monter/descendre).
app.post('/api/questions/:id/move', (req, res) => {
  const { direction } = req.body || {};
  const question = getQuestionStmt.get(req.params.id);
  if (!question) return res.status(404).json({ error: 'not found' });
  const siblings = listQuestionsForEpreuveStmt.all(question.epreuve_id);
  const pos = siblings.findIndex((q) => q.id === question.id);
  const swapPos = direction === 'up' ? pos - 1 : pos + 1;
  if (swapPos < 0 || swapPos >= siblings.length) return res.json({ ok: true });
  const other = siblings[swapPos];
  updateQuestionOrderStmt.run(other.order_index, question.id);
  updateQuestionOrderStmt.run(question.order_index, other.id);
  res.json({ ok: true });
});

app.delete('/api/questions/:id', (req, res) => {
  deleteQuestionStmt.run(req.params.id);
  res.json({ ok: true });
});

// Reordonnancement complet (glisser-deposer cote gestionnaire) : plus pratique
// qu'une suite d'appels a /move (qui ne fait qu'un echange avec le voisin) -
// on recoit l'ordre final voulu et on ecrit order_index = position dans le
// tableau recu, pour chaque question de l'epreuve.
app.post('/api/epreuves/:id/questions/reorder', (req, res) => {
  const { orderedIds } = req.body || {};
  if (!Array.isArray(orderedIds)) return res.status(400).json({ error: 'invalid' });
  const siblings = listQuestionsForEpreuveStmt.all(req.params.id);
  const validIds = new Set(siblings.map((q) => q.id));
  if (orderedIds.length !== siblings.length || !orderedIds.every((id) => validIds.has(id))) {
    return res.status(400).json({ error: 'orderedIds must match the epreuve questions exactly' });
  }
  orderedIds.forEach((id, index) => updateQuestionOrderStmt.run(index, id));
  res.json({ ok: true });
});

// ---- Scenarios ----
const listScenariosStmt = db.prepare('SELECT * FROM scenarios ORDER BY id');
const getScenarioStmt = db.prepare('SELECT * FROM scenarios WHERE id=?');
const insertScenarioStmt = db.prepare('INSERT INTO scenarios (name, show_menu_on_display, vote_settings, fx_rules, description) VALUES (?, ?, ?, ?, ?)');
const updateScenarioStmt = db.prepare('UPDATE scenarios SET name=?, show_menu_on_display=?, vote_settings=?, fx_rules=?, description=? WHERE id=?');
const deleteScenarioStmt = db.prepare('DELETE FROM scenarios WHERE id=?');
const deleteScenarioEpreuvesStmt = db.prepare('DELETE FROM scenario_epreuves WHERE scenario_id=?');
const insertScenarioEpreuveStmt = db.prepare('INSERT INTO scenario_epreuves (scenario_id, epreuve_id, order_index, response_type_override, default_points_override, mode_override) VALUES (?,?,?,?,?,?)');
const listScenarioEpreuvesStmt = db.prepare(`
  SELECT se.*, e.name AS epreuve_name, e.response_type AS epreuve_response_type,
         e.default_points AS epreuve_default_points, e.category AS epreuve_category,
         e.timer_enabled AS epreuve_timer_enabled, e.timer_seconds AS epreuve_timer_seconds,
         e.host_note AS epreuve_host_note, e.description AS epreuve_description, e.mode_settings AS epreuve_mode_settings
  FROM scenario_epreuves se
  JOIN epreuves e ON e.id = se.epreuve_id
  WHERE se.scenario_id = ?
  ORDER BY se.order_index
`);

// Reglages du vote "epreuve suivante" propres a un scenario (colonne JSON) :
// auto = propose le vote automatiquement au retour au menu apres une epreuve ;
// count = nombre d'epreuves proposees, tirees au hasard (0 = toutes les restantes) ;
// duration = secondes (0 = jusqu'a la cloture manuelle) ; live = scores visibles
// pendant le vote ; autoLaunch = lance l'epreuve gagnante apres quelques secondes.
// Scenario autonome (sans animateur) : reglages stockes dans vote_settings.autopilot.
// readySeconds = attente maximale des equipes avant de demarrer quand tout le monde n'est pas pret (0 = illimitee) ;
// questionSeconds = temps de reponse par defaut d'une question QCM sans minuteur ; revealSeconds = pause apres la bonne reponse ;
// recapSeconds = duree du bilan entre deux epreuves ; decisionSeconds = duree de l'annonce joker/pari.
function normalizeAutopilot(raw) {
  const src = raw && typeof raw === 'object' ? raw : {};
  const toInt = (v, min, max, fallback) => { const n = parseInt(v, 10); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback; };
  return {
    enabled: !!src.enabled,
    readySeconds: toInt(src.readySeconds, 0, 600, 60),
    questionSeconds: toInt(src.questionSeconds, 3, 300, 20),
    revealSeconds: toInt(src.revealSeconds, 1, 60, 6),
    recapSeconds: toInt(src.recapSeconds, 1, 120, 12),
    decisionSeconds: toInt(src.decisionSeconds, 5, 120, 20)
  };
}
function normalizeVoteSettings(raw) {
  let src = raw;
  if (typeof src === 'string') { try { src = JSON.parse(src); } catch (e) { src = null; } }
  src = src && typeof src === 'object' ? src : {};
  const toInt = (v, min, max, fallback) => {
    const n = parseInt(v, 10);
    return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
  };
  return {
    auto: !!src.auto,
    count: toInt(src.count, 0, 8, 0),
    duration: toInt(src.duration, 0, 600, 30),
    live: !!src.live,
    autoLaunch: !!src.autoLaunch,
    stepLaunch: src.stepLaunch === 'auto' ? 'auto' : 'manual', // etapes de vote : ouvertes par l'animateur ou d'elles-memes
    lastOnly: !!src.lastOnly, // vote libre reserve aux equipes ayant le moins de points
    autopilot: normalizeAutopilot(src.autopilot)
  };
}

function overrideJson(raw) {
  const o = gm.sanitizeOverride(raw);
  return o ? JSON.stringify(o) : null;
}

app.get('/api/scenarios', (req, res) => {
  const scenarios = listScenariosStmt.all();
  res.json(scenarios.map((s) => ({
    ...s,
    vote_settings: normalizeVoteSettings(s.vote_settings),
    fx_rules: fxMod.normalizeRules(s.fx_rules),
    epreuves: listScenarioEpreuvesStmt.all(s.id).map((se) => ({
      ...se,
      mode_override: gm.sanitizeOverride(se.mode_override),
      epreuve_mode_settings: gm.normalizeModeSettings(se.epreuve_mode_settings)
    }))
  })));
});

app.post('/api/scenarios', (req, res) => {
  const { name, epreuves, show_menu_on_display, vote_settings, fx_rules, description } = req.body || {};
  if (!name) return res.status(400).json({ error: 'invalid' });
  const id = insertScenarioStmt.run(name, show_menu_on_display === false ? 0 : 1, JSON.stringify(normalizeVoteSettings(vote_settings)), JSON.stringify(fxMod.normalizeRules(fx_rules)), cleanDescription(description)).lastInsertRowid;
  (epreuves || []).forEach((e, i) => {
    const lid = insertScenarioEpreuveStmt.run(id, e.epreuve_id, i, e.response_type_override || null, e.default_points_override || null, overrideJson(e.mode_override)).lastInsertRowid;
    setLinkExtrasStmt.run(cleanPosInt(e.duration_override, 600), cleanPosInt(e.pick_count, 500), cleanPosInt(e.vote_group, 1000), e.vote_last ? 1 : 0, lid);
  });
  res.json({ id });
});

app.put('/api/scenarios/:id', (req, res) => {
  const { name, epreuves, show_menu_on_display, vote_settings, fx_rules, description } = req.body || {};
  // Sans vote_settings dans la requete (ancien client), on conserve les reglages existants.
  const existing = getScenarioStmt.get(req.params.id);
  const voteJson = JSON.stringify(normalizeVoteSettings(vote_settings !== undefined ? vote_settings : (existing && existing.vote_settings)));
  const fxJson = JSON.stringify(fxMod.normalizeRules(fx_rules !== undefined ? fx_rules : (existing && existing.fx_rules)));
  updateScenarioStmt.run(name, show_menu_on_display === false ? 0 : 1, voteJson, fxJson, description === undefined ? ((existing && existing.description) || null) : cleanDescription(description), req.params.id);
  deleteScenarioEpreuvesStmt.run(req.params.id);
  (epreuves || []).forEach((e, i) => {
    const lid = insertScenarioEpreuveStmt.run(req.params.id, e.epreuve_id, i, e.response_type_override || null, e.default_points_override || null, overrideJson(e.mode_override)).lastInsertRowid;
    setLinkExtrasStmt.run(cleanPosInt(e.duration_override, 600), cleanPosInt(e.pick_count, 500), cleanPosInt(e.vote_group, 1000), e.vote_last ? 1 : 0, lid);
  });
  res.json({ ok: true });
});

// Fichiers de /uploads encore references (questions, effets d'ecran) : sert a nettoyer les medias devenus orphelins.
function usedUploadNames() {
  const used = new Set();
  const add = (url) => { if (typeof url === 'string' && /^\/uploads\//.test(url)) used.add(path.basename(url)); };
  db.prepare('SELECT images, audio_path, video_path FROM questions').all().forEach((q) => {
    try { JSON.parse(q.images || '[]').forEach(add); } catch (e) { /* ignore */ }
    add(q.audio_path); add(q.video_path);
  });
  db.prepare('SELECT media, sound FROM fx_library').all().forEach((r) => { add(r.media); add(r.sound); });
  return used;
}
// DELETE /api/scenarios/:id?withEpreuves=1 : supprime aussi les epreuves qui ne servent QUE dans ce scenario
// (celles utilisees par un autre scenario sont conservees), leurs questions et leurs medias devenus orphelins.
app.delete('/api/scenarios/:id', (req, res) => {
  const id = Number(req.params.id);
  const scName = (db.prepare('SELECT name FROM scenarios WHERE id = ?').get(id) || {}).name;
  if (scName) trashSave('scenario ' + scName, { scenarios: [id] });
  const result = { ok: true, deletedEpreuves: [], keptEpreuves: [], deletedMedias: 0 };
  let candidateMedias = [];
  if (req.query.withEpreuves === '1') {
    const ids = [...new Set(listScenarioEpreuvesStmt.all(id).map((se) => se.epreuve_id))];
    ids.forEach((epId) => {
      const name = (db.prepare('SELECT name FROM epreuves WHERE id = ?').get(epId) || {}).name;
      const elsewhere = db.prepare('SELECT 1 FROM scenario_epreuves WHERE epreuve_id = ? AND scenario_id <> ?').get(epId, id);
      if (elsewhere) { result.keptEpreuves.push(name); return; }
      db.prepare('SELECT images, audio_path, video_path FROM questions WHERE epreuve_id = ?').all(epId).forEach((q) => {
        try { candidateMedias.push(...JSON.parse(q.images || '[]')); } catch (e) { /* ignore */ }
        candidateMedias.push(q.audio_path, q.video_path);
      });
      deleteQuestionsForEpreuveStmt.run(epId);
      deleteScenarioEpreuvesForEpreuveStmt.run(epId);
      deleteEpreuveStmt.run(epId);
      result.deletedEpreuves.push(name);
    });
  }
  deleteScenarioEpreuvesStmt.run(id);
  deleteScenarioStmt.run(id);
  if (candidateMedias.length) {
    const used = usedUploadNames();
    new Set(candidateMedias.filter((u) => typeof u === 'string' && /^\/uploads\/[\w.\-]+$/.test(u))).forEach((u) => {
      const name = path.basename(u);
      if (used.has(name)) return;
      try { fs.unlinkSync(path.join(uploadsDir, name)); result.deletedMedias++; } catch (e) { /* deja absent */ }
    });
  }
  res.json(result);
});

// ---- Upload de medias (questions) ----
const uploadsDir = path.join(__dirname, 'public', 'uploads');
if (!fs.existsSync(uploadsDir)) fs.mkdirSync(uploadsDir, { recursive: true });
// Extensions media acceptees : jamais de .html / .svg / .js (un fichier servi en text/html sur l'origine de la
// passerelle serait executable par le navigateur de n'importe quel visiteur).
const UPLOAD_EXT = new Set(['.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.mp4', '.webm', '.mov', '.m4v']);
const upload = multer({
  storage: multer.diskStorage({
    destination: uploadsDir,
    filename: (req, file, cb) => cb(null, crypto.randomUUID() + path.extname(file.originalname).toLowerCase())
  }),
  fileFilter: (req, file, cb) => {
    if (UPLOAD_EXT.has(path.extname(file.originalname).toLowerCase())) return cb(null, true);
    cb(Object.assign(new Error('Type de fichier non autorise (images, audio et video uniquement).'), { status: 415 }));
  },
  limits: { fileSize: 200 * 1024 * 1024 } // 200 Mo, large pour de la video
});
app.post('/api/upload', (req, res, next) => upload.single('file')(req, res, (err) => {
  if (err) return res.status(err.status || 400).json({ error: err.message });
  next();
}), (req, res) => {
  if (!req.file) return res.status(400).json({ error: 'no file' });
  res.json({ url: '/uploads/' + req.file.filename });
});

// ---- Normalisation du volume audio (ffmpeg, optionnel) ----
const { spawn, spawnSync } = require('child_process');
const hasFfmpeg = (() => { try { return spawnSync('ffmpeg', ['-version'], { timeout: 5000 }).status === 0; } catch (e) { return false; } })();
app.get('/api/capabilities', (req, res) => res.json({ ffmpeg: hasFfmpeg }));
// POST /api/normalize-audio { url: '/uploads/x.mp3' } : cree une copie normalisee (EBU R128, -16 LUFS) et renvoie son url.
app.post('/api/normalize-audio', (req, res) => {
  if (!hasFfmpeg) return res.status(501).json({ error: 'ffmpeg n\'est pas installe sur le serveur' });
  const url = String((req.body && req.body.url) || '');
  const m = /^\/uploads\/([\w.\-]+)$/.exec(url);
  if (!m) return res.status(400).json({ error: 'Seuls les fichiers envoyes (/uploads) peuvent etre normalises' });
  const src = path.join(uploadsDir, m[1]);
  if (!fs.existsSync(src)) return res.status(404).json({ error: 'Fichier introuvable' });
  const outName = crypto.randomUUID() + '.mp3';
  const out = path.join(uploadsDir, outName);
  const p = spawn('ffmpeg', ['-y', '-i', src, '-vn', '-af', 'loudnorm=I=-16:TP=-1.5:LRA=11', '-codec:a', 'libmp3lame', '-q:a', '3', out], { stdio: 'ignore' });
  const timer = setTimeout(() => p.kill('SIGKILL'), 120000);
  p.on('error', () => { clearTimeout(timer); res.status(500).json({ error: 'ffmpeg a echoue' }); });
  p.on('close', (code) => {
    clearTimeout(timer);
    if (code === 0 && fs.existsSync(out)) res.json({ url: '/uploads/' + outName });
    else { try { fs.unlinkSync(out); } catch (e) { /* ignore */ } res.status(500).json({ error: 'Normalisation impossible' }); }
  });
});

// ---- Banque de sons (Freesound) : cle cote serveur (FREESOUND_API_KEY ou saisie dans l'app), licence CC0 uniquement ----
// Le son choisi est telecharge (apercu MP3) dans les medias : il marche ensuite sans internet et part dans les exports ZIP.
// FREESOUND_API_BASE sert uniquement aux tests.
function freesoundKey() {
  if (process.env.FREESOUND_API_KEY) return process.env.FREESOUND_API_KEY;
  const row = getSettingStmt.get('freesound_api_key');
  return row && row.value ? row.value : '';
}
const freesoundBase = () => (process.env.FREESOUND_API_BASE || 'https://freesound.org').replace(/\/+$/, '');
const freesoundHostOk = (u) => {
  try {
    const h = new URL(u);
    if (h.host === new URL(freesoundBase()).host) return true;
    return h.protocol === 'https:' && /(^|\.)freesound\.org$/.test(h.hostname);
  } catch (e) { return false; }
};
app.get('/api/freesound-key', (req, res) => {
  res.json({ configured: !!freesoundKey(), source: process.env.FREESOUND_API_KEY ? 'env' : (freesoundKey() ? 'app' : null) });
});
app.put('/api/freesound-key', (req, res) => {
  if (process.env.FREESOUND_API_KEY) return res.status(409).json({ error: 'La clé est imposée par la variable FREESOUND_API_KEY du serveur.', configured: true, source: 'env' });
  const key = String((req.body && req.body.key) || '').trim();
  if (key && !/^[A-Za-z0-9_-]{8,64}$/.test(key)) return res.status(400).json({ error: 'Clé invalide (lettres et chiffres uniquement).' });
  setSettingStmt.run('freesound_api_key', key);
  res.json({ configured: !!key, source: key ? 'app' : null });
});
const FS_CC0 = 'license:"Creative Commons 0"';
app.get('/api/sound-search', async (req, res) => {
  const key = freesoundKey();
  if (!key) return res.json({ configured: false, results: [] });
  const q = String(req.query.q || '').trim().slice(0, 80);
  if (!q) return res.json({ configured: true, results: [], next: null });
  const page = Math.max(1, Math.min(50, parseInt(req.query.page, 10) || 1));
  const params = new URLSearchParams({ query: q, filter: FS_CC0 + ' duration:[0.2 TO 20]', fields: 'id,name,duration,username,previews', page_size: '15', page: String(page), token: key });
  try {
    const r = await fetch(freesoundBase() + '/apiv2/search/text/?' + params, { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return res.status(502).json({ configured: true, error: r.status === 401 || r.status === 403 ? 'Clé Freesound refusée.' : r.status === 429 ? 'Quota Freesound atteint, réessayez plus tard.' : 'Freesound a répondu une erreur (' + r.status + ').', results: [] });
    const body = await r.json();
    const results = (Array.isArray(body.results) ? body.results : []).map((x) => {
      const pv = (x.previews || {})['preview-hq-mp3'] || (x.previews || {})['preview-lq-mp3'];
      return freesoundHostOk(pv) ? { id: Number(x.id), name: String(x.name || '').slice(0, 80), duration: Math.round((Number(x.duration) || 0) * 10) / 10, author: String(x.username || '').slice(0, 40), preview: pv } : null;
    }).filter(Boolean);
    res.json({ configured: true, results, next: body.next ? page + 1 : null });
  } catch (e) {
    res.status(502).json({ configured: true, error: 'Freesound est injoignable (connexion internet ?).', results: [] });
  }
});
// Telecharge un son choisi dans les medias. Le serveur relit lui-meme la fiche du son (licence CC0 verifiee, aucune URL fournie par le client).
app.post('/api/sound-import', async (req, res) => {
  const key = freesoundKey();
  if (!key) return res.status(400).json({ error: 'Clé Freesound manquante.' });
  const id = parseInt(req.body && req.body.id, 10);
  if (!Number.isInteger(id) || id <= 0) return res.status(400).json({ error: 'Identifiant de son invalide.' });
  try {
    const r = await fetch(freesoundBase() + '/apiv2/sounds/' + id + '/?' + new URLSearchParams({ fields: 'id,name,license,previews', token: key }), { signal: AbortSignal.timeout(8000) });
    if (!r.ok) return res.status(502).json({ error: 'Son introuvable sur Freesound.' });
    const info = await r.json();
    if (!/publicdomain\/zero|\/zero\//i.test(String(info.license || ''))) return res.status(403).json({ error: 'Ce son n\'est pas sous licence CC0.' });
    const pv = (info.previews || {})['preview-hq-mp3'] || (info.previews || {})['preview-lq-mp3'];
    if (!freesoundHostOk(pv)) return res.status(502).json({ error: 'Aperçu indisponible.' });
    const a = await fetch(pv, { signal: AbortSignal.timeout(15000), headers: { 'User-Agent': 'Mozilla/5.0 (compatible; BigTeamQuiz)', Accept: 'audio/mpeg,audio/*;q=0.9,*/*;q=0.5' } });
    if (!a.ok) return res.status(502).json({ error: 'Téléchargement impossible (HTTP ' + a.status + ').', preview: pv });
    const buf = Buffer.from(await a.arrayBuffer());
    if (!buf.length || buf.length > 8 * 1024 * 1024) return res.status(502).json({ error: 'Fichier audio invalide.', preview: pv });
    // Un vrai MP3 commence par une etiquette ID3 ou par une synchro de trame MPEG (0xFFEx) : sinon on a recu une page d'erreur.
    const isMp3 = buf.slice(0, 3).toString('latin1') === 'ID3' || (buf[0] === 0xFF && (buf[1] & 0xE0) === 0xE0);
    if (!isMp3) return res.status(502).json({ error: 'Freesound n\'a pas renvoyé un fichier audio valide.', preview: pv });
    const name = crypto.randomUUID() + '.mp3';
    fs.writeFileSync(path.join(uploadsDir, name), buf);
    res.json({ url: '/uploads/' + name, name: String(info.name || '').slice(0, 60) });
  } catch (e) {
    res.status(502).json({ error: 'Freesound est injoignable (connexion internet ?).' });
  }
});

// ---- Export / import d'epreuves et de scenarios (archive ZIP : quiz.json + medias/) ----
const transfer = transferFactory.create({
  db, gm, fx: fxMod, uploadsDir, frontRoot: path.join(__dirname, '..'), normalizeVoteSettings, normalizeMedia, uploadExt: UPLOAD_EXT
});
// ---- Corbeille : copie de securite (archive ZIP avec medias) avant toute suppression ou mise a jour par import ----
const trashDir = path.join(dataDir, 'trash');
const TRASH_KEEP_MS = 30 * 24 * 3600 * 1000;
function trashSave(label, selection) {
  try {
    const { zip } = transfer.buildExport(selection);
    if (!fs.existsSync(trashDir)) fs.mkdirSync(trashDir, { recursive: true });
    const slug = String(label || 'element').normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-zA-Z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 40) || 'element';
    const file = new Date().toISOString().replace(/[:.]/g, '-') + '__' + slug + '.zip';
    fs.writeFileSync(path.join(trashDir, file), zip);
    fs.readdirSync(trashDir).forEach((f) => {
      const p = path.join(trashDir, f);
      try { if (Date.now() - fs.statSync(p).mtimeMs > TRASH_KEEP_MS) fs.unlinkSync(p); } catch (e) { /* ignore */ }
    });
    return file;
  } catch (e) { console.error('Corbeille : sauvegarde impossible', e.message); return null; }
}
const TRASH_FILE_RE = /^[\w.\-]+\.zip$/;
app.get('/api/trash', (req, res) => {
  if (!fs.existsSync(trashDir)) return res.json([]);
  res.json(fs.readdirSync(trashDir).filter((f) => TRASH_FILE_RE.test(f)).map((f) => {
    const st = fs.statSync(path.join(trashDir, f));
    return { file: f, label: f.split('__')[1].replace(/\.zip$/, '').replace(/-/g, ' '), at: st.mtime.toISOString(), size: st.size };
  }).sort((a, b) => b.at.localeCompare(a.at)));
});
app.post('/api/trash/:file/restore', (req, res) => {
  if (!TRASH_FILE_RE.test(req.params.file)) return res.status(400).json({ error: 'Nom invalide' });
  const p = path.join(trashDir, req.params.file);
  if (!fs.existsSync(p)) return res.status(404).json({ error: 'Introuvable' });
  try { res.json(transfer.runImport(fs.readFileSync(p), { conflict: 'replace' })); }
  catch (e) { res.status(400).json({ error: e.message || 'Restauration impossible' }); }
});
app.delete('/api/trash/:file', (req, res) => {
  if (!TRASH_FILE_RE.test(req.params.file)) return res.status(400).json({ error: 'Nom invalide' });
  try { fs.unlinkSync(path.join(trashDir, req.params.file)); } catch (e) { /* deja absent */ }
  res.json({ ok: true });
});

// GET /api/export?epreuves=1,2&scenarios=3  (sans parametre : tout) -> archive .zip
app.get('/api/export', (req, res) => {
  const ids = (v) => String(v || '').split(',').map(Number).filter((n) => n > 0);
  const sel = (req.query.epreuves || req.query.scenarios) ? { epreuves: ids(req.query.epreuves), scenarios: ids(req.query.scenarios) } : { all: true };
  try {
    const { zip, counts } = transfer.buildExport(sel);
    res.set({ 'Content-Type': 'application/zip', 'Content-Disposition': 'attachment; filename="quiz-export.zip"', 'X-Export-Counts': JSON.stringify(counts) });
    res.send(zip);
  } catch (e) { res.status(500).json({ error: e.message }); }
});
// POST /api/import?dry=1&conflict=skip|copy|replace : corps = archive .zip (ou .json) brut. dry=1 : simulation, rien n'est ecrit.
app.post('/api/import', express.raw({ type: () => true, limit: '600mb' }), (req, res) => {
  if (!Buffer.isBuffer(req.body) || !req.body.length) return res.status(400).json({ error: 'Aucun fichier recu' });
  try {
    const conflict = ['copy', 'replace'].includes(req.query.conflict) ? req.query.conflict : 'skip';
    if (conflict === 'replace' && req.query.dry !== '1') {
      const preview = transfer.runImport(req.body, { dry: true, conflict });
      const epNames = preview.epreuves.replaced || [], scNames = preview.scenarios.replaced || [];
      const idsOf = (table, names) => names.map((n) => (db.prepare('SELECT id FROM ' + table + ' WHERE name = ?').get(n) || {}).id).filter(Boolean);
      const sel = { epreuves: idsOf('epreuves', epNames), scenarios: idsOf('scenarios', scNames) };
      if (sel.epreuves.length || sel.scenarios.length) trashSave('avant mise a jour', sel);
    }
    res.json(transfer.runImport(req.body, { dry: req.query.dry === '1', conflict: ['copy', 'replace'].includes(req.query.conflict) ? req.query.conflict : 'skip' }));
  } catch (e) { res.status(400).json({ error: e.message || 'Import impossible' }); }
});

// Mot de passe unique pour l'ecran gestionnaire (pas de comptes individuels :
// un seul secret partage, adapte a un usage ponctuel/soiree - voir
// server/README.md). A definir via la variable d'environnement
// MANAGER_PASSWORD en production ; valeur par defaut uniquement pour les
// tests locaux, a changer avant un vrai evenement.
// Valeur de secours tant qu'aucun mot de passe n'a ete defini depuis
// l'interface (voir POST /api/change-password, qui ecrit dans settings et
// prend le pas des cet instant). A definir via la variable d'environnement
// MANAGER_PASSWORD au premier deploiement ; valeur par defaut uniquement pour
// les tests locaux, a changer avant un vrai evenement (ou simplement changee
// une fois depuis l'ecran gestionnaire une fois deployee).
const MANAGER_PASSWORD = process.env.MANAGER_PASSWORD || null; // plus de mot de passe par defaut (il etait public dans ce depot)
const getSettingStmt = db.prepare('SELECT value FROM settings WHERE key = ?');
const setSettingStmt = db.prepare('INSERT INTO settings (key, value) VALUES (?, ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value');

// scrypt (module natif crypto, aucune dependance npm) : le mot de passe
// change depuis l'interface n'est jamais stocke en clair, seulement son
// empreinte salee. timingSafeEqual pour la comparaison finale, afin qu'un
// attaquant ne puisse pas deduire des bytes corrects a partir du temps de
// reponse (les deux buffers sont toujours de meme longueur ici : sortie fixe
// de scryptSync convertie en hex).
function hashPassword(password) {
  const salt = crypto.randomBytes(16).toString('hex');
  const hash = crypto.scryptSync(password, salt, 64).toString('hex');
  return salt + ':' + hash;
}
function verifyHashedPassword(password, stored) {
  const [salt, hash] = stored.split(':');
  if (!salt || !hash) return false;
  const candidate = crypto.scryptSync(password, salt, 64).toString('hex');
  return crypto.timingSafeEqual(Buffer.from(hash, 'hex'), Buffer.from(candidate, 'hex'));
}
function checkManagerPassword(password) {
  if (typeof password !== 'string') return false;
  const stored = getSettingStmt.get('manager_password_hash');
  if (stored && stored.value) return verifyHashedPassword(password, stored.value);
  if (!MANAGER_PASSWORD) return false;
  const a = crypto.createHash('sha256').update(password).digest();
  const b = crypto.createHash('sha256').update(MANAGER_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b); // pas encore change depuis l'interface
}

// Limitation des tentatives par IP (login ET changement de mot de passe,
// meme compteur) : sans ca, rien n'empeche d'essayer des mots de passe en
// boucle jusqu'a tomber sur le bon. Verrouillage temporaire (pas permanent)
// apres plusieurs echecs, remis a zero des qu'une tentative reussit.
// Purement en memoire (pas besoin de survivre a un redemarrage pour cet
// usage ponctuel/soiree).
const loginAttemptsByIp = new Map(); // ip -> { count, lockedUntil }
const MAX_LOGIN_ATTEMPTS = 5;
const LOGIN_LOCKOUT_MS = 5 * 60 * 1000;
function isLoginLocked(ip) {
  const entry = loginAttemptsByIp.get(ip);
  return !!entry && entry.lockedUntil > Date.now();
}
function lockoutSecondsLeft(ip) {
  const entry = loginAttemptsByIp.get(ip);
  return entry ? Math.ceil((entry.lockedUntil - Date.now()) / 1000) : 0;
}
function recordFailedLoginAttempt(ip) {
  const entry = loginAttemptsByIp.get(ip) || { count: 0, lockedUntil: 0 };
  entry.count++;
  if (entry.count >= MAX_LOGIN_ATTEMPTS) {
    entry.lockedUntil = Date.now() + LOGIN_LOCKOUT_MS;
    entry.count = 0;
  }
  loginAttemptsByIp.set(ip, entry);
}

// Connexion centralisee de node-gateway : la passerelle pose req.gateway (cote serveur, dans le meme process) quand
// l'utilisateur y est connecte. Avec le droit « admin » sur cet outil (les animateurs), l'ecran gestionnaire passe
// la porte du mot de passe (204 sinon). Hors passerelle : toujours 204.
// ATTENTION : comme le mot de passe actuel, cette porte ne masque que l'interface ; elle ne protege pas les
// routes /api ni les evenements Socket.IO de pilotage (voir README, section Securite).
app.get('/api/auth/gateway', (req, res) => {
  if (!gatewayBridge.identity(req, 'admin')) return res.status(204).end();
  res.json({ ok: true });
});

// Premier demarrage sans MANAGER_PASSWORD ni mot de passe enregistre : on en genere un, affiche UNE fois dans la console
// (comme Phoenix Quest), au lieu de la valeur par defaut « quiz2024 » qui etait publique. Derriere la passerelle,
// l'animateur n'en a pas besoin (droit admin) ; en autonome, le noter puis le changer depuis l'ecran gestionnaire.
if (!MANAGER_PASSWORD && !getSettingStmt.get('manager_password_hash')) {
  const generated = crypto.randomBytes(9).toString('base64url');
  setSettingStmt.run('manager_password_hash', hashPassword(generated));
  console.log('========================================================');
  console.log(' Aucun mot de passe gestionnaire defini : mot de passe genere :');
  console.log(' ' + generated);
  console.log(' (a changer depuis l\'ecran gestionnaire, ou definir MANAGER_PASSWORD)');
  console.log('========================================================');
}

// Jeton animateur : derive d'un secret conserve en base. La connexion reussie (/api/login) le renvoie ; le gestionnaire
// le presente a chaque requete HTTP (en-tete X-Manager-Token) et a l'ouverture de sa socket. Changer le mot de passe
// renouvelle le secret : les anciens jetons ne valent plus rien. STRICT_CONTROL=0 coupe la protection (essais
// automatiques uniquement, sans effet derriere la passerelle).
function controlToken() {
  let row = getSettingStmt.get('control_token_secret');
  if (!row || !row.value) { setSettingStmt.run('control_token_secret', crypto.randomBytes(32).toString('hex')); row = getSettingStmt.get('control_token_secret'); }
  return crypto.createHmac('sha256', row.value).update('control').digest('hex');
}
function validControlToken(t) {
  if (typeof t !== 'string' || !/^[0-9a-f]{64}$/.test(t)) return false;
  return crypto.timingSafeEqual(Buffer.from(t), Buffer.from(controlToken()));
}
const STRICT_CONTROL = process.env.STRICT_CONTROL !== '0';
function isManagerRequest(req) {
  if (gatewayBridge.behindGateway(req)) { if (gatewayBridge.identity(req, 'admin')) return true; } else if (!STRICT_CONTROL) return true;
  return validControlToken(req.get('x-manager-token'));
}

// ---- Bibliotheque d'effets d'ecran ----
// Effets masques de la console de l'animateur (ils restent utilisables par les regles automatiques).
function fxRemoved() {
  try { const row = getSettingStmt.get('fx_builtin_removed'); const a = row && row.value ? JSON.parse(row.value) : []; return new Set((Array.isArray(a) ? a : []).filter((x) => fxMod.BUILTIN_BY_ID[x])); } catch (e) { return new Set(); }
}
function setFxRemoved(set) { setSettingStmt.run('fx_builtin_removed', JSON.stringify([...set])); }
app.post('/api/fx-restore', (req, res) => { setFxRemoved(new Set()); res.json({ removed: [] }); });
function fxConsoleHidden() {
  try { const row = getSettingStmt.get('fx_console_hidden'); const a = row && row.value ? JSON.parse(row.value) : []; return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(0, 200) : []; } catch (e) { return []; }
}
function fxConsoleOrder() {
  try { const row = getSettingStmt.get('fx_console_order'); const a = row && row.value ? JSON.parse(row.value) : []; return Array.isArray(a) ? a.filter((x) => typeof x === 'string').slice(0, 500) : []; } catch (e) { return []; }
}
app.put('/api/fx-console', (req, res) => {
  const b = req.body || {};
  const clean = (list, max) => [...new Set(list.filter((x) => typeof x === 'string' && x.length <= 60))].slice(0, max);
  if (b.hidden !== undefined && !Array.isArray(b.hidden)) return res.status(400).json({ error: 'hidden doit etre une liste' });
  if (b.order !== undefined && !Array.isArray(b.order)) return res.status(400).json({ error: 'order doit etre une liste' });
  if (b.hidden === undefined && b.order === undefined) return res.status(400).json({ error: 'hidden ou order attendu' });
  if (b.hidden !== undefined) setSettingStmt.run('fx_console_hidden', JSON.stringify(clean(b.hidden, 500)));
  if (b.order !== undefined) setSettingStmt.run('fx_console_order', JSON.stringify(clean(b.order, 500)));
  res.json({ hidden: fxConsoleHidden(), order: fxConsoleOrder() });
});
app.get('/api/fx', (req, res) => {
  res.json({
    events: fxMod.EVENTS, builtin: fxMod.BUILTIN, animations: fxMod.ANIMATIONS, jingles: fxMod.JINGLES, suggested: fxMod.SUGGESTED_RULES,
    hidden: fxConsoleHidden(), order: fxConsoleOrder(), removed: [...fxRemoved()],
    library: db.prepare('SELECT * FROM fx_library ORDER BY name').all().map((row) => Object.assign({ key: row.key }, fxRowToCustom(row) || { name: row.name }))
  });
});
function saveFx(key, body) {
  const c = fxMod.normalizeCustom(body);
  if (!c) return null;
  db.prepare('INSERT INTO fx_library (key, name, media, sound, animation, jingle, duration, caption) VALUES (?,?,?,?,?,?,?,?) ON CONFLICT(key) DO UPDATE SET name=excluded.name, media=excluded.media, sound=excluded.sound, animation=excluded.animation, jingle=excluded.jingle, duration=excluded.duration, caption=excluded.caption')
    .run(key, c.name, c.media, c.sound, c.animation, c.jingle, c.duration, c.caption || null);
  return c;
}
app.post('/api/fx', (req, res) => {
  const slug = String((req.body || {}).name || 'effet').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '').slice(0, 24) || 'effet';
  const key = 'fx-' + slug + '-' + crypto.randomBytes(3).toString('hex');
  if (!saveFx(key, req.body)) return res.status(400).json({ error: 'invalid' });
  res.json({ key });
});
app.put('/api/fx/:key', (req, res) => {
  const builtin = !!fxMod.BUILTIN_BY_ID[req.params.key];
  if (!builtin && !db.prepare('SELECT 1 FROM fx_library WHERE key = ?').get(req.params.key)) return res.status(404).json({ error: 'not found' });
  if (!saveFx(req.params.key, req.body)) return res.status(400).json({ error: 'invalid' });
  if (builtin) { const r = fxRemoved(); if (r.delete(req.params.key)) setFxRemoved(r); }
  res.json({ ok: true });
});
// Effet perso : supprime. Effet integre : supprime (masque) ; avec ?restore=1, seule la modification est annulee (retour a l'original).
app.delete('/api/fx/:key', (req, res) => {
  db.prepare('DELETE FROM fx_library WHERE key = ?').run(req.params.key);
  if (fxMod.BUILTIN_BY_ID[req.params.key] && req.query.restore !== '1') { const r = fxRemoved(); r.add(req.params.key); setFxRemoved(r); }
  res.json({ ok: true });
});

// ---- Recherche de GIF (GIPHY) : la cle reste cote serveur (GIPHY_API_KEY), le navigateur ne la voit jamais ----
// GIPHY_RATING (g | pg | pg-13, defaut g) filtre le contenu ; GIPHY_API_BASE sert uniquement aux tests.
// La cle vient de la variable d'environnement GIPHY_API_KEY, sinon de celle saisie dans l'app (table settings).
function giphyKey() {
  if (process.env.GIPHY_API_KEY) return process.env.GIPHY_API_KEY;
  const row = getSettingStmt.get('giphy_api_key');
  return row && row.value ? row.value : '';
}
app.get('/api/giphy-key', (req, res) => {
  res.json({ configured: !!giphyKey(), source: process.env.GIPHY_API_KEY ? 'env' : (giphyKey() ? 'app' : null) });
});
app.put('/api/giphy-key', (req, res) => {
  if (process.env.GIPHY_API_KEY) return res.status(409).json({ error: 'La clé est imposée par la variable GIPHY_API_KEY du serveur.', configured: true, source: 'env' });
  const key = String((req.body && req.body.key) || '').trim();
  if (key && !/^[A-Za-z0-9_-]{8,64}$/.test(key)) return res.status(400).json({ error: 'Clé invalide (lettres et chiffres uniquement).' });
  setSettingStmt.run('giphy_api_key', key);
  gifCache.clear();
  res.json({ configured: !!key, source: key ? 'app' : null });
});
const gifCache = new Map(); // requete -> { at, data } (60 s) : evite de consommer le quota pour une meme recherche
app.get('/api/gif-search', async (req, res) => {
  const key = giphyKey();
  if (!key) return res.json({ configured: false, results: [] });
  const q = String(req.query.q || '').trim().slice(0, 80);
  const offset = Math.max(0, Math.min(500, parseInt(req.query.offset, 10) || 0));
  const rating = ['g', 'pg', 'pg-13'].includes(process.env.GIPHY_RATING) ? process.env.GIPHY_RATING : 'g';
  const base = (process.env.GIPHY_API_BASE || 'https://api.giphy.com').replace(/\/+$/, '');
  const cacheKey = [q, offset, rating].join('|');
  const hit = gifCache.get(cacheKey);
  if (hit && Date.now() - hit.at < 60000) return res.json(hit.data);
  const params = new URLSearchParams({ api_key: key, limit: '24', offset: String(offset), rating });
  if (q) { params.set('q', q); params.set('lang', 'fr'); }
  try {
    const r = await fetch(base + (q ? '/v1/gifs/search?' : '/v1/gifs/trending?') + params, { signal: AbortSignal.timeout(6000) });
    if (!r.ok) return res.status(502).json({ configured: true, error: r.status === 429 ? 'Quota GIPHY atteint, réessayez plus tard.' : 'GIPHY a répondu une erreur (' + r.status + ').', results: [] });
    const body = await r.json();
    const okHost = (u) => { try { const h = new URL(u); return h.protocol === 'https:' && /(^|\.)giphy\.com$/.test(h.hostname); } catch (e) { return false; } };
    const results = (Array.isArray(body.data) ? body.data : []).map((g) => {
      const im = g.images || {};
      const full = (im.downsized_large || im.downsized || im.original || {}).url;
      const thumb = (im.fixed_height_small || im.fixed_height || {}).url || full;
      return okHost(full) && okHost(thumb) ? { id: String(g.id || ''), title: String(g.title || '').slice(0, 80), url: full, preview: thumb } : null;
    }).filter(Boolean);
    const pg = body.pagination || {};
    const data = { configured: true, results, next: (pg.offset || 0) + (pg.count || results.length) < (pg.total_count || 0) ? offset + 24 : null };
    gifCache.set(cacheKey, { at: Date.now(), data });
    if (gifCache.size > 100) gifCache.delete(gifCache.keys().next().value);
    res.json(data);
  } catch (e) {
    res.status(502).json({ configured: true, error: 'GIPHY est injoignable (connexion internet ?).', results: [] });
  }
});

// Aperçu du calcul des points d'une question fictive (formulaire des modes de l'Atelier).
app.post('/api/modes/preview', (req, res) => {
  const b = req.body || {};
  res.json(sim.previewQuestion(b.settings, b));
});
// Répétition générale d'un scénario : estimation des points avec des équipes fictives.
app.post('/api/scenarios/:id/simulate', (req, res) => {
  const scenario = loadScenarioIntoMemory(Number(req.params.id));
  if (!scenario) return res.status(404).json({ error: 'not found' });
  const b = req.body || {};
  // Une seule option par etape de vote est jouee.
  scenario.epreuves = scenario.epreuves.filter((e, i, all) => e.voteGroup === null || all.findIndex((x) => x.voteGroup === e.voteGroup) === i);
  res.json(Object.assign({ scenarioName: scenario.name }, sim.simulateScenario(scenario, { teams: b.teams, runs: b.runs })));
});

app.post('/api/login', (req, res) => {
  if (isLoginLocked(req.ip)) {
    return res.status(429).json({ ok: false, error: 'locked', retryAfterSeconds: lockoutSecondsLeft(req.ip) });
  }
  if (checkManagerPassword((req.body || {}).password)) {
    loginAttemptsByIp.delete(req.ip);
    return res.json({ ok: true, token: controlToken() });
  }
  recordFailedLoginAttempt(req.ip);
  res.status(401).json({ ok: false });
});

// Envoye depuis l'ecran gestionnaire (Regler le mot de passe) : remplace le
// mot de passe partage. Protege par la meme limitation de tentatives que le
// login (sur l'ancien mot de passe fourni), sans quoi cet endpoint deviendrait
// lui-meme une porte de brute-force.
app.post('/api/change-password', (req, res) => {
  if (isLoginLocked(req.ip)) {
    return res.status(429).json({ ok: false, error: 'locked', retryAfterSeconds: lockoutSecondsLeft(req.ip) });
  }
  const { currentPassword, newPassword } = req.body || {};
  if (typeof newPassword !== 'string' || newPassword.length < 8) {
    return res.status(400).json({ ok: false, error: 'weak_password' });
  }
  if (!checkManagerPassword(currentPassword)) {
    recordFailedLoginAttempt(req.ip);
    return res.status(401).json({ ok: false });
  }
  loginAttemptsByIp.delete(req.ip);
  setSettingStmt.run('manager_password_hash', hashPassword(newPassword));
  setSettingStmt.run('control_token_secret', crypto.randomBytes(32).toString('hex')); // deconnecte les autres animateurs
  res.json({ ok: true, token: controlToken() });
});

// ---- Etat du jeu en memoire (une seule partie en cours a la fois) ----
let teams = [];
let teamScores = {};
let phoneMusicEnabled = true;  // fonction musique-sur-telephones activee (interrupteur du menu gestionnaire)
let phoneMuteAll = false;      // musique coupee sur tous les telephones (pilote par le gestionnaire)
let phoneMutedTeams = new Set(); // ... ou seulement pour certaines equipes
// Projecteur : colonne des equipes triee par score (option du gestionnaire, conservee d'un demarrage a l'autre).
let displaySortByScore = !!db.prepare("SELECT 1 FROM settings WHERE key = 'display_sort_by_score' AND value = '1'").get();
let teamSounds = {};
let sessionStartedAt = null;
let sessionPlayedEpreuveNames = []; // noms des epreuves jouees depuis le debut de la session (historique des parties)
let rehearsalMode = false; // mode repetition : aucune partie n'est ecrite dans l'historique tant qu'il est actif
// Petites statistiques accumulees pendant la partie en cours, pour enrichir
// le recap affiche a la cloture (voir close-game) au-dela du simple classement.
let sessionStats = { fastestBuzz: null, correctCounts: {} }; // fastestBuzz: { team, ms } | null ; correctCounts: { teamName: nombre de bonnes reponses }
// Toute bonne reponse de la partie compte (buzzer, QCM, directe), quel que soit le mode de jeu.
function countCorrect(team, n = 1) { sessionStats.correctCounts[team] = (sessionStats.correctCounts[team] || 0) + n; }
function resetSessionStats() {
  sessionStats = { fastestBuzz: null, correctCounts: {} };
}
let qrVisible = false; // le grand ecran affiche le QR code plein cadre
let scoreboardVisible = null; // { type: 'current' } ou { type: 'alltime', rows } ou null

// Message libre pousse par l'animateur sur le display (texte/image/video/compte
// a rebours, combinables), utilise pour l'ecran d'attente avant le lancement
// d'une epreuve, une pause, etc. Structure volontairement generique : c'est la
// meme brique qui accueillera plus tard des animations d'attente automatiques
// (il suffira d'ajouter un "type" d'animation sans changer ce mecanisme de base).
let displayMessage = null; // { text, imageUrl, videoUrl, countdownSeconds, countdownEndsAt } | null

// Compte les ecrans "display" connectes, pour savoir si le gestionnaire doit
// couper son propre son (un grand ecran separe s'occupe alors de l'audio).
let displayClientCount = 0;
// Compte les telephones joueurs connectes (tous roles "phone", equipe choisie
// ou non) : affiche cote gestionnaire comme indicateur rapide de connexion
// avant de lancer la partie (pas une correspondance stricte 1 telephone = 1
// equipe, plusieurs personnes peuvent partager le meme telephone/la meme equipe).
let phoneClientCount = 0;
const socketRoles = new Map();

let config = {
  buzzMode: 'single',                 // 'single' (1 seul buzzer) ou 'podium3' (podium de 3)
  excludeWrongTeamAfterCooldown: true,  // une equipe fautive reste exclue pour le reste de la question
  maxAnswerSeconds: 0,                   // 0 = desactive ; temps de reflexion max avant deblocage automatique
  buzzVolume: 1                          // 0 a 1 : gain du son de buzz synthetise (cote telephone, voir buzz.js)
};
// Reglages du buzzer conserves d'un demarrage a l'autre.
try { const row = getSettingStmt.get('buzz_config'); if (row) Object.assign(config, JSON.parse(row.value)); } catch (e) { /* valeurs par defaut */ }

// Une fois le podium de 3 epuise (3 mauvaises reponses) sur une question, la
// suite se comporte comme le mode "un seul buzzer" (round.forceSingleMode) :
// plus de reconstitution d'un nouveau podium, chaque buzz suivant devient
// immediatement seul actif.
function capForMode() {
  if (round.forceSingleMode) return 1;
  return config.buzzMode === 'podium3' ? 3 : 1;
}

// Modes de jeu : une equipe eliminee ne buzze plus ; en mort subite, seule l'equipe qui a la main peut buzzer.
function buzzAllowedByMode(team) {
  const info = currentQuestionInfo();
  if (!info || !info.modeSettings) return true;
  const s = info.modeSettings;
  if (game.q && game.q.phase === 'announce') return false;
  if (isEliminated(team, s)) return false;
  if (s.mode === 'suddendeath' && game.mode.holder && game.mode.holder !== team) return false;
  return true;
}

function freshRound() {
  return {
    open: false,           // une manche de buzz est en cours pour la question actuelle
    buzzes: [],             // [{team, ts}] dans l'ordre d'arrivee = classement du podium
    activeIndex: null,       // index dans buzzes de l'equipe actuellement "a la parole"
    activeTeam: null,         // pratique cote client : buzzes[activeIndex]?.team
    excludedTeams: [],         // equipes qui ne peuvent plus buzzer pour cette question
    forceSingleMode: false,     // podium epuise (3 mauvaises reponses) : cf capForMode()
    answerDeadlineAt: null,      // timestamp au-dela duquel le deblocage auto se declenche
    reflectionEndsAt: null,       // fin du temps imparti pour buzzer (epreuve.timer_enabled), avant verrouillage auto
    reflectionRemainingMs: null,   // temps restant memorise pendant qu'une equipe repond (timer en pause)
    awaitingMediaStart: false,      // question avec piste : le decompte attend que la piste joue reellement (voir media-started)
    startedAt: 0,
    lastResult: null   // { team, correct, points, ts, timeout } - dernier resultat de buzz annonce, affiche brievement sur le display
  };
}

let round = freshRound();
let answerDeadlineTimer = null;
let reflectionTimer = null;
let mediaStartFallbackTimer = null; // demarre quand meme le decompte si aucun ecran ne confirme la lecture de la piste

function clearAnswerDeadlineTimer() {
  if (answerDeadlineTimer) { clearTimeout(answerDeadlineTimer); answerDeadlineTimer = null; }
}
function clearReflectionTimer() {
  if (reflectionTimer) { clearTimeout(reflectionTimer); reflectionTimer = null; }
  if (mediaStartFallbackTimer) { clearTimeout(mediaStartFallbackTimer); mediaStartFallbackTimer = null; }
}

// Timer optionnel (par epreuve) qui limite le temps disponible pour buzzer.
// Se met en pause des qu'une equipe est "a la parole" (setActiveIndex) — en
// meme temps que la musique/video, coupee cote client sur ce meme evenement —
// et reprend quand le buzz rouvre sans personne actif. A expiration, verrouille
// tous les buzzers (round.open = false), sans attendre de decision de l'animateur.
function startReflectionTimer(ms) {
  clearReflectionTimer();
  round.reflectionEndsAt = Date.now() + ms;
  round.reflectionRemainingMs = null;
  reflectionTimer = setTimeout(() => {
    reflectionTimer = null;
    round.reflectionEndsAt = null;
    round.open = false;
    const timeoutInfo = currentQuestionInfo();
    if (timeoutInfo && timeoutInfo.modeSettings.mode === 'suddendeath') game.mode.holder = null; // "dans les temps" : la main est perdue
    game.mediaPlaying = false; // temps ecoule : la piste s'arrete en meme temps que le verrouillage des buzzers
    round.lastResult = { team: null, correct: false, points: null, ts: Date.now(), timeout: true }; // "Trop tard" sur le display
    broadcastState();
  }, ms);
}
function pauseReflectionTimer() {
  if (round.reflectionEndsAt) {
    round.reflectionRemainingMs = Math.max(0, round.reflectionEndsAt - Date.now());
    round.reflectionEndsAt = null;
  }
  clearReflectionTimer();
}
function resumeReflectionTimer() {
  round.awaitingMediaStart = false;
  if (round.reflectionRemainingMs != null) {
    const ms = round.reflectionRemainingMs;
    round.reflectionRemainingMs = null;
    startReflectionTimer(ms);
  }
}

function setActiveIndex(idx) {
  clearAnswerDeadlineTimer();
  round.activeIndex = idx;
  round.activeTeam = idx === null ? null : round.buzzes[idx].team;
  if (idx !== null) {
    pauseReflectionTimer(); // une equipe repond : le temps pour buzzer (et les medias, cote client) est en pause
  }
  if (idx !== null && config.maxAnswerSeconds > 0) {
    const delayMs = config.maxAnswerSeconds * 1000;
    round.answerDeadlineAt = Date.now() + delayMs;
    answerDeadlineTimer = setTimeout(() => {
      answerDeadlineTimer = null;
      handleWrong(); // temps ecoule sans decision de l'animateur : traite comme une mauvaise reponse
      broadcastState();
    }, delayMs);
  } else {
    round.answerDeadlineAt = null;
  }
}

// Reouvre immediatement le buzz (aucun delai/cooldown : ca n'apportait rien et
// donnait juste l'impression que le compte a rebours du temps pour buzzer
// bloquait). A partir de la, seul un nouveau buzz "single" peut etre actif
// (voir capForMode / round.forceSingleMode) : le podium ne se reforme pas.
function reopenSingleAfterPodiumExhausted() {
  setActiveIndex(null);
  round.forceSingleMode = true;
  round.buzzes = [];
  resumeReflectionTimer();
}

// Traite une mauvaise reponse (manuelle ou par expiration du temps de reflexion) :
// promotion immediate du buzzer suivant du podium s'il y en a un (2e, puis 3e) ;
// une fois les 3 epuisees, reouverture immediate en mode "un seul buzzer".
function handleWrong() {
  const wrongIdx = round.activeIndex;
  if (wrongIdx === null) return;
  const wrongTeam = round.buzzes[wrongIdx].team;
  let penalty = 0;
  const info = currentQuestionInfo();
  if (autoActive(info) && game.q && game.q.phase === 'play' && !game.q.settled) {
    // Modes de jeu : penalite, pari perdu, vie perdue, serie remise a zero (annulable, voir undo-auto).
    captureUndo('wrong', wrongTeam);
    penalty = scoreWrong(wrongTeam, info).lost;
    commitUndo();
  }
  // Resultat transitoire affiche brievement sur le display (voir syncMediaPlayback
  // cote client) : la musique/le minuteur reprennent ensuite normalement, ce n'est
  // pas la fin de la question (contrairement a une bonne reponse, cf resolve-correct).
  round.lastResult = { team: wrongTeam, correct: false, points: 0, penalty, ts: Date.now() };
  if (config.excludeWrongTeamAfterCooldown && !round.excludedTeams.includes(wrongTeam)) {
    round.excludedTeams.push(wrongTeam);
  }
  const nextIdx = wrongIdx + 1;
  if (nextIdx < round.buzzes.length) {
    setActiveIndex(nextIdx);
  } else {
    reopenSingleAfterPodiumExhausted();
  }
}

// Question qcm/direct en cours : pas de buzzer (les commandes de buzz sont sans objet et ne doivent rien modifier : minuteur, piste, "Trop tard").
function buzzerNotApplicable() {
  const info = currentQuestionInfo();
  return !!(info && info.responseType !== 'buzzer');
}

// ---- Partie en cours (scenario charge, position, reponses qcm/direct) ----
let game = {
  scenario: null,   // { id, name, epreuves: [{id, name, response_type, default_points, category, questions}] }
  epreuveIndex: 0,
  questionIndex: 0,
  menuVisible: true,     // true = aucune epreuve active, on montre le menu de choix (display + control)
  epreuveStarted: false, // une epreuve est choisie (question 1 armee) mais pas encore demarree par l'animateur
  showMenuOnDisplay: true, // etat LIVE (bascule a la volee), initialise depuis le scenario au lancement
  playedEpreuveIds: [],  // epreuves du scenario en cours deja lancees au moins une fois
  skippedIds: [],        // options ecartees lors d'une etape de vote
  mediaPlaying: true,     // intention de lecture audio/video de la question courante, pilotee UNIQUEMENT par le gestionnaire
  mediaSeekSeconds: 0,     // derniere position demandee par le gestionnaire (glissement de la barre de lecture)
  mediaSeekToken: 0,       // incremente a chaque demande de positionnement : permet aux clients de detecter une NOUVELLE demande (vs. rejouer la meme au prochain etat recu)
  answers: {},       // { teamName: { value, ts } }
  validations: {},    // { teamName: { status: 'correct' | 'wrong', points } }
  auto: null,          // scenario autonome : { phase, ready, endsAt, nextAt, paused } (voir autopilot ci-dessous)
  q: null,             // etat de la question courante pour les modes de jeu (voir freshQuestionState)
  mode: freshModeState(), // etat des modes de jeu pour l'epreuve courante (vies, series, main, ...)
  jokersUsedScenario: {}   // { team: nombre de jokers joues depuis le lancement du scenario }
};

// Demarre l'epreuve choisie (clic « Lancer l'epreuve » ou, en scenario autonome, fin de l'attente des equipes).
function startEpreuveNow() {
  if (!game.scenario || game.menuVisible || game.epreuveStarted) return false;
  game.epreuveStarted = true;
  game.mode.catchupScores = Object.assign({}, teamScores); // classement de depart (bonus de rattrapage)
  openCurrentQuestion();
  fireFx('epreuve-start', {});
  return true;
}

// Choisit une epreuve du scenario (question 1 armee, previsualisable cote
// gestionnaire) sans rien demarrer : voir le gestionnaire 'launch-epreuve' et
// 'start-epreuve'. Aussi utilise par le lancement automatique apres un vote.
function launchEpreuve(epreuveId) {
  if (!game.scenario) return false;
  const idx = game.scenario.epreuves.findIndex((e) => e.id === epreuveId);
  if (idx === -1) return false;
  clearVote();
  if (scoreboardVisible && scoreboardVisible.type === 'recap') scoreboardVisible = null; // le bilan de l'epreuve precedente s'efface
  game.epreuveIndex = idx;
  game.questionIndex = 0;
  game.menuVisible = false;
  game.epreuveStarted = false;
  game.answers = {};
  game.validations = {};
  game.q = null;
  game.mode = freshModeState();
  clearDecisionTimer();
  game.mediaPlaying = false; // rien ne doit jouer avant le clic explicite sur "Lancer l'epreuve"
  // L'epreuve n'est plus jamais reproposee (toutes ses entrees) ; les autres options de son etape de vote sont ecartees.
  const chosen = game.scenario.epreuves[idx];
  game.scenario.epreuves.forEach((e) => {
    if (e.epreuveId === chosen.epreuveId) {
      if (!game.playedEpreuveIds.includes(e.id)) game.playedEpreuveIds.push(e.id);
    } else if (chosen.voteGroup !== null && e.voteGroup === chosen.voteGroup && !game.skippedIds.includes(e.id)) game.skippedIds.push(e.id);
  });
  game.skippedIds = game.skippedIds.filter((id) => !game.playedEpreuveIds.includes(id));
  if (!sessionPlayedEpreuveNames.includes(game.scenario.epreuves[idx].name)) {
    sessionPlayedEpreuveNames.push(game.scenario.epreuves[idx].name);
  }
  clearAnswerDeadlineTimer();
  clearReflectionTimer();
  round = freshRound(); // buzzers fermes tant que non demarre
  displayMessage = null;
  return true;
}

// ---- Vote facultatif de l'epreuve suivante ----
// Une seule consultation a la fois, uniquement tant que le menu des epreuves est
// affiche. Un vote par equipe (modifiable jusqu'a la cloture). Les scores ne sont
// envoyes qu'au gestionnaire tant que le vote est ouvert et non "en direct"
// (voir broadcastState). Rien n'est persiste en base.
let vote = null; // { status:'open'|'closed', options:[epreuveId], votes:{team:epreuveId}, startedAt, endsAt, live, autoLaunch, winnerId, tiedIds, drawn, noVotes, launchAt }
let voteTimer = null;
let voteLaunchTimer = null;

function clearVoteTimers() {
  if (voteTimer) { clearTimeout(voteTimer); voteTimer = null; }
  if (voteLaunchTimer) { clearTimeout(voteLaunchTimer); voteLaunchTimer = null; }
}
function clearVote() {
  clearVoteTimers();
  vote = null;
}
function shuffled(list) {
  const copy = list.slice();
  for (let i = copy.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [copy[i], copy[j]] = [copy[j], copy[i]];
  }
  return copy;
}
function voteTally() {
  const tally = {};
  vote.options.forEach((id) => { tally[id] = 0; });
  Object.values(vote.votes).forEach((id) => { if (id in tally) tally[id]++; });
  return tally;
}

// Prochaine etape non traitee du scenario, dans l'ordre : une epreuve seule, ou les options d'une etape de vote.
function pendingStep(playable) {
  if (!game.scenario) return null;
  const list = game.scenario.epreuves.filter((e) => !playable || playable(e));
  const done = (e) => game.playedEpreuveIds.includes(e.id) || game.skippedIds.includes(e.id);
  const first = list.find((e) => !done(e));
  if (!first) return null;
  const group = first.voteGroup;
  return { group, options: group === null ? [first] : list.filter((e) => e.voteGroup === group && !done(e)) };
}
// Equipes ayant le moins de points (toutes en cas d'egalite generale).
function lastTeams() {
  const min = Math.min(...teams.map((t) => teamScores[t] || 0));
  return teams.filter((t) => (teamScores[t] || 0) === min);
}
function voteVoters() { return vote && vote.voters ? vote.voters.filter((t) => teams.includes(t)) : teams; }

function startStepVote(group, opts) {
  opts = opts || {};
  if (!game.scenario) return { ok: false, error: 'Aucun scénario lancé.' };
  const options = game.scenario.epreuves.filter((e) => e.voteGroup !== null && e.voteGroup === group
    && !game.playedEpreuveIds.includes(e.id) && (!opts.autopilot || autoPlayable(e)));
  const settings = game.scenario.vote_settings;
  return startVote({
    step: true,
    epreuveIds: options.map((e) => e.id),
    duration: opts.autopilot ? (settings.duration || 30) : settings.duration,
    live: settings.live,
    autoLaunch: opts.autopilot ? true : settings.autoLaunch,
    lastOnly: options.some((e) => e.voteLast),
    hostTie: !opts.autopilot // egalite ou aucun vote : l'animateur tranche (tirage au sort sans animateur)
  });
}

function startVote(opts) {
  opts = opts || {};
  if (!game.scenario) return { ok: false, error: 'Aucun scénario lancé.' };
  if (!game.menuVisible) return { ok: false, error: 'Le vote se lance depuis le menu des épreuves.' };
  if (teams.length === 0) return { ok: false, error: "Aucune équipe n'a encore rejoint." };
  const all = game.scenario.epreuves;
  const requested = Array.isArray(opts.epreuveIds) ? opts.epreuveIds : null;
  let candidates = requested
    ? all.filter((e) => requested.includes(e.id))
    // Vote libre : les epreuves restantes hors etapes de vote preparees, chacune une seule fois.
    : all.filter((e, i) => e.voteGroup === null && !game.playedEpreuveIds.includes(e.id) && !game.skippedIds.includes(e.id)
      && all.findIndex((x) => x.voteGroup === null && x.epreuveId === e.epreuveId) === i);
  const count = parseInt(opts.count, 10) || 0;
  if (count >= 2 && candidates.length > count) candidates = shuffled(candidates).slice(0, count);
  if (candidates.length < 2) return { ok: false, error: 'Il faut au moins 2 épreuves à proposer.' };
  const duration = Math.min(600, Math.max(0, parseInt(opts.duration, 10) || 0));
  clearVoteTimers();
  const now = Date.now();
  vote = {
    status: 'open',
    options: candidates.map((e) => e.id),
    votes: {},
    startedAt: now,
    endsAt: duration > 0 ? now + duration * 1000 : null,
    live: !!opts.live,
    autoLaunch: !!opts.autoLaunch,
    step: !!opts.step,
    hostTie: !!opts.hostTie,
    needsHost: false,
    voters: opts.lastOnly ? lastTeams() : null, // null = toutes les equipes (y compris celles qui arrivent)
    winnerId: null, tiedIds: [], drawn: false, noVotes: false, launchAt: null
  };
  if (vote.voters && vote.voters.length === teams.length) vote.voters = null;
  // Le vote prend la main sur le display (QR, classement, message libre).
  qrVisible = false;
  scoreboardVisible = null;
  displayMessage = null;
  if (duration > 0) voteTimer = setTimeout(() => { closeVote(); broadcastState(); }, duration * 1000);
  return { ok: true };
}

// Lance l'epreuve gagnante ; en scenario autonome, enchaine sur sa presentation.
function launchVoteWinner() {
  if (!vote || vote.status !== 'closed' || vote.winnerId === null) return;
  const autoVote = autoOn() && game.auto.phase === 'vote';
  if (launchEpreuve(vote.winnerId) && autoVote) autoOpenGate('intro');
}

function scheduleVoteAutoLaunch(delayMs) {
  if (voteLaunchTimer) { clearTimeout(voteLaunchTimer); voteLaunchTimer = null; }
  if (!vote || !vote.autoLaunch) { if (vote) vote.launchAt = null; return; }
  vote.launchAt = Date.now() + delayMs;
  voteLaunchTimer = setTimeout(() => {
    voteLaunchTimer = null;
    launchVoteWinner();
    broadcastState();
  }, delayMs);
}

function closeVote() {
  if (!vote || vote.status !== 'open') return;
  clearVoteTimers();
  const tally = voteTally();
  const max = Math.max(0, ...Object.values(tally));
  let leaders = vote.options.filter((id) => tally[id] === max);
  if (max === 0) { vote.noVotes = true; leaders = vote.options.slice(); } // personne n'a vote : tirage parmi toutes les options
  if (leaders.length > 1 && vote.hostTie) {
    vote.needsHost = true;
    vote.tiedIds = leaders;
    vote.status = 'closed';
    vote.endsAt = null;
    return;
  }
  vote.drawn = leaders.length > 1;
  vote.tiedIds = vote.drawn ? leaders : [];
  vote.winnerId = leaders[Math.floor(Math.random() * leaders.length)];
  vote.status = 'closed';
  vote.endsAt = null;
  // Si egalite, on laisse le temps a l'animation de tirage du display.
  scheduleVoteAutoLaunch(vote.drawn ? 8000 : 5000);
}

// Vue du vote envoyee aux clients. includeSecret=true pour le gestionnaire ; sinon
// les scores/choix par equipe ne sont reveles que si le vote est "en direct" ou clos.
function publicVote(includeSecret) {
  if (!vote) return null;
  const reveal = includeSecret || vote.live || vote.status === 'closed';
  return {
    status: vote.status,
    options: vote.options,
    startedAt: vote.startedAt,
    endsAt: vote.endsAt,
    live: vote.live,
    autoLaunch: vote.autoLaunch,
    votedTeams: Object.keys(vote.votes),
    totalTeams: voteVoters().length,
    voters: vote.voters ? voteVoters() : null, // vote reserve aux derniers
    step: vote.step,
    needsHost: vote.needsHost,
    tally: reveal ? voteTally() : null,
    votes: reveal ? vote.votes : null,
    winnerId: vote.winnerId,
    tiedIds: vote.tiedIds,
    drawn: vote.drawn,
    noVotes: vote.noVotes,
    launchAt: vote.launchAt
  };
}

// Proposition automatique apres une epreuve, selon les reglages du scenario.
function maybeAutoVote() {
  const settings = game.scenario && game.scenario.vote_settings;
  if (!settings || game.scenario.autopilot || teams.length === 0) return;
  const next = pendingStep();
  if (next && next.options.length > 1) { // etape de vote preparee : elle passe avant le vote libre
    if (settings.stepLaunch === 'auto') startStepVote(next.group);
    return;
  }
  if (!settings.auto || game.playedEpreuveIds.length === 0) return;
  startVote({ count: settings.count, duration: settings.duration, live: settings.live, autoLaunch: settings.autoLaunch, lastOnly: settings.lastOnly });
}

// Pioche : ne garde que N questions tirees au hasard (l'ordre d'origine est conserve entre elles).
function pickQuestions(list, n) {
  if (!n || n <= 0 || n >= list.length) return list;
  const idx = list.map((_, i) => i);
  for (let i = idx.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [idx[i], idx[j]] = [idx[j], idx[i]]; }
  return idx.slice(0, n).sort((a, b) => a - b).map((i) => list[i]);
}
// En scenario autonome, le serveur calcule toujours les points (meme en mode classique) et l'annonce joker/pari a une duree.
function autopilotModeSettings(ms, ap) {
  if (!ap) return ms;
  return Object.assign({}, ms, { forceAuto: true, decisionSeconds: ms.decisionSeconds > 0 ? ms.decisionSeconds : ap.decisionSeconds });
}
function loadScenarioIntoMemory(scenarioId) {
  const scenario = getScenarioStmt.get(scenarioId);
  if (!scenario) return null;
  const links = listScenarioEpreuvesStmt.all(scenarioId);
  const voteSettings = normalizeVoteSettings(scenario.vote_settings);
  const ap = voteSettings.autopilot.enabled ? voteSettings.autopilot : null;
  // Une meme epreuve peut figurer plusieurs fois (options d'un vote avec d'autres modes) : chaque entree a son
  // propre identifiant (celui de l'epreuve pour la premiere), « epreuveId » designe l'epreuve.
  const seen = {};
  const epreuves = links.map((link) => ({
    id: link.epreuve_id + 1000000 * ((seen[link.epreuve_id] = (seen[link.epreuve_id] || 0) + 1) - 1),
    epreuveId: link.epreuve_id,
    voteGroup: link.vote_group || null,
    voteLast: !!link.vote_last,
    name: link.epreuve_name,
    response_type: link.response_type_override || link.epreuve_response_type,
    default_points: link.default_points_override || link.epreuve_default_points,
    category: link.epreuve_category,
    timer_enabled: ap ? true : !!link.epreuve_timer_enabled,
    timer_seconds: ap && !(link.epreuve_timer_enabled && link.epreuve_timer_seconds > 0) ? ap.questionSeconds : link.epreuve_timer_seconds,
    host_note: link.epreuve_host_note,
    description: link.epreuve_description,
    mode_settings: autopilotModeSettings(gm.mergeModeSettings(link.epreuve_mode_settings, link.mode_override, link.response_type_override || link.epreuve_response_type), ap),
    questions: pickQuestions(listQuestionsForEpreuveStmt.all(link.epreuve_id).map(parseQuestionRow), link.pick_count)
  }));
  if (ap) voteSettings.auto = false; // pas de vote automatique : le deroule suit l'ordre du scenario
  return { id: scenario.id, name: scenario.name, description: scenario.description || null, show_menu_on_display: !!scenario.show_menu_on_display, vote_settings: voteSettings, autopilot: ap, fx: fxMod.normalizeRules(scenario.fx_rules), epreuves };
}

function stepKey(e) { return e.voteGroup === null ? 'e' + e.id : 'v' + e.voteGroup; }
function stepKeys() { return [...new Set(game.scenario.epreuves.map(stepKey))]; }

function currentQuestionInfo() {
  if (!game.scenario || game.menuVisible) return null;
  const epreuve = game.scenario.epreuves[game.epreuveIndex];
  if (!epreuve) return null;
  const question = epreuve.questions[game.questionIndex];
  if (!question) return null;
  return {
    epreuveName: epreuve.name,
    epreuveDescription: epreuve.description || null,
    responseType: epreuve.response_type,
    defaultPoints: epreuve.default_points,
    timerEnabled: epreuve.timer_enabled,
    timerSeconds: epreuve.timer_seconds,
    hostNote: epreuve.host_note,
    modeSettings: epreuve.mode_settings,
    epreuveIndex: game.epreuveIndex,
    questionIndex: game.questionIndex,
    // Numero d'etape affiche : un vote et ses options ne comptent que pour une.
    stepNumber: stepKeys().indexOf(stepKey(epreuve)) + 1,
    totalEpreuves: stepKeys().length,
    totalQuestionsInEpreuve: epreuve.questions.length,
    question
  };
}

// ---- Modes de jeu : etat et calcul des points (voir gamemodes.js) ----
// Etat d'epreuve (reinitialise au choix de l'epreuve) : vies, series de bonnes reponses, main (mort subite)...
function freshModeState() {
  return { lives: {}, streak: {}, jokersUsed: {}, catchupScores: {}, holder: null, eliminationWinner: null, correctCount: {}, betNet: {} };
}
// Etat de la question courante : phase 'announce' (theme annonce, jokers/paris) puis 'play'.
function freshQuestionState() {
  return { phase: 'play', openedAt: Date.now(), decisionEndsAt: null, decisions: {}, revealAt: null, correct: [], awarded: {}, betResults: {}, settled: false, answerRevealed: false };
}
let decisionTimer = null;
let unanimityTimer = null;
function clearDecisionTimer() {
  if (decisionTimer) { clearTimeout(decisionTimer); decisionTimer = null; }
  if (unanimityTimer) { clearTimeout(unanimityTimer); unanimityTimer = null; }
}

function autoActive(info) {
  return !!(info && info.modeSettings && gm.usesAuto(info.modeSettings));
}
function livesOf(team, s) {
  const v = game.mode.lives[team];
  return v === undefined ? s.elimination.lives : v;
}
function isEliminated(team, s) {
  return !!(s && s.elimination.enabled && livesOf(team, s) <= 0);
}
function jokersLeft(team, s) {
  if (!s.joker.enabled) return 0;
  const used = s.joker.scope === 'epreuve' ? (game.mode.jokersUsed[team] || 0) : (game.jokersUsedScenario[team] || 0);
  return Math.max(0, s.joker.count - used);
}
// Ajoute (ou retire) des points ; un score ne descend jamais sous 0. Renvoie la variation reellement appliquee.
function addScore(team, delta) {
  const before = teamScores[team] || 0;
  const after = Math.max(0, before + delta);
  teamScores[team] = after;
  return after - before;
}

// Annulation de la derniere action automatique (bonne/mauvaise reponse) : on retient la variation de score
// de chaque equipe et l'etat des modes avant l'action, pour tout remettre comme avant.
let lastAutoUndo = null;
function captureUndo(kind, team) {
  lastAutoUndo = {
    kind, team, key: game.epreuveIndex + '-' + game.questionIndex,
    scoresBefore: Object.assign({}, teamScores),
    mode: JSON.parse(JSON.stringify(game.mode)),
    q: game.q ? JSON.parse(JSON.stringify(game.q)) : null,
    validations: JSON.parse(JSON.stringify(game.validations)),
    deltas: null
  };
}
function commitUndo() {
  if (!lastAutoUndo) return;
  const deltas = {};
  teams.forEach((t) => { const d = (teamScores[t] || 0) - (lastAutoUndo.scoresBefore[t] || 0); if (d) deltas[t] = d; });
  lastAutoUndo.deltas = deltas;
  delete lastAutoUndo.scoresBefore;
}
function undoLastAuto() {
  const u = lastAutoUndo;
  lastAutoUndo = null;
  if (!u || !u.deltas || u.key !== game.epreuveIndex + '-' + game.questionIndex) return false;
  Object.keys(u.deltas).forEach((t) => { if (teams.includes(t)) teamScores[t] = (teamScores[t] || 0) - u.deltas[t]; });
  // Les bonnes reponses annulees ne comptent plus dans le classement final.
  Object.keys(game.mode.correctCount).forEach((t) => { countCorrect(t, (u.mode.correctCount[t] || 0) - game.mode.correctCount[t]); });
  game.mode = u.mode;
  game.q = u.q;
  game.validations = u.validations;
  if (u.kind === 'wrong' && u.team) {
    const idx = round.excludedTeams.indexOf(u.team);
    if (idx !== -1) round.excludedTeams.splice(idx, 1);
  }
  return true;
}

function windowMsFor(info) {
  const s = info.modeSettings;
  return (info.timerEnabled && info.timerSeconds > 0 ? info.timerSeconds : s.timeWindow) * 1000;
}

// Bonne reponse d'une equipe : points du mode x joker x chaine x rattrapage ; avec un pari, seule la mise est gagnee.
// opts.elapsedMs : delai de reponse (mode "le temps compte"). Renvoie { points, detail } ; points = variation reelle du score.
function scoreCorrect(team, info, opts) {
  const s = info.modeSettings, q = game.q;
  if (q.correct.includes(team)) return { points: 0, detail: null };
  const rank = q.correct.length + 1;
  const dec = q.decisions[team] || {};
  const scored = !(s.mode === 'bestwins' && rank > 1); // "que le meilleur gagne" : seul le premier a juste marque
  let gain = null, bonus = 0;
  if (scored) {
    gain = gm.computeGain(s, {
      defaultPoints: info.defaultPoints, rank, elapsedMs: opts.elapsedMs, windowMs: windowMsFor(info),
      streak: game.mode.streak[team] || 0, jokerPlayed: !!dec.jokerLocked,
      catchupMult: gm.catchupMultiplier(s, game.mode.catchupScores, team)
    });
  }
  if (s.bet && s.bet.enabled && !dec.bet) gain = null; // epreuve avec paris : sans mise, pas de points
  if (dec.bet) {
    // Pari : une bonne reponse rapporte uniquement la mise (pas les points de la question en plus).
    if (scored) { bonus = dec.bet; gain = null; q.betResults[team] = { stake: dec.bet, won: true }; }
    else { // pas de points pour cette equipe : la mise est perdue
      const lost = -addScore(team, -dec.bet);
      q.betResults[team] = { stake: dec.bet, won: false, lost };
      game.mode.betNet[team] = (game.mode.betNet[team] || 0) - lost;
      fireFx('bet-lost', { team });
    }
  }
  if (gain && s.capPerEpreuve > 0) { // plafond de l'epreuve : on ne depasse pas le gain cumule autorise
    const already = (teamScores[team] || 0) - (game.mode.catchupScores[team] || 0) - (game.mode.betNet[team] || 0);
    gain.points = Math.max(0, Math.min(gain.points, s.capPerEpreuve - Math.max(0, already)));
  }
  const applied = addScore(team, (gain ? gain.points : 0) + bonus);
  if (rank === 1) fireFx('first-correct', { team });
  fireFx('correct', { team });
  if (bonus) fireFx('bet-won', { team });
  game.mode.correctCount[team] = (game.mode.correctCount[team] || 0) + 1;
  countCorrect(team);
  if (bonus) game.mode.betNet[team] = (game.mode.betNet[team] || 0) + bonus;
  q.correct.push(team);
  q.awarded[team] = (q.awarded[team] || 0) + applied;
  game.mode.streak[team] = (game.mode.streak[team] || 0) + 1;
  if (s.mode === 'suddendeath') game.mode.holder = team;
  return { points: applied, detail: gain ? { base: gain.base, joker: gain.joker, chain: gain.chain, catchup: gain.catchup, bet: bonus, rank } : { rank, bet: bonus } };
}

function loseBet(team, q) {
  const dec = q.decisions[team];
  if (!dec || !dec.bet || q.betResults[team]) return 0;
  const lost = -addScore(team, -dec.bet);
  q.betResults[team] = { stake: dec.bet, won: false, lost };
  game.mode.betNet[team] = (game.mode.betNet[team] || 0) - lost;
  fireFx('bet-lost', { team });
  return lost;
}

// Mauvaise reponse : penalite ("que le meilleur gagne"), pari perdu, vie perdue (eliminatoire), serie remise a zero.
function scoreWrong(team, info) {
  const s = info.modeSettings, q = game.q;
  let lost = 0;
  if (s.mode === 'bestwins' && s.penalty > 0) lost += -addScore(team, -s.penalty);
  lost += loseBet(team, q);
  game.mode.streak[team] = 0;
  if (s.mode === 'suddendeath' && game.mode.holder === team) game.mode.holder = null;
  fireFx('wrong', { team });
  if (s.elimination.enabled) {
    game.mode.lives[team] = Math.max(0, livesOf(team, s) - 1);
    fireFx(game.mode.lives[team] === 0 ? 'team-eliminated' : 'life-lost', { team });
    checkEliminationEnd(s);
  }
  return { lost };
}

// Eliminatoire : la derniere equipe encore en jeu (parmi au moins 2) reçoit le bonus.
function checkEliminationEnd(s) {
  if (!s.elimination.enabled || game.mode.eliminationWinner !== null || teams.length < 2) return;
  const alive = teams.filter((t) => !isEliminated(t, s));
  if (alive.length === 1) {
    game.mode.eliminationWinner = alive[0];
    addScore(alive[0], s.elimination.bonus);
    fireFx('last-standing', { team: alive[0] });
  } else if (alive.length === 0) {
    game.mode.eliminationWinner = '';
  }
}

// Reponse d'une equipe (qcm/direct) jugee par le serveur : enregistre la validation affichee aux equipes.
function scoreAnswer(team, info, correct) {
  const answer = game.answers[team];
  if (correct) {
    const r = scoreCorrect(team, info, { elapsedMs: answer ? answer.ts - game.q.openedAt : 0 });
    game.validations[team] = { status: 'correct', points: r.points, detail: r.detail };
  } else {
    const r = scoreWrong(team, info);
    game.validations[team] = { status: 'wrong', points: -r.lost };
  }
}

// Fin de la question (navigation, cloture, bonne reponse au buzzer) : les equipes qui n'ont pas eu juste
// perdent leur serie et leur mise. Une seule fois par question.
function settleQuestion() {
  const info = currentQuestionInfo();
  const q = game.q;
  if (!info || !q || q.settled || q.phase !== 'play' || !autoActive(info)) return;
  q.settled = true;
  teams.forEach((team) => {
    if (q.correct.includes(team)) return;
    game.mode.streak[team] = 0;
    loseBet(team, q);
  });
}

// Joker / pari : le theme de la question est annonce, les equipes decident, puis l'animateur (ou le minuteur) revele.
function startAnnounce(info) {
  const s = info.modeSettings;
  game.q.phase = 'announce';
  game.mediaPlaying = false;
  round = freshRound();
  clearDecisionTimer();
  if (s.decisionSeconds > 0) {
    game.q.decisionEndsAt = Date.now() + s.decisionSeconds * 1000;
    decisionTimer = setTimeout(() => {
      decisionTimer = null;
      if (revealQuestion()) broadcastState();
    }, s.decisionSeconds * 1000);
  }
}

// Enregistre le choix d'une equipe pendant l'annonce : { joker: bool, bet: nombre }. Modifiable jusqu'a la revelation.
function setDecision(team, payload) {
  if (gamePaused()) return { ok: false, error: 'Le jeu est en pause.' };
  const info = currentQuestionInfo();
  const q = game.q;
  if (!info || !q || q.phase !== 'announce') return { ok: false, error: 'Les choix ne sont pas ouverts.' };
  if (typeof team !== 'string' || !teams.includes(team)) return { ok: false, error: 'Équipe inconnue.' };
  const s = info.modeSettings;
  if (isEliminated(team, s)) return { ok: false, error: 'Votre équipe est éliminée.' };
  payload = payload || {};
  const joker = !!(s.joker.enabled && payload.joker && jokersLeft(team, s) > 0);
  const placed = q.decisions[team] && q.decisions[team].bet; // un pari valide ne se modifie plus
  const bet = s.bet.enabled ? (placed || gm.clampBet(payload.bet, teamScores[team] || 0)) : 0;
  // Joker seul : pas de validation, un appui l'ajoute, un second le retire.
  if (!s.bet.enabled && !joker) delete q.decisions[team];
  else q.decisions[team] = { joker, bet };
  scheduleRevealIfAllDecided(info);
  return { ok: true, decision: { joker, bet } };
}

// Toutes les equipes encore en jeu ont choisi : la question est revelee apres un court delai (modifiable
// pendant ce delai). Desactivable (revealWhenAllDecided).
const UNANIMITY_DELAY_MS = 2000;
function scheduleRevealIfAllDecided(info) {
  const s = info.modeSettings, q = game.q;
  if (!s.revealWhenAllDecided || !q || q.phase !== 'announce') return;
  const alive = teams.filter((t) => !isEliminated(t, s));
  // Sans pari, une equipe qui n'a plus de joker n'a rien a choisir : on ne l'attend pas.
  const all = alive.length && alive.every((t) => q.decisions[t] || (!s.bet.enabled && jokersLeft(t, s) <= 0));
  if (!all) { // un joker retire pendant le court delai annule la revelation anticipee
    if (unanimityTimer) { clearTimeout(unanimityTimer); unanimityTimer = null; q.revealAt = null; }
    return;
  }
  if (unanimityTimer) return;
  q.revealAt = Date.now() + UNANIMITY_DELAY_MS;
  unanimityTimer = setTimeout(() => {
    unanimityTimer = null;
    if (revealQuestion()) broadcastState();
  }, UNANIMITY_DELAY_MS);
}

// Bilan de fin d'epreuve (equipes classees par gain net depuis le debut de l'epreuve) ; null sans mode actif.
function buildEpreuveRecap() {
  const epreuve = game.scenario && game.scenario.epreuves[game.epreuveIndex];
  if (!epreuve || !game.epreuveStarted || !gm.usesAuto(epreuve.mode_settings) || teams.length === 0) return null;
  const s = epreuve.mode_settings;
  const rows = teams.map((t) => ({
    team_name: t,
    gain: (teamScores[t] || 0) - (game.mode.catchupScores[t] || 0),
    correct: game.mode.correctCount[t] || 0,
    bet: s.bet.enabled ? (game.mode.betNet[t] || 0) : null,
    lives: s.elimination.enabled ? livesOf(t, s) : null,
    eliminated: isEliminated(t, s)
  })).sort((a, b) => b.gain - a.gain);
  return { type: 'recap', title: 'Bilan : ' + epreuve.name, rows };
}

// Fin de l'annonce : verrouille les choix (le joker est alors consomme) et ouvre vraiment la question.
function revealQuestion() {
  const info = currentQuestionInfo();
  const q = game.q;
  if (!info || !q || q.phase !== 'announce') return false;
  clearDecisionTimer();
  q.decisionEndsAt = null;
  q.revealAt = null;
  const s = info.modeSettings;
  Object.keys(q.decisions).forEach((team) => {
    const d = q.decisions[team];
    if (d.joker && jokersLeft(team, s) > 0) {
      d.jokerLocked = true;
      game.jokersUsedScenario[team] = (game.jokersUsedScenario[team] || 0) + 1;
      game.mode.jokersUsed[team] = (game.mode.jokersUsed[team] || 0) + 1;
      fireFx('joker-played', { team });
    } else {
      d.joker = false;
    }
    d.bet = gm.clampBet(d.bet, teamScores[team] || 0);
  });
  beginQuestionPlay(info);
  fireFx('question-reveal', {});
  return true;
}

// Revelation de la bonne reponse d'un QCM (display + telephones) : quand toutes les equipes en jeu ont repondu,
// a la fin du temps de la question, ou sur demande de l'animateur. Les reponses sont verrouillees ensuite.
// Le serveur n'envoie la bonne reponse aux clients qu'une fois revelee (voir currentForClient).
let answerRevealTimer = null;
const ANSWER_REVEAL_DELAY_MS = 1500;
let answerTimeoutTimer = null; // fin du temps de la question (distinct de la revelation « tout le monde a repondu »)
function clearAnswerRevealTimer() {
  if (answerRevealTimer) { clearTimeout(answerRevealTimer); answerRevealTimer = null; }
  if (answerTimeoutTimer) { clearTimeout(answerTimeoutTimer); answerTimeoutTimer = null; }
}
function canRevealAnswer() {
  const info = currentQuestionInfo(), q = game.q;
  return !!(info && q && info.responseType === 'qcm' && game.epreuveStarted && q.phase === 'play' && !q.answerRevealed && !q.awaitingMedia
    && typeof info.question.qcm_correct_index === 'number');
}
function revealAnswer() {
  if (!canRevealAnswer()) return false;
  clearAnswerRevealTimer();
  game.q.answerRevealed = true;
  autoAfterReveal();
  return true;
}
// Appele a chaque reponse recue : si toutes les equipes en jeu ont repondu, revelation apres un court delai.
function scheduleAnswerRevealIfAllAnswered() {
  if (answerRevealTimer || !canRevealAnswer()) return;
  const s = currentQuestionInfo().modeSettings;
  const alive = teams.filter((t) => !isEliminated(t, s));
  if (!alive.length || !alive.every((t) => game.answers[t])) return;
  const q = game.q;
  answerRevealTimer = setTimeout(() => {
    answerRevealTimer = null;
    if (game.q === q && revealAnswer()) broadcastState();
  }, ANSWER_REVEAL_DELAY_MS);
}
function openCurrentQuestion() {
  clearAnswerRevealTimer();
  game.answers = {};
  game.validations = {};
  game.mediaSeekSeconds = 0;
  game.mediaSeekToken++; // nouvelle piste : tout positionnement demande sur la precedente ne doit pas s'appliquer ici
  displayMessage = null; // une question prend le relais de tout message libre laisse sur le display
  clearAnswerDeadlineTimer();
  clearReflectionTimer();
  clearDecisionTimer();
  clearMediaHoldTimer();
  lastAutoUndo = null;
  game.q = freshQuestionState();
  const info = currentQuestionInfo();
  // Joker seul et plus aucune equipe n'en a : pas d'annonce, la question arrive directement.
  const s = info && info.modeSettings;
  const nothingToChoose = !!s && !s.bet.enabled && teams.length > 0 && teams.every((t) => isEliminated(t, s) || jokersLeft(t, s) <= 0);
  if (s && gm.needsAnnounce(s) && !nothingToChoose) {
    startAnnounce(info);
    return;
  }
  beginQuestionPlay(info);
}

// Question avec piste : rien n'est devoile aux equipes (enonce, choix, buzzers, decompte) tant que la musique
// ne joue pas reellement (media-started), ou au pire apres MEDIA_HOLD_MS si aucun ecran ne peut la jouer.
const MEDIA_HOLD_MS = 10000;
let mediaHoldTimer = null;
function clearMediaHoldTimer() { if (mediaHoldTimer) { clearTimeout(mediaHoldTimer); mediaHoldTimer = null; } }
function hasMedia(q) { return !!(q && (q.audio_path || q.video_path || q.media_url)); }
function mediaPending() { return !!(game.q && game.q.awaitingMedia); }
function armMediaHold(q) {
  clearMediaHoldTimer();
  mediaHoldTimer = setTimeout(() => {
    mediaHoldTimer = null;
    if (game.q !== q) return;
    if (gamePaused()) { armMediaHold(q); return; }
    if (releaseMedia()) broadcastState();
  }, MEDIA_HOLD_MS);
}
// La piste joue (ou on renonce a l'attendre) : la question est devoilee et le temps commence.
function releaseMedia() {
  if (!mediaPending()) return false;
  clearMediaHoldTimer();
  game.q.awaitingMedia = false;
  game.q.openedAt = Date.now();
  if (round.open) round.startedAt = Date.now();
  if (round.awaitingMediaStart && !round.activeTeam) resumeReflectionTimer();
  startQuestionClock(currentQuestionInfo());
  return true;
}
// Temps de reponse d'un QCM ; sans bonne reponse enregistree, le scenario autonome enchaine seul.
function startQuestionClock(info) {
  if (!info || info.responseType === 'buzzer') return;
  if (info.responseType === 'qcm' && info.timerEnabled && info.timerSeconds > 0) {
    const q = game.q;
    clearAnswerRevealTimer();
    q.answerEndsAt = Date.now() + info.timerSeconds * 1000; // pour le decompte affiche aux equipes
    answerTimeoutTimer = setTimeout(() => { // fin du temps : la bonne reponse est revelee
      answerTimeoutTimer = null;
      if (game.q === q && revealAnswer()) broadcastState();
    }, info.timerSeconds * 1000);
  }
  autoGuardMissingAnswer(info);
}

// Ouvre reellement la question : piste audio/video, manche de buzz, minuteur.
function beginQuestionPlay(info) {
  game.q.phase = 'play';
  game.q.openedAt = Date.now();
  game.mediaPlaying = true; // nouvelle question : la piste audio/video demarre automatiquement
  if (info && info.responseType === 'buzzer') {
    round = freshRound();
    round.open = true;
    round.startedAt = Date.now();
    if (info.timerEnabled && info.timerSeconds > 0) {
      const ms = info.timerSeconds * 1000;
      if (hasMedia(info.question)) {
        // Le chargement et le demarrage d'une piste prennent 1 a 2 s : demarrer le decompte tout de suite
        // le decalait par rapport a la musique (30 s de decompte pour une piste arrivee a 28 s). On le
        // garde donc "en pause" a sa duree pleine jusqu'a ce que l'ecran qui joue le son signale que la
        // lecture a vraiment commence (voir releaseMedia).
        round.reflectionRemainingMs = ms;
        round.awaitingMediaStart = true;
      } else {
        startReflectionTimer(ms);
      }
    }
  } else {
    round = freshRound(); // non utilise pour qcm/direct, garde l'etat propre
  }
  if (info && hasMedia(info.question)) {
    game.q.awaitingMedia = true;
    armMediaHold(game.q);
  } else {
    startQuestionClock(info);
  }
}

// Cloture la partie : archive dans l'historique, vide les equipes et affiche le classement final.
function closeGameNow() {
  if (teams.length === 0) return false;
  const finalRanking = teams
    .map((t) => ({ team_name: t, score: teamScores[t] || 0 }))
    .sort((a, b) => b.score - a.score);
  // Recap enrichi au-dela du simple classement : buzzer le plus rapide de
  // la partie et equipe qui a le plus souvent eu bon (compteurs accumules
  // pendant la session, voir sessionStats / resetSessionStats).
  const statLines = [];
  if (sessionStats.fastestBuzz) {
    statLines.push('⚡ Buzzer le plus rapide : ' + sessionStats.fastestBuzz.team + ' (' + (sessionStats.fastestBuzz.ms / 1000).toFixed(2) + 's)');
  }
  const topCorrectEntry = Object.entries(sessionStats.correctCounts).sort((a, b) => b[1] - a[1])[0];
  if (topCorrectEntry) {
    statLines.push('✅ Plus de bonnes réponses : ' + topCorrectEntry[0] + ' (' + topCorrectEntry[1] + ')');
  }
  persistFinishedSession();
  clearVote();
  game.mode = freshModeState();
  game.jokersUsedScenario = {};
  lastAutoUndo = null;
  teams = [];
  teamScores = {};
  teamSounds = {};
  displayMessage = null;
  scoreboardVisible = { type: 'closing', title: 'Le jeu est terminé', rows: finalRanking, statLines };
  fireFx('game-end', { team: finalRanking[0] ? finalRanking[0].team_name : '' });
  lastLeader = null;
  resetSessionStats();
  discardSnapshot();
  return true;
}


// ---- Scenario autonome (sans animateur) ----
// Le serveur enchaine tout seul : attente « Pret ? » des equipes (au lancement puis avant chaque epreuve), explications,
// questions QCM (reponses corrigees et points attribues automatiquement), bonne reponse, question suivante, bilan,
// epreuve suivante dans l'ordre du scenario, puis classement final. L'animateur peut suspendre, passer l'etape ou reprendre la main.
// game.auto = { phase: 'lobby'|'intro'|'play'|'recap', ready: {team:true}, endsAt, nextAt, paused, label }
//   lobby = attente des equipes avant la 1re epreuve ; intro = presentation de l'epreuve + attente des equipes ;
//   play = questions en cours ; recap = bilan de l'epreuve avant la suivante.
let autoTimer = null;
let autoPending = null; // { fn, remainingMs } : prochaine etape programmee (reprise apres une pause)
function clearAutoTimer() { if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; } autoPending = null; }
function gamePaused() { return !!(game.auto && game.auto.paused); }
function autoOn() { return !!(game.auto && game.scenario && game.scenario.autopilot); }
function autoSchedule(ms, fn, field) {
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  const a = game.auto;
  a.endsAt = null; a.nextAt = null;
  if (!(ms > 0)) { autoPending = { fn, remainingMs: 0 }; return; }
  a[field] = Date.now() + ms;
  autoPending = { fn, remainingMs: ms, field };
  if (a.paused) return;
  autoTimer = setTimeout(() => { autoTimer = null; autoPending = null; a[field] = null; fn(); broadcastState(); }, ms);
}
function autoAllReady() {
  return teams.length > 0 && teams.every((t) => game.auto.ready[t]);
}
function autoOpenGate(phase) {
  const a = game.auto;
  a.phase = phase;
  a.ready = {};
  a.readyAll = false;
  const ms = game.scenario.autopilot.readySeconds * 1000;
  autoSchedule(ms, () => {
    if (teams.length === 0) { autoOpenGate(phase); return; } // personne : on continue d'attendre (pas de partie sans equipe)
    autoGateDone();
  }, 'endsAt');
}
function autoGateDone() {
  const a = game.auto;
  if (a.phase === 'lobby') { autoNextEpreuve(); return; }
  if (a.phase === 'intro') {
    a.phase = 'play'; a.endsAt = null; a.nextAt = null;
    startEpreuveNow();
  }
}
// Seules les epreuves QCM sont jouables sans animateur.
function autoPlayable(e) { return e.response_type === 'qcm' && e.questions.length > 0; }
// Prochaine etape du scenario : epreuve lancee directement, ou vote entre ses options.
function autoNextEpreuve() {
  const step = pendingStep(autoPlayable);
  if (!step) { autoFinish(); return; }
  if (step.options.length > 1 && startStepVote(step.group, { autopilot: true }).ok) {
    game.auto.phase = 'vote';
    game.auto.ready = {};
    game.auto.readyAll = false;
    game.auto.endsAt = null;
    game.auto.nextAt = null;
    return;
  }
  launchEpreuve(step.options[0].id);
  autoOpenGate('intro');
}
function autoFinish() {
  clearAutoTimer();
  game.auto = null;
  showEpreuveMenu();
  if (!closeGameNow()) scoreboardVisible = { type: 'closing', title: 'Le jeu est terminé', rows: [], statLines: [] };
}
// Les equipes en jeu ont toutes dit « pret » : petit delai (le temps de voir « Tout le monde est pret ! »).
function autoCheckReady() {
  if (!autoOn() || game.auto.paused || !['lobby', 'intro'].includes(game.auto.phase) || !autoAllReady()) return;
  if (game.auto.readyAll) return;
  game.auto.readyAll = true;
  autoSchedule(1500, autoGateDone, 'endsAt');
}
// Appelee quand la bonne reponse vient d'etre revelee : on enchaine apres une pause de lecture.
function autoAfterReveal() {
  if (!autoOn() || game.auto.phase !== 'play') return;
  autoSchedule(game.scenario.autopilot.revealSeconds * 1000, autoAdvance, 'nextAt');
}
function autoAdvance() {
  if (!autoOn()) return;
  advanceQuestion(1);
  if (game.menuVisible) {
    game.auto.phase = 'recap';
    autoSchedule(game.scenario.autopilot.recapSeconds * 1000, autoNextEpreuve, 'nextAt');
  }
}
// Question sans bonne reponse enregistree : impossible a reveler, on passe a la suivante a la fin du temps.
function autoGuardMissingAnswer(info) {
  if (!autoOn() || game.auto.phase !== 'play') return;
  if (info.question && typeof info.question.qcm_correct_index === 'number') return;
  autoSchedule((info.timerSeconds || game.scenario.autopilot.questionSeconds) * 1000, autoAdvance, 'nextAt');
}
function autoStart() {
  game.auto = { phase: 'lobby', ready: {}, endsAt: null, nextAt: null, paused: false, readyAll: false };
  qrVisible = false; // le display affiche son propre QR code dans l'ecran d'attente
  autoOpenGate('lobby');
}
// Pause complete (animateur ou telephone d'une equipe) : etape programmee, temps de reponse, decisions joker/pari,
// vote et musique sont geles, puis repartent avec le temps qui restait.
function autoPause(by) {
  if (!autoOn() || game.auto.paused) return false;
  const a = game.auto, q = game.q, now = Date.now();
  const left = (end) => Math.max(0, end - now);
  const f = { at: now, media: game.mediaPlaying };
  a.paused = true;
  a.pausedBy = by || null;
  if (autoPending && autoPending.field) {
    autoPending.remainingMs = left(a[autoPending.field] || now);
    a[autoPending.field] = null;
  }
  if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
  if (answerTimeoutTimer && q.answerEndsAt) { f.answerMs = left(q.answerEndsAt); q.answerEndsAt = null; }
  clearAnswerRevealTimer();
  if (decisionTimer) { f.decisionMs = left(q.decisionEndsAt); q.decisionEndsAt = null; }
  if (unanimityTimer) { f.unanimity = true; q.revealAt = null; }
  clearDecisionTimer();
  if (vote) {
    if (voteTimer && vote.endsAt) { f.voteMs = left(vote.endsAt); vote.endsAt = null; }
    if (voteLaunchTimer) { f.launchMs = left(vote.launchAt); vote.launchAt = null; }
    clearVoteTimers();
  }
  game.mediaPlaying = false;
  a.frozen = f;
  return true;
}
function autoResume() {
  if (!autoOn() || !game.auto.paused) return false;
  const a = game.auto, q = game.q, f = a.frozen || {}, now = Date.now();
  a.paused = false;
  a.pausedBy = null;
  a.frozen = null;
  // La pause ne compte pas dans le temps de reponse (mode « le temps compte »).
  if (q && f.at) {
    q.openedAt += now - f.at;
    Object.values(game.answers).forEach((r) => { r.ts += now - f.at; });
  }
  game.mediaPlaying = !!f.media;
  if (f.answerMs !== undefined) {
    q.answerEndsAt = now + f.answerMs;
    answerTimeoutTimer = setTimeout(() => {
      answerTimeoutTimer = null;
      if (game.q === q && revealAnswer()) broadcastState();
    }, f.answerMs);
  }
  if (f.decisionMs !== undefined) {
    q.decisionEndsAt = now + f.decisionMs;
    decisionTimer = setTimeout(() => { decisionTimer = null; if (revealQuestion()) broadcastState(); }, f.decisionMs);
  }
  if (f.unanimity) { const info = currentQuestionInfo(); if (info) scheduleRevealIfAllDecided(info); }
  if (vote && f.voteMs !== undefined) {
    vote.endsAt = now + f.voteMs;
    voteTimer = setTimeout(() => { closeVote(); broadcastState(); }, f.voteMs);
  }
  if (vote && f.launchMs !== undefined) scheduleVoteAutoLaunch(f.launchMs);
  if (autoPending) autoSchedule(autoPending.remainingMs, autoPending.fn, autoPending.field || 'endsAt');
  scheduleAnswerRevealIfAllAnswered();
  autoCheckReady();
  return true;
}
function autoPublic() {
  const a = game.auto;
  if (!a) return null;
  return { phase: a.phase, ready: Object.keys(a.ready).filter((t) => teams.includes(t) && a.ready[t]), endsAt: a.endsAt, nextAt: a.nextAt, paused: !!a.paused, pausedBy: a.pausedBy || null, readyAll: !!a.readyAll, settings: game.scenario && game.scenario.autopilot };
}

// Remet le jeu en mode "menu" : plus aucune question active, l'animateur
// (et le grand ecran) voient la liste des epreuves du scenario a choisir.
function showEpreuveMenu() {
  settleQuestion();
  game.q = null;
  clearDecisionTimer();
  clearMediaHoldTimer();
  game.menuVisible = true;
  game.epreuveStarted = false;
  game.answers = {};
  game.validations = {};
  displayMessage = null; // le menu des epreuves prend le relais de tout message libre laisse sur le display
  clearAnswerDeadlineTimer();
  clearReflectionTimer();
  round = freshRound();
}

// Navigue entre les questions d'UNE MEME epreuve. Le passage d'une epreuve a
// l'autre se fait exclusivement via le menu (launch-epreuve) : le choix de
// l'ordre des epreuves appartient a l'animateur, pas a un enchainement lineaire.
function advanceQuestion(delta) {
  if (!game.scenario || game.menuVisible) return;
  const epreuve = game.scenario.epreuves[game.epreuveIndex];
  if (!epreuve) return;
  const questionIndex = game.questionIndex + delta;
  if (questionIndex < 0) return; // deja la premiere question de cette epreuve
  settleQuestion();
  if (questionIndex >= epreuve.questions.length) {
    const recap = buildEpreuveRecap();
    showEpreuveMenu(); // plus de question ici : retour au menu pour choisir la suite
    maybeAutoVote();
    if (recap && !vote) scoreboardVisible = recap; // le bilan prend l'ecran, sauf si un vote vient de s'ouvrir
    if (recap) fireFx('epreuve-end', {});
    return;
  }
  game.questionIndex = questionIndex;
  openCurrentQuestion();
}

// Vue de la question courante pour les clients. Les telephones et le display ne recoivent ni la reponse, ni les
// notes de l'animateur, ni (pendant l'annonce joker/pari) l'enonce de la question : seulement son theme.
function currentForClient(includeSecret, forDisplay) {
  const info = currentQuestionInfo();
  if (!info) return null;
  const { modeSettings, ...rest } = info;
  const announcing = !!(game.q && game.q.phase === 'announce');
  let question = info.question;
  if (!includeSecret) {
    const { host_note, hint, qcm_correct_index, ...pub } = info.question;
    question = announcing
      ? { id: pub.id, order_index: pub.order_index, teaser: pub.teaser, text: null, images: [], audio_path: null, video_path: null, qcm_options: null, media_url: null, media_start: null }
      : pub;
    // Epreuve choisie mais pas encore lancee par l'animateur : ni les telephones ni le display ne recoivent la question.
    if (!game.epreuveStarted) question = { id: pub.id, order_index: pub.order_index, teaser: null, text: null, images: [], audio_path: null, video_path: null, qcm_options: null, media_url: null, media_start: null };
    if (mediaPending()) question = { ...question, text: null, images: [], qcm_options: null };
    rest.hostNote = null;
    if (!autoOn()) rest.epreuveDescription = null; // descriptif de l'epreuve : animateur seulement (affiche aux joueurs en scenario autonome)
  }
  // Bonne reponse (QCM) : seulement une fois revelee ; la note de l'animateur (anecdote) ne va qu'au display.
  const rq = game.q;
  if (rq && rq.answerRevealed && info.responseType === 'qcm' && typeof info.question.qcm_correct_index === 'number') {
    const idx = info.question.qcm_correct_index;
    rest.answer = { index: idx, text: (info.question.qcm_options || [])[idx] || '', note: (forDisplay && !(info.modeSettings && info.modeSettings.hideNote)) ? (info.question.host_note || null) : null };
  }
  const answerEndsAt = rq && rq.answerEndsAt && !rq.answerRevealed && !announcing ? rq.answerEndsAt : null;
  return { ...rest, answerEndsAt, awaitingMedia: mediaPending(), question, mode: buildModeInfo(info, includeSecret) };
}

function buildModeInfo(info, includeSecret) {
  const s = info.modeSettings, q = game.q;
  const teamInfo = {};
  teams.forEach((t) => {
    teamInfo[t] = {
      lives: s.elimination.enabled ? livesOf(t, s) : null,
      eliminated: isEliminated(t, s),
      jokersLeft: jokersLeft(t, s),
      streak: game.mode.streak[t] || 0,
      catchup: 1,
      catchupGap: 0
    };
    // Rattrapage : le bonus (et l'ecart a la moyenne qui le justifie) peut etre cache aux equipes.
    if (includeSecret || s.catchup.visible) {
      const snap = game.mode.catchupScores;
      teamInfo[t].catchup = Math.round(gm.catchupMultiplier(s, snap, t) * 100) / 100;
      const values = Object.keys(snap).map((n) => snap[n] || 0);
      if (teamInfo[t].catchup > 1 && values.length) {
        teamInfo[t].catchupGap = Math.max(0, Math.round(values.reduce((a, b) => a + b, 0) / values.length - (snap[t] || 0)));
      }
    }
  });
  return {
    mode: s.mode,
    auto: gm.usesAuto(s),
    settings: s,
    phase: q ? q.phase : 'play',
    settled: !!(q && q.settled),
    teaser: info.question.teaser || null,
    decisionEndsAt: q ? q.decisionEndsAt : null,
    revealAt: q ? q.revealAt : null,
    decidedTeams: q ? Object.keys(q.decisions) : [],
    decisions: includeSecret && q ? q.decisions : null, // choix joker/pari : secrets jusqu'a la revelation
    betResults: q && q.phase === 'play' ? q.betResults : {},
    awarded: q ? q.awarded : {},
    teams: teamInfo,
    holder: game.mode.holder,
    eliminationWinner: game.mode.eliminationWinner
  };
}

// ---- Reprise apres coupure : instantane de la partie en cours (SQLite), propose au redemarrage ----
const SNAPSHOT_MAX_AGE_MS = 12 * 60 * 60 * 1000;
let snapshotTimer = null;
let pendingSnapshot = null; // { savedAt, data } charge au demarrage, tant que rien de nouveau n'a ete lance

function snapshotData() {
  const g = Object.assign({}, game, { scenario: null, scenarioId: game.scenario ? game.scenario.id : null });
  return {
    teams, teamScores, teamSounds, rehearsalMode, sessionStartedAt, sessionPlayedEpreuveNames, sessionStats,
    game: g, showMenuOnDisplay: game.showMenuOnDisplay
  };
}
function writeSnapshot() {
  snapshotTimer = null;
  try {
    if (teams.length === 0 && !game.scenario) { db.prepare('DELETE FROM game_snapshot').run(); return; }
    pendingSnapshot = null; // une nouvelle partie a commence : l'ancien instantane est remplace
    db.prepare('INSERT INTO game_snapshot (id, data, saved_at) VALUES (1, ?, ?) ON CONFLICT(id) DO UPDATE SET data = excluded.data, saved_at = excluded.saved_at')
      .run(JSON.stringify(snapshotData()), Date.now());
  } catch (e) { console.error('Instantane impossible :', e.message); }
}
function scheduleSnapshot() {
  if (pendingSnapshot && teams.length === 0 && !game.scenario) return; // ne pas ecraser l'instantane propose a la reprise
  if (snapshotTimer) return;
  snapshotTimer = setTimeout(writeSnapshot, 1500);
  if (snapshotTimer.unref) snapshotTimer.unref();
}
function loadPendingSnapshot() {
  try {
    const row = db.prepare('SELECT data, saved_at FROM game_snapshot WHERE id = 1').get();
    if (!row || Date.now() - row.saved_at > SNAPSHOT_MAX_AGE_MS) return;
    const data = JSON.parse(row.data);
    if (!data || !Array.isArray(data.teams) || (data.teams.length === 0 && !(data.game && data.game.scenarioId))) return;
    pendingSnapshot = { savedAt: row.saved_at, data };
  } catch (e) { pendingSnapshot = null; }
}
function resumeInfo() {
  if (!pendingSnapshot) return null;
  const d = pendingSnapshot.data;
  return { savedAt: pendingSnapshot.savedAt, teams: d.teams.length, scenarioId: d.game ? d.game.scenarioId : null };
}
function restoreSnapshot() {
  if (!pendingSnapshot) return false;
  const d = pendingSnapshot.data;
  let scenario = null;
  if (d.game && d.game.scenarioId) { scenario = loadScenarioIntoMemory(d.game.scenarioId); }
  teams = d.teams.slice();
  teamScores = d.teamScores || {};
  teamSounds = d.teamSounds || {};
  rehearsalMode = !!d.rehearsalMode;
  sessionStartedAt = d.sessionStartedAt || Date.now();
  sessionPlayedEpreuveNames = d.sessionPlayedEpreuveNames || [];
  sessionStats = d.sessionStats || { fastestBuzz: null, correctCounts: {} };
  if (scenario) {
    const g = d.game;
    Object.assign(game, g, { scenario });
    if (game.q) game.q.awaitingMedia = false; // minuteur d'attente perdu : la question est deja devoilee
    delete game.scenarioId;
    if (game.q && game.q.phase === 'announce') { game.q.decisionEndsAt = null; game.q.revealAt = null; } // minuteurs perdus : l'animateur revele a la main
  }
  clearVote();
  lastLeader = null;
  round = freshRound(); // buzzers fermes : l'animateur relance la question
  pendingSnapshot = null;
  return true;
}
function discardSnapshot() {
  pendingSnapshot = null;
  try { db.prepare('DELETE FROM game_snapshot').run(); } catch (e) { /* ignore */ }
}

// ---- Effets d'ecran (voir fx.js) ----
const fxThrottle = fxMod.createThrottle(1200);
// Ligne de bibliotheque (duree stockee en ms) -> effet valide (duree lue en secondes par normalizeCustom).
const fxRowToCustom = (row) => fxMod.normalizeCustom(Object.assign({}, row, { duration: (row.duration || 4000) / 1000 }));
let lastLeader = null;
function fxLibraryMap() {
  const map = {};
  db.prepare('SELECT * FROM fx_library').all().forEach((row) => {
    const c = fxRowToCustom(row);
    if (c) map[row.key] = c;
  });
  return map;
}
// Envoi aux ecrans : le projecteur toujours, le gestionnaire (qui ne le joue que sans projecteur), les telephones sur option.
function emitFx(payload) {
  if (!io) return;
  for (const [id, sock] of io.sockets.sockets) {
    const role = socketRoles.get(id);
    if (role === 'display' || role === 'control' || (role === 'phone' && payload.phones)) sock.emit('fx', payload);
  }
}
function fireFx(event, ctx) {
  const settings = game.scenario && game.scenario.fx;
  if (!settings || !settings.enabled || !fxThrottle(event)) return;
  const epreuve = game.scenario.epreuves[game.epreuveIndex];
  const rules = fxMod.matchRules(settings, event, epreuve ? epreuve.epreuveId : null);
  if (!rules.length) return;
  const lib = fxLibraryMap();
  rules.forEach((r) => {
    const payload = fxMod.buildPayload(r.fx, r.caption, ctx || {}, lib, fxRemoved());
    if (payload) emitFx(Object.assign(payload, { phones: settings.phones, event }));
  });
}
// Changement de leader : seulement quand un nouveau leader unique apparait (jamais si les scores sont masques).
function checkLeader() {
  if (teams.length < 2) { lastLeader = null; return; }
  let best = -1, leader = null, tie = false;
  teams.forEach((t) => {
    const sc = teamScores[t] || 0;
    if (sc > best) { best = sc; leader = t; tie = false; } else if (sc === best) tie = true;
  });
  const now = !tie && best > 0 ? leader : null;
  if (now && lastLeader && now !== lastLeader && !scoresHiddenNow()) fireFx('leader-change', { team: now });
  if (now) lastLeader = now;
}

// Scores caches (reglage hideScores de l'epreuve en cours) : seuls le gestionnaire voit les vrais scores.
function scoresHiddenNow() {
  const epreuve = game.scenario && game.scenario.epreuves[game.epreuveIndex];
  return !!(epreuve && epreuve.mode_settings && epreuve.mode_settings.hideScores && game.epreuveStarted && !game.menuVisible);
}

function currentState(includeSecret, forDisplay) {
  const hide = !includeSecret && scoresHiddenNow();
  return {
    serverNow: Date.now(),
    teams, teamScores: hide ? {} : teamScores, scoresHidden: hide,
    resume: includeSecret ? resumeInfo() : null, teamSounds, config, round, qrVisible, scoreboardVisible, displayMessage,
    displayConnected: displayClientCount > 0,
    phoneClientCount,
    rehearsalMode,
    displaySortByScore,
    phoneMusicEnabled,
    phoneMuteAll,
    phoneMutedTeams: Array.from(phoneMutedTeams),
    vote: publicVote(!!includeSecret),
    game: {
      hasScenario: !!game.scenario,
      scenarioName: game.scenario ? game.scenario.name : null,
      scenarioDescription: includeSecret && game.scenario ? game.scenario.description || null : null,
      voteSettings: game.scenario ? game.scenario.vote_settings : null,
      showMenuOnDisplay: !!game.showMenuOnDisplay,
      fxEnabled: !!(game.scenario && game.scenario.fx && game.scenario.fx.enabled),
      auto: autoPublic(),
      menuVisible: game.menuVisible,
      epreuveStarted: game.epreuveStarted,
      epreuves: game.scenario ? game.scenario.epreuves.map((e, i, all) => ({
        id: e.id,
        voteGroup: e.voteGroup,
        voteLast: e.voteLast,
        tags: gm.modeTags(e.mode_settings, all.some((x) => x !== e && x.epreuveId === e.epreuveId)),
        hint: gm.modeHint(e.mode_settings),
        name: e.name,
        category: e.category,
        description: e.description || null,
        responseType: e.response_type,
        defaultPoints: e.default_points,
        questionCount: e.questions.length
      })) : [],
      playedEpreuveIds: game.playedEpreuveIds,
      skippedEpreuveIds: game.skippedIds,
      pendingVoteGroup: (() => { const n = pendingStep(); return n && n.options.length > 1 ? n.group : null; })(),
      mediaPlaying: game.mediaPlaying,
      mediaSeekSeconds: game.mediaSeekSeconds,
      mediaSeekToken: game.mediaSeekToken,
      current: currentForClient(!!includeSecret, !!forDisplay),
      answers: game.answers,
      validations: game.validations
    }
  };
}

function broadcastState() {
  if (!io) return; // pas encore attache a un serveur HTTP
  checkLeader();
  // Le gestionnaire voit toujours les scores du vote ; display et telephones ne
  // les recoivent que si le vote est "en direct" ou clos (voir publicVote).
  scheduleSnapshot();
  const full = currentState(true);
  const redacted = currentState(false); // display et telephones : sans scores du vote cache, sans reponses ni choix secrets
  const forDisplay = currentState(false, true); // idem + note de l'animateur de la question revelee
  const phonesByTeam = {};
  for (const [id, s] of io.sockets.sockets) {
    if (socketRoles.get(id) === 'phone' && s.data.team) phonesByTeam[s.data.team] = (phonesByTeam[s.data.team] || 0) + 1;
  }
  for (const [id, s] of io.sockets.sockets) {
    const role = socketRoles.get(id);
    let view = role === 'control' && s.data.isManager() ? full : (role === 'display' ? forDisplay : redacted);
    // Scores masques : chaque telephone continue de recevoir les points de SA propre equipe.
    const mine = s.data.team;
    if (view === redacted && redacted.scoresHidden && teams.includes(mine)) {
      view = Object.assign({}, redacted, { teamScores: { [mine]: teamScores[mine] || 0 } });
    }
    // Plusieurs telephones sur la meme equipe : chacun en est prevenu (seule la premiere action compte).
    if (role === 'phone' && phonesByTeam[mine] > 1) view = Object.assign({}, view, { teamPhones: phonesByTeam[mine] });
    s.emit('state', view);
  }
}

// Evenements Socket.IO que les joueurs (telephones) et le projecteur ont le droit d'emettre : tout le reste est du
// pilotage de la partie, reserve a l'animateur. Derriere la passerelle, la poignee de main porte le cookie de session
// de la passerelle, que identify(req) (fourni par attachToServer) transforme en { user, role }.
const SOCKET_PUBLIC_EVENTS = new Set(['media-started', 'embed-error', 'register-role', 'watch-team', 'create-team', 'buzz', 'cast-vote', 'submit-answer', 'set-decision', 'set-ready', 'player-pause', 'player-resume', 'disconnect']);
let gatewayIdentify = null;

function registerSocketHandlers() {
io.on('connection', (socket) => {
  const trusted = (!gatewayIdentify && !STRICT_CONTROL) || (!!gatewayIdentify && ((gatewayIdentify(socket.request) || {}).role === 'admin'));
  socket.data.token = (socket.handshake.auth || {}).token;
  // Reverifie a chaque usage : un changement de mot de passe retire aussitot les droits.
  const isManager = () => trusted || validControlToken(socket.data.token);
  socket.data.isManager = isManager;
  socket.on('auth-control', (token, ack) => { // connexion faite apres l'ouverture de la socket
    if (token) socket.data.token = token;
    if (isManager() && socket.data.wantsControl) { socketRoles.set(socket.id, 'control'); broadcastState(); }
    if (typeof ack === 'function') ack({ ok: isManager() });
  });
  socket.use(([event], next) => {
    if (SOCKET_PUBLIC_EVENTS.has(event) || event === 'auth-control' || isManager()) return next();
    socket.emit('unauthorized', { event });
    next(new Error('unauthorized'));
  });
  socket.emit('state', currentState());

  // Envoye par chaque ecran a la connexion pour s'identifier ('control', 'display' ou 'phone').
  socket.on('watch-team', (team) => {
    if (typeof team !== 'string') return;
    socket.data.team = team;
    broadcastState();
  });

  socket.on('register-role', (role) => {
    // « control » recoit les reponses et les choix secrets : reserve a l'animateur connecte.
    socket.data.wantsControl = role === 'control';
    if (role !== 'display' && role !== 'phone' && !(role === 'control' && isManager())) return;
    const previous = socketRoles.get(socket.id);
    if (previous === 'display') displayClientCount--;
    if (previous === 'phone') phoneClientCount--;
    if (role === 'display') displayClientCount++;
    if (role === 'phone') phoneClientCount++;
    socketRoles.set(socket.id, role);
    broadcastState();
  });

  socket.on('disconnect', () => {
    const role = socketRoles.get(socket.id);
    if (role === 'display') displayClientCount--;
    if (role === 'phone') phoneClientCount--;
    socketRoles.delete(socket.id);
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire pour afficher/masquer le QR code en grand sur le projo.
  socket.on('show-qr', () => { qrVisible = true; scoreboardVisible = null; displayMessage = null; broadcastState(); });
  socket.on('hide-qr', () => { qrVisible = false; broadcastState(); });

  // Envoye par l'ecran gestionnaire pour afficher/masquer un classement sur le grand ecran
  // (partie en cours, ou top 10 toutes parties confondues avec les lignes deja calculees).
  socket.on('show-scoreboard', (payload) => {
    if (!payload || (payload.type !== 'current' && payload.type !== 'alltime')) return;
    scoreboardVisible = payload;
    qrVisible = false;
    displayMessage = null;
    broadcastState();
  });
  socket.on('hide-scoreboard', () => { scoreboardVisible = null; broadcastState(); });

  // Envoye par l'ecran gestionnaire pour afficher un message libre sur le display
  // (texte/image/video/compte a rebours, tous optionnels et combinables) : ecran
  // d'attente avant le debut du jeu, pause, etc.
  socket.on('show-display-message', (payload) => {
    if (!payload || typeof payload !== 'object') return;
    const seconds = Number(payload.countdownSeconds);
    displayMessage = {
      text: typeof payload.text === 'string' && payload.text.trim() ? payload.text.trim() : null,
      imageUrl: typeof payload.imageUrl === 'string' && payload.imageUrl ? payload.imageUrl : null,
      videoUrl: typeof payload.videoUrl === 'string' && payload.videoUrl ? payload.videoUrl : null,
      countdownSeconds: seconds > 0 ? seconds : null,
      countdownEndsAt: seconds > 0 ? Date.now() + seconds * 1000 : null
    };
    qrVisible = false;
    scoreboardVisible = null;
    broadcastState();
  });
  socket.on('hide-display-message', () => { displayMessage = null; broadcastState(); });

  // Envoye par l'ecran animateur a chaque creation/suppression d'equipe ou changement de score/son.
  socket.on('sync-teams', (incomingTeams) => {
    if (!Array.isArray(incomingTeams)) return;
    const cleaned = incomingTeams.filter((t) => t && typeof t.name === 'string' && t.name.trim() !== '');
    const newNames = cleaned.map((t) => t.name);

    if (newNames.length === 0 && teams.length > 0) {
      persistFinishedSession();
    }
    if (newNames.length > 0 && teams.length === 0) {
      sessionStartedAt = Date.now();
      sessionPlayedEpreuveNames = [];
    }

    teams = newNames;
    teamScores = {};
    teamSounds = {};
    cleaned.forEach((t) => {
      teamScores[t.name] = Number(t.value) || 0;
      teamSounds[t.name] = typeof t.sound === 'string' ? t.sound : (teamSounds[t.name] || 'cloche');
    });

    round.buzzes = round.buzzes.filter((b) => teams.includes(b.team));
    round.excludedTeams = round.excludedTeams.filter((t) => teams.includes(t));
    if (round.activeTeam && !teams.includes(round.activeTeam)) {
      clearAnswerDeadlineTimer();
      round.activeIndex = null;
      round.activeTeam = null;
    }
    broadcastState();
  });

  // Envoye par un telephone joueur qui cree sa propre equipe (nom + son choisi).
  socket.on('create-team', ({ name, sound } = {}) => {
    if (typeof name !== 'string') return;
    const trimmed = name.trim();
    if (!trimmed) return;
    if (teams.includes(trimmed)) {
      socket.emit('create-team-rejected', { reason: 'Ce nom est deja pris.' });
      return;
    }
    if (teams.length === 0) { sessionStartedAt = Date.now(); sessionPlayedEpreuveNames = []; }
    teams.push(trimmed);
    teamScores[trimmed] = 0;
    teamSounds[trimmed] = typeof sound === 'string' ? sound : 'cloche';
    // Diffuser le nouvel etat AVANT la confirmation : le client doit deja voir
    // la nouvelle equipe dans latestState quand il traite 'create-team-accepted'
    // (sinon son render() la croit inexistante et annule la selection).
    broadcastState();
    socket.emit('create-team-accepted', { name: trimmed });
  });

  // Envoye par l'ecran animateur : verrouille tous les buzzers (plus personne ne peut buzzer).
  socket.on('lock-all', () => {
    clearAnswerDeadlineTimer();
    pauseReflectionTimer();
    round.open = false;
    broadcastState();
  });

  // Envoye par l'ecran animateur : reouvre le buzzer a TOUTES les equipes (remise a zero complete,
  // y compris le temps pour buzzer si l'epreuve en a un).
  socket.on('unlock-all', () => {
    if (buzzerNotApplicable()) return;
    if (game.scenario && !game.menuVisible && !game.epreuveStarted) return; // voir open-round
    if (game.q && game.q.phase === 'announce') return; // la question n'est pas encore revelee
    clearAnswerDeadlineTimer();
    // Capturer le temps qu'il reste AVANT de reinitialiser le round : que le
    // minuteur soit en pause (round.reflectionRemainingMs) ou en train de
    // tourner (round.reflectionEndsAt, personne actif), il ne doit jamais
    // repartir de zero suite a un simple "Deverrouiller tout".
    const savedRemaining = round.reflectionRemainingMs != null
      ? round.reflectionRemainingMs
      : (round.reflectionEndsAt ? Math.max(0, round.reflectionEndsAt - Date.now()) : null);
    clearReflectionTimer();
    const startedAt = round.startedAt || Date.now();
    round = freshRound();
    round.open = true;
    round.startedAt = startedAt;
    if (savedRemaining != null) {
      round.reflectionRemainingMs = savedRemaining;
      resumeReflectionTimer();
    } else {
      const info = currentQuestionInfo();
      if (info && info.timerEnabled && info.timerSeconds > 0) {
        startReflectionTimer(info.timerSeconds * 1000);
      }
    }
    broadcastState();
  });

  // Envoye par l'ecran animateur : reouvre uniquement pour les equipes qui n'ont pas
  // encore repondu (les equipes deja exclues le restent).
  socket.on('unlock-remaining', () => {
    if (buzzerNotApplicable()) return;
    if (game.scenario && !game.menuVisible && !game.epreuveStarted) return; // voir open-round
    if (game.q && game.q.phase === 'announce') return; // la question n'est pas encore revelee
    clearAnswerDeadlineTimer();
    round.open = true;
    round.buzzes = [];
    round.activeIndex = null;
    round.activeTeam = null;
    round.answerDeadlineAt = null;
    resumeReflectionTimer();
    broadcastState();
  });

  // Envoye par l'ecran animateur pour changer les reglages du buzzer.
  socket.on('set-config', (incomingConfig) => {
    if (!incomingConfig || typeof incomingConfig !== 'object') return;
    if (incomingConfig.buzzMode === 'single' || incomingConfig.buzzMode === 'podium3') {
      config.buzzMode = incomingConfig.buzzMode;
    }
    if (typeof incomingConfig.excludeWrongTeamAfterCooldown === 'boolean') {
      config.excludeWrongTeamAfterCooldown = incomingConfig.excludeWrongTeamAfterCooldown;
    }
    if (typeof incomingConfig.maxAnswerSeconds === 'number' && incomingConfig.maxAnswerSeconds >= 0) {
      config.maxAnswerSeconds = incomingConfig.maxAnswerSeconds;
    }
    if (typeof incomingConfig.buzzVolume === 'number' && incomingConfig.buzzVolume >= 0 && incomingConfig.buzzVolume <= 1) {
      config.buzzVolume = incomingConfig.buzzVolume;
    }
    setSettingStmt.run('buzz_config', JSON.stringify(config));
    broadcastState();
  });

  // Envoye par l'ecran animateur pour ouvrir une nouvelle manche de buzz (question de type buzzer,
  // hors scenario, ou pour relancer manuellement la question courante).
  socket.on('open-round', () => {
    if (buzzerNotApplicable()) return;
    // Une epreuve de scenario armee mais pas encore demarree ne doit pas pouvoir
    // etre ouverte par ce raccourci : ca passe par "Lancer l'epreuve" uniquement.
    if (game.scenario && !game.menuVisible && !game.epreuveStarted) return;
    if (game.q && game.q.phase === 'announce') return; // la question n'est pas encore revelee
    clearAnswerDeadlineTimer();
    clearReflectionTimer();
    round = freshRound();
    round.open = true;
    round.startedAt = Date.now();
    const info = currentQuestionInfo();
    if (info && info.timerEnabled && info.timerSeconds > 0) {
      startReflectionTimer(info.timerSeconds * 1000);
    }
    broadcastState();
  });

  // Envoye par un telephone joueur (question de type buzzer).
  socket.on('buzz', (team) => {
    if (!round.open || mediaPending()) return;
    if (typeof team !== 'string' || !teams.includes(team)) return;
    if (round.excludedTeams.includes(team)) return;
    if (!buzzAllowedByMode(team)) return;
    if (round.buzzes.some((b) => b.team === team)) return; // deja buzze pour cette collecte
    if (round.buzzes.length >= capForMode()) return; // podium (ou buzzer unique) deja complet

    const ts = Date.now() - round.startedAt;
    round.buzzes.push({ team, ts });
    if (round.activeIndex === null) {
      setActiveIndex(round.buzzes.length - 1);
    }
    if (!sessionStats.fastestBuzz || ts < sessionStats.fastestBuzz.ms) {
      sessionStats.fastestBuzz = { team, ms: ts };
    }
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire en cliquant sur une equipe de la file d'attente :
  // lui donne la parole immediatement, hors ordre d'arrivee (utile si l'animateur
  // veut passer directement a une equipe precise). Reutilise setActiveIndex, qui
  // gere deja la pause du minuteur de reflexion et le lancement du temps de parole
  // (round.answerDeadlineAt, affiche cote display) exactement comme un buzz normal.
  socket.on('select-active-buzz', (team) => {
    if (!round.open) return;
    if (typeof team !== 'string') return;
    if (round.excludedTeams.includes(team)) return; // equipe deja fautive pour cette question
    const idx = round.buzzes.findIndex((b) => b.team === team);
    if (idx === -1 || idx === round.activeIndex) return;
    setActiveIndex(idx);
    broadcastState();
  });

  // Envoye par le bouton "Annuler la derniere validation" quand l'action a
  // tort etait une mauvaise reponse : reintegre l'equipe dans la question en
  // cours (elle redevient eligible pour buzzer/repondre). Filet de securite
  // pour un clic accidentel sur "Mauvaise reponse" - ne touche volontairement
  // pas aux minuteurs/a la position dans la file, seulement a l'exclusion.
  socket.on('unexclude-team', (team) => {
    if (typeof team !== 'string') return;
    const idx = round.excludedTeams.indexOf(team);
    if (idx === -1) return;
    round.excludedTeams.splice(idx, 1);
    broadcastState();
  });

  // Envoye par l'ecran animateur : la reponse de l'equipe active (buzzer) etait bonne.
  // Les points sont geres cote animateur (localStorage, puis re-synchronises) ;
  // ici on cloture simplement la manche de buzz.
  // payload optionnel { points, team } : le montant de points est deja connu cote
  // gestionnaire au moment du clic (modale de points), autant l'annoncer au display
  // plutot que de le re-deviner cote serveur.
  // Avec un mode de jeu (ou un modificateur), les points sont calcules ici (payload.points ignore) et
  // annonces dans l'accuse de reception { ok, auto, team, points } ; sinon l'animateur les a deja saisis.
  socket.on('resolve-correct', (payload, maybeAck) => {
    const ack = typeof payload === 'function' ? payload : maybeAck;
    const { points, team } = (payload && typeof payload === 'object') ? payload : {};
    const resolvedTeam = typeof team === 'string' && team ? team : round.activeTeam;
    let awarded = typeof points === 'number' ? points : null;
    let auto = false;
    const info = currentQuestionInfo();
    if (resolvedTeam && teams.includes(resolvedTeam) && autoActive(info) && game.q && game.q.phase === 'play' && !game.q.settled) {
      auto = true;
      captureUndo('correct', resolvedTeam);
      const buzz = round.buzzes.find((b) => b.team === resolvedTeam);
      awarded = scoreCorrect(resolvedTeam, info, { elapsedMs: buzz ? buzz.ts : Date.now() - game.q.openedAt }).points;
      settleQuestion(); // buzzer : la question est terminee, les autres equipes perdent serie et mise
      commitUndo();
    }
    if (!auto && resolvedTeam) { fireFx('first-correct', { team: resolvedTeam }); fireFx('correct', { team: resolvedTeam }); }
    clearAnswerDeadlineTimer();
    clearReflectionTimer();
    round = freshRound();
    if (resolvedTeam) {
      round.lastResult = { team: resolvedTeam, correct: true, points: awarded, ts: Date.now() };
      if (!auto) countCorrect(resolvedTeam); // sinon deja compte par scoreCorrect
    }
    // Bonne reponse : la question est terminee, pas de reprise de la musique/du minuteur.
    game.mediaPlaying = false;
    broadcastState();
    if (typeof ack === 'function') ack({ ok: true, auto, team: resolvedTeam, points: awarded });
  });

  // Envoye par l'ecran animateur : la reponse de l'equipe active (buzzer) etait mauvaise.
  socket.on('resolve-wrong', (payload, maybeAck) => {
    const ack = typeof payload === 'function' ? payload : maybeAck;
    const undoBefore = lastAutoUndo;
    const wrongTeam = round.activeTeam;
    handleWrong();
    if (!(lastAutoUndo !== undoBefore && lastAutoUndo && lastAutoUndo.kind === 'wrong') && wrongTeam) fireFx('wrong', { team: wrongTeam });
    broadcastState();
    if (typeof ack === 'function') ack({ ok: true, auto: lastAutoUndo !== undoBefore && !!lastAutoUndo && lastAutoUndo.kind === 'wrong' });
  });

  // ---- Modes de jeu ----
  // Annule la derniere bonne/mauvaise reponse calculee automatiquement (scores, vies, serie, pari).
  socket.on('undo-auto', (payload, maybeAck) => {
    const ack = typeof payload === 'function' ? payload : maybeAck;
    const ok = undoLastAuto();
    if (ok) broadcastState();
    if (typeof ack === 'function') ack({ ok });
  });
  // Phase d'annonce : un telephone enregistre le joker / la mise de son equipe.
  socket.on('set-decision', ({ team, joker, bet } = {}, ack) => {
    const result = setDecision(team, { joker, bet });
    if (result.ok) broadcastState();
    if (typeof ack === 'function') ack(result);
  });
  // L'animateur revele la question sans attendre la fin du decompte de decision.
  socket.on('reveal-question', () => {
    if (revealQuestion()) broadcastState();
  });
  // L'animateur clot la question (qcm/direct) : les equipes sans bonne reponse perdent serie et mise.
  socket.on('close-question', () => {
    const q = game.q;
    if (!q || q.phase !== 'play') return;
    settleQuestion();
    broadcastState();
  });
  // Eliminatoire : l'animateur rend (ou retire) une vie a une equipe.
  socket.on('adjust-life', ({ team, delta } = {}) => {
    const info = currentQuestionInfo();
    if (!info || !teams.includes(team) || !info.modeSettings.elimination.enabled) return;
    const s = info.modeSettings;
    const d = delta < 0 ? -1 : 1;
    game.mode.lives[team] = Math.min(s.elimination.lives + 5, Math.max(0, livesOf(team, s) + d));
    broadcastState();
  });
  // Mort subite : l'animateur libere la main (l'equipe ne repond plus, ou temps depasse).
  socket.on('release-hold', () => {
    if (game.mode.holder === null) return;
    game.mode.holder = null;
    broadcastState();
  });

  // --- Scenario / questions qcm-direct ---

  // Declenchement manuel d'un effet (boite a effets du gestionnaire) : { fx, caption, phones }.
  socket.on('play-fx', (payload) => {
    const p = payload && typeof payload === 'object' ? payload : {};
    const built = fxMod.buildPayload(String(p.fx || ''), String(p.caption || '').slice(0, 80), { team: '' }, fxLibraryMap(), fxRemoved());
    if (built) emitFx(Object.assign(built, { phones: !!p.phones, event: 'manual' }));
  });
  socket.on('resume-game', () => { if (restoreSnapshot()) broadcastState(); });
  socket.on('discard-snapshot', () => { discardSnapshot(); broadcastState(); });

  socket.on('launch-scenario', (scenarioId) => {
    const loaded = loadScenarioIntoMemory(scenarioId);
    if (!loaded) return;
    // Basculer sur un nouveau scenario avec des equipes deja en jeu archive
    // automatiquement la partie en cours dans l'historique (les equipes et
    // leurs scores continuent, mais c'est une nouvelle "partie" pour l'historique).
    if (teams.length > 0) {
      persistFinishedSession();
      sessionStartedAt = Date.now();
      resetSessionStats();
    }
    game.scenario = loaded;
    game.epreuveIndex = 0;
    game.questionIndex = 0;
    game.playedEpreuveIds = [];
    game.skippedIds = [];
    game.q = null;
    game.mode = freshModeState();
    game.jokersUsedScenario = {};
    lastAutoUndo = null;
    clearVote();
    lastLeader = null;
    game.showMenuOnDisplay = loaded.show_menu_on_display; // valeur par defaut du scenario, ajustable a la volee ensuite
    displayMessage = null; // le contenu du jeu prend le relais de l'ecran d'attente
    scoreboardVisible = null; // masque un eventuel classement de fin de partie encore affiche
    showEpreuveMenu();
    clearAutoTimer();
    game.auto = null;
    if (loaded.autopilot) { game.showMenuOnDisplay = false; autoStart(); } // pas de menu a l'ecran : le serveur choisit les epreuves
    else maybeAutoVote(); // premiere etape = vote a lancement automatique
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire pour basculer a la volee l'affichage du
  // menu des epreuves sur le display (independamment du reglage par defaut
  // enregistre sur le scenario).
  socket.on('toggle-menu-on-display', (value) => {
    if (typeof value !== 'boolean') return;
    game.showMenuOnDisplay = value;
    broadcastState();
  });

  // Mode repetition : bascule a la volee (voir persistFinishedSession, qui
  // saute l'ecriture en base tant qu'il est actif). Pense a etre reactive
  // pour la vraie soiree - reste actif tant que le serveur tourne.
  socket.on('set-rehearsal-mode', (value) => {
    if (typeof value !== 'boolean') return;
    rehearsalMode = value;
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire pour cloturer explicitement la partie : archive
  // dans l'historique, vide les equipes (nouvelle partie a venir) et affiche le
  // classement final sur le display avec le message de fin.
  socket.on('close-game', (ack) => {
    const reply = typeof ack === 'function' ? ack : () => {};
    if (teams.length === 0 && !game.scenario) { reply({ ok: false }); return; }
    game.auto = null;
    clearAutoTimer();
    if (game.scenario) showEpreuveMenu();
    const archived = closeGameNow();
    // Retour a l'accueil : le scenario est decharge, le gestionnaire invite a en choisir un.
    clearVote();
    game.scenario = null;
    game.epreuveIndex = 0;
    game.questionIndex = 0;
    game.playedEpreuveIds = [];
    game.skippedIds = [];
    broadcastState();
    reply({ ok: true, archived });
  });

  // Envoye par l'ecran gestionnaire pour revenir au menu de choix des epreuves
  // (ex. une fois une epreuve terminee, ou pour changer d'avis en cours de route).
  socket.on('show-epreuve-menu', () => {
    if (!game.scenario) return;
    const wasStarted = game.epreuveStarted;
    settleQuestion();
    const recap = wasStarted ? buildEpreuveRecap() : null;
    showEpreuveMenu();
    if (wasStarted) maybeAutoVote(); // retour au menu apres une epreuve jouee
    if (recap && !vote) scoreboardVisible = recap;
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire pour lancer une epreuve precise du scenario
  // (choisie dans le menu), dans n'importe quel ordre, jouee ou non.
  // Choisit l'epreuve (question 1 armee, previsualisable cote gestionnaire) mais
  // NE DEMARRE RIEN : ni round de buzz, ni minuteur, ni lecture audio/video. Ca
  // attend le clic explicite sur "Lancer l'epreuve" (voir start-epreuve) pour
  // eviter qu'une piste ne parte de facon impromptue des le choix de l'epreuve.
  socket.on('launch-epreuve', (epreuveId) => {
    if (launchEpreuve(epreuveId)) broadcastState();
  });

  // ---- Vote facultatif de l'epreuve suivante (voir startVote / closeVote) ----
  socket.on('start-vote', (opts, ack) => {
    const result = startVote(opts);
    if (result.ok) broadcastState();
    if (typeof ack === 'function') ack(result);
  });
  socket.on('start-step-vote', ({ group } = {}, ack) => {
    const result = startStepVote(group);
    if (result.ok) broadcastState();
    if (typeof ack === 'function') ack(result);
  });
  socket.on('cast-vote', ({ team, epreuveId } = {}, ack) => {
    const ok = !gamePaused() && !!vote && vote.status === 'open' && typeof team === 'string' && voteVoters().includes(team) && vote.options.includes(epreuveId);
    if (ok) {
      vote.votes[team] = epreuveId;
      if (voteVoters().every((t) => vote.votes[t] !== undefined)) closeVote(); // tous les votants ont vote
      broadcastState();
    }
    if (typeof ack === 'function') ack({ ok });
  });
  socket.on('end-vote', () => { closeVote(); broadcastState(); });
  socket.on('cancel-vote', () => {
    if (autoOn() && game.auto.phase === 'vote') closeVote(); // sans animateur, un vote annule ne doit pas bloquer
    else clearVote();
    broadcastState();
  });
  // L'animateur tranche (egalite, ou simple envie de changer d'avis) apres cloture.
  socket.on('set-vote-winner', (epreuveId) => {
    if (!vote || vote.status !== 'closed' || !vote.options.includes(epreuveId)) return;
    vote.winnerId = epreuveId;
    vote.needsHost = false;
    vote.drawn = false;
    vote.tiedIds = [];
    scheduleVoteAutoLaunch(5000);
    broadcastState();
  });

  // Envoye par le bouton "Lancer l'epreuve" du gestionnaire : ouvre reellement la
  // premiere question (round de buzz, minuteur, lecture audio/video demarree).
  socket.on('start-epreuve', () => {
    if (startEpreuveNow()) broadcastState();
  });

  // ---- Scenario autonome : « Pret ! » des equipes et reprise en main par l'animateur ----
  socket.on('set-ready', ({ team } = {}, ack) => {
    if (!autoOn() || game.auto.paused || !['lobby', 'intro'].includes(game.auto.phase)) { if (typeof ack === 'function') ack({ ok: false }); return; }
    if (typeof team !== 'string' || !teams.includes(team)) { if (typeof ack === 'function') ack({ ok: false }); return; }
    game.auto.ready[team] = true;
    autoCheckReady();
    broadcastState();
    if (typeof ack === 'function') ack({ ok: true });
  });
  socket.on('auto-pause', () => { if (autoPause()) broadcastState(); });
  socket.on('auto-resume', () => { if (autoResume()) broadcastState(); });
  // Sans animateur : n'importe quelle equipe peut demander une pause, et relancer le jeu.
  socket.on('player-pause', ({ team } = {}, ack) => {
    const ok = typeof team === 'string' && teams.includes(team) && autoPause(team);
    if (ok) broadcastState();
    if (typeof ack === 'function') ack({ ok });
  });
  socket.on('player-resume', ({ team } = {}, ack) => {
    const ok = typeof team === 'string' && teams.includes(team) && autoResume();
    if (ok) broadcastState();
    if (typeof ack === 'function') ack({ ok });
  });
  socket.on('auto-skip', () => { // passe l'etape en cours (fin de l'attente, question suivante, epreuve suivante)
    if (!autoOn()) return;
    autoResume(); // passer l'etape leve aussi la pause
    const a = game.auto;
    if (a.phase === 'vote') {
      if (vote && vote.status === 'open') closeVote(); else launchVoteWinner();
    } else if (autoPending) {
      const { fn, field } = autoPending;
      if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
      autoPending = null;
      if (field) a[field] = null;
      fn();
    } else if (a.phase === 'play' && game.q && game.q.phase === 'announce') {
      revealQuestion();
    } else if (a.phase === 'play' && !game.q.answerRevealed) {
      revealAnswer();
    }
    broadcastState();
  });
  socket.on('auto-stop', () => { // l'animateur reprend la main : le scenario continue en mode manuel
    if (!game.auto) return;
    autoResume(); // l'animateur reprend la main sur un jeu qui tourne
    clearAutoTimer();
    if (game.auto.phase === 'vote') clearVote();
    game.auto = null;
    broadcastState();
  });

  socket.on('next-question', () => { advanceQuestion(1); broadcastState(); });
  socket.on('prev-question', () => { advanceQuestion(-1); broadcastState(); });

  // Envoye UNIQUEMENT par l'ecran gestionnaire (le display n'a aucun controle) pour
  // demarrer/mettre en pause la piste audio/video de la question courante ; diffuse
  // a tous les ecrans pour qu'ils restent synchronises (voir syncMediaPlayback cote client).
  // Envoye par l'ecran qui joue le son (display, ou gestionnaire seul) quand la piste/video de la
  // question joue REELLEMENT : c'est alors que le decompte pour buzzer demarre, aligne sur la musique.
  socket.on('media-started', () => {
    // Envoye par l'ecran qui joue le son (projecteur, sans connexion, ou gestionnaire) : jamais un telephone.
    if (socketRoles.get(socket.id) !== 'display' && !socket.data.isManager()) return;
    if (!game.mediaPlaying || round.activeTeam) return;
    if (releaseMedia()) { broadcastState(); return; }
    if (!round.awaitingMediaStart) return;
    resumeReflectionTimer();
    broadcastState();
  });

  // Gestionnaire : active/desactive toute la fonction musique sur les telephones.
  socket.on('set-display-sort', (sorted) => {
    displaySortByScore = !!sorted;
    db.prepare("INSERT INTO settings (key, value) VALUES ('display_sort_by_score', ?) ON CONFLICT(key) DO UPDATE SET value = excluded.value")
      .run(displaySortByScore ? '1' : '0');
    broadcastState();
  });

  socket.on('set-phone-music-enabled', (enabled) => {
    if (typeof enabled !== 'boolean') return;
    phoneMusicEnabled = enabled;
    broadcastState();
  });

  // Gestionnaire : coupe/retablit la musique des telephones (toutes les equipes, ou une seule si 'team' est donne).
  socket.on('set-phone-mute', (msg) => {
    if (!msg || typeof msg.muted !== 'boolean') return;
    if (typeof msg.team === 'string' && msg.team) {
      if (phoneMuteAll && !msg.muted) {
        // Retablir une equipe quand tout est coupe : on bascule en mode "equipe par equipe", toutes les autres restent coupees.
        phoneMuteAll = false;
        phoneMutedTeams = new Set(teams.filter((t) => t !== msg.team));
      } else if (msg.muted) phoneMutedTeams.add(msg.team);
      else phoneMutedTeams.delete(msg.team);
    } else {
      phoneMuteAll = msg.muted;
      if (!msg.muted) phoneMutedTeams.clear();
    }
    broadcastState();
  });

  // Le lecteur integre (YouTube/Spotify) de l'ecran qui joue le son a echoue : on previent l'animateur.
  socket.on('embed-error', (code) => {
    // Scenario autonome : personne pour corriger, la question dont le media ne demarre pas est zappee (repli).
    if (socketRoles.get(socket.id) === 'display' && autoOn() && !game.auto.paused && game.auto.phase === 'play' && game.q && game.q.phase === 'play' && !game.q.answerRevealed) {
      const info = currentQuestionInfo();
      if (info && info.question && info.question.media_url) {
        if (autoTimer) { clearTimeout(autoTimer); autoTimer = null; }
        autoPending = null;
        clearAnswerRevealTimer();
        autoAdvance();
        broadcastState();
      }
    }
    for (const [id, sk] of io.sockets.sockets) if (socketRoles.get(id) === 'control' && sk.data.isManager()) sk.emit('embed-error', { code: String(code || '').slice(0, 20) });
  });
  socket.on('set-media-playing', (playing) => {
    if (typeof playing !== 'boolean') return;
    game.mediaPlaying = playing;
    // Le decompte pour buzzer (round.reflectionEndsAt) tourne pendant que la
    // question joue : le mettre en pause en meme temps que la piste (l'animateur
    // coupe le son pour discuter, par ex.) plutot que de le laisser decompter
    // dans le vide. A la reprise, on ne le relance que si aucune equipe n'est
    // deja active (sinon il est deja en pause pour cette raison-la, geree par
    // setActiveIndex/handleWrong - pas de resume premature pendant une reponse).
    if (playing) {
      if (!round.activeTeam) resumeReflectionTimer();
    } else {
      pauseReflectionTimer();
    }
    broadcastState();
  });

  // Envoye par l'ecran gestionnaire quand il fait glisser la barre de lecture
  // (evenement natif "seeked") : jusqu'ici seul l'etat lecture/pause etait
  // synchronise, pas la position, donc deplacer le curseur n'avait aucun effet
  // sur ce qui etait reellement diffuse. mediaSeekToken change a chaque appel
  // pour que les clients sachent qu'il s'agit d'une NOUVELLE demande (et non
  // le simple renvoi du dernier etat connu a chaque broadcastState()).
  socket.on('set-media-position', (seconds) => {
    if (typeof seconds !== 'number' || !isFinite(seconds) || seconds < 0) return;
    game.mediaSeekSeconds = seconds;
    game.mediaSeekToken++;
    broadcastState();
  });

  // Envoye par un telephone joueur pour une question qcm/direct : une seule reponse par equipe.
  socket.on('submit-answer', ({ team, value } = {}) => {
    const info = currentQuestionInfo();
    if (gamePaused() || mediaPending() || !info || info.responseType === 'buzzer' || !game.epreuveStarted) return;
    if (typeof team !== 'string' || !teams.includes(team)) return;
    if (game.answers[team]) return;
    if (game.q && (game.q.phase !== 'play' || game.q.settled || game.q.answerRevealed)) return; // question pas encore revelee, cloturee, ou reponse deja revelee
    if (isEliminated(team, info.modeSettings)) return;
    game.answers[team] = { value, ts: Date.now() };
    // QCM avec mode de jeu : la bonne reponse est connue, les points sont attribues tout de suite.
    const correctIndex = info.question.qcm_correct_index;
    if (info.responseType === 'qcm' && autoActive(info) && typeof correctIndex === 'number' && game.q) {
      captureUndo('answer', team);
      scoreAnswer(team, info, Number(value) === correctIndex);
      commitUndo();
    }
    scheduleAnswerRevealIfAllAnswered();
    broadcastState();
  });

  // L'animateur revele la bonne reponse du QCM (display + telephones).
  socket.on('reveal-answer', () => { if (revealAnswer()) broadcastState(); });

  // Envoye par l'ecran animateur pour valider/refuser la reponse d'une equipe (qcm/direct) ;
  // applique les points par defaut de l'epreuve (ou l'override du scenario), sauf montant fourni.
  socket.on('validate-answer', ({ team, correct, points } = {}) => {
    const info = currentQuestionInfo();
    if (!info) return;
    if (typeof team !== 'string' || !teams.includes(team)) return;
    if (autoActive(info) && game.q && game.q.phase === 'play' && !game.q.settled) {
      // Modes de jeu : le serveur calcule les points ; une seule validation par equipe et par question.
      if (game.validations[team] || !game.answers[team]) return;
      captureUndo('answer', team);
      scoreAnswer(team, info, !!correct);
      commitUndo();
      broadcastState();
      return;
    }
    const awarded = correct ? (typeof points === 'number' ? points : info.defaultPoints) : 0;
    const wasCorrect = !!game.validations[team] && game.validations[team].status === 'correct';
    if (!!correct !== wasCorrect) countCorrect(team, correct ? 1 : -1);
    game.validations[team] = { status: correct ? 'correct' : 'wrong', points: awarded };
    if (correct) {
      teamScores[team] = (teamScores[team] || 0) + awarded;
      if (!Object.values(game.validations).some((v) => v !== game.validations[team] && v.status === 'correct')) fireFx('first-correct', { team });
      fireFx('correct', { team });
    } else {
      fireFx('wrong', { team });
    }
    broadcastState();
  });
});
}

function persistFinishedSession() {
  if (!sessionStartedAt || teams.length === 0) return;
  if (rehearsalMode) {
    // Mode repetition : la partie ne doit laisser aucune trace dans
    // l'historique (utile pour tester tout le deroule avant la vraie soiree
    // sans polluer les vraies statistiques).
    sessionStartedAt = null;
    sessionPlayedEpreuveNames = [];
    return;
  }
  const shareToken = crypto.randomUUID();
  const gameId = insertGame.run(sessionStartedAt, Date.now(), JSON.stringify(sessionPlayedEpreuveNames), shareToken).lastInsertRowid;
  if (game.scenario && game.scenario.name) db.prepare('UPDATE games SET scenario_name=? WHERE id=?').run(String(game.scenario.name).slice(0, 200), gameId);
  teams.forEach((teamName) => {
    insertGameTeam.run(gameId, teamName, teamScores[teamName] || 0);
  });
  sessionStartedAt = null;
  sessionPlayedEpreuveNames = [];
}

// Socket.IO s'attache a un serveur HTTP, pas a une app Express. Deux modes :
// - autonome (node server.js) : serveur HTTP propre a l'app, chemin /socket.io ;
// - monte dans la passerelle node-gateway (apps/<nom>/) : la passerelle appelle
//   attachToServer() avec SON serveur HTTP et le prefixe de montage (ex. /quiz),
//   Socket.IO ecoute alors sur /quiz/socket.io. Voir README.md ("Passerelle").
function createIo(httpServer, mountPath) {
  const prefix = String(mountPath || '').replace(/\/+$/, '');
  // Derriere la passerelle : meme origine, donc aucun CORS (un site tiers ne peut pas ouvrir de socket vers ce serveur).
  io = new Server(httpServer, { cors: { origin: gatewayIdentify ? false : '*' }, path: prefix + '/socket.io' });
  registerSocketHandlers();
}

app.attachToServer = (httpServer, options) => {
  if (io) return; // deja attache
  if (options && typeof options.identify === 'function') gatewayIdentify = options.identify;
  createIo(httpServer, options && options.mountPath);
};
loadPendingSnapshot();
module.exports = app;

if (require.main === module) {
  createIo(server, '');
  const PORT = process.env.PORT || 3000;
  server.listen(PORT, () => {
    console.log(`Buzz server listening on port ${PORT}`);
  });
}
