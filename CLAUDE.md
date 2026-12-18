# The Big Team Quiz

Outil de quiz en direct pour team building (Team Building du Phoenix) : l'animateur pilote, le projecteur affiche, les équipes buzzent depuis leur téléphone.

## Stack
- Front statique : `index.html` + `main.js` (jQuery) + `main.css` + Bootstrap 5.3 (CDN). Même page pour 2 écrans : gestionnaire (défaut) et display (`?mode=display`).
- Serveur : `server/` — Node ≥ 22.5, Express + Socket.IO + `node:sqlite` (`server/data/quiz.db`), upload médias via `multer`. Voir `server/README.md`.
- App joueur (téléphone) : `server/public/` (`index.html`, `buzz.js`, `buzz.css`), servie par le serveur Node.

## Architecture / fichiers clés
- `server/server.js` : état de jeu **faisant autorité** en mémoire, diffusé à chaque action par l'évènement socket `state` (`currentState()`). Le front ne fait que rendre cet état (`handleBuzzState` → fonctions `render*` dans `main.js`).
- `main.js` : `initAppMode()` ajoute `body.mode-control|mode-display`. Le CSS de l'interface gestionnaire est **borné à `body.mode-control`** (section « REFONTE ECRAN GESTIONNAIRE » en fin de `main.css`) ; l'écran display garde ses styles d'origine et masque `.sidebar/.bar/.sideCol/.joinCollect/.buzzerCollect`.
- Interface gestionnaire : barre latérale cuir (scénario, liste d'épreuves `#sidebarEpreuves`, outils), barre de fil d'Ariane, 3 colonnes (question / buzzer en direct / équipes + display + QR). Tous les IDs de `index.html` sont utilisés par `main.js` : ne pas les renommer.
- Thème clair/sombre automatique (`prefers-color-scheme`) ; palette marque : orange `#FF934F/#E0701F`, vert `#4B967D`, cuir `#2A1D15/#17100B`, parchemin `#F1E4C8/#1B1410` ; polices Amatic SC (titres) + Figtree.
- Gestion des épreuves/questions/scénarios : un seul « Atelier » plein écran (`#atelierModal`, 2 onglets, ouvert par `#manageEpreuvesButton` / `#manageScenariosButton` via `openAtelier`). Enregistrement **automatique** (debounce 700 ms, `atScheduleSave` / `atFlush`), pas de bouton « Enregistrer ». Styles scopés `#atelierModal .at*` en fin de `main.css`. Épreuves : bibliothèque, liste de questions (glisser-déposer, ajout rapide `Question | Réponse`, dépôt d'images), éditeur + aperçu Écran/Téléphone/Animateur. Scénarios : déroulé, bilan (durée/points/contrôles), réglages du vote.
- Ne jamais reconstruire de boutons dans les `setInterval` (250 ms / 1 s) : seulement des textes/attributs (voir `renderControlTimer`).

- Vote facultatif de l'épreuve suivante : état `vote` en mémoire serveur (`startVote/closeVote/publicVote`, évènements `start-vote`, `cast-vote`, `end-vote`, `cancel-vote`, `set-vote-winner`), un vote par équipe. `broadcastState()` envoie les scores du vote au gestionnaire seul tant que le vote est secret. Réglages par défaut par scénario dans `scenarios.vote_settings` (JSON : auto, count, duration, live, autoLaunch) ; vote automatique déclenché au retour au menu après une épreuve (`maybeAutoVote`). UI : `renderVoteControl` (panneau gestionnaire), `renderDisplayVote` (overlay display), `renderVoteBlock` dans `server/public/buzz.js` (téléphone).

- Plein écran automatique (smartphone/tablette, `pointer: coarse` uniquement ; pas sur le display) : activé au lancement du scénario (clic « Lancer » côté gestionnaire) ou au premier appui une fois la partie démarrée (téléphone, ou page rechargée en cours de partie), une tentative par chargement. Réglage `localStorage.autoFullscreen` ('0' = désactivé) : case dans la barre latérale (gestionnaire) ou ⚙ Réglages (téléphone). Indisponible sur iPhone Safari (API absente).

- Musique YouTube / Spotify : colonnes `questions.media_url` (lien canonique) et `media_start` (s, YouTube). Lecteur intégré caché hors écran (`#questionEmbedHost`), piloté par `syncEmbed` (appelé depuis `syncMediaPlayback`) sur le seul écran primaire ; bouton ⏯ gestionnaire `#questionEmbedToggle`. Import d'une playlist en épreuve complète : `POST /api/import-playlist` (`server/playlist.js`, UI « Importer une playlist » dans Gérer les épreuves). Sans clé, lecture des pages publiques (fragile) ; fiable avec `YOUTUBE_API_KEY` ou `SPOTIFY_CLIENT_ID`+`SPOTIFY_CLIENT_SECRET`. Spotify sans compte Premium connecté = extraits de 30 s.

- Modes de jeu des épreuves (`server/gamemodes.js`, réglages JSON `epreuves.mode_settings`, surcharge par scénario `scenario_epreuves.mode_override`) : un mode de score (classique, tous copains, le temps compte, que le meilleur gagne, classement, mort subite) + des modificateurs cumulables (joker, pari, éliminatoire, chaîne, rattrapage). Dès qu'un mode est actif, le **serveur calcule et attribue** les points (QCM auto dès la réponse ; buzzer via `resolve-correct`/`resolve-wrong` avec accusé ; annulable par `undo-auto`). Joker/pari = phase d'annonce (`questions.teaser` obligatoire) puis `reveal-question`. UI : bloc `#epreuveModeBlock` + bouton 🎮 par étape de scénario (formulaire partagé `modeFormHtml`/`modeFill`/`modeRead` dans `main.js`), panneau `#modePanel` (gestionnaire + display), `renderAnnounceBlock`/`renderModeStatus` dans `server/public/buzz.js`. Détails et événements : `server/README.md`. Tests : `npm test` dans `server/` (`modes.test.js`, `gamemodes.test.js`). Options : `revealWhenAllDecided` (révélation auto 2 s après unanimité), `catchup.visible` ; bilan de fin d'épreuve `scoreboardVisible.type='recap'` ; Atelier : aperçu « Annonce ». Aussi : plafonds `capPerQuestion`/`capPerEpreuve`, `hideScores`, modèles de modes (`MODE_PRESETS`), règles en clair (`modeRules`), simulateur de points dans le formulaire de modes et « Répétition générale » de scénario (`server/simulate.js`), reprise après coupure (`game_snapshot`, bandeau `#resumeBanner`), export/import d'archives ZIP `quiz.json` + `medias/` (`server/archive.js`, `server/transfer.js`, boutons dans l'Atelier), jeton animateur `STRICT_CONTROL=1`, effets sonores/visuels du display (`displayFx`), accessibilité (touche A sur le display, réglage téléphone). Détails : `server/README.md`.

- Effets d'écran (animations, jingles, GIF) : `server/fx.js` (catalogue, règles, `buildPayload`), `fireFx` dans `server/server.js` (déclencheurs de jeu, règles par scénario `scenarios.fx_rules`), bibliothèque `fx_library` (`/api/fx`), évènements `play-fx` → `fx`. UI : panneau `#fxPanel` (touches 1-9), modale `#fxLibraryModal`, bloc « Effets automatiques » `#atScFxBox` de l'Atelier, moteur canvas/WebAudio du display (`onFxEvent`, `fxRunAnimation` dans `main.js`), `socket.on('fx')` dans `server/public/buzz.js`. Suppression d'un scénario avec ses épreuves : `DELETE /api/scenarios/:id?withEpreuves=1`. Exemple prêt à importer : `exemples/scenario-culture-g.zip`.

## Données
- SQLite (migrations additives via `ensureColumn` au démarrage du serveur) : épreuves, questions (médias dans `medias/`/uploads), scénarios, historique des parties. Mode répétition = partie non enregistrée.
- Les équipes/scores en cours vivent en mémoire serveur + `localStorage` du gestionnaire (autorité sur la liste d'équipes).

## Lancer / tester / déployer
- Prod : serveur Node port 3000, site statique port 8080 (ne pas toucher sans accord de l'utilisateur).
- Test : `cd server && PORT=3099 node server.js` + `npx http-server -p 8099 -c-1 .` puis `http://127.0.0.1:8099/index.html?buzz=http://127.0.0.1:3099` (display : ajouter `&mode=display`, téléphone : `http://127.0.0.1:3099/`). **La base `server/data/quiz.db` est la même qu'en prod** : nettoyer toute donnée de test, privilégier le mode répétition.
- Authentification gestionnaire : mot de passe (par défaut `quiz2024` tant qu'inchangé), mémorisée via `localStorage.managerAuthenticatedUntil`.

## Méthode de travail
- Réponses en français, concises. Tester par API/ligne de commande avant les captures d'écran.
- Pas d'accents dans `curl -d` inline (utiliser `--data-binary @fichier`).

- Le dépôt git a un index corrompu (« unknown index entry format ») : ne pas committer sans réparer.

- Connexion centralisée (node-gateway) : `server/gateway-bridge.js` + `GET /api/auth/gateway` (`server/server.js`) + porte de l'écran gestionnaire dans `index.html` : un animateur connecté à la passerelle avec le droit **admin** passe la porte sans mot de passe. **Attention :** la porte ne masque que l'interface, le serveur ne protège ni les routes HTTP de gestion ni les événements Socket.IO de pilotage (voir `server/README.md`, section Sécurité). Test : `server/test/gateway-bridge.test.js`.

- Recherche de GIF (GIPHY) : `GET /api/gif-search` côté serveur (`server/server.js`), clé saisie dans l'app (« Clé GIPHY… » de la modale d'effets, table `settings.giphy_api_key`) ou `GIPHY_API_KEY` ; ne jamais renvoyer la clé au navigateur. Test : `server/test/fxlive.test.js`.
- Banque de sons (Freesound, CC0) : `GET /api/sound-search`, `POST /api/sound-import` (télécharge l'aperçu MP3 dans les uploads), clé saisie dans l'app ou `FREESOUND_API_KEY`. Jingles synthétisés : `fxSynth` dans `main.js`. Test : `server/test/fxlive.test.js`.
- Import en mode « Mettre à jour » (`POST /api/import?conflict=replace`, case `#atImportReplace`) : une épreuve/un scénario de même nom est mis à jour (id conservé ; questions et déroulé entièrement remplacés par ceux de l'archive). `skip` (défaut) réutilise/ignore, `copy` crée « Nom (2) ». Test : `server/test/transfer.test.js`.
