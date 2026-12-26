'use strict';
// Export / import d'epreuves et de scenarios sous forme d'archive ZIP : `quiz.json` (structure) + dossier `medias/`.
// Un scenario exporte emporte ses epreuves ; a l'import, les epreuves qui n'existent pas encore (meme nom) sont creees,
// les autres reutilisees. Un `.json` seul (sans medias) est aussi accepte a l'import.
//
// Format (version 1) :
//  { format: 'thebigteamquiz', version: 1, exported_at,
//    epreuves: [{ name, response_type, category, default_points, timer_enabled, timer_seconds, host_note, mode_settings,
//                 questions: [{ text, images: ['medias/a.jpg'], audio, video, qcm_options, qcm_correct_index,
//                               host_note, hint, teaser, media_url, media_start, media_show }] }],
//    scenarios: [{ name, show_menu_on_display, vote_settings,
//                  epreuves: [{ name, response_type_override, default_points_override, mode_override }] }] }
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const { createZip, readZip } = require('./archive');

const FORMAT = 'thebigteamquiz';
const TYPES = ['buzzer', 'qcm', 'direct'];
const str = (v, max) => (typeof v === 'string' && v.trim() ? v.slice(0, max || 5000) : null);

function create(deps) {
  const { db, gm, fx, uploadsDir, frontRoot, normalizeVoteSettings, normalizeMedia, uploadExt } = deps;

  // Fichier local d'une reference de media (/uploads/x, medias/x, pictures/x) ; null si externe ou introuvable.
  function localFile(ref) {
    if (typeof ref !== 'string') return null;
    let rel = ref.split(/[?#]/)[0];
    try { rel = decodeURIComponent(rel); } catch (e) { return null; }
    let abs = null;
    if (/^\/?uploads\//.test(rel)) abs = path.join(uploadsDir, rel.replace(/^\/?uploads\//, ''));
    else if (/^\/?(medias|pictures)\//.test(rel)) abs = path.join(frontRoot, rel.replace(/^\//, ''));
    if (!abs) return null;
    const base = abs.startsWith(uploadsDir) ? uploadsDir : frontRoot;
    const norm = path.normalize(abs);
    if (!norm.startsWith(base + path.sep)) return null;
    try { return fs.statSync(norm).isFile() ? norm : null; } catch (e) { return null; }
  }

  // ---- Export ----
  // selection : { epreuves: [id], scenarios: [id] } ; sans selection : tout.
  function buildExport(selection) {
    const sel = selection || {};
    const allEp = db.prepare('SELECT * FROM epreuves ORDER BY id').all();
    const allSc = db.prepare('SELECT * FROM scenarios ORDER BY id').all();
    const scIds = sel.all ? allSc.map((s) => s.id) : (sel.scenarios || []).map(Number);
    const epIds = new Set(sel.all ? allEp.map((e) => e.id) : (sel.epreuves || []).map(Number));
    const scenarios = allSc.filter((s) => scIds.includes(s.id));
    const links = db.prepare('SELECT se.*, e.name AS epreuve_name FROM scenario_epreuves se JOIN epreuves e ON e.id = se.epreuve_id WHERE se.scenario_id = ? ORDER BY se.order_index');
    const linkRows = {};
    scenarios.forEach((s) => { linkRows[s.id] = links.all(s.id); linkRows[s.id].forEach((l) => epIds.add(l.epreuve_id)); });
    const files = new Map(); // nom dans l'archive -> chemin local
    const usedNames = new Set();
    const mediaName = (ref) => {
      const abs = localFile(ref);
      if (!abs) return ref; // lien externe : conserve tel quel
      for (const [name, p] of files) if (p === abs) return name;
      let base = path.basename(abs).replace(/[^\w.\-]+/g, '_');
      let name = 'medias/' + base, n = 2;
      while (usedNames.has(name)) name = 'medias/' + n++ + '_' + base;
      usedNames.add(name);
      files.set(name, abs);
      return name;
    };
    const epreuves = allEp.filter((e) => epIds.has(e.id)).map((e) => ({
      name: e.name, response_type: e.response_type, category: e.category, default_points: e.default_points,
      timer_enabled: !!e.timer_enabled, timer_seconds: e.timer_seconds, host_note: e.host_note, description: e.description || null, tags: (() => { try { return JSON.parse(e.tags || '[]'); } catch (x) { return []; } })(),
      mode_settings: gm.normalizeModeSettings(e.mode_settings),
      questions: db.prepare('SELECT * FROM questions WHERE epreuve_id = ? ORDER BY order_index').all(e.id).map((q) => ({
        text: q.text, images: (q.images ? JSON.parse(q.images) : []).map(mediaName),
        audio: q.audio_path ? mediaName(q.audio_path) : null, video: q.video_path ? mediaName(q.video_path) : null,
        qcm_options: q.qcm_options ? JSON.parse(q.qcm_options) : null, qcm_correct_index: q.qcm_correct_index,
        host_note: q.host_note, hint: q.hint, teaser: q.teaser, difficulty: q.difficulty || null, media_url: q.media_url, media_start: q.media_start, media_show: q.media_show ? true : undefined
      }))
    }));
    // Effets personnalises references par les regles des scenarios exportes (avec leurs medias).
    const fxKeys = new Set();
    const scenarioFx = {};
    scenarios.forEach((s) => {
      scenarioFx[s.id] = fx.normalizeRules(s.fx_rules);
      scenarioFx[s.id].rules.forEach((r) => { if (!fx.BUILTIN.some((b) => b.id === r.fx)) fxKeys.add(r.fx); });
    });
    const fxLib = db.prepare('SELECT * FROM fx_library').all().filter((row) => fxKeys.has(row.key)).map((row) => ({
      key: row.key, name: row.name, media: row.media ? mediaName(row.media) : null, sound: row.sound ? mediaName(row.sound) : null,
      animation: row.animation, jingle: row.jingle, duration: row.duration, caption: row.caption
    }));
    const doc = {
      format: FORMAT, version: 1, exported_at: new Date().toISOString(), epreuves, fx: fxLib,
      scenarios: scenarios.map((s) => ({
        name: s.name, description: s.description || null, show_menu_on_display: !!s.show_menu_on_display, vote_settings: normalizeVoteSettings(s.vote_settings), fx_rules: scenarioFx[s.id],
        epreuves: linkRows[s.id].map((l) => ({
          name: l.epreuve_name, response_type_override: l.response_type_override, default_points_override: l.default_points_override,
          mode_override: gm.sanitizeOverride(l.mode_override), duration_override: l.duration_override || null, pick_count: l.pick_count || null,
          vote_group: l.vote_group || null, vote_last: !!l.vote_last
        }))
      }))
    };
    const entries = [{ name: 'quiz.json', data: Buffer.from(JSON.stringify(doc, null, 2)) }];
    for (const [name, abs] of files) entries.push({ name, data: fs.readFileSync(abs), store: true });
    return { zip: createZip(entries), counts: { epreuves: epreuves.length, scenarios: scenarios.length, medias: files.size } };
  }

  // ---- Import ----
  function parseInput(buf) {
    let doc, zip = null;
    if (buf.length > 4 && buf[0] === 0x50 && buf[1] === 0x4b) {
      zip = readZip(buf);
      const entry = zip.get('quiz.json');
      if (!entry) throw new Error('quiz.json introuvable dans l\'archive');
      doc = JSON.parse(entry.read().toString('utf8'));
    } else {
      doc = JSON.parse(buf.toString('utf8'));
    }
    if (!doc || doc.format !== FORMAT || !Array.isArray(doc.epreuves || []) ) throw new Error('Fichier non reconnu (format "' + FORMAT + '" attendu)');
    if (doc.version > 1) throw new Error('Version d\'archive plus recente que cette plateforme');
    return { doc, zip };
  }

  function uniqueName(table, name) {
    const exists = db.prepare('SELECT 1 FROM ' + table + ' WHERE name = ?');
    if (!exists.get(name)) return name;
    let n = 2;
    while (exists.get(name + ' (' + n + ')')) n++;
    return name + ' (' + n + ')';
  }

  // opts : { dry, conflict: 'skip' | 'copy' | 'replace' }. 'replace' : met a jour (contenu remplace) ; 'skip' : une epreuve/un scenario de meme nom est reutilise / ignore ;
  // 'copy' : importe sous un nouveau nom. Renvoie un compte rendu.
  function runImport(buf, opts) {
    const o = opts || {};
    const { doc, zip } = parseInput(buf);
    const report = { epreuves: { created: [], reused: [], replaced: [] }, scenarios: { created: [], skipped: [], replaced: [] }, medias: 0, warnings: [] };
    const written = [];            // medias copies (a supprimer si l'import echoue)
    const mediaCache = new Map();  // nom d'archive -> /uploads/xxx
    const importMedia = (ref) => {
      if (typeof ref !== 'string' || !ref) return null;
      if (!/^medias\//.test(ref)) return /^https?:\/\//.test(ref) || /^\/?(uploads|medias|pictures)\//.test(ref) ? ref : null;
      if (mediaCache.has(ref)) return mediaCache.get(ref);
      const entry = zip && zip.get(ref);
      const ext = path.extname(ref).toLowerCase();
      if (!entry || !uploadExt.has(ext)) { report.warnings.push('Media absent ou non autorise : ' + ref); return null; }
      if (o.dry) { mediaCache.set(ref, '/uploads/(simulation)'); report.medias++; return '/uploads/(simulation)'; }
      const file = crypto.randomUUID() + ext;
      fs.writeFileSync(path.join(uploadsDir, file), entry.read());
      written.push(path.join(uploadsDir, file));
      mediaCache.set(ref, '/uploads/' + file);
      report.medias++;
      return '/uploads/' + file;
    };

    const idByName = new Map();    // nom d'epreuve (archive) -> id local
    const findEp = db.prepare('SELECT id FROM epreuves WHERE name = ? ORDER BY id LIMIT 1');
    const insEp = db.prepare('INSERT INTO epreuves (name, response_type, category, default_points, timer_enabled, timer_seconds, host_note, mode_settings, description) VALUES (?,?,?,?,?,?,?,?,?)');
    const insQ = db.prepare('INSERT INTO questions (epreuve_id, order_index, text, images, audio_path, video_path, qcm_options, qcm_correct_index, host_note, hint, media_url, media_start, teaser) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?)');
    const archiveEp = new Map((doc.epreuves || []).map((e) => [e && e.name, e]));

    const epFields = (e) => [TYPES.includes(e.response_type) ? e.response_type : 'buzzer', str(e.category, 100), Math.max(0, parseInt(e.default_points, 10)) || 10, e.timer_enabled ? 1 : 0,
      Math.max(1, parseInt(e.timer_seconds, 10)) || 30, str(e.host_note), JSON.stringify(gm.normalizeModeSettings(e.mode_settings)), str(e.description, 500)];
    const setTags = (id, e) => {
      const tags = (Array.isArray(e.tags) ? e.tags : []).map((x) => String(x || '').trim().slice(0, 30)).filter(Boolean).slice(0, 12);
      db.prepare('UPDATE epreuves SET tags=? WHERE id=?').run(JSON.stringify(tags), id);
    };
    const createEpreuve = (e, forcedName) => {
      const name = forcedName || str(e.name, 200);
      if (o.dry) return -1;
      const id = Number(insEp.run(name, ...epFields(e)).lastInsertRowid);
      setTags(id, e);
      fillQuestions(id, e);
      return id;
    };
    // 'replace' : met a jour l'epreuve locale de meme nom (reglages + toutes les questions remplacees ; l'id est conserve).
    const replaceEpreuve = (id, e) => {
      if (o.dry) return;
      db.prepare('UPDATE epreuves SET response_type=?, category=?, default_points=?, timer_enabled=?, timer_seconds=?, host_note=?, mode_settings=?, description=? WHERE id=?').run(...epFields(e), id);
      db.prepare('DELETE FROM questions WHERE epreuve_id = ?').run(id);
      setTags(id, e);
      fillQuestions(id, e);
    };
    const fillQuestions = (id, e) => {
      (Array.isArray(e.questions) ? e.questions : []).slice(0, 5000).forEach((q, i) => {
        if (!q || typeof q !== 'object') return;
        const media = normalizeMedia(q.media_url, q.media_start);
        const opts2 = Array.isArray(q.qcm_options) ? q.qcm_options.map((x) => String(x).slice(0, 500)).slice(0, 12) : null;
        const qid = insQ.run(id, i, str(q.text), JSON.stringify((Array.isArray(q.images) ? q.images : []).map(importMedia).filter(Boolean)),
          importMedia(q.audio || q.audio_path), importMedia(q.video || q.video_path),
          opts2 ? JSON.stringify(opts2) : null, Number.isInteger(q.qcm_correct_index) ? q.qcm_correct_index : null,
          str(q.host_note), str(q.hint), media.url, media.start, str(q.teaser, 1000)).lastInsertRowid;
        const dif = parseInt(q.difficulty, 10);
        if (dif >= 1 && dif <= 3) db.prepare('UPDATE questions SET difficulty=? WHERE id=?').run(dif, qid);
        if (q.media_show && media.url) db.prepare('UPDATE questions SET media_show=1 WHERE id=?').run(qid);
      });
    };

    // Resout une epreuve par son nom : locale si elle existe (et 'skip'), sinon creee depuis l'archive.
    const resolveEp = (name, fromScenario) => {
      if (idByName.has(name)) return idByName.get(name);
      const local = findEp.get(name);
      const src = archiveEp.get(name);
      let id = null;
      if (local && src && o.conflict === 'replace') {
        id = local.id;
        replaceEpreuve(id, src);
        if (!report.epreuves.replaced.includes(name)) report.epreuves.replaced.push(name);
      } else if (local && !(o.conflict === 'copy' && src && !fromScenario)) {
        id = local.id;
        if (!report.epreuves.reused.includes(name)) report.epreuves.reused.push(name);
      } else if (src) {
        const finalName = local ? uniqueName('epreuves', name) : name;
        id = createEpreuve(src, finalName);
        report.epreuves.created.push(finalName);
      } else {
        report.warnings.push('Epreuve « ' + name + ' » introuvable (ni dans l\'archive ni sur cette plateforme).');
      }
      idByName.set(name, id);
      return id;
    };

    db.exec('BEGIN');
    try {
      (Array.isArray(doc.fx) ? doc.fx : []).slice(0, 200).forEach((f) => {
        if (!f || typeof f.key !== 'string' || !/^[\w\-]{3,60}$/.test(f.key)) return;
        if (db.prepare('SELECT 1 FROM fx_library WHERE key = ?').get(f.key)) return;
        report.fx = (report.fx || 0) + 1;
        const c = fx.normalizeCustom({ name: f.name, media: importMedia(f.media), sound: importMedia(f.sound), animation: f.animation, jingle: f.jingle, duration: (Number(f.duration) || 4000) / 1000, caption: f.caption });
        if (!c || o.dry) return;
        db.prepare('INSERT INTO fx_library (key, name, media, sound, animation, jingle, duration, caption) VALUES (?,?,?,?,?,?,?,?)')
          .run(f.key, c.name, c.media, c.sound, c.animation, c.jingle, c.duration, c.caption || null);
      });
      (doc.epreuves || []).forEach((e) => {
        if (!e || !str(e.name, 200)) { report.warnings.push('Epreuve sans nom ignoree.'); return; }
        resolveEp(e.name, false);
      });
      const insSc = db.prepare('INSERT INTO scenarios (name, show_menu_on_display, vote_settings, fx_rules, description) VALUES (?,?,?,?,?)');
      const insLink = db.prepare('INSERT INTO scenario_epreuves (scenario_id, epreuve_id, order_index, response_type_override, default_points_override, mode_override) VALUES (?,?,?,?,?,?)');
      (doc.scenarios || []).forEach((s) => {
        if (!s || !str(s.name, 200)) { report.warnings.push('Scenario sans nom ignore.'); return; }
        const taken = db.prepare('SELECT id FROM scenarios WHERE name = ?').get(s.name);
        const replacing = taken && o.conflict === 'replace';
        if (taken && o.conflict !== 'copy' && !replacing) { report.scenarios.skipped.push(s.name); return; }
        const finalName = taken && !replacing ? uniqueName('scenarios', s.name) : s.name;
        const links = [];
        (Array.isArray(s.epreuves) ? s.epreuves : []).forEach((l) => {
          const name = l && str(l.name, 200);
          if (!name) return;
          const id = resolveEp(name, true);
          if (id === null) return;
          links.push({ id, l });
        });
        if (!o.dry) {
          let sid;
          if (replacing) {
            sid = taken.id;
            db.prepare('UPDATE scenarios SET show_menu_on_display=?, vote_settings=?, fx_rules=?, description=? WHERE id=?')
              .run(s.show_menu_on_display === false ? 0 : 1, JSON.stringify(normalizeVoteSettings(s.vote_settings)), JSON.stringify(fx.normalizeRules(s.fx_rules)), str(s.description, 500), sid);
            db.prepare('DELETE FROM scenario_epreuves WHERE scenario_id = ?').run(sid);
          } else {
            sid = Number(insSc.run(finalName, s.show_menu_on_display === false ? 0 : 1, JSON.stringify(normalizeVoteSettings(s.vote_settings)), JSON.stringify(fx.normalizeRules(s.fx_rules)), str(s.description, 500)).lastInsertRowid);
          }
          links.forEach(({ id, l }, i) => {
            const ov = gm.sanitizeOverride(l.mode_override);
            const lid = insLink.run(sid, id, i, TYPES.includes(l.response_type_override) ? l.response_type_override : null,
              parseInt(l.default_points_override, 10) || null, ov ? JSON.stringify(ov) : null).lastInsertRowid;
            const dur = parseInt(l.duration_override, 10), pick = parseInt(l.pick_count, 10);
            const group = parseInt(l.vote_group, 10);
            db.prepare('UPDATE scenario_epreuves SET duration_override=?, pick_count=?, vote_group=?, vote_last=? WHERE id=?')
              .run(dur > 0 ? Math.min(dur, 600) : null, pick > 0 ? Math.min(pick, 500) : null, group > 0 ? Math.min(group, 1000) : null, l.vote_last ? 1 : 0, lid);
          });
        }
        (replacing ? report.scenarios.replaced : report.scenarios.created).push(finalName);
      });
      if (o.dry) db.exec('ROLLBACK'); else db.exec('COMMIT');
    } catch (e) {
      try { db.exec('ROLLBACK'); } catch (e2) { /* deja annule */ }
      written.forEach((f) => { try { fs.unlinkSync(f); } catch (e3) { /* ignore */ } });
      throw e;
    }
    return report;
  }

  return { buildExport, runImport };
}

module.exports = { create };
