// Acces animateur : le jeton recu a la connexion accompagne toutes les requetes de gestion (et la socket).
// Refus du serveur (jeton absent ou perime) => on redemande le mot de passe.
function showManagerGate(){
  if(APP_MODE !== 'control') return;
  localStorage.removeItem('managerAuthenticatedUntil');
  localStorage.removeItem('managerToken');
  document.getElementById('managerLoginGate').hidden = false;
}
function managerToken(){ return localStorage.getItem('managerToken') || ''; }
(function(){
  var nativeFetch = window.fetch.bind(window);
  window.fetch = function(url, opts){
    var api = BUZZ_SERVER_URL + '/api/';
    if(APP_MODE !== 'control' || typeof url !== 'string' || url.indexOf(api) !== 0) return nativeFetch(url, opts);
    opts = Object.assign({}, opts);
    opts.headers = Object.assign({}, opts.headers, managerToken() ? { 'X-Manager-Token': managerToken() } : {});
    return nativeFetch(url, opts).then(function(r){
      // /login et /change-password repondent 401 pour un mot de passe faux : pas une session perimee.
      if(r.status === 401 && !/^(login|change-password)/.test(url.slice(api.length))) showManagerGate();
      return r;
    });
  };
})();

// Meme liste que server/public/buzz.js (cote joueur) : le son est attache a
// l'equipe, choisi a sa creation (par le joueur ou par defaut ici), et
// modifiable ensuite depuis ce panneau de gestion.
const TEAM_SOUNDS = {
  cloche: '🔔 Cloche', corne: '📯 Corne', arcade: '🎮 Arcade', alarme: '🚨 Alarme',
  laser: '🔫 Laser', gong: '🥁 Gong', trompette: '🎺 Trompette', tada: '🎉 Tada',
  robot: '🤖 Robot', ding: '✨ Ding'
};

function getTeamSound(name){
  return localStorage.getItem('sound_'+name) || 'cloche';
}

// Meme moteur de synthese que server/public/buzz.js (cote joueur), duplique
// ici pour permettre au gestionnaire de tester un son au volume actuel sans
// avoir besoin d'un telephone (bouton "Tester" pres du reglage de volume).
let controlAudioCtx = null;
function controlPlayOscillator(frequency, freqTo, startOffsetMs, durationMs, type, peakGain){
  try {
    if(!controlAudioCtx) controlAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var startTime = controlAudioCtx.currentTime + startOffsetMs / 1000;
    var endTime = startTime + durationMs / 1000;
    var attackTime = Math.min(0.015, durationMs / 2000);
    var oscillator = controlAudioCtx.createOscillator();
    var gain = controlAudioCtx.createGain();
    oscillator.type = type || 'square';
    oscillator.frequency.setValueAtTime(frequency, startTime);
    if(freqTo) oscillator.frequency.exponentialRampToValueAtTime(freqTo, endTime);
    gain.gain.setValueAtTime(0.0001, startTime);
    gain.gain.exponentialRampToValueAtTime(Math.max(0.0001, peakGain), startTime + attackTime);
    gain.gain.exponentialRampToValueAtTime(0.0001, endTime);
    oscillator.connect(gain);
    gain.connect(controlAudioCtx.destination);
    oscillator.start(startTime);
    oscillator.stop(endTime);
  } catch(e) { /* Web Audio indisponible : on ignore silencieusement. */ }
}
function controlPlayNote(note, startOffsetMs, volume, defaultType){
  var peak = typeof volume === 'number' ? volume : 1;
  var type = note.type || defaultType;
  controlPlayOscillator(note.freq, note.to || null, startOffsetMs, note.dur, type, peak * 0.85);
  (note.layers || []).forEach(function(layer){
    controlPlayOscillator(note.freq * layer.ratio, note.to ? note.to * layer.ratio : null, startOffsetMs, note.dur, layer.type || type, peak * layer.gain);
  });
}
var CONTROL_BUZZ_SOUNDS = {
  cloche: { type: 'sine', notes: [
    { freq: 1046, dur: 180, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 784, dur: 380, layers: [{ ratio: 2, gain: 0.3 }] }
  ] },
  corne: { type: 'sawtooth', notes: [
    { freq: 196, dur: 550, layers: [{ ratio: 1.5, gain: 0.6 }, { ratio: 2, gain: 0.4 }] }
  ] },
  arcade: { type: 'square', notes: [
    { freq: 523, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 659, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 784, dur: 80, layers: [{ ratio: 2, gain: 0.4 }] },
    { freq: 1047, dur: 240, layers: [{ ratio: 2, gain: 0.5 }] }
  ] },
  alarme: { type: 'sawtooth', notes: [
    { freq: 500, to: 950, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 950, to: 500, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] },
    { freq: 500, to: 950, dur: 220, layers: [{ ratio: 2, gain: 0.35 }] }
  ] },
  laser: { type: 'sawtooth', notes: [
    { freq: 2200, to: 180, dur: 260, layers: [{ ratio: 2, gain: 0.3 }] }
  ] },
  gong: { type: 'triangle', notes: [
    { freq: 130, dur: 650, layers: [{ ratio: 2, gain: 0.5 }, { ratio: 3, gain: 0.3 }] }
  ] },
  trompette: { type: 'sawtooth', notes: [
    { freq: 392, dur: 140, layers: [{ ratio: 1.5, gain: 0.55 }] },
    { freq: 494, dur: 140, layers: [{ ratio: 1.5, gain: 0.55 }] },
    { freq: 587, dur: 340, layers: [{ ratio: 1.5, gain: 0.6 }, { ratio: 2, gain: 0.35 }] }
  ] },
  tada: { type: 'square', notes: [
    { freq: 523, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 659, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 784, dur: 90, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 1047, dur: 320, layers: [{ ratio: 1.5, gain: 0.5 }, { ratio: 2, gain: 0.4 }] }
  ] },
  robot: { type: 'square', notes: [
    { freq: 300, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 240, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 180, dur: 90, layers: [{ ratio: 1.015, gain: 0.7 }] },
    { freq: 130, dur: 220, layers: [{ ratio: 1.015, gain: 0.7 }] }
  ] },
  ding: { type: 'triangle', notes: [
    { freq: 1568, dur: 120, layers: [{ ratio: 1.5, gain: 0.4 }] },
    { freq: 2093, dur: 280, layers: [{ ratio: 1.5, gain: 0.4 }] }
  ] }
};
function controlPlayBuzzSound(soundKey, volume){
  var sound = CONTROL_BUZZ_SOUNDS[soundKey] || CONTROL_BUZZ_SOUNDS.cloche;
  var offset = 0;
  sound.notes.forEach(function(note){
    controlPlayNote(note, offset, volume, sound.type);
    offset += note.dur;
  });
}

// Notification non bloquante (remplace les alert() natifs, qui interrompent
// le flux de l'animateur en plein direct). type: 'info' (defaut), 'success', 'error'.
function showToast(message, type){
  var $toast = $('<div class="toastItem"></div>').text(message);
  if(type === 'error') $toast.addClass('toastError');
  if(type === 'success') $toast.addClass('toastSuccess');
  $('#toastContainer').append($toast);
  // requestAnimationFrame ne se declenche pas de facon fiable sur un onglet
  // en arriere-plan (throttle/suspendu par le navigateur) : le toast pouvait
  // ne jamais recevoir sa transition d'apparition. Forcer un reflow avant
  // d'ajouter la classe est la technique standard, independante du rendu.
  void $toast[0].offsetWidth;
  $toast.addClass('toastVisible');
  setTimeout(function(){
    $toast.removeClass('toastVisible');
    setTimeout(function(){ $toast.remove(); }, 250);
  }, 3500);
}

// Remplace les confirm() natifs (bloquants, hors charte visuelle) pour toute
// action destructive. .off('click') avant de rebrancher : sinon un appel
// precedent laisserait son ancien callback attache et onConfirm serait
// invoque plusieurs fois d'affilee au prochain confirmActionConfirmButton.
function confirmAction(message, onConfirm){
  $('#confirmActionMessage').text(message);
  $('#confirmActionConfirmButton').off('click').on('click', function(){
    $('#confirmActionModal').modal('hide');
    onConfirm();
  });
  $('#confirmActionModal').modal('show');
}

function setTeamSound(name, sound){
  localStorage.setItem('sound_'+name, sound);
}

var phoneMuteView = { enabled: true, all: false, teams: [] };
function isPhoneTeamMuted(name){ return phoneMuteView.all || phoneMuteView.teams.indexOf(name) !== -1; }
function buildTeamRowHtml(rank, teamName, color, value){
  var pm = isPhoneTeamMuted(teamName);
  return '<div data-value='+value+' data-team="'+teamName+'" class="team" style="--c:'+color+'">'
    + '<i class="dot"></i>'
    + '<span class="teamNameCell">'+rank+'° '+teamName+'</span>'
    + '<span class="teamPhoneBtn" role="button" title="Couper / rétablir la musique de cette équipe" aria-pressed="'+pm+'"'+(APP_MODE === 'control' && phoneMuteView.enabled ? '' : ' hidden')+'>'+(pm ? '🔇' : '🔊')+'</span>'
    + '<span class="teamEditBtn" title="Modifier l\'équipe">✎</span>'
    + '<span class="pointBadge"><span class="badge text-bg-success">'+value+'</span></span>'
    + '</div>';
}

const appendButtonToAddTeam = document.getElementById("addTeam");
let actualValue
let actualTeam
let actualTeamId
let actualBadge
let numberOfTeam = 0;
let listOfPassedQuestions = []
let localStorageTeam = localStorage.getItem("sauvedListOfTeam");
if(localStorageTeam !== null){
  arrayLocalStorageTeam=localStorageTeam.split(',');
  arrayLocalStorageTeam.forEach(function(thisTeam, index) {
    var div = document.getElementById('listOfTeam');
    var teamName = thisTeam
    numberOfTeam = index+1;
    var actualValueFromStorage
    if(localStorage.getItem(teamName) !== null){ actualValueFromStorage=localStorage.getItem(teamName)}
    else{
      actualValueFromStorage=0
    }
    switch (index) {
    case 1:
      var color = "#EE5622";
      break;
    case 2:
      var color = "#549BA0";
      break;
    case 3:
      var color = "#F5AF00";
      break;
    case 4:
      var color = "#8F2D56";
      break;
    case 5:
      var color = "#537D3B";
      break;
    case 6:
      var color = "#927790";
      break;
    case 7:
      var color = "#9c7b54";
      break;
    case 0:
      var color = "#5991cf";
  }
  div.innerHTML += buildTeamRowHtml(numberOfTeam, teamName, color, actualValueFromStorage);
  });
};

if(localStorage.getItem("listOfPassedQuestions") !== null){
  listOfPassedQuestions=localStorage.getItem("listOfPassedQuestions").split(',');
  listOfPassedQuestions.forEach(function(thisQuestion, index) {
    console.log(thisQuestion)
    $("#"+thisQuestion).remove()
})
}

$( "#addTeam" ).on( "click", function(){
  if (numberOfTeam < 8){
    $('#addTeamModal').modal('show')
  }
});

const TEAM_COLORS = ["#5991cf","#EE5622","#549BA0","#F5AF00","#8F2D56","#537D3B","#927790","#9c7b54"];

function addTeamRowLocally(teamName, value, sound){
  numberOfTeam += 1;
  var div = document.getElementById('listOfTeam');
  var color = TEAM_COLORS[(numberOfTeam - 1) % TEAM_COLORS.length];
  div.innerHTML += buildTeamRowHtml(numberOfTeam, teamName, color, value || 0);
  setTeamSound(teamName, sound || 'cloche');
  if(value){ localStorage.setItem(teamName, value); }
}

$( "#addTeamButton" ).on( "click", function(){
  $('#addTeamModal').modal('hide')
  var teamName = $("#teamNameInput").val();
  addTeamRowLocally(teamName, 0, 'cloche');
  $("#teamNameInput").val('');
  persistTeamListToLocalStorage();
  syncTeamsToServer();
});

$(document).on('click','.team',  function(e){
  actualTeam = $(this)
  actualTeamId = $(this).data('team')
  actualValue = $(this).data('value')
  e.preventDefault();
  $('#addPointModal').modal('show')
});

let teamBeingRenamed = null;

$(document).on('click', '.teamEditBtn', function(e){
  e.stopPropagation(); // ne pas aussi ouvrir le modal de points
  teamBeingRenamed = $(this).closest('.team');
  var currentName = teamBeingRenamed.data('team');
  $('#renameTeamInput').val(currentName);
  var $soundSelect = $('#renameTeamSoundSelect');
  $soundSelect.html('');
  Object.keys(TEAM_SOUNDS).forEach(function(key){
    $soundSelect.append('<option value="'+key+'">'+TEAM_SOUNDS[key]+'</option>');
  });
  $soundSelect.val(getTeamSound(currentName));
  $('#renameTeamModal').modal('show');
});

$( "#renameTeamButton" ).on( "click", function(){
  var newName = $('#renameTeamInput').val().trim();
  var newSound = $('#renameTeamSoundSelect').val();
  if(!newName || !teamBeingRenamed) return;
  var oldName = teamBeingRenamed.data('team');
  var nameTaken = newName !== oldName && $('.team').filter(function(){ return $(this).data('team') === newName; }).length > 0;
  if(nameTaken){ showToast("Une équipe porte déjà ce nom.", 'error'); return; }

  if(newName !== oldName){
    var value = teamBeingRenamed.data('value');
    localStorage.removeItem(oldName);
    localStorage.setItem(newName, value);
    localStorage.removeItem('sound_'+oldName);

    teamBeingRenamed.attr('data-team', newName);
    teamBeingRenamed.data('team', newName); // jQuery met .data() en cache separement de l'attribut HTML
    var currentText = teamBeingRenamed.find('.teamNameCell').text();
    var rank = currentText.split('°')[0];
    teamBeingRenamed.find('.teamNameCell').text(rank + '° ' + newName);

    if(actualTeamId === oldName){ actualTeamId = newName; }
  }
  setTeamSound(newName, newSound);

  persistTeamListToLocalStorage();
  syncTeamsToServer();
  $('#renameTeamModal').modal('hide');
  teamBeingRenamed = null;
});

$( "#deleteTeamButton" ).on( "click", function(){
  if(!teamBeingRenamed) return;
  var name = teamBeingRenamed.data('team');
  var $team = teamBeingRenamed;
  confirmAction('Supprimer l\'équipe "' + name + '" ?', function(){
    localStorage.removeItem(name);
    localStorage.removeItem('sound_' + name);
    $team.remove();
    persistTeamListToLocalStorage();
    syncTeamsToServer();
    $('#renameTeamModal').modal('hide');
    teamBeingRenamed = null;
  });
});

$(".addPointButton").on("click",function(){
  var pointToAdd =$(this).data('point')
  actualValue += pointToAdd
  actualTeam.data("value",actualValue)
  $('#addPointModal').modal('hide')
  actualTeam.find(".badge").html(actualValue)
  localStorage.setItem(actualTeamId, actualValue);
  syncTeamsToServer();
  setLastValidation({ type: 'points', team: actualTeamId, points: pointToAdd });
  if(awardingForBuzz){
    awardingForBuzz = false;
    if(buzzSocket) buzzSocket.emit('resolve-correct', { points: pointToAdd, team: actualTeamId });
  }
})

$(".manualPointButton").on("click",function(){
  $(".manualPointModal").append('<div class="modal-footer"><input type="text" class="form-control" id="manualPointInput"><button type="button" id="addManualPointButton" class="addManualPointButton btn btn-success">Ajouter</button></div>')
})


$(".questionLink").on("click",function(){
  $(this).remove()
  listOfPassedQuestions.push($(this).attr('id'))
  localStorage.setItem('listOfPassedQuestions', listOfPassedQuestions);

})

// Le classement s'affiche sur le grand ecran (projo), pas ici : ce bouton
// est un simple interrupteur (re-cliquer le masque).
$( "#palmaresButton" ).on( "click", function(){
  if(!buzzSocket) return;
  var alreadyShown = lastBuzzState && lastBuzzState.scoreboardVisible && lastBuzzState.scoreboardVisible.type === 'current';
  buzzSocket.emit(alreadyShown ? 'hide-scoreboard' : 'show-scoreboard', { type: 'current' });
})

// ---- Buzzer (telephones des joueurs) ----
const BUZZ_SERVER_URL = window.BUZZ_SERVER_URL || "https://buzz.quiz.ranchduphoenix.be";
const APP_MODE = window.APP_MODE || 'control'; // 'control' (ecran gestionnaire) ou 'display' (grand ecran/projo)
let buzzSocket = null;
let awardingForBuzz = false; // true quand le modal de points a ete ouvert depuis "Bonne reponse"
// Derniere action de validation (points attribues ou mauvaise reponse), pour
// le bouton "Annuler la derniere validation" (filet de securite en cas de
// clic sur la mauvaise equipe en plein direct). Usage unique : efface des
// qu'on s'en sert, ou des qu'une nouvelle question s'ouvre (voir handleBuzzState).
let lastValidation = null;
let lastValidationQuestionKey = null;
function setLastValidation(entry){
  lastValidation = entry;
  $('#undoLastValidationButton').prop('hidden', !entry);
}
let previousActiveTeam = null; // pour ne declencher le son/modal qu'a l'apparition d'un nouveau buzz
let buzzConfig = {
  buzzMode: localStorage.getItem('buzzMode') === 'podium3' ? 'podium3' : 'single',
  excludeWrongTeamAfterCooldown: localStorage.getItem('buzzExcludeWrongTeam') !== 'false',
  maxAnswerSeconds: parseInt(localStorage.getItem('buzzMaxAnswerSeconds'), 10) || 0,
  autoOpenOnSlideChange: localStorage.getItem('buzzAutoOpenOnSlideChange') !== 'false',
  buzzVolume: 1 // 0 a 1, ecrase par state.config des la premiere reponse du serveur (voir handleBuzzState)
};

function getCurrentTeamsWithScores(){
  return $('.team').map(function(){
    var name = $(this).data('team');
    return { name: name, value: $(this).data('value'), sound: getTeamSound(name) };
  }).get();
}

function persistTeamListToLocalStorage(){
  var names = getCurrentTeamsWithScores().map(function(t){ return t.name; });
  localStorage.setItem('sauvedListOfTeam', names);
}

function syncTeamsToServer(){
  if(buzzSocket && buzzSocket.connected){
    buzzSocket.emit('sync-teams', getCurrentTeamsWithScores());
  }
}

// ---- Mode d'ecran : un seul fichier, plusieurs usages ----
// 'control' (par defaut) : ecran gestionnaire complet (equipes, points, buzzer, navigation).
// 'display' (?mode=display) : grand ecran/projo, lecture audio/video reelle, sans les
// boutons d'administration, avec une banniere scores + statut du buzz pour le public.
function initAppMode(){
  document.body.classList.add('mode-' + APP_MODE);
  // Le display n'est qu'un ecran d'information : aucune action n'y est jamais
  // possible (pas de barre de lecture native), tout se pilote depuis le
  // gestionnaire (voir syncMediaPlayback plus bas pour la lecture audio/video).
  $('#questionAudio, #questionVideo').prop('controls', APP_MODE === 'control');
  if(APP_MODE === 'control' && window.matchMedia){
    // Les composants Bootstrap (modales, formulaires, tableaux) suivent le theme
    // clair/sombre du systeme comme le reste de l'interface gestionnaire.
    var darkQuery = window.matchMedia('(prefers-color-scheme: dark)');
    var applyBsTheme = function(){ document.documentElement.setAttribute('data-bs-theme', darkQuery.matches ? 'dark' : 'light'); };
    applyBsTheme();
    if(darkQuery.addEventListener) darkQuery.addEventListener('change', applyBsTheme);
  }
  if(APP_MODE === 'display'){
    $('.teamCollect').hide();
    $('.displayCollect').hide();
    $('.buzzerCollect').hide();
    $('#scenarioBar').hide();
    $('#questionNavButtons').hide();
    $('#slidePanel').removeClass('col-5').addClass('col-12');
    $('#displayBanner').prop('hidden', false);
    // Les navigateurs bloquent la lecture automatique avec du son tant que
    // cette page n'a pas eu au moins un clic de l'utilisateur : sans ca,
    // syncMediaPlayback() echoue silencieusement a chaque nouvelle question.
    $('#displayAudioUnlockOverlay').prop('hidden', false);
  }
}
initAppMode();

// Le gestionnaire ne coupe son propre son que si un ecran d'affichage separe
// est effectivement connecte (sinon on est en usage "un seul ecran" et le
// gestionnaire doit garder le son). Reactif : se remet a jour tout seul si
// l'ecran d'affichage se ferme/s'ouvre en cours de partie.
let lastKnownDisplayConnected = null;
function applyMediaOwnership(state){
  if(APP_MODE !== 'control') return;
  var displayConnected = !!state.displayConnected;
  if(displayConnected === lastKnownDisplayConnected) return;
  lastKnownDisplayConnected = displayConnected;
  $('video, audio').prop('muted', displayConnected);
}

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

// Cet ecran est-il celui qui doit reellement jouer le son (et donc etre mis
// en pause quand une equipe buzze) ? Oui si c'est l'affichage, ou si c'est le
// gestionnaire utilise seul (aucun ecran d'affichage connecte).
function isPrimaryMediaScreen(state){
  if(APP_MODE === 'display') return true;
  return APP_MODE === 'control' && !state.displayConnected;
}

// Pastilles de mode a cote d'une equipe : vies, serie de bonnes reponses, main (mort subite), elimination.
function modeChipExtras(state, name){
  var mode = state.game && state.game.current && state.game.epreuveStarted ? state.game.current.mode : null;
  var t = mode && mode.teams && mode.teams[name];
  if(!t) return '';
  var out = '';
  if(t.eliminated) return ' 💀';
  if(t.lives !== null && t.lives !== undefined) out += ' ' + new Array(Math.min(t.lives, 5) + 1).join('❤');
  if(t.streak >= 2 && mode.settings.chain.enabled) out += ' 🔥x' + Math.min(t.streak + 1, mode.settings.chain.cap);
  if(mode.holder === name) out += ' ✋';
  return out;
}
var lastDisplayedTeamScores = {};
function renderDisplayBanner(state){
  if(APP_MODE !== 'display') return;
  var $scores = $('#displayTeamScores');
  $scores.html(state.teams.length ? '<div class="teamColTitle">Équipes</div>' : '');
  // Colonne des equipes a droite : la scene laisse la place, et les lignes retrecissent quand il y a beaucoup d'equipes.
  $('body').toggleClass('hasTeamCol', state.teams.length > 0);
  $scores.css('--teams', state.teams.length || 1);
  var order = state.teams.slice();
  if(state.displaySortByScore){
    var scores = state.teamScores || {}; // vide quand les scores sont masques : l'ordre d'inscription est garde
    order.sort(function(a, b){ return (scores[b] || 0) - (scores[a] || 0); });
  }
  order.forEach(function(name){
    var score = (state.teamScores && state.teamScores[name]) || 0;
    // Meme reconstruction complete de la liste a chaque appel (250ms) : ne
    // rejouer l'animation que si le score de CETTE equipe vient de changer,
    // sinon ca clignoterait en permanence pour rien.
    var justChanged = lastDisplayedTeamScores[name] !== undefined && lastDisplayedTeamScores[name] !== score;
    lastDisplayedTeamScores[name] = score;
    var status = chipStatus(state, name);
    $scores.append('<span class="displayTeamChip ' + status.cls + (justChanged && !state.scoresHidden ? ' scoreBump' : '') + '"><span class="chipName">'+escapeHtml(name)+'</span><span class="chipExtra">'+modeChipExtras(state, name)+status.mark+'</span><b class="chipScore">'+(state.scoresHidden ? '🔒' : score)+'</b></span>');
  });
  // Le compte a rebours du temps de reponse (quand une equipe a la parole) est
  // integre directement dans cette notification plutot que dans un cercle a
  // part, pour que ce soit sans ambiguite "le temps qu'il reste a CETTE equipe".
  var $status = $('#displayBuzzStatus');
  if(state.round.activeTeam){
    var statusText = state.round.activeTeam + ' a la parole !';
    if(state.round.answerDeadlineAt){
      var answerSecondsLeft = Math.max(0, Math.ceil((state.round.answerDeadlineAt - Date.now())/1000));
      statusText += ' (' + answerSecondsLeft + 's)';
    }
    $status.text(statusText).show();
  } else {
    $status.hide();
  }
  renderDisplayCountdown(state);
}
// Etat d'une equipe affiche dans sa pastille du projecteur : a repondu / juste / faux (jamais la reponse elle-meme).
function chipStatus(state, name){
  var none = { cls: '', mark: '' };
  var game = state.game;
  if(!game || !game.current || !game.epreuveStarted || game.menuVisible) return none;
  var mode = game.current.mode;
  if(mode && mode.phase === 'announce') return mode.decidedTeams.indexOf(name) !== -1 ? { cls: 'chipAnswered', mark: ' ✔' } : none;
  var v = game.validations[name];
  if(v && v.status === 'correct') return { cls: 'chipCorrect', mark: ' ✅' + (v.points > 0 ? ' +' + v.points : '') };
  if(v && v.status === 'wrong') return { cls: 'chipWrong', mark: ' ❌' + (v.points < 0 ? ' ' + v.points : '') };
  var a = game.answers[name], good = game.current.answer;
  // Bonne reponse revelee (QCM sans points automatiques) : on la juge ici.
  if(a && good) return a.value === good.index ? { cls: 'chipCorrect', mark: ' ✅' } : { cls: 'chipWrong', mark: ' ❌' };
  if(a) return { cls: 'chipAnswered', mark: ' ✔' };
  if(game.current.responseType === 'buzzer' && state.round.excludedTeams.indexOf(name) !== -1) return { cls: 'chipWrong', mark: ' ❌' };
  return none;
}

// Compte a rebours visuel : temps imparti pour buzzer sur cette epreuve
// (round.reflectionEndsAt, actif seulement si l'epreuve a un timer configure).
// Le temps de reponse d'une equipe active est lui integre a la notification
// "X a la parole" (voir renderDisplayBanner) plutot qu'ici.
// Rafraichi chaque seconde independamment des broadcasts serveur (voir le
// setInterval plus bas) pour un decompte fluide.
// Temps restant d'un QCM chronometre (null s'il n'y en a pas).
function qcmSecondsLeft(state){
  var game = state.game;
  if(!game || !game.current || !game.epreuveStarted || game.menuVisible || !game.current.answerEndsAt) return null;
  return Math.max(0, Math.ceil((game.current.answerEndsAt - Date.now())/1000));
}
function renderDisplayCountdown(state){
  if(APP_MODE !== 'display') return;
  var $countdown = $('#displayCountdown');
  var $barWrap = $('#displayTopTimerBar');
  var $barFill = $('#displayTopTimerBarFill');
  var totalSeconds = (state.game && state.game.current && state.game.current.timerSeconds) || 0;
  function updateBar(secondsLeft){
    if(!totalSeconds){ $barWrap.prop('hidden', true); return; }
    var pct = Math.max(0, Math.min(100, (secondsLeft / totalSeconds) * 100));
    $barFill.css('width', pct + '%').toggleClass('timerBarUrgent', secondsLeft <= 3);
    $barWrap.prop('hidden', false);
  }
  var mode = state.game && state.game.current && state.game.epreuveStarted && !state.game.menuVisible ? state.game.current.mode : null;
  if(mode && mode.phase === 'announce' && mode.decisionEndsAt){
    var decisionLeft = Math.max(0, Math.ceil((mode.decisionEndsAt - Date.now())/1000));
    $countdown.text(decisionLeft).toggleClass('urgent', decisionLeft <= 3).css('display', 'flex');
    $barWrap.prop('hidden', true);
  } else if(state.round.activeTeam){
    $countdown.hide();
    $barWrap.prop('hidden', true);
  } else if(qcmSecondsLeft(state) !== null){
    var qcmLeft = qcmSecondsLeft(state);
    $countdown.text(qcmLeft).toggleClass('urgent', qcmLeft <= 3).css('display', 'flex');
    updateBar(qcmLeft);
  } else if(state.round.reflectionEndsAt){
    var secondsLeft = Math.max(0, Math.ceil((state.round.reflectionEndsAt - Date.now())/1000));
    $countdown.text(secondsLeft).toggleClass('urgent', secondsLeft <= 3).css('display', 'flex');
    updateBar(secondsLeft);
  } else if(state.round.reflectionRemainingMs != null){
    // En pause (une equipe repond) : on fige l'affichage sur le temps qu'il
    // restait plutot que de le faire disparaitre (il va reprendre, pas s'arreter).
    var frozenSecondsLeft = Math.ceil(state.round.reflectionRemainingMs/1000);
    $countdown.text(frozenSecondsLeft).toggleClass('urgent', frozenSecondsLeft <= 3).css('display', 'flex');
    updateBar(frozenSecondsLeft);
  } else {
    $countdown.hide();
    $barWrap.prop('hidden', true);
  }
}

// Bip synthetise (Web Audio API) : pas de fichier audio a heberger.
let hostAudioCtx = null;
function hostBeep(frequency, durationMs){
  try {
    if(!hostAudioCtx) hostAudioCtx = new (window.AudioContext || window.webkitAudioContext)();
    var oscillator = hostAudioCtx.createOscillator();
    var gain = hostAudioCtx.createGain();
    oscillator.type = 'square';
    oscillator.frequency.value = frequency;
    gain.gain.setValueAtTime(0.2, hostAudioCtx.currentTime);
    gain.gain.exponentialRampToValueAtTime(0.001, hostAudioCtx.currentTime + durationMs/1000);
    oscillator.connect(gain);
    gain.connect(hostAudioCtx.destination);
    oscillator.start();
    oscillator.stop(hostAudioCtx.currentTime + durationMs/1000);
  } catch(e){ /* Web Audio indisponible : on ignore */ }
}

// Ligne de statut principale du buzz ("En attente d'un buzz...", "EquipeA
// repond...", etc.), reutilisee a la fois dans la colonne Buzzer (detail
// complet) et en gros dans l'encadre de la question (voir point 4 : visibilite
// pour l'animateur, qui suit surtout ce dernier pendant l'epreuve).
function buildBuzzStatusLine(state){
  if(state.round.activeTeam){
    var text = state.round.activeTeam + ' répond actuellement...';
    if(state.round.answerDeadlineAt){
      var answerSecondsLeft = Math.max(0, Math.ceil((state.round.answerDeadlineAt - Date.now())/1000));
      text += ' (' + answerSecondsLeft + 's)';
    }
    return text;
  } else if(!state.round.open){
    return 'Aucun buzz en cours. Cliquez sur "Lancer le buzz" pour ouvrir une manche.';
  }
  return 'En attente d\'un buzz...';
}

function renderQuestionBuzzStatus(state){
  var $panel = $('#questionBuzzStatus');
  if(!state.game || !state.game.current || state.game.current.responseType !== 'buzzer' || !state.game.epreuveStarted){
    $panel.prop('hidden', true);
    return;
  }
  var line = buildBuzzStatusLine(state);
  if(!state.round.activeTeam && state.round.reflectionEndsAt){
    var reflectionSecondsLeft = Math.max(0, Math.ceil((state.round.reflectionEndsAt - Date.now())/1000));
    line += ' (⏱ ' + reflectionSecondsLeft + 's avant verrouillage auto)';
  }
  $panel.text(line).prop('hidden', false);
}

// Information independante (jamais sur le display, uniquement pour
// l'animateur) : combien de buzzers restent verrouilles (equipes fautives
// exclues pour cette question) vs deverrouilles (peuvent encore buzzer).
// Volontairement separee de la notification "en attente / a la parole" ci-dessus.
function renderBuzzLockStatus(state){
  var $panel = $('#buzzLockStatus');
  if(!state.game || !state.game.current || state.game.current.responseType !== 'buzzer' || !state.game.epreuveStarted){
    $panel.prop('hidden', true);
    return;
  }
  var lockedCount = (state.round.excludedTeams || []).length;
  var unlockedCount = Math.max(0, state.teams.length - lockedCount);
  var html = '<div>🔒 ' + lockedCount + ' verrouillé' + (lockedCount !== 1 ? 's' : '') + '</div>'
    + '<div>🔓 ' + unlockedCount + ' déverrouillé' + (unlockedCount !== 1 ? 's' : '') + '</div>';
  if(state.round.excludedTeams && state.round.excludedTeams.length){
    html += '<div>(' + state.round.excludedTeams.join(', ') + ')</div>';
  }
  $panel.html(html).prop('hidden', false);
}

// File d'attente des buzz (ordre d'arrivee), affichee au niveau de la gestion
// de l'epreuve (a cote du statut general) et non plus dans la colonne Buzzer :
// c'est l'animateur qui suit la question qui a besoin de voir qui a buzze,
// pas la colonne de configuration/liens du buzzer. Volontairement une simple
// liste ordonnee (pas un podium 1er/2e/3e, qui n'a pas de sens ici : ce n'est
// pas un classement de score) et sans le temps de reponse (non pertinent pour
// l'animateur). Statut par equipe rendu explicite (icone + couleur) pour
// distinguer d'un coup d'oeil qui repond, qui attend son tour et qui a deja rate.
function renderBuzzResults(state){
  var $results = $('#buzzResults');
  // Jamais sur l'ecran d'affichage (projo) : cette file d'attente est un outil
  // de pilotage pour l'animateur, le public n'a pas a la voir. Idem pour
  // #activeTeamPanel, deja gate sur APP_MODE === 'control' plus bas.
  var queueLive = APP_MODE === 'control' && state.game && state.game.current && state.game.current.responseType === 'buzzer' && state.game.epreuveStarted;
  $('#queueEmpty').prop('hidden', !queueLive || state.round.buzzes.length > 0);
  if(APP_MODE !== 'control' || !state.game || !state.game.current || state.game.current.responseType !== 'buzzer' || !state.game.epreuveStarted || !state.round.buzzes.length){
    $results.html('').prop('hidden', true);
    return;
  }
  var $list = $('<div class="buzzQueueList"></div>');
  state.round.buzzes.forEach(function(b, index){
    var isSpeaking = index === state.round.activeIndex;
    var isWrong = state.round.excludedTeams.includes(b.team);
    var statusText = isSpeaking ? '🎤 À la parole' : (isWrong ? '❌ Mauvaise réponse' : '⏳ En attente');
    var $row = $('<div class="buzzQueueRow" data-team="'+b.team+'"></div>');
    if(isSpeaking) $row.addClass('isSpeaking');
    if(isWrong) $row.addClass('isWrong');
    $row.html(
      '<span class="buzzQueueRank">'+(index+1)+'</span>'+
      '<span class="buzzQueueName">'+b.team+'</span>'+
      '<span class="buzzQueueStatus">'+statusText+'</span>'
    );
    $list.append($row);
  });
  $results.html('').append($list).prop('hidden', false);
}

// A partir de 3 equipes/entrees, met en avant un podium (1re-2e-3e) avant de
// lister le reste normalement en dessous ; sinon liste plate classique.
function renderRankedList($list, rows){
  $list.html('');
  if(rows.length >= 3){
    var podium = rows.slice(0, 3);
    var rest = rows.slice(3);
    var $podiumRow = $('<div class="podiumRow"></div>');
    podium.forEach(function(row, i){
      var $block = $('<div class="podiumBlock podium-'+(i+1)+' podiumReveal"></div>');
      // Suspense : reveler la 3e place en premier, puis la 2e, puis la 1re
      // (ordre inverse du classement) plutot que tout d'un coup.
      $block.css('animation-delay', (2 - i) * 0.35 + 's');
      $block.html(
        '<div class="podiumRank">'+(i+1)+'</div>'+
        '<div class="podiumName">'+row.name+'</div>'+
        '<div class="podiumScore">'+row.score+' pts</div>'
      );
      $podiumRow.append($block);
    });
    $list.append($podiumRow);
    rest.forEach(function(row, i){
      $list.append('<div class="displayScoreboardRow">'+(i+4)+'. '+row.name+' <span>'+row.score+' pts'+(row.extra ? ' ('+row.extra+')' : '')+'</span></div>');
    });
  } else {
    rows.forEach(function(row, i){
      $list.append('<div class="displayScoreboardRow">'+(i+1)+'. '+row.name+' <span>'+row.score+' pts'+(row.extra ? ' ('+row.extra+')' : '')+'</span></div>');
    });
  }
}

function renderDisplayScoreboard(state){
  if(APP_MODE !== 'display') return;
  var visible = state.scoreboardVisible;
  if(!visible){
    $('#displayScoreboardOverlay').removeClass('visible');
    return;
  }
  var rows;
  if(visible.type === 'current' && state.scoresHidden){
    $('#displayScoreboardTitle').text('Classement de la partie');
    $('#displayScoreboardList').html('<div class="displayScoreboardRow">🔒 Scores masqués jusqu\'au bilan de l\'épreuve : suspense !</div>');
    $('#displayScoreboardStats').prop('hidden', true);
    $('#displayScoreboardOverlay').addClass('visible');
    return;
  }
  if(visible.type === 'current'){
    $('#displayScoreboardTitle').text('Classement de la partie');
    rows = state.teams.map(function(name){
      return { name: name, score: (state.teamScores && state.teamScores[name]) || 0 };
    });
    rows.sort(function(a,b){ return b.score - a.score; });
  } else if(visible.type === 'recap'){
    // Bilan de fin d'epreuve : gain net de chaque equipe, bonnes reponses, paris, vies.
    $('#displayScoreboardTitle').text(visible.title || 'Bilan de l\'épreuve');
    var $recap = $('#displayScoreboardList').html('');
    (visible.rows || []).forEach(function(row, i){
      var bits = ['✅ ' + row.correct];
      if(row.bet !== null && row.bet !== undefined) bits.push('🎲 ' + (row.bet >= 0 ? '+' : '') + row.bet);
      if(row.eliminated) bits.push('💀');
      else if(row.lives !== null && row.lives !== undefined) bits.push(new Array(Math.min(row.lives, 5) + 1).join('❤'));
      $recap.append('<div class="displayScoreboardRow recapRow' + (i === 0 ? ' recapTop' : '') + '">' + (i === 0 ? '🏆 ' : (i + 1) + '. ') + escapeHtml(row.team_name) +
        ' <span>' + (row.gain >= 0 ? '+' : '') + row.gain + ' pts · ' + bits.join(' ') + '</span></div>');
    });
    $('#displayScoreboardStats').prop('hidden', true);
    $('#displayScoreboardOverlay').addClass('visible');
    return;
  } else if(visible.type === 'closing'){
    // Classement final fige au moment de la cloture (les equipes sont deja
    // videes cote serveur), voir close-game.
    $('#displayScoreboardTitle').text(visible.title || 'Le jeu est terminé');
    rows = (visible.rows || []).map(function(row){ return { name: row.team_name, score: row.score }; });
  } else {
    $('#displayScoreboardTitle').text('Top 10 - toutes parties confondues');
    rows = (visible.rows || []).map(function(row){ return { name: row.team_name, score: row.score, extra: row.game_date }; });
  }
  renderRankedList($('#displayScoreboardList'), rows);
  // Petites stats en plus du classement pur, uniquement au recap final.
  var $stats = $('#displayScoreboardStats');
  if(visible.type === 'closing' && visible.statLines && visible.statLines.length){
    $stats.html(visible.statLines.map(function(line){ return '<div>' + line + '</div>'; }).join('')).prop('hidden', false);
  } else {
    $stats.prop('hidden', true);
  }
  $('#displayScoreboardOverlay').addClass('visible');
}

let displayQrRendered = false;
let displayIdleQrRendered = false;
function renderDisplayQr(state){
  if(APP_MODE !== 'display') return;
  if(state.qrVisible){
    if(!displayQrRendered){
      $('#displayQrCode').html('');
      new QRCode(document.getElementById('displayQrCode'), { text: BUZZ_SERVER_URL, width: 320, height: 320 });
      displayQrRendered = true;
    }
    $('#displayQrOverlay').addClass('visible');
  } else {
    $('#displayQrOverlay').removeClass('visible');
  }
}

// Une equipe creee depuis un telephone joueur doit apparaitre ici comme si
// l'animateur l'avait ajoutee lui-meme (nom + score + son editables ensuite).
// Reconcilie l'etat local (DOM + localStorage) avec le serveur : ajoute les
// equipes creees depuis un telephone, et applique les scores modifies cote
// serveur (validation d'une reponse qcm/direct) pour que ce gestionnaire ne
// les ecrase pas au prochain sync-teams avec une valeur locale perimee.
function reconcilePlayerCreatedTeams(state){
  if(APP_MODE !== 'control') return;
  // Le serveur a vide les equipes (ex. "Cloturer la partie") : la liste locale
  // doit suivre plutot que de laisser trainer des lignes d'une partie terminee.
  if(state.teams.length === 0 && $('.team').length > 0){
    $('.team').each(function(){
      var name = $(this).data('team');
      localStorage.removeItem(name);
      localStorage.removeItem('sound_' + name);
    });
    $('#listOfTeam').html('');
    numberOfTeam = 0;
    localStorage.removeItem('sauvedListOfTeam');
    return;
  }
  var existingNames = getCurrentTeamsWithScores().map(function(t){ return t.name; });
  state.teams.forEach(function(name){
    if(existingNames.indexOf(name) === -1){
      addTeamRowLocally(name, (state.teamScores && state.teamScores[name]) || 0, (state.teamSounds && state.teamSounds[name]) || 'cloche');
    }
  });
  $('.team').each(function(){
    var $row = $(this);
    var name = $row.data('team');
    var serverValue = state.teamScores && state.teamScores[name];
    if(typeof serverValue === 'number' && serverValue !== $row.data('value')){
      $row.data('value', serverValue);
      var $badge = $row.find('.badge').text(serverValue);
      // Petit coup d'oeil visuel quand un score change, plutot qu'un chiffre
      // qui change silencieusement (facile a manquer en plein direct).
      $badge.removeClass('scoreBump');
      void $badge[0].offsetWidth; // force le reflow pour rejouer l'animation meme si elle vient d'etre appliquee
      $badge.addClass('scoreBump');
      localStorage.setItem(name, serverValue);
      if(actualTeamId === name){ actualValue = serverValue; }
    }
  });
}

// Pilotage unique de la lecture audio/video : la seule source de verite est
// state.game.mediaPlaying (modifiee UNIQUEMENT depuis le gestionnaire, jamais
// depuis le display qui n'a aucun controle), combinee a une pause automatique
// tant qu'une equipe repond (state.round.activeTeam), et de la position
// (state.game.mediaSeekSeconds/mediaSeekToken) quand le gestionnaire deplace
// la barre de lecture.
//
// Seul l'ecran qui joue reellement le son (voir isPrimaryMediaScreen) est
// PILOTE programmatiquement (play/pause/positionnement). Sur l'autre ecran
// (typiquement le gestionnaire quand le display est connecte), on se contente
// de couper le son (.muted) : essayer EN PLUS d'y reproduire l'etat de lecture
// (pour que son propre lecteur "suive" visuellement) provoquait des
// evenements play/pause fantomes en cascade avec les ecouteurs ci-dessous
// (observe en test), qui coupaient le vrai son diffuse sans aucune action de
// l'animateur. Consequence acceptee : le lecteur du gestionnaire ne suit pas
// forcement la position reelle quand il n'est pas primaire, mais CHAQUE
// interaction manuelle qu'il y fait (jouer/pause/deplacer la barre) continue
// de piloter reellement ce qui est diffuse (c'est le point demande).
let mediaSuppressCount = 0; // supprime le renvoi d'un ordre recu du serveur qu'on vient d'appliquer nous-memes (evite un echo/boucle infinie)
function suppressMediaEventsBriefly(){
  mediaSuppressCount++;
  setTimeout(function(){
    mediaSuppressCount = Math.max(0, mediaSuppressCount - 1);
    // Un eventuel evenement fantome absorbe pendant la fenetre peut laisser
    // l'element dans un etat local qui ne correspond plus a l'intention reelle :
    // une fois la fenetre fermee, on revalide.
    if(mediaSuppressCount === 0 && lastBuzzState) syncMediaPlayback(lastBuzzState);
  }, 400);
}
// Distinct de mediaSuppressCount : quand l'ecran est primaire (donc pilote
// programmatiquement), un VRAI glisser de la barre de lecture par l'animateur
// peut lui aussi declencher un play/pause fantome en cours de route (meme
// constat que pour .muted) - on ignore ce bruit sans empecher la remontee du
// 'seeked' final, qui est le signal utile de ce geste (voir listeners plus bas).
let mediaSeekGestureSuppressCount = 0;
function suppressSeekGestureNoiseBriefly(){
  mediaSeekGestureSuppressCount++;
  setTimeout(function(){ mediaSeekGestureSuppressCount = Math.max(0, mediaSeekGestureSuppressCount - 1); }, 400);
}
let lastAppliedMediaSeekToken = null;
function syncMediaPlayback(state){
  var game = state.game;
  if(!game || !game.current || !game.epreuveStarted){ destroyEmbed(); return; }
  var audible = isPrimaryMediaScreen(state);
  [document.getElementById('questionAudio'), document.getElementById('questionVideo')].forEach(function(el){
    if(!el || !el.src) return;
    el.muted = !audible;
  });
  // Meme quand cet ecran n'est pas celui qui joue le son (un display est connecte), on garde le
  // lecteur du gestionnaire en lecture COUPEE et synchronisee avec l'etat serveur : sa barre de
  // progression avance, et ses boutons pause / deplacement pilotent le display. Sans cela il restait
  // a l'arret et l'animateur ne pouvait ni mettre en pause ni deplacer la piste depuis le gestionnaire.
  var shouldPlay = !!game.mediaPlaying && !state.round.activeTeam;
  var isNewSeek = lastAppliedMediaSeekToken !== null && game.mediaSeekToken !== lastAppliedMediaSeekToken;
  lastAppliedMediaSeekToken = game.mediaSeekToken;
  [document.getElementById('questionAudio'), document.getElementById('questionVideo')].forEach(function(el){
    if(!el || !el.src) return;
    if(isNewSeek){ suppressMediaEventsBriefly(); el.currentTime = game.mediaSeekSeconds; }
    if(shouldPlay && el.paused){ suppressMediaEventsBriefly(); el.play().catch(function(){}); }
    else if(!shouldPlay && !el.paused){ suppressMediaEventsBriefly(); el.pause(); }
  });
  syncEmbed(game, audible, shouldPlay, isNewSeek);
}

// ---- Lecteur integre YouTube / Spotify (question avec media_url) ----
// Comme pour audio/video, seul l'ecran primaire (display, ou gestionnaire seul) charge le lecteur ;
// il est cache hors ecran (on n'affiche ni la video ni le titre). Il suit mediaPlaying / mediaSeekToken.
var embed = null; // { key, provider, start, ready, player, lastCmd }
var embedScripts = {};
function loadEmbedApi(provider, cb){
  var entry = embedScripts[provider];
  if(entry && entry.api) return cb(entry.api);
  if(entry){ entry.waiting.push(cb); return; }
  entry = embedScripts[provider] = { api: null, waiting: [cb] };
  var done = function(api){ entry.api = api; entry.waiting.splice(0).forEach(function(f){ f(api); }); };
  if(provider === 'youtube'){
    window.onYouTubeIframeAPIReady = function(){ done(window.YT); };
    $('<script>').attr('src', 'https://www.youtube.com/iframe_api').appendTo('head');
  } else {
    window.onSpotifyIframeApiReady = function(api){ done(api); };
    $('<script>').attr('src', 'https://open.spotify.com/embed/iframe-api/v1').attr('async', true).appendTo('head');
  }
}
function parseEmbedUrl(url){
  var m = String(url || '').match(/[?&]v=([\w-]{11})/);
  if(m) return { provider: 'youtube', id: m[1] };
  m = String(url || '').match(/open\.spotify\.com\/track\/(\w+)/);
  return m ? { provider: 'spotify', id: m[1] } : null;
}
function destroyEmbed(){
  if(!embed) return;
  var e = embed;
  embed = null;
  try { if(e.provider === 'youtube' && e.player && e.player.destroy) e.player.destroy(); else if(e.player && e.player.destroy) e.player.destroy(); } catch(err){}
  $('#questionEmbedHost').removeClass('isVideo vidCover').html('<div id="questionEmbedPlayer"></div>');
}
// Le serveur attend que la piste joue pour devoiler la question (ou lancer le decompte du buzzer).
function awaitsMedia(st){
  return !!((st.round && st.round.awaitingMediaStart) || (st.game && st.game.current && st.game.current.awaitingMedia));
}
function embedReportPlaying(){
  var st = lastBuzzState;
  if(!buzzSocket || !st || !awaitsMedia(st) || !isPrimaryMediaScreen(st)) return;
  buzzSocket.emit('media-started');
}
function embedMarkReady(e){
  if(embed !== e) return;
  e.ready = true;
  if(lastBuzzState) syncMediaPlayback(lastBuzzState);
}
// Message clair pour l'animateur quand le lecteur YouTube refuse la video (codes de l'API IFrame).
function embedErrorToast(code){
  code = String(code);
  var why = { '2': 'lien invalide', '5': 'erreur du lecteur', '100': 'vidéo introuvable, privée ou supprimée', '101': 'l\'intégration est interdite par son propriétaire', '150': 'l\'intégration est interdite par son propriétaire' }[code] || 'lecture refusée';
  showToast('La musique de cette question ne démarre pas : ' + why + '. Changez le lien dans l\'Atelier (éditeur de question › lien YouTube).', 'error');
}
function setupEmbed(q){
  var key = q.id + '|' + q.media_url + '|' + (q.media_start || 0) + '|' + (q.media_show ? 1 : 0);
  if(embed && embed.key === key) return;
  destroyEmbed();
  var info = parseEmbedUrl(q.media_url);
  if(!info) return;
  $('#questionEmbedHost').toggleClass('isVideo', !!q.media_show && info.provider === 'youtube').addClass('vidCover');
  var e = embed = { key: key, provider: info.provider, start: q.media_start || 0, ready: false, player: null, lastCmd: null };
  // Repli : un lecteur qui ne devient jamais pret (reseau, blocage) est signale comme en erreur apres 12 s.
  setTimeout(function(){ if(embed === e && !e.ready && buzzSocket && APP_MODE !== 'control') buzzSocket.emit('embed-error', 'timeout'); }, 12000);
  loadEmbedApi(info.provider, function(api){
    if(embed !== e) return;
    if(info.provider === 'youtube'){
      // Iframe creee ici avec une politique de referent explicite : YouTube refuse l'integration (erreur 153,
      // « erreur de configuration du lecteur ») quand la page n'envoie aucun referent (Referrer-Policy: no-referrer).
      var ifr = document.createElement('iframe');
      ifr.id = 'questionEmbedPlayer'; ifr.width = q.media_show ? '100%' : 200; ifr.height = q.media_show ? '100%' : 200;
      ifr.setAttribute('referrerpolicy', 'strict-origin-when-cross-origin');
      ifr.setAttribute('allow', 'autoplay; encrypted-media');
      ifr.src = 'https://www.youtube.com/embed/' + encodeURIComponent(info.id) + '?enablejsapi=1&controls=0&playsinline=1&rel=0&start=' + e.start + '&origin=' + encodeURIComponent(location.origin);
      var old = document.getElementById('questionEmbedPlayer'); if(old && old.parentNode) old.parentNode.replaceChild(ifr, old);
      e.player = new api.Player('questionEmbedPlayer', {
        events: {
          onReady: function(){ embedMarkReady(e); },
          onStateChange: function(ev){
            if(embed !== e) return;
            if(ev.data !== 3) $('#questionEmbedHost').toggleClass('vidCover', ev.data !== 1); // 3 = mise en memoire tampon
            if(ev.data === 1) embedReportPlaying();
          },
          onError: function(ev){ if(buzzSocket && APP_MODE !== 'control') buzzSocket.emit('embed-error', ev && ev.data); if(APP_MODE === 'control') embedErrorToast(ev && ev.data); }
        }
      });
    } else {
      api.createController(document.getElementById('questionEmbedPlayer'), { uri: 'spotify:track:' + info.id, width: 200, height: 152 }, function(ctrl){
        if(embed !== e){ try { ctrl.destroy(); } catch(err){} return; }
        e.player = ctrl;
        ctrl.addListener('ready', function(){ embedMarkReady(e); });
        ctrl.addListener('playback_update', function(ev){
          if(embed === e && ev.data && !ev.data.isPaused && !ev.data.isBuffering && ev.data.position > 0) embedReportPlaying();
        });
      });
    }
  });
}
function syncEmbed(game, audible, shouldPlay, isNewSeek){
  var q = game.current && game.current.question;
  if(!q || !q.media_url || !audible){ destroyEmbed(); return; }
  setupEmbed(q);
  var e = embed;
  if(!e || !e.ready || !e.player) return;
  try {
    if(isNewSeek){
      var t = e.start + (game.mediaSeekSeconds || 0);
      if(e.provider === 'youtube') e.player.seekTo(t, true); else e.player.seek(t);
    }
    var cmd = shouldPlay ? 'play' : 'pause';
    if(cmd === e.lastCmd && !isNewSeek) return;
    var prev = e.lastCmd;
    e.lastCmd = cmd;
    if(e.provider === 'youtube') { if(shouldPlay) e.player.playVideo(); else e.player.pauseVideo(); }
    else { if(!shouldPlay) e.player.pause(); else if(prev === 'pause') e.player.resume(); else e.player.play(); }
  } catch(err){ e.lastCmd = null; }
}

// Bouton lecture/pause du gestionnaire pour une question a lecteur integre (pas de barre native).
$('#questionEmbedToggle').on('click', function(){
  if(!buzzSocket || !lastBuzzState || !lastBuzzState.game) return;
  buzzSocket.emit('set-media-playing', !lastBuzzState.game.mediaPlaying);
});
function renderEmbedBar(state, q){
  var $bar = $('#questionEmbedBar');
  var info = q && q.media_url ? parseEmbedUrl(q.media_url) : null;
  if(!info || APP_MODE !== 'control'){ $bar.prop('hidden', true); return; }
  $bar.prop('hidden', false);
  $('#questionEmbedLabel').text('🎵 ' + (info.provider === 'youtube' ? 'YouTube' : 'Spotify') + (state.displayConnected ? ' — lu sur le display' : ''));
  $('#questionEmbedToggle').text(state.game.mediaPlaying ? '⏸ Pause' : '▶ Lecture');
}

// Le premier clic sur cet overlay fournit le "geste utilisateur" qu'exigent
// les navigateurs avant d'autoriser une lecture automatique avec du son ;
// sans lui, tous les appels a .play() de syncMediaPlayback echouent en silence.
// Plein ecran du projecteur (display uniquement) : le clic de l'overlay de deverrouillage du son
// l'active aussi ; ensuite touche F ou double-clic pour basculer (Echap pour sortir).
function displayToggleFullscreen(){
  if(!fsSupported()) return;
  if(fsActive()){
    var exit = document.exitFullscreen || document.webkitExitFullscreen;
    if(exit){ try { Promise.resolve(exit.call(document)).catch(function(){}); } catch(e){} }
  } else {
    fsEnter();
  }
}
if(APP_MODE === 'display'){
  $(document).on('keydown', function(e){
    if((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey && !e.altKey) displayToggleFullscreen();
  });
  $(document).on('dblclick', displayToggleFullscreen);
}

$( "#displayAudioUnlockOverlay" ).on( "click", function(){
  $(this).prop('hidden', true);
  if(APP_MODE === 'display' && !fsActive()) fsEnter();
  if(embed) embed.lastCmd = null;
  if(lastBuzzState) syncMediaPlayback(lastBuzzState);
});

// L'ecran qui joue le son signale au serveur que la piste joue REELLEMENT : le decompte pour buzzer
// (voir awaitingMediaStart cote serveur) demarre alors, aligne sur la musique et non sur l'ouverture
// de la question.
$('#questionAudio, #questionVideo').on('playing', function(){
  if(!buzzSocket || !lastBuzzState || !awaitsMedia(lastBuzzState)) return;
  if(!isPrimaryMediaScreen(lastBuzzState)) return;
  buzzSocket.emit('media-started');
});

// Cote gestionnaire uniquement : les controles natifs restent la facon de
// demarrer/mettre en pause la piste ET de se positionner dedans (barre de
// lecture), mais l'action doit se propager a tous les ecrans (notamment le
// display, qui n'a pas de controle propre) via le serveur.
if(APP_MODE === 'control'){
  $('#questionAudio, #questionVideo')
  // Deplacer la barre de lecture (glisser-deposer natif) peut lui aussi
  // provoquer un play/pause fantome en cours de route (meme constat que pour
  // le changement de .muted) : 'seeking' se declenche des le debut du
  // deplacement, qu'il soit fait par l'animateur ou programmatique - on
  // ignore juste le bruit play/pause qui peut suivre, sans toucher au
  // 'seeked' final (voir mediaSeekGestureSuppressCount plus haut).
  .on('seeking', function(){
    suppressSeekGestureNoiseBriefly();
  }).on('play', function(){
    if(mediaSuppressCount > 0 || mediaSeekGestureSuppressCount > 0 || !buzzSocket) return;
    buzzSocket.emit('set-media-playing', true);
    // Constate en test : demarrer la lecture d'un element COUPE (cas normal du
    // lecteur du gestionnaire quand il n'est pas l'ecran primaire) declenche
    // presque instantanement un 'pause' fantome de la part du navigateur, sans
    // aucune action de l'animateur - on l'absorbe pour ne pas re-couper aussitot
    // la vraie diffusion (voir isPrimaryMediaScreen/syncMediaPlayback plus haut).
    suppressMediaEventsBriefly();
  }).on('pause', function(){
    // Pause imposee par le navigateur pendant le son d'un effet : ce n'est pas un ordre de l'animateur.
    if(mediaSuppressCount > 0 || mediaSeekGestureSuppressCount > 0 || fxSoundUntil > Date.now() || !buzzSocket) return;
    buzzSocket.emit('set-media-playing', false);
  }).on('seeked', function(){
    if(mediaSuppressCount > 0 || !buzzSocket) return;
    buzzSocket.emit('set-media-position', this.currentTime);
  });
}

// Banniere de resultat (succes/erreur) sur le display apres validation d'un
// buzz : detectee via l'horodatage du dernier resultat (round.lastResult.ts)
// pour ne se declencher qu'une fois par annonce, meme si l'etat est rediffuse
// plusieurs fois pendant l'affichage (auto-masquee apres quelques secondes).
let lastShownResultTs = null;
let resultBannerTimer = null;
function renderDisplayResultBanner(state){
  if(APP_MODE !== 'display') return;
  var result = state.round.lastResult;
  if(!result || result.ts === lastShownResultTs) return;
  lastShownResultTs = result.ts;
  var $banner = $('#displayResultBanner');
  var text = result.timeout
    ? '⏰ Trop tard !'
    : (result.correct
      ? '✅ Bonne réponse ' + result.team + (typeof result.points === 'number' ? ' ! +' + result.points + ' points' : ' !')
      : '❌ Mauvaise réponse ' + result.team + (result.penalty ? ' · −' + result.penalty + ' points' : ''));
  $banner.text(text).removeClass('success error').addClass(result.correct ? 'success' : 'error').addClass('visible');
  if(resultBannerTimer) clearTimeout(resultBannerTimer);
  resultBannerTimer = setTimeout(function(){ $banner.removeClass('visible'); }, 2500);
}

// Message libre pousse par l'animateur (voir showDisplayMessageButton) : affiche
// en overlay plein ecran sur le display uniquement (le gestionnaire garde sa
// propre vue pour continuer a piloter le jeu pendant que le message est visible).
let lastShownDisplayMessage = undefined;
function renderDisplayMessage(state){
  if(APP_MODE !== 'display') return;
  var msg = state.displayMessage;
  var $overlay = $('#displayMessageOverlay');
  if(!msg){
    $overlay.removeClass('visible');
    $('#displayMessageVideo')[0].pause();
    lastShownDisplayMessage = null;
    return;
  }
  $('#displayMessageText').text(msg.text || '');
  var $img = $('#displayMessageImage');
  if(msg.imageUrl){ $img.attr('src', msg.imageUrl).prop('hidden', false); } else { $img.prop('hidden', true); }
  var $video = $('#displayMessageVideo');
  if(msg.videoUrl){
    if($video.attr('src') !== msg.videoUrl){ $video.attr('src', msg.videoUrl); }
    $video.prop('hidden', false);
    if(msg !== lastShownDisplayMessage) $video[0].play().catch(function(){});
  } else {
    $video.prop('hidden', true);
  }
  $overlay.addClass('visible');
  lastShownDisplayMessage = msg;
}

function renderDisplayMessageCountdown(state){
  if(APP_MODE !== 'display') return;
  var msg = state.displayMessage;
  var $countdown = $('#displayMessageCountdown');
  if(msg && msg.countdownEndsAt){
    var secondsLeft = Math.max(0, Math.ceil((msg.countdownEndsAt - Date.now())/1000));
    $countdown.text(secondsLeft).toggleClass('urgent', secondsLeft <= 3).css('display', 'flex');
  } else {
    $countdown.hide();
  }
}

let lastBuzzState = null;

// Indicateur rapide de connexion (display branche ? des telephones sont-ils
// bien connectes ?), visible en permanence pres de la liste des equipes -
// utile pour reperer un souci reseau avant que ca devienne visible du public.
// Checklist de pre-lancement : affichee tant qu'aucun scenario n'est charge,
// pour reperer un souci (display pas branche, personne connecte, son jamais
// teste) avant de cliquer "Lancer" plutot que de le decouvrir une fois les
// joueurs deja en train d'attendre.
let soundTestedThisSession = false;
function renderPreflightChecklist(state){
  if(APP_MODE !== 'control') return;
  var $list = $('#preflightChecklist');
  var items = [
    { ok: !!state.displayConnected, okLabel: '✅ Display connecté', warnLabel: '⚠️ Display non connecté' },
    { ok: state.teams.length > 0, okLabel: '✅ ' + state.teams.length + ' équipe(s) rejointe(s)', warnLabel: '⚠️ Aucune équipe n\'a encore rejoint' },
    { ok: soundTestedThisSession, okLabel: '✅ Son de buzz testé', warnLabel: '⚠️ Pensez à tester le son (Réglages du buzzer)' }
  ];
  $list.html(items.map(function(item){
    return '<li class="' + (item.ok ? 'preflightOk' : 'preflightWarn') + '"><span class="preflightIcon"></span>' + (item.ok ? item.okLabel : item.warnLabel) + '</li>';
  }).join(''));
}

function renderConnectionStatus(state){
  if(APP_MODE !== 'control') return;
  var displayOk = !!state.displayConnected;
  var phoneCount = state.phoneClientCount || 0;
  $('#displayConnectionStatus').html(
    '<span class="connectionBadge ' + (displayOk ? 'connectionOk' : 'connectionKo') + '">' +
    (displayOk ? '🖥️ Display connecté' : '🖥️ Display non connecté') + '</span>'
  );
  $('#phoneConnectionStatus').html(
    '<span class="connectionBadge ' + (phoneCount > 0 ? 'connectionOk' : '') + '">📱 ' + phoneCount + ' téléphone' + (phoneCount !== 1 ? 's' : '') + ' connecté' + (phoneCount !== 1 ? 's' : '') + '</span>'
  );
}

// ---- Coque de l'ecran gestionnaire (barre laterale, fil d'Ariane, minuteur) ----
// Tout ceci est reserve a APP_MODE === 'control' : sur le display ces elements
// sont masques par le CSS et jamais alimentes.
function ic(name){ return '<svg class="i"><use href="#i-' + name + '"/></svg>'; }

function escapeHtml(text){
  return String(text == null ? '' : text).replace(/[&<>"']/g, function(c){
    return { '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' }[c];
  });
}

// Pastilles « modalité + mode de jeu » de la question en cours (barre du haut du gestionnaire).
function renderModeBadges(state){
  var game = state.game, cur = game && game.current;
  var $b = $('#crumbBadges');
  if(!cur || game.menuVisible){ $b.prop('hidden', true).html(''); return; }
  var s = cur.mode && cur.mode.settings;
  var modeTxt = s ? (modeSummary(s) || 'Classique') : 'Classique';
  var manual = !(cur.mode && cur.mode.auto);
  $b.html('<span class="crumbBadge" title="Modalité de réponse">' + escapeHtml(RESPONSE_LABELS[cur.responseType] || cur.responseType) + '</span>' +
    '<span class="crumbBadge crumbMode" title="Mode de jeu">🎮 ' + escapeHtml(modeTxt) + '</span>' +
    '<span class="crumbBadge" title="' + (manual ? 'Les points sont attribués à la main' : 'Les points sont calculés par le serveur') + '">' + (manual ? '✋ points manuels' : '⚙ points auto') + '</span>').prop('hidden', false);
}

// Zone « Buzzer en direct » : inutile (grisée, inactive) quand la question se joue sur les telephones (QCM / reponse directe).
function renderBuzzerAvailability(state){
  var game = state.game, cur = game && game.current;
  var off = !!(cur && !game.menuVisible && game.hasScenario && cur.responseType !== 'buzzer');
  var $p = $('.buzzerCollect');
  $p.toggleClass('buzzOff', off);
  $p.find('button, input').prop('disabled', off);
  $p.attr('aria-disabled', off ? 'true' : null);
  $('#buzzerOffNote').prop('hidden', !off).text(off ? (cur.responseType === 'qcm' ? 'QCM : le buzzer n\'est pas utilisé' : 'Réponse directe : pas de buzzer') : '');
}

function renderCrumb(state){
  if(APP_MODE !== 'control') return;
  var game = state.game;
  var title = 'Aucune épreuve en cours';
  var sub = (game && game.hasScenario) ? 'Choisissez une épreuve dans la barre latérale' : 'Choisissez un scénario puis une épreuve';
  if(game && game.hasScenario && game.current && !game.menuVisible){
    title = game.current.epreuveName;
    sub = 'Question ' + (game.current.questionIndex + 1) + '/' + game.current.totalQuestionsInEpreuve +
      ' · épreuve ' + game.current.stepNumber + '/' + game.current.totalEpreuves +
      (game.epreuveStarted ? '' : ' · pas encore lancée');
  }
  $('#crumbT').text(title);
  $('#crumbS').text(sub);
  renderModeBadges(state);
  renderBuzzerAvailability(state);
  $('#sidebarScenarioName').attr('title', (game && game.scenarioDescription) || '');
  $('#sidebarScenarioName').text((game && game.scenarioName) || (game && game.hasScenario ? 'Scénario en cours' : 'Aucun scénario lancé'));
}

// Liste des epreuves du scenario dans la barre laterale (remplace l'ancien
// panneau "Epreuves du scenario" du centre). Reutilise .menuEpreuveRow pour le
// clic (voir le gestionnaire delegue plus bas). Reconstruite uniquement quand
// son contenu change, pour ne pas perdre le focus clavier a chaque broadcast.
var lastSidebarEpreuvesKey = '';
function renderSidebarEpreuves(state){
  if(APP_MODE !== 'control') return;
  var game = state.game;
  var $list = $('#sidebarEpreuves');
  var hasScenario = !!(game && game.hasScenario);
  var epreuves = hasScenario ? (game.epreuves || []) : [];
  var playedIds = hasScenario ? (game.playedEpreuveIds || []) : [];
  var skippedIds = hasScenario ? (game.skippedEpreuveIds || []) : [];
  var currentIndex = (hasScenario && game.current && !game.menuVisible) ? game.current.epreuveIndex : -1;
  $('#controlMenuHint').prop('hidden', !(hasScenario && (game.menuVisible || !game.current)));
  var key = JSON.stringify([epreuves.map(function(e){ return [e.id, e.name, e.defaultPoints, e.category, e.description, e.voteGroup, e.tags]; }), playedIds, skippedIds, currentIndex]);
  if(key === lastSidebarEpreuvesKey) return;
  lastSidebarEpreuvesKey = key;
  if(!epreuves.length){
    $list.html('<div class="sbl" style="padding-top:0">' + (hasScenario ? 'Aucune épreuve dans ce scénario.' : 'Lancez un scénario pour voir ses épreuves.') + '</div>');
    return;
  }
  var html = '', step = 0;
  epreuves.forEach(function(ep, i){
    var isPlayed = playedIds.indexOf(ep.id) !== -1;
    var isCurrent = i === currentIndex;
    var grouped = !!ep.voteGroup;
    var first = !grouped || !i || epreuves[i - 1].voteGroup !== ep.voteGroup;
    if(first) step++;
    if(grouped && first) html += '<div class="epGroup"><span>' + step + ' · 🗳 Étape de vote</span><button type="button" data-step-vote="' + ep.voteGroup + '">Faire voter</button></div>';
    var isSkipped = skippedIds.indexOf(ep.id) !== -1;
    html += '<button type="button" class="ep menuEpreuveRow' + (isPlayed ? ' playedEpreuve' : '') + (grouped ? ' epOption' : '') + (isSkipped ? ' epSkipped' : '') + '" data-epreuve-id="' + escapeHtml(ep.id) + '"' +
      (isCurrent ? ' aria-current="true"' : '') + ' title="' + escapeHtml(ep.description ? ep.description + ' — cliquer pour lancer' : 'Lancer cette épreuve') + '">' +
      '<span class="epn">' + (isPlayed ? ic('check') : (grouped ? '•' : step)) + '</span>' +
      '<span class="epname">' + escapeHtml(ep.name) + (grouped ? '<small>' + escapeHtml((ep.tags || []).join(' · ')) + '</small>' : '') + '</span>' +
      '<span class="pts">' + (ep.defaultPoints != null ? ep.defaultPoints + ' pts' : '') + '</span>' +
      '</button>';
  });
  $list.html(html);
}

$(document).on('click', '[data-step-vote]', function(){
  if(APP_MODE === 'control' && buzzSocket) buzzSocket.emit('start-step-vote', { group: Number($(this).attr('data-step-vote')) }, voteStartError);
});

// Anneau de temps du buzzer en direct : reflexion (avant verrouillage auto) ou
// temps de reponse de l'equipe a la parole. Ne reconstruit aucun bouton :
// uniquement des textes/attributs, car appele toutes les 250 ms.
var RING_LENGTH = 276.46;
function renderControlTimer(state){
  if(APP_MODE !== 'control') return;
  var game = state.game;
  var round = state.round || {};
  var $pr = $('#ctlRingPr');
  var num = '–', label = 'Aucune question en cours', fraction = 0, low = false;
  var buzzerLive = game && game.current && game.current.responseType === 'buzzer' && game.epreuveStarted;
  if(buzzerLive){
    var totalReflection = game.current.timerSeconds || 0;
    if(round.activeTeam){
      var maxAnswer = (buzzConfig && buzzConfig.maxAnswerSeconds) || 0;
      if(round.answerDeadlineAt && maxAnswer > 0){
        var left = Math.max(0, (round.answerDeadlineAt - Date.now()) / 1000);
        num = Math.ceil(left) + ' s';
        fraction = Math.min(1, left / maxAnswer);
        low = left <= 3;
        label = round.activeTeam + ' répond';
      } else {
        num = '●';
        label = round.activeTeam + ' répond';
        fraction = 1;
      }
    } else if(round.reflectionEndsAt && totalReflection > 0){
      var reflLeft = Math.max(0, (round.reflectionEndsAt - Date.now()) / 1000);
      num = Math.ceil(reflLeft) + ' s';
      fraction = Math.min(1, reflLeft / totalReflection);
      low = reflLeft <= 3;
      label = 'avant verrouillage auto';
    } else if(round.reflectionRemainingMs != null && totalReflection > 0){
      var frozen = round.reflectionRemainingMs / 1000;
      num = Math.ceil(frozen) + ' s';
      fraction = Math.min(1, frozen / totalReflection);
      label = round.awaitingMediaStart ? 'démarre avec la piste' : 'temps de réflexion en pause';
    } else if(round.open){
      num = '●';
      label = 'En attente d\'un buzz';
    } else {
      num = '–';
      label = 'Buzz fermé — lancez le buzz';
    }
  } else if(qcmSecondsLeft(state) !== null){
    var left2 = qcmSecondsLeft(state);
    num = left2 + ' s';
    fraction = game.current.timerSeconds ? Math.min(1, left2 / game.current.timerSeconds) : 0;
    low = left2 <= 3;
    label = 'temps pour répondre';
  } else if(game && game.current){
    label = 'Cette question ne se joue pas au buzzer';
  }
  $pr.attr('stroke-dashoffset', (RING_LENGTH * (1 - fraction)).toFixed(2)).toggleClass('low', low);
  $('#ctlRingNum').text(num);
  $('#ctlRingLbl').text(label);
  var $timer = $('#activeTeamTimer');
  if(round.activeTeam && round.answerDeadlineAt){
    $timer.text('Temps restant : ' + Math.max(0, Math.ceil((round.answerDeadlineAt - Date.now()) / 1000)) + ' s').prop('hidden', false);
  } else {
    $timer.prop('hidden', true);
  }
}

function syncBuzzModeSeg(){
  $('.seg [data-bmode]').each(function(){
    $(this).attr('aria-pressed', String($(this).data('bmode') === buzzConfig.buzzMode));
  });
}

$(document).on('click', '.seg [data-bmode]', function(){
  if(APP_MODE !== 'control') return;
  var mode = $(this).data('bmode');
  $('input[name=buzzModeRadio][value=' + mode + ']').prop('checked', true);
  buzzConfig.buzzMode = mode;
  syncBuzzModeSeg();
  $('#saveBuzzConfigButton').trigger('click');
});

// ---- Vote facultatif de l'epreuve suivante ----
// Le serveur est seul maitre (state.vote, voir publicVote). Ici : panneau de suivi
// pour le gestionnaire, fenetre de lancement, et overlay plein ecran du display.
function voteEpreuveInfo(state, id){
  var list = (state.game && state.game.epreuves) || [];
  for(var i = 0; i < list.length; i++){ if(list[i].id === id) return list[i]; }
  return { id: id, name: '?', category: null };
}

function voteSecondsLeft(vote){
  return vote && vote.endsAt ? Math.max(0, Math.ceil((vote.endsAt - Date.now()) / 1000)) : null;
}

function voteTagsHtml(ep){
  return (ep.tags || []).map(function(t){ return ' <span class="voteTag">' + escapeHtml(t) + '</span>'; }).join('');
}
$('#stepVoteButton').on('click', function(){
  if(!buzzSocket || !lastBuzzState) return;
  buzzSocket.emit('start-step-vote', { group: lastBuzzState.game.pendingVoteGroup }, voteStartError);
});
function voteStartError(r){ if(r && !r.ok) showToast(r.error || 'Impossible de lancer le vote.', 'error'); }

var lastVoteControlKey = '';
function renderVoteControl(state){
  if(APP_MODE !== 'control') return;
  var vote = state.vote;
  var game = state.game;
  var hasScenario = !!(game && game.hasScenario);
  $('#openVoteSetupButton').prop('hidden', !(hasScenario && game.menuVisible && !vote));
  $('#stepVoteButton').prop('hidden', !(hasScenario && game.menuVisible && !vote && !game.auto && game.pendingVoteGroup != null));
  var $panel = $('#votePanel');
  if(!vote){
    $panel.prop('hidden', true);
    lastVoteControlKey = '';
    return;
  }
  $panel.prop('hidden', false);
  $('#controlMenuHint').prop('hidden', true);
  var key = JSON.stringify([vote.status, vote.options, vote.tally, vote.votedTeams, vote.totalTeams, vote.winnerId, vote.drawn, vote.noVotes, vote.autoLaunch, vote.needsHost, vote.voters]);
  if(key !== lastVoteControlKey){
    lastVoteControlKey = key;
    var isOpen = vote.status === 'open';
    var totalVotes = 0;
    (vote.options || []).forEach(function(id){ totalVotes += (vote.tally && vote.tally[id]) || 0; });
    $('#voteTitle').text(isOpen ? 'Vote en cours : épreuve suivante' : 'Vote terminé');
    var progress = vote.votedTeams.length + ' / ' + vote.totalTeams + ' équipe' + (vote.totalTeams !== 1 ? 's' : '') + ' ont voté' +
      (isOpen && !vote.live ? ' · scores visibles par vous seul jusqu\'au résultat' : '') +
      (vote.voters ? ' · réservé à ' + vote.voters.join(', ') : '');
    if(!isOpen && vote.needsHost) progress = (vote.noVotes ? 'Personne n\'a voté' : 'Égalité') + ' : à vous de trancher (« Choisir »).';
    else if(!isOpen && vote.noVotes) progress = 'Personne n\'a voté : épreuve tirée au sort.';
    else if(!isOpen && vote.drawn) progress = 'Égalité : épreuve tirée au sort parmi les ex æquo.';
    $('#voteProgress').text(progress);
    var optionsHtml = '';
    vote.options.forEach(function(id){
      var ep = voteEpreuveInfo(state, id);
      var count = (vote.tally && vote.tally[id]) || 0;
      var pct = totalVotes ? Math.round(count / totalVotes * 100) : 0;
      var voters = Object.keys(vote.votes || {}).filter(function(team){ return vote.votes[team] === id; });
      var isWinner = !isOpen && vote.winnerId === id;
      optionsHtml += '<div class="voteOpt' + (isWinner ? ' isWinner' : '') + '">' +
        '<div class="voteOptHead"><span class="voteOptName" title="' + escapeHtml(ep.description || '') + '">' + categoryIcon(ep.category) + ' ' + escapeHtml(ep.name) + voteTagsHtml(ep) + '</span>' +
        '<span class="voteOptCount">' + count + '</span>' +
        (!isOpen && !isWinner ? '<button type="button" class="reveal" data-vote-pick="' + escapeHtml(id) + '">Choisir</button>' : '') +
        (isWinner ? '<span class="voteOptCrown">' + ic('check') + 'Gagnante</span>' : '') + '</div>' +
        '<div class="voteBar"><i style="width:' + pct + '%"></i></div>' +
        (voters.length ? '<div class="voteVoters">' + voters.map(escapeHtml).join(', ') + '</div>' : '') +
        '</div>';
    });
    $('#voteOptions').html(optionsHtml);
    var winner = vote.winnerId != null ? voteEpreuveInfo(state, vote.winnerId) : null;
    $('#voteActions').html(isOpen
      ? '<button type="button" id="endVoteButton" class="btn btn-primary btn-sm">Clôturer le vote</button>' +
        '<button type="button" id="cancelVoteButton" class="btn btn-outline-secondary btn-sm">Annuler le vote</button>'
      : (vote.winnerId != null ? '<button type="button" id="launchVoteWinnerButton" class="btn btn-success btn-sm" data-epreuve-id="' + escapeHtml(vote.winnerId) + '">▶ Choisir « ' + escapeHtml(winner ? winner.name : '?') + ' »</button>' : '') +
        '<button type="button" id="cancelVoteButton" class="btn btn-outline-secondary btn-sm">Annuler</button>');
  }
  renderVoteCountdown(state);
}

// Texte du compte a rebours : appele a chaque broadcast ET toutes les 250 ms
// (aucun bouton reconstruit ici, seulement du texte).
function renderVoteCountdown(state){
  var vote = state.vote;
  var text = '';
  if(vote){
    if(vote.status === 'open'){
      var left = voteSecondsLeft(vote);
      text = left === null ? 'Clôture manuelle' : '⏱ ' + left + ' s';
    } else if(vote.launchAt){
      text = 'Lancement dans ' + Math.max(0, Math.ceil((vote.launchAt - Date.now()) / 1000)) + ' s';
    }
  }
  if(APP_MODE === 'control') $('#voteCountdown').text(text);
}

$(document).on('click', '#endVoteButton', function(){ if(buzzSocket) buzzSocket.emit('end-vote'); });
$(document).on('click', '#cancelVoteButton', function(){ if(buzzSocket) buzzSocket.emit('cancel-vote'); });
$(document).on('click', '#launchVoteWinnerButton', function(){
  // Meme chemin que le clic sur une epreuve de la barre laterale (le serveur efface le vote).
  if(buzzSocket) buzzSocket.emit('launch-epreuve', $(this).data('epreuve-id'));
});
$(document).on('click', '[data-vote-pick]', function(){
  if(buzzSocket) buzzSocket.emit('set-vote-winner', $(this).data('vote-pick'));
});

function openVoteSetup(){
  if(APP_MODE !== 'control' || !lastBuzzState || !lastBuzzState.game) return;
  var game = lastBuzzState.game;
  var settings = game.voteSettings || {};
  var played = game.playedEpreuveIds || [];
  var skipped = game.skippedEpreuveIds || [];
  var html = '';
  (game.epreuves || []).forEach(function(ep){
    var isPlayed = played.indexOf(ep.id) !== -1;
    // Par defaut : ni les epreuves jouees ou ecartees, ni les options preparees pour une etape de vote.
    var checked = !isPlayed && skipped.indexOf(ep.id) === -1 && !ep.voteGroup;
    html += '<label class="voteSetupRow"><input type="checkbox" class="form-check-input" value="' + escapeHtml(ep.id) + '"' + (checked ? ' checked' : '') + '> ' +
      categoryIcon(ep.category) + ' ' + escapeHtml(ep.name) + voteTagsHtml(ep) + (isPlayed ? ' <span class="text-muted">(déjà jouée)</span>' : '') +
      (ep.description ? '<small class="voteSetupDesc d-block text-muted">' + escapeHtml(ep.description) + '</small>' : '') + '</label>';
  });
  $('#voteSetupEpreuves').html(html);
  $('#voteSetupCount').val(String(settings.count || 0));
  $('#voteSetupDuration').val(typeof settings.duration === 'number' ? settings.duration : 30);
  $('#voteSetupLive').prop('checked', !!settings.live);
  $('#voteSetupAutoLaunch').prop('checked', !!settings.autoLaunch);
  $('#voteSetupLastOnly').prop('checked', !!settings.lastOnly);
  $('#voteSetupError').prop('hidden', true);
  $('#voteSetupModal').modal('show');
}
$('#openVoteSetupButton, #openVoteSetupHintButton').on('click', openVoteSetup);

$('#startVoteButton').on('click', function(){
  if(!buzzSocket) return;
  var ids = $('#voteSetupEpreuves input:checked').map(function(){ return $(this).val(); }).get();
  // Les ids du serveur sont numeriques : on repasse en nombre pour qu'ils correspondent.
  var numericIds = ids.map(function(v){ return isNaN(Number(v)) ? v : Number(v); });
  buzzSocket.emit('start-vote', {
    epreuveIds: numericIds,
    count: parseInt($('#voteSetupCount').val(), 10) || 0,
    duration: Math.max(0, parseInt($('#voteSetupDuration').val(), 10) || 0),
    live: $('#voteSetupLive').is(':checked'),
    autoLaunch: $('#voteSetupAutoLaunch').is(':checked'),
    lastOnly: $('#voteSetupLastOnly').is(':checked')
  }, function(result){
    if(result && result.ok){ $('#voteSetupModal').modal('hide'); }
    else { $('#voteSetupError').text((result && result.error) || 'Impossible de lancer le vote.').prop('hidden', false); }
  });
});

// Overlay plein ecran du display : cartes d'epreuves, barres de votes (si
// visibles), compte a rebours, puis la gagnante. En cas d'egalite, courte
// animation de "tirage" cote client (le gagnant est deja fixe par le serveur).
var lastDisplayVoteKey = '';
var displayVoteDrawFor = null;
var displayVoteDrawStart = 0;
var VOTE_DRAW_MS = 2500;
function renderDisplayVote(state){
  if(APP_MODE !== 'display') return;
  var vote = state.vote;
  var $overlay = $('#displayVoteOverlay');
  if(!vote){
    $overlay.prop('hidden', true);
    lastDisplayVoteKey = '';
    return;
  }
  $overlay.prop('hidden', false);
  var isOpen = vote.status === 'open';
  if(!isOpen && vote.drawn && displayVoteDrawFor !== vote.startedAt){
    displayVoteDrawFor = vote.startedAt;
    displayVoteDrawStart = Date.now();
  }
  var drawing = !isOpen && vote.drawn && (Date.now() - displayVoteDrawStart) < VOTE_DRAW_MS;
  var key = JSON.stringify([vote.status, vote.options, vote.tally, vote.winnerId, vote.startedAt, vote.needsHost]);
  if(key !== lastDisplayVoteKey){
    lastDisplayVoteKey = key;
    var maxCount = 1;
    if(vote.tally){ vote.options.forEach(function(id){ maxCount = Math.max(maxCount, vote.tally[id] || 0); }); }
    var cards = '';
    vote.options.forEach(function(id){
      var ep = voteEpreuveInfo(state, id);
      var count = vote.tally ? (vote.tally[id] || 0) : null;
      cards += '<div class="voteCard" data-id="' + escapeHtml(id) + '">' +
        '<div class="voteCardIcon">' + categoryIcon(ep.category) + '</div>' +
        '<div class="voteCardName">' + escapeHtml(ep.name) + '</div>' +
        '<div class="voteCardTags">' + voteTagsHtml(ep) + '</div>' +
        (count !== null ? '<div class="voteCardBar"><i style="width:' + Math.round(count / maxCount * 100) + '%"></i></div><div class="voteCardCount">' + count + '</div>' : '') +
        '</div>';
    });
    $('#displayVoteCards').html(cards);
  }
  // Etats legers (classes/textes) remis a jour a chaque appel, sans reconstruire les cartes.
  var tied = vote.tiedIds || [];
  var flashId = drawing && tied.length ? tied[Math.floor((Date.now() - displayVoteDrawStart) / 200) % tied.length] : null;
  $('#displayVoteCards .voteCard').each(function(){
    var id = $(this).data('id');
    $(this).toggleClass('flash', flashId !== null && id === flashId)
      .toggleClass('isWinner', !isOpen && !drawing && vote.winnerId === id)
      .toggleClass('dim', !isOpen && !drawing && vote.winnerId != null && vote.winnerId !== id);
  });
  $('#displayVoteTitle').text(isOpen ? 'Votez pour la prochaine épreuve !' : (vote.needsHost ? (vote.noVotes ? 'L\'animateur choisit !' : 'Égalité ! L\'animateur tranche') : (drawing ? 'Égalité… tirage au sort !' : 'Prochaine épreuve :')));
  $('#displayVoteWho').text(vote.voters ? vote.voters.join(', ') + (vote.voters.length > 1 ? ' choisissent' : ' choisit') : '').prop('hidden', !vote.voters);
  var footer = '';
  if(isOpen){
    footer = vote.votedTeams.length + ' / ' + vote.totalTeams + ' équipes ont voté' + (vote.live ? '' : ' · résultat à la fin du vote');
  } else if(!drawing){
    footer = vote.noVotes ? 'Personne n\'a voté : épreuve tirée au sort !' : (vote.drawn ? 'Égalité départagée au sort !' : '');
  }
  $('#displayVoteFooter').text(footer);
  var left = voteSecondsLeft(vote);
  $('#displayVoteCountdown').text(isOpen && left !== null ? left : '').toggleClass('urgent', isOpen && left !== null && left <= 5);
}

// ---- Scenario autonome : ecran d'attente « Pret ? » (display) et panneau de reprise en main (gestionnaire) ----
var displayAutoQrBuilt = false;
function autoSecondsLeft(ts){ return ts ? Math.max(0, Math.ceil((ts - Date.now()) / 1000)) : null; }
function renderDisplayAuto(state){
  if(APP_MODE !== 'display') return;
  var auto = state.game && state.game.auto;
  var $o = $('#displayAutoOverlay');
  $('#displayPauseOverlay').prop('hidden', !(auto && auto.paused));
  if(auto && auto.paused) $('#displayPauseBy').text((auto.pausedBy ? 'Demandée par ' + auto.pausedBy + '. ' : '') + 'Reprenez depuis un téléphone quand vous êtes prêts.');
  if(!auto || (auto.phase !== 'lobby' && auto.phase !== 'intro')){ $o.prop('hidden', true); return; }
  $o.prop('hidden', false);
  var cur = state.game.current;
  var lobby = auto.phase === 'lobby';
  $('#displayAutoTitle').text(lobby ? (state.game.scenarioName || 'La partie va commencer !') : (cur ? cur.epreuveName : ''));
  $('#displayAutoText').text(lobby
    ? 'Scannez le QR code avec votre téléphone, créez ou rejoignez votre équipe, puis appuyez sur « Prêts » quand vous voulez commencer. Le jeu se déroule tout seul !'
    : ((cur && cur.epreuveDescription) || 'Lisez les explications puis appuyez sur « Prêts » sur votre téléphone.'));
  if(lobby && !displayAutoQrBuilt){
    $('#displayAutoQr').html('');
    new QRCode(document.getElementById('displayAutoQr'), { text: BUZZ_SERVER_URL, width: 200, height: 200 });
    displayAutoQrBuilt = true;
  }
  $('#displayAutoQr').prop('hidden', !lobby);
  var teamsHtml = (state.teams || []).map(function(t){
    var ready = auto.ready.indexOf(t) !== -1;
    return '<span class="displayAutoTeam' + (ready ? ' isReady' : '') + '">' + (ready ? '✔ ' : '… ') + escapeHtml(t) + '</span>';
  }).join('');
  if($('#displayAutoTeams').data('k') !== teamsHtml){ $('#displayAutoTeams').html(teamsHtml).data('k', teamsHtml); }
  var left = autoSecondsLeft(auto.endsAt);
  $('#displayAutoCountdown').text(auto.paused ? '⏸' : (auto.readyAll ? '✔' : (left !== null ? left : ''))).toggleClass('urgent', !auto.paused && left !== null && left <= 5);
  var total = (state.teams || []).length;
  $('#displayAutoFooter').text(auto.paused ? 'Jeu en pause' : (auto.readyAll ? 'Tout le monde est prêt !' : (total ? auto.ready.length + ' / ' + total + ' équipes prêtes' : 'En attente des équipes…')));
}
function renderAutoControl(state){
  if(APP_MODE !== 'control') return;
  var auto = state.game && state.game.auto;
  var $p = $('#autoPanel');
  if(!auto){ $p.prop('hidden', true); return; }
  $p.prop('hidden', false);
  $('#controlMenuHint').prop('hidden', true);
  var labels = { lobby: 'Attente des équipes avant le début', intro: 'Présentation de l\'épreuve · attente des équipes', play: 'Épreuve en cours', recap: 'Bilan de l\'épreuve', vote: 'Vote des équipes pour la suite' };
  var total = (state.teams || []).length;
  var txt = (labels[auto.phase] || '') + ((auto.phase === 'lobby' || auto.phase === 'intro') ? ' · ' + auto.ready.length + ' / ' + total + ' prêtes' : '') + (auto.paused ? ' · ⏸ en pause' + (auto.pausedBy ? ' (demandée par ' + auto.pausedBy + ')' : '') : '');
  $('#autoPanelStatus').text(txt);
  var left = autoSecondsLeft(auto.endsAt || auto.nextAt);
  $('#autoCountdown').text(auto.paused ? '⏸' : (left !== null ? left + ' s' : ''));
  $('#autoPauseButton').text(auto.paused ? '▶ Reprendre' : '⏸ Suspendre');
}
$(document).on('click', '#autoPauseButton', function(){ buzzSocket.emit(lastBuzzState && lastBuzzState.game.auto && lastBuzzState.game.auto.paused ? 'auto-resume' : 'auto-pause'); });
$(document).on('click', '#autoSkipButton', function(){ buzzSocket.emit('auto-skip'); });
$(document).on('click', '#autoStopButton', function(){
  if(confirm('Reprendre la main ? Le jeu ne s\'enchaînera plus tout seul : vous pilotez le scénario comme d\'habitude.')) buzzSocket.emit('auto-stop');
});

function handleBuzzState(state){
  lastBuzzState = state;
  // L'annulation ne doit valoir que pour la question sur laquelle elle vient
  // d'etre faite : des qu'on change de question, on efface le filet de securite
  // plutot que de risquer d'annuler une action qui ne concerne plus l'actuelle.
  if(APP_MODE === 'control' && state.game && state.game.current){
    var questionKey = state.game.current.epreuveIndex + '-' + state.game.current.questionIndex;
    if(lastValidationQuestionKey !== null && lastValidationQuestionKey !== questionKey){
      setLastValidation(null);
    }
    lastValidationQuestionKey = questionKey;
  }
  // Le serveur est seul maitre du reglage buzzer : on aligne l'UI (et le
  // buzzConfig local, pour le pre-remplissage) sur ce qu'il renvoie. Mais on
  // ne re-remplit le formulaire Reglages QUE si une valeur a reellement
  // change depuis la derniere fois : un broadcastState() part a chaque action
  // (buzz, equipe qui rejoint, etc.), bien plus souvent qu'un changement de
  // reglage - le re-remplir a chaque fois ecrasait le curseur de volume en
  // plein glissement (l'animateur le bougeait, un broadcast non lie arrivait,
  // le curseur revenait a l'ancienne valeur avant meme le clic sur Enregistrer).
  if(state.config){
    var buzzConfigChanged = buzzConfig.buzzMode !== state.config.buzzMode ||
      buzzConfig.excludeWrongTeamAfterCooldown !== state.config.excludeWrongTeamAfterCooldown ||
      buzzConfig.maxAnswerSeconds !== state.config.maxAnswerSeconds ||
      buzzConfig.buzzVolume !== state.config.buzzVolume;
    buzzConfig.buzzMode = state.config.buzzMode;
    buzzConfig.excludeWrongTeamAfterCooldown = state.config.excludeWrongTeamAfterCooldown;
    buzzConfig.maxAnswerSeconds = state.config.maxAnswerSeconds;
    buzzConfig.buzzVolume = state.config.buzzVolume;
    if(APP_MODE === 'control' && buzzConfigChanged) prefillBuzzSettingsUI();
  }
  $('#rehearsalBanner').prop('hidden', !state.rehearsalMode);
  renderResumeBanner(state);
  displayFx(state);
  if(APP_MODE === 'control') $('#rehearsalModeCheckbox').prop('checked', !!state.rehearsalMode);
  if(APP_MODE === 'control') renderPhoneMute(state);
  renderConnectionStatus(state);
  renderCrumb(state);
  renderSidebarEpreuves(state);
  renderVoteControl(state);
  renderDisplayVote(state);
  renderDisplayAuto(state);
  renderAutoControl(state);
  renderPreflightChecklist(state);
  renderBuzzResults(state);
  renderDisplayBanner(state);
  renderDisplayQr(state);
  renderDisplayScoreboard(state);
  renderDisplayMessage(state);
  renderDisplayResultBanner(state);
  applyMediaOwnership(state);
  reconcilePlayerCreatedTeams(state);

  var activeTeam = state.round.activeTeam;
  if(activeTeam && activeTeam !== previousActiveTeam){
    // Une equipe vient de prendre la parole (1er buzz ou promotion podium).
    if(APP_MODE === 'control'){
      // C'est ici (ecran gestionnaire) que l'animateur juge la reponse. Ce
      // panneau est integre dans l'encadre de la question (a cote du podium
      // des buzz) plutot qu'en modale plein ecran : une modale masquait le
      // podium juste en dessous, empechant de voir qui d'autre attendait.
      hostBeep(440, 400);
      $('#activeTeamName').text(activeTeam);
      $('#activeTeamPanel').prop('hidden', false);
    }
  } else if(!activeTeam && previousActiveTeam){
    // Plus personne a la parole (mauvaise reponse finale ou reponse correcte).
    if(APP_MODE === 'control'){
      $('#activeTeamPanel').prop('hidden', true);
    }
  }
  previousActiveTeam = activeTeam;
  renderQuestionContent(state);
  renderModePanel(state);
  renderControlTimer(state);
  syncMediaPlayback(state);
}

// Rafraichit l'affichage chaque seconde pour faire defiler les decomptes textuels.
setInterval(function(){ if(lastBuzzState){ renderBuzzResults(lastBuzzState); renderQuestionBuzzStatus(lastBuzzState); renderBuzzLockStatus(lastBuzzState); } }, 1000);
setInterval(function(){ if(lastBuzzState){ renderDisplayBanner(lastBuzzState); renderDisplayMessageCountdown(lastBuzzState); renderControlTimer(lastBuzzState); renderModeCountdown(lastBuzzState); renderVoteCountdown(lastBuzzState); renderDisplayVote(lastBuzzState); renderDisplayAuto(lastBuzzState); renderAutoControl(lastBuzzState); } }, 250);

function prefillBuzzSettingsUI(){
  $('#buzzLinkInput').val(BUZZ_SERVER_URL);
  $('input[name=buzzModeRadio][value='+buzzConfig.buzzMode+']').prop('checked', true);
  syncBuzzModeSeg();
  $('#excludeWrongTeamCheckbox').prop('checked', buzzConfig.excludeWrongTeamAfterCooldown);
  $('#maxAnswerSecondsInput').val(buzzConfig.maxAnswerSeconds);
  $('#autoOpenOnSlideChangeCheckbox').prop('checked', buzzConfig.autoOpenOnSlideChange);
  var volumePercent = Math.round((typeof buzzConfig.buzzVolume === 'number' ? buzzConfig.buzzVolume : 1) * 100);
  $('#buzzVolumeInput').val(volumePercent);
  $('#buzzVolumeValue').text(volumePercent);
}

function loadBuzzClient(){
  // La librairie client socket.io est chargee en local (socket.io.min.js), pas
  // depuis le serveur de buzz : un chargement de script cross-origin vers ce
  // serveur peut etre bloque par le navigateur/des extensions (constate en test).
  // BUZZ_SERVER_URL peut porter un prefixe (ex. https://hote/quiz derriere la passerelle
  // node-gateway) : sans ca, io() le prendrait pour un namespace. Origine + chemin explicite.
  var buzzUrl = new URL(BUZZ_SERVER_URL, location.href);
  buzzSocket = io(buzzUrl.origin, {
    path: buzzUrl.pathname.replace(/\/+$/, '') + '/socket.io',
    auth: function(cb){ cb(APP_MODE === 'control' ? { token: managerToken() } : {}); }
  });
  // Derriere la passerelle, le serveur refuse le pilotage si l'animateur n'y est pas connecte (droit admin).
  buzzSocket.on('unauthorized', function(){
    showToast('Action refusée : reconnectez-vous (menu → déconnexion, puis mot de passe) ou connectez-vous à la passerelle avec un compte animateur (droit admin).', 'error');
  });
  buzzSocket.on('connect', function(){
    buzzSocket.emit('register-role', APP_MODE);
    // Seul l'ecran gestionnaire fait autorite sur la liste d'equipes :
    // l'ecran d'affichage ne doit jamais pousser sa propre reconstruction
    // (basee sur un localStorage potentiellement perime, ex. equipes creees
    // depuis un telephone) vers le serveur au risque d'ecraser l'etat reel.
    // Le reglage buzzer (mode single/podium, etc.), lui, ne doit PLUS etre
    // pousse automatiquement ici : si un second onglet/appareil gestionnaire
    // se connecte (ou se reconnecte) avec un buzzConfig local perime (valeurs
    // par defaut d'un navigateur/localStorage different), il ecrasait
    // silencieusement le reglage en cours cote serveur (bug constate : le
    // mode "Podium de 3" repassait a "single" des qu'un 2e client gestionnaire
    // se connectait). Le serveur reste seul maitre du reglage ; on se contente
    // de refleter sa valeur dans l'UI (voir handleBuzzState -> state.config).
    if(APP_MODE === 'control'){
      buzzSocket.emit('auth-control', managerToken(), function(res){
        if(res && res.ok) syncTeamsToServer(); else showManagerGate();
      });
    }
  });
  buzzSocket.on('connect_error', function(err){
    console.warn('Serveur de buzz injoignable : '+BUZZ_SERVER_URL, err.message);
  });
  $('#displaySortCheckbox').on('change', function(){ buzzSocket.emit('set-display-sort', $(this).is(':checked')); });
  buzzSocket.on('state', function(state){
    $('#displaySortCheckbox').prop('checked', !!state.displaySortByScore);
    handleBuzzState(toLocalClock(state));
  });
  buzzSocket.on('fx', onFxEvent);
  buzzSocket.on('embed-error', function(d){ if(APP_MODE === 'control') embedErrorToast(d && d.code); });
}
loadBuzzClient();

if(APP_MODE === 'control'){
  prefillBuzzSettingsUI();
  $('#buzzQrCode').html('');
  new QRCode(document.getElementById('buzzQrCode'), { text: BUZZ_SERVER_URL, width: 140, height: 140 });
}

$( "#saveBuzzConfigButton" ).on( "click", function(){
  buzzConfig.buzzMode = $('input[name=buzzModeRadio]:checked').val() || 'single';
  buzzConfig.excludeWrongTeamAfterCooldown = $('#excludeWrongTeamCheckbox').is(':checked');
  buzzConfig.maxAnswerSeconds = parseInt($('#maxAnswerSecondsInput').val(), 10) || 0;
  buzzConfig.autoOpenOnSlideChange = $('#autoOpenOnSlideChangeCheckbox').is(':checked');
  buzzConfig.buzzVolume = (parseInt($('#buzzVolumeInput').val(), 10) || 0) / 100;
  localStorage.setItem('buzzMode', buzzConfig.buzzMode);
  localStorage.setItem('buzzExcludeWrongTeam', buzzConfig.excludeWrongTeamAfterCooldown);
  localStorage.setItem('buzzMaxAnswerSeconds', buzzConfig.maxAnswerSeconds);
  localStorage.setItem('buzzAutoOpenOnSlideChange', buzzConfig.autoOpenOnSlideChange);
  if(buzzSocket) buzzSocket.emit('set-config', buzzConfig);
  showToast('Réglages enregistrés.', 'success');
});

// Met a jour le pourcentage affiche en glissant le curseur, avant meme
// d'enregistrer (retour visuel immediat).
$( "#buzzVolumeInput" ).on( "input", function(){
  $('#buzzVolumeValue').text($(this).val());
});

// Ecoute le son de buzz au volume actuellement regle sur le curseur (pas
// besoin d'enregistrer ni de sortir un telephone pour verifier le niveau).
$( "#testBuzzSoundButton" ).on( "click", function(){
  var volume = (parseInt($('#buzzVolumeInput').val(), 10) || 0) / 100;
  controlPlayBuzzSound('cloche', volume);
  soundTestedThisSession = true;
  if(lastBuzzState) renderPreflightChecklist(lastBuzzState);
});

$( "#openBuzzButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('open-round');
});

$( "#lockAllButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('lock-all');
});

$( "#unlockAllButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('unlock-all');
});

$( "#unlockRemainingButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('unlock-remaining');
});

$( "#undoLastValidationButton" ).on( "click", function(){
  if(!lastValidation) return;
  if(lastValidation.type === 'auto'){
    setLastValidation(null);
    if(buzzSocket) buzzSocket.emit('undo-auto', {}, function(res){
      showToast(res && res.ok ? 'Dernière validation annulée.' : 'Annulation impossible.', res && res.ok ? 'success' : 'error');
    });
    return;
  }
  if(lastValidation.type === 'points'){
    // Retire les points qui viennent d'etre attribues (la meme mecanique que
    // leur attribution : score local + badge + localStorage + sync serveur).
    var $row = $('.team').filter(function(){ return $(this).data('team') === lastValidation.team; });
    if($row.length){
      var newValue = ($row.data('value') || 0) - lastValidation.points;
      $row.data('value', newValue);
      $row.find('.badge').text(newValue);
      localStorage.setItem(lastValidation.team, newValue);
      syncTeamsToServer();
    }
  } else if(lastValidation.type === 'wrong'){
    if(buzzSocket) buzzSocket.emit('unexclude-team', lastValidation.team);
  }
  showToast('Dernière validation annulée.', 'success');
  setLastValidation(null);
});

let qrShownOnDisplay = false;
$( "#toggleQrOnDisplayButton" ).on( "click", function(){
  qrShownOnDisplay = !qrShownOnDisplay;
  if(buzzSocket) buzzSocket.emit(qrShownOnDisplay ? 'show-qr' : 'hide-qr');
  $(this).text(qrShownOnDisplay ? 'Masquer QR' : 'Afficher QR');
});

$( "#openDisplayWindowButton" ).on( "click", function(){
  var url = location.origin + location.pathname + '?mode=display';
  window.open(url, 'quizDisplay', 'noopener');
});

// navigator.clipboard n'existe que dans un contexte "securise" (HTTPS, ou
// localhost) : sur http://10.0.0.98:... (LAN, pendant les tests avant le vrai
// deploiement HTTPS sur Infomaniak), y acceder levait une exception qui
// arretait le handler avant meme d'avoir copie quoi que ce soit - le bouton
// semblait ne rien faire. Repli sur document.execCommand('copy') (obsolete
// mais ne necessite pas de contexte securise) quand l'API moderne est absente.
function copyTextToClipboard(text){
  if(window.isSecureContext && navigator.clipboard && navigator.clipboard.writeText){
    return navigator.clipboard.writeText(text);
  }
  return new Promise(function(resolve, reject){
    var $temp = $('<textarea readonly></textarea>').val(text).css({ position: 'fixed', top: '-9999px' }).appendTo('body');
    $temp[0].select();
    try {
      document.execCommand('copy');
      resolve();
    } catch(e){
      reject(e);
    } finally {
      $temp.remove();
    }
  });
}

$( "#copyBuzzLinkButton" ).on( "click", function(){
  copyTextToClipboard(BUZZ_SERVER_URL).catch(function(){ showToast('Impossible de copier le lien.', 'error'); });
});

// Cliquer une equipe de la file d'attente lui donne la parole (passe outre
// l'ordre d'arrivee) plutot que d'attribuer des points directement : c'est
// desormais #correctAnswerButton/#wrongAnswerButton (panneau "equipe a la
// parole") qui gerent l'attribution, une fois l'equipe choisie active.
$(document).on('click', '.buzzQueueRow', function(){
  if($(this).hasClass('isSpeaking') || $(this).hasClass('isWrong')) return;
  var teamName = $(this).data('team');
  if(buzzSocket) buzzSocket.emit('select-active-buzz', teamName);
});

// Miniatures cote gestionnaire (voir .questionImages img en mode-control dans
// main.css) : cliquer en ouvre une version pleine taille dans une modale,
// pour garder le reste du panneau (statut, file d'attente, validation)
// visible sans avoir a defiler.
$(document).on('click', '#questionImages img', function(){
  if(APP_MODE !== 'control') return;
  $('#imageLightboxImg').attr('src', $(this).attr('src'));
  $('#imageLightboxModal').modal('show');
});

$( "#correctAnswerButton" ).on( "click", function(){
  var teamName = $('#activeTeamName').text();
  $('#activeTeamPanel').prop('hidden', true);
  var curMode = lastBuzzState && lastBuzzState.game && lastBuzzState.game.current && lastBuzzState.game.current.mode;
  if(curMode && curMode.auto){
    // Mode de jeu : le serveur calcule les points (mode, joker, chaine, rattrapage, pari) et les attribue.
    if(buzzSocket) buzzSocket.emit('resolve-correct', { team: teamName }, function(res){
      if(res && res.auto){
        setLastValidation({ type: 'auto' });
        showToast(teamName + ' : ' + (res.points >= 0 ? '+' : '') + res.points + ' points', 'success');
      }
    });
    return;
  }
  awardingForBuzz = true;
  $('.team').filter(function(){ return $(this).data('team') === teamName; }).trigger('click');
});

$( "#wrongAnswerButton" ).on( "click", function(){
  setLastValidation({ type: 'wrong', team: $('#activeTeamName').text() });
  // Ne pas cacher le panneau ici : si le podium promeut l'equipe suivante, il doit
  // rester visible avec le nom mis a jour (voir handleBuzzState). Il ne se cache
  // que si l'etat renvoye par le serveur indique qu'il n'y a plus d'equipe active.
  if(buzzSocket) buzzSocket.emit('resolve-wrong', {}, function(res){
    if(res && res.auto) setLastValidation({ type: 'auto' }); // penalite / vie / pari : annulation complete cote serveur
  });
});

// Comme "Classement", le Top 10 toutes parties s'affiche sur le grand ecran.
$( "#allTimeLeaderboardButton" ).on( "click", function(){
  if(!buzzSocket) return;
  var alreadyShown = lastBuzzState && lastBuzzState.scoreboardVisible && lastBuzzState.scoreboardVisible.type === 'alltime';
  if(alreadyShown){
    buzzSocket.emit('hide-scoreboard');
    return;
  }
  fetch(BUZZ_SERVER_URL + '/api/leaderboard')
    .then(function(res){ return res.json(); })
    .then(function(rows){
      buzzSocket.emit('show-scoreboard', { type: 'alltime', rows: rows });
    })
    .catch(function(){
      showToast('Serveur de buzz injoignable.', 'error');
    });
});

// =====================================================================
// ---- Epreuves / scenarios : question en cours (gestionnaire + affichage) ----
// =====================================================================

// Affiche l'ecran d'attente (message + QR pour rejoindre) a la place du
// contenu de jeu : avant qu'un scenario ne soit choisi, ou (sur le display
// uniquement) tant que l'epreuve choisie n'a pas ete demarree par l'animateur,
// ou si le scenario reserve son menu au gestionnaire (voir point 3).
// subMessage optionnel : quand fourni, mainMessage devient un gros titre
// ("Préparez-vous !") et subMessage passe sur sa propre ligne, plus petite,
// plutot que d'entasser toute la phrase en un seul bloc.
function showIdleCard(mainMessage, subMessage, showQr){
  $('#epreuvesMenuPanel').prop('hidden', true);
  $('#questionContent').prop('hidden', true);
  $('#displayIdleCard').prop('hidden', false);
  $('#displayIdleMessage').text(mainMessage).toggleClass('headline', !!subMessage);
  $('#displayIdleSubMessage').text(subMessage || '').prop('hidden', !subMessage);
  // Le QR n'a de sens que tant qu'on peut encore rejoindre une equipe avant le
  // debut du jeu : une fois une epreuve choisie (armee), on ne le montre plus.
  $('#displayIdleQrCode').prop('hidden', !showQr);
  if(showQr && !displayIdleQrRendered){
    $('#displayIdleQrCode').html('');
    new QRCode(document.getElementById('displayIdleQrCode'), { text: BUZZ_SERVER_URL, width: 160, height: 160 });
    displayIdleQrRendered = true;
  }
}

var lastHostNoteKey = '';

function renderQuestionContent(state){
  var game = state.game;
  $('#showEpreuveMenuButton').prop('hidden', !(game && game.hasScenario));
  $('#toggleMenuOnDisplayButton').prop('hidden', !(game && game.hasScenario));
  if(game && game.hasScenario){
    // Icone oeil / oeil barre (via CSS) plutot qu'un changement de couleur,
    // plus lisible pour indiquer un etat visible/masque.
    $('#toggleMenuOnDisplayButton')
      .toggleClass('eyeOff', !game.showMenuOnDisplay)
      .attr('title', game.showMenuOnDisplay ? 'Menu des épreuves visible sur le display (cliquer pour masquer)' : 'Menu des épreuves masqué sur le display (cliquer pour afficher)');
  }

  // Un message libre pousse par l'animateur (voir renderDisplayMessage) prend
  // toujours le pas sur le contenu de jeu affiche sur le display.
  if(APP_MODE === 'display' && state.displayMessage){
    $('#displayIdleCard').prop('hidden', true);
    $('#epreuvesMenuPanel').prop('hidden', true);
    $('#questionContent').prop('hidden', true);
    return;
  }

  // Tant qu'aucun scenario n'est charge, le display invite les joueurs a
  // rejoindre une equipe et affiche le QR : ils ont encore le temps de le
  // faire (c'est le tout debut de la partie, pas juste une pause entre deux
  // epreuves — voir plus bas, ces deux cas ne doivent pas etre confondus).
  if(!game || !game.hasScenario){
    $('#noScenarioMessage').toggle(APP_MODE === 'control');
    if(APP_MODE === 'display'){
      showIdleCard('La partie va bientôt commencer.', 'Rejoignez une équipe !', true);
    } else {
      $('#epreuvesMenuPanel').prop('hidden', true);
      $('#questionContent').prop('hidden', true);
      $('#displayIdleCard').prop('hidden', true);
    }
    return;
  }
  $('#noScenarioMessage').hide();

  if(game.menuVisible || !game.current){
    // Un scenario est deja en cours (les equipes ont deja rejoint) : c'est une
    // pause entre deux epreuves, pas le debut de la partie. Pas de QR ici.
    if(APP_MODE === 'display' && !game.showMenuOnDisplay){
      showIdleCard('Une nouvelle épreuve va commencer...', null, false);
    } else {
      $('#displayIdleCard').prop('hidden', true);
      $('#questionContent').prop('hidden', true);
      $('#epreuvesMenuPanel').prop('hidden', false);
      renderEpreuvesMenu(state);
    }
    return;
  }

  // Epreuve choisie mais pas encore demarree (voir le bouton "Lancer l'epreuve") :
  // le gestionnaire peut previsualiser la question, le display doit rester neutre
  // pour ne rien devoiler tant que l'animateur n'a pas explicitement demarre.
  // Plus de QR ici : les equipes doivent deja avoir rejoint.
  if(APP_MODE === 'display' && !game.epreuveStarted){
    showIdleCard('Préparez-vous !', 'L\'épreuve "' + game.current.epreuveName + '" va commencer...', false);
    return;
  }
  $('#displayIdleCard').prop('hidden', true);
  $('#epreuvesMenuPanel').prop('hidden', true);
  $('#questionContent').prop('hidden', false);

  $('#startEpreuveButton').prop('hidden', game.epreuveStarted);
  $('#questionNavButtons').prop('hidden', !game.epreuveStarted);

  var q = game.current.question;
  $('#questionEpreuveName').text(game.current.epreuveName);
  $('#questionEpreuveDesc').text(game.current.epreuveDescription || '').prop('hidden', APP_MODE !== 'control' || !game.current.epreuveDescription);
  // Notes reservees a l'animateur (consigne d'epreuve + reponse/anecdote de la
  // question) : jamais affichees sur le display, meme si elles transitent dans
  // le meme etat (voir renderAnswersReceived plus bas pour la meme logique).
  // Une ligne par note (Consigne, Reponse, Indice), toujours visibles : cet ecran n'est jamais
  // montre aux joueurs. Reconstruit seulement si le contenu change.
  var hostNoteRows = [];
  if(game.current.hostNote) hostNoteRows.push({ label: 'Consigne', text: game.current.hostNote });
  if(q.host_note) hostNoteRows.push({ label: 'Réponse', text: q.host_note });
  if(q.hint) hostNoteRows.push({ label: 'Indice / anecdote', text: q.hint });
  if(APP_MODE === 'control' && hostNoteRows.length){
    var noteQuestionKey = game.current.epreuveIndex + '-' + game.current.questionIndex;
    var noteKey = noteQuestionKey + '|' + JSON.stringify(hostNoteRows);
    if(noteKey !== lastHostNoteKey){
      lastHostNoteKey = noteKey;
      $('#questionHostNote').html(hostNoteRows.map(function(row){
        return '<div class="nrow"><label>' + row.label + '</label><span class="txt">' + escapeHtml(row.text) + '</span></div>';
      }).join(''));
    }
    $('#questionHostNote').prop('hidden', false);
  } else {
    lastHostNoteKey = '';
    $('#questionHostNote').prop('hidden', true);
  }
  // Pastilles de progression des questions de l'epreuve (gestionnaire et ecran geant).
  {
    var segsHtml = '';
    for(var s = 0; s < game.current.totalQuestionsInEpreuve; s++){
      segsHtml += '<i class="' + (s < game.current.questionIndex ? 'done' : (s === game.current.questionIndex ? 'cur' : '')) + '"></i>';
    }
    if($('#questionSegs').data('html') !== segsHtml){ $('#questionSegs').html(segsHtml).data('html', segsHtml); }
    $('#questionSegs').toggleClass('notStarted', !game.epreuveStarted);
  }
  // L'ecran d'affichage montre l'avancement dans l'epreuve (une fois lancee) ; la position de
  // l'epreuve dans le scenario et les fleches de navigation restent reservees au gestionnaire.
  $('#questionPosition').text(
    APP_MODE === 'display'
      ? (game.epreuveStarted ? 'Question ' + (game.current.questionIndex + 1) + ' / ' + game.current.totalQuestionsInEpreuve : '')
      : 'Question ' + (game.current.questionIndex + 1) + '/' + game.current.totalQuestionsInEpreuve +
        ' — Épreuve ' + game.current.stepNumber + '/' + game.current.totalEpreuves
  );
  var announcing = !!(game.current.mode && game.current.mode.phase === 'announce');
  var waitingMedia = APP_MODE === 'display' && !!game.current.awaitingMedia;
  $('#questionText').text(waitingMedia ? '🎵 Écoutez bien…' : announcing && APP_MODE === 'display' ? '📣 ' + (game.current.mode.teaser || 'Thème mystère') : (q.text || ''));
  $('#questionText').toggleClass('questionAnnounce', announcing && APP_MODE === 'display');

  var $images = $('#questionImages');
  $images.html('');
  (q.images || []).forEach(function(src){
    $images.append($('<img>').attr('src', mediaUrl(src)));
  });

  var $audio = $('#questionAudio');
  var $video = $('#questionVideo');
  var $audioPlaceholder = $('#questionAudioPlaceholder');
  if(q.audio_path){
    if($audio.attr('src') !== mediaUrl(q.audio_path)) $audio.attr('src', mediaUrl(q.audio_path));
    // Sur le display, jamais de piste visible ni de controle : juste un repere
    // neutre (numero de question) pendant que le son joue en arriere-plan.
    $audio.prop('hidden', APP_MODE === 'display');
    if(APP_MODE === 'display'){
      $audioPlaceholder.text('🎵 Question ' + (game.current.questionIndex + 1)).prop('hidden', false);
    } else {
      $audioPlaceholder.prop('hidden', true);
    }
  } else {
    // Vider la src (pas juste masquer) : sinon syncMediaPlayback() retrouve
    // encore l'ancienne piste chargee et la relance sur une question qui n'a
    // pourtant aucun son (bug : impossible ensuite de la couper).
    if($audio.attr('src')){ $audio[0].pause(); $audio.removeAttr('src'); $audio[0].load(); }
    $audio.prop('hidden', true);
    $audioPlaceholder.prop('hidden', true);
  }
  if(q.video_path){
    if($video.attr('src') !== mediaUrl(q.video_path)) $video.attr('src', mediaUrl(q.video_path));
    $video.prop('hidden', false);
  } else {
    if($video.attr('src')){ $video[0].pause(); $video.removeAttr('src'); $video[0].load(); }
    $video.prop('hidden', true);
  }

  var hasEmbed = !!(q.media_url && parseEmbedUrl(q.media_url));
  renderEmbedBar(state, hasEmbed ? q : null);
  if(hasEmbed && APP_MODE === 'display'){
    $audioPlaceholder.text('🎵 Question ' + (game.current.questionIndex + 1)).prop('hidden', false);
  }

  var isQcmOrDirect = game.current.responseType === 'qcm' || game.current.responseType === 'direct';
  $('#qcmDirectPanel').prop('hidden', !isQcmOrDirect || (announcing && APP_MODE === 'display'));
  if(isQcmOrDirect){
    renderAnswersReceived(state);
  }
  renderAnswerReveal(state);
  renderQuestionBuzzStatus(state);
  renderBuzzLockStatus(state);
}

// Menu de choix d'epreuve : reproduit l'ancienne grille reveal.js qui laissait
// les joueurs/l'animateur choisir librement l'ordre des epreuves. Sur le
// display, on ne montre que celles pas encore jouees (pas d'influence sur ce
// qui va suivre) ; sur le gestionnaire, tout le scenario reste visible et
// cliquable pour pouvoir relancer une epreuve deja faite si besoin.
function renderEpreuvesMenu(state){
  var game = state.game;
  var $list = $('#epreuvesMenuList');
  $list.html('');
  var epreuves = game.epreuves || [];
  var playedIds = game.playedEpreuveIds || [];
  var shown = 0;
  epreuves.forEach(function(ep){
    var isPlayed = playedIds.indexOf(ep.id) !== -1;
    if(APP_MODE === 'display' && (isPlayed || (game.skippedEpreuveIds || []).indexOf(ep.id) !== -1)) return;
    shown++;
    var $row = $('<div class="epreuveRow menuEpreuveRow"></div>').attr('data-epreuve-id', ep.id);
    if(isPlayed) $row.addClass('playedEpreuve');
    var questionCount = ep.questionCount || 0;
    $row.html(
      '<span class="menuEpreuveName">' + (isPlayed ? '✅ ' : '') + categoryIcon(ep.category) + ' ' + ep.name + (ep.voteGroup ? voteTagsHtml(ep) : '') + '</span>' +
      '<span class="menuEpreuvePoints">' + questionCount + ' question' + (questionCount !== 1 ? 's' : '') + ' · ' + ep.defaultPoints + ' pts</span>' +
      (APP_MODE === 'control' && ep.description ? '<span class="menuEpreuveDesc">' + escapeHtml(ep.description) + '</span>' : '')
    );
    $list.append($row);
  });
  if(shown === 0){
    $list.append('<p class="text-muted">' + (APP_MODE === 'display' ? 'Toutes les épreuves ont été jouées !' : 'Aucune épreuve dans ce scénario.') + '</p>');
  }
}

$(document).on('click', '.menuEpreuveRow', function(){
  if(APP_MODE !== 'control' || !buzzSocket) return;
  buzzSocket.emit('launch-epreuve', $(this).data('epreuve-id'));
});

$( "#showEpreuveMenuButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('show-epreuve-menu');
});

$( "#toggleMenuOnDisplayButton" ).on( "click", function(){
  if(!buzzSocket || !lastBuzzState || !lastBuzzState.game) return;
  buzzSocket.emit('toggle-menu-on-display', !lastBuzzState.game.showMenuOnDisplay);
});

// ---- Modes de jeu : panneau d'etat (gestionnaire : pilotage ; display : information) ----
var lastModePanelKey = '';
function renderModePanel(state){
  var game = state.game;
  var mode = game && game.current && game.epreuveStarted ? game.current.mode : null;
  var $panel = $('#modePanel');
  if(!mode || !mode.auto){ $panel.prop('hidden', true); lastModePanelKey = ''; return; }
  var s = mode.settings, announcing = mode.phase === 'announce', isControl = APP_MODE === 'control';
  var responseType = game.current.responseType;
  var hideChips = APP_MODE === 'display' && !!s.hidePanel; // projecteur : l'encadre n'apparait que pour l'annonce du theme
  if(hideChips && !announcing){ $panel.prop('hidden', true); lastModePanelKey = ''; return; }
  $panel.prop('hidden', false);
  $('#modeTeams').prop('hidden', hideChips);
  $('#modeLabel').text('🎮 ' + modeSummary(s));
  $('#modeRules').text(modeRules(s));
  $('#modeAnnounce').prop('hidden', !announcing);
  $('#modeTeaserText').text(mode.teaser || '(aucune annonce renseignée)');
  $('#modeAnnounceHelp').text(isControl ? 'Les équipes décident de leur joker / pari sur leur téléphone. Révélez la question quand c\'est prêt.' : 'Jokers et paris : décidez maintenant sur votre téléphone !');
  $('#closeQuestionButton').prop('hidden', !(isControl && !announcing && responseType !== 'buzzer' && !mode.settled));
  $('#releaseHoldButton').prop('hidden', !(isControl && s.mode === 'suddendeath' && mode.holder));
  var key = JSON.stringify([mode.phase, mode.decidedTeams, mode.decisions, mode.teams, mode.holder, mode.eliminationWinner, mode.betResults, mode.awarded, state.teams, isControl]);
  if(key === lastModePanelKey) return;
  lastModePanelKey = key;
  var html = state.teams.map(function(name){
    var t = mode.teams[name] || {};
    var bits = [];
    if(announcing){
      var decided = mode.decidedTeams.indexOf(name) !== -1;
      var d = mode.decisions && mode.decisions[name];
      bits.push(t.eliminated ? '💀' : (decided ? '✓' : '⏳'));
      if(d && d.joker) bits.push('🃏');
      if(d && d.bet) bits.push('🎲 ' + d.bet);
    } else {
      if(t.eliminated) bits.push('💀 éliminée');
      else if(t.lives !== null && t.lives !== undefined) bits.push(new Array(Math.min(t.lives, 5) + 1).join('❤') || '—');
      if(s.chain.enabled && t.streak) bits.push('🔥 série ' + t.streak);
      if(mode.holder === name) bits.push('✋ la main');
      if(t.catchup > 1) bits.push('⬆ x' + t.catchup);
      var br = mode.betResults && mode.betResults[name];
      if(br) bits.push(br.won ? '🎲 gagné' : '🎲 −' + br.lost);
      if(mode.awarded && mode.awarded[name]) bits.push('+' + mode.awarded[name]);
    }
    if(s.joker.enabled && t.jokersLeft !== undefined && !announcing) bits.push('🃏×' + t.jokersLeft);
    var lifeBtns = (isControl && s.elimination.enabled)
      ? ' <button type="button" class="modeLife" data-team="' + escapeHtml(name) + '" data-delta="1" title="Rendre une vie">+❤</button>' : '';
    return '<span class="modeChip' + (t.eliminated ? ' isOut' : '') + '"><b>' + escapeHtml(name) + '</b> ' + bits.join(' ') + lifeBtns + '</span>';
  }).join('');
  if(!announcing && mode.eliminationWinner) html += '<span class="modeChip isWinner">🏆 ' + escapeHtml(mode.eliminationWinner) + ' est la dernière équipe en jeu !</span>';
  $('#modeTeams').html(html);
}
// Decompte de la phase de decision (texte seulement : appele par l'intervalle de 250 ms).
function renderModeCountdown(state){
  var mode = state.game && state.game.current ? state.game.current.mode : null;
  var left = (mode && mode.phase === 'announce' && mode.decisionEndsAt) ? Math.max(0, Math.ceil((mode.decisionEndsAt - Date.now()) / 1000)) : null;
  var allIn = !!(mode && mode.phase === 'announce' && mode.revealAt);
  $('#modeCountdown').text(allIn ? '✓ Tout le monde a choisi : révélation…' : (left === null ? '' : '⏱ ' + left + ' s'));
}
$('#revealQuestionButton').on('click', function(){ if(buzzSocket) buzzSocket.emit('reveal-question'); });
$('#closeQuestionButton').on('click', function(){ if(buzzSocket) buzzSocket.emit('close-question'); });
$('#releaseHoldButton').on('click', function(){ if(buzzSocket) buzzSocket.emit('release-hold'); });
$(document).on('click', '.modeLife', function(){
  if(buzzSocket) buzzSocket.emit('adjust-life', { team: $(this).data('team'), delta: parseInt($(this).data('delta'), 10) || 1 });
});

// Bonne reponse du QCM : revelee par le serveur (toutes les equipes ont repondu, fin du temps, ou bouton animateur).
function renderAnswerReveal(state){
  var game = state.game, cur = game.current;
  var ans = cur && cur.answer;
  var isQcm = !!cur && cur.responseType === 'qcm' && game.epreuveStarted;
  $('#answerRevealBox').prop('hidden', !ans);
  if(ans){
    $('#answerRevealText').text(ans.text || '');
    var note = APP_MODE === 'display' ? (ans.note || '') : '';
    $('#answerRevealNote').text(note).prop('hidden', !note);
  }
  $('#revealAnswerButton').prop('hidden', APP_MODE !== 'control' || !isQcm || !!ans || (cur.mode && cur.mode.phase === 'announce'));
}
$('#revealAnswerButton').on('click', function(){ if(buzzSocket) buzzSocket.emit('reveal-answer'); });

function renderAnswersReceived(state){
  var game = state.game;
  var $list = $('#answersReceivedList');
  $list.html('');
  if(APP_MODE === 'display') return; // le projecteur montre l'etat des reponses dans les pastilles du haut
  var responseType = game.current.responseType;
  var qcmOptions = game.current.question.qcm_options;
  state.teams.forEach(function(name){
    var answer = game.answers[name];
    var validation = game.validations[name];
    var displayValue = '';
    if(answer){
      displayValue = (responseType === 'qcm' && qcmOptions) ? (qcmOptions[answer.value] != null ? qcmOptions[answer.value] : answer.value) : answer.value;
    }
    var statusHtml;
    if(answer){
      statusHtml = '<button type="button" class="btn btn-sm btn-success validateAnswerBtn" data-team="' + name + '" data-correct="1"' + (validation ? ' disabled' : '') + '>✓</button> '
        + '<button type="button" class="btn btn-sm btn-danger validateAnswerBtn" data-team="' + name + '" data-correct="0"' + (validation ? ' disabled' : '') + '>✗</button>';
    } else {
      statusHtml = '<span class="text-muted">en attente</span>';
    }
    var valueHtml = answer ? ('<span class="answerValue">' + displayValue + '</span>') : '';
    var rowClass = 'answerRow' + (validation && validation.status === 'correct' ? ' answerCorrect' : (validation && validation.status === 'wrong' ? ' answerWrong' : ''));
    $list.append('<div class="' + rowClass + '"><span class="answerTeamName">' + name + '</span>' + valueHtml + statusHtml + '</div>');
  });
}

$(document).on('click', '.validateAnswerBtn', function(){
  var team = $(this).data('team');
  var correct = $(this).data('correct') === 1;
  if(buzzSocket) buzzSocket.emit('validate-answer', { team: team, correct: correct });
});

function showScenarioSelectDesc(){
  var d = $('#scenarioSelect option:selected').data('desc') || '';
  $('#scenarioSelectDesc').text(d).prop('hidden', !d);
}
$('#scenarioSelect').on('change', showScenarioSelectDesc);
function loadScenariosList(){
  fetch(BUZZ_SERVER_URL + '/api/scenarios').then(function(r){ return r.json(); }).then(function(scenarios){
    var $select = $('#scenarioSelect');
    var currentVal = $select.val();
    $select.html('');
    scenarios.forEach(function(s){
      $select.append($('<option></option>').attr({ value: s.id, title: s.description || '' }).text(s.name).data('desc', s.description || ''));
    });
    if(currentVal) $select.val(currentVal);
    showScenarioSelectDesc();
  });
}
if(APP_MODE === 'control') loadScenariosList();

$( "#launchScenarioButton" ).on( "click", function(){
  var id = parseInt($('#scenarioSelect').val(), 10);
  if(buzzSocket && id) buzzSocket.emit('launch-scenario', id);
  autoFullscreenOnGesture(true); // le clic sur "Lancer" est un geste valide pour le plein ecran
});

// ---- Plein ecran automatique (tablette/smartphone, ecran gestionnaire) ----
// Active au lancement du scenario (clic sur "Lancer"), ou au premier appui suivant
// si la page a ete rechargee en cours de partie. Reglage memorise dans la barre
// laterale (defaut : active). Une seule tentative par chargement de page.
var FS_PREF_KEY = 'autoFullscreen';
var fsAttempted = false;
function fsSupported(){ var el = document.documentElement; return !!(el.requestFullscreen || el.webkitRequestFullscreen); }
function fsActive(){ return !!(document.fullscreenElement || document.webkitFullscreenElement); }
function fsTouchDevice(){ return !!(window.matchMedia && window.matchMedia('(pointer: coarse)').matches); }
function fsPreferred(){ try { return localStorage.getItem(FS_PREF_KEY) !== '0'; } catch(e){ return true; } }
function fsEnter(){
  var el = document.documentElement;
  var request = el.requestFullscreen || el.webkitRequestFullscreen;
  if(!request) return Promise.resolve(false);
  try { return Promise.resolve(request.call(el)).then(function(){ return true; }, function(){ return false; }); }
  catch(e){ return Promise.resolve(false); }
}
function autoFullscreenOnGesture(gameStartingNow){
  if(APP_MODE !== 'control' || fsAttempted || !fsPreferred() || !fsSupported() || !fsTouchDevice() || fsActive()) return;
  var started = gameStartingNow || !!(lastBuzzState && lastBuzzState.game && lastBuzzState.game.hasScenario);
  if(!started) return;
  fsAttempted = true;
  fsEnter().then(function(ok){
    if(ok) showToast('Plein écran activé. Vous pouvez le désactiver avec « Plein écran automatique » dans la barre latérale.', 'success');
  });
}
// ---- Menu de l'ecran gestionnaire (a cote du nombre de telephones connectes) ----
// Ouvre/ferme le menu ; se ferme au clic ailleurs, sur Echap, et apres le choix d'une action
// (les interrupteurs "Mode repetition" / "Plein ecran" le laissent ouvert pour voir leur etat).
function setAppMenuOpen(open){
  $('#appMenu').prop('hidden', !open);
  $('#appMenuButton').attr('aria-expanded', String(open));
}
if(APP_MODE === 'control'){
  $('#appMenuButton').on('click', function(e){
    e.stopPropagation();
    var willOpen = $('#appMenu').prop('hidden');
    setAppMenuOpen(willOpen);
    if(willOpen) $('#appMenu .sact').filter(':visible').first().trigger('focus');
  });
  $(document).on('click', function(e){
    if($('#appMenu').prop('hidden')) return;
    var $target = $(e.target);
    if($target.closest('#appMenuButton').length) return;
    // clic sur une action (bouton) : on ferme ; clic sur un interrupteur ou dans le vide du menu : on laisse ouvert
    if($target.closest('#appMenu button.sact').length || !$target.closest('#appMenu').length) setAppMenuOpen(false);
  });
  $(document).on('keydown', function(e){
    if(e.key === 'Escape' && !$('#appMenu').prop('hidden')){
      setAppMenuOpen(false);
      $('#appMenuButton').trigger('focus');
    }
  });
}

if(APP_MODE === 'control'){
  document.addEventListener('click', function(){ autoFullscreenOnGesture(false); }, true);
  if(fsSupported() && fsTouchDevice()){
    $('#autoFullscreenRow').prop('hidden', false);
    $('#autoFullscreenCheckbox').prop('checked', fsPreferred()).on('change', function(){
      var on = $(this).is(':checked');
      try { localStorage.setItem(FS_PREF_KEY, on ? '1' : '0'); } catch(e){}
      if(on){
        fsAttempted = false;
        if(lastBuzzState && lastBuzzState.game && lastBuzzState.game.hasScenario && !fsActive()){ fsAttempted = true; fsEnter(); }
      } else {
        var exit = document.exitFullscreen || document.webkitExitFullscreen;
        if(exit && fsActive()){ try { Promise.resolve(exit.call(document)).catch(function(){}); } catch(e){} }
      }
    });
  }
}

$( "#closeGameButton" ).on( "click", function(){
  confirmAction('Clôturer la partie ? Le classement final sera enregistré dans l\'historique et affiché sur le display, puis les équipes seront effacées et vous reviendrez à l\'accueil.', function(){
    if(!buzzSocket || !buzzSocket.connected){ showToast('Serveur injoignable : la partie n\'est pas clôturée.', 'error'); return; }
    buzzSocket.emit('close-game', function(res){
      if(!res || !res.ok) showToast('Rien à clôturer : aucune partie en cours.', 'error');
      else showToast(res.archived ? 'Partie clôturée : classement final affiché sur l\'écran géant. Choisissez un scénario pour recommencer.' : 'Partie clôturée (aucune équipe, rien à enregistrer).', 'success');
    });
  });
});

// Musique des telephones : interrupteur du menu, bouton global (titre « Équipes ») et icone par equipe.
// Mise a jour par attributs/texte uniquement (les lignes d'equipe sont reconstruites ailleurs : voir buildTeamRowHtml).
function renderPhoneMute(state){
  phoneMuteView = { enabled: state.phoneMusicEnabled !== false, all: !!state.phoneMuteAll, teams: state.phoneMutedTeams || [] };
  $('#phoneMusicEnabledCheckbox').prop('checked', phoneMuteView.enabled);
  var teams = state.teams || [];
  var allMuted = teams.length > 0 && teams.every(function(t){ return isPhoneTeamMuted(t); });
  $('#phoneMuteAllBtn').prop('hidden', !phoneMuteView.enabled).attr('aria-pressed', String(allMuted)).text(allMuted ? '🔇' : '🔊');
  $('#listOfTeam .teamPhoneBtn').each(function(){
    var m = isPhoneTeamMuted($(this).closest('.team').data('team'));
    $(this).prop('hidden', !phoneMuteView.enabled).attr('aria-pressed', String(m)).text(m ? '🔇' : '🔊');
  });
}
$('#phoneMusicEnabledCheckbox').on('change', function(){
  if(buzzSocket) buzzSocket.emit('set-phone-music-enabled', $(this).is(':checked'));
});
$('#phoneMuteAllBtn').on('click', function(){
  if(buzzSocket) buzzSocket.emit('set-phone-mute', { muted: $(this).attr('aria-pressed') !== 'true' });
});
$(document).on('click', '.teamPhoneBtn', function(e){
  e.stopPropagation(); // ne pas ouvrir le modal de points
  if(buzzSocket) buzzSocket.emit('set-phone-mute', { team: $(this).closest('.team').data('team'), muted: $(this).attr('aria-pressed') !== 'true' });
});

$( "#rehearsalModeCheckbox" ).on( "change", function(){
  var enabled = $(this).is(':checked');
  if(buzzSocket) buzzSocket.emit('set-rehearsal-mode', enabled);
  showToast(enabled ? 'Mode répétition activé : rien ne sera enregistré.' : 'Mode répétition désactivé.', enabled ? 'info' : 'success');
});
$( "#prevQuestionButton" ).on( "click", function(){ if(buzzSocket && APP_MODE === 'control') buzzSocket.emit('prev-question'); });
$( "#nextQuestionButton" ).on( "click", function(){ if(buzzSocket && APP_MODE === 'control') buzzSocket.emit('next-question'); });
$( "#startEpreuveButton" ).on( "click", function(){ if(buzzSocket && APP_MODE === 'control') buzzSocket.emit('start-epreuve'); });

// ---- Atelier : epreuves, questions et scenarios ----
// Un seul espace plein ecran (#atelierModal) a deux onglets. Tout s'enregistre
// automatiquement (voir atScheduleSave) : pas de bouton "Enregistrer".
let currentEpreuveId = null;
let currentEpreuves = [];
let currentQuestionId = null;
var atCat = 'all';
var atOnlyIncomplete = false;
var atPlayedAt = {}, atScPlayedAt = {};   // nom d'epreuve -> derniere partie (ms)
function lastPlayed(name){ var t = atPlayedAt[name]; return t ? new Date(t).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' }) : ''; }
function loadPlayHistory(){
  return fetch(BUZZ_SERVER_URL + '/api/games').then(function(r){ return r.json(); }).then(function(games){
    atPlayedAt = {}; atScPlayedAt = {};
    (games || []).forEach(function(g){
      if(g.scenario_name && (!atScPlayedAt[g.scenario_name] || (g.started_at || 0) > atScPlayedAt[g.scenario_name].at)) atScPlayedAt[g.scenario_name] = { at: g.started_at || 0, teams: (g.teams || []).length, winner: (g.teams || []).slice().sort(function(a, b){ return b.score - a.score; })[0] };
      (g.epreuves_played || []).forEach(function(n){ var name = typeof n === 'string' ? n : (n && n.name); if(name && (!atPlayedAt[name] || (g.started_at || 0) > atPlayedAt[name])) atPlayedAt[name] = g.started_at || 0; });
    });
  }).catch(function(){ atPlayedAt = {}; atScPlayedAt = {}; });
}
var atEpSort = '', atTagSel = '';
function renderTagFilter(){
  var all = {}; currentEpreuves.forEach(function(e){ epTags(e).forEach(function(t){ all[t.toLowerCase()] = t; }); });
  var keys = Object.keys(all).sort();
  if(atTagSel && !all[atTagSel]) atTagSel = '';
  $('#atTagFilter').prop('hidden', !keys.length).html(keys.map(function(k){ return '<button type="button" class="atChip" data-tag="' + escapeHtml(k) + '" aria-pressed="' + (k === atTagSel) + '">#' + escapeHtml(all[k]) + '</button>'; }).join(''));
}
$('#atTagFilter').on('click', '.atChip', function(){ var k = $(this).attr('data-tag'); atTagSel = atTagSel === k ? '' : k; renderTagFilter(); renderEpreuvesList(); });
function completionRing(e, miss){
  var n = e.questions.length; if(!n) return '<span class="atRing atRingEmpty" title="Aucune question">–</span>';
  var pct = Math.round((n - miss) * 100 / n);
  return '<span class="atRing' + (miss ? ' atRingWarn' : ' atRingOk') + '" style="--p:' + pct + '" title="' +
    (miss ? plural(miss, 'réponse manquante', 'réponses manquantes') : 'Toutes les réponses sont renseignées') + '">' + (miss ? miss : '✓') + '</span>';
}
var atPreviewMode = 'display';
var atOpts = [];      // choix QCM en cours d'edition (peut contenir des lignes vides)
var atCorrect = -1;   // index de la bonne reponse dans atOpts

var CATEGORY_ICONS = { cinema: '🎬', musique: '🎵', culture_g: '🧠', culture_e: '🌍' };
var CATEGORY_LABELS = { cinema: 'Cinéma', musique: 'Musique', culture_g: 'Culture G', culture_e: 'Culture E' };
var RESPONSE_LABELS = { buzzer: 'Buzzer', qcm: 'QCM', direct: 'Réponse directe' };

// ---- Modes de jeu (voir server/gamemodes.js) : formulaire partage entre l'epreuve et la surcharge par scenario ----
var MODE_LABELS = {
  classic: 'Classique', allfriends: 'Tous copains', timecounts: 'Le temps compte',
  bestwins: 'Que le meilleur gagne', ranking: 'Classement', suddendeath: 'Mort subite'
};
var MODE_HELP = {
  classic: 'Points saisis à la main par l\'animateur (comportement habituel).',
  allfriends: 'Toutes les équipes qui répondent juste gagnent les points de la question.',
  timecounts: 'Les points dépendent de la vitesse de réponse : tout le monde peut en gagner.',
  bestwins: 'Seule la première équipe à répondre juste marque ; chaque mauvaise réponse fait perdre des points.',
  ranking: 'Points selon l\'ordre des bonnes réponses : 1er, 2e, puis les autres.',
  suddendeath: 'La première équipe qui prend la main la garde tant qu\'elle répond juste et dans les temps.'
};
var MODES_BY_TYPE = {
  buzzer: ['classic', 'timecounts', 'bestwins', 'suddendeath'],
  qcm: ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking'],
  direct: ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking']
};
function modeNum(path, label, hint){
  return '<div><label class="atLbl">' + label + (hint ? ' <small>' + hint + '</small>' : '') + '<input type="number" class="form-control form-control-sm" data-m="' + path + '"></label></div>';
}
function modeFormHtml(){
  var options = Object.keys(MODE_LABELS).map(function(k){ return '<option value="' + k + '">' + MODE_LABELS[k] + '</option>'; }).join('');
  var presetOptions = '<option value="">Choisir un modèle…</option>' + Object.keys(MODE_PRESETS).map(function(k){ return '<option value="' + k + '">' + MODE_PRESETS[k].label + '</option>'; }).join('');
  return '<div class="atModeForm">' +
    '<label class="atLbl">Modèle prêt à l\'emploi <small>(remplit les réglages ci-dessous, modifiables ensuite)</small><select class="form-select form-select-sm" data-preset>' + presetOptions + '</select></label>' +
    '<label class="atLbl">Mode de jeu<select class="form-select form-select-sm" data-m="mode">' + options + '</select></label>' +
    '<div class="atHelp" data-m-help></div>' +
    '<div class="atTwo" data-m-for="timecounts">' + modeNum('timeFloorPct', 'Points restants au bout du temps', '(%)') + modeNum('timeWindow', 'Durée de référence', '(s, si pas de temps limité)') + '</div>' +
    '<div data-m-for="bestwins">' + modeNum('penalty', 'Points perdus par mauvaise réponse') + '</div>' +
    '<div class="atTwo" data-m-for="ranking">' + modeNum('rank1', 'Points du 1er') + modeNum('rank2', 'Points du 2e') + modeNum('rankOthers', 'Points des suivants') + '</div>' +
    '<div class="atLbl atModeOpts">Options cumulables</div>' +
    '<label class="atCheck"><input type="checkbox" data-m="joker.enabled"> Joker <small>(points multipliés, avec annonce du thème)</small></label>' +
    '<div class="atTwo atSub" data-m-sub="joker.enabled">' + modeNum('joker.multiplier', 'Multiplicateur') + modeNum('joker.count', 'Jokers par équipe') +
      '<div><label class="atLbl">Valable pour<select class="form-select form-select-sm" data-m="joker.scope"><option value="scenario">Tout le scénario</option><option value="epreuve">Cette épreuve</option></select></label></div></div>' +
    '<label class="atCheck"><input type="checkbox" data-m="bet.enabled"> Pari <small>(exclut le joker ; mise de 1, 5, 10 ou 50 points : on gagne la mise seule si juste, on la perd sinon ; sans mise, aucun point)</small></label>' +
    '<div class="atSub" data-m-sub="decision">' + modeNum('decisionSeconds', 'Temps pour décider du joker / pari', '(s, 0 = l\'animateur révèle à la main)') +
      '<label class="atCheck"><input type="checkbox" data-m="revealWhenAllDecided"> Révéler dès que toutes les équipes ont choisi</label>' +
      '<div class="atHelp">⚠ Joker et pari demandent une <b>annonce du thème</b> sur chaque question (champ « Annonce » de l\'éditeur).</div></div>' +
    '<label class="atCheck"><input type="checkbox" data-m="elimination.enabled"> Éliminatoire <small>(une faute coûte une vie)</small></label>' +
    '<div class="atTwo atSub" data-m-sub="elimination.enabled">' + modeNum('elimination.lives', 'Vies par équipe') + modeNum('elimination.bonus', 'Bonus de la dernière équipe') + '</div>' +
    '<label class="atCheck"><input type="checkbox" data-m="chain.enabled"> Chaîne de bonnes réponses <small>(x1, x2, x3…)</small></label>' +
    '<div class="atSub" data-m-sub="chain.enabled">' + modeNum('chain.cap', 'Multiplicateur maximum') + '</div>' +
    '<label class="atCheck"><input type="checkbox" data-m="catchup.enabled"> Rattrapage <small>(bonus pour les équipes en retard)</small></label>' +
    '<div class="atTwo atSub" data-m-sub="catchup.enabled">' + modeNum('catchup.maxBonusPct', 'Bonus maximum', '(%)') +
      '<div><label class="atCheck atTop"><input type="checkbox" data-m="catchup.onlyLast"> Seulement la dernière équipe</label></div>' +
      '<div><label class="atCheck"><input type="checkbox" data-m="catchup.visible"> Montrer le bonus aux équipes <small>(sinon discret)</small></label></div></div>' +
    '<div class="atLbl atModeOpts">Plafonds et suspense</div>' +
    '<div class="atTwo">' + modeNum('capPerQuestion', 'Gain maximum par question', '(0 = aucun)') + modeNum('capPerEpreuve', 'Gain maximum par épreuve', '(0 = aucun, hors paris)') + '</div>' +
    '<label class="atCheck"><input type="checkbox" data-m="hidePanel"> Masquer sur le projecteur l\'encadré du mode (équipes, mises, vies…) <small>(l\'animateur le voit toujours)</small></label>' +
    '<label class="atCheck"><input type="checkbox" data-m="hideNote"> Masquer sur le projecteur la note / anecdote sous la bonne réponse</label>' +
    '<label class="atCheck"><input type="checkbox" data-m="hideScores"> Masquer les scores aux équipes et au projecteur pendant l\'épreuve <small>(le bilan les révèle)</small></label>' +
    '<div class="atRulesLine" data-m-rules></div>' +
    '<details class="atModeSim"><summary>🧪 Simuler un cas (aperçu des points)</summary>' +
      '<div class="atSimBody"><label class="atLbl">Points de la question <input type="number" class="form-control form-control-sm" data-sim-points value="10" min="0"></label>' +
      '<table class="atSimTable"><thead><tr><th>Équipe</th><th>Score</th><th>Réponse</th><th>Temps (s)</th><th>Joker</th><th>Mise</th><th>Résultat</th></tr></thead><tbody>' +
      [['A', 50, 'correct', 3], ['B', 30, 'correct', 8], ['C', 10, 'wrong', 5]].map(function(r){
        return '<tr data-sim-row><td><input data-sim="name" value="' + r[0] + '" maxlength="12"></td><td><input type="number" data-sim="score" value="' + r[1] + '" min="0"></td>' +
          '<td><select data-sim="outcome"><option value="correct"' + (r[2] === 'correct' ? ' selected' : '') + '>juste</option><option value="wrong"' + (r[2] === 'wrong' ? ' selected' : '') + '>fausse</option><option value="none">aucune</option></select></td>' +
          '<td><input type="number" data-sim="seconds" value="' + r[3] + '" min="0"></td><td><input type="checkbox" data-sim="joker"></td><td><input type="number" data-sim="bet" value="0" min="0"></td>' +
          '<td class="atSimOut" data-sim-out></td></tr>';
      }).join('') + '</tbody></table></div></details>' +
    '</div>';
}
function mGet(obj, path){ return path.split('.').reduce(function(o, k){ return o ? o[k] : undefined; }, obj); }
function mSet(obj, path, v){
  var keys = path.split('.'), last = keys.pop(), o = obj;
  keys.forEach(function(k){ o[k] = o[k] || {}; o = o[k]; });
  o[last] = v;
}
// Joker et pari sont exclusifs : cocher l'un decoche l'autre (en capture, avant la lecture du formulaire).
document.addEventListener('change', function(ev){
  var key = ev.target.getAttribute && ev.target.getAttribute('data-m');
  if((key !== 'joker.enabled' && key !== 'bet.enabled') || !ev.target.checked) return;
  $(ev.target).closest('.atModeForm').find('[data-m="' + (key === 'joker.enabled' ? 'bet.enabled' : 'joker.enabled') + '"]').prop('checked', false);
}, true);
function modeRefresh($root, responseType){
  var allowed = MODES_BY_TYPE[responseType] || Object.keys(MODE_LABELS);
  var $mode = $root.find('[data-m="mode"]');
  $mode.find('option').each(function(){ $(this).prop('disabled', allowed.indexOf(this.value) === -1); });
  if(allowed.indexOf($mode.val()) === -1) $mode.val('classic');
  var mode = $mode.val();
  $root.find('[data-m-for]').each(function(){ $(this).prop('hidden', $(this).attr('data-m-for') !== mode); });
  $root.find('[data-m-help]').text(MODE_HELP[mode] || '');
  $root.find('[data-m-sub]').each(function(){
    var key = $(this).attr('data-m-sub');
    var on = key === 'decision'
      ? ($root.find('[data-m="joker.enabled"]').is(':checked') || $root.find('[data-m="bet.enabled"]').is(':checked'))
      : $root.find('[data-m="' + key + '"]').is(':checked');
    $(this).prop('hidden', !on);
  });
}
function modeFill($root, settings, responseType){
  settings = settings || {};
  $root.find('[data-m]').each(function(){
    var v = mGet(settings, $(this).attr('data-m'));
    if(this.type === 'checkbox') this.checked = !!v; else $(this).val(v === undefined ? '' : v);
  });
  modeRefresh($root, responseType);
}
function modeRead($root){
  var out = {};
  $root.find('[data-m]').each(function(){
    var v = this.type === 'checkbox' ? this.checked : (this.type === 'number' ? parseFloat(this.value) : this.value);
    mSet(out, $(this).attr('data-m'), v);
  });
  return out;
}
function modePaths($root){ return $root.find('[data-m]').map(function(){ return $(this).attr('data-m'); }).get(); }
function modeIsActive(settings){
  return !!(settings && (settings.mode !== 'classic' || (settings.joker && settings.joker.enabled) || (settings.bet && settings.bet.enabled) ||
    (settings.elimination && settings.elimination.enabled) || (settings.chain && settings.chain.enabled) || (settings.catchup && settings.catchup.enabled)));
}
function modeNeedsAnnounce(settings){ return !!(settings && ((settings.joker && settings.joker.enabled) || (settings.bet && settings.bet.enabled))); }
// Etiquette courte : "Tous copains + joker + pari".
function modeSummary(settings){
  if(!modeIsActive(settings)) return '';
  var parts = [];
  if(settings.mode !== 'classic') parts.push(MODE_LABELS[settings.mode]);
  if(settings.joker && settings.joker.enabled) parts.push('joker');
  if(settings.bet && settings.bet.enabled) parts.push('pari');
  if(settings.elimination && settings.elimination.enabled) parts.push('éliminatoire');
  if(settings.chain && settings.chain.enabled) parts.push('chaîne');
  if(settings.catchup && settings.catchup.enabled) parts.push('rattrapage');
  return parts.join(' + ');
}
// Reglages effectifs d'une etape de scenario : ceux de l'epreuve, surcharges champ par champ.
function effectiveModeSettings(step, e){
  var base = JSON.parse(JSON.stringify(e.mode_settings || {}));
  var over = step && step.mode_override;
  if(over) Object.keys(over).forEach(function(k){
    if(over[k] && typeof over[k] === 'object') base[k] = $.extend({}, base[k], over[k]); else base[k] = over[k];
  });
  return base;
}
// Surcharge = uniquement les champs du formulaire qui different des reglages de l'epreuve (null si aucun).
function diffModeOverride($panel, baseSettings){
  var full = modeRead($panel), out = {};
  modePaths($panel).forEach(function(path){
    var a = mGet(full, path), b = mGet(baseSettings, path);
    if(typeof a === 'number' && isNaN(a)) return;
    if(a !== b) mSet(out, path, a);
  });
  return Object.keys(out).length ? out : null;
}
$(function(){ $('#epreuveModeBlock').html(modeFormHtml()); });
// Icone visuelle associee a la categorie d'une epreuve, reutilisee dans l'atelier
// et dans le menu de choix des epreuves.
function normCategory(category){
  var c = String(category || '').toLowerCase();
  return CATEGORY_LABELS.hasOwnProperty(c) ? c : 'cinema';
}
function categoryIcon(category){
  return CATEGORY_ICONS[normCategory(category)];
}

// ---- Enregistrement automatique ----
var atPending = {};
var atInflight = 0;
function atStatus(text){ $('#atelierSaveStatus').text(text); }
function atApi(method, url, body){
  return fetch(BUZZ_SERVER_URL + url, {
    method: method, headers: {'Content-Type':'application/json'}, body: body ? JSON.stringify(body) : undefined
  }).then(function(r){ if(!r.ok) throw new Error('HTTP ' + r.status); return r.json(); });
}
function atRun(fn){
  atInflight++;
  atStatus('Enregistrement…');
  return Promise.resolve().then(fn).then(function(){
    atInflight--;
    if(!atInflight && !Object.keys(atPending).length) atStatus('Enregistré');
  }).catch(function(){
    atInflight--;
    atStatus('Échec de l\'enregistrement');
    showToast('Enregistrement impossible.', 'error');
  });
}
function atScheduleSave(key, fn){
  if(atPending[key]) clearTimeout(atPending[key].t);
  atStatus('Modifications en attente…');
  atPending[key] = { fn: fn, t: setTimeout(function(){
    var p = atPending[key]; delete atPending[key]; atRun(p.fn);
  }, 700) };
}
function atFlush(){
  return Promise.all(Object.keys(atPending).map(function(key){
    var p = atPending[key]; clearTimeout(p.t); delete atPending[key];
    return atRun(p.fn);
  }));
}

function loadEpreuves(){
  return fetch(BUZZ_SERVER_URL + '/api/epreuves').then(function(r){ return r.json(); }).then(function(list){
    currentEpreuves = list;
    return list;
  });
}
function curEpreuve(){ return currentEpreuves.find(function(e){ return e.id === currentEpreuveId; }) || null; }
function curQuestion(){
  var e = curEpreuve();
  return e ? (e.questions.find(function(q){ return q.id === currentQuestionId; }) || null) : null;
}
// Une question a une reponse si l'animateur en a une (ou, en QCM, une bonne option).
function qHasAnswer(e, q){
  if(e.response_type === 'qcm' && q.qcm_correct_index != null && q.qcm_options && q.qcm_options[q.qcm_correct_index]) return true;
  return !!(q.host_note || '').trim();
}
// Joker / pari : chaque question doit annoncer son theme (sinon les equipes ne peuvent pas decider).
function missingTeasers(e){ return e.questions.filter(function(q){ return !(q.teaser || '').trim(); }).length; }
function missingAnswers(e){ return e.questions.filter(function(q){ return !qHasAnswer(e, q); }).length; }
function questionLabel(q, i){
  return q.text ? q.text
    : (q.audio_path ? '🎵 ' + q.audio_path.split('/').pop()
    : (q.media_url ? '🎵 ' + q.media_url.replace(/^https?:\/\/(www\.)?/, '')
    : q.video_path ? '🎬 ' + q.video_path.split('/').pop()
    : (q.images.length ? '🖼 ' + q.images.length + ' image(s)' : 'Question ' + (i + 1))));
}
function plural(n, one, many){ return n + ' ' + (n === 1 ? one : (many || one + 's')); }

// ---- Bibliotheque d'epreuves ----
function renderEpreuvesList(){
  renderTagFilter();
  var $list = $('#epreuvesList');
  var query = ($('#epreuveSearchInput').val() || '').trim().toLowerCase();
  var filtered = currentEpreuves.filter(function(e){
    return (atCat === 'all' || normCategory(e.category) === atCat) && e.name.toLowerCase().indexOf(query) !== -1 &&
      (!atOnlyIncomplete || missingAnswers(e) > 0) && (!atTagSel || epTags(e).some(function(t){ return t.toLowerCase() === atTagSel; }));
  });
  if(atEpSort){
    var played = function(e){ return atPlayedAt[e.name] || 0; };
    filtered = filtered.slice().sort(function(a, b){
      if(atEpSort === 'name') return a.name.localeCompare(b.name, 'fr');
      if(atEpSort === 'todo') return missingAnswers(b) - missingAnswers(a);
      if(atEpSort === 'recent') return played(b) - played(a);
      if(atEpSort === 'never') return played(a) - played(b);
      return 0;
    });
  }
  if(!filtered.length){
    $list.html('<li class="atNone">Aucune épreuve ne correspond.</li>');
    return;
  }
  $list.html(filtered.map(function(e){
    var miss = missingAnswers(e);
    return '<li tabindex="0" data-id="' + e.id + '"' + (e.id === currentEpreuveId ? ' aria-current="true"' : '') + '>' +
      '<span class="atDot c-' + normCategory(e.category) + '"></span>' +
      '<div><div class="atName">' + escapeHtml(e.name) + '</div><div class="atMeta">' + CATEGORY_LABELS[normCategory(e.category)] + ' · ' + RESPONSE_LABELS[e.response_type] + (modeIsActive(e.mode_settings) ? ' · 🎮 ' + escapeHtml(modeSummary(e.mode_settings)) : '') + (scenariosUsing(e.id).length ? ' · dans ' + plural(scenariosUsing(e.id).length, 'scénario') : '') + (lastPlayed(e.name) ? ' · joué le ' + lastPlayed(e.name) : (Object.keys(atPlayedAt).length ? ' · jamais jouée' : '')) + '</div>' + (e.description ? '<div class="atDesc">' + escapeHtml(e.description) + '</div>' : '') + '</div>' +
      '<span class="atCnt">' + completionRing(e, miss) + '<span>' + e.questions.length + ' q.</span></span></li>';
  }).join(''));
}
$('#epreuvesList').on('click keydown', 'li[data-id]', function(ev){
  if(ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
  ev.preventDefault();
  var id = parseInt($(this).attr('data-id'), 10);
  atFlush().then(function(){ selectEpreuve(id); });
});
$('#epreuveSearchInput').on('input', renderEpreuvesList);
$('#atEpSort').on('change', function(){ atEpSort = $(this).val(); renderEpreuvesList(); });
$('#atOnlyIncomplete').on('change', function(){ atOnlyIncomplete = this.checked; renderEpreuvesList(); });
$('#atCatFilter').on('click', '.atChip', function(){
  atCat = $(this).attr('data-c');
  $('#atCatFilter .atChip').attr('aria-pressed', 'false');
  $(this).attr('aria-pressed', 'true');
  renderEpreuvesList();
});

// ---- Epreuve selectionnee ----
function selectEpreuve(id, questionId){
  currentEpreuveId = id;
  var e = curEpreuve();
  $('#atEpMain, #atEditor').prop('hidden', !e);
  $('#atEpEmpty').prop('hidden', !!e);
  if(!e){ renderEpreuvesList(); return; }
  currentQuestionId = questionId != null ? questionId : (e.questions.length ? e.questions[0].id : null);
  fillEpreuveSettings(e);
  if(atTableMode) setTimeout(function(){ setTableMode(true); }, 0);
  renderEpreuveHeader();
  renderQuestionsList();
  renderQuestionEditor();
  renderEpreuvesList();
}
function epTags(e){
  var t = e.tags;
  if(typeof t === 'string'){ try { t = JSON.parse(t); } catch(err){ t = t.split(','); } }
  return Array.isArray(t) ? t : [];
}
function fillEpreuveSettings(e){
  $('#epreuveTagsInput').val(epTags(e).join(', '));
  $('#epreuveNameInput').val(e.name);
  $('#epreuveResponseTypeInput').val(e.response_type);
  $('#epreuveCategoryInput').val(normCategory(e.category));
  $('#epreuveDefaultPointsInput').val(e.default_points);
  $('#epreuveTimerSecondsInput').val(e.timer_enabled ? e.timer_seconds : 0);
  $('#epreuveHostNoteInput').val(e.host_note || '');
  $('#epreuveDescriptionInput').val(e.description || '');
  modeFill($('#epreuveModeBlock'), e.mode_settings, e.response_type);
}
function renderEpreuveHeader(){
  var e = curEpreuve(); if(!e) return;
  var miss = missingAnswers(e);
  $('#atEpTitle').text(e.name || 'Sans nom');
  var $d = $('#atEpDescEdit'); if(!$d.is(':focus')) $d.val(e.description || ''); atAutoGrow($d[0]);
  $('#atEpTags').html(
    '<span class="atTag"><span class="atDot c-' + normCategory(e.category) + '"></span>' + CATEGORY_LABELS[normCategory(e.category)] + '</span>' +
    '<span class="atTag at-' + e.response_type + '">' + RESPONSE_LABELS[e.response_type] + '</span>' +
    epTags(e).map(function(t){ return '<span class="atTag atLabel">#' + escapeHtml(t) + '</span>'; }).join('') +
    '<span class="atTag">' + e.default_points + ' pts</span>' +
    '<span class="atTag">' + (e.timer_enabled ? e.timer_seconds + ' s' : 'sans limite') + '</span>' +
    (modeIsActive(e.mode_settings) ? '<span class="atTag atMode">🎮 ' + escapeHtml(modeSummary(e.mode_settings)) + '</span>' : '') +
    (modeNeedsAnnounce(e.mode_settings) && missingTeasers(e) ? '<span class="atTag atWarn">' + plural(missingTeasers(e), 'annonce manquante', 'annonces manquantes') + '</span>' : '') +
    (miss ? '<span class="atTag atWarn">' + plural(miss, 'réponse manquante', 'réponses manquantes') + '</span>' : '') +
    (Object.keys(duplicateQuestions(e)).length ? '<span class="atTag atWarn">⚠ doublons possibles</span>' : '') +
    (lastPlayed(e.name) ? '<span class="atTag">joué le ' + lastPlayed(e.name) + '</span>' : ''));
}
function atAutoGrow(t){ if(!t) return; t.style.height = 'auto'; t.style.height = Math.min(120, t.scrollHeight) + 'px'; }
$('#atEpDescEdit').on('input', function(){
  atAutoGrow(this);
  $('#epreuveDescriptionInput').val(this.value);
  onEpreuveSettingsInput();
});
$('#atToggleSettings').on('click', function(){
  var open = $('#epreuveForm').prop('hidden');
  $('#epreuveForm').prop('hidden', !open);
  $(this).attr('aria-expanded', String(open));
});

function epreuvePayload(e){
  return { name: e.name, response_type: e.response_type, category: normCategory(e.category), default_points: e.default_points,
    timer_enabled: !!e.timer_enabled, timer_seconds: e.timer_seconds || 30, host_note: e.host_note || '', description: e.description || '', mode_settings: e.mode_settings, tags: epTags(e) };
}
function onEpreuveSettingsInput(){
  var e = curEpreuve(); if(!e) return;
  var typeChanged = $('#epreuveResponseTypeInput').val() !== e.response_type;
  var seconds = parseInt($('#epreuveTimerSecondsInput').val(), 10) || 0;
  e.name = $('#epreuveNameInput').val().trim() || e.name;
  e.response_type = $('#epreuveResponseTypeInput').val();
  e.category = $('#epreuveCategoryInput').val();
  e.default_points = parseInt($('#epreuveDefaultPointsInput').val(), 10) || 10;
  e.timer_enabled = seconds > 0 ? 1 : 0;
  if(seconds > 0) e.timer_seconds = seconds;
  e.host_note = $('#epreuveHostNoteInput').val().trim();
  e.description = $('#epreuveDescriptionInput').val().trim();
  e.tags = $('#epreuveTagsInput').val().split(',').map(function(t){ return t.trim(); }).filter(Boolean).slice(0, 12);
  modeRefresh($('#epreuveModeBlock'), e.response_type);
  e.mode_settings = modeRead($('#epreuveModeBlock'));
  renderEpreuveHeader();
  renderEpreuvesList();
  renderPreview();
  if(typeChanged){ renderQuestionsList(); renderQuestionEditor(); }
  var id = e.id;
  atScheduleSave('ep' + id, function(){ return atApi('PUT', '/api/epreuves/' + id, epreuvePayload(e)); });
}
$('#epreuveForm').on('input change', 'input, select, textarea', onEpreuveSettingsInput);

$('#newEpreuveButton').on('click', function(){
  atFlush().then(function(){
    return atApi('POST', '/api/epreuves', { name: 'Nouvelle épreuve', response_type: 'buzzer', category: 'cinema', default_points: 10, timer_enabled: false, timer_seconds: 30 });
  }).then(function(res){
    return loadEpreuves().then(function(){
      atCat = 'all'; $('#atCatFilter .atChip').attr('aria-pressed', 'false').first().attr('aria-pressed', 'true');
      $('#epreuveSearchInput').val('');
      selectEpreuve(res.id);
      $('#epreuveForm').prop('hidden', false);
      $('#atToggleSettings').attr('aria-expanded', 'true');
      $('#epreuveNameInput').trigger('focus').trigger('select');
    });
  });
});

var EPREUVE_TEMPLATES = {
  blindtest: { name: 'Nouveau blind test', response_type: 'buzzer', category: 'musique', default_points: 10, timer_enabled: true, timer_seconds: 30, description: 'Blind test : écoutez l\'extrait et trouvez artiste et titre. Glissez vos fichiers audio ou collez des liens YouTube / Spotify.' },
  image: { name: 'Nouvelle image à deviner', response_type: 'buzzer', category: 'cinema', default_points: 10, timer_enabled: true, timer_seconds: 30, description: 'Une image par question : glissez-les sur la liste pour créer une question par image.' },
  whosaid: { name: 'Qui l\'a dit ?', response_type: 'direct', category: 'culture_g', default_points: 10, timer_enabled: false, timer_seconds: 30, description: 'Une citation par question, les équipes répondent avec le nom de l\'auteur ou du personnage.' },
  qcm: { name: 'Nouveau quiz QCM', response_type: 'qcm', category: 'culture_g', default_points: 10, timer_enabled: true, timer_seconds: 20, description: 'Questions à choix multiples, la correction est automatique.' }
};
$('#atelierModal').on('click', '[data-template]', function(){
  var tpl = EPREUVE_TEMPLATES[$(this).attr('data-template')]; if(!tpl) return;
  atFlush().then(function(){ return atApi('POST', '/api/epreuves', tpl); }).then(function(res){
    return loadEpreuves().then(function(){
      atCat = 'all'; $('#atCatFilter .atChip').attr('aria-pressed', 'false').first().attr('aria-pressed', 'true'); $('#epreuveSearchInput').val('');
      selectEpreuve(res.id); $('#epreuveForm').prop('hidden', false); $('#atToggleSettings').attr('aria-expanded', 'true');
      $('#epreuveNameInput').trigger('focus').trigger('select');
    });
  });
});
$('#deleteEpreuveButton').on('click', function(){
  var e = curEpreuve(); if(!e) return;
  var used = scenariosUsing(e.id);
  confirmAction('Supprimer l\'épreuve « ' + e.name + ' » et toutes ses questions ?' + (used.length ? ' Elle est utilisée dans ' + plural(used.length, 'scénario') + ' (' + used.map(function(x){ return x.name; }).join(', ') + ') : elle en sera retirée.' : ''), function(){
    atRun(function(){ return atApi('DELETE', '/api/epreuves/' + e.id); }).then(function(){
      return Promise.all([loadEpreuves(), loadScenariosForAtelier()]);
    }).then(function(){
      selectEpreuve(currentEpreuves.length ? currentEpreuves[0].id : null);
      selectScenario(curScenario() ? currentScenarioId : (currentScenarios.length ? currentScenarios[0].id : null));
      loadScenariosList();
    });
  });
});

$('#duplicateEpreuveButton').on('click', function(){
  var e = curEpreuve(); if(!e) return;
  atFlush().then(function(){
    return atRun(function(){
      var payload = epreuvePayload(e); payload.name = e.name + ' (copie)';
      return atApi('POST', '/api/epreuves', payload).then(function(res){
        var chain = Promise.resolve();
        e.questions.forEach(function(q){ chain = chain.then(function(){ return atApi('POST', '/api/epreuves/' + res.id + '/questions', questionPayload(e, q)); }); });
        return chain.then(function(){ return res.id; });
      }).then(function(newId){
        return loadEpreuves().then(function(){ selectEpreuve(newId); });
      });
    });
  });
});

// ---- Liste des questions ----
var atQSearch = '';
function normKey(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, ' ').trim(); }
// Questions en doublon dans une epreuve : meme texte, ou meme reponse, ou meme fichier audio.
function duplicateQuestions(e){
  var seen = {}, out = {};
  e.questions.forEach(function(q){
    var keys = [];
    if(normKey(q.text).length > 3) keys.push('t:' + normKey(q.text));
    if(normKey(q.host_note).length > 2) keys.push('a:' + normKey(q.host_note));
    if(q.audio_path) keys.push('f:' + q.audio_path);
    keys.forEach(function(k){ if(seen[k]){ out[q.id] = true; out[seen[k]] = true; } else seen[k] = q.id; });
  });
  return out;
}
var atDurations = {};
function qMediaPath(q){ return q.audio_path || q.video_path || ''; }
function fmtDur(sec){ sec = Math.round(sec); return Math.floor(sec / 60) + ':' + ('0' + (sec % 60)).slice(-2); }
function atLoadDuration(path){
  if(!path || atDurations[path] !== undefined) return;
  atDurations[path] = null;
  var a = new Audio(); a.preload = 'metadata';
  a.addEventListener('loadedmetadata', function(){
    if(isFinite(a.duration)){ atDurations[path] = a.duration; $('#questionsList .atQDur[data-path="' + path.replace(/"/g, '') + '"]').text(fmtDur(a.duration)); }
  });
  a.src = mediaUrl(path);
}
function renderQuestionsList(){
  var e = curEpreuve(); if(!e) return;
  var $list = $('#questionsList');
  $('#atQSearchBox').prop('hidden', e.questions.length < 6);
  if(!e.questions.length){
    $list.html('<div class="atEmptyBox">Cette épreuve n\'a pas encore de question. Utilisez l\'ajout rapide ci-dessous.</div>');
    return;
  }
  var needle = atQSearch.trim().toLowerCase();
  var dups = duplicateQuestions(e);
  var rows = e.questions.map(function(q, i){
    var ans = (q.host_note || '').trim() || (q.qcm_options || [])[q.qcm_correct_index] || '';
    return { q: q, i: i, ans: ans };
  }).filter(function(r){
    if(atQFilter === 'missing' && qHasAnswer(e, r.q)) return false;
    if(/^d[123]$/.test(atQFilter) && String(r.q.difficulty || '') !== atQFilter.slice(1)) return false;
    if(atQFilter === 'dup' && !dups[r.q.id]) return false;
    if(!needle) return true;
    return (r.q.text + ' ' + r.ans + ' ' + (r.q.teaser || '') + ' ' + (r.q.audio_path || '')).toLowerCase().indexOf(needle) !== -1;
  });
  if(!rows.length){ $list.html('<div class="atEmptyBox">Aucune question ne correspond.</div>'); return; }
  $list.html(rows.map(function(r){
    var q = r.q, i = r.i, hasAnswer = qHasAnswer(e, q);
    var path = qMediaPath(q);
    var answerLine = hasAnswer ? 'Réponse : ' + escapeHtml(r.ans) : 'Réponse manquante';
    var label = (q.text || (hasAnswer && path ? r.ans : '')) ? (q.text || r.ans) : questionLabel(q, i);
    var tags = (q.difficulty ? '<span title="Difficulté">' + ['', '🟢', '🟡', '🔴'][q.difficulty] + '</span>' : '') +
      (dups[q.id] ? '<span class="atTag atWarn" title="Même question ou même réponse qu\'une autre question de l\'épreuve">⚠ doublon</span>' : '') +
      (modeNeedsAnnounce(e.mode_settings) && !(q.teaser || '').trim() ? '<span class="atTag atWarn" title="Joker / pari : cette question n\'a pas d\'annonce">⚠ annonce</span>' : '') +
      (q.media_url ? '<span class="atTag">♪ lien</span>' : '') +
      (q.video_path ? '<span class="atTag">vidéo</span>' : '') +
      (q.images.length ? '<span class="atTag">' + plural(q.images.length, 'image') + '</span>' : '');
    var player = path
      ? '<button type="button" class="atPlay" data-play="' + escapeHtml(path) + '" aria-label="Écouter" title="Écouter / arrêter">▶</button><span class="atQDur" data-path="' + escapeHtml(path) + '">' + (atDurations[path] ? fmtDur(atDurations[path]) : '') + '</span>'
      : '';
    if(path) atLoadDuration(path);
    return '<div class="atQRow" role="listitem" tabindex="0" draggable="true" data-question-id="' + q.id + '"' + (q.id === currentQuestionId ? ' aria-current="true"' : '') + '>' +
      '<span class="atGrip" title="Glisser pour réordonner">⋮⋮</span><span class="atQNum">' + (i + 1) + '</span>' +
      '<div class="atGrow"><div class="atQText">' + escapeHtml(label) + '</div><div class="atQAns' + (hasAnswer ? '' : ' atMiss') + '">' + answerLine + '</div></div>' +
      '<div class="atQMeta">' + player + tags + '</div>' +
      '<span class="atMove"><button type="button" data-move="up" aria-label="Monter">↑</button><button type="button" data-move="down" aria-label="Descendre">↓</button></span></div>';
  }).join(''));
  syncPlayButtons();
}
var atQFilter = 'all';
var atListAudio = null, atListPath = '';
function atStopListAudio(){ if(atListAudio){ atListAudio.pause(); } syncPlayButtons(); }
$('#questionsList').on('click', '.atPlay', function(ev){
  ev.stopPropagation();
  var path = $(this).attr('data-play');
  if(atListAudio && atListPath === path && !atListAudio.paused){ atListAudio.pause(); syncPlayButtons(); return; }
  if(atListAudio) atListAudio.pause();
  atListPath = path;
  atListAudio = new Audio(mediaUrl(path));
  atListAudio.addEventListener('ended', syncPlayButtons);
  atListAudio.addEventListener('pause', syncPlayButtons);
  atListAudio.addEventListener('error', function(){ atStatus('Lecture impossible : fichier introuvable'); syncPlayButtons(); });
  var p = atListAudio.play(); if(p && p.catch) p.catch(function(){ atStatus('Lecture impossible'); });
  syncPlayButtons();
});
$('#atelierModal').on('hidden.bs.modal', atStopListAudio);
// ---- Saisie rapide en tableau ----
var atTableMode = false;
function renderQTable(){
  var e = curEpreuve(); if(!e) return;
  var qcm = e.response_type === 'qcm';
  $('#atQTable').html(e.questions.map(function(q, i){
    var path = qMediaPath(q);
    return '<tr data-qid="' + q.id + '"><td class="atQN">' + (i + 1) + '</td>' +
      '<td>' + (path ? '<button type="button" class="atPlay" data-play="' + escapeHtml(path) + '" aria-label="Écouter">▶</button>' : '') + '</td>' +
      '<td><input type="text" data-f="text" value="' + escapeHtml(q.text || '') + '" placeholder="' + escapeHtml(path ? questionLabel(q, i) : 'Question') + '"></td>' +
      '<td><input type="text" data-f="host_note" value="' + escapeHtml(q.host_note || '') + '"' + (qcm ? ' disabled title="En QCM, la réponse se règle dans l\'éditeur (choix)"' : '') + ' placeholder="Réponse"></td>' +
      '<td><input type="text" data-f="hint" value="' + escapeHtml(q.hint || '') + '" placeholder="Indice / anecdote"></td></tr>';
  }).join(''));
  syncPlayButtons();
}
function setTableMode(on){
  atTableMode = on;
  $('#atQViewToggle').attr('aria-pressed', String(on)).toggleClass('atPri', on);
  $('#questionsList, #atQSearchBox').prop('hidden', on);
  $('#atQTableWrap').prop('hidden', !on);
  var e = curEpreuve();
  $('#atQId3').prop('hidden', !on || !e || !e.questions.some(function(q){ return q.audio_path; }));
  if(on) renderQTable(); else { renderQuestionsList(); renderQuestionEditor(); }
}
$('#atQViewToggle').on('click', function(){ atFlush().then(function(){ setTableMode(!atTableMode); }); });
$('#atQTable').on('input', 'input', function(){
  var e = curEpreuve(), id = parseInt($(this).closest('tr').attr('data-qid'), 10);
  var q = e && e.questions.find(function(x){ return x.id === id; }); if(!q) return;
  q[$(this).attr('data-f')] = $(this).val();
  if(id === currentQuestionId) renderQuestionEditor();
  renderEpreuveHeader(); renderEpreuvesList();
  atScheduleSave('q' + id, function(){ return atApi('PUT', '/api/questions/' + id, questionPayload(e, q)); });
});
$('#atQTable').on('keydown', 'input', function(ev){
  if(ev.key !== 'Enter') return;
  ev.preventDefault();
  var f = $(this).attr('data-f'), $next = $(this).closest('tr').next().find('input[data-f="' + f + '"]:not(:disabled)');
  if($next.length){
    $next.trigger('focus').trigger('select');
    var $p = $next.closest('tr').find('.atPlay'); if($p.length) $p.trigger('click');
  }
});
$('#atQTable').on('click', '.atPlay', function(ev){ ev.stopPropagation(); });
$('#atQTable').on('click', '.atPlay', function(){
  var path = $(this).attr('data-play');
  if(atListAudio && atListPath === path && !atListAudio.paused){ atListAudio.pause(); syncPlayButtons(); return; }
  if(atListAudio) atListAudio.pause();
  atListPath = path; atListAudio = new Audio(mediaUrl(path));
  atListAudio.addEventListener('ended', syncPlayButtons); atListAudio.addEventListener('pause', syncPlayButtons);
  var p = atListAudio.play(); if(p && p.catch) p.catch(function(){ atStatus('Lecture impossible'); });
  syncPlayButtons();
});
function syncPlayButtons(){
  $('#questionsList .atPlay, #atQTable .atPlay').each(function(){
    var on = atListAudio && !atListAudio.paused && $(this).attr('data-play') === atListPath;
    $(this).text(on ? '⏸' : '▶').toggleClass('on', !!on);
  });
}

// Lecture des etiquettes ID3 (v2.3 / v2.4) d'un mp3 : artiste + titre.
function id3Text(bytes){
  if(!bytes.length) return '';
  var enc = bytes[0], body = bytes.subarray(1), label = enc === 0 ? 'iso-8859-1' : enc === 3 ? 'utf-8' : (enc === 2 ? 'utf-16be' : 'utf-16le');
  if(enc === 1 && body.length > 1 && body[0] === 0xFE && body[1] === 0xFF){ label = 'utf-16be'; body = body.subarray(2); }
  else if(enc === 1 && body.length > 1 && body[0] === 0xFF && body[1] === 0xFE){ body = body.subarray(2); }
  try { return new TextDecoder(label).decode(body).replace(/\u0000+$/g, '').replace(/\u0000/g, ' / ').trim(); } catch(err){ return ''; }
}
function id3Parse(buf){
  var b = new Uint8Array(buf);
  if(b.length < 10 || b[0] !== 0x49 || b[1] !== 0x44 || b[2] !== 0x33) return null;
  var ver = b[3], size = (b[6] << 21) | (b[7] << 14) | (b[8] << 7) | b[9], pos = 10, end = Math.min(b.length, 10 + size), out = {};
  while(pos + 10 <= end){
    var id = String.fromCharCode(b[pos], b[pos + 1], b[pos + 2], b[pos + 3]);
    if(!/^[A-Z0-9]{4}$/.test(id)) break;
    var fs = ver === 4 ? ((b[pos + 4] << 21) | (b[pos + 5] << 14) | (b[pos + 6] << 7) | b[pos + 7]) : ((b[pos + 4] * 16777216) + (b[pos + 5] << 16) + (b[pos + 6] << 8) + b[pos + 7]);
    if(fs <= 0 || pos + 10 + fs > b.length) break;
    if(id === 'TIT2' || id === 'TPE1') out[id] = id3Text(b.subarray(pos + 10, pos + 10 + fs));
    pos += 10 + fs;
  }
  return (out.TIT2 || out.TPE1) ? { title: out.TIT2 || '', artist: out.TPE1 || '' } : null;
}
function id3Fetch(path){
  return fetch(mediaUrl(path), { headers: { Range: 'bytes=0-262143' } }).then(function(r){ return r.ok ? r.arrayBuffer() : null; }).then(function(buf){ return buf ? id3Parse(buf) : null; }).catch(function(){ return null; });
}
$('#atQId3').on('click', function(){
  var e = curEpreuve(); if(!e) return;
  var todo = e.questions.filter(function(q){ return q.audio_path && !(q.host_note || '').trim(); });
  if(!todo.length){ $('#atQId3Msg').text('Toutes les réponses audio sont déjà renseignées : rien à remplir.'); return; }
  $('#atQId3Msg').text('Lecture des étiquettes…');
  var filled = 0, none = 0;
  Promise.all(todo.map(function(q){
    return id3Fetch(q.audio_path).then(function(t){
      if(!t){ none++; return; }
      q.host_note = (t.artist && t.title ? t.artist + ' — ' + t.title : (t.title || t.artist)); filled++;
      atScheduleSave('q' + q.id, function(){ return atApi('PUT', '/api/questions/' + q.id, questionPayload(e, q)); });
    });
  })).then(function(){
    $('#atQId3Msg').text(plural(filled, 'réponse remplie', 'réponses remplies') + (none ? ' · ' + plural(none, 'fichier sans étiquette', 'fichiers sans étiquettes') : '') + ' (vérifiez-les).');
    renderQTable(); renderEpreuveHeader(); renderEpreuvesList();
  });
});

$('#atQSearch').on('input', function(){ atQSearch = $(this).val(); renderQuestionsList(); });
$('#atQFilter').on('click', '.atChip', function(){
  atQFilter = $(this).attr('data-f');
  $('#atQFilter .atChip').attr('aria-pressed', 'false'); $(this).attr('aria-pressed', 'true');
  renderQuestionsList();
});
$('#questionsList').on('click keydown', '.atQRow', function(ev){
  if(ev.type === 'keydown' && ev.key !== 'Enter') return;
  if($(ev.target).closest('[data-move]').length) return;
  var id = parseInt($(this).attr('data-question-id'), 10);
  if(id === currentQuestionId) return;
  atFlush().then(function(){ currentQuestionId = id; renderQuestionsList(); renderQuestionEditor(); });
});
$('#questionsList').on('click', '[data-move]', function(ev){
  ev.stopPropagation();
  var id = parseInt($(this).closest('.atQRow').attr('data-question-id'), 10);
  var direction = $(this).attr('data-move');
  atFlush().then(function(){ return atApi('POST', '/api/questions/' + id + '/move', { direction: direction }); })
    .then(function(){ return reloadKeepingSelection(); });
});
function reloadKeepingSelection(){
  var eid = currentEpreuveId, qid = currentQuestionId;
  return loadEpreuves().then(function(){ selectEpreuve(eid, qid); });
}

// Glisser-deposer : reordonne les questions (envoie l'ordre final en un appel),
// ou, si on depose des fichiers images, cree une question par image.
var draggedQuestionId = null;
$('#questionsList')
  .on('dragstart', '.atQRow', function(){
    draggedQuestionId = parseInt($(this).attr('data-question-id'), 10);
    $(this).addClass('dragging');
  })
  .on('dragend', '.atQRow', function(){
    $(this).removeClass('dragging');
    $('#questionsList .atQRow').removeClass('dragOver');
    draggedQuestionId = null;
  })
  .on('dragleave', '.atQRow', function(){ $(this).removeClass('dragOver'); });
$('#questionsList').on('dragover', function(ev){
  ev.preventDefault();
  var $row = $(ev.target).closest('.atQRow');
  if($row.length && draggedQuestionId !== null) $row.addClass('dragOver');
});
$('#questionsList').on('drop', function(ev){
  ev.preventDefault();
  var dt = ev.originalEvent.dataTransfer;
  var e = curEpreuve(); if(!e) return;
  if(draggedQuestionId === null){
    var images = Array.from(dt.files || []).filter(function(f){ return /^image\//.test(f.type); });
    if(images.length) addQuestionsFromImages(images);
    return;
  }
  var targetId = parseInt($(ev.target).closest('.atQRow').attr('data-question-id'), 10);
  var ids = e.questions.map(function(q){ return q.id; });
  var from = ids.indexOf(draggedQuestionId), to = ids.indexOf(targetId);
  draggedQuestionId = null;
  if(from === -1 || to === -1 || from === to) return;
  ids.splice(to, 0, ids.splice(from, 1)[0]);
  atFlush().then(function(){
    return atRun(function(){ return atApi('POST', '/api/epreuves/' + e.id + '/questions/reorder', { orderedIds: ids }); });
  }).then(reloadKeepingSelection);
});

// ---- Ajout rapide ----
function addQuestions(items){
  var e = curEpreuve(); if(!e || !items.length) return Promise.resolve();
  return atFlush().then(function(){
    return atRun(function(){
      var lastId = null, chain = Promise.resolve();
      items.forEach(function(it){
        chain = chain.then(function(){
          return atApi('POST', '/api/epreuves/' + e.id + '/questions', {
            text: it.text || '', images: it.images || [], host_note: it.host_note || '', hint: ''
          }).then(function(res){ lastId = res.id; });
        });
      });
      return chain.then(function(){
        return loadEpreuves().then(function(){ selectEpreuve(e.id, lastId); });
      });
    });
  });
}
function parseQuickLines(text){
  return text.split(/\r?\n/).map(function(l){ return l.trim(); }).filter(Boolean).map(function(l){
    var parts = l.split('|');
    return { text: parts[0].trim(), host_note: parts.slice(1).join('|').trim() };
  });
}
function submitQuickAdd(){
  var items = parseQuickLines($('#atQuickInput').val());
  if(!items.length) return;
  $('#atQuickInput').val('');
  addQuestions(items).then(function(){ $('#atQuickInput').trigger('focus'); });
}
$('#atQuickButton').on('click', submitQuickAdd);
$('#atQuickInput').on('keydown', function(ev){ if(ev.key === 'Enter'){ ev.preventDefault(); submitQuickAdd(); } });
$('#atQuickInput').on('paste', function(ev){
  var text = (ev.originalEvent.clipboardData || window.clipboardData).getData('text');
  if(text.indexOf('\n') === -1) return;
  ev.preventDefault();
  addQuestions(parseQuickLines(text));
});
function addQuestionsFromImages(files){
  atStatus('Envoi des images…');
  Promise.all(files.map(function(f){ return shrinkImage(f).then(uploadFile); })).then(function(urls){
    return addQuestions(urls.map(function(u){ return { text: '', images: [u] }; }));
  }).catch(function(){ showToast('Envoi des images impossible.', 'error'); });
}

// ---- Editeur de question ----
function questionPayload(e, q){
  var payload = {
    text: q.text || '', images: q.images || [], audio_path: q.audio_path || null, video_path: q.video_path || null,
    media_url: q.media_url || '', media_start: q.media_start || '', media_show: !!q.media_show, host_note: q.host_note || '', hint: q.hint || '', teaser: q.teaser || '', difficulty: q.difficulty || null
  };
  if(e.response_type === 'qcm'){
    var opts = q.qcm_options || [];
    payload.qcm_options = opts;
    if(typeof q.qcm_correct_index === 'number') payload.qcm_correct_index = q.qcm_correct_index;
  }
  return payload;
}
// Retire les choix vides et recalcule l'index de la bonne reponse avant envoi.
function syncQcmFromEditor(q){
  var opts = [], mapped = null;
  atOpts.forEach(function(o, i){
    if(!o.trim()) return;
    if(i === atCorrect) mapped = opts.length;
    opts.push(o.trim());
  });
  q.qcm_options = opts;
  q.qcm_correct_index = mapped;
}
function saveQuestionLater(){
  var e = curEpreuve(), q = curQuestion(); if(!e || !q) return;
  if(e.response_type === 'qcm') syncQcmFromEditor(q);
  $('#atEdState').text('Modifications en attente…');
  atScheduleSave('q' + q.id, function(){
    return atApi('PUT', '/api/questions/' + q.id, questionPayload(e, q)).then(function(){ $('#atEdState').text('Enregistré'); });
  });
}
function saveQuestionNow(){
  var e = curEpreuve(), q = curQuestion(); if(!e || !q) return Promise.resolve();
  if(e.response_type === 'qcm') syncQcmFromEditor(q);
  return atRun(function(){ return atApi('PUT', '/api/questions/' + q.id, questionPayload(e, q)); });
}

function renderQuestionEditor(){
  var e = curEpreuve(), q = curQuestion();
  $('#atEditor').toggleClass('atIdle', !q);
  $('#atEditor .atPad, #atEditor .atFoot').prop('hidden', !q);
  if(!e || !q){ $('#atEdTitle').text('Aucune question'); $('#atEdState').text(''); return; }
  var index = e.questions.indexOf(q);
  $('#atEdTitle').text('Question ' + (index + 1));
  $('#atEdState').text('Enregistré');
  $('#questionTextInput').val(q.text || '');
  $('#questionHostNoteInput').val(q.host_note || '');
  $('#questionMediaUrlInput').val(q.media_url || '');
  $('#questionMediaStartInput').val(q.media_start || '');
  $('#questionMediaShowInput').prop('checked', !!q.media_show);
  $('#questionHintInput').val(q.hint || '');
  $('#questionDifficultyInput').val(q.difficulty ? String(q.difficulty) : '');
  $('#questionTeaserInput').val(q.teaser || '');
  $('#questionTeaserBlock').toggleClass('atNeeded', modeNeedsAnnounce(e.mode_settings));
  var isQcm = e.response_type === 'qcm';
  $('#qcmOptionsBlock').prop('hidden', !isQcm);
  if(isQcm){
    atOpts = (q.qcm_options && q.qcm_options.length) ? q.qcm_options.slice() : ['', '', '', ''];
    atCorrect = typeof q.qcm_correct_index === 'number' ? q.qcm_correct_index : -1;
    renderQcmOptions();
  }
  renderAttached();
  renderPreview();
}
function renderQcmOptions(){
  $('#atQcmOptions').html(atOpts.map(function(o, i){
    return '<div class="atOpt' + (i === atCorrect ? ' atOk' : '') + '" data-i="' + i + '">' +
      '<input type="radio" name="atCorrect" ' + (i === atCorrect ? 'checked' : '') + ' aria-label="Bonne réponse : choix ' + (i + 1) + '">' +
      '<input type="text" class="form-control form-control-sm" value="' + escapeHtml(o) + '" placeholder="Choix ' + (i + 1) + '" aria-label="Choix ' + (i + 1) + '">' +
      '<button type="button" class="atX" data-rm-opt aria-label="Retirer ce choix">✕</button></div>';
  }).join(''));
}
$('#atQcmOptions').on('change', 'input[type=radio]', function(){
  atCorrect = parseInt($(this).closest('.atOpt').attr('data-i'), 10);
  $('#atQcmOptions .atOpt').each(function(i){ $(this).toggleClass('atOk', i === atCorrect); });
  saveQuestionLater(); renderPreview(); renderQuestionsList();
});
$('#atQcmOptions').on('input', 'input[type=text]', function(){
  atOpts[parseInt($(this).closest('.atOpt').attr('data-i'), 10)] = $(this).val();
  saveQuestionLater(); renderPreview(); renderQuestionsList();
});
$('#atQcmOptions').on('click', '[data-rm-opt]', function(){
  var i = parseInt($(this).closest('.atOpt').attr('data-i'), 10);
  atOpts.splice(i, 1);
  if(atCorrect === i) atCorrect = -1; else if(atCorrect > i) atCorrect--;
  renderQcmOptions(); saveQuestionLater(); renderPreview();
});
$('#atAddOption').on('click', function(){
  atOpts.push(''); renderQcmOptions();
  $('#atQcmOptions .atOpt:last input[type=text]').trigger('focus');
});

$('#questionTextInput').on('input', function(){ var q = curQuestion(); if(!q) return; q.text = $(this).val(); saveQuestionLater(); renderPreview(); renderQuestionsList(); });
$('#questionHostNoteInput').on('input', function(){
  var q = curQuestion(); if(!q) return; q.host_note = $(this).val();
  saveQuestionLater(); renderPreview(); renderQuestionsList(); renderEpreuveHeader(); renderEpreuvesList();
});
$('#questionTeaserInput').on('input', function(){
  var q = curQuestion(); if(!q) return; q.teaser = $(this).val();
  saveQuestionLater(); renderQuestionsList(); renderEpreuveHeader(); renderPreview();
});
$('#questionDifficultyInput').on('change', function(){ var q = curQuestion(); if(!q) return; q.difficulty = parseInt($(this).val(), 10) || null; saveQuestionLater(); renderQuestionsList(); });
$('#questionHintInput').on('input', function(){ var q = curQuestion(); if(!q) return; q.hint = $(this).val(); saveQuestionLater(); });
$('#questionMediaUrlInput').on('input', function(){ var q = curQuestion(); if(!q) return; q.media_url = $(this).val().trim(); saveQuestionLater(); renderPreview(); renderUrlPreview(); });
$('#questionMediaShowInput').on('change', function(){ var q = curQuestion(); if(!q) return; q.media_show = $(this).prop('checked'); saveQuestionLater(); renderUrlPreview(); });
$('#questionMediaStartInput').on('input', function(){ var q = curQuestion(); if(!q) return; q.media_start = parseInt($(this).val(), 10) || null; saveQuestionLater(); });

// Medias : fichiers deposes ou choisis, envoyes aussitot ; chaque type a sa place
// (plusieurs images, un audio, une video) et peut etre retire individuellement.
var atFfmpeg = false;
if(APP_MODE === 'control') fetch(BUZZ_SERVER_URL + '/api/capabilities').then(function(r){ return r.json(); }).then(function(c){ atFfmpeg = !!c.ffmpeg; }).catch(function(){});
$(document).on('click', '#atNormalize', function(){
  var q = curQuestion(); if(!q || !q.audio_path) return;
  var $b = $(this).prop('disabled', true).text('Traitement…');
  fetch(BUZZ_SERVER_URL + '/api/normalize-audio', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ url: q.audio_path }) })
    .then(function(r){ return r.json(); }).then(function(d){
      if(d.error) throw new Error(d.error);
      q.audio_path = d.url; delete atDurations[d.url];
      renderAttached(); renderQuestionsList(); saveQuestionLater(); showToast('Volume uniformisé.', 'success');
    }).catch(function(err){ $b.prop('disabled', false).text('🔊 Uniformiser le volume'); showToast('Impossible : ' + err.message, 'error'); });
});
function renderAttached(){
  var q = curQuestion();
  if(!q){ $('#atAttached').html(''); return; }
  var items = [];
  q.images.forEach(function(u, i){
    items.push('<div class="atAttached"><img src="' + escapeHtml(mediaUrl(u)) + '" alt="" class="atThumb"><span class="atGrow">Image ' + (i + 1) + '</span><button type="button" class="atX" data-rm="img" data-i="' + i + '" aria-label="Retirer l\'image ' + (i + 1) + '">✕</button></div>');
  });
  // Lecteurs integres : l'animateur ecoute / regarde le fichier sans quitter l'edition.
  if(q.audio_path) items.push('<div class="atAttached atMediaRow"><span class="atTag">Audio</span><span class="atGrow">' + escapeHtml(q.audio_path.split('/').pop()) + '</span><button type="button" class="atX" data-rm="audio" aria-label="Retirer l\'audio">✕</button>' +
    '<audio class="atPlayer" controls preload="metadata" src="' + escapeHtml(mediaUrl(q.audio_path)) + '"></audio>' +
    (atFfmpeg && /^\/uploads\//.test(q.audio_path) ? '<button type="button" class="atBtn atSm" id="atNormalize" title="Crée une copie au volume uniformisé (−16 LUFS) et l\'utilise pour cette question">🔊 Uniformiser le volume</button>' : '') + '</div>');
  if(q.video_path) items.push('<div class="atAttached atMediaRow"><span class="atTag">Vidéo</span><span class="atGrow">' + escapeHtml(q.video_path.split('/').pop()) + '</span><button type="button" class="atX" data-rm="video" aria-label="Retirer la vidéo">✕</button>' +
    '<video class="atPlayer atPlayerVideo" controls preload="metadata" playsinline src="' + escapeHtml(mediaUrl(q.video_path)) + '"></video></div>');
  $('#atAttached').html(items.join(''));
  renderUrlPreview();
}
// Lien YouTube / Spotify : lecteur integre a la demande (pas de chargement tant qu'on n'a pas clique).
function renderUrlPreview(){
  var q = curQuestion(), emb = q && q.media_url ? parseEmbedUrl(q.media_url) : null;
  var $p = $('#atUrlPreview');
  if(!emb){ $p.prop('hidden', true).html(''); return; }
  $p.prop('hidden', false).html('<button type="button" class="atBtn atSm" id="atUrlPlay">▶ Écouter l\'extrait (' + (emb.provider === 'youtube' ? 'YouTube' : 'Spotify') + ')</button>' +
    '<span class="atHelp">' + (q.media_show && emb.provider === 'youtube' ? ' Sur l\'écran de jeu, la vidéo sera affichée.' : ' Sur l\'écran de jeu, le son seul est diffusé : aucune image.') + '</span>');
}
$(document).on('click', '#atUrlPlay', function(){
  var q = curQuestion(), emb = q && q.media_url ? parseEmbedUrl(q.media_url) : null; if(!emb) return;
  var src = emb.provider === 'youtube'
    ? 'https://www.youtube-nocookie.com/embed/' + emb.id + '?autoplay=1&rel=0' + (q.media_start ? '&start=' + parseInt(q.media_start, 10) : '')
    : 'https://open.spotify.com/embed/track/' + emb.id;
  $('#atUrlPreview').html('<iframe class="atUrlFrame" referrerpolicy="strict-origin-when-cross-origin" src="' + escapeHtml(src) + '" allow="autoplay; encrypted-media" allowfullscreen title="Aperçu du lien"></iframe>');
});
$('#atAttached').on('click', '[data-rm]', function(){
  var q = curQuestion(); if(!q) return;
  var kind = $(this).attr('data-rm');
  if(kind === 'img') q.images.splice(parseInt($(this).attr('data-i'), 10), 1);
  if(kind === 'audio') q.audio_path = null;
  if(kind === 'video') q.video_path = null;
  renderAttached(); renderPreview(); renderQuestionsList(); saveQuestionLater();
});
// Reduit les grosses images avant envoi (plus de 1600 px ou plus de 1,5 Mo) : JPEG qualite 0,85.
function shrinkImage(file){
  if(!/^image\/(jpeg|png|webp)$/.test(file.type) || file.size < 1.5 * 1048576) return Promise.resolve(file);
  return new Promise(function(resolve){
    var img = new Image(), url = URL.createObjectURL(file);
    img.onload = function(){
      URL.revokeObjectURL(url);
      var scale = Math.min(1, 1600 / Math.max(img.width, img.height));
      var c = document.createElement('canvas'); c.width = Math.round(img.width * scale); c.height = Math.round(img.height * scale);
      var ctx = c.getContext('2d'); ctx.fillStyle = '#fff'; ctx.fillRect(0, 0, c.width, c.height); ctx.drawImage(img, 0, 0, c.width, c.height);
      c.toBlob(function(blob){
        if(!blob || blob.size >= file.size) return resolve(file);
        resolve(new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }));
      }, 'image/jpeg', 0.85);
    };
    img.onerror = function(){ URL.revokeObjectURL(url); resolve(file); };
    img.src = url;
  });
}
function attachFiles(files){
  var q = curQuestion(); if(!q) return;
  files = Array.from(files || []);
  if(!files.length) return;
  atStatus('Envoi du fichier…');
  Promise.all(files.map(function(f0){ return shrinkImage(f0).then(function(f){ return uploadFile(f).then(function(url){ return { f: f, url: url }; }); }); })).then(function(results){
    results.forEach(function(r){
      if(/^image\//.test(r.f.type)) q.images.push(r.url);
      else if(/^audio\//.test(r.f.type)) q.audio_path = r.url;
      else if(/^video\//.test(r.f.type)) q.video_path = r.url;
    });
    renderAttached(); renderPreview(); renderQuestionsList();
    return saveQuestionNow();
  }).catch(function(){ showToast('Envoi du fichier impossible.', 'error'); });
}
$('#atBrowse').on('click', function(){ $('#atFileInput').trigger('click'); });
$('#atFileInput').on('change', function(){ attachFiles(this.files); $(this).val(''); });
$('#atDrop')
  .on('dragover', function(ev){ ev.preventDefault(); $(this).addClass('dragOver'); })
  .on('dragleave drop', function(){ $(this).removeClass('dragOver'); })
  .on('drop', function(ev){ ev.preventDefault(); attachFiles(ev.originalEvent.dataTransfer.files); });

// Apercu de ce que voient l'ecran de projection, les telephones et l'animateur.
function renderPreview(){
  var e = curEpreuve(), q = curQuestion();
  var $pv = $('#atPreview');
  // L'apercu "Annonce" n'existe que si l'epreuve utilise joker / pari.
  var announceOn = !!(e && modeNeedsAnnounce(e.mode_settings));
  $('#atPvAnnounceBtn').prop('hidden', !announceOn);
  if(atPreviewMode === 'announce' && !announceOn) atPreviewMode = 'display';
  $('#atPvSeg button').each(function(){ $(this).attr('aria-pressed', String($(this).attr('data-v') === atPreviewMode)); });
  $pv.toggleClass('atPhone', atPreviewMode === 'phone' || atPreviewMode === 'announce');
  if(!e || !q){ $pv.html(''); return; }
  var opts = '';
  if(e.response_type === 'qcm'){
    opts = atOpts.filter(function(o){ return o.trim(); }).map(function(o) {
      var correct = atOpts.indexOf(o) === atCorrect;
      return '<div class="atPvOpt' + (atPreviewMode === 'host' && correct ? ' atOk' : '') + '">' + escapeHtml(o) + '</div>';
    }).join('');
  }
  var text = escapeHtml(q.text || '…');
  var media = (q.images.length ? '<div class="atPvOpt">' + plural(q.images.length, 'image') + '</div>' : '') +
    (q.video_path ? '<div class="atPvOpt">Vidéo</div>' : '') + (q.audio_path ? '<div class="atPvOpt">Audio</div>' : '');
  var html = '';
  if(atPreviewMode === 'announce'){
    var ms = e.mode_settings, teaser = (q.teaser || '').trim();
    html = '<div class="atPvLock">Écran : avant la question</div>' +
      '<div class="atPvQ">📣 ' + (teaser ? escapeHtml(teaser) : '<i>annonce manquante</i>') + '</div>' +
      '<div class="atPvLock">Téléphone des équipes</div>' +
      (ms.joker.enabled ? '<div class="atPvOpt">🃏 Jouer mon joker (x' + ms.joker.multiplier + ' les points)</div>' : '') +
      (ms.bet.enabled ? '<div class="atPvOpt">🎲 Ma mise : <b>…</b> points</div>' : '') +
      '<div class="atPvBuzz">Valider mon choix</div>' +
      '<div class="atPvLock">' + (ms.decisionSeconds ? ms.decisionSeconds + ' s pour décider' : 'révélation par l\'animateur') + (ms.revealWhenAllDecided ? ' · ou dès que tout le monde a choisi' : '') + '</div>';
  }
  if(atPreviewMode === 'display') html = '<div class="atPvQ">' + text + '</div>' + (q.media_url ? '<div class="atPvLock">♪ Musique en cours (cachée)</div>' : '') + media + opts;
  if(atPreviewMode === 'phone') html = '<div class="atPvLock">' + escapeHtml(e.name) + '</div><div class="atPvSmall">' + text + '</div>' + (opts || (e.response_type === 'buzzer' ? '<div class="atPvBuzz">BUZZ !</div>' : '<div class="atPvOpt">Votre réponse…</div>'));
  if(atPreviewMode === 'host') html = '<div class="atPvLock">Vue animateur</div>' + (e.description ? '<div class="atPvSmall"><i>' + escapeHtml(e.description) + '</i></div>' : '') + '<div class="atPvSmall">' + text + '</div>' + opts +
    '<div class="atPvOpt atPvAns"><b>Réponse :</b> ' + (qHasAnswer(e, q) ? escapeHtml((q.host_note || '').trim() || (q.qcm_options || [])[q.qcm_correct_index] || '') : '<i>à renseigner</i>') + '</div>';
  $pv.html(html);
}
$('#atPvSeg').on('click', 'button', function(){ atPreviewMode = $(this).attr('data-v'); renderPreview(); });

$('#atDeleteQuestion').on('click', function(){
  var e = curEpreuve(), q = curQuestion(); if(!q) return;
  confirmAction('Supprimer cette question ?', function(){
    var idx = e.questions.indexOf(q);
    atFlush().then(function(){ return atRun(function(){ return atApi('DELETE', '/api/questions/' + q.id); }); }).then(function(){
      return loadEpreuves();
    }).then(function(){
      var fresh = curEpreuve();
      var next = fresh && fresh.questions.length ? fresh.questions[Math.min(idx, fresh.questions.length - 1)].id : null;
      selectEpreuve(currentEpreuveId, next);
    });
  });
});
$('#atDuplicateQuestion').on('click', function(){
  var e = curEpreuve(), q = curQuestion(); if(!q) return;
  atFlush().then(function(){
    return atRun(function(){
      return atApi('POST', '/api/epreuves/' + e.id + '/questions', questionPayload(e, q)).then(function(res){
        return loadEpreuves().then(function(){ selectEpreuve(e.id, res.id); });
      });
    });
  });
});

function uploadFile(file){
  var formData = new FormData();
  formData.append('file', file);
  return fetch(BUZZ_SERVER_URL + '/api/upload', { method: 'POST', body: formData })
    .then(function(r){ return r.json(); }).then(function(res){ return res.url; });
}

$( "#togglePlaylistImportButton" ).on( "click", function(){
  $('#playlistImportBlock').prop('hidden', function(i, v){ return !v; });
});
$( "#importPlaylistButton" ).on( "click", function(){
  var url = $('#playlistUrlInput').val().trim();
  if(!url){ showToast('Collez un lien de playlist YouTube ou Spotify.', 'error'); return; }
  var $btn = $(this).prop('disabled', true).text('Import en cours…');
  fetch(BUZZ_SERVER_URL + '/api/import-playlist', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({
      url: url, name: $('#playlistNameInput').val().trim(),
      response_type: $('#playlistTypeInput').val(), start: $('#playlistStartInput').val(),
      limit: $('#playlistLimitInput').val(), timer_seconds: $('#playlistTimerInput').val(),
      default_points: $('#playlistPointsInput').val(), shuffle: $('#playlistShuffleInput').prop('checked')
    })
  }).then(function(r){ return r.json().then(function(d){ return { ok: r.ok, d: d }; }); })
    .then(function(res){
      if(!res.ok){ showToast(res.d.error || 'Import impossible.', 'error'); return; }
      showToast('Épreuve « ' + res.d.name + ' » créée (' + res.d.count + ' morceaux).', 'success');
      $('#playlistUrlInput, #playlistNameInput').val('');
      $('#playlistImportBlock').prop('hidden', true);
      loadEpreuves().then(function(){ selectEpreuve(res.d.id); });
    })
    .catch(function(){ showToast('Import impossible (serveur injoignable).', 'error'); })
    .then(function(){ $btn.prop('disabled', false).text('Générer l\'épreuve'); });
});


// ---- Message libre sur le display (texte/image/video/compte a rebours) ----
$( "#openDisplayMessageModalButton" ).on( "click", function(){
  $('#displayMessageModal').modal('show');
});

$( "#showDisplayMessageButton" ).on( "click", function(){
  if(!buzzSocket) return;
  var imageFile = $('#displayMessageImageInput')[0].files[0];
  var videoFile = $('#displayMessageVideoInput')[0].files[0];
  Promise.all([
    imageFile ? uploadFile(imageFile) : Promise.resolve(null),
    videoFile ? uploadFile(videoFile) : Promise.resolve(null)
  ]).then(function(results){
    buzzSocket.emit('show-display-message', {
      text: $('#displayMessageTextInput').val(),
      imageUrl: results[0],
      videoUrl: results[1],
      countdownSeconds: parseInt($('#displayMessageCountdownInput').val(), 10) || null
    });
    $('#displayMessageModal').modal('hide');
  });
});

$( "#clearDisplayMessageButton" ).on( "click", function(){
  if(buzzSocket) buzzSocket.emit('hide-display-message');
  $('#displayMessageModal').modal('hide');
});

// ---- Historique des parties ----
function loadGameHistory(){
  fetch(BUZZ_SERVER_URL + '/api/games').then(function(r){ return r.json(); }).then(function(games){
    var $list = $('#gameHistoryList');
    $list.html('');
    if(!games.length){
      $list.append('<p class="text-muted">Aucune partie terminée pour le moment.</p>');
    }
    games.forEach(function(g){
      var date = new Date(g.ended_at).toLocaleString('fr-FR');
      var $row = $('<div class="gameHistoryRow"></div>');
      var teamsHtml = g.teams.map(function(t, i){ return (i + 1) + '. ' + t.team_name + ' (' + t.score + ' pts)'; }).join(' — ');
      var shareUrl = BUZZ_SERVER_URL + '/result.html?token=' + g.share_token;
      $row.html(
        '<h6>' + date + '</h6>' +
        '<div class="gameHistoryTeams">' + (teamsHtml || 'Aucune équipe') + '</div>' +
        '<div class="text-muted small">Épreuves : ' + (g.epreuves_played.join(', ') || 'aucune') + '</div>'
      );
      var $copyBtn = $('<button type="button" class="btn btn-sm btn-outline-secondary mt-2 me-2">Copier le lien de résultat</button>').on('click', function(){
        copyTextToClipboard(shareUrl).then(function(){
          $copyBtn.text('Copié !');
          setTimeout(function(){ $copyBtn.text('Copier le lien de résultat'); }, 1500);
        }).catch(function(){ showToast('Impossible de copier le lien.', 'error'); });
      });
      var $deleteBtn = $('<button type="button" class="btn btn-sm btn-outline-danger mt-2">Supprimer</button>').on('click', function(){
        confirmAction('Supprimer cette partie du ' + date + ' de l\'historique ? Cette action est irréversible.', function(){
          fetch(BUZZ_SERVER_URL + '/api/games/' + g.id, { method: 'DELETE' }).then(function(){ loadGameHistory(); });
        });
      });
      $row.append($copyBtn).append($deleteBtn);
      $list.append($row);
    });
  });
}

$( "#openGameHistoryModalButton" ).on( "click", function(){
  loadGameHistory();
  $('#gameHistoryModal').modal('show');
});

// ---- Atelier : scenarios ----
let currentScenarioId = null;
let currentScenarios = [];
let chosenEpreuvesForScenario = []; // { epreuve_id, response_type_override, default_points_override }

function loadScenariosForAtelier(){
  return fetch(BUZZ_SERVER_URL + '/api/scenarios').then(function(r){ return r.json(); }).then(function(list){
    currentScenarios = list;
  });
}
function curScenario(){ return currentScenarios.find(function(s){ return s.id === currentScenarioId; }) || null; }
function epreuveById(id){ return currentEpreuves.find(function(e){ return e.id === id; }) || null; }

// Duree estimee d'une epreuve : temps de reponse (ou 30 s) + 25 s de lecture/correction par question.
function estimateMinutes(e, step){
  if(step && step.duration_override) return step.duration_override;
  var n = e.questions.length;
  if(step && step.pick_count > 0) n = Math.min(n, step.pick_count);
  return n * ((e.timer_enabled ? e.timer_seconds : 30) + 25) / 60;
}
function stepQuestionCount(e, step){ return step && step.pick_count > 0 ? Math.min(e.questions.length, step.pick_count) : e.questions.length; }
function stepPoints(step, e){
  return (typeof step.default_points_override === 'number' && step.default_points_override) ? step.default_points_override : e.default_points;
}

// Reglages par defaut du vote de l'epreuve suivante, propres au scenario
// (voir normalizeVoteSettings cote serveur).
function fillScenarioVoteForm(settings){
  settings = settings || {};
  $('#scenarioVoteAutoInput').prop('checked', !!settings.auto);
  $('#scenarioVoteCountInput').val(String(settings.count || 0));
  $('#scenarioVoteDurationInput').val(typeof settings.duration === 'number' ? settings.duration : 30);
  $('#scenarioVoteLiveInput').prop('checked', !!settings.live);
  $('#scenarioVoteAutoLaunchInput').prop('checked', !!settings.autoLaunch);
  $('#scenarioVoteLastInput').prop('checked', !!settings.lastOnly);
  $('#scenarioVoteStepLaunchInput').val(settings.stepLaunch === 'auto' ? 'auto' : 'manual');
  var ap = settings.autopilot || {};
  $('#scenarioAutoInput').prop('checked', !!ap.enabled);
  $('#scenarioAutoReadyInput').val(typeof ap.readySeconds === 'number' ? ap.readySeconds : 60);
  $('#scenarioAutoQuestionInput').val(ap.questionSeconds || 20);
  $('#scenarioAutoRevealInput').val(ap.revealSeconds || 6);
  $('#scenarioAutoRecapInput').val(ap.recapSeconds || 12);
}
function readScenarioAutoForm(){
  var n = function(sel, d){ var v = parseInt($(sel).val(), 10); return isNaN(v) ? d : v; };
  return { enabled: $('#scenarioAutoInput').is(':checked'), readySeconds: n('#scenarioAutoReadyInput', 60), questionSeconds: n('#scenarioAutoQuestionInput', 20), revealSeconds: n('#scenarioAutoRevealInput', 6), recapSeconds: n('#scenarioAutoRecapInput', 12) };
}
function readScenarioVoteForm(){
  return {
    auto: $('#scenarioVoteAutoInput').is(':checked'),
    count: parseInt($('#scenarioVoteCountInput').val(), 10) || 0,
    duration: Math.max(0, parseInt($('#scenarioVoteDurationInput').val(), 10) || 0),
    live: $('#scenarioVoteLiveInput').is(':checked'),
    autoLaunch: $('#scenarioVoteAutoLaunchInput').is(':checked'),
    lastOnly: $('#scenarioVoteLastInput').is(':checked'),
    stepLaunch: $('#scenarioVoteStepLaunchInput').val(),
    autopilot: readScenarioAutoForm()
  };
}

function selectScenario(id){
  var scenario = currentScenarios.find(function(s){ return s.id === id; }) || null;
  currentScenarioId = scenario ? scenario.id : null;
  $('#atScBody, #atScSide').prop('hidden', !scenario);
  $('#atScEmptyAll').prop('hidden', !!scenario);
  renderScenarioSelect();
  atScLeft('cards');
  if(!scenario){ renderScenarioCards(); renderScenarioLibrary(); renderScenarioUndo(); return; }
  fillScenarioEditor(scenario);
  // L'historique d'annulation est conserve tant que le scenario n'a pas ete modifie ailleurs (import, corbeille...).
  var now = JSON.stringify(scenarioPayload()), h = atScHistory[scenario.id];
  if(!h || h.last !== now) atScHistory[scenario.id] = { stack: [], last: now, key: '', at: 0 };
  renderScenarioUndo();
}
function fillScenarioEditor(scenario){
  chosenEpreuvesForScenario = scenario.epreuves.map(function(se){
    return { epreuve_id: se.epreuve_id, response_type_override: se.response_type_override, default_points_override: se.default_points_override, mode_override: se.mode_override || null, duration_override: se.duration_override || null, pick_count: se.pick_count || null, vote_group: se.vote_group || null, vote_last: !!se.vote_last };
  });
  $('#scenarioNameInput').val(scenario.name);
  $('#scenarioDescriptionInput').val(scenario.description || '');
  $('#scenarioShowMenuOnDisplayInput').prop('checked', scenario.show_menu_on_display !== 0);
  fillScenarioVoteForm(scenario.vote_settings);
  fillScenarioFxForm(scenario.fx_rules);
  atScTargetGroup = null;
  renderScenarioView();
}
function renderScenarioSelect(){
  $('#atScSelect').html(currentScenarios.map(function(s){
    return '<option value="' + s.id + '"' + (s.id === currentScenarioId ? ' selected' : '') + ' title="' + escapeHtml(s.description || '') + '">' + escapeHtml(s.name) + '</option>';
  }).join('')).prop('disabled', !currentScenarios.length);
}
$('#atScSelect').on('change', function(){
  var id = parseInt($(this).val(), 10);
  atFlush().then(function(){ selectScenario(id); });
});

function renderScenarioView(){
  renderScenarioCards();
  $('#atScTitle').text((curScenario() || {}).name || '');
  renderScenarioLibrary();
  renderScenarioSteps();
  renderScenarioSummary();
}

function renderScenarioLibrary(){
  var query = ($('#atScSearch').val() || '').trim().toLowerCase();
  var chosenIds = chosenEpreuvesForScenario.map(function(s){ return s.epreuve_id; });
  // Filtres : options de type / mode / catégorie construites depuis les épreuves existantes (sélection conservée).
  var fill = function(sel, first, pairs){
    var cur = $(sel).val() || '';
    $(sel).html('<option value="">' + first + '</option>' + pairs.map(function(p){ return '<option value="' + escapeHtml(p[0]) + '">' + escapeHtml(p[1]) + '</option>'; }).join(''));
    $(sel).val(pairs.some(function(p){ return p[0] === cur; }) ? cur : '');
  };
  var modeOf = function(e){ return (e.mode_settings && e.mode_settings.mode) || 'classic'; };
  var cats = [], seen = {};
  currentEpreuves.forEach(function(e){ var c = (e.category || '').trim(); if(c && !seen[c.toLowerCase()]){ seen[c.toLowerCase()] = 1; cats.push(c); } });
  cats.sort();
  fill('#atScFType', 'Type : tous', Object.keys(RESPONSE_LABELS).map(function(k){ return [k, RESPONSE_LABELS[k]]; }));
  fill('#atScFMode', 'Mode : tous', Object.keys(MODE_LABELS).map(function(k){ return [k, MODE_LABELS[k]]; }));
  fill('#atScFCat', 'Catégorie : toutes', [['__none', '(sans catégorie)']].concat(cats.map(function(c){ return [c, c]; })));
  var fPres = $('#atScFPresence').val(), fType = $('#atScFType').val(), fMode = $('#atScFMode').val(), fCat = $('#atScFCat').val(), fCount = $('#atScFCount').val();
  $('#atScFReset').prop('hidden', !(fPres || fType || fMode || fCat || fCount));
  var range = fCount ? fCount.split('-').map(Number) : null;
  var list = currentEpreuves.filter(function(e){
    if(e.name.toLowerCase().indexOf(query) === -1) return false;
    var used = chosenIds.indexOf(e.id) !== -1;
    if(fPres === 'in' && !used) return false;
    if(fPres === 'out' && used) return false;
    if(fType && e.response_type !== fType) return false;
    if(fMode && modeOf(e) !== fMode) return false;
    if(fCat === '__none' ? (e.category || '').trim() : (fCat && (e.category || '').trim().toLowerCase() !== fCat.toLowerCase())) return false;
    if(range && (e.questions.length < range[0] || e.questions.length > range[1])) return false;
    return true;
  });
  $('#atScLib').html(list.length ? list.map(function(e){
    var used = currentScenarioId && chosenIds.indexOf(e.id) !== -1;
    return '<li tabindex="0" data-id="' + e.id + '"><span class="atDot c-' + normCategory(e.category) + '"></span>' +
      '<div><div class="atName">' + escapeHtml(e.name) + '</div><div class="atMeta">' + RESPONSE_LABELS[e.response_type] + ' · ' + plural(e.questions.length, 'question') + ' · ~' + Math.max(1, Math.round(estimateMinutes(e))) + ' min' +
      (scenariosUsing(e.id).length ? ' · utilisée dans ' + plural(scenariosUsing(e.id).length, 'scénario') : '') + '</div>' + (e.description ? '<div class="atDesc">' + escapeHtml(e.description) + '</div>' : '') + '</div>' +
      '<span class="atBtn atSm">' + (used ? '+ encore' : '+ Ajouter') + '</span></li>';
  }).join('') : '<li class="atNone">Aucune épreuve ne correspond.</li>');
}
$('#atScSearch').on('input', renderScenarioLibrary);
$('#atScFilters').on('change', 'select', renderScenarioLibrary);
$('#atScFReset').on('click', function(){ $('#atScFilters select').val(''); renderScenarioLibrary(); });
$('#atScLib').on('click keydown', 'li[data-id]', function(ev){
  if(ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
  ev.preventDefault();
  if(!currentScenarioId){ showToast('Créez ou choisissez d\'abord un scénario.', 'error'); return; }
  var added = { epreuve_id: parseInt($(this).attr('data-id'), 10), response_type_override: null, default_points_override: null, mode_override: null, vote_group: null, vote_last: false };
  var members = groupMembers(atScTargetGroup);
  if(members.length){ // nouvelle option de l'etape de vote visee
    added.vote_group = atScTargetGroup;
    added.vote_last = chosenEpreuvesForScenario[members[0]].vote_last;
    chosenEpreuvesForScenario.splice(members[members.length - 1] + 1, 0, added);
  } else chosenEpreuvesForScenario.push(added);
  onScenarioChanged();
});

// ---- Etapes de vote : les entrees de meme vote_group (toujours contigues) sont les options d'une etape ----
var atScTargetGroup = null;
function groupMembers(group){
  var out = [];
  if(group) chosenEpreuvesForScenario.forEach(function(s, i){ if(s.vote_group === group) out.push(i); });
  return out;
}
// Etapes du deroule : une entree seule, ou toutes les options d'un vote.
function scenarioBlocks(list){
  var blocks = [], byGroup = {};
  list.forEach(function(s){
    if(s.vote_group && byGroup[s.vote_group]) byGroup[s.vote_group].push(s);
    else { var b = [s]; blocks.push(b); if(s.vote_group) byGroup[s.vote_group] = b; }
  });
  return blocks;
}
function setBlocks(blocks){ chosenEpreuvesForScenario = [].concat.apply([], blocks); }
function atScSetTarget(group){
  atScTargetGroup = group;
  atScLeft(group ? 'lib' : 'cards');
  renderScenarioTarget();
}
function renderScenarioTarget(){
  var n = 0, found = 0;
  scenarioBlocks(chosenEpreuvesForScenario).forEach(function(b){ n++; if(atScTargetGroup && b[0].vote_group === atScTargetGroup) found = n; });
  $('#atScTarget').prop('hidden', !found).text(found ? '🗳 Choisissez les options à ajouter à l\'étape ' + found + '. La même épreuve peut être ajoutée plusieurs fois, puis réglée avec 🎮.' : '');
}

function renderScenarioSteps(){
  var $list = $('#atScOrder');
  refreshFxEpreuveOptions();
  $('#atScEmpty').prop('hidden', chosenEpreuvesForScenario.length > 0);
  var vote = readScenarioVoteForm();
  var stepNo = 0, optNo = 0;
  var html = chosenEpreuvesForScenario.map(function(step, i){
    var group = step.vote_group, prev = chosenEpreuvesForScenario[i - 1], next = chosenEpreuvesForScenario[i + 1];
    var first = !group || !prev || prev.vote_group !== group, last = !group || !next || next.vote_group !== group;
    if(first){ stepNo++; optNo = 0; }
    var label = group ? stepNo + String.fromCharCode(97 + (optNo++)) : stepNo;
    var head = '';
    if(group && first){
      var n = groupMembers(group).length;
      head = '<li class="atGroupHead" data-group="' + group + '"><b>' + stepNo + ' · 🗳 Vote entre ' + plural(n, 'option') + '</b>' +
        (n < 2 ? '<span class="atWarnText">ajoutez une 2e option</span>' : '') +
        '<label class="atGroupLast"><input type="checkbox" class="form-check-input" data-glast' + (step.vote_last ? ' checked' : '') + '> réservé aux derniers</label>' +
        '<span class="atActs"><button type="button" data-gadd title="Ajouter une option">+ Option</button><button type="button" data-gup aria-label="Monter l\'étape">↑</button><button type="button" data-gdown aria-label="Descendre l\'étape">↓</button><button type="button" data-gsplit title="Défaire le vote : les options redeviennent des étapes séparées">Défaire</button></span></li>';
    }
    var e = epreuveById(step.epreuve_id);
    if(!e) return '';
    var miss = missingAnswers(e);
    var eff = effectiveModeSettings(step, e);
    var link = '';
    if(i < chosenEpreuvesForScenario.length - 1 && last && !(next && next.vote_group)){
      link = '<li class="atVoteLink' + (vote.auto ? '' : ' atOff') + '" aria-hidden="true">' +
        (vote.auto ? 'Vote : ' + (vote.count ? vote.count + ' au hasard' : 'toutes les restantes') + ' · ' + (vote.duration ? vote.duration + ' s' : 'clôture manuelle') : 'Choix manuel de l\'animateur') + '</li>';
    }
    return head + '<li class="atStep' + (group ? ' atOption' : '') + '" draggable="true" data-index="' + i + '">' +
      '<span class="atStepNo">' + label + '</span><span class="atGrip" title="Glisser pour réordonner">⋮⋮</span>' +
      '<div class="atGrow"><div class="atStepName">' + categoryIcon(e.category) + ' ' + escapeHtml(e.name) + '</div>' + (e.description ? '<div class="atDesc">' + escapeHtml(e.description) + '</div>' : '') +
      '<div class="atStepMeta">' + RESPONSE_LABELS[step.response_type_override || e.response_type] + ' · ' + (step.pick_count > 0 && step.pick_count < e.questions.length ? '🎲 ' + step.pick_count + ' tirées au hasard parmi ' + e.questions.length : plural(e.questions.length, 'question')) + ' · ~' + Math.max(1, Math.round(estimateMinutes(e, step))) + ' min' + (step.duration_override ? ' (fixé)' : '') +
      (miss ? ' · <span class="atWarnText">' + plural(miss, 'sans réponse', 'sans réponse') + '</span>' : '') +
      (modeIsActive(eff) ? '<br><span class="atStepMode' + (step.mode_override ? ' atOver' : '') + '">🎮 ' + escapeHtml(modeSummary(eff)) + (step.mode_override ? ' (modifié pour ce scénario)' : '') + '</span>' : '') + '</div></div>' +
 '<label class="atStepPts" title="Durée prévue dans ce scénario (minutes). Vide = estimation automatique.">min <input type="number" min="1" max="600" class="form-control form-control-sm" value="' + (step.duration_override || '') + '" placeholder="' + Math.max(1, Math.round(estimateMinutes(e, { pick_count: step.pick_count }))) + '" data-dur aria-label="Durée prévue en minutes"></label>' +
      '<label class="atStepPts" title="Pioche : ne jouer que N questions tirées au hasard à chaque partie. Vide = toutes.">🎲 <input type="number" min="1" max="500" class="form-control form-control-sm" value="' + (step.pick_count || '') + '" placeholder="tout" data-pick aria-label="Nombre de questions tirées au hasard"></label>' +
      '<label class="atStepPts">pts <input type="number" min="1" class="form-control form-control-sm" value="' + stepPoints(step, e) + '" data-pts aria-label="Points par question"></label>' +
      '<span class="atActs">' + (group ? '' : '<button type="button" data-vote aria-label="Proposer au vote" title="Transformer en étape de vote (ajouter des options)">🗳</button>') + '<button type="button" data-open aria-label="Voir les questions" title="Voir / modifier les questions de l\'épreuve">📝</button><button type="button" data-modes aria-label="Mode de jeu" title="Mode de jeu pour ce scénario" aria-expanded="' + (step._modesOpen ? 'true' : 'false') + '">🎮</button><button type="button" data-up aria-label="Monter">↑</button><button type="button" data-down aria-label="Descendre">↓</button><button type="button" data-rm aria-label="Retirer du scénario">✕</button></span></li>' +
      (step._modesOpen ? '<li class="atStepModes" data-index="' + i + '"><div class="atHelp">Réglages de « ' + escapeHtml(e.name) + ' » <b>pour ce scénario uniquement</b> (l\'épreuve elle-même n\'est pas modifiée).</div>' + modeFormHtml() +
        '<button type="button" class="atBtn atSm" data-modes-reset' + (step.mode_override ? '' : ' disabled') + '>Revenir aux réglages de l\'épreuve</button></li>' : '') + link;
  }).join('');
  $list.html(html);
  renderScenarioTarget();
  // Formulaires de mode ouverts : remplis avec les reglages effectifs de l'etape.
  $list.find('.atStepModes').each(function(){
    var step = chosenEpreuvesForScenario[parseInt($(this).attr('data-index'), 10)], e = step && epreuveById(step.epreuve_id);
    if(e) modeFill($(this), effectiveModeSettings(step, e), step.response_type_override || e.response_type);
  });
}
$('#atScOrder').on('click', '[data-modes]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)]; if(!step) return;
  step._modesOpen = !step._modesOpen;
  renderScenarioSteps();
});
$('#atScOrder').on('change', '.atStepModes [data-m]', function(){
  var $panel = $(this).closest('.atStepModes');
  var step = chosenEpreuvesForScenario[parseInt($panel.attr('data-index'), 10)], e = step && epreuveById(step.epreuve_id);
  if(!e) return;
  modeRefresh($panel, step.response_type_override || e.response_type);
  step.mode_override = diffModeOverride($panel, e.mode_settings);
  onScenarioChanged();
});
$('#atScOrder').on('click', '[data-modes-reset]', function(){
  var step = chosenEpreuvesForScenario[parseInt($(this).closest('.atStepModes').attr('data-index'), 10)]; if(!step) return;
  step.mode_override = null;
  onScenarioChanged();
});
function stepIndex(el){ return parseInt($(el).closest('.atStep').attr('data-index'), 10); }
// Monter / descendre : une option bouge dans son vote ; une etape (ou tout un vote) saute par-dessus la voisine.
function moveStep(i, delta){
  var a = chosenEpreuvesForScenario, step = a[i];
  if(!step) return;
  if(step.vote_group){
    var other = a[i + delta];
    if(!other || other.vote_group !== step.vote_group) return;
    a[i + delta] = step; a[i] = other; onScenarioChanged();
  } else moveBlock(step, delta);
}
function moveBlock(step, delta){
  var blocks = scenarioBlocks(chosenEpreuvesForScenario);
  var i = blocks.findIndex(function(b){ return b.indexOf(step) !== -1; }), j = i + delta;
  if(i < 0 || j < 0 || j >= blocks.length) return;
  var t = blocks[i]; blocks[i] = blocks[j]; blocks[j] = t;
  setBlocks(blocks); onScenarioChanged();
}
$('#atScOrder').on('click', '[data-up]', function(){ moveStep(stepIndex(this), -1); });
$('#atScOrder').on('click', '[data-down]', function(){ moveStep(stepIndex(this), 1); });
function headGroup(el){ return Number($(el).closest('.atGroupHead').attr('data-group')); }
$('#atScOrder').on('click', '[data-vote]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)]; if(!step) return;
  step.vote_group = 1 + Math.max.apply(null, [0].concat(chosenEpreuvesForScenario.map(function(s){ return s.vote_group || 0; })));
  atScSetTarget(step.vote_group);
  onScenarioChanged();
});
$('#atScOrder').on('click', '[data-gadd]', function(){ atScSetTarget(headGroup(this)); });
$('#atScOrder').on('click', '[data-gup], [data-gdown]', function(){
  moveBlock(chosenEpreuvesForScenario[groupMembers(headGroup(this))[0]], $(this).is('[data-gup]') ? -1 : 1);
});
$('#atScOrder').on('click', '[data-gsplit]', function(){
  groupMembers(headGroup(this)).forEach(function(i){ chosenEpreuvesForScenario[i].vote_group = null; chosenEpreuvesForScenario[i].vote_last = false; });
  atScSetTarget(null);
  onScenarioChanged();
});
$('#atScOrder').on('change', '[data-glast]', function(){
  var on = this.checked;
  groupMembers(headGroup(this)).forEach(function(i){ chosenEpreuvesForScenario[i].vote_last = on; });
  onScenarioChanged();
});
$('#atScOrder').on('click', '[data-rm]', function(){
  chosenEpreuvesForScenario.splice(stepIndex(this), 1); onScenarioChanged();
});
$('#atScOrder').on('change', '[data-dur]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)]; if(!step) return;
  step.duration_override = parseInt($(this).val(), 10) > 0 ? parseInt($(this).val(), 10) : null; onScenarioChanged();
});
$('#atScOrder').on('change', '[data-pick]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)]; if(!step) return;
  step.pick_count = parseInt($(this).val(), 10) > 0 ? parseInt($(this).val(), 10) : null; onScenarioChanged();
});
$('#atScOrder').on('change', '[data-pts]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)], e = step && epreuveById(step.epreuve_id);
  if(!e) return;
  var value = parseInt($(this).val(), 10);
  step.default_points_override = (value && value !== e.default_points) ? value : null;
  onScenarioChanged();
});

// Glisser-deposer pour reordonner les etapes (fleches gardees pour le tactile).
var draggedStepIndex = null;
$('#atScOrder')
  .on('dragstart', '.atStep', function(ev){
    draggedStepIndex = parseInt($(this).attr('data-index'), 10);
    $(this).addClass('dragging');
    ev.originalEvent.dataTransfer.effectAllowed = 'move';
  })
  .on('dragend', '.atStep', function(){
    $(this).removeClass('dragging');
    $('#atScOrder .atStep').removeClass('dragOver');
    draggedStepIndex = null;
  })
  .on('dragover', '.atStep', function(ev){ ev.preventDefault(); $(this).addClass('dragOver'); })
  .on('dragleave', '.atStep', function(){ $(this).removeClass('dragOver'); })
  .on('drop', '.atStep', function(ev){
    ev.preventDefault();
    var target = parseInt($(this).attr('data-index'), 10);
    if(draggedStepIndex === null || draggedStepIndex === target) return;
    var over = chosenEpreuvesForScenario[target];
    var moved = chosenEpreuvesForScenario.splice(draggedStepIndex, 1)[0];
    moved.vote_group = over.vote_group; // depose sur une option : rejoint ce vote ; sur une etape seule : en sort
    moved.vote_last = over.vote_last;
    chosenEpreuvesForScenario.splice(target, 0, moved);
    draggedStepIndex = null;
    onScenarioChanged();
  });

// Nombre de scenarios qui utilisent une epreuve.
function scenariosUsing(epreuveId){
  return currentScenarios.filter(function(sc){ return (sc.epreuves || []).some(function(se){ return se.epreuve_id === epreuveId; }); });
}
// Controle « avant la soiree » d'une liste d'etapes : bilan + points a corriger (avec action de correction).
function scenarioReadiness(steps0, fx, auto){
  var steps = steps0.map(function(s){ return { step: s, e: epreuveById(s.epreuve_id) }; }).filter(function(x){ return x.e; });
  // Un vote ne joue qu'une de ses options : la duree et les points comptent la premiere seulement.
  var played = scenarioBlocks(steps0).map(function(b){ return steps.filter(function(x){ return x.step === b[0]; })[0]; }).filter(Boolean);
  var r = { steps: played, issues: [], oks: [] };
  var all = steps;
  steps = played;
  r.minutes = steps.reduce(function(sum, x){ return sum + estimateMinutes(x.e, x.step); }, 0);
  r.questions = steps.reduce(function(sum, x){ return sum + stepQuestionCount(x.e, x.step); }, 0);
  r.points = steps.reduce(function(sum, x){ return sum + stepQuestionCount(x.e, x.step) * stepPoints(x.step, x.e); }, 0);
  var bad = function(text, fix){ r.issues.push({ text: text, fix: fix || null }); };
  if(!steps.length){ bad('Le scénario est vide'); return r; }
  steps = all;
  var missEps = steps.filter(function(x){ return missingAnswers(x.e) > 0; });
  var missing = missEps.reduce(function(sum, x){ return sum + missingAnswers(x.e); }, 0);
  if(missing) bad(plural(missing, 'réponse manquante', 'réponses manquantes') + ' : ' + missEps.map(function(x){ return x.e.name + ' (' + missingAnswers(x.e) + ')'; }).join(', '), { type: 'answers', epreuve: missEps[0].e.id });
  else r.oks.push('Toutes les réponses sont renseignées');
  var annEps = steps.filter(function(x){ return modeNeedsAnnounce(effectiveModeSettings(x.step, x.e)) && missingTeasers(x.e) > 0; });
  if(annEps.length) bad('Annonces manquantes (obligatoires avec joker / pari) : ' + annEps.map(function(x){ return x.e.name; }).join(', '), { type: 'epreuve', epreuve: annEps[0].e.id });
  else r.oks.push('Annonces présentes pour les modes joker / pari');
  // Une epreuve n'est jouee qu'une fois : pas deux etapes fixes identiques (dans des votes, c'est permis).
  var ids = steps.filter(function(x){ return !x.step.vote_group; }).map(function(x){ return x.e.id; });
  if(new Set(ids).size !== ids.length) bad('Une épreuve apparaît plusieurs fois'); else r.oks.push('Pas de doublon');
  var lone = scenarioBlocks(steps0).filter(function(b){ return b[0].vote_group && b.length < 2; });
  if(lone.length) bad(plural(lone.length, 'étape de vote avec une seule option', 'étapes de vote avec une seule option'));
  var empty = steps.filter(function(x){ return x.e.questions.length === 0; });
  var short = steps.filter(function(x){ return x.e.questions.length > 0 && x.e.questions.length < 3; });
  if(empty.length) bad('Épreuve sans question : ' + empty.map(function(x){ return x.e.name; }).join(', '), { type: 'epreuve', epreuve: empty[0].e.id });
  else if(short.length) bad('Moins de 3 questions : ' + short.map(function(x){ return x.e.name; }).join(', '), { type: 'epreuve', epreuve: short[0].e.id });
  else r.oks.push('Chaque épreuve a au moins 3 questions');
  if(auto && auto.enabled){
    r.minutes = played.reduce(function(sum, x){
      var n = stepQuestionCount(x.e, x.step), t = x.e.timer_enabled && x.e.timer_seconds > 0 ? x.e.timer_seconds : auto.questionSeconds;
      return sum + (n * (t + auto.revealSeconds) + auto.recapSeconds + 20) / 60;
    }, 0);
    var nonQcm = steps.filter(function(x){ return (x.step.response_type_override || x.e.response_type) !== 'qcm'; });
    if(nonQcm.length) bad('Mode autonome : épreuves non QCM (ignorées, un animateur serait nécessaire) : ' + nonQcm.map(function(x){ return x.e.name; }).join(', '));
    else r.oks.push('Mode autonome : toutes les épreuves sont des QCM');
    var noDesc = steps.filter(function(x){ return !(x.e.description || '').trim(); });
    if(noDesc.length) bad('Mode autonome : pas de descriptif (explications affichées aux joueurs) : ' + noDesc.map(function(x){ return x.e.name; }).join(', '), { type: 'epreuve', epreuve: noDesc[0].e.id });
    else r.oks.push('Mode autonome : chaque épreuve a ses explications');
  }
  if(fx && fx.enabled && !(fx.rules || []).length) bad('Effets d\'écran activés mais aucune règle définie', { type: 'fx' });
  else if(fx && fx.enabled) r.oks.push('Effets d\'écran configurés');
  return r;
}
var TL_COLORS = ['#FF934F', '#4B967D', '#E0701F', '#c9a96e', '#7fb5a0'];
function renderScenarioSummary(){
  var fx = readScenarioFxForm();
  var r = scenarioReadiness(chosenEpreuvesForScenario, fx, readScenarioAutoForm());
  $('#atSumDur').text(Math.round(r.minutes));
  $('#atSumQ').text(r.questions);
  $('#atSumPts').text(r.points);
  var total = r.issues.length + r.oks.length, pct = total ? Math.round(r.oks.length * 100 / total) : 0;
  $('#atScReady').html('<div class="atRingBig' + (r.issues.length ? '' : ' ok') + '" style="--p:' + pct + '"><span>' + r.oks.length + '/' + total + '</span></div>' +
    '<b>' + (r.issues.length ? (r.oks.length ? 'Presque prêt' : 'À préparer') : '✓ Prêt pour la soirée') + '</b>' +
    (r.issues.length ? '<div class="atHelp">' + plural(r.issues.length, 'point à corriger', 'points à corriger') + '</div>' : ''));
  $('#atScCheck').html(r.issues.map(function(c){
    var fix = c.fix ? '<a href="#" class="atFix" data-fix="' + c.fix.type + '" data-ep="' + (c.fix.epreuve || '') + '">' + (c.fix.type === 'fx' ? 'Corriger →' : 'Compléter →') + '</a>' : '';
    return '<li><span class="atCk w">!</span><span>' + escapeHtml(c.text) + '</span>' + fix + '</li>';
  }).concat(r.oks.map(function(t){ return '<li><span class="atCk g">✓</span><span>' + escapeHtml(t) + '</span></li>'; })).join(''));
  // Frise proportionnelle des durees
  var $tl = $('#atScTimeline').empty(), legend = [];
  r.steps.forEach(function(x, i){
    var m = Math.max(0.5, estimateMinutes(x.e, x.step));
    $tl.append($('<div></div>').css({ flex: m + ' 1 0', background: TL_COLORS[i % TL_COLORS.length] }).attr('title', x.e.name + ' · ~' + Math.round(m) + ' min').text(m / r.minutes > 0.07 ? x.e.name : ''));
  });
  $('#atScTimelineLegend').text(r.steps.length ? 'Durée estimée : ' + fmtHM(r.minutes) + ' (temps de réponse + 25 s de lecture par question)' : '');
}
function fmtHM(min){ min = Math.round(min); return min >= 60 ? Math.floor(min / 60) + ' h ' + ('0' + (min % 60)).slice(-2) : min + ' min'; }
$('#atScCheck').on('click', '.atFix', function(ev){
  ev.preventDefault();
  var type = $(this).attr('data-fix'), id = parseInt($(this).attr('data-ep'), 10);
  if(type === 'fx'){ $('#atScFxBox').prop('open', true)[0].scrollIntoView({ behavior: 'smooth', block: 'center' }); return; }
  atFlush().then(function(){
    atShowTab('ep');
    if(type === 'answers'){ atQFilter = 'missing'; $('#atQFilter .atChip').attr('aria-pressed', 'false').filter('[data-f=missing]').attr('aria-pressed', 'true'); }
    selectEpreuve(id);
  });
});

// Cartes de la colonne « Scenarios »
function renderScenarioCards(){
  var q = ($('#atScCardSearch').val() || '').trim().toLowerCase();
  var list = currentScenarios.filter(function(sc){ return !q || (sc.name + ' ' + (sc.description || '')).toLowerCase().indexOf(q) !== -1; });
  $('#atScCards').html(list.length ? list.map(function(sc){
    var live = sc.id === currentScenarioId;
    var r = scenarioReadiness(live ? chosenEpreuvesForScenario : (sc.epreuves || []), live ? readScenarioFxForm() : sc.fx_rules, live ? readScenarioAutoForm() : (sc.vote_settings || {}).autopilot);
    var n = r.issues.length;
    return '<li class="atScCard" tabindex="0" data-id="' + sc.id + '"' + (live ? ' aria-current="true"' : '') + '><b>' + escapeHtml(sc.name) + '</b>' +
      (sc.description ? '<div class="atDesc">' + escapeHtml(sc.description) + '</div>' : '') +
      '<div class="atChips"><span class="atTag">' + plural(r.steps.length, 'épreuve') + '</span><span class="atTag">≈ ' + fmtHM(r.minutes) + '</span>' +
      (n ? '<span class="atTag atWarn">' + plural(n, 'point à corriger', 'points à corriger') + '</span>' : '<span class="atTag atOk">✓ Prêt</span>') + '</div>' +
      '<div class="atHelp">' + (atScPlayedAt[sc.name] ? 'Dernière partie : ' + new Date(atScPlayedAt[sc.name].at).toLocaleDateString('fr-BE', { day: 'numeric', month: 'short', year: 'numeric' }) + (atScPlayedAt[sc.name].teams ? ' · ' + plural(atScPlayedAt[sc.name].teams, 'équipe') : '') + (atScPlayedAt[sc.name].winner ? ' · 🏆 ' + escapeHtml(atScPlayedAt[sc.name].winner.team_name) : '') : (Object.keys(atScPlayedAt).length || Object.keys(atPlayedAt).length ? 'Jamais jouée' : '')) + '</div></li>';
  }).join('') : '<li class="atNone">Aucun scénario.</li>');
}
$('#atScCardSearch').on('input', renderScenarioCards);
$('#atScCards').on('click keydown', '.atScCard', function(ev){
  if(ev.type === 'keydown' && ev.key !== 'Enter' && ev.key !== ' ') return;
  ev.preventDefault();
  var id = parseInt($(this).attr('data-id'), 10);
  if(id === currentScenarioId) return;
  atFlush().then(function(){ selectScenario(id); });
});
$('#atScNewCard').on('click', function(){ $('#newScenarioButton').trigger('click'); });
function atScLeft(mode){ $('#atScCardsBox').prop('hidden', mode === 'lib'); $('#atScLibBox').prop('hidden', mode !== 'lib'); }
$('#atScAddEp').on('click', function(){ atScTargetGroup = null; renderScenarioTarget(); atScLeft('lib'); $('#atScSearch').trigger('focus'); });
$('#atScBack').on('click', function(){ atScSetTarget(null); });

// ---- Enregistrement automatique du scenario ----
function scenarioPayload(){
  return { name: $('#scenarioNameInput').val().trim() || 'Sans nom',
    description: $('#scenarioDescriptionInput').val().trim(),
    show_menu_on_display: $('#scenarioShowMenuOnDisplayInput').is(':checked'),
    vote_settings: readScenarioVoteForm(),
    fx_rules: readScenarioFxForm(),
    epreuves: chosenEpreuvesForScenario.map(function(s){
      return { epreuve_id: s.epreuve_id, response_type_override: s.response_type_override, default_points_override: s.default_points_override, mode_override: s.mode_override || null, duration_override: s.duration_override || null, pick_count: s.pick_count || null, vote_group: s.vote_group || null, vote_last: !!s.vote_last };
    }) };
}
// ---- Annuler : etats precedents de chaque scenario, le temps de la session ----
var atScHistory = {};
function recordScenarioHistory(id, payload){
  var h = atScHistory[id], now = JSON.stringify(payload);
  if(!h || h.last === now) return;
  var before = JSON.parse(h.last);
  var key = Object.keys(payload).filter(function(k){ return JSON.stringify(payload[k]) !== JSON.stringify(before[k]); }).join();
  // La frappe dans le nom ou le descriptif ne compte que pour une seule annulation.
  if(!(/^(name|description)$/.test(key) && key === h.key && Date.now() - h.at < 1500)){
    h.stack.push(h.last);
    if(h.stack.length > 100) h.stack.shift();
  }
  h.last = now; h.key = key; h.at = Date.now();
}
function renderScenarioUndo(){
  var h = atScHistory[currentScenarioId];
  $('#atScUndo').prop('disabled', !(h && h.stack.length));
}
function undoScenarioChange(){
  var scenario = curScenario(); if(!scenario) return;
  var h = atScHistory[scenario.id]; if(!h || !h.stack.length) return;
  var previous = JSON.parse(h.stack.pop());
  previous.epreuves = previous.epreuves.filter(function(s){ return epreuveById(s.epreuve_id); });
  previous.show_menu_on_display = previous.show_menu_on_display ? 1 : 0;
  $.extend(scenario, previous);
  fillScenarioEditor(scenario);
  renderScenarioSelect();
  h.last = JSON.stringify(scenarioPayload()); h.key = '';
  onScenarioChanged(); // meme etat que h.last : enregistre sans nouvel historique
}
$('#atScUndo').on('click', undoScenarioChange);
$(document).on('keydown', function(e){
  if(!(e.ctrlKey || e.metaKey) || e.shiftKey || String(e.key).toLowerCase() !== 'z') return;
  if($(e.target).is('input:not([type=checkbox]):not([type=radio]), textarea') || !$('#atScUndo').is(':visible')) return;
  e.preventDefault(); undoScenarioChange();
});

function onScenarioChanged(){
  var scenario = curScenario(); if(!scenario) return;
  var payload = scenarioPayload();
  recordScenarioHistory(scenario.id, payload);
  renderScenarioUndo();
  scenario.name = payload.name;
  scenario.description = payload.description;
  scenario.show_menu_on_display = payload.show_menu_on_display ? 1 : 0;
  scenario.vote_settings = payload.vote_settings;
  scenario.fx_rules = payload.fx_rules;
  scenario.epreuves = payload.epreuves.map(function(p){ return $.extend({}, p); });
  renderScenarioView();
  var id = scenario.id;
  atScheduleSave('sc' + id, function(){
    return atApi('PUT', '/api/scenarios/' + id, payload).then(function(){ loadScenariosList(); });
  });
}
$('#scenarioDescriptionInput').on('input', onScenarioChanged);
$('#scenarioNameInput').on('input', function(){
  var scenario = curScenario(); if(!scenario) return;
  scenario.name = $(this).val().trim() || 'Sans nom';
  $('#atScSelect option:selected').text(scenario.name); $('#atScTitle').text(scenario.name);
  onScenarioChanged();
});
$('#atScSide').on('input change', 'input, select', onScenarioChanged);

$('#newScenarioButton').on('click', function(){
  atFlush().then(function(){
    return atApi('POST', '/api/scenarios', { name: 'Nouveau scénario', show_menu_on_display: true, epreuves: [] });
  }).then(function(res){
    return loadScenariosForAtelier().then(function(){ selectScenario(res.id); loadScenariosList(); $('#scenarioNameInput').trigger('focus').trigger('select'); });
  });
});
$('#atScDuplicate').on('click', function(){
  var scenario = curScenario(); if(!scenario) return;
  atFlush().then(function(){
    var payload = scenarioPayload(); payload.name = payload.name + ' (copie)';
    return atApi('POST', '/api/scenarios', payload);
  }).then(function(res){
    return loadScenariosForAtelier().then(function(){ selectScenario(res.id); loadScenariosList(); });
  });
});
$('#deleteScenarioButton').on('click', function(){
  var scenario = curScenario(); if(!scenario) return;
  // Epreuves qui ne servent que dans ce scenario (les autres scenarios n'en dependent pas).
  var elsewhere = {};
  currentScenarios.forEach(function(s){ if(s.id !== scenario.id) s.epreuves.forEach(function(se){ elsewhere[se.epreuve_id] = true; }); });
  var exclusive = [];
  scenario.epreuves.forEach(function(se){
    var e = epreuveById(se.epreuve_id);
    if(e && !elsewhere[se.epreuve_id] && exclusive.indexOf(e) === -1) exclusive.push(e);
  });
  confirmAction('Supprimer le scénario « ' + scenario.name + ' » ?', function(){
    var withEpreuves = false;
    if(exclusive.length){
      withEpreuves = window.confirm('Supprimer AUSSI les ' + exclusive.length + ' épreuve(s) qui ne servent que dans ce scénario (avec leurs questions et leurs médias) ?\n\n' +
        exclusive.map(function(e){ return '• ' + e.name + ' (' + e.questions.length + ' questions)'; }).join('\n') +
        '\n\nOK = les supprimer · Annuler = les garder (seul le scénario est supprimé)');
    }
    atFlush().then(function(){ return atApi('DELETE', '/api/scenarios/' + scenario.id + (withEpreuves ? '?withEpreuves=1' : '')); }).then(function(res){
      if(withEpreuves && res && res.deletedEpreuves) showToast(res.deletedEpreuves.length + ' épreuve(s) supprimée(s) avec le scénario.', 'success');
      return Promise.all([loadEpreuves(), loadScenariosForAtelier()]);
    }).then(function(){
      renderEpreuvesList();
      selectScenario(currentScenarios.length ? currentScenarios[0].id : null);
      loadScenariosList();
    });
  });
});
$('#atScLaunch').on('click', function(){
  var scenario = curScenario(); if(!scenario) return;
  atFlush().then(function(){
    $('#atelierModal').modal('hide');
    $('#scenarioSelect').val(String(scenario.id));
    $('#launchScenarioButton').trigger('click');
  });
});

// ---- Ouverture / onglets de l'atelier ----
function atShowTab(tab){
  $('.atTab').each(function(){ $(this).attr('aria-selected', String($(this).attr('data-tab') === tab)); });
  $('#atelierEp').prop('hidden', tab !== 'ep');
  $('#atelierSc').prop('hidden', tab !== 'sc');
  if(tab === 'sc') renderScenarioView();
  else renderEpreuvesList();
}
// ---- Aller voir les questions d'une epreuve depuis le deroule, puis revenir au scenario au meme endroit ----
var atReturn = null; // { scenarioId, scroll }
function atClearReturn(){ atReturn = null; $('#atBackToSc').prop('hidden', true); }
$('#atScOrder').on('click', '[data-open]', function(){
  var step = chosenEpreuvesForScenario[stepIndex(this)], scenario = curScenario();
  if(!step || !scenario) return;
  var scroll = $('#atelierModal .atBody').scrollTop();
  atFlush().then(function(){
    atReturn = { scenarioId: scenario.id, scroll: scroll };
    $('#atBackToSc').text('← Retour à « ' + scenario.name + ' »').prop('hidden', false);
    selectEpreuve(step.epreuve_id);
    atShowTab('ep');
    $('#atelierModal .atBody').scrollTop(0);
  });
});
$('#atBackToSc').on('click', function(){
  var back = atReturn; if(!back) return;
  atClearReturn();
  atFlush().then(function(){
    selectScenario(back.scenarioId);
    atShowTab('sc');
    $('#atelierModal .atBody').scrollTop(back.scroll);
  });
});
$('#atelierModal').on('hidden.bs.modal', atClearReturn);

$('.atTab').on('click', function(){
  atClearReturn();
  var tab = $(this).attr('data-tab');
  atFlush().then(function(){ atShowTab(tab); });
});
function openAtelier(tab){
  Promise.all([loadEpreuves(), loadScenariosForAtelier(), loadFxCatalog(), loadPlayHistory()]).then(function(){
    selectEpreuve(curEpreuve() ? currentEpreuveId : (currentEpreuves.length ? currentEpreuves[0].id : null));
    selectScenario(curScenario() ? currentScenarioId : (currentScenarios.length ? currentScenarios[0].id : null));
    atShowTab(tab);
    atStatus('Enregistré');
    $('#atelierModal').modal('show');
  });
}
$( "#manageEpreuvesButton" ).on( "click", function(){ openAtelier('ep'); });
$( "#manageScenariosButton" ).on( "click", function(){ openAtelier('sc'); });
$('#atelierModal').on('hide.bs.modal', function(){ atFlush(); });
$('#atelierModal').on('hidden.bs.modal', function(){ loadScenariosList(); });

$( "#openHelpModalButton" ).on( "click", function(){
  $('#helpModal').modal('show');
});

// Porte d'entree mot de passe de l'ecran gestionnaire (voir index.html, qui
// l'affiche/masque immediatement au chargement selon localStorage). La
// verification passe par le serveur (POST /api/login) : le mot de passe n'est
// jamais present en clair dans le JS servi au navigateur. Le serveur limite
// aussi les tentatives (429 avec retryAfterSeconds au-dela de 5 echecs).
var MANAGER_SESSION_DURATION_MS = 12 * 60 * 60 * 1000; // 12h : tient toute une soiree sans redemander, sans rester ouvert indefiniment
function attemptManagerLogin(){
  var password = $('#managerLoginPasswordInput').val();
  fetch(BUZZ_SERVER_URL + '/api/login', {
    method: 'POST', headers: {'Content-Type':'application/json'}, body: JSON.stringify({ password: password })
  }).then(function(r){
    return r.json().then(function(data){ return { status: r.status, data: data }; });
  }).then(function(result){
    if(result.status === 200){
      localStorage.setItem('managerAuthenticatedUntil', String(Date.now() + MANAGER_SESSION_DURATION_MS));
      if(result.data && result.data.token) localStorage.setItem('managerToken', result.data.token);
      location.reload(); // recharge listes et connexion avec le jeton
    } else if(result.status === 429){
      var minutes = Math.ceil((result.data.retryAfterSeconds || 0) / 60);
      $('#managerLoginError').text('Trop de tentatives, réessayez dans ' + minutes + ' minute' + (minutes !== 1 ? 's' : '') + '.').prop('hidden', false);
    } else {
      $('#managerLoginError').text('Mot de passe incorrect.').prop('hidden', false);
    }
  }).catch(function(){
    showToast('Impossible de contacter le serveur.', 'error');
  });
}
if(APP_MODE === 'control'){
  $( "#managerLoginSubmitButton" ).on( "click", attemptManagerLogin );
  $( "#managerLoginPasswordInput" ).on( "keydown", function(e){
    if(e.key === 'Enter') attemptManagerLogin();
  });
}

$( "#managerLogoutButton" ).on( "click", function(){
  localStorage.removeItem('managerAuthenticatedUntil');
  localStorage.removeItem('managerToken');
  try { sessionStorage.setItem('managerNoGateway', '1'); } catch(e){} // ne pas se reconnecter aussitot via la passerelle
  location.reload();
});

$( "#openChangePasswordModalButton" ).on( "click", function(){
  $('#currentPasswordInput, #newPasswordInput, #confirmNewPasswordInput').val('');
  $('#changePasswordError').prop('hidden', true);
  $('#changePasswordModal').modal('show');
});

$( "#changePasswordSubmitButton" ).on( "click", function(){
  var currentPassword = $('#currentPasswordInput').val();
  var newPassword = $('#newPasswordInput').val();
  var confirmNewPassword = $('#confirmNewPasswordInput').val();
  var $error = $('#changePasswordError');
  if(newPassword.length < 8){
    $error.text('Le nouveau mot de passe doit faire au moins 8 caractères.').prop('hidden', false);
    return;
  }
  if(newPassword !== confirmNewPassword){
    $error.text('Les deux mots de passe ne correspondent pas.').prop('hidden', false);
    return;
  }
  fetch(BUZZ_SERVER_URL + '/api/change-password', {
    method: 'POST', headers: {'Content-Type':'application/json'},
    body: JSON.stringify({ currentPassword: currentPassword, newPassword: newPassword })
  }).then(function(r){
    return r.json().then(function(data){ return { status: r.status, data: data }; });
  }).then(function(result){
    if(result.status === 200){
      if(result.data.token){ localStorage.setItem('managerToken', result.data.token); if(buzzSocket) buzzSocket.emit('auth-control', result.data.token); }
      $('#changePasswordModal').modal('hide');
      showToast('Mot de passe changé avec succès.', 'success');
    } else if(result.status === 429){
      var minutes = Math.ceil((result.data.retryAfterSeconds || 0) / 60);
      $error.text('Trop de tentatives, réessayez dans ' + minutes + ' minute' + (minutes !== 1 ? 's' : '') + '.').prop('hidden', false);
    } else if(result.status === 401){
      $error.text('Mot de passe actuel incorrect.').prop('hidden', false);
    } else {
      $error.text('Mot de passe trop court.').prop('hidden', false);
    }
  }).catch(function(){
    showToast('Impossible de contacter le serveur.', 'error');
  });
});

// ---- Raccourcis clavier (gestionnaire uniquement) ----
// Plus rapide que la souris en plein direct pour les actions les plus
// frequentes du buzzer et de la navigation entre questions. Desactives des
// qu'un champ de saisie a le focus (pour ne pas interferer avec la frappe
// dans un formulaire), et quand une modale Bootstrap est ouverte (pour ne pas
// declencher une action de jeu en arriere-plan pendant l'edition d'une
// epreuve/d'un scenario).
$(document).on('keydown', function(e){
  if(APP_MODE !== 'control') return;
  var tag = (document.activeElement && document.activeElement.tagName) || '';
  if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable)) return;
  if($('.modal.show').length) return;
  switch(e.key){
    case ' ':
      e.preventDefault(); // evite de faire defiler la page
      if($('.buzzerCollect').hasClass('buzzOff')) break;
      $('#openBuzzButton').trigger('click');
      break;
    case 'l': case 'L':
      if($('.buzzerCollect').hasClass('buzzOff')) break;
      $('#lockAllButton').trigger('click');
      break;
    case 'u': case 'U':
      if($('.buzzerCollect').hasClass('buzzOff')) break;
      $('#unlockAllButton').trigger('click');
      break;
    case 'r': case 'R':
      if($('.buzzerCollect').hasClass('buzzOff')) break;
      $('#unlockRemainingButton').trigger('click');
      break;
    case 'ArrowRight':
      $('#nextQuestionButton').trigger('click');
      break;
    case '?':
      $('#helpModal').modal('show');
      break;
    case 'ArrowLeft':
      $('#prevQuestionButton').trigger('click');
      break;
    default:
      return;
  }
});

// =====================================================================================================
// Modeles de modes, regles en clair, simulateur de points, reprise, export/import, repetition generale,
// effets sonores/visuels du projecteur, accessibilite.
// =====================================================================================================
var MODE_DEFAULTS = {
  mode: 'classic', timeFloorPct: 20, timeWindow: 30, penalty: 5, decisionSeconds: 20, revealWhenAllDecided: true,
  capPerQuestion: 0, capPerEpreuve: 0, hidePanel: false, hideNote: false, hideScores: false, rank1: 10, rank2: 6, rankOthers: 3,
  joker: { enabled: false, multiplier: 2, count: 1, scope: 'scenario' }, bet: { enabled: false },
  elimination: { enabled: false, lives: 1, bonus: 20 }, chain: { enabled: false, cap: 3 },
  catchup: { enabled: false, maxBonusPct: 50, onlyLast: false, visible: true }
};
var MODE_PRESETS = {
  music: { label: '🎵 Quiz musical (vite = plus de points)', s: { mode: 'timecounts', timeFloorPct: 30 } },
  culture: { label: '🧠 Culture G (tous copains + chaîne)', s: { mode: 'allfriends', chain: { enabled: true, cap: 3 } } },
  duel: { label: '⚡ Duel au buzzer (le meilleur gagne)', s: { mode: 'bestwins', penalty: 5 } },
  survivor: { label: '💀 Survivor (éliminatoire, 2 vies)', s: { mode: 'allfriends', elimination: { enabled: true, lives: 2, bonus: 20 } } },
  friendly: { label: '🤝 Convivial (tous copains + rattrapage)', s: { mode: 'allfriends', catchup: { enabled: true, maxBonusPct: 50, onlyLast: false, visible: false } } },
  finale: { label: '🏆 Finale (pari + scores masqués)', s: { mode: 'allfriends', bet: { enabled: true }, hideScores: true, capPerQuestion: 60 } }
};

// Regle en clair, pour l'animateur (et le projecteur) : une phrase par reglage actif.
function modeRules(s){
  if(!s) return '';
  var out = [];
  out.push({
    classic: s.forceAuto ? 'Chaque bonne réponse rapporte les points de l\'épreuve, attribués automatiquement.' : 'Points saisis à la main par l\'animateur.',
    allfriends: 'Chaque équipe qui répond juste gagne les points de la question.',
    timecounts: 'Plus on répond vite, plus on gagne (jusqu\'à ' + s.timeFloorPct + ' % du maximum au bout du temps).',
    bestwins: 'Seule la première bonne réponse marque ; chaque erreur coûte ' + s.penalty + ' pts.',
    ranking: 'Bonnes réponses : 1re ' + s.rank1 + ' pts, 2e ' + s.rank2 + ' pts, ensuite ' + s.rankOthers + ' pts.',
    suddendeath: 'La première équipe qui prend la main la garde tant qu\'elle répond juste.'
  }[s.mode] || '');
  if(s.joker && s.joker.enabled) out.push('🃏 Joker : points ×' + s.joker.multiplier + ' (' + s.joker.count + ' par équipe, annoncé avant la question).');
  if(s.bet && s.bet.enabled) out.push('🎲 Pari : mise de 1, 5, 10 ou 50 points (dans la limite de ses points) ; si juste on gagne la mise seule (pas les points de la question), sinon on la perd. Sans mise, aucun point.');
  if(s.elimination && s.elimination.enabled) out.push('❤ ' + s.elimination.lives + ' vie(s) par équipe ; la dernière en jeu gagne ' + s.elimination.bonus + ' pts.');
  if(s.chain && s.chain.enabled) out.push('🔥 Chaîne : bonnes réponses d\'affilée ×2, ×3… (max ×' + s.chain.cap + ').');
  if(s.catchup && s.catchup.enabled) out.push('⬆ Rattrapage : jusqu\'à +' + s.catchup.maxBonusPct + ' % pour les équipes en retard' + (s.catchup.onlyLast ? ' (dernière seulement)' : '') + '.');
  if(s.capPerQuestion > 0) out.push('Gain plafonné à ' + s.capPerQuestion + ' pts par question.');
  if(s.capPerEpreuve > 0) out.push('Gain plafonné à ' + s.capPerEpreuve + ' pts sur l\'épreuve.');
  if(s.hideScores) out.push('🔒 Scores masqués pendant l\'épreuve.');
  return out.join(' ');
}

// Modele : remplit le formulaire (reglages par defaut + modele) puis declenche la sauvegarde habituelle.
$(document).on('change', '[data-preset]', function(){
  var key = $(this).val();
  if(!key || !MODE_PRESETS[key]) return;
  var $form = $(this).closest('.atModeForm');
  var merged = $.extend(true, {}, MODE_DEFAULTS, MODE_PRESETS[key].s);
  modeFill($form, merged);
  $(this).val('');
  $form.find('[data-m="mode"]').trigger('change');
});

// Regle en clair + simulateur de points sous le formulaire de mode.
var modeSimTimer = null;
function modeFormUpdateExtras($form){
  $form.find('[data-m-rules]').text('📖 ' + (modeRules(modeRead($form)) || ''));
  var $sim = $form.find('.atModeSim');
  if(!$sim.length || !$sim[0].open) return;
  clearTimeout(modeSimTimer);
  modeSimTimer = setTimeout(function(){
    var settings = modeRead($form);
    var teams = $sim.find('[data-sim-row]').map(function(){
      var $r = $(this);
      return { name: $r.find('[data-sim="name"]').val(), score: parseInt($r.find('[data-sim="score"]').val(), 10) || 0,
        outcome: $r.find('[data-sim="outcome"]').val(), seconds: parseFloat($r.find('[data-sim="seconds"]').val()) || 0,
        joker: $r.find('[data-sim="joker"]').is(':checked'), bet: parseInt($r.find('[data-sim="bet"]').val(), 10) || 0 };
    }).get();
    atApi('POST', '/api/modes/preview', { settings: settings, defaultPoints: parseInt($sim.find('[data-sim-points]').val(), 10) || 10, teams: teams }).then(function(res){
      $sim.find('[data-sim-row]').each(function(i){
        var r = res.rows[i]; if(!r) return;
        $(this).find('[data-sim-out]').html('<b class="' + (r.delta > 0 ? 'simUp' : (r.delta < 0 ? 'simDown' : '')) + '">' + (r.delta > 0 ? '+' : '') + r.delta + '</b> <small>' + escapeHtml(r.text) + '</small>');
      });
    }).catch(function(){});
  }, 250);
}
$(document).on('input change', '.atModeForm', function(){ modeFormUpdateExtras($(this)); });
document.addEventListener('toggle', function(e){
  if(e.target && e.target.classList && e.target.classList.contains('atModeSim')) modeFormUpdateExtras($(e.target).closest('.atModeForm'));
}, true);
// La regle en clair s'affiche aussi a l'ouverture (apres remplissage du formulaire).
setInterval(function(){
  $('.atModeForm:visible').each(function(){
    var $f = $(this), txt = '📖 ' + (modeRules(modeRead($f)) || '');
    var $line = $f.find('[data-m-rules]');
    if($line.text() !== txt) $line.text(txt);
  });
}, 1000);

// ---- Reprise apres coupure ----
function renderResumeBanner(state){
  if(APP_MODE !== 'control') return;
  var r = state.resume;
  $('#resumeBanner').prop('hidden', !r);
  if(r){
    var d = new Date(r.savedAt);
    $('#resumeText').text('↩ Une partie était en cours (' + r.teams + ' équipe' + (r.teams > 1 ? 's' : '') + ', enregistrée à ' +
      ('0' + d.getHours()).slice(-2) + ':' + ('0' + d.getMinutes()).slice(-2) + '). La reprendre ?');
  }
}
$(document).on('click', '#resumeGameButton', function(){ if(buzzSocket) buzzSocket.emit('resume-game'); });
$(document).on('click', '#resumeDiscardButton', function(){ if(buzzSocket) buzzSocket.emit('discard-snapshot'); });

// ---- Export / import d'archives ----
function atDownload(path, filename){
  return fetch(BUZZ_SERVER_URL + path).then(function(r){
    if(!r.ok) throw new Error('HTTP ' + r.status);
    return r.blob();
  }).then(function(blob){
    var a = document.createElement('a');
    a.href = URL.createObjectURL(blob); a.download = filename;
    document.body.appendChild(a); a.click();
    setTimeout(function(){ URL.revokeObjectURL(a.href); a.remove(); }, 1000);
  }).catch(function(){ showToast('Export impossible.', 'error'); });
}
function atSlug(text){ return String(text || 'export').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '').replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'export'; }
$('#atExportEpreuveButton').on('click', function(){
  var e = curEpreuve(); if(!e){ showToast('Sélectionnez une épreuve.', 'error'); return; }
  atFlush(); atDownload('/api/export?epreuves=' + e.id, 'epreuve-' + atSlug(e.name) + '.zip');
});
$('#atExportAllButton').on('click', function(){ atFlush(); atDownload('/api/export', 'quiz-complet.zip'); });
$('#atScExport').on('click', function(){
  var s = curScenario(); if(!s){ showToast('Sélectionnez un scénario.', 'error'); return; }
  atFlush(); atDownload('/api/export?scenarios=' + s.id, 'scenario-' + atSlug(s.name) + '.zip');
});
// Menus deroulants « Nouvelle ▾ » / « ⋯ » de l'Atelier
$('#atelierModal').on('click', '[data-menu]', function(ev){
  ev.stopPropagation();
  var $list = $(this).siblings('.atMenuList'), open = $list.prop('hidden');
  $('#atelierModal .atMenuList').prop('hidden', true); $('#atelierModal [data-menu]').attr('aria-expanded', 'false');
  $list.prop('hidden', !open); $(this).attr('aria-expanded', String(open));
});
$('#atelierModal').on('click', '.atMenuList button', function(){ $('#atelierModal .atMenuList').prop('hidden', true); $('#atelierModal [data-menu]').attr('aria-expanded', 'false'); });
$(document).on('click', function(){ $('#atelierModal .atMenuList').prop('hidden', true); });
$(document).on('keydown', function(ev){ if(ev.key === 'Escape') $('#atelierModal .atMenuList').prop('hidden', true); });
$('#atImportButton, #atScImport, #atScImportCard').on('click', function(){ $('#atImportFile').val('').trigger('click'); });
// Fenetre plein ecran de progression d'import. L'envoi est suivi en pourcentage (XMLHttpRequest) ; le traitement par
// le serveur, d'une duree inconnue, est une barre animee. Fermer la page pendant l'envoi annule tout proprement (le
// serveur ne traite l'archive qu'une fois recue en entier, dans une transaction : tout ou rien).
var importBusy = false;
function importOverlay(show, title, step, pct){
  var $o = $('#atImportOverlay');
  if(!show){ $o.prop('hidden', true); importBusy = false; return; }
  importBusy = true;
  $o.prop('hidden', false);
  if(title) $('#atImportOverlayTitle').text(title);
  $('#atImportStep').text(step || '');
  var indeterminate = pct == null;
  $o.toggleClass('isIndeterminate', indeterminate);
  $('#atImportBarFill').css('width', indeterminate ? '' : pct + '%');
  $('#atImportPct').text(indeterminate ? '…' : pct + ' %');
}
window.addEventListener('beforeunload', function(ev){ if(importBusy){ ev.preventDefault(); ev.returnValue = ''; } });
function atPostImport(buf, query, title){
  return new Promise(function(resolve, reject){
    var xhr = new XMLHttpRequest();
    xhr.open('POST', BUZZ_SERVER_URL + '/api/import' + query);
    if(managerToken()) xhr.setRequestHeader('X-Manager-Token', managerToken());
    xhr.setRequestHeader('Content-Type', 'application/octet-stream');
    var mb = (buf.byteLength / 1048576).toFixed(buf.byteLength > 10485760 ? 0 : 1) + ' Mo';
    importOverlay(true, title, 'Envoi de l\'archive (' + mb + ')…', 0);
    xhr.upload.onprogress = function(ev){
      if(ev.lengthComputable) importOverlay(true, title, 'Envoi de l\'archive (' + mb + ')…', Math.min(99, Math.floor(ev.loaded / ev.total * 100)));
    };
    xhr.upload.onload = function(){ importOverlay(true, title, 'Traitement par le serveur…', null); };
    xhr.onerror = function(){ reject(new Error('connexion perdue avec le serveur')); };
    xhr.onabort = function(){ reject(new Error('envoi interrompu')); };
    xhr.onload = function(){
      var d = null; try { d = JSON.parse(xhr.responseText); } catch(e){ /* reponse non JSON */ }
      if(xhr.status < 200 || xhr.status >= 300 || !d || d.error) reject(new Error((d && d.error) || ('HTTP ' + xhr.status)));
      else resolve(d);
    };
    xhr.send(buf);
  }).then(function(d){ importOverlay(false); return d; }, function(err){ importOverlay(false); throw err; });
}
function atImportSummary(r){
  var lines = [];
  if(r.epreuves.created.length) lines.push('Épreuves à créer : ' + r.epreuves.created.join(', '));
  if(r.epreuves.replaced && r.epreuves.replaced.length) lines.push('Épreuves à REMPLACER (questions et réglages écrasés) : ' + r.epreuves.replaced.join(', '));
  if(r.epreuves.reused.length) lines.push('Épreuves déjà présentes (réutilisées) : ' + r.epreuves.reused.join(', '));
  if(r.scenarios.created.length) lines.push('Scénarios à créer : ' + r.scenarios.created.join(', '));
  if(r.scenarios.replaced && r.scenarios.replaced.length) lines.push('Scénarios à REMPLACER (déroulé et réglages écrasés) : ' + r.scenarios.replaced.join(', '));
  if(r.scenarios.skipped.length) lines.push('Scénarios ignorés (déjà présents) : ' + r.scenarios.skipped.join(', '));
  lines.push('Médias à copier : ' + r.medias);
  if(r.warnings.length) lines.push('⚠ ' + r.warnings.slice(0, 6).join('\n⚠ '));
  return lines.join('\n');
}
function atReloadAfterImport(){
  return Promise.all([loadEpreuves(), loadScenariosForAtelier()]).then(function(){
    selectEpreuve(curEpreuve() ? currentEpreuveId : (currentEpreuves.length ? currentEpreuves[0].id : null));
    selectScenario(curScenario() ? currentScenarioId : (currentScenarios.length ? currentScenarios[0].id : null));
    loadScenariosList();
  });
}
function atTrashLoad(){
  fetch(BUZZ_SERVER_URL + '/api/trash').then(function(r){ return r.json(); }).then(function(list){
    $('#atTrashList').html(list.length ? list.map(function(t){
      return '<li data-file="' + escapeHtml(t.file) + '"><div class="atGrow"><b>' + escapeHtml(t.label) + '</b><br><small>' + new Date(t.at).toLocaleString('fr-BE') + ' · ' + (t.size / 1048576).toFixed(1) + ' Mo</small></div>' +
        '<button type="button" class="atBtn atSm atPri" data-restore>Restaurer</button><button type="button" class="atBtn atSm atDel" data-purge aria-label="Supprimer définitivement">✕</button></li>';
    }).join('') : '<li class="atNone">La corbeille est vide.</li>');
  });
}
$('#atTrashButton').on('click', function(){ $('#atTrash').prop('hidden', false); atTrashLoad(); });
$('#atTrashClose').on('click', function(){ $('#atTrash').prop('hidden', true); });
$('#atTrashList').on('click', '[data-restore]', function(){
  var file = $(this).closest('li').attr('data-file');
  if(!confirm('Restaurer cette sauvegarde ? Les éléments de même nom seront remplacés par la copie.')) return;
  fetch(BUZZ_SERVER_URL + '/api/trash/' + encodeURIComponent(file) + '/restore', { method: 'POST' }).then(function(r){ return r.json(); }).then(function(d){
    if(d.error) throw new Error(d.error);
    return atReloadAfterImport().then(function(){ showToast('Sauvegarde restaurée.', 'success'); $('#atTrash').prop('hidden', true); });
  }).catch(function(err){ alert('Restauration impossible : ' + err.message); });
});
$('#atTrashList').on('click', '[data-purge]', function(){
  var file = $(this).closest('li').attr('data-file');
  if(!confirm('Supprimer définitivement cette sauvegarde ?')) return;
  fetch(BUZZ_SERVER_URL + '/api/trash/' + encodeURIComponent(file), { method: 'DELETE' }).then(atTrashLoad);
});
var atImportPending = null;
$('#atImportFile').on('change', function(){
  var file = this.files && this.files[0]; if(!file) return;
  atImportPending = file;
  $('#atImportChoiceFile').text('Fichier : ' + file.name + ' (' + (file.size / 1048576).toFixed(1) + ' Mo)');
  $('#atImportChoice input[value=skip]').prop('checked', true);
  $('#atImportChoice').prop('hidden', false);
});
$('#atImportChoiceCancel').on('click', function(){ atImportPending = null; $('#atImportChoice').prop('hidden', true); });
$('#atImportChoiceGo').on('click', function(){
  var file = atImportPending; if(!file) return;
  var conflict = $('#atImportChoice input[name=atImportMode]:checked').val() || 'skip';
  $('#atImportChoice').prop('hidden', true); atImportPending = null;
  atStatus('Analyse de l\'archive…');
  file.arrayBuffer().then(function(buf){
    return atPostImport(buf, '?dry=1&conflict=' + conflict, 'Analyse de l\'archive…').then(function(preview){
      var nothing = !preview.epreuves.created.length && !preview.scenarios.created.length && !(preview.epreuves.replaced || []).length && !(preview.scenarios.replaced || []).length;
      if(nothing){ alert('Rien à importer.\n\n' + atImportSummary(preview)); atStatus('Enregistré'); return null; }
      if(!confirm('Importer cette archive ?\n\n' + atImportSummary(preview))){ atStatus('Enregistré'); return null; }
      atStatus('Import en cours…');
      return atPostImport(buf, '?conflict=' + conflict, 'Import en cours…').then(function(done){
        return atReloadAfterImport().then(function(){
          atStatus('Enregistré');
          showToast('Import terminé : ' + (done.epreuves.created.length + (done.epreuves.replaced || []).length) + ' épreuve(s), ' + (done.scenarios.created.length + (done.scenarios.replaced || []).length) + ' scénario(s), ' + done.medias + ' média(s).', 'success');
        });
      });
    });
  }).catch(function(err){ atStatus('Enregistré'); alert('Import impossible : ' + err.message); });
});

// ---- Repetition generale d'un scenario ----
$('#atScSimRun').on('click', function(){
  var sc = curScenario(); if(!sc) return;
  var $res = $('#atScSimResult').text('Simulation en cours…');
  Promise.resolve(atFlush()).then(function(){
    return atApi('POST', '/api/scenarios/' + sc.id + '/simulate', { teams: parseInt($('#atScSimTeams').val(), 10), runs: 300 });
  }).then(function(r){
    var html = '<table class="atSimTable"><thead><tr><th>Équipe</th><th>Score moyen</th><th>Chances de gagner</th></tr></thead><tbody>';
    r.avgFinal.forEach(function(v, i){
      html += '<tr><td>' + (i === 0 ? 'Niveau le plus fort' : (i === r.teams - 1 ? 'Niveau le plus faible' : 'Équipe ' + (i + 1))) + '</td><td>' + v + ' pts</td><td>' + r.winChance[i] + ' %</td></tr>';
    });
    html += '</tbody></table><div class="atHelp">Moyenne de ' + r.runs + ' parties fictives.</div>';
    if(r.epreuves.length) html += '<ul class="atSimEps">' + r.epreuves.map(function(e){
      return '<li><b>' + escapeHtml(e.name) + '</b> : premier +' + e.avgTop + ', dernier +' + e.avgLow + ' pts (gain max observé : ' + e.maxGain + ')</li>';
    }).join('') + '</ul>';
    html += r.warnings.length ? '<ul class="atSimWarn">' + r.warnings.map(function(w){ return '<li>⚠ ' + escapeHtml(w) + '</li>'; }).join('') + '</ul>'
      : '<div class="atSimOk">✓ Aucune alerte d\'équilibre.</div>';
    $res.html(html);
  }).catch(function(){ $res.text('Simulation impossible.'); });
});

// ---- Projecteur : sons et animations (revelation, vie perdue, pari) ----
var fxCtx = null, fxPrev = null;
function fxFlash(cls){
  var $p = $('#modePanel'); $p.removeClass('fxReveal fxWin fxLose'); void $p[0].offsetWidth; $p.addClass(cls);
  setTimeout(function(){ $p.removeClass(cls); }, 1600);
}
function displayFx(state){
  fxStateRef = state;
  if(APP_MODE !== 'display') return;
  if(state.game && state.game.fxEnabled){ fxPrev = null; return; } // les effets du scenario prennent le relais
  var g = state.game, cur = g && g.current, mode = cur && cur.mode;
  if(!mode || !mode.auto || !g.epreuveStarted){ fxPrev = null; return; }
  var epKey = (cur.epreuveIndex || 0) + '', qKey = epKey + ':' + cur.questionIndex;
  var snap = { epKey: epKey, qKey: qKey, phase: mode.phase, lives: {}, bets: {} };
  Object.keys(mode.teams || {}).forEach(function(n){ snap.lives[n] = mode.teams[n].lives; });
  Object.keys(mode.betResults || {}).forEach(function(n){ snap.bets[n] = mode.betResults[n].won; });
  var prev = fxPrev; fxPrev = snap;
  if(!prev) return;
  if(prev.qKey === snap.qKey && prev.phase === 'announce' && snap.phase === 'play'){ fxPlayJingle('reveal'); fxFlash('fxReveal'); return; }
  if(prev.epKey === snap.epKey){
    var lost = Object.keys(snap.lives).some(function(n){ return typeof snap.lives[n] === 'number' && typeof prev.lives[n] === 'number' && snap.lives[n] < prev.lives[n]; });
    if(lost){ fxPlayJingle('life'); fxFlash('fxLose'); return; }
  }
  if(prev.qKey === snap.qKey){
    var won = false, lostBet = false;
    Object.keys(snap.bets).forEach(function(n){ if(prev.bets[n] === undefined){ if(snap.bets[n]) won = true; else lostBet = true; } });
    if(won){ fxPlayJingle('win'); fxFlash('fxWin'); } else if(lostBet){ fxPlayJingle('lose'); fxFlash('fxLose'); }
  }
}

// ---- Accessibilite du projecteur : touche A = texte plus grand + contraste renforce ----
(function(){
  if(APP_MODE !== 'display') return;
  function apply(){ document.body.classList.toggle('a11yDisplay', localStorage.getItem('displayLargeText') === '1'); }
  apply();
  document.addEventListener('keydown', function(e){
    if((e.key === 'a' || e.key === 'A') && !e.ctrlKey && !e.metaKey && !e.altKey && !/INPUT|TEXTAREA|SELECT/.test((e.target || {}).tagName || '')){
      localStorage.setItem('displayLargeText', localStorage.getItem('displayLargeText') === '1' ? '0' : '1');
      apply();
    }
  });
  var m = /[?&]large=1/.test(location.search); if(m){ localStorage.setItem('displayLargeText', '1'); apply(); }
})();

// =====================================================================================================
// Effets d'ecran : boite a effets de l'animateur, bibliotheque personnelle, regles automatiques par scenario
// (Atelier) et moteur d'animations / jingles du projecteur. Serveur : server/fx.js.
// =====================================================================================================
var fxCatalog = { builtin: [], library: [], events: [], suggested: [], animations: [], jingles: [], hidden: [], order: [], removed: [] };
var fxStateRef = null;
var FX_ANIM_LABELS = { confetti: 'Confettis', fireworks: 'Feu d\'artifice', stars: 'Étoiles', flash: 'Flash', shake: 'Tremblement', rain: 'Pluie' };
var FX_JINGLE_LABELS = { win: 'Victoire', fanfare: 'Fanfare', lose: 'Raté', drumroll: 'Roulement de tambour', reveal: 'Révélation' };

function loadFxCatalog(){
  return fetch(BUZZ_SERVER_URL + '/api/fx').then(function(r){ return r.json(); }).then(function(c){
    fxCatalog = c;
    renderFxButtons();
    refreshFxRuleSelects();
    return c;
  }).catch(function(){});
}
function fxAllEffects(){ return fxBuiltinsShown().concat(fxCustomsShown().map(function(e){ return { id: e.key, label: '⭐ ' + e.name, custom: true }; })); }
// Effets integres : ils peuvent etre modifies (une ligne de bibliotheque de meme cle les remplace) ou supprimes (catalogue.removed).
function fxOverrideOf(id){ return fxCatalog.library.filter(function(e){ return e.key === id; })[0] || null; }
function fxIsBuiltinId(id){ return fxCatalog.builtin.some(function(b){ return b.id === id; }); }
function fxBuiltinsShown(){
  var removed = fxCatalog.removed || [];
  return fxCatalog.builtin.filter(function(b){ return removed.indexOf(b.id) < 0; }).map(function(b){
    var o = fxOverrideOf(b.id); return { id: b.id, label: o ? o.name : b.label, builtin: true, overridden: !!o };
  });
}
function fxCustomsShown(){ return fxCatalog.library.filter(function(e){ return !fxIsBuiltinId(e.key); }); }
function fxOptionsHtml(selected){
  var h = '<optgroup label="Effets intégrés">' + fxBuiltinsShown().map(function(e){ return '<option value="' + e.id + '">' + escapeHtml(e.label) + '</option>'; }).join('') + '</optgroup>';
  var c = fxCustomsShown();
  if(c.length) h += '<optgroup label="Mes effets">' + c.map(function(e){ return '<option value="' + e.key + '">' + escapeHtml(e.name) + '</option>'; }).join('') + '</optgroup>';
  return h;
}

// ---- Boite a effets (gestionnaire) ----
function renderFxButtons(){
  if(APP_MODE !== 'control') return;
  var shown = fxConsoleEffects();
  var html = shown.map(function(e, i){
    return '<button type="button" class="fxBtn" data-fx="' + e.id + '" title="' + escapeHtml(e.label) + (i < 9 ? ' (touche ' + (i + 1) + ')' : '') + '">' +
      (i < 9 ? '<kbd>' + (i + 1) + '</kbd>' : '') + '<span>' + escapeHtml(e.label) + '</span></button>';
  }).join('');
  $('#fxButtons').html(html);
}
// ---- Gestionnaire d'effets plein ecran : recherche, filtres, case « console » par effet, reordonnancement ----
var fxFilter = 'all', fxQuery = '';
function fxConsoleEffects(){
  var hid = fxCatalog.hidden || [], order = fxCatalog.order || [];
  var list = fxAllEffects().filter(function(e){ return hid.indexOf(e.id) < 0; });
  return list.map(function(e, i){ var o = order.indexOf(e.id); return { e: e, k: o < 0 ? 100000 + i : o }; })
    .sort(function(x, y){ return x.k - y.k; }).map(function(x){ return x.e; });
}
function fxSaveConsole(){
  return fetch(BUZZ_SERVER_URL + '/api/fx-console', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ hidden: fxCatalog.hidden || [], order: fxCatalog.order || [] }) })
    .catch(function(){ showToast('Enregistrement impossible.', 'error'); });
}
function fxNorm(t){ return String(t || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, ''); }
function fxVisibleList(){
  var hid = fxCatalog.hidden || [], q = fxNorm(fxQuery);
  var base = fxFilter === 'console' ? fxConsoleEffects() : fxAllEffects();
  return base.filter(function(e){
    var inC = hid.indexOf(e.id) < 0;
    if(fxFilter === 'off' && inC) return false;
    if(fxFilter === 'builtin' && !e.builtin) return false;
    if(fxFilter === 'custom' && !e.custom) return false;
    return !q || fxNorm(e.label).indexOf(q) >= 0;
  });
}
function renderFxLibList(){
  var hid = fxCatalog.hidden || [], list = fxVisibleList(), all = fxAllEffects();
  var inConsole = all.filter(function(e){ return hid.indexOf(e.id) < 0; }).length;
  var canDrag = fxFilter === 'console' && !fxQuery;
  var keyOf = {}; fxConsoleEffects().forEach(function(e, i){ keyOf[e.id] = i + 1; });
  $('#fxLibList').html(list.map(function(e){
    var d = fxEditable(e.id) || {}, on = hid.indexOf(e.id) < 0;
    var badges = (d.media ? '🖼' : '') + (d.sound ? '🔊' : '') + (e.overridden ? '✎' : '');
    return '<li data-key="' + escapeHtml(e.id) + '"' + (canDrag ? ' draggable="true"' : '') + '>' +
      (canDrag ? '<span class="fxGrip" title="Glisser pour réordonner">⠿</span>' : '') +
      '<input type="checkbox" class="form-check-input fxRowChk" title="Afficher dans la console"' + (on ? ' checked' : '') + '>' +
      '<span class="fxRowName">' + escapeHtml(e.label) + '</span><span class="fxRowBadges">' + badges + '</span>' +
      (on && keyOf[e.id] && keyOf[e.id] <= 9 ? '<kbd title="Touche du clavier">' + keyOf[e.id] + '</kbd>' : '') + '</li>';
  }).join('') || '<li class="fxEmpty">Aucun effet.</li>');
  $('#fxLibList li').removeClass('active').filter('[data-key="' + (fxEditKey || '') + '"]').addClass('active');
  $('#fxConsoleCount').text(inConsole + ' / ' + all.length + ' dans la console');
  $('#fxFilters .fxChip').removeClass('active').filter('[data-filter="' + fxFilter + '"]').addClass('active');
  $('#fxRestoreRemoved').prop('hidden', !(fxCatalog.removed || []).length);
}
function renderFxConsoleList(){ renderFxLibList(); }
function fxToggleConsole(ids, show){
  var hid = (fxCatalog.hidden || []).filter(function(h){ return ids.indexOf(h) < 0; });
  if(!show) hid = hid.concat(ids);
  fxCatalog.hidden = hid; renderFxButtons(); renderFxLibList(); fxSaveConsole();
}
$(document).on('change', '#fxLibList .fxRowChk', function(){ fxToggleConsole([$(this).closest('li').attr('data-key')], $(this).is(':checked')); });
$(document).on('click', '#fxLibList .fxRowChk', function(e){ e.stopPropagation(); });
$(document).on('click', '[data-bulk]', function(e){
  e.preventDefault();
  var ids = fxVisibleList().map(function(x){ return x.id; });
  if(ids.length && (ids.length < 3 || confirm(($(this).attr('data-bulk') === 'show' ? 'Afficher ' : 'Masquer ') + ids.length + ' effets dans la console ?'))) fxToggleConsole(ids, $(this).attr('data-bulk') === 'show');
});
$(document).on('click', '#fxFilters .fxChip', function(){ fxFilter = $(this).attr('data-filter'); renderFxLibList(); });
$('#fxSearch').on('input', function(){ fxQuery = $(this).val().trim(); renderFxLibList(); });
$('#fxNewBtn').on('click', function(){ fxFillForm(null); $('#fxName').trigger('focus'); });
// Glisser-deposer (filtre « Dans la console » sans recherche) : l'ordre devient celui des touches 1-9.
var fxDragEl = null;
$(document).on('dragstart', '#fxLibList li[draggable]', function(e){ fxDragEl = this; $(this).addClass('dragging'); try { e.originalEvent.dataTransfer.effectAllowed = 'move'; e.originalEvent.dataTransfer.setData('text/plain', $(this).attr('data-key')); } catch(x){} });
$(document).on('dragover', '#fxLibList li[draggable]', function(e){
  if(!fxDragEl || fxDragEl === this) return; e.preventDefault();
  var r = this.getBoundingClientRect(), after = (e.originalEvent.clientY - r.top) > r.height / 2;
  if(after) $(this).after(fxDragEl); else $(this).before(fxDragEl);
});
$(document).on('dragend drop', '#fxLibList li', function(e){
  if(!fxDragEl) return; e.preventDefault();
  $(fxDragEl).removeClass('dragging'); fxDragEl = null;
  fxCatalog.order = $('#fxLibList li[data-key]').map(function(){ return $(this).attr('data-key'); }).get();
  renderFxButtons(); renderFxLibList(); fxSaveConsole();
});
function fxSend(id){
  if(!buzzSocket || !id) return;
  buzzSocket.emit('play-fx', { fx: id, caption: $('#fxCaptionInput').val().trim(), phones: $('#fxPhonesInput').is(':checked') });
}
$(document).on('click', '#fxButtons .fxBtn', function(){ fxSend($(this).attr('data-fx')); });
$(document).on('keydown', function(e){
  if(APP_MODE !== 'control' || !/^[1-9]$/.test(e.key) || e.ctrlKey || e.metaKey || e.altKey) return;
  var tag = (document.activeElement && document.activeElement.tagName) || '';
  if(tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT' || (document.activeElement && document.activeElement.isContentEditable)) return;
  if($('.modal.show').length) return;
  var $b = $('#fxButtons .fxBtn').eq(parseInt(e.key, 10) - 1);
  if($b.length){ e.preventDefault(); fxSend($b.attr('data-fx')); $b.addClass('sent'); setTimeout(function(){ $b.removeClass('sent'); }, 300); }
});
$(function(){ if(APP_MODE === 'control') loadFxCatalog(); });

// ---- Bibliotheque personnelle ----
var fxEditKey = null, fxForm = { media: null, sound: null }, fxPickTarget = null;
function fxFillSelects(){
  $('#fxAnimation').html('<option value="">Aucune</option>' + (fxCatalog.animations || []).map(function(a){ return '<option value="' + a + '">' + (FX_ANIM_LABELS[a] || a) + '</option>'; }).join(''));
  $('#fxJingle').html('<option value="">Aucun</option>' + (fxCatalog.jingles || []).map(function(j){ return '<option value="' + j + '">' + (FX_JINGLE_LABELS[j] || j) + '</option>'; }).join(''));
}
function fxFileLabel(url){ return url ? decodeURIComponent(String(url).split('/').pop()).slice(0, 40) : ''; }
function fxFillForm(e){
  fxEditKey = e ? e.key : null;
  fxForm = { media: e ? e.media : null, sound: e ? e.sound : null };
  $('#fxName').val(e ? e.name : ''); $('#fxAnimation').val(e && e.animation || ''); $('#fxJingle').val(e && e.jingle || '');
  $('#fxDuration').val(e ? Math.round(e.duration / 100) / 10 : 4); $('#fxCaption').val(e && e.caption || '');
  fxRefreshFiles();
  $('#fxDelete').prop('hidden', !e);
  $('#fxRestore').prop('hidden', !(e && fxIsBuiltinId(e.key) && fxOverrideOf(e.key)));
  $('#fxLibList li').removeClass('active').filter('[data-key="' + (fxEditKey || '') + '"]').addClass('active');
}
function fxRefreshFiles(){
  $('#fxMediaName').text(/^\/uploads\//.test(fxForm.media || '') ? fxFileLabel(fxForm.media) : '');
  $('#fxMediaUrl').val(/^https:/.test(fxForm.media || '') ? fxForm.media : '');
  $('#fxSoundName').text('');
  var $pl = $('#fxSoundPlayer');
  if(fxForm.sound){ $('#fxSoundState').text('🔊 Son associé à cet effet :'); $pl.attr('src', fxAbsUrl(fxForm.sound)).prop('hidden', false); }
  else { $('#fxSoundState').text('🔇 Aucun son (animation et jingle intégré uniquement)'); try { $pl[0].pause(); } catch(e){} $pl.removeAttr('src').prop('hidden', true); }
  var $mp = $('#fxMediaPreview').empty();
  if(fxForm.media){
    var isVid = /\.(mp4|webm|mov|m4v)(\?|$)/i.test(fxForm.media);
    $('#fxMediaState').text('🖼 Média associé à cet effet :');
    $mp.append(isVid ? $('<video muted loop autoplay playsinline></video>').attr('src', fxAbsUrl(fxForm.media)) : $('<img alt="Média choisi">').attr('src', fxAbsUrl(fxForm.media)));
  } else $('#fxMediaState').text('Aucune image, GIF ou vidéo');
  $('#fxMediaClear').prop('hidden', !fxForm.media); $('#fxSoundClear').prop('hidden', !fxForm.sound);
}
function fxEditable(key){
  var o = fxOverrideOf(key); if(o) return o;
  var b = fxCatalog.builtin.filter(function(x){ return x.id === key; })[0];
  return b ? { key: b.id, name: b.label, media: null, sound: null, animation: b.animation, jingle: b.jingle, duration: b.duration, caption: '' } : null;
}
$('#manageEffectsButton').on('click', function(){
  fxFilter = 'all'; fxQuery = ''; $('#fxSearch').val('');
  loadFxCatalog().then(function(){ fxFillSelects(); renderFxLibList(); fxFillForm(null); $('#fxLibraryModal').modal('show'); });
});
$(document).on('click', '#fxLibList li[data-key]', function(){
  var key = $(this).attr('data-key');
  if(key) fxFillForm(fxEditable(key));
});
$('#fxMediaPick').on('click', function(){ fxPickTarget = 'media'; $('#fxFileInput').attr('accept', 'image/*,video/*').val('').trigger('click'); });
$('#fxSoundPick').on('click', function(){ fxPickTarget = 'sound'; $('#fxFileInput').attr('accept', 'audio/*').val('').trigger('click'); });
$('#fxFileInput').on('change', function(){
  var f = this.files && this.files[0]; if(!f) return;
  var target = fxPickTarget;
  uploadFile(f).then(function(url){
    if(!url){ showToast('Fichier refusé (images, GIF, audio et vidéo uniquement).', 'error'); return; }
    fxForm[target] = url; fxRefreshFiles();
  }).catch(function(){ showToast('Envoi impossible.', 'error'); });
});
$('#fxMediaClear').on('click', function(){ fxForm.media = null; fxRefreshFiles(); });
$('#fxSoundPlayer').on('error', function(){
  if(!fxForm.sound) return;
  var url = this.src;
  fetch(url, { method: 'HEAD' }).then(function(r){
    $('#fxSoundState').text('⚠ Ce son ne peut pas être lu (' + (r.ok ? 'format non reconnu' : 'fichier introuvable, HTTP ' + r.status) + ') : ' + url + ' — choisissez-en un autre.');
  }).catch(function(){ $('#fxSoundState').text('⚠ Ce son ne peut pas être lu (serveur injoignable).'); });
});
$('#fxSoundClear').on('click', function(){ fxForm.sound = null; fxRefreshFiles(); });
$('#fxMediaUrl').on('input', function(){ var v = $(this).val().trim(); if(v || /^https:/.test(fxForm.media || '')) fxForm.media = v || null; $('#fxMediaClear').prop('hidden', !fxForm.media); });
function fxFormPayload(){
  return { name: $('#fxName').val().trim(), media: fxForm.media, sound: fxForm.sound, animation: $('#fxAnimation').val() || null,
    jingle: $('#fxJingle').val() || null, duration: parseFloat($('#fxDuration').val()) || 4, caption: $('#fxCaption').val().trim() };
}
$('#fxSave').on('click', function(){
  var payload = fxFormPayload();
  if(!payload.name){ showToast('Donnez un nom à l\'effet.', 'error'); return; }
  var req = fxEditKey ? atApi('PUT', '/api/fx/' + fxEditKey, payload).then(function(){ return fxEditKey; }) : atApi('POST', '/api/fx', payload).then(function(r){ return r.key; });
  req.then(function(key){
    return loadFxCatalog().then(function(){ fxEditKey = key; renderFxLibList(); renderFxConsoleList(); fxFillForm(fxEditable(key)); showToast('Effet enregistré.', 'success'); });
  }).catch(function(){ showToast('Effet refusé : ajoutez un média, un son, une animation ou un jingle (liens en https uniquement).', 'error'); });
});
$('#fxTest').on('click', function(){
  if(!fxEditKey){ showToast('Enregistrez d\'abord l\'effet pour le tester.', 'error'); return; }
  fxSend(fxEditKey);
});
$('#fxDelete').on('click', function(){
  if(!fxEditKey || !confirm('Supprimer cet effet ? Les règles qui l\'utilisent seront sans effet.' + (fxIsBuiltinId(fxEditKey) ? ' (Un effet intégré supprimé peut être restauré.)' : ''))) return;
  atApi('DELETE', '/api/fx/' + fxEditKey).then(function(){ return loadFxCatalog(); }).then(function(){ fxFillForm(null); renderFxLibList(); renderFxConsoleList(); });
});
$('#fxRestore').on('click', function(){
  if(!fxEditKey || !fxIsBuiltinId(fxEditKey)) return;
  var key = fxEditKey;
  atApi('DELETE', '/api/fx/' + key + '?restore=1').then(function(){ return loadFxCatalog(); }).then(function(){ fxFillForm(fxEditable(key)); renderFxLibList(); renderFxConsoleList(); showToast('Effet d\'origine rétabli.', 'success'); });
});
$('#fxRestoreRemoved').on('click', function(){
  atApi('POST', '/api/fx-restore', {}).then(function(){ return loadFxCatalog(); }).then(function(){ renderFxLibList(); renderFxConsoleList(); showToast('Effets intégrés restaurés.', 'success'); });
});

// ---- Recherche de GIF (GIPHY, via le serveur : la cle n'est jamais dans la page) ----
var fxGifOffset = 0, fxGifQuery = '';
function fxGifLoad(reset){
  if(reset){ fxGifOffset = 0; $('#fxGifGrid').empty(); }
  fxGifQuery = $('#fxGifQuery').val().trim();
  $('#fxGifMsg').text('Recherche…'); $('#fxGifMore').prop('hidden', true);
  fetch(BUZZ_SERVER_URL + '/api/gif-search?q=' + encodeURIComponent(fxGifQuery) + '&offset=' + fxGifOffset).then(function(r){ return r.json(); }).then(function(d){
    if(d.configured === false){ $('#fxGifMsg').text('La recherche de GIF n\'est pas activée : saisissez votre clé GIPHY (« Clé GIPHY… » ci-dessus).'); $('#fxGifKeyForm').prop('hidden', false); return; }
    if(d.error){ $('#fxGifMsg').text(d.error); return; }
    $('#fxGifMsg').text(d.results.length || fxGifOffset ? (fxGifQuery ? '' : 'Tendances du moment :') : 'Aucun résultat.');
    d.results.forEach(function(g){
      $('#fxGifGrid').append($('<img class="fxGifThumb" loading="lazy">').attr({ src: g.preview, alt: g.title, title: g.title }).data('gif', g));
    });
    fxGifOffset = d.next || 0; $('#fxGifMore').prop('hidden', !d.next);
  }).catch(function(){ $('#fxGifMsg').text('Recherche impossible.'); });
}
function fxGifKeyRefresh(){
  fetch(BUZZ_SERVER_URL + '/api/giphy-key').then(function(r){ return r.json(); }).then(function(d){
    $('#fxGifKeyState').text(d.configured ? '✓ Clé enregistrée' + (d.source === 'env' ? ' (serveur)' : '') : '⚠ Aucune clé');
    $('#fxGifKeyClear').prop('hidden', !d.configured || d.source === 'env');
  }).catch(function(){});
}
$('#fxGifKeyEdit').on('click', function(){ $('#fxGifKeyForm').prop('hidden', function(i, v){ return !v; }); });
$('#fxGifKeySave, #fxGifKeyClear').on('click', function(){
  var clear = this.id === 'fxGifKeyClear', key = clear ? '' : $('#fxGifKeyInput').val().trim();
  if(!clear && !key){ $('#fxGifKeyInput').trigger('focus'); return; }
  fetch(BUZZ_SERVER_URL + '/api/giphy-key', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key }) })
    .then(function(r){ return r.json(); }).then(function(d){
      if(d.error){ showToast(d.error, 'error'); return; }
      $('#fxGifKeyInput').val(''); $('#fxGifKeyForm').prop('hidden', true); fxGifKeyRefresh();
      showToast(clear ? 'Clé GIPHY supprimée.' : 'Clé GIPHY enregistrée.', 'success');
      if(!clear && !$('#fxGifPanel').prop('hidden')) fxGifLoad(true);
    }).catch(function(){ showToast('Enregistrement impossible.', 'error'); });
});
$('#fxGifToggle').on('click', function(){
  fxGifKeyRefresh();
  var open = $('#fxGifPanel').prop('hidden');
  $('#fxGifPanel').prop('hidden', !open);
  if(open && !$('#fxGifGrid').children().length) fxGifLoad(true);
});
$('#fxGifSearch').on('click', function(){ fxGifLoad(true); });
$('#fxGifQuery').on('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); fxGifLoad(true); } });
$('#fxGifMore').on('click', function(){ fxGifLoad(false); });
$(document).on('click', '#fxGifGrid .fxGifThumb', function(){
  var g = $(this).data('gif'); if(!g) return;
  fxForm.media = g.url; fxRefreshFiles();
  if(!$('#fxName').val().trim() && g.title) $('#fxName').val(g.title.replace(/\s*GIF.*$/i, '').trim().slice(0, 60));
  $('#fxGifGrid .fxGifThumb').removeClass('picked'); $(this).addClass('picked');
  showToast('GIF choisi : pensez à enregistrer l\'effet.', 'success');
});

// ---- Recherche de sons (Freesound, CC0) : le son choisi est telecharge dans les medias du serveur ----
var fxSndPage = 1, fxSndAudio = null;
function fxSndStop(){ if(fxSndAudio){ try { fxSndAudio.pause(); } catch(e){} fxSndAudio = null; $('#fxSndList .fxSndPlay').text('▶'); } }
function fxSndLoad(reset){
  if(reset){ fxSndPage = 1; $('#fxSndList').empty(); }
  var q = $('#fxSndQuery').val().trim();
  if(!q){ $('#fxSndMsg').text('Tapez un mot-clé (en anglais, les résultats sont plus nombreux).'); return; }
  $('#fxSndMsg').text('Recherche…'); $('#fxSndMore').prop('hidden', true);
  fetch(BUZZ_SERVER_URL + '/api/sound-search?q=' + encodeURIComponent(q) + '&page=' + fxSndPage).then(function(r){ return r.json(); }).then(function(d){
    if(d.configured === false){ $('#fxSndMsg').text('La recherche de sons n\'est pas activée : saisissez votre clé Freesound (« Clé Freesound… »).'); $('#fxSndKeyForm').prop('hidden', false); return; }
    if(d.error){ $('#fxSndMsg').text(d.error); return; }
    $('#fxSndMsg').text(d.results.length || fxSndPage > 1 ? '' : 'Aucun résultat.');
    d.results.forEach(function(x){
      $('#fxSndList').append($('<li class="fxSndItem"></li>').data('snd', x).append(
        $('<button type="button" class="btn btn-outline-secondary btn-sm fxSndPlay" title="Écouter">▶</button>'),
        $('<span class="fxSndName"></span>').text(x.name + ' · ' + x.duration + ' s'),
        $('<button type="button" class="btn btn-primary btn-sm fxSndUse">Utiliser</button>')));
    });
    fxSndPage = d.next || 1; $('#fxSndMore').prop('hidden', !d.next);
  }).catch(function(){ $('#fxSndMsg').text('Recherche impossible.'); });
}
function fxSndKeyRefresh(){
  fetch(BUZZ_SERVER_URL + '/api/freesound-key').then(function(r){ return r.json(); }).then(function(d){
    $('#fxSndKeyState').text(d.configured ? '✓ Clé enregistrée' + (d.source === 'env' ? ' (serveur)' : '') : '⚠ Aucune clé');
    $('#fxSndKeyClear').prop('hidden', !d.configured || d.source === 'env');
  }).catch(function(){});
}
$('#fxSndKeyEdit').on('click', function(){ $('#fxSndKeyForm').prop('hidden', function(i, v){ return !v; }); });
$('#fxSndKeySave, #fxSndKeyClear').on('click', function(){
  var clear = this.id === 'fxSndKeyClear', key = clear ? '' : $('#fxSndKeyInput').val().trim();
  if(!clear && !key){ $('#fxSndKeyInput').trigger('focus'); return; }
  fetch(BUZZ_SERVER_URL + '/api/freesound-key', { method: 'PUT', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ key: key }) })
    .then(function(r){ return r.json(); }).then(function(d){
      if(d.error){ showToast(d.error, 'error'); return; }
      $('#fxSndKeyInput').val(''); $('#fxSndKeyForm').prop('hidden', true); fxSndKeyRefresh();
      showToast(clear ? 'Clé Freesound supprimée.' : 'Clé Freesound enregistrée.', 'success');
      if(!clear && $('#fxSndQuery').val().trim()) fxSndLoad(true);
    }).catch(function(){ showToast('Enregistrement impossible.', 'error'); });
});
$('#fxSndToggle').on('click', function(){
  var open = $('#fxSndPanel').prop('hidden');
  $('#fxSndPanel').prop('hidden', !open); if(!open) fxSndStop();
  if(open) fxSndKeyRefresh();
});
$('#fxSndSearch').on('click', function(){ fxSndStop(); fxSndLoad(true); });
$('#fxSndQuery').on('keydown', function(e){ if(e.key === 'Enter'){ e.preventDefault(); fxSndStop(); fxSndLoad(true); } });
$('#fxSndMore').on('click', function(){ fxSndLoad(false); });
$(document).on('click', '#fxSndList .fxSndPlay', function(){
  var $b = $(this), was = $b.text() === '⏸';
  fxSndStop(); if(was) return;
  var x = $b.closest('li').data('snd');
  fxSndAudio = new Audio(x.preview); $b.text('⏸');
  fxSndAudio.onended = function(){ $b.text('▶'); };
  fxSndAudio.play().catch(function(){ $b.text('▶'); });
});
$(document).on('click', '#fxSndList .fxSndUse', function(){
  var $b = $(this), x = $b.closest('li').data('snd'); fxSndStop(); $b.prop('disabled', true).text('…');
  fetch(BUZZ_SERVER_URL + '/api/sound-import', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify({ id: x.id }) })
    .then(function(r){ return r.json(); }).then(function(d){
      $b.prop('disabled', false).text('Utiliser');
      if(d.error && d.preview && /^https:/.test(d.preview)){
        // Telechargement impossible : on garde le lien direct de l'apercu Freesound (lu en ligne, internet requis).
        fxForm.sound = d.preview; fxRefreshFiles();
        if(!$('#fxName').val().trim() && x.name) $('#fxName').val(x.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60));
        showToast(d.error + ' Lien direct utilisé à la place (internet requis le soir J).', 'warning'); return;
      }
      if(d.error){ showToast(d.error, 'error'); return; }
      fxForm.sound = d.url; fxRefreshFiles();
      if(!$('#fxName').val().trim() && d.name) $('#fxName').val(d.name.replace(/\.[a-z0-9]+$/i, '').slice(0, 60));
      showToast('Son ajouté : pensez à enregistrer l\'effet.', 'success');
    }).catch(function(){ $b.prop('disabled', false).text('Utiliser'); showToast('Téléchargement impossible.', 'error'); });
});
$('#fxLibraryModal').on('hidden.bs.modal', fxSndStop);

// ---- Regles automatiques d'un scenario (Atelier) ----
function fxRuleRowHtml(r){
  var events = fxCatalog.events.map(function(e){ return '<option value="' + e.id + '">' + escapeHtml(e.label) + '</option>'; }).join('');
  return '<div class="atFxRule"><select class="form-select form-select-sm" data-f="event">' + events + '</select>' +
    '<select class="form-select form-select-sm" data-f="fx">' + fxOptionsHtml() + '</select>' +
    '<select class="form-select form-select-sm" data-f="epreuve"></select>' +
    '<input type="text" class="form-control form-control-sm" data-f="caption" maxlength="80" placeholder="Légende, ex. 🎉 {team} !">' +
    '<button type="button" class="atBtn atSm atDel" data-fx-del title="Supprimer la règle">×</button></div>';
}
function fxEpreuveOptionsHtml(){
  return '<option value="">Toutes les épreuves</option>' + chosenEpreuvesForScenario.filter(function(st, i, all){
    return all.findIndex(function(x){ return x.epreuve_id === st.epreuve_id; }) === i; // une seule ligne par epreuve
  }).map(function(st){
    var e = epreuveById(st.epreuve_id); return e ? '<option value="' + e.id + '">' + escapeHtml(e.name) + '</option>' : '';
  }).join('');
}
function refreshFxEpreuveOptions(){
  var html = fxEpreuveOptionsHtml();
  $('#atScFxRules [data-f="epreuve"]').each(function(){ var v = $(this).val(); $(this).html(html).val(v || ''); });
}
function refreshFxRuleSelects(){
  var rules = readScenarioFxForm().rules; // reconstruit les listes d'effets (bibliotheque modifiee) sans perdre les choix
  if(rules.length) renderScenarioFxRules(rules);
}
function renderScenarioFxRules(rules){
  var $box = $('#atScFxRules');
  $box.html(rules.map(function(r){ return fxRuleRowHtml(r); }).join(''));
  $box.find('.atFxRule').each(function(i){
    var r = rules[i], $row = $(this);
    $row.find('[data-f="epreuve"]').html(fxEpreuveOptionsHtml());
    $row.find('[data-f="event"]').val(r.event); $row.find('[data-f="fx"]').val(r.fx);
    $row.find('[data-f="epreuve"]').val(r.epreuve ? String(r.epreuve) : ''); $row.find('[data-f="caption"]').val(r.caption || '');
  });
}
function fillScenarioFxForm(fx){
  fx = fx || {};
  $('#atScFxEnabled').prop('checked', !!fx.enabled); $('#atScFxPhones').prop('checked', !!fx.phones);
  renderScenarioFxRules(fx.rules || []);
}
function readScenarioFxForm(){
  return {
    enabled: $('#atScFxEnabled').is(':checked'), phones: $('#atScFxPhones').is(':checked'),
    rules: $('#atScFxRules .atFxRule').map(function(){
      var $r = $(this);
      return { event: $r.find('[data-f="event"]').val(), fx: $r.find('[data-f="fx"]').val(), caption: $r.find('[data-f="caption"]').val() || '', epreuve: parseInt($r.find('[data-f="epreuve"]').val(), 10) || null };
    }).get()
  };
}
$('#atScFxBox').on('input change', 'input, select', function(){ onScenarioChanged(); });
$('#atScFxAdd').on('click', function(){
  var cur = readScenarioFxForm().rules;
  cur.push({ event: 'first-correct', fx: 'confetti', caption: '', epreuve: null });
  renderScenarioFxRules(cur); onScenarioChanged();
});
$('#atScFxSuggest').on('click', function(){
  var $p = $('#atScFxPick');
  if(!$p.prop('hidden')){ $p.prop('hidden', true); return; }
  var labels = {}; fxAllEffects().forEach(function(e){ labels[e.id] = e.label; });
  var evl = {}; (fxCatalog.events || []).forEach(function(e){ evl[e.id] = e.label; });
  var html = '<div class="atFxPickHead"><b>Choisissez les effets à ajouter</b> <a href="#" data-pick="all">tout cocher</a> · <a href="#" data-pick="none">tout décocher</a></div>';
  (fxCatalog.suggested || []).forEach(function(r, i){
    html += '<label class="atFxPickRow"><input type="checkbox" class="form-check-input" data-i="' + i + '"> <span><b>' + escapeHtml(evl[r.event] || r.event) + '</b> → ' + escapeHtml(labels[r.fx] || r.fx) + (r.caption ? ' <em>« ' + escapeHtml(r.caption) + ' »</em>' : '') + '</span></label>';
  });
  html += '<div class="atRow"><button type="button" class="atBtn atSm" data-pick="add">Ajouter la sélection</button> <button type="button" class="atBtn atSm" data-pick="cancel">Annuler</button></div>';
  $p.html(html).prop('hidden', false);
});
$('#atScFxPick').on('click', '[data-pick]', function(e){
  e.preventDefault();
  var act = $(this).attr('data-pick'), $p = $('#atScFxPick');
  if(act === 'all' || act === 'none'){ $p.find('input').prop('checked', act === 'all'); return; }
  if(act === 'add'){
    var cur = readScenarioFxForm().rules, added = 0;
    $p.find('input:checked').each(function(){
      var r = (fxCatalog.suggested || [])[+$(this).attr('data-i')];
      if(r && !cur.some(function(c){ return c.event === r.event && c.fx === r.fx && (c.epreuve || null) === (r.epreuve || null); })){ cur.push(Object.assign({}, r)); added++; }
    });
    if(added){ $('#atScFxEnabled').prop('checked', true); renderScenarioFxRules(cur); onScenarioChanged(); }
    showToast(added ? added + ' règle(s) ajoutée(s).' : 'Rien à ajouter.', added ? 'success' : 'info');
  }
  $p.prop('hidden', true);
});
$('#atScFxRules').on('click', '[data-fx-del]', function(){ $(this).closest('.atFxRule').remove(); onScenarioChanged(); });

// ---- Moteur d'animations et de jingles (projecteur ; gestionnaire quand aucun projecteur n'est connecte) ----
var fxCanvas2 = null, fxCtx2d = null, fxParticles = [], fxSpawners = [], fxRaf = null;
var FX_COLORS = ['#FF934F', '#E0701F', '#4B967D', '#F1E4C8', '#FFD166', '#EF476F', '#06D6A0', '#118AB2'];
function fxReducedMotion(){ return window.matchMedia && matchMedia('(prefers-reduced-motion: reduce)').matches; }
function fxEnsureCanvas(){
  if(fxCanvas2) return;
  fxCanvas2 = document.createElement('canvas'); fxCanvas2.id = 'fxCanvas';
  document.body.appendChild(fxCanvas2); fxCtx2d = fxCanvas2.getContext('2d');
  var resize = function(){ fxCanvas2.width = window.innerWidth; fxCanvas2.height = window.innerHeight; };
  resize(); window.addEventListener('resize', resize);
}
function fxRand(a, b){ return a + Math.random() * (b - a); }
function fxPick(list){ return list[Math.floor(Math.random() * list.length)]; }
function fxAddSpawner(ms, fn){ var until = Date.now() + ms; fxSpawners.push(function(now){ if(now > until) return false; fn(now); return true; }); fxKick(); }
function fxKick(){ if(!fxRaf) fxRaf = requestAnimationFrame(fxFrame); }
function fxStarPath(c, x, y, r){
  c.beginPath();
  for(var i = 0; i < 10; i++){ var a = Math.PI / 5 * i - Math.PI / 2, rad = i % 2 ? r * 0.45 : r; c[i ? 'lineTo' : 'moveTo'](x + Math.cos(a) * rad, y + Math.sin(a) * rad); }
  c.closePath();
}
function fxFrame(){
  fxRaf = null;
  var now = Date.now(), W = fxCanvas2.width, H = fxCanvas2.height, c = fxCtx2d;
  fxSpawners = fxSpawners.filter(function(f){ return f(now); });
  c.clearRect(0, 0, W, H);
  fxParticles = fxParticles.filter(function(p){
    p.vy += p.g; p.x += p.vx; p.y += p.vy; p.rot += p.vr; p.life -= 1;
    if(p.life <= 0 || p.y > H + 40 || p.x < -60 || p.x > W + 60) return false;
    c.save(); c.globalAlpha = Math.max(0, Math.min(1, p.life / (p.fade || 30))) * (p.alpha || 1); c.translate(p.x, p.y); c.rotate(p.rot); c.fillStyle = p.color; c.strokeStyle = p.color;
    if(p.shape === 'rect'){ c.fillRect(-p.size / 2, -p.size / 4, p.size, p.size / 2); }
    else if(p.shape === 'circle'){ c.beginPath(); c.arc(0, 0, p.size / 2, 0, 6.3); c.fill(); }
    else if(p.shape === 'star'){ fxStarPath(c, 0, 0, p.size); c.fill(); }
    else { c.lineWidth = 2; c.beginPath(); c.moveTo(0, 0); c.lineTo(0, p.size); c.stroke(); }
    c.restore();
    return true;
  });
  if(fxParticles.length || fxSpawners.length) fxKick(); else c.clearRect(0, 0, W, H);
}
function fxPart(o){ fxParticles.push(Object.assign({ x: 0, y: 0, vx: 0, vy: 0, g: 0, rot: 0, vr: 0, size: 8, life: 120, color: '#fff', shape: 'rect' }, o)); }
function fxRunAnimation(anim, ms){
  if(fxReducedMotion() && anim !== 'flash') return;
  if(anim === 'flash'){ var $f = $('<div class="fxFlash"></div>').appendTo('body'); setTimeout(function(){ $f.remove(); }, 800); return; }
  if(anim === 'shake'){ $('body').addClass('fxShake'); setTimeout(function(){ $('body').removeClass('fxShake'); }, Math.min(ms, 1500)); return; }
  fxEnsureCanvas();
  var W = fxCanvas2.width, H = fxCanvas2.height;
  if(anim === 'confetti') fxAddSpawner(ms * 0.7, function(){ for(var i = 0; i < 7; i++) fxPart({ x: fxRand(0, W), y: -12, vx: fxRand(-2, 2), vy: fxRand(2, 6), g: 0.03, rot: fxRand(0, 6), vr: fxRand(-0.2, 0.2), size: fxRand(8, 16), color: fxPick(FX_COLORS), shape: 'rect', life: 260 }); });
  else if(anim === 'stars') fxAddSpawner(ms * 0.8, function(){ for(var i = 0; i < 2; i++) fxPart({ x: fxRand(0, W), y: -20, vx: fxRand(-0.6, 0.6), vy: fxRand(1.2, 3), rot: fxRand(0, 6), vr: fxRand(-0.05, 0.05), size: fxRand(10, 26), color: fxPick(['#FFD166', '#FFF3B0', '#FF934F']), shape: 'star', life: 300, fade: 60 }); });
  else if(anim === 'rain') fxAddSpawner(ms * 0.8, function(){ for(var i = 0; i < 9; i++) fxPart({ x: fxRand(0, W), y: -30, vx: -1.5, vy: fxRand(14, 22), size: fxRand(14, 30), color: '#7FB3E6', alpha: 0.7, shape: 'line', life: 120, fade: 10 }); });
  else if(anim === 'fireworks'){
    var last = 0;
    fxAddSpawner(ms * 0.85, function(now){
      if(now - last < 330) return; last = now;
      var cx = fxRand(W * 0.15, W * 0.85), cy = fxRand(H * 0.15, H * 0.5), col = fxPick(FX_COLORS);
      for(var i = 0; i < 80; i++){ var a = fxRand(0, 6.283), sp = fxRand(1.5, 7); fxPart({ x: cx, y: cy, vx: Math.cos(a) * sp, vy: Math.sin(a) * sp, g: 0.07, size: fxRand(3, 6), color: Math.random() < 0.3 ? '#FFFFFF' : col, shape: 'circle', life: fxRand(50, 90), fade: 40 }); }
    });
  }
}
// ---- Jingles : synthese WebAudio (voix filtrees, accords, echo, percussions bruitees) ----
// fxSynth(ctx, dest, name, t0) planifie le son ; separe du contexte pour pouvoir etre rendu hors ligne (tests).
var FX_NOTE = { C4: 261.63, D4: 293.66, E4: 329.63, F4: 349.23, G4: 392, A4: 440, B4: 493.88, C5: 523.25, D5: 587.33, E5: 659.25, F5: 698.46, G5: 783.99, A5: 880, B5: 987.77, C6: 1046.5, E6: 1318.5, G6: 1568, G3: 196, C3: 130.81, E3: 164.81 };
function fxNoiseBuf(ctx, sec){
  var len = Math.floor(ctx.sampleRate * sec), buf = ctx.createBuffer(1, len, ctx.sampleRate), d = buf.getChannelData(0);
  for(var i = 0; i < len; i++) d[i] = Math.random() * 2 - 1;
  return buf;
}
// Une note : oscillateurs superposes (leger desaccord), filtre passe-bas, enveloppe attaque/relache, vibrato optionnel.
function fxVoice(ctx, dest, o){
  var t = o.t, dur = o.dur, peak = o.vol == null ? 0.2 : o.vol, atk = o.atk == null ? 0.015 : o.atk;
  var g = ctx.createGain(), flt = ctx.createBiquadFilter();
  flt.type = 'lowpass'; flt.frequency.setValueAtTime(o.cut || 4000, t);
  if(o.cutEnd) flt.frequency.exponentialRampToValueAtTime(o.cutEnd, t + dur);
  flt.Q.value = o.q || 0.7;
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(peak, t + atk);
  g.gain.setValueAtTime(peak, t + Math.max(atk, dur * (o.hold == null ? 0.5 : o.hold)));
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  flt.connect(g); g.connect(dest);
  (o.det || [0]).forEach(function(cents){
    var osc = ctx.createOscillator(); osc.type = o.type || 'triangle'; osc.detune.value = cents;
    osc.frequency.setValueAtTime(o.from || o.f, t);
    if(o.from) osc.frequency.exponentialRampToValueAtTime(o.f, t + (o.slide || 0.08));
    if(o.vib){
      var lfo = ctx.createOscillator(), lg = ctx.createGain(); lfo.frequency.value = o.vib; lg.gain.value = o.f * 0.012;
      lfo.connect(lg); lg.connect(osc.frequency); lfo.start(t); lfo.stop(t + dur + 0.05);
    }
    osc.connect(flt); osc.start(t); osc.stop(t + dur + 0.05);
  });
}
// Cloche / carillon : partiels inharmoniques qui s'eteignent a des vitesses differentes.
function fxBell(ctx, dest, t, f, vol, dur){
  [[1, 1], [2.76, 0.45], [5.4, 0.2], [8.93, 0.1]].forEach(function(p, i){
    var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine'; o.frequency.value = f * p[0];
    g.gain.setValueAtTime(0.0001, t); g.gain.exponentialRampToValueAtTime(vol * p[1], t + 0.005);
    g.gain.exponentialRampToValueAtTime(0.0001, t + (dur || 1.2) / (1 + i * 0.7));
    o.connect(g); g.connect(dest); o.start(t); o.stop(t + (dur || 1.2) + 0.05);
  });
}
function fxNoiseHit(ctx, dest, t, o){
  var src = ctx.createBufferSource(), f = ctx.createBiquadFilter(), g = ctx.createGain();
  src.buffer = fxNoiseBuf(ctx, o.dur + 0.05); f.type = o.ftype || 'bandpass'; f.frequency.value = o.freq || 1800; f.Q.value = o.q || 0.8;
  g.gain.setValueAtTime(o.vol || 0.3, t); g.gain.exponentialRampToValueAtTime(0.0001, t + o.dur);
  src.connect(f); f.connect(g); g.connect(dest); src.start(t); src.stop(t + o.dur + 0.05);
}
function fxKickDrum(ctx, dest, t, vol){
  var o = ctx.createOscillator(), g = ctx.createGain(); o.type = 'sine';
  o.frequency.setValueAtTime(150, t); o.frequency.exponentialRampToValueAtTime(42, t + 0.25);
  g.gain.setValueAtTime(vol || 0.6, t); g.gain.exponentialRampToValueAtTime(0.0001, t + 0.4);
  o.connect(g); g.connect(dest); o.start(t); o.stop(t + 0.45);
}
function fxChord(ctx, dest, t, freqs, dur, vol, type){
  freqs.forEach(function(f){ fxVoice(ctx, dest, { t: t, f: f, dur: dur, vol: vol, type: type || 'triangle', det: [-6, 6], atk: 0.02, hold: 0.35, cut: 3200, cutEnd: 900 }); });
}
var FX_JINGLE_LEN = { win: 2.2, fanfare: 3.2, lose: 2.4, drumroll: 3.4, reveal: 1.8, life: 1.4 };
function fxSynth(ctx, dest, name, t){
  var N = FX_NOTE;
  if(name === 'win'){ // arpege montant brillant + accord final + etincelles
    [N.C5, N.E5, N.G5, N.C6].forEach(function(f, i){ fxVoice(ctx, dest, { t: t + i * 0.1, f: f, dur: 0.5, vol: 0.16, type: 'triangle', det: [-5, 5], cut: 5000 }); fxBell(ctx, dest, t + i * 0.1, f * 2, 0.04, 0.8); });
    fxChord(ctx, dest, t + 0.46, [N.C5, N.E5, N.G5, N.C6], 1.5, 0.13);
    fxBell(ctx, dest, t + 0.5, N.E6, 0.08, 1.4); fxBell(ctx, dest, t + 0.62, N.G6, 0.06, 1.2);
  } else if(name === 'fanfare'){ // cuivres : dents de scie filtrees dont le filtre s'ouvre
    var seq = [[N.G4, 0, .16], [N.G4, .2, .16], [N.G4, .4, .16], [N.C5, .62, .55], [N.G4, 1.2, .2], [N.C5, 1.45, .2], [N.E5, 1.7, 1.1]];
    seq.forEach(function(n){ fxVoice(ctx, dest, { t: t + n[1], f: n[0], dur: n[2] + 0.1, vol: 0.17, type: 'sawtooth', det: [-8, 8], atk: 0.03, hold: 0.8, cut: 700, cutEnd: 2600, q: 2 }); });
    fxChord(ctx, dest, t + 1.7, [N.C4, N.E4, N.G4, N.C5], 1.4, 0.09, 'sawtooth');
    fxNoiseHit(ctx, dest, t + 1.7, { dur: 1.3, ftype: 'highpass', freq: 5500, vol: 0.12 });
    fxKickDrum(ctx, dest, t + 1.7, 0.5);
  } else if(name === 'lose'){ // « wah wah wah waaah » : trombone qui glisse vers le bas avec vibrato
    [[N.G4, 0, .32], [N.F4, .38, .32], [N.E4, .76, .32], [N.D4, 1.14, 1.1]].forEach(function(n, i){
      fxVoice(ctx, dest, { t: t + n[1], f: n[0] * (i === 3 ? 0.94 : 1), from: n[0] * 1.05, slide: 0.12, dur: n[2], vol: 0.2, type: 'sawtooth', det: [-4, 4], atk: 0.04, hold: 0.7, cut: 1400, cutEnd: 500, q: 3, vib: i === 3 ? 5.5 : 0 });
    });
  } else if(name === 'reveal'){ // ascension de carillons + « whoosh » doux
    fxNoiseHit(ctx, dest, t, { dur: 0.45, ftype: 'bandpass', freq: 3000, q: 1.5, vol: 0.06 });
    [N.C5, N.E5, N.G5, N.C6].forEach(function(f, i){ fxBell(ctx, dest, t + 0.1 + i * 0.09, f, 0.12, 1.1); });
    fxChord(ctx, dest, t + 0.5, [N.C5, N.G5], 1.0, 0.08, 'sine');
  } else if(name === 'life'){ // vie perdue : deux notes graves qui retombent
    [[N.E4, 0], [N.C4, 0.28]].forEach(function(n, i){ fxVoice(ctx, dest, { t: t + n[1], f: n[0], dur: i ? 0.9 : 0.4, vol: 0.2, type: 'triangle', det: [-6, 6], cut: 1500, cutEnd: 400 }); });
    fxKickDrum(ctx, dest, t + 0.28, 0.4);
  } else if(name === 'drumroll'){ // roulement de caisse claire en crescendo + coup final et cymbale
    var hits = 36, span = 2.5;
    for(var k = 0; k < hits; k++){
      var x = k / hits; fxNoiseHit(ctx, dest, t + span * (x * x * 0.4 + x * 0.6), { dur: 0.09, ftype: 'bandpass', freq: 2200, q: 0.9, vol: 0.05 + 0.22 * x });
    }
    var tf = t + span + 0.1;
    fxKickDrum(ctx, dest, tf, 0.7); fxNoiseHit(ctx, dest, tf, { dur: 0.18, ftype: 'bandpass', freq: 1800, vol: 0.4 });
    fxNoiseHit(ctx, dest, tf, { dur: 1.1, ftype: 'highpass', freq: 6000, vol: 0.16 });
  }
}
var fxMaster = null;
function fxAudio(){
  var AC = window.AudioContext || window.webkitAudioContext;
  if(!AC) return null;
  if(!fxCtx){
    fxCtx = new AC();
    // chaine finale : compresseur (evite la saturation) + petit echo pour donner de l'espace
    var comp = fxCtx.createDynamicsCompressor(); comp.threshold.value = -14; comp.ratio.value = 4;
    var dl = fxCtx.createDelay(0.5); dl.delayTime.value = 0.18; var fb = fxCtx.createGain(); fb.gain.value = 0.28; var wet = fxCtx.createGain(); wet.gain.value = 0.22;
    fxMaster = fxCtx.createGain(); fxMaster.gain.value = 0.9;
    fxMaster.connect(comp); fxMaster.connect(dl); dl.connect(fb); fb.connect(dl); dl.connect(wet); wet.connect(comp); comp.connect(fxCtx.destination);
  }
  if(fxCtx.state === 'suspended') fxCtx.resume();
  return fxCtx;
}
var fxJingleOut = null;
function fxPlayJingle(name){
  try {
    var c = fxAudio(); if(!c || !FX_JINGLE_LEN[name]) return;
    fxJingleOut = c.createGain(); fxJingleOut.connect(fxMaster);
    fxSynth(c, fxJingleOut, name, c.currentTime + 0.03);
  } catch(e){}
}
// Un nouvel effet remplace le precedent : on coupe animations, legende/media, son de fichier et jingle en cours.
var fxCurAudio = null, fxAudioTimer = null;
// Le son d'un effet peut interrompre celui de la question (tablette, telephone) : on le relance une fois l'effet fini.
var fxSoundUntil = 0, fxResumeTimer = null;
function fxResumeMedia(){
  fxSoundUntil = 0;
  if(embed) embed.lastCmd = null; // force un nouvel ordre de lecture au lecteur YouTube / Spotify
  if(lastBuzzState) syncMediaPlayback(lastBuzzState);
}
function fxHoldMedia(ms){
  fxSoundUntil = Date.now() + ms + 500;
  clearTimeout(fxResumeTimer); fxResumeTimer = setTimeout(fxResumeMedia, ms + 300);
}
function fxStopAll(){
  fxParticles.length = 0; fxSpawners.length = 0;
  $('.fxOverlay, .fxFlash').each(function(){ var v = $(this).find('video')[0]; if(v){ try { v.pause(); } catch(e){} } }).remove();
  $('body').removeClass('fxShake');
  if(fxCurAudio){ try { fxCurAudio.pause(); } catch(e){} fxCurAudio = null; }
  clearTimeout(fxAudioTimer);
  if(fxJingleOut && fxCtx){
    var g = fxJingleOut; fxJingleOut = null;
    try { g.gain.cancelScheduledValues(fxCtx.currentTime); g.gain.setTargetAtTime(0, fxCtx.currentTime, 0.02); } catch(e){}
    setTimeout(function(){ try { g.disconnect(); } catch(e){} }, 300);
  }
}
function fxShowOverlay(p){
  if(!p.media && !p.caption) return;
  var $o = $('<div class="fxOverlay"></div>');
  if(p.media){
    if(p.mediaType === 'video') $o.append($('<video class="fxMediaEl" autoplay playsinline loop></video>').prop('muted', APP_MODE !== 'display').attr('src', p.media));
    else $o.append($('<img class="fxMediaEl" alt="">').attr('src', p.media));
  }
  if(p.caption) $o.append($('<div class="fxCaptionBig"></div>').text(p.caption));
  $('body').append($o);
  setTimeout(function(){ $o.addClass('out'); }, Math.max(300, p.duration - 450));
  setTimeout(function(){ $o.remove(); }, p.duration);
}
// Les medias d'effet sont servis par le serveur de jeu : l'ecran d'affichage peut etre heberge ailleurs (site statique), donc on vise toujours le serveur.
// Adresse d'un media de question (image, audio, video) : /uploads/x (fichiers envoyes) ou medias/x, pictures/x (dossiers du
// depot, servis sous /gestion/). Toujours derriere BUZZ_SERVER_URL, qui peut porter un prefixe (/quiz derriere la passerelle) :
// ni concatenation brute (medias/x collee a l'hote), ni chemin absolu qui effacerait le prefixe. Meme regle que le telephone.
function mediaUrl(p){
  if(!p || /^(https?:|data:|blob:)/i.test(p)) return p;
  var rel = String(p).replace(/^\/+/, '');
  var base = BUZZ_SERVER_URL.replace(/\/+$/, '');
  return base + '/' + (/^uploads\//.test(rel) ? rel : 'gestion/' + rel);
}
function fxAbsUrl(u){
  if(!u || /^(https?:|data:|blob:)/i.test(u)) return u;
  // BUZZ_SERVER_URL peut porter un prefixe (https://hote/quiz derriere la passerelle) : on le conserve, jamais new URL('/x', base) qui l'effacerait.
  if(u.charAt(0) === '/') return BUZZ_SERVER_URL.replace(/\/+$/, '') + u;
  return u;
}
// Les navigateurs bloquent le son tant que l'utilisateur n'a pas touche la page : un clic/une touche le debloque une fois pour toutes.
var fxSoundUnlocked = false;
function fxUnlockSound(){
  if(fxSoundUnlocked) return; fxSoundUnlocked = true;
  try { fxAudio(); } catch(e){}
  $('#fxSoundBanner').remove();
}
$(document).on('pointerdown keydown', function(){ fxUnlockSound(); });
function fxPlaySoundFile(url, ms){
  try {
    var a = new Audio(url); a.volume = 1; fxCurAudio = a;
    var pr = a.play();
    if(pr && pr.catch) pr.catch(function(err){
      if(err && err.name === 'NotAllowedError' && !$('#fxSoundBanner').length){
        $('body').append($('<div id="fxSoundBanner" class="fxSoundBanner">🔇 Cliquez n\'importe où sur cet écran pour activer le son</div>'));
        fxSoundUnlocked = false;
      } else if(window.console) console.warn('Son d\'effet non lu :', url, err && err.message);
    });
    a.addEventListener('ended', function(){ if(fxCurAudio === a) fxResumeMedia(); });
    a.addEventListener('pause', function(){ if(fxCurAudio === a && !a.ended) fxResumeMedia(); });
    a.addEventListener('error', function(){ if(window.console) console.warn('Son d\'effet illisible (fichier introuvable ou format non reconnu) :', url); });
    clearTimeout(fxAudioTimer); fxAudioTimer = setTimeout(function(){ a.pause(); }, ms + 4000);
  } catch(e){}
}
function onFxEvent(p){
  if(!p) return;
  var playHere = APP_MODE === 'display' || (APP_MODE === 'control' && !(fxStateRef && fxStateRef.displayConnected));
  if(!playHere) return;
  var ms = Math.max(500, Math.min(30000, p.duration || 3000));
  fxStopAll();
  if(p.sound || p.jingle || p.mediaType === 'video') fxHoldMedia(ms);
  if(p.animation) fxRunAnimation(p.animation, ms);
  if(p.jingle) fxPlayJingle(p.jingle);
  if(p.sound) fxPlaySoundFile(fxAbsUrl(p.sound), ms);
  fxShowOverlay(Object.assign({}, p, { duration: ms, media: p.media ? fxAbsUrl(p.media) : p.media }));
}
