'use strict';
// Modes de jeu des epreuves : calcul des points, sans aucune dependance au serveur
// (testable seul, voir test/gamemodes.test.js).
//
// Deux niveaux de reglage, stockes en JSON (epreuves.mode_settings) et surchargeables
// par scenario (scenario_epreuves.mode_override) :
//   - un MODE DE SCORE (un seul)  : classic, allfriends, timecounts, bestwins, ranking, suddendeath ;
//   - des MODIFICATEURS (cumulables) : joker, bet (pari), elimination, chain (chaine), catchup (rattrapage).
// "classic" sans modificateur = comportement historique (points saisis a la main par l'animateur).

const MODES = ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking', 'suddendeath'];
// Modes proposes selon le type de reponse (un buzzer ne designe qu'une equipe a la fois).
const MODES_BY_TYPE = {
  buzzer: ['classic', 'timecounts', 'bestwins', 'suddendeath'],
  qcm: ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking'],
  direct: ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking']
};

function toInt(v, min, max, fallback) {
  const n = parseInt(v, 10);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
function toNum(v, min, max, fallback) {
  const n = Number(v);
  return Number.isFinite(n) ? Math.min(max, Math.max(min, n)) : fallback;
}
function parseJson(raw) {
  if (typeof raw === 'string') { try { return JSON.parse(raw); } catch (e) { return null; } }
  return raw && typeof raw === 'object' ? raw : null;
}

// Reglages complets et valides a partir d'un JSON quelconque (ou null).
// responseType (optionnel) restreint le mode aux modes pertinents pour ce type de reponse.
function normalizeModeSettings(raw, responseType) {
  const src = parseJson(raw) || {};
  const obj = (v) => (v && typeof v === 'object' ? v : {});
  const joker = obj(src.joker), bet = obj(src.bet), elim = obj(src.elimination), chain = obj(src.chain), catchup = obj(src.catchup);
  let mode = MODES.includes(src.mode) ? src.mode : 'classic';
  if (responseType && MODES_BY_TYPE[responseType] && !MODES_BY_TYPE[responseType].includes(mode)) mode = 'classic';
  return {
    mode,
    timeFloorPct: toInt(src.timeFloorPct, 0, 100, 20),   // timecounts : part des points restante au bout du temps
    timeWindow: toInt(src.timeWindow, 5, 600, 30),        // timecounts : duree (s) si l'epreuve n'a pas de minuteur
    penalty: toInt(src.penalty, 0, 1000, 5),               // bestwins : points perdus par mauvaise reponse
    decisionSeconds: toInt(src.decisionSeconds, 0, 300, 20), // joker/pari : duree de la phase de decision (0 = l'animateur revele a la main)
    revealWhenAllDecided: src.revealWhenAllDecided === undefined ? true : !!src.revealWhenAllDecided, // joker/pari : revele des que toutes les equipes ont choisi
    capPerQuestion: toInt(src.capPerQuestion, 0, 10000, 0), // plafond de gain par question et par equipe (0 = aucun)
    capPerEpreuve: toInt(src.capPerEpreuve, 0, 100000, 0),  // plafond de gain cumule sur l'epreuve (hors paris, 0 = aucun)
    hidePanel: !!src.hidePanel,                             // projecteur : masque l'encadre du mode (equipes, mises, vies...) pendant l'epreuve
    hideNote: !!src.hideNote,                               // projecteur : masque la note/anecdote affichee sous la bonne reponse (QCM)
    hideScores: !!src.hideScores,                           // scores caches aux equipes et au display pendant l'epreuve
    rank1: toInt(src.rank1, 0, 1000, 10),                  // ranking
    rank2: toInt(src.rank2, 0, 1000, 6),
    rankOthers: toInt(src.rankOthers, 0, 1000, 3),
    joker: {
      enabled: !!joker.enabled && !bet.enabled, // joker et pari sont exclusifs (le joker ne multiplie pas une mise)
      multiplier: toNum(joker.multiplier, 1, 10, 2),
      count: toInt(joker.count, 1, 20, 1),
      scope: joker.scope === 'epreuve' ? 'epreuve' : 'scenario'
    },
    bet: { enabled: !!bet.enabled },
    elimination: {
      enabled: !!elim.enabled,
      lives: toInt(elim.lives, 1, 10, 1),
      bonus: toInt(elim.bonus, 0, 1000, 20)
    },
    chain: { enabled: !!chain.enabled, cap: toInt(chain.cap, 2, 10, 3) },
    catchup: {
      enabled: !!catchup.enabled,
      maxBonusPct: toInt(catchup.maxBonusPct, 0, 300, 50),
      onlyLast: !!catchup.onlyLast,
      visible: catchup.visible === undefined ? true : !!catchup.visible // montre (ou non) le bonus aux equipes sur leur telephone
    }
  };
}

// Fusion de la surcharge d'un scenario par-dessus les reglages de l'epreuve : seules les cles
// presentes dans la surcharge remplacent celles de l'epreuve (groupes de modificateurs fusionnes champ par champ).
function mergeModeSettings(base, override, responseType) {
  const b = parseJson(base) || {};
  const o = parseJson(override) || {};
  const merged = Object.assign({}, b, o);
  ['joker', 'bet', 'elimination', 'chain', 'catchup'].forEach((k) => {
    if (b[k] || o[k]) merged[k] = Object.assign({}, b[k] || {}, o[k] || {});
  });
  return normalizeModeSettings(merged, responseType);
}

// Surcharge de scenario "propre" : ne garde que les cles reellement presentes dans la surcharge, validees
// comme pour les reglages complets (null si rien a surcharger).
function sanitizeOverride(raw) {
  const src = parseJson(raw);
  if (!src) return null;
  const full = normalizeModeSettings(src);
  const out = {};
  Object.keys(full).forEach((k) => {
    if (!(k in src)) return;
    if (full[k] && typeof full[k] === 'object') {
      const group = src[k] && typeof src[k] === 'object' ? src[k] : {};
      const picked = {};
      Object.keys(full[k]).forEach((sub) => { if (sub in group) picked[sub] = full[k][sub]; });
      if (Object.keys(picked).length) out[k] = picked;
    } else {
      out[k] = full[k];
    }
  });
  return Object.keys(out).length ? out : null;
}

// true des qu'un calcul automatique des points s'applique (sinon : validation manuelle classique).
function usesAuto(s) {
  return !!s.forceAuto || s.mode !== 'classic' || s.joker.enabled || s.bet.enabled || s.elimination.enabled || s.chain.enabled || s.catchup.enabled;
}
// Joker / pari : une phase d'annonce (theme de la question) precede la question.
function needsAnnounce(s) { return s.joker.enabled || s.bet.enabled; }

const clamp01 = (x) => Math.min(1, Math.max(0, x));

// Points de base d'une bonne reponse selon le mode (avant modificateurs).
// ctx : { defaultPoints, rank (1 = premier a avoir juste), elapsedMs, windowMs }
function basePoints(s, ctx) {
  const def = Math.max(0, Math.round(ctx.defaultPoints || 0));
  if (s.mode === 'ranking') {
    return ctx.rank <= 1 ? s.rank1 : (ctx.rank === 2 ? s.rank2 : s.rankOthers);
  }
  if (s.mode === 'timecounts') {
    const floor = s.timeFloorPct / 100;
    const progress = clamp01((ctx.elapsedMs || 0) / Math.max(1, ctx.windowMs || s.timeWindow * 1000));
    return Math.max(1, Math.round(def * (1 - (1 - floor) * progress)));
  }
  return def;
}

// Multiplicateur de chaine : streak = bonnes reponses consecutives AVANT cette question.
function chainMultiplier(s, streak) {
  if (!s.chain.enabled) return 1;
  return Math.min(s.chain.cap, 1 + Math.max(0, streak || 0));
}

// Multiplicateur de rattrapage d'une equipe selon les scores releves au debut de l'epreuve.
// Proportionnel a l'ecart avec la moyenne (max pour la derniere), ou seulement pour la derniere (onlyLast).
function catchupMultiplier(s, scores, team) {
  if (!s.catchup.enabled) return 1;
  const names = Object.keys(scores);
  if (names.length < 2 || !(team in scores)) return 1;
  const values = names.map((n) => scores[n] || 0);
  const min = Math.min(...values);
  const avg = values.reduce((a, b) => a + b, 0) / values.length;
  if (avg <= min) return 1; // tout le monde a egalite : personne n'est en retard
  const mine = scores[team] || 0;
  let f;
  if (s.catchup.onlyLast) f = mine === min ? 1 : 0;
  else f = clamp01((avg - mine) / (avg - min));
  return 1 + f * s.catchup.maxBonusPct / 100;
}

// Mise d'un pari : libre, minimum 1, plafonnee au score actuel (une equipe a 0 peut miser 1 point "gratuit").
// Renvoie 0 si aucune mise valable.
function clampBet(requested, score) {
  const n = Math.floor(Number(requested));
  if (!(n >= 1)) return 0;
  return Math.min(n, Math.max(1, Math.floor(score || 0)));
}

// Gain complet d'une bonne reponse.
// ctx : { defaultPoints, rank, elapsedMs, windowMs, streak, jokerPlayed, catchupMult }
function computeGain(s, ctx) {
  const base = basePoints(s, ctx);
  const joker = (s.joker.enabled && ctx.jokerPlayed) ? s.joker.multiplier : 1;
  const chain = chainMultiplier(s, ctx.streak);
  const catchup = ctx.catchupMult || 1;
  let points = Math.round(base * joker * chain * catchup);
  if (s.capPerQuestion > 0) points = Math.min(points, s.capPerQuestion);
  return { points, base, joker, chain, catchup };
}

// Etiquettes courtes et regle en une phrase, affichees aux equipes au moment d'un vote.
const TAG_LABELS = { classic: 'Classique', allfriends: 'Tous copains', timecounts: 'Le temps compte', bestwins: 'Que le meilleur gagne', ranking: 'Classement', suddendeath: 'Mort subite' };
const MODIFIER_TAGS = { joker: '🃏 Joker', bet: '🎲 Pari', elimination: '❤ Élimination', chain: '🔥 Chaîne', catchup: '⬆ Rattrapage' };
function modeTags(s, forceLabel) {
  const mods = Object.keys(MODIFIER_TAGS).filter((k) => s[k] && s[k].enabled).map((k) => MODIFIER_TAGS[k]);
  return (s.mode !== 'classic' || forceLabel ? [TAG_LABELS[s.mode] || s.mode] : []).concat(mods);
}
function modeHint(s) {
  const out = [{
    classic: 'Chaque bonne réponse rapporte les points de la question.',
    allfriends: 'Toutes les équipes qui répondent juste marquent.',
    timecounts: 'Plus vous répondez vite, plus vous marquez.',
    bestwins: 'Seule la première bonne réponse marque.',
    ranking: 'Les plus rapides à répondre juste marquent le plus.',
    suddendeath: 'La main reste à l\'équipe tant qu\'elle répond juste.'
  }[s.mode] || ''];
  if (s.joker && s.joker.enabled) out.push('Un joker multiplie vos points.');
  if (s.bet && s.bet.enabled) out.push('Vous misez vos points avant la question.');
  if (s.elimination && s.elimination.enabled) out.push('Chaque erreur coûte une vie.');
  if (s.chain && s.chain.enabled) out.push('Les bonnes réponses d\'affilée rapportent plus.');
  if (s.catchup && s.catchup.enabled) out.push('Les équipes en retard ont un bonus.');
  return out.join(' ').trim();
}

module.exports = { modeTags, modeHint,
  MODES, MODES_BY_TYPE, normalizeModeSettings, mergeModeSettings, sanitizeOverride, usesAuto, needsAnnounce,
  basePoints, chainMultiplier, catchupMultiplier, clampBet, computeGain
};
