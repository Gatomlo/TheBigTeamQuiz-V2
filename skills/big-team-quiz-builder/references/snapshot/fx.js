'use strict';
// Effets d'ecran (animations, jingles, images/GIF/videos) envoyes sur le projecteur : catalogue, regles automatiques
// par scenario et preparation des messages. Module pur (testable seul, voir test/fx.test.js).
//
// Un effet est : une animation integree (confettis...), un jingle integre (synthetise par le navigateur), et/ou un media
// (image/GIF/video) + un fichier son, avec une legende. Les effets integres ont un identifiant fixe ; les effets
// personnalises (bibliotheque `fx_library`) ont une cle generee. Une regle relie un EVENEMENT du jeu a un effet.

const EVENTS = [
  { id: 'epreuve-start', label: "Démarrage d'une épreuve" },
  { id: 'question-reveal', label: 'Révélation de la question (après annonce)' },
  { id: 'first-correct', label: 'Première bonne réponse' },
  { id: 'correct', label: 'Bonne réponse (toute équipe)' },
  { id: 'wrong', label: 'Mauvaise réponse' },
  { id: 'bet-won', label: 'Pari gagné' },
  { id: 'bet-lost', label: 'Pari perdu' },
  { id: 'joker-played', label: 'Joker joué' },
  { id: 'life-lost', label: 'Vie perdue' },
  { id: 'team-eliminated', label: 'Équipe éliminée' },
  { id: 'last-standing', label: 'Dernière équipe en jeu' },
  { id: 'leader-change', label: 'Changement de leader' },
  { id: 'epreuve-end', label: "Fin d'épreuve (bilan)" },
  { id: 'game-end', label: 'Fin de la partie' }
];

// animation : rendue par le navigateur (canvas / CSS) ; jingle : synthetise (WebAudio) ; duration en ms.
const BUILTIN = [
  { id: 'confetti', label: '🎉 Confettis', animation: 'confetti', jingle: 'win', duration: 3500 },
  { id: 'fireworks', label: '🎆 Feu d\'artifice', animation: 'fireworks', jingle: 'fanfare', duration: 4000 },
  { id: 'stars', label: '✨ Pluie d\'étoiles', animation: 'stars', jingle: 'reveal', duration: 3000 },
  { id: 'flash', label: '⚡ Flash', animation: 'flash', jingle: null, duration: 900 },
  { id: 'shake', label: '💥 Tremblement', animation: 'shake', jingle: 'lose', duration: 1200 },
  { id: 'rain', label: '🌧 Pluie', animation: 'rain', jingle: 'lose', duration: 3000 },
  { id: 'jingle-win', label: '🎵 Jingle : victoire', animation: null, jingle: 'win', duration: 2300 },
  { id: 'jingle-fanfare', label: '🎺 Jingle : fanfare', animation: null, jingle: 'fanfare', duration: 3300 },
  { id: 'jingle-lose', label: '😬 Jingle : raté', animation: null, jingle: 'lose', duration: 2500 },
  { id: 'jingle-drumroll', label: '🥁 Jingle : roulement', animation: null, jingle: 'drumroll', duration: 3500 },
  { id: 'jingle-reveal', label: '🔔 Jingle : révélation', animation: null, jingle: 'reveal', duration: 1900 }
];
const ANIMATIONS = ['confetti', 'fireworks', 'stars', 'flash', 'shake', 'rain'];
const JINGLES = ['win', 'fanfare', 'lose', 'drumroll', 'reveal'];
const BUILTIN_BY_ID = Object.fromEntries(BUILTIN.map((e) => [e.id, e]));
const EVENT_IDS = new Set(EVENTS.map((e) => e.id));

// Regles conseillees (bouton « Règles conseillées » de l'Atelier).
const SUGGESTED_RULES = [
  { event: 'epreuve-start', fx: 'jingle-drumroll', caption: '', epreuve: null },
  { event: 'question-reveal', fx: 'jingle-reveal', caption: '', epreuve: null },
  { event: 'first-correct', fx: 'confetti', caption: '🎉 {team} !', epreuve: null },
  { event: 'bet-won', fx: 'stars', caption: '🎲 {team} gagne son pari !', epreuve: null },
  { event: 'bet-lost', fx: 'rain', caption: '', epreuve: null },
  { event: 'team-eliminated', fx: 'shake', caption: '💀 {team} est éliminée', epreuve: null },
  { event: 'last-standing', fx: 'fireworks', caption: '🏆 {team} survit !', epreuve: null },
  { event: 'leader-change', fx: 'flash', caption: '👑 {team} prend la tête', epreuve: null },
  { event: 'epreuve-end', fx: 'jingle-fanfare', caption: '', epreuve: null },
  { event: 'game-end', fx: 'fireworks', caption: '', epreuve: null }
];

const str = (v, max) => (typeof v === 'string' ? v.trim().slice(0, max) : '');
const num = (v, min, max, d) => { const n = Number(v); return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : d; };
// Seuls /uploads/... et https://... sont acceptes pour un media (jamais javascript:, data:, http:).
const URL_RE = /^(\/uploads\/[\w.\-]+|https:\/\/[^\s"'<>]+)$/;
const safeUrl = (v) => (typeof v === 'string' && URL_RE.test(v.trim()) ? v.trim() : null);
const IMAGE_EXT = /\.(png|jpe?g|gif|webp)(\?.*)?$/i, VIDEO_EXT = /\.(mp4|webm|mov|m4v)(\?.*)?$/i;
function mediaTypeOf(url) { return !url ? null : (VIDEO_EXT.test(url) ? 'video' : (IMAGE_EXT.test(url) ? 'image' : null)); }

// Reglages d'effets d'un scenario : { enabled, phones, rules: [{ event, fx, caption, epreuve }] }
function normalizeRules(raw) {
  let src = raw;
  if (typeof src === 'string') { try { src = JSON.parse(src); } catch (e) { src = null; } }
  src = src && typeof src === 'object' ? src : {};
  const rules = (Array.isArray(src.rules) ? src.rules : []).slice(0, 40).map((r) => {
    if (!r || typeof r !== 'object' || !EVENT_IDS.has(r.event)) return null;
    const fx = str(r.fx, 60);
    if (!fx) return null;
    const ep = parseInt(r.epreuve, 10);
    return { event: r.event, fx, caption: str(r.caption, 80), epreuve: Number.isFinite(ep) && ep > 0 ? ep : null };
  }).filter(Boolean);
  return { enabled: !!src.enabled, phones: !!src.phones, rules };
}

// Ligne de bibliotheque -> effet personnalise valide (ou null).
function normalizeCustom(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const name = str(raw.name, 60);
  if (!name) return null;
  const media = safeUrl(raw.media), sound = safeUrl(raw.sound);
  const animation = ANIMATIONS.includes(raw.animation) ? raw.animation : null;
  const jingle = JINGLES.includes(raw.jingle) ? raw.jingle : null;
  if (!media && !sound && !animation && !jingle) return null; // un effet doit faire quelque chose
  return { name, media, media_type: mediaTypeOf(media), sound, animation, jingle, duration: Math.round(num(raw.duration, 1, 30, 4) * 1000), caption: str(raw.caption, 80) };
}

// Message envoye aux ecrans. library : { cle: ligne de bibliotheque } ; ctx : { team }.
// Un effet integre peut etre modifie (ligne de bibliotheque de meme cle : elle l'emporte) ou supprime (liste `removed`).
function buildPayload(fxId, caption, ctx, library, removed) {
  const over = library && library[fxId];
  const b = over ? null : BUILTIN_BY_ID[fxId];
  if (b && removed && removed.has(fxId)) return null;
  const custom = over || null;
  if (!b && !custom) return null;
  const e = b || custom;
  const text = (caption || (custom ? custom.caption : '') || '').replace(/\{team\}/g, (ctx && ctx.team) || '').trim();
  return {
    fx: fxId, label: b ? b.label : custom.name, animation: e.animation || null, jingle: e.jingle || null,
    media: custom ? custom.media || null : null, mediaType: custom ? custom.media_type || mediaTypeOf(custom.media) : null,
    sound: custom ? custom.sound || null : null, duration: custom ? custom.duration : b.duration, caption: text
  };
}

// Regles applicables a un evenement (et a l'epreuve en cours).
function matchRules(settings, event, epreuveId) {
  if (!settings || !settings.enabled) return [];
  return settings.rules.filter((r) => r.event === event && (r.epreuve === null || r.epreuve === epreuveId));
}

// Anti-rafale : un meme evenement ne rejoue pas avant `gapMs`.
function createThrottle(gapMs) {
  const last = new Map();
  return (key, now) => {
    const t = now === undefined ? Date.now() : now;
    if (last.has(key) && t - last.get(key) < gapMs) return false;
    last.set(key, t);
    return true;
  };
}

module.exports = { BUILTIN_BY_ID, EVENTS, BUILTIN, ANIMATIONS, JINGLES, SUGGESTED_RULES, normalizeRules, normalizeCustom, buildPayload, matchRules, createThrottle, safeUrl, mediaTypeOf };
