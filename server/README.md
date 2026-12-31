# Serveur de buzz — The Big Team Quiz

Serveur Node (Express + Socket.IO) qui gere en temps reel :
- le buzzer des joueurs (choix d'equipe depuis un telephone, verrouillage, cooldown) ;
- le gestionnaire d'epreuves/scenarios (banque de questions avec medias
  uploades, types de reponse buzzer/qcm/reponse directe) ;
- l'historique des parties (SQLite, via le module natif `node:sqlite` —
  aucune dependance npm a compiler pour la base elle-meme).

Une seule dependance npm reelle : `multer`, pour l'upload de medias
(`POST /api/upload`).

## Prerequis

- Node.js **22.5 ou superieur** (le module `node:sqlite` n'existe pas avant).
  Verifier la version disponible dans le gestionnaire Node de l'hebergement
  Infomaniak avant de deployer.

## Installation

```bash
cd server
npm install
npm start
```

Le serveur ecoute sur le port defini par la variable d'environnement `PORT`
(3000 par defaut). Sur Infomaniak, le manager Node.js impose generalement son
propre port via `process.env.PORT` — ne pas le forcer en dur.

L'ecran gestionnaire est protege par un mot de passe unique, defini via la
variable d'environnement `MANAGER_PASSWORD` (`quiz2024` par defaut si non
definie — **a changer avant un vrai evenement**, sans quoi n'importe qui
connaissant ce defaut peut ouvrir l'ecran gestionnaire). Ce n'est pas une
authentification robuste (pas de compte, pas de protection sur les appels
Socket.IO/REST sous-jacents pour quelqu'un de technique) : ca suffit a
empecher un participant curieux de tomber sur l'interface d'administration,
pas plus.

## Deploiement (Infomaniak, app Node.js)

1. Creer une application Node.js dans le manager d'hebergement, avec pour
   racine ce dossier `server/` et pour fichier d'entree `server.js`.
2. Choisir une version de Node >= 22.5 dans le selecteur.
3. Assigner un (sous-)domaine a cette application, par exemple
   `buzz.quiz.ranchduphoenix.be`.
4. Laisser l'hebergeur executer `npm install` (ou le faire manuellement en
   SSH) puis demarrer l'application.
5. Dans le site principal (`index.html`, a la racine du depot, deploye comme
   avant sur l'hebergement statique/Apache), mettre a jour la constante :

   ```html
   <script>
     window.BUZZ_SERVER_URL = "https://buzz.quiz.ranchduphoenix.be";
   </script>
   ```

   avec l'URL reelle de l'application Node deployee.

## Derriere la passerelle node-gateway (optionnel)

`server.js` exporte l'app Express (`module.exports = app`) et une fonction `app.attachToServer(httpServer, { mountPath })`. La passerelle (https://github.com/Gatomlo/node-gateway, branche `feature/attach-socket` ou apres fusion) l'appelle avec son propre serveur HTTP : Socket.IO ecoute alors sur `<mountPath>/socket.io` (ex. `/quiz/socket.io`). Lance seul (`node server.js`), rien ne change.

1. Deposer ce dossier `server/` (avec `data/`) dans `apps/quiz/` de la passerelle (Node >= 22.5 requis pour `node:sqlite`).
2. Dans le site statique, regler `window.BUZZ_SERVER_URL = "https://<hote>/quiz"` (ou `?buzz=https://<hote>/quiz`). Le client prend le prefixe pour le chemin Socket.IO, pas pour un namespace.
3. La page joueur est servie sur `https://<hote>/quiz/`.

## Donnees

- L'etat de la partie en cours (equipes, scores, manche de buzz, position
  dans le scenario en cours) vit en memoire : redemarrer le serveur
  reinitialise la partie en cours. C'est voulu — c'est un outil de soiree,
  pas un service permanent.
- Les epreuves, questions et scenarios crees via "Gerer les epreuves"/"Gerer
  les scenarios" sont persistes dans `server/data/quiz.db` (SQLite) et
  survivent aux redemarrages.
- L'historique des parties terminees est persiste dans la meme base. Ce
  fichier est cree automatiquement au premier lancement et n'est pas commite
  (voir `.gitignore`). Pensez a le sauvegarder/copier si vous changez de
  serveur et voulez garder l'historique et vos epreuves/scenarios.
- Une partie est archivee automatiquement quand l'animateur clique sur
  "Effacer les equipes" alors que des equipes existaient (transition
  equipes -> aucune equipe).
- Les medias uploades pour les questions sont stockes dans
  `server/public/uploads/` (non commite non plus — a sauvegarder avec
  `data/` si vous changez de serveur).

## Migration du contenu d'origine

Le contenu fige d'origine (Komencasapel, etc.) a ete converti une fois pour
toutes en epreuves/scenario via `server/scripts/migrate-legacy-content.js`
(deja execute). La base `data/quiz.db` n'est pas versionnee : une nouvelle
installation demarre vide (import d'archives depuis l'Atelier). Ce
script n'a pas besoin d'etre relance ; il est conserve pour reference/tracabilite.

## Endpoints

- Page joueur (mobile) : `GET /` — choix ou creation d'equipe, puis buzzer/qcm/reponse directe selon la question en cours.
- `GET /api/leaderboard` — top 10 des scores toutes parties confondues.
- `GET/POST/PUT/DELETE /api/epreuves[/:id]`, `/api/epreuves/:id/questions`,
  `/api/questions/:id[/move]` — CRUD des epreuves et de leurs questions.
- `GET/POST/PUT/DELETE /api/scenarios[/:id]` — CRUD des scenarios (listes
  ordonnees d'epreuves avec overrides optionnels).
- `POST /api/upload` (multipart, champ `file`) — upload d'un media de
  question, retourne `{ url }`.
- Socket.IO (evenements) : `sync-teams`, `create-team`, `set-config`,
  `open-round`, `buzz`, `resolve-correct`, `resolve-wrong`, `lock-all`,
  `unlock-all`, `unlock-remaining`, `launch-scenario`, `next-question`,
  `prev-question`, `submit-answer`, `validate-answer`, `show-qr`/`hide-qr`,
  `show-scoreboard`/`hide-scoreboard`, `register-role` — tous diffuses via
  l'evenement `state`.

## Modes de jeu des epreuves

Chaque epreuve a un **mode de score** (un seul) et des **modificateurs** (cumulables), stockes en JSON dans
`epreuves.mode_settings` ; un scenario peut les surcharger champ par champ (`scenario_epreuves.mode_override`,
JSON partiel). Le calcul des points est dans `gamemodes.js` (pur, teste dans `test/gamemodes.test.js`) ; le
branchement (etat de jeu, evenements) dans `server.js` (`test/modes.test.js`, de bout en bout).

- Modes : `classic` (points saisis a la main, comportement historique), `allfriends`, `timecounts`, `bestwins`,
  `ranking`, `suddendeath` (buzzer). Modes proposes selon le type de reponse : `MODES_BY_TYPE`.
- Modificateurs : `joker`, `bet` (pari), `elimination`, `chain`, `catchup` (rattrapage). `joker` et `bet` sont exclusifs : si les deux sont demandes, le joker est desactive.
- Des qu'un mode ou un modificateur est actif, le serveur calcule et attribue les points : QCM juges des la
  reponse, buzzer via `resolve-correct` / `resolve-wrong` (accuse `{ auto, points }`), direct via `validate-answer`.
  Un score ne descend jamais sous 0. `undo-auto` annule la derniere action automatique.
- Joker / pari : phase d'**annonce** (`questions.teaser`, obligatoire) avant la question. Le display et les
  telephones ne recoivent alors ni l'enonce ni les medias. Evenements : `set-decision` (telephone, public),
  `reveal-question` (animateur ou minuteur `decisionSeconds`), `close-question`.
- Eliminatoire : `adjust-life` ; mort subite : `release-hold`.
- Options : `revealWhenAllDecided` (defaut oui : la question est revelee 2 s apres que toutes les equipes ont
  decide, `revealAt` dans l'etat), `catchup.visible` (le telephone voit le retard sur la moyenne, sinon bonus discret).
- Bilan de fin d'epreuve : `scoreboardVisible = { type: 'recap', rows }` (gain, bonnes reponses, paris, vies),
  affiche sur le display au retour au menu.
- Telephone : l'equipe est conservee au rechargement ; pari en 4 boutons (1, 5, 10, 50), valide au premier appui et non modifiable ; `watch-team` pour recevoir ses points meme scores masques.
- Les telephones et le display ne recoivent plus `host_note`, `hint` ni `qcm_correct_index` (etat filtre par role
  dans `currentForClient`).

### Reprise, simulation, échange d'archives, jeton animateur

- **Reprise après coupure** : un instantané de la partie (équipes, scores, scénario, épreuve, question, vies...) est écrit
  dans la table `game_snapshot` (1,5 s après chaque changement). Au redémarrage, s'il a moins de 12 h, l'état
  `resume` propose « Reprendre la partie » à l'animateur (événements `resume-game` / `discard-snapshot`).
  Les buzzers restent fermés après une reprise. `close-game` efface l'instantané.
- **Simulation** (`simulate.js`) : `POST /api/modes/preview` (points d'une question fictive, simulateur du formulaire
  de modes) et `POST /api/scenarios/:id/simulate` (répétition générale : équipes fictives de niveaux décroissants,
  estimation des scores moyens, chances de gagner, alertes d'équilibre / annonces manquantes).
- **Plafonds et suspense** : `capPerQuestion`, `capPerEpreuve` (hors paris), `hideScores` (display et téléphones
  reçoivent `scoresHidden: true` et aucun score pendant l'épreuve ; le gestionnaire voit tout).
- **Archives** (`archive.js` = ZIP sans dépendance, `transfer.js`) : `GET /api/export?epreuves=1,2&scenarios=3`
  (sans paramètre : tout) renvoie un `.zip` = `quiz.json` (format `thebigteamquiz`, version 1) + dossier `medias/`.
  `POST /api/import?dry=1&conflict=skip|copy` (corps brut : `.zip` ou `.json`) : les épreuves manquantes (même nom)
  sont créées, les existantes réutilisées ; un scénario du même nom est ignoré (`skip`) ou copié (`copy`) ;
  `dry=1` simule. Médias : extensions autorisées uniquement, copiés sous un nom aléatoire dans `public/uploads/`.
  Liens externes (`https://`, YouTube/Spotify) conservés tels quels.
- **Jeton animateur** : toute la gestion l'exige (voir « Sécurité » plus bas).

### Effets d'écran (animations, jingles, GIF)

- **Module** `fx.js` (pur, testé dans `test/fx.test.js`, `test/fxlive.test.js`) : catalogue d'effets intégrés (confettis, feu d'artifice,
  étoiles, flash, tremblement, pluie + 5 jingles synthétisés par le navigateur), événements du jeu, règles et messages.
- **Boîte à effets** : événement `play-fx` `{ fx, caption, phones }` (gestionnaire) → évènement `fx` envoyé au projecteur, au
  gestionnaire (qui ne le joue que sans projecteur connecté) et, si `phones`, aux téléphones. Touches 1 à 9 côté gestionnaire.
- **Bibliothèque** : table `fx_library`, `GET/POST/PUT/DELETE /api/fx` (média image/GIF/vidéo et son via `/api/upload` ou lien `https://`
  uniquement, animation et/ou jingle, durée, légende avec `{team}`). Incluse dans les exports d'archive quand un scénario l'utilise.
- **Règles automatiques par scénario** (`scenarios.fx_rules` : `{ enabled, phones, rules: [{ event, fx, caption, epreuve }] }`) : le serveur
  déclenche `fireFx(event, { team })` (anti-rafale 1,2 s) pour `epreuve-start`, `question-reveal`, `first-correct`, `correct`, `wrong`,
  `bet-won`, `bet-lost`, `joker-played`, `life-lost`, `team-eliminated`, `last-standing`, `leader-change` (jamais si les scores sont masqués),
  `epreuve-end`, `game-end`. Sans effets activés, les anciens sons du display (`displayFx`) restent en place.
- **Suppression** : `DELETE /api/scenarios/:id?withEpreuves=1` supprime aussi les épreuves qui ne servent que dans ce scénario, leurs
  questions et leurs médias devenus orphelins (les épreuves utilisées ailleurs sont conservées).

## Questions avec musique ou vidéo

L'énoncé, les choix, les buzzers et le décompte attendent l'évènement `media-started` de l'écran qui joue le son (`current.awaitingMedia`), 10 s au plus. Test : `test/media.test.js`.

## Étapes de vote et vote réservé aux derniers

- Atelier › Scénarios : le bouton 🗳 d'une étape la transforme en vote ; les options (`scenario_epreuves.vote_group`, `vote_last`) gardent chacune leurs réglages (mode, points, pioche). La même épreuve peut y figurer plusieurs fois avec des modes différents.
- Une épreuve jouée n'est plus reproposée ; les autres options du vote sont écartées (`game.skippedEpreuveIds`) mais peuvent revenir dans une étape suivante.
- `vote_settings.stepLaunch` : `manual` (évènement `start-step-vote {group}`) ou `auto` (à l'arrivée sur l'étape). Égalité ou aucun vote : l'animateur tranche (`set-vote-winner`). En autonome : lancement automatique et tirage au sort.
- `vote_last` (étape) et `vote_settings.lastOnly` (vote libre) : seules les équipes ayant le moins de points votent (`vote.voters`).
- Les joueurs voient le nom, les étiquettes de mode et, sur ⓘ, la règle du mode ; jamais le descriptif. Test : `test/votestep.test.js`.

## Scénario autonome (sans animateur)

Réglage `vote_settings.autopilot` d'un scénario (Atelier › Scénarios › « Mode autonome ») : `enabled`, `readySeconds` (attente max. des équipes, 0 = illimitée), `questionSeconds` (temps par question si l'épreuve n'a pas de minuteur), `revealSeconds` (pause après la bonne réponse), `recapSeconds` (bilan entre deux épreuves), `decisionSeconds` (annonce joker/pari si non réglée). Épreuves **QCM uniquement** (les autres sont ignorées ; le contrôle avant soirée les signale). Déroulé : « Prêts ? » (téléphones + display) → présentation de l'épreuve (descriptif) → « Prêts ? » → questions → bonne réponse → question suivante → bilan → épreuve suivante → classement final. Évènements : `set-ready {team}` (public) ; animateur : `auto-pause`, `auto-resume`, `auto-skip` (passer l'étape), `auto-stop` (reprendre la main). Les téléphones ont aussi `player-pause {team}` / `player-resume {team}` : la pause gèle tout (étape en cours, temps de réponse, joker/pari, vote, musique) et refuse les saisies. État : `game.auto {phase: lobby|intro|play|recap, ready, endsAt, nextAt, paused, readyAll, settings}`.

## Connexion centralisée (node-gateway) et sécurité de l'écran gestionnaire

**Pont.** Monté derrière node-gateway, `GET /api/auth/gateway` répond `200` si la passerelle fournit `req.gateway` avec le droit `admin` sur cet outil (`204` sinon, et toujours `204` hors passerelle). `index.html` l'appelle au chargement de l'écran gestionnaire : un animateur connecté à la passerelle passe la porte sans mot de passe (sauf après une déconnexion volontaire de l'onglet). Fichier `server/gateway-bridge.js` = copie de `node-gateway/docs/gateway-bridge.js`. Test : `server/test/gateway-bridge.test.js` (`npm test` dans `server/`). `QUIZ_DATA_DIR` (facultatif) déplace `data/` pour les essais.

**Sécurité.** La gestion est réservée à l'animateur : connecté par mot de passe (`/api/login` renvoie un jeton) ou, derrière la passerelle, avec le droit `admin`.
- routes HTTP `/api/*` : `401` sans jeton (en-tête `X-Manager-Token`). Restent publiques : `/api/leaderboard`, `/api/games/share/:token`, `/api/login`, `/api/auth/gateway` ;
- Socket.IO : le jeton est présenté à la connexion (`auth.token`) ou par `auth-control`. Sans lui, pas de rôle `control` (donc ni réponses ni choix secrets) et seuls les évènements des joueurs et du projecteur passent (`SOCKET_PUBLIC_EVENTS`) ; un refus émet `unauthorized` ;
- changer le mot de passe renouvelle le jeton : les autres appareils animateurs doivent se reconnecter ;
- derrière la passerelle : aucun en-tête CORS (en autonome, CORS ouvert) ;
- uploads : images, audio et vidéo uniquement (`.html`, `.svg`, `.js`… refusés), fichiers servis en `nosniff` avec `Content-Security-Policy: sandbox` ;
- mot de passe : pas de valeur par défaut. Sans `MANAGER_PASSWORD` ni mot de passe enregistré, un mot de passe aléatoire est généré **une fois** et affiché dans la console ; 8 caractères minimum.

**Servir le front.** Utiliser `http://<serveur>:3000/gestion/` (liste blanche de fichiers). **Ne jamais servir la racine du dépôt** avec un serveur de fichiers statique : `server/data/quiz.db` et la corbeille seraient téléchargeables par n'importe qui sur le réseau. Le trafic est en HTTP : utiliser un Wi-Fi protégé, ou HTTPS devant le serveur.

`STRICT_CONTROL=0` coupe la protection (essais automatiques uniquement).

## Recherche de GIF (GIPHY)

Dans « Mes effets » → « 🔍 Chercher un GIF (GIPHY) » : recherche via le serveur (`GET /api/gif-search`), le GIF choisi est référencé par son lien https (chargé en direct depuis GIPHY, internet requis le soir J ; mention « Powered by GIPHY »).

- **Clé** : à saisir dans l'app (lien « Clé GIPHY… », stockée dans la table `settings`, jamais renvoyée au navigateur : `GET/PUT /api/giphy-key`), ou via la variable `GIPHY_API_KEY` (prioritaire). Clé gratuite : developers.giphy.com.
- `GIPHY_RATING` : `g` (défaut), `pg` ou `pg-13`. `GIPHY_API_BASE` : tests uniquement.
- Réseau : le serveur doit joindre `api.giphy.com` ; les écrans, `*.giphy.com`.

## Banque de sons (Freesound)

Dans « Mes effets » → « 🔍 Chercher un son (Freesound) » : recherche (`GET /api/sound-search`, licence **CC0** uniquement, 0,2 à 20 s), préécoute ▶, puis « Utiliser » (`POST /api/sound-import`) : le serveur relit la fiche du son, vérifie la licence CC0 et télécharge l'aperçu MP3 dans `public/uploads` (fonctionne ensuite hors ligne et part dans les exports ZIP).

- **Clé** : saisie dans l'app (« Clé Freesound… », table `settings`, jamais renvoyée au navigateur : `GET/PUT /api/freesound-key`) ou variable `FREESOUND_API_KEY` (prioritaire). Clé gratuite : freesound.org/apiv2/apply.
- `FREESOUND_API_BASE` : tests uniquement. Réseau : le serveur doit joindre `freesound.org` et `cdn.freesound.org`.
