// Prefixe de montage deduit de l'URL de la page : '' en autonome, '/quiz' derriere la passerelle.
const BASE_PATH = new URL('.', location.href).pathname.replace(/\/$/, '');
const socket = io({ path: BASE_PATH + '/socket.io' });
// Re-envoye a CHAQUE connexion (pas juste la premiere) : une reconnexion
// socket.io (coupure wifi momentanee) obtient un nouveau socket.id cote
// serveur, qui doit donc se re-annoncer comme "phone" a chaque fois pour
// rester compte dans phoneClientCount (indicateur de connexion cote gestionnaire).
socket.on('connect', () => {
  socket.emit('register-role', 'phone');
  watchedTeam = null;
  watchMyTeam();
});
// Le serveur doit connaitre notre equipe pour nous envoyer nos points meme quand les scores sont masques.
let watchedTeam = null;
function watchMyTeam() {
  if (myTeam !== watchedTeam) { watchedTeam = myTeam; socket.emit('watch-team', myTeam || ''); }
}

// Avertissement (non bloquant : le buzzer reste accessible), une fois par equipe.
let multiPhoneSeen = null;
function renderMultiPhoneNotice() {
  const box = document.getElementById('multiPhoneNotice');
  if (latestState.teamPhones > 1 && multiPhoneSeen !== myTeam) box.hidden = false;
  if (!myTeam) { box.hidden = true; multiPhoneSeen = null; }
}
document.getElementById('multiPhoneOkButton').addEventListener('click', () => {
  multiPhoneSeen = myTeam;
  document.getElementById('multiPhoneNotice').hidden = true;
});

let myTeam = localStorage.getItem('buzzTeam') || null;
let latestState = {
  teams: [], teamScores: {}, teamSounds: {},
  config: { buzzMode: 'single', excludeWrongTeamAfterCooldown: true, maxAnswerSeconds: 0, buzzVolume: 1 },
  round: { open: false, activeTeam: null, excludedTeams: [], buzzes: [] },
  game: { hasScenario: false, current: null, answers: {}, validations: {} }
};
let stateReceived = false; // tant qu'aucun etat serveur n'est arrive, on ne sait pas si mon equipe existe encore
let iHoldTheFloor = false; // pour ne jouer le son de confirmation qu'une seule fois par buzz
let selectedCreateSound = null;

const joinChoice = document.getElementById('joinChoice');
const createForm = document.getElementById('createForm');
const joinList = document.getElementById('joinList');
const teamPicker = document.getElementById('teamPicker');
const teamListEl = document.getElementById('teamList');
const noTeamsMessage = document.getElementById('noTeamsMessage');
const newTeamNameInput = document.getElementById('newTeamNameInput');
const createSoundListEl = document.getElementById('createSoundList');
const createTeamError = document.getElementById('createTeamError');
const buzzScreen = document.getElementById('buzzScreen');
const currentTeamLabel = document.getElementById('currentTeamLabel');
const scoreButton = document.getElementById('scoreButton');
const buzzButton = document.getElementById('buzzButton');
const buzzStatus = document.getElementById('buzzStatus');
const changeTeamLink = document.getElementById('changeTeamLink');
const scoreboardOverlay = document.getElementById('scoreboardOverlay');
const scoreboardList = document.getElementById('scoreboardList');
const buzzerAnswerBlock = document.getElementById('buzzerAnswerBlock');
const qcmAnswerBlock = document.getElementById('qcmAnswerBlock');
const directAnswerBlock = document.getElementById('directAnswerBlock');
const qcmQuestionText = document.getElementById('qcmQuestionText');
const qcmOptionsList = document.getElementById('qcmOptionsList');
const qcmStatus = document.getElementById('qcmStatus');
const directQuestionText = document.getElementById('directQuestionText');
const directAnswerInput = document.getElementById('directAnswerInput');
const submitDirectAnswerButton = document.getElementById('submitDirectAnswerButton');
const directStatus = document.getElementById('directStatus');
const autoBlock = document.getElementById('autoBlock');
const autoTitle = document.getElementById('autoTitle');
const autoText = document.getElementById('autoText');
const autoTimer = document.getElementById('autoTimer');
const autoReadyButton = document.getElementById('autoReadyButton');
const autoStatus = document.getElementById('autoStatus');
const voteBlock = document.getElementById('voteBlock');
const voteLead = document.getElementById('voteLead');
const voteTimer = document.getElementById('voteTimer');
const voteOptionsList = document.getElementById('voteOptionsList');
const voteStatus = document.getElementById('voteStatus');
let lastVoteKey = null;      // pour ne reconstruire les boutons de vote qu'une fois par vote
let myVoteChoice = null;    // { startedAt, id } : mon dernier choix confirme par le serveur
let lastRenderedQuestionKey = null; // pour ne reconstruire les boutons qcm qu'une fois par question

// Sons synthetises (Web Audio API) : pas de fichier audio a heberger.
//
// Un seul oscillateur pur sonnait mince et se ressemblait beaucoup d'un son a
// l'autre. Pour des sons plus forts ET plus distincts sans fichiers audio :
// - chaque note peut empiler des "layers" (oscillateurs supplementaires sur
//   la meme duree, a une frequence relative et un gain relatif) : un accord
//   au lieu d'une note seule sonne nettement plus fort et plus riche, sans
//   pousser un seul oscillateur au-dela de ce qu'un haut-parleur de telephone
//   peut restituer proprement ;
// - une note peut glisser en frequence (to) pour les sons sirene/laser, bien
//   plus reconnaissables et percutants qu'une alternance de notes fixes ;
// - l'attaque est quasi instantanee (montee en 15ms) pour un rendu "punchy"
//   plutot qu'un fondu, ce qui se percoit comme plus fort a gain egal.
let audioCtx = null;
function playOscillator(frequency, freqTo, startOffsetMs, durationMs, type, peakGain) {
  try {
    if (!audioCtx) audioCtx = new (window.AudioContext || window.webkitAudioContext)();
    const startTime = audioCtx.currentTime + startOffsetMs / 1000;
    const endTime = startTime + durationMs / 1000;
    const attackTime = Math.min(0.015, durationMs / 2000);
    const oscillator = audioCtx.createOscillator();
    const gain = audioCtx.createGain();
    oscillator.type = type || 'square';
    oscillator.frequency.setValueAtTime(frequency, startTime);
    if (freqTo) oscillator.frequency.exponentialRampToValueAtTime(freqTo, endTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain), startTime + attackTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
    oscillator.connect(gain);
    gain.connect(audioCtx.destination);
    oscillator.start(startTime);
    oscillator.stop(endTime);
  } catch (e) {
    // Web Audio indisponible (ancien navigateur) : on ignore silencieusement.
  }
}

// Une note : { freq, dur, type?, to?, layers? }. "layers" (optionnel) est une
// liste de { ratio, gain, type? } jouee en meme temps que la note principale,
// a frequence = freq * ratio (accordee harmoniquement : 2 = octave, 1.5 =
// quinte) et a un gain relatif au volume regle par l'animateur.
function playNote(note, startOffsetMs, volume, defaultType) {
  const peak = typeof volume === 'number' ? volume : 1;
  const type = note.type || defaultType;
  playOscillator(note.freq, note.to || null, startOffsetMs, note.dur, type, peak * 0.85);
  (note.layers || []).forEach((layer) => {
    playOscillator(note.freq * layer.ratio, note.to ? note.to * layer.ratio : null, startOffsetMs, note.dur, layer.type || type, peak * layer.gain);
  });
}

// Le son est choisi une fois, a la creation de l'equipe, et reste attache a
// celle-ci (modifiable ensuite uniquement depuis l'ecran gestionnaire). Les
// 10 sons sont volontairement varies en registre, forme d'onde et rythme
// (accords, glissandos, blips...) pour rester reconnaissables les uns des
// autres meme rejoues cote a cote.
const BUZZ_SOUNDS = {
  cloche: { label: '🔔 Cloche', type: 'sine', notes: [
    { freq: 1046, dur: 180, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 784, dur: 380, layers: [{ ratio: 2, gain: 0.3 }] }
  ] },
  corne: { label: '📯 Corne', type: 'sawtooth', notes: [
    { freq: 196, dur: 550, layers: [{ ratio: 1.5, gain: 0.6 }, { ratio: 2, gain: 0.4 }] }
  ] },
  arcade: { label: '🎮 Arcade', type: 'square', notes: [
    { freq: 523, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 659, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 784, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 1047, dur: 240, layers: [{ ratio: 2, gain: 0.5 }] }
  ] },
  alarme: { label: '🚨 Alarme', type: 'sawtooth', notes: [
    { freq: 500, to: 950, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 950, to: 500, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 500, to: 950, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] }
  ] },
  laser: { label: '🔫 Laser', type: 'sawtooth', notes: [
    { freq: 2200, to: 180, dur: 260, layers: [{ ratio: 2, gain: 0.3 }] }
  ] },
  gong: { label: '🥁 Gong', type: 'triangle', notes: [
    { freq: 130, dur: 650, layers: [{ ratio: 2, gain: 0.5 }, { ratio: 3, gain: 0.3 }] }
  ] },
  trompette: { label: '🎺 Trompette', type: 'sawtooth', notes: [
    { freq: 392, dur: 140, layers: [{ ratio: 1.5, gain: 0.55 }] },
    { freq: 494, dur: 140, layers: [{ ratio: 1.5, gain: 0.55 }] },
    { freq: 587, dur: 340, layers: [{ ratio: 1.5, gain: 0.6 }, { ratio: 2, gain: 0.35 }] }
  ] },
  tada: { label: '🎉 Tada', type: 'square', notes: [
    { freq: 523, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 659, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 784, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 1047, dur: 320, layers: [{ ratio: 1.5, gain: 0.5 }, { ratio: 2, gain: 0.4 }] }
  ] },
  robot: { label: '🤖 Robot', type: 'square', notes: [
    { freq: 300, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 240, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 180, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 130, dur: 220, layers: [{ ratio: 1.015, gain: 0.7 }] }
  ] },
  ding: { label: '✨ Ding', type: 'triangle', notes: [
    { freq: 1568, dur: 120, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 2093, dur: 280, layers: [{ ratio: 1.5, gain: 0.4 }] }
  ] }
};

function playBuzzSound(soundKey, volume) {
  const sound = BUZZ_SOUNDS[soundKey] || BUZZ_SOUNDS.cloche;
  let offset = 0;
  sound.notes.forEach((note) => {
    playNote(note, offset, volume, sound.type);
    offset += note.dur;
  });
}

function initCreateSoundPicker() {
  Object.keys(BUZZ_SOUNDS).forEach((key) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'soundChoiceButton';
    btn.textContent = BUZZ_SOUNDS[key].label;
    btn.addEventListener('click', () => {
      selectedCreateSound = key;
      document.querySelectorAll('#createSoundList .soundChoiceButton').forEach((b) => b.classList.remove('selected'));
      btn.classList.add('selected');
      playBuzzSound(key, latestState.config && latestState.config.buzzVolume);
    });
    createSoundListEl.appendChild(btn);
  });
  selectedCreateSound = Object.keys(BUZZ_SOUNDS)[0];
  createSoundListEl.firstChild.classList.add('selected');
}
initCreateSoundPicker();

// Les echeances sont exprimees avec l'horloge du serveur : on les ramene a celle de cet appareil, sinon les
// decomptes different d'un ecran a l'autre des que les horloges ne sont pas parfaitement reglees.
function toLocalClock(state){
  if(!state || !state.serverNow) return state;
  var offset = Date.now() - state.serverNow;
  var shift = function(o, keys){ if(o) keys.forEach(function(k){ if(o[k]) o[k] += offset; }); };
  var game = state.game || {};
  shift(state.round, ['answerDeadlineAt', 'reflectionEndsAt']);
  shift(state.vote, ['endsAt']);
  shift(state.displayMessage, ['countdownEndsAt']);
  shift(game.auto, ['endsAt', 'nextAt']);
  shift(game.current && game.current.mode, ['decisionEndsAt', 'revealAt']);
  shift(game.current, ['answerEndsAt']);
  return state;
}

socket.on('state', (state) => {
  const wasHoldingFloor = iHoldTheFloor;
  toLocalClock(state);
  latestState = state;
  stateReceived = true;
  syncPhoneMusic(state);
  iHoldTheFloor = myTeam && state.round.activeTeam === myTeam;
  if (iHoldTheFloor && !wasHoldingFloor) {
    playBuzzSound((state.teamSounds && state.teamSounds[myTeam]) || 'cloche', state.config && state.config.buzzVolume);
    if (navigator.vibrate) navigator.vibrate([80, 40, 80]); // motif distinct : "vous avez la parole"
  }
  render();
});

socket.on('create-team-accepted', ({ name }) => {
  chooseTeam(name);
});

socket.on('create-team-rejected', ({ reason }) => {
  createTeamError.textContent = reason || "Impossible de creer cette equipe.";
  createTeamError.hidden = false;
});

// Un premier tap sur mobile doit debloquer l'audio (politique autoplay des navigateurs).
document.body.addEventListener('touchstart', () => {
  if (!audioCtx) {
    try { audioCtx = new (window.AudioContext || window.webkitAudioContext)(); } catch (e) {}
  }
}, { once: true });

function showJoinChoice(){
  joinChoice.hidden = false;
  createForm.hidden = true;
  joinList.hidden = true;
  createTeamError.hidden = true;
}
function showCreateForm(){
  joinChoice.hidden = true;
  createForm.hidden = false;
  joinList.hidden = true;
  newTeamNameInput.value = '';
  createTeamError.hidden = true;
}
function showJoinList(){
  joinChoice.hidden = true;
  createForm.hidden = true;
  joinList.hidden = false;
  renderJoinList();
}

document.getElementById('showCreateFormButton').addEventListener('click', showCreateForm);
document.getElementById('showJoinListButton').addEventListener('click', showJoinList);
document.getElementById('backToChoiceFromCreate').addEventListener('click', (e) => { e.preventDefault(); showJoinChoice(); });
document.getElementById('backToChoiceFromList').addEventListener('click', (e) => { e.preventDefault(); showJoinChoice(); });

document.getElementById('confirmCreateTeamButton').addEventListener('click', () => {
  const name = newTeamNameInput.value.trim();
  if (!name) {
    createTeamError.textContent = 'Choisissez un nom d\'equipe.';
    createTeamError.hidden = false;
    return;
  }
  socket.emit('create-team', { name, sound: selectedCreateSound });
});

changeTeamLink.addEventListener('click', (e) => {
  e.preventDefault();
  myTeam = null;
  localStorage.removeItem('buzzTeam');
  watchMyTeam();
  renderMultiPhoneNotice();
  render();
});

scoreButton.addEventListener('click', () => {
  renderScoreboard();
  scoreboardOverlay.hidden = false;
});

document.getElementById('closeScoreboardButton').addEventListener('click', () => {
  scoreboardOverlay.hidden = true;
});

// Buzz retenu localement si le reseau coupe au mauvais moment (voir plus
// bas) : envoye des que la connexion socket.io revient, plutot qu'un buzz
// perdu en silence sans que le joueur sache pourquoi son geste n'a rien fait.
let pendingBuzzTeam = null;

buzzButton.addEventListener('click', () => {
  if (!myTeam || buzzButton.disabled) return;
  // Petit retour haptique immediat au moment ou le joueur appuie, avant meme
  // la reponse du serveur : rend le geste plus satisfaisant (feutre sur les
  // navigateurs/appareils sans support de vibrate - .vibrate est absent en
  // silence sur iOS Safari, aucune erreur).
  if (navigator.vibrate) navigator.vibrate(60);
  if (socket.connected) {
    socket.emit('buzz', myTeam);
  } else {
    pendingBuzzTeam = myTeam;
    render();
  }
});

socket.on('connect', () => {
  // Fusionne avec le re-enregistrement du role phone (voir le handler
  // 'connect' tout en haut du fichier) : les deux doivent se rejouer a
  // chaque reconnexion.
  if (pendingBuzzTeam) {
    socket.emit('buzz', pendingBuzzTeam);
    pendingBuzzTeam = null;
  }
});

function chooseTeam(team) {
  myTeam = team;
  localStorage.setItem('buzzTeam', team);
  watchMyTeam();
  render();
}

function renderJoinList(){
  const { teams, teamScores } = latestState;
  teamListEl.innerHTML = '';
  noTeamsMessage.hidden = teams.length > 0;
  teams.forEach((team) => {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = 'teamChoiceButton';
    const score = (teamScores && teamScores[team]) || 0;
    btn.innerHTML = team + (latestState.scoresHidden ? '' : ' <span class="teamChoiceScore">(' + score + ' pts)</span>');
    btn.addEventListener('click', () => chooseTeam(team));
    teamListEl.appendChild(btn);
  });
}

function renderScoreboard(){
  const { teams, teamScores } = latestState;
  const rows = teams.map((name) => ({ name, score: (teamScores && teamScores[name]) || 0 }));
  rows.sort((a, b) => b.score - a.score);
  scoreboardList.innerHTML = '';
  if (latestState.scoresHidden) {
    scoreboardList.innerHTML = '<p class="muted">🔒 Scores masqués jusqu\'au bilan de l\'épreuve.</p>';
    return;
  }
  if (!rows.length) {
    scoreboardList.innerHTML = '<p class="muted">Aucune equipe.</p>';
    return;
  }
  rows.forEach((row, index) => {
    const div = document.createElement('div');
    div.className = 'scoreboardRow' + (row.name === myTeam ? ' myTeamRow' : '');
    div.innerHTML = '<span>' + (index + 1) + '. ' + row.name + '</span><span>' + row.score + ' pts</span>';
    scoreboardList.appendChild(div);
  });
}

function renderDisplayMessage() {
  const msg = latestState.displayMessage;
  const overlay = document.getElementById('displayMessageOverlay');
  if (!msg || !myTeam) { overlay.hidden = true; return; }
  document.getElementById('phoneMessageText').textContent = msg.text || '';
  const img = document.getElementById('phoneMessageImage');
  if (msg.imageUrl) { if (img.getAttribute('src') !== msg.imageUrl) img.src = msg.imageUrl; img.hidden = false; }
  else { img.hidden = true; }
  const cd = document.getElementById('phoneMessageCountdown');
  if (msg.countdownEndsAt) {
    const left = Math.max(0, Math.ceil((msg.countdownEndsAt - Date.now()) / 1000));
    cd.textContent = Math.floor(left / 60) + ':' + String(left % 60).padStart(2, '0');
    cd.hidden = false;
  } else { cd.hidden = true; }
  overlay.hidden = false;
}
setInterval(() => { if (latestState && latestState.displayMessage) renderDisplayMessage(); }, 500);

function render() {
  const { teams, teamScores, round, config } = latestState;
  renderDisplayMessage();
  const teamStillExists = myTeam && teams.includes(myTeam);

  if (myTeam && !stateReceived) {
    // Page (re)chargee : on garde l'equipe memorisee en attendant le premier etat du serveur, au lieu de l'oublier.
    teamPicker.hidden = true;
    buzzScreen.hidden = true;
    return;
  }
  if (!teamStillExists) {
    myTeam = null;
    watchMyTeam();
    renderMultiPhoneNotice();
    teamPicker.hidden = false;
    buzzScreen.hidden = true;
    if (joinChoice.hidden && createForm.hidden && joinList.hidden) showJoinChoice();
    if (!joinList.hidden) renderJoinList();
    return;
  }

  teamPicker.hidden = true;
  buzzScreen.hidden = false;
  currentTeamLabel.textContent = myTeam;
  renderMultiPhoneNotice();
  scoreButton.textContent = myScore() + ' point' + (myScore() > 1 ? 's' : '') +
    (latestState.scoresHidden ? ' · 🔒 classement masqué' : ' · voir le classement');
  if (!scoreboardOverlay.hidden) renderScoreboard();

  renderPause();
  if (renderAutoBlock()) {
    // Scenario autonome : attente « Pret ? » (avant le scenario puis avant chaque epreuve).
    buzzerAnswerBlock.hidden = true;
    qcmAnswerBlock.hidden = true;
    directAnswerBlock.hidden = true;
    return;
  }
  if (renderVoteBlock()) {
    buzzerAnswerBlock.hidden = true;
    qcmAnswerBlock.hidden = true;
    directAnswerBlock.hidden = true;
    return;
  }

  const game = latestState.game;
  const modeInfo = (game && game.current && game.epreuveStarted) ? game.current.mode : null;
  renderModeStatus(modeInfo);
  if (renderAnnounceBlock(game, modeInfo)) {
    // Annonce du theme : la question n'est pas encore revelee, seules les decisions sont possibles.
    buzzerAnswerBlock.hidden = true;
    qcmAnswerBlock.hidden = true;
    directAnswerBlock.hidden = true;
    return;
  }
  if (game && game.current && game.epreuveStarted && game.current.awaitingMedia) {
    // La question n'apparait qu'au demarrage de la musique.
    qcmAnswerBlock.hidden = true;
    directAnswerBlock.hidden = true;
    buzzerAnswerBlock.hidden = false;
    setButtonState('waiting', '🎵 La musique arrive… tendez l\'oreille !');
    return;
  }
  if (game && game.current && !game.epreuveStarted) {
    // Epreuve choisie mais pas encore lancee : rien n'est devoile, on patiente.
    qcmAnswerBlock.hidden = true;
    directAnswerBlock.hidden = true;
    buzzerAnswerBlock.hidden = false;
    setButtonState('waiting', 'Préparez-vous ! L\'épreuve « ' + game.current.epreuveName + ' » va commencer…');
    return;
  }
  const responseType = (game && game.current) ? game.current.responseType : 'buzzer';
  const myMode = modeInfo && modeInfo.teams ? modeInfo.teams[myTeam] : null;
  buzzerAnswerBlock.hidden = responseType !== 'buzzer';
  qcmAnswerBlock.hidden = responseType !== 'qcm';
  directAnswerBlock.hidden = responseType !== 'direct';

  if (responseType === 'qcm') {
    renderQcmBlock(game);
    return;
  }
  if (responseType === 'direct') {
    renderDirectBlock(game);
    return;
  }

  const isExcluded = round.excludedTeams.includes(myTeam);
  const isActive = round.activeTeam === myTeam;
  const someoneElseActive = round.activeTeam && round.activeTeam !== myTeam;
  const myQueueIndex = round.buzzes.findIndex((b) => b.team === myTeam);
  const alreadyInQueue = myQueueIndex !== -1;
  const cap = config.buzzMode === 'podium3' ? 3 : 1;
  const podiumFull = round.buzzes.length >= cap;

  if (myMode && myMode.eliminated) {
    setButtonState('excluded', "Votre équipe est éliminée de cette épreuve. Vous suivez la suite en spectateur !");
  } else if (modeInfo && modeInfo.settings.mode === 'suddendeath' && modeInfo.holder && modeInfo.holder !== myTeam && round.open) {
    setButtonState('waiting', "L'équipe " + modeInfo.holder + " a la main sur cette question.");
  } else if (pendingBuzzTeam === myTeam) {
    // Buzz retenu localement, pas encore parti (voir buzzButton "click" et
    // socket "connect" plus bas) : le serveur ne sait encore rien de ce buzz,
    // donc rien dans round ne le refleterait - etat dedie plutot que de
    // laisser croire que rien ne s'est passe.
    setButtonState('waiting', '📡 Pas de réseau, votre buzz sera envoyé dès la reconnexion...');
  } else if (!round.open) {
    setButtonState('waiting', "En attente que l'animateur lance le buzz...");
  } else if (isActive) {
    setButtonState('buzzed', 'Vous avez la parole !');
  } else if (isExcluded) {
    setButtonState('excluded', 'Vous ne pouvez plus buzzer sur cette question.');
  } else if (alreadyInQueue) {
    setButtonState('waiting', 'Vous avez buzzé, position ' + (myQueueIndex + 1) + '. Patientez...');
  } else if (podiumFull) {
    // Toutes les places du podium (ou l'unique buzzer en mode "single") sont
    // prises : verifie apres alreadyInQueue/isExcluded, pas avant, sinon ca
    // bloquerait aussi les equipes qui ont encore une place a prendre.
    setButtonState('waiting', cap > 1 ? 'Podium complet pour cette question.' : 'Une autre équipe a déjà buzzé.');
  } else if (someoneElseActive) {
    // Il reste de la place dans le podium : on peut buzzer pour prendre
    // position meme pendant qu'une autre equipe repond deja.
    setButtonState('ready', "L'équipe " + round.activeTeam + ' répond, mais vous pouvez encore buzzer !');
  } else {
    setButtonState('ready', '');
  }
}

// Vote facultatif de l'epreuve suivante (state.vote). Un vote par equipe, modifiable
// tant que le vote est ouvert. Les boutons ne sont reconstruits que quand le vote
// change (render() tourne chaque seconde : ne pas perdre un appui en cours).
// Scenario autonome : invite « Pret ? ». Renvoie true tant qu'elle occupe l'ecran.
function renderPause() {
  const auto = latestState.game && latestState.game.auto;
  document.getElementById('playerPauseButton').hidden = !auto || auto.paused;
  document.getElementById('pauseOverlay').hidden = !(auto && auto.paused);
  if (auto && auto.paused) {
    document.getElementById('pauseBy').textContent = auto.pausedBy
      ? (auto.pausedBy === myTeam ? 'Pause demandée par votre équipe.' : 'Pause demandée par ' + auto.pausedBy + '.')
      : "Pause demandée par l'animateur.";
  }
}
document.getElementById('playerPauseButton').addEventListener('click', () => socket.emit('player-pause', { team: myTeam }));
document.getElementById('playerResumeButton').addEventListener('click', () => socket.emit('player-resume', { team: myTeam }));

function renderAutoBlock() {
  const game = latestState.game;
  const auto = game && game.auto;
  if (!auto || !['lobby', 'intro'].includes(auto.phase)) { autoBlock.hidden = true; return false; }
  const cur = game.current;
  const total = (latestState.teams || []).length;
  const iAmReady = auto.ready.includes(myTeam);
  autoBlock.hidden = false;
  if (auto.phase === 'lobby') {
    autoTitle.textContent = '🎉 ' + (game.scenarioName || 'La partie') + ' va commencer !';
    autoText.textContent = 'Le jeu se déroule tout seul, sans animateur. Quand toutes les équipes sont prêtes, c\'est parti !';
  } else {
    autoTitle.textContent = (cur ? cur.epreuveName : 'Prochaine épreuve');
    autoText.textContent = (cur && cur.epreuveDescription) || 'Lisez bien les explications sur le grand écran, puis dites que vous êtes prêts.';
  }
  autoReadyButton.hidden = false;
  autoReadyButton.disabled = iAmReady;
  autoReadyButton.textContent = iAmReady ? '✔ Prêts ! On attend les autres…' : '✋ Nous sommes prêts !';
  if (auto.paused) autoTimer.textContent = '⏸ En pause';
  else if (auto.readyAll) autoTimer.textContent = 'Tout le monde est prêt !';
  else if (auto.endsAt) autoTimer.textContent = 'Départ dans ' + Math.max(0, Math.ceil((auto.endsAt - Date.now()) / 1000)) + ' s';
  else autoTimer.textContent = '';
  autoStatus.textContent = auto.ready.length + ' / ' + total + ' équipe' + (total > 1 ? 's' : '') + ' prête' + (auto.ready.length > 1 ? 's' : '');
  return true;
}
autoReadyButton.addEventListener('click', () => {
  socket.emit('set-ready', { team: myTeam }, (res) => { if (res && res.ok) { autoReadyButton.disabled = true; } });
  if (navigator.vibrate) navigator.vibrate(60);
});

const VOTE_ICONS = { cinema: '🎬', musique: '🎵', culture_g: '🧠', culture_e: '🌍' };
function renderVoteBlock() {
  const vote = latestState.vote;
  if (!vote) {
    voteBlock.hidden = true;
    lastVoteKey = null;
    return false;
  }
  const epreuves = (latestState.game && latestState.game.epreuves) || [];
  const nameOf = (id) => (epreuves.find((e) => e.id === id) || { name: '?' }).name;
  const open = vote.status === 'open';
  const key = vote.startedAt + ':' + vote.options.join(',');
  if (key !== lastVoteKey) {
    if (lastVoteKey === null && navigator.vibrate) navigator.vibrate(200); // nouveau vote : petit signal
    lastVoteKey = key;
    voteOptionsList.innerHTML = '';
    vote.options.forEach((id) => {
      const ep = epreuves.find((e) => e.id === id) || { name: '?', tags: [] };
      const row = document.createElement('div');
      row.className = 'voteRow';
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'voteOptionButton';
      btn.dataset.id = String(id);
      const name = document.createElement('span');
      name.className = 'voteName';
      name.textContent = (VOTE_ICONS[String(ep.category || '').toLowerCase()] || '🎬') + ' ' + ep.name;
      btn.appendChild(name);
      (ep.tags || []).forEach((t) => {
        const tag = document.createElement('span');
        tag.className = 'voteTag';
        tag.textContent = t;
        btn.appendChild(tag);
      });
      btn.addEventListener('click', () => {
        const current = latestState.vote;
        if (!current || current.status !== 'open') return;
        socket.emit('cast-vote', { team: myTeam, epreuveId: id }, (res) => {
          if (res && res.ok) {
            myVoteChoice = { startedAt: current.startedAt, id };
            render();
          }
        });
      });
      row.appendChild(btn);
      if (ep.hint) { // regle du mode a la demande (jamais le descriptif)
        const info = document.createElement('button');
        info.type = 'button';
        info.className = 'voteInfoButton';
        info.textContent = 'ⓘ';
        info.setAttribute('aria-label', 'Règle du mode');
        info.setAttribute('aria-expanded', 'false');
        const hint = document.createElement('p');
        hint.className = 'voteHint';
        hint.textContent = ep.hint;
        hint.hidden = true;
        info.addEventListener('click', () => { hint.hidden = !hint.hidden; info.setAttribute('aria-expanded', String(!hint.hidden)); });
        row.appendChild(info);
        row.appendChild(hint);
      }
      voteOptionsList.appendChild(row);
    });
  }
  const serverChoice = vote.votes && vote.votes[myTeam] !== undefined ? vote.votes[myTeam] : null;
  const localChoice = myVoteChoice && myVoteChoice.startedAt === vote.startedAt ? myVoteChoice.id : null;
  const choice = serverChoice !== null ? serverChoice : localChoice;
  const iVoted = vote.votedTeams.includes(myTeam);
  // Vote reserve aux derniers : les autres equipes voient seulement qui choisit.
  const excluded = !!(vote.voters && !vote.voters.includes(myTeam));
  const chooser = vote.voters ? vote.voters.join(', ') + (vote.voters.length > 1 ? ' choisissent' : ' choisit') : '';
  voteOptionsList.hidden = excluded && open;
  Array.from(voteOptionsList.querySelectorAll('.voteOptionButton')).forEach((btn) => {
    const id = vote.options.find((o) => String(o) === btn.dataset.id);
    btn.disabled = !open;
    btn.classList.toggle('selected', open && choice === id);
    btn.classList.toggle('winner', !open && vote.winnerId === id);
    btn.classList.toggle('loser', !open && vote.winnerId !== id);
  });
  voteBlock.hidden = false;
  voteLead.textContent = !open ? (vote.needsHost ? "L'animateur choisit" : 'Prochaine épreuve :') : (excluded ? '⏳ ' + chooser : 'Votez pour la prochaine épreuve !');
  if (open && vote.endsAt) {
    voteTimer.textContent = Math.max(0, Math.ceil((vote.endsAt - Date.now()) / 1000)) + ' s';
  } else {
    voteTimer.textContent = '';
  }
  if (open && excluded) {
    voteStatus.textContent = "Le vote est réservé aux équipes qui ont le moins de points.";
  } else if (open) {
    voteStatus.textContent = (iVoted ? 'Vote enregistré ✔ Vous pouvez encore le changer. ' : 'Touchez une épreuve pour voter. ') +
      '(' + vote.votedTeams.length + '/' + vote.totalTeams + ' équipes ont voté)';
  } else {
    voteStatus.textContent = vote.needsHost ? (vote.noVotes ? "Personne n'a voté." : 'Égalité !') : vote.noVotes ? "Personne n'a voté : tirée au sort !" : (vote.drawn ? 'Égalité : tirée au sort !' : 'Le vote est terminé.');
  }
  return true;
}

function renderQcmBlock(game){
  const question = game.current.question;
  const questionKey = game.current.epreuveIndex + '-' + game.current.questionIndex;
  qcmQuestionText.textContent = question.text || '';

  const myAnswer = game.answers[myTeam];
  const myValidation = game.validations[myTeam];

  if (lastRenderedQuestionKey !== questionKey) {
    qcmOptionsList.innerHTML = '';
    (question.qcm_options || []).forEach((optionText, index) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'qcmOptionButton';
      btn.textContent = optionText;
      btn.addEventListener('click', () => {
        if (latestState.game.answers[myTeam]) return;
        socket.emit('submit-answer', { team: myTeam, value: index });
      });
      qcmOptionsList.appendChild(btn);
    });
    lastRenderedQuestionKey = questionKey;
  }

  Array.from(qcmOptionsList.children).forEach((btn, index) => {
    btn.disabled = !!myAnswer || !!eliminatedNow(game);
    btn.classList.toggle('selected', !!myAnswer && myAnswer.value === index && !myValidation);
    btn.classList.toggle('correctAnswer', !!myAnswer && myAnswer.value === index && !!myValidation && myValidation.status === 'correct');
    btn.classList.toggle('wrongAnswer', !!myAnswer && myAnswer.value === index && !!myValidation && myValidation.status === 'wrong');
    btn.classList.toggle('trueAnswer', !!game.current.answer && game.current.answer.index === index);
    if (game.current.answer) btn.disabled = true;
  });

  if (!myAnswer) {
    qcmStatus.textContent = '';
  } else if (!myValidation) {
    qcmStatus.textContent = 'Réponse envoyée, en attente de validation...';
  } else if (myValidation.status === 'correct') {
    qcmStatus.textContent = 'Bonne réponse ! ' + (myValidation.points > 0 ? '+' + myValidation.points + ' points' : "Mais trop tard pour marquer...");
  } else {
    qcmStatus.textContent = 'Mauvaise réponse.' + (myValidation.points < 0 ? ' ' + myValidation.points + ' points' : '');
  }
  if (eliminatedNow(game) && !myAnswer) qcmStatus.textContent = 'Votre équipe est éliminée de cette épreuve.';
  const revealed = game.current.answer;
  if (revealed) {
    const mine = myAnswer && myValidation && myValidation.status === 'wrong' ? ' ' : '';
    qcmStatus.textContent = (qcmStatus.textContent ? qcmStatus.textContent + ' ' : (myAnswer ? '' : 'Temps écoulé. ')) + mine + 'La bonne réponse était : ' + revealed.text;
  }
}

function renderDirectBlock(game){
  const question = game.current.question;
  const questionKey = game.current.epreuveIndex + '-' + game.current.questionIndex;
  directQuestionText.textContent = question.text || '';

  const myAnswer = game.answers[myTeam];
  const myValidation = game.validations[myTeam];

  if (lastRenderedQuestionKey !== questionKey) {
    directAnswerInput.value = '';
    lastRenderedQuestionKey = questionKey;
  }

  directAnswerInput.disabled = !!myAnswer || !!eliminatedNow(game);
  submitDirectAnswerButton.disabled = !!myAnswer || !!eliminatedNow(game);

  if (!myAnswer) {
    directStatus.textContent = '';
  } else if (!myValidation) {
    directStatus.textContent = 'Réponse envoyée : "' + myAnswer.value + '", en attente de validation...';
  } else if (myValidation.status === 'correct') {
    directStatus.textContent = 'Bonne réponse ! ' + (myValidation.points > 0 ? '+' + myValidation.points + ' points' : 'Mais trop tard pour marquer...');
  } else {
    directStatus.textContent = 'Mauvaise réponse. Vous aviez répondu : "' + myAnswer.value + '"' + (myValidation.points < 0 ? ' (' + myValidation.points + ' points)' : '');
  }
}

submitDirectAnswerButton.addEventListener('click', () => {
  if (latestState.game.answers[myTeam]) return;
  const value = directAnswerInput.value.trim();
  if (!value) return;
  socket.emit('submit-answer', { team: myTeam, value });
});

// ---- Modes de jeu ----
function eliminatedNow(game) {
  const m = game && game.current && game.epreuveStarted ? game.current.mode : null;
  return !!(m && m.teams && m.teams[myTeam] && m.teams[myTeam].eliminated);
}
const modeStatusEl = document.getElementById('modeStatus');
const announceBlock = document.getElementById('announceBlock');
const announceTeaser = document.getElementById('announceTeaser');
const announceTimer = document.getElementById('announceTimer');
const jokerButton = document.getElementById('jokerButton');
const betRow = document.getElementById('betRow');
const betChoices = document.getElementById('betChoices');
const BET_STAKES = [1, 5, 10, 50];
const betHint = document.getElementById('betHint');
const decisionStatus = document.getElementById('decisionStatus');
let decisionKey = null;       // question pour laquelle le choix local est valable
let decisionJokerOn = false;
let decisionSent = false;
let decisionBet = 0;          // mise validee depuis ce telephone (0 = aucune)
BET_STAKES.forEach((stake) => {
  const btn = document.createElement('button');
  btn.type = 'button';
  btn.className = 'betChoice';
  btn.dataset.stake = stake;
  btn.textContent = stake + (stake > 1 ? ' points' : ' point');
  btn.addEventListener('click', () => sendDecision(stake));
  betChoices.appendChild(btn);
});

// Ligne d'etat de mon equipe : vies, serie, joker restant, bonus de rattrapage, main.
function renderModeStatus(mode) {
  const t = mode && mode.teams ? mode.teams[myTeam] : null;
  if (!mode || !mode.auto || !t) { modeStatusEl.hidden = true; return; }
  const s = mode.settings, bits = [];
  if (t.eliminated) bits.push('💀 Équipe éliminée');
  else if (t.lives !== null && t.lives !== undefined) bits.push('❤'.repeat(Math.min(t.lives, 5)) + ' ' + t.lives + (t.lives > 1 ? ' vies' : ' vie'));
  if (s.joker.enabled) bits.push('🃏 ' + t.jokersLeft + (t.jokersLeft > 1 ? ' jokers' : ' joker'));
  if (s.chain.enabled && t.streak > 0) bits.push('🔥 série de ' + t.streak + ' (prochaine bonne réponse x' + Math.min(t.streak + 1, s.chain.cap) + ')');
  if (t.catchup > 1) {
    bits.push('⬆ Rattrapage x' + String(t.catchup).replace('.', ',') + (t.catchupGap ? ' : vous avez ' + t.catchupGap + ' points de retard sur la moyenne' : ''));
  }
  if (mode.holder === myTeam) bits.push('✋ Vous avez la main !');
  modeStatusEl.textContent = bits.join(' · ');
  modeStatusEl.hidden = !bits.length;
}

// Phase d'annonce (joker / pari) : renvoie true tant que la question n'est pas revelee.
function renderAnnounceBlock(game, mode) {
  const announcing = !!(mode && mode.phase === 'announce');
  announceBlock.hidden = !announcing;
  if (!announcing) { decisionKey = null; return false; }
  const key = game.current.epreuveIndex + '-' + game.current.questionIndex;
  const s = mode.settings, t = (mode.teams && mode.teams[myTeam]) || {};
  const score = (latestState.teamScores && latestState.teamScores[myTeam]) || 0;
  if (decisionKey !== key) { // nouvelle question : on repart d'un choix vierge
    decisionKey = key; decisionJokerOn = false; decisionSent = false; decisionBet = 0; decisionStatus.textContent = '';
  }
  announceTeaser.textContent = mode.teaser || 'Thème mystère';
  announceTimer.textContent = mode.decisionEndsAt ? Math.max(0, Math.ceil((mode.decisionEndsAt - Date.now()) / 1000)) + ' s' : '';
  const alreadyDecided = decisionSent || (mode.decidedTeams || []).includes(myTeam);
  // Joker seul : l'etat vient du serveur (partage entre les telephones d'une meme equipe).
  if (!s.bet.enabled) decisionJokerOn = (mode.decidedTeams || []).includes(myTeam);
  const out = !!t.eliminated;
  jokerButton.hidden = !s.joker.enabled || out || (!t.jokersLeft && !decisionJokerOn);
  const betLocked = s.bet.enabled && alreadyDecided; // le pari est valide au premier appui
  jokerButton.disabled = !t.jokersLeft && !decisionJokerOn;
  jokerButton.classList.toggle('isOn', decisionJokerOn);
  jokerButton.textContent = decisionJokerOn ? '🃏 Joker activé (x' + s.joker.multiplier + ') — toucher pour annuler' : '🃏 Jouer mon joker (x' + s.joker.multiplier + ' les points)';
  betRow.hidden = !s.bet.enabled || out;
  const max = Math.max(1, score); // sans point : mise gratuite de 1 point
  Array.from(betChoices.children).forEach((btn) => {
    const stake = Number(btn.dataset.stake);
    btn.disabled = betLocked || stake > max;
    btn.classList.toggle('isOn', decisionBet === stake);
  });
  betHint.textContent = (score > 0 ? 'Vous avez ' + score + ' point' + (score > 1 ? 's' : '') + '. ' : "Vous n'avez pas encore de points : mise gratuite de 1 point. ") +
    'Juste : vous gagnez la mise. Faux : vous la perdez. Sans pari, aucun point.';
  if (out) decisionStatus.textContent = 'Votre équipe est éliminée : vous suivez la suite en spectateur.';
  else if (s.bet.enabled) decisionStatus.textContent = alreadyDecided ? 'Pari validé ✓' + (decisionBet ? ' 🎲 ' + decisionBet : '') : 'Touchez votre mise : le pari est validé immédiatement.';
  else if (decisionJokerOn) decisionStatus.textContent = 'Joker ajouté ✓';
  else if (!t.jokersLeft) decisionStatus.textContent = 'La question arrive…';
  else decisionStatus.textContent = 'Sans joker, ne touchez à rien.';
  return true;
}
jokerButton.addEventListener('click', () => {
  const mode = latestState.game && latestState.game.current && latestState.game.current.mode;
  if (mode && mode.settings.bet.enabled) { decisionJokerOn = !decisionJokerOn; decisionSent = false; render(); return; }
  decisionJokerOn = !decisionJokerOn;
  sendDecision(0);
});
function myScore() { return (latestState.teamScores && latestState.teamScores[myTeam]) || 0; }
function sendDecision(stake) {
  socket.emit('set-decision', { team: myTeam, joker: decisionJokerOn, bet: stake }, (res) => {
    if (res && res.ok) {
      decisionSent = true;
      decisionJokerOn = res.decision.joker;
      decisionBet = res.decision.bet;
      render();
    } else {
      decisionStatus.textContent = (res && res.error) || "Choix refusé.";
    }
  });
}

function setButtonState(state, statusText) {
  buzzButton.disabled = state !== 'ready';
  buzzButton.className = 'buzzButton ' + state;
  buzzStatus.textContent = statusText;
}

// Compte a rebours du temps de reponse : QCM chronometre, temps pour buzzer, ou temps de l'equipe qui a la parole.
function renderAnswerTimer() {
  const el = document.getElementById('answerTimer');
  const game = latestState && latestState.game;
  let endsAt = null;
  if (game && game.current && game.epreuveStarted && !game.menuVisible) {
    const round = latestState.round;
    if (round.activeTeam) endsAt = round.activeTeam === myTeam ? round.answerDeadlineAt : null;
    else endsAt = game.current.answerEndsAt || round.reflectionEndsAt;
  }
  el.hidden = !endsAt;
  if (endsAt) el.textContent = '⏱ ' + Math.max(0, Math.ceil((endsAt - Date.now()) / 1000)) + ' s';
}
setInterval(renderAnswerTimer, 250);

// Recalcule l'affichage chaque seconde pour faire defiler le compte a rebours du cooldown.
setInterval(render, 1000);

render();

// ---- Musique sur le telephone (option, desactivee par defaut) ----
// Le telephone rejoue la piste audio de la question courante en suivant l'etat serveur
// (lecture/pause du gestionnaire, pause quand une equipe repond, positionnement). Le
// decalage reste approximatif : le serveur ne connait pas la position exacte, seulement
// les ordres de lecture. Cocher l'option est le geste qui debloque l'audio du navigateur.
const PHONE_MUSIC_KEY = 'phoneMusic';
const phoneMusicInput = document.getElementById('phoneMusicInput');
const phoneAudio = new Audio();
phoneAudio.preload = 'auto';
let phoneMusicSeekToken = null;
let phoneMusicSkipKey = null; // piste deja en cours quand l'option a ete activee : ne joue qu'a partir de la suivante
function phoneTrackKey(game) {
  const c = game.current;
  return c && c.question ? [c.epreuveIndex, c.questionIndex, c.question.audio_path].join('|') : null;
}
function phoneMusicPreferred() {
  try { return localStorage.getItem(PHONE_MUSIC_KEY) !== '0'; } catch (e) { return true; }
}
// Chemin relatif : "uploads/x.mp3" ou "medias/x.mp3" (servi sous gestion/), valable derriere une passerelle.
function phoneMusicUrl(path) {
  if (/^https?:\/\//.test(path)) return path;
  const p = path.replace(/^\/+/, '');
  return /^uploads\//.test(p) ? p : 'gestion/' + p;
}
function syncPhoneMusic(state) {
  const game = state.game || {};
  const q = game.current && game.current.question;
  const path = q && q.audio_path;
  const muted = state.phoneMusicEnabled === false || !!state.phoneMuteAll || (myTeam && (state.phoneMutedTeams || []).indexOf(myTeam) !== -1);
  if (!phoneMusicPreferred() || muted || !path || !game.epreuveStarted || phoneTrackKey(game) === phoneMusicSkipKey) {
    if (!phoneAudio.paused) phoneAudio.pause();
    if (!path && phoneAudio.getAttribute('src')) { phoneAudio.removeAttribute('src'); phoneAudio.load(); }
    return;
  }
  const url = phoneMusicUrl(path);
  if (phoneAudio.getAttribute('src') !== url) { phoneAudio.setAttribute('src', url); phoneMusicSeekToken = null; }
  if (phoneMusicSeekToken !== null && game.mediaSeekToken !== phoneMusicSeekToken) {
    try { phoneAudio.currentTime = game.mediaSeekSeconds; } catch (e) { /* ignore */ }
  }
  phoneMusicSeekToken = game.mediaSeekToken;
  const shouldPlay = !!game.mediaPlaying && !(state.round && state.round.activeTeam);
  if (shouldPlay && phoneAudio.paused) phoneAudio.play().catch(() => {});
  else if (!shouldPlay && !phoneAudio.paused) phoneAudio.pause();
}
phoneMusicInput.addEventListener('change', () => {
  try { localStorage.setItem(PHONE_MUSIC_KEY, phoneMusicInput.checked ? '1' : '0'); } catch (e) { /* ignore */ }
  // Active en cours de piste : on attend la piste suivante ; desactive : on oublie la consigne.
  phoneMusicSkipKey = phoneMusicInput.checked && latestState.game ? phoneTrackKey(latestState.game) : null;
  // Ce clic est le geste qui autorise la lecture : la synchro lance directement la piste en cours.
  syncPhoneMusic(latestState);
});

// Active par defaut : la lecture auto est bloquee tant qu'aucun geste n'a eu lieu, on retente au premier appui.
document.addEventListener('click', () => { if (latestState && latestState.game) syncPhoneMusic(latestState); }, true);

// ---- Plein ecran automatique (smartphone/tablette) ----
// Les navigateurs n'autorisent le plein ecran que sur un geste de l'utilisateur :
// des que la partie a demarre (un scenario est lance), le PREMIER appui ensuite
// (equipe, buzz, vote...) l'active. Preference memorisee (desactivable dans les
// reglages, par defaut activee) ; une seule tentative par chargement de page,
// pour ne pas reimposer le plein ecran a quelqu'un qui vient d'en sortir.
// iPhone (Safari) n'expose pas cette API : le reglage l'indique.
const FS_PREF_KEY = 'autoFullscreen';
const settingsButton = document.getElementById('settingsButton');
const settingsOverlay = document.getElementById('settingsOverlay');
const autoFullscreenInput = document.getElementById('autoFullscreenInput');
const autoFullscreenHint = document.getElementById('autoFullscreenHint');
const fsToast = document.getElementById('fsToast');
let fsAttempted = false;
let fsToastTimer = null;

function fsSupported() {
  const el = document.documentElement;
  return !!(el.requestFullscreen || el.webkitRequestFullscreen);
}
function fsActive() {
  return !!(document.fullscreenElement || document.webkitFullscreenElement);
}
function isTouchDevice() {
  return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches);
}
function fsPreferred() {
  try { return localStorage.getItem(FS_PREF_KEY) !== '0'; } catch (e) { return true; }
}
function enterFullscreen() {
  const el = document.documentElement;
  const request = el.requestFullscreen || el.webkitRequestFullscreen;
  if (!request) return Promise.resolve(false);
  try {
    return Promise.resolve(request.call(el)).then(() => true, () => false);
  } catch (e) {
    return Promise.resolve(false);
  }
}
function exitFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (exit && fsActive()) { try { Promise.resolve(exit.call(document)).catch(() => {}); } catch (e) { /* ignore */ } }
}
function showFsToast() {
  fsToast.hidden = false;
  clearTimeout(fsToastTimer);
  fsToastTimer = setTimeout(() => { fsToast.hidden = true; }, 7000);
}

document.addEventListener('click', () => {
  if (fsAttempted || !fsPreferred() || !fsSupported() || !isTouchDevice() || fsActive()) return;
  if (!(latestState.game && latestState.game.hasScenario)) return; // la partie n'a pas encore demarre
  fsAttempted = true;
  enterFullscreen().then((ok) => { if (ok) showFsToast(); });
}, true);

settingsButton.addEventListener('click', () => {
  autoFullscreenInput.checked = fsPreferred();
  phoneMusicInput.checked = phoneMusicPreferred();
  const supported = fsSupported();
  autoFullscreenInput.disabled = !supported;
  autoFullscreenHint.textContent = supported
    ? 'Activé dès que la partie démarre.'
    : "Indisponible sur cet appareil (sur iPhone, ajoutez la page à l'écran d'accueil).";
  settingsOverlay.hidden = false;
});
document.getElementById('closeSettingsButton').addEventListener('click', () => { settingsOverlay.hidden = true; });
autoFullscreenInput.addEventListener('change', () => {
  try { localStorage.setItem(FS_PREF_KEY, autoFullscreenInput.checked ? '1' : '0'); } catch (e) { /* ignore */ }
  if (autoFullscreenInput.checked) {
    // Le clic sur la case est un geste valide : on active tout de suite si la partie est lancee.
    if (latestState.game && latestState.game.hasScenario && !fsActive()) { fsAttempted = true; enterFullscreen(); }
    else fsAttempted = false;
  } else {
    exitFullscreen();
  }
});

// ---- Accessibilite : texte plus grand et contraste renforce (reglage local) ----
(function () {
  const input = document.getElementById('a11yInput');
  const apply = () => document.body.classList.toggle('a11yPhone', localStorage.getItem('a11yPhone') === '1');
  apply();
  if (!input) return;
  input.checked = localStorage.getItem('a11yPhone') === '1';
  input.addEventListener('change', () => { localStorage.setItem('a11yPhone', input.checked ? '1' : '0'); apply(); });
})();

// ---- Effets d'ecran envoyes par l'animateur (uniquement si « aussi sur les telephones ») : flash, legende, petit jingle ----
socket.on('fx', (p) => {
  if (!p || !myTeam) return;
  try {
    if (p.media || p.caption || p.animation) {
      const box = document.createElement('div');
      box.className = 'phoneFx';
      if (p.media) {
        const el = document.createElement(p.mediaType === 'video' ? 'video' : 'img');
        if (p.mediaType === 'video') { el.muted = true; el.autoplay = true; el.loop = true; el.setAttribute('playsinline', ''); }
        else el.alt = '';
        el.src = /^\//.test(p.media) ? BASE_PATH + p.media : p.media;
        box.appendChild(el);
      }
      const label = p.caption || (p.media ? '' : '✨');
      if (label) box.appendChild(document.createTextNode(label));
      document.body.appendChild(box);
      setTimeout(() => box.classList.add('out'), Math.max(600, Math.min(4000, p.duration || 2500)));
      setTimeout(() => box.remove(), Math.max(1000, Math.min(4500, (p.duration || 2500) + 500)));
    }
    if (p.jingle || p.sound) {
      const AC = window.AudioContext || window.webkitAudioContext;
      const ctx = AC ? new AC() : null;
      const seqs = { win: [659, 784, 988, 1319], fanfare: [523, 523, 659, 784], lose: [330, 247], drumroll: [196, 196, 196, 196], reveal: [523, 659, 784] };
      const notes = seqs[p.jingle] || [];
      if (ctx) notes.forEach((f, i) => {
        const o = ctx.createOscillator(), g = ctx.createGain();
        o.frequency.value = f; g.gain.setValueAtTime(0.0001, ctx.currentTime + i * 0.15);
        g.gain.exponentialRampToValueAtTime(0.15, ctx.currentTime + i * 0.15 + 0.02);
        g.gain.exponentialRampToValueAtTime(0.0001, ctx.currentTime + i * 0.15 + 0.3);
        o.connect(g); g.connect(ctx.destination); o.start(ctx.currentTime + i * 0.15); o.stop(ctx.currentTime + i * 0.15 + 0.35);
      });
      // Le son de l'effet peut interrompre la musique de la question (iPhone, Android) : on la relance ensuite.
      const resume = () => syncPhoneMusic(latestState);
      if (p.sound) {
        const a = new Audio(/^\//.test(p.sound) ? BASE_PATH + p.sound : p.sound);
        a.addEventListener('ended', resume);
        a.play().catch(() => {});
      }
      setTimeout(resume, Math.max(1500, Math.min(30000, p.duration || 2500)) + 300);
    }
    if (navigator.vibrate) navigator.vibrate(120);
  } catch (e) { /* un effet ne doit jamais perturber le jeu */ }
});
