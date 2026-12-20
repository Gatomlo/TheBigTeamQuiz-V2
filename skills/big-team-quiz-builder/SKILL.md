---
name: big-team-quiz-builder
description: Génère des épreuves et des scénarios complets (questions, QCM, annonces, modes de jeu, effets, médias) pour la plateforme « The Big Team Quiz » (Team Building du Phoenix) et les livre sous forme d'archive ZIP importable (quiz.json + dossier medias/) avec un aperçu lisible. À utiliser dès que l'utilisateur veut créer, concevoir, écrire, compléter ou adapter un quiz, une épreuve, une manche, un scénario, une soirée quiz ou un blind test pour cette plateforme — même s'il ne prononce pas le nom du skill ni le mot « archive » (« fais-moi une épreuve sur le cinéma belge », « prépare une soirée de 5 manches pour 40 personnes », « ajoute une manche musique à mon scénario »). Interroge d'abord le commanditaire (nombre d'épreuves, modes de jeu, thématiques, public, niveau, durée, médias), vérifie que ses connaissances du format sont à jour avec le dépôt GitHub, cherche des ressources en ligne (images libres, liens YouTube/Spotify), valide puis empaquette.
---

# Big Team Quiz — générateur d'épreuves et de scénarios

Tu produis du contenu de jeu **prêt à importer** dans la plateforme (Atelier → *Importer une archive*). Le résultat doit pouvoir être joué tel quel un soir de team building : questions justes, annonces précises, modes de jeu variés, médias qui s'affichent. Une erreur de format ou une réponse fausse se découvre devant 40 personnes : c'est pourquoi ce skill impose une interview, une vérification de version, une validation par script et un aperçu relisible.

Réponds en français, de façon concise, sauf demande contraire.

## Le flux, dans l'ordre

1. **Vérifier que le skill est à jour** (étape 0, rapide).
2. **Interviewer le commanditaire** (étape 1, obligatoire — ne rien générer avant).
3. **Proposer un plan** de scénario/épreuves et le faire valider.
4. **Rédiger** le contenu (`quiz.json`) et **chercher les médias**.
5. **Valider**, **empaqueter**, produire l'**aperçu lisible**.
6. **Livrer** le ZIP + l'aperçu, et dire comment importer.

## Étape 0 — Le skill est-il à jour ?

La plateforme évolue (nouveaux modes, champs, effets). Ce skill embarque une copie des fichiers qui définissent le format. Au début de chaque session de création :

```bash
python3 <skill>/scripts/check_repo.py
```

Le script compare avec le dépôt GitHub (`Gatomlo/TheBigTeamQuiz-V2`, branche `main`) via `gh` ou `GITHUB_TOKEN`.
- **À jour** : continue.
- **Différences** : lis le diff affiché, ajuste ta compréhension (champs, modes, effets), et **dis-le à l'utilisateur** en une phrase (« le format a changé : … »). Si une règle de `validate_quiz.py` est devenue fausse, corrige-la et signale-le ; propose ensuite de mettre à jour le skill (`check_repo.py --update` réécrit les empreintes et la copie de référence une fois les références relues).
- **Dépôt injoignable** (hors ligne, pas de droit) : dis-le, continue avec les références embarquées en précisant leur date (`references/fingerprints.json`).

## Étape 1 — Interview du commanditaire (obligatoire)

Un bon scénario dépend de la soirée, pas du générateur. Pose les questions **avant** d'écrire quoi que ce soit, en une ou deux salves courtes (propose des choix plutôt que des questions ouvertes, et un défaut raisonnable pour chaque point). Ce que tu dois savoir :

| Sujet | Questions à poser |
|---|---|
| **Cadre** | Pour qui (collègues, clients, amis, enfants…) ? Combien d'équipes / de personnes ? Quelle durée totale ? Où (projecteur, salle, à distance) ? |
| **Nombre d'épreuves** | Combien de manches ? Combien de questions par manche (8 à 12 est un bon ordre de grandeur) ? Un scénario complet ou une seule épreuve ? |
| **Modes de jeu** | Quels modes (classique, tous copains, le temps compte, que le meilleur gagne, classement, mort subite) et quels modificateurs (joker, pari, éliminatoire, chaîne, rattrapage) ? Variété maximale entre manches, ou un fil rouge ? Une manche finale à gros enjeux ? Voir `references/game-modes.md`. |
| **Existant à reprendre** | Y a-t-il déjà des épreuves ou un scénario (fichier fourni, ou nom d'une épreuve de la plateforme) ? Si oui, **pour chacune**, que faire : **garder identique** · **compléter** (ajouter ce qui manque : réponses, anecdotes, indices, annonces, médias) · **modifier** (corriger/retoucher des questions précises) · **renouveler les questions** (même épreuve : nom, type, mode, points, minuteur, ton, nombre de questions, mais questions neuves sur les mêmes thèmes) · **étendre** (ajouter des questions) · **remplacer** par une épreuve neuve. Voir § « Modifier ou compléter un quiz existant ». |
| **Thématiques** | Lesquelles à intégrer (histoire, géo, sciences, actu, cinéma, musique, sport, cuisine, métier de l'entreprise…) ? Lesquelles à **éviter** (politique, religion, sujets sensibles, spoilers) ? Des sujets internes ou des blagues d'équipe à glisser ? |
| **Ton des thématiques** | Où placer le curseur entre **sérieux ↔ fun** (savoir sérieux et sourcé, ou décalé, anecdotique, pop) et entre **connu ↔ original** (incontournables que tout le monde a vu, ou découvertes, pépites, angles inattendus) ? Globalement ou par manche (ex. échauffement connu/fun, finale originale/sérieuse) ? Voir `references/design-guide.md` § « Régler le ton ». |
| **Public et niveau** | Âge, culture (ancrage belge/francophone ?), niveau voulu (« entre potes », difficile, mixte) ? Langue ? |
| **Modalités de réponse** | Le quiz fonctionne-t-il en **QCM** (4 choix, points automatiques), en **questions ouvertes** (réponse directe, l'animateur valide), au **buzzer** (le plus rapide répond), ou en **mélange** ? Si mélange : une modalité par manche, ou plusieurs dans une même manche ? Cela conditionne les modes de jeu possibles (voir `references/game-modes.md`) et le matériel (téléphones, animateur). |
| **Médias** | Souhaite-t-on des images, des extraits sonores, des vidéos, du blind test YouTube/Spotify ? Y a-t-il des fichiers fournis ? |
| **Ambiance et effets** | Effets d'écran automatiques (confettis, jingles…) ? Vote entre les manches ? Épreuve d'échauffement ? |
| **Contraintes** | Mots ou noms à utiliser, éléments déjà joués, épreuves existantes à réutiliser ? |

Règles de conduite de l'interview :
- Si l'utilisateur a déjà répondu à certains points dans sa demande, ne les reposse pas : reformule en une ligne ce que tu as compris.
- Si l'outil `AskUserQuestion` existe, utilise-le pour les choix fermés ; sinon pose les questions dans le message.
- Quand une réponse est « au choix » ou « comme tu veux », choisis, **annonce ton choix** et passe à la suite.
- Termine par un **plan** (tableau : manche, thème, mode(s), type de réponse, enjeu, médias prévus, durée estimée) et attends un « ok » avant de rédiger. Un plan refusé coûte une phrase ; un scénario refusé coûte une heure.

## Étape 2 — Rédiger

Suis `references/design-guide.md` (qualité des questions, annonces, variété, équilibre) et `references/format.md` (champs exacts). Points qui font la différence :

- **Annonces précises.** Pour les modes joker/pari, le champ `teaser` est obligatoire et doit nommer la sous-catégorie et la forme de la question (« Géographie : drapeau », « Cinéma : réplique culte »), jamais seulement « Culture générale ».
- **Ton réglé.** Applique les curseurs sérieux↔fun et connu↔original choisis, par manche si demandé ; rappelle dans l'aperçu le réglage retenu.
- **Variété voulue.** Modes, enjeux et types de médias différents d'une manche à l'autre ; ne mets pas deux fois la même mécanique de suite sans raison.
- **Exactitude.** Chaque réponse est vérifiable ; en cas de doute (chiffre, date, classement qui évolue), reformule ou change la question. Évite les faits qui vieillissent vite, ou date-les dans la question. Distracteurs de QCM plausibles et de même nature ; bonne réponse répartie sur les positions (pas toujours B).
- **Notes de l'animateur** (`host_note`) : une anecdote ou une précision par question ; elles aident à animer.
- Travaille dans un dossier de travail : `quiz.json` + `medias/`. Pars de `assets/template.json`.

## Étape 3 — Médias : chercher en ligne

Ordre de préférence détaillé dans `references/media-sourcing.md` :
1. **Images** : Wikimedia Commons (licences libres, API publique) via `scripts/fetch_media.py commons "<recherche>"`, ou une URL précise via `fetch_media.py url`. Garde la licence et l'auteur dans `credits.md`. Télécharge, vérifie que le fichier est une vraie image, redimensionne si > 1600 px.
2. **Musique / vidéo** : **liens YouTube ou Spotify** dans `media_url` (+ `media_start` en secondes pour YouTube ; `media_show: true` pour afficher la vidéo, sinon son seul ; si le média échoue en scénario autonome, la question est zappée). Vérifie que le lien existe (`fetch_media.py check-link`), que le titre correspond à ce que la question suppose, et note l'avertissement : Spotify sans compte Premium = extraits de 30 s ; un clip peut disparaître ou être bloqué.
3. **Sons / vidéos fichiers** : seulement si fournis par l'utilisateur ou libres de droits ; ne fabrique pas de « vraie musique ». Des bips/jingles synthétisés restent possibles pour des questions sonores simples.

Ne joins jamais un média dont tu ne connais pas la licence ou que tu n'as pas pu télécharger : mets plutôt la question sans média et signale-le dans l'aperçu. Une image qui trahit la réponse (légende, nom de fichier visible) est un défaut : vérifie ce que l'écran montrera.

## Étape 4 — Valider, empaqueter, prévisualiser

```bash
python3 <skill>/scripts/validate_quiz.py <dossier>          # erreurs bloquantes + avertissements
python3 <skill>/scripts/build_archive.py <dossier> -o <sortie>.zip
python3 <skill>/scripts/preview.py <dossier> -o apercu.md   # déroulé lisible
```

- Corrige toutes les **erreurs** ; relis les **avertissements** et justifie ou corrige chacun.
- Le ZIP ne doit contenir que `quiz.json` et `medias/…` référencés (le script refuse les orphelins et les liens cassés).
- L'aperçu liste, par manche : mode, enjeux, règles en clair, chaque question avec sa réponse, son annonce, ses médias, et un rappel des sources/licences. C'est ce que le commanditaire relit avant d'importer.

## Étape 5 — Livrer

Donne : le ZIP, l'aperçu, le rappel des choix faits à la place du commanditaire, les limites (médias non vérifiables hors ligne, liens externes qui peuvent disparaître), et le mode d'emploi : *Menu → Gérer les scénarios → Importer* (ou *Gérer les épreuves → Importer*). Conseille de lancer la **Répétition générale** du scénario (simulation des points) avant la soirée. Les épreuves du même nom déjà présentes sont réutilisées, pas dupliquées : mentionne-le si le nom d'une épreuve existe peut-être déjà.

## Fichiers de ce skill

- `references/format.md` — format de l'archive, champs, limites, valeurs autorisées.
- `references/game-modes.md` — modes de score, modificateurs, compatibilités, réglages conseillés.
- `references/design-guide.md` — comment concevoir des manches qui fonctionnent.
- `references/media-sourcing.md` — où trouver des médias, licences, vérifications.
- `references/fx-rules.md` — effets d'écran et règles automatiques d'un scénario.
- `references/fingerprints.json` + `references/snapshot/` — empreintes et copies des sources de référence.
- `scripts/` — `check_repo.py`, `validate_quiz.py`, `build_archive.py`, `preview.py`, `fetch_media.py` (Python 3 standard ; Pillow facultatif pour les images).
- `assets/template.json` — modèle minimal d'un `quiz.json`.


## Rappel médias
Les liens YouTube/Spotify sont lus **en audio seulement** (lecteur caché). Ne promets jamais de « clips vidéo » ou de bandes-annonces visibles ; propose des extraits sonores ou un fichier `video`. Voir `references/media-sourcing.md`.

## Une fiche par manche (dosage épreuve par épreuve)
Les réglages globaux de l'interview (ton, modalité, médias, niveau) ne sont que des **valeurs par défaut**. Chaque manche peut s'en écarter : un blind test 100 % extraits audio, une manche de questions cocasses et originales à côté d'une manche sérieuse et connue, une manche « texte seulement »… Après les réglages globaux, demande : « Voulez-vous une manche qui sorte du lot ? » et établis pour **chaque manche** une fiche :

| Champ | Exemple |
|---|---|
| Thème / titre | Blind test années 80 |
| Ton | sérieux↔fun, connu↔original (ex. fun 80 %, original 60 %) |
| Modalité | QCM / ouverte / buzzer |
| Mode de jeu | tous copains, temps, pari… |
| Médias | uniquement extraits audio · uniquement texte · mixte · images |
| Niveau / nombre de questions / points / minuteur | difficile, 8 q., 10 pts, 20 s |

Présente ces fiches dans le plan à valider (un tableau, une ligne par manche) et applique-les strictement à la rédaction : une manche « uniquement audio » ne contient aucune question texte seule ; une manche « cocasse et originale » évite les classiques. Le validateur et l'aperçu ne vérifient pas le ton : relis chaque manche contre sa fiche avant de livrer.

## Descriptifs (épreuves et scénario)
Le **scénario** a aussi un `description` : 1-2 phrases pour le reconnaître dans la liste (public, durée, ambiance, fil conducteur). Écris-le toujours, et propose-le quand il manque.

Chaque épreuve a un champ `description` (1-2 phrases, ≤ 500 car.) qui aide l'animateur à choisir dans ses listes : le **principe** et la **particularité** (« Blind test : la réponse est toujours le prénom d'un Michel célèbre. », « Quatre indices de plus en plus faciles, une seule réponse par équipe »). Renseigne-le **toujours** à la création, et pour les épreuves existantes qui n'en ont pas lors d'une complétion. Ce n'est ni la consigne d'animation (`host_note`) ni un spoiler : pas de réponses dedans.

## Champs facultatifs de pilotage (à proposer, jamais imposer)
- `difficulty` (1 🟢 / 2 🟡 / 3 🔴) par question : renseigne-le dès que l'utilisateur parle de répartition de difficulté ; il sert de filtre dans l'Atelier.
- `tags` (étiquettes libres) par épreuve : reprends le vocabulaire de l'utilisateur (« soirée 80 », « famille »).
- `duration_override` (minutes) et `pick_count` (pioche de N questions au hasard) **par étape de scénario** : propose la pioche quand une épreuve a une grosse banque de questions et que l'utilisateur veut du renouvellement d'une soirée à l'autre ; fixe la durée quand il annonce un créneau précis.
- `vote_settings.autopilot` (**scénario autonome, sans animateur**) : propose-le quand l'utilisateur veut un jeu qui tourne seul (apéro, salle d'attente, jeu à distance). Contraintes : épreuves **QCM uniquement** (pas de buzzer ni de réponse libre : personne pour juger), `qcm_correct_index` partout, `description` renseignée sur chaque épreuve (c'est l'explication lue par les joueurs avant de dire « Prêts ! »). Le serveur gère « Prêts ? », le chrono, les points, les bilans et le classement final.
Voir `references/format.md`.

## Modifier ou compléter un quiz existant (archive fournie)
Quand l'utilisateur fournit un ZIP/`quiz.json` d'épreuve ou de scénario (export de l'Atelier, ou ancien livrable) pour le corriger, l'enrichir ou combler des manques, **ne repars pas de zéro** : modifie l'existant. Le « Mettre à jour » de l'import remplace l'épreuve en entier (questions comprises), donc tout ce que tu omets est perdu.

1. **Audit** : `python3 scripts/audit_quiz.py <fichier> --extract <dossier neuf> --json manques.json` dézippe l'archive et dresse l'état des lieux : par épreuve, ce qui manque (réponse attendue en buzzer/direct, bonne option QCM, annonce `teaser` si joker/pari, fichiers absents) et les champs facultatifs vides (`hint`, anecdote). Ajoute `--all` pour les lister question par question.
2. **Demander ce qu'on complète** (AskUserQuestion) si ce n'est pas dit : réponses/bonnes options manquantes, anecdotes, indices, annonces, **descriptifs d'épreuve**, médias, nouvelles questions, ou tout. **Signale toujours les épreuves et scénarios sans `description`** (l'audit les compte) et propose d'écrire un texte de présentation pour chacun : 1-2 phrases, tirées du contenu réel des questions (principe, thème, particularité, mode), sans spoiler. Présente les textes proposés dans le compte rendu pour relecture. Proposer des compléments sans en imposer : l'utilisateur garde la main sur ce qu'il avait écrit.
3. **Compléter sur place** dans `<dossier>/quiz.json`, en suivant les règles :
   - **Ne modifie jamais** un énoncé, un nom d'épreuve/scénario, l'ordre des questions, ni un champ déjà renseigné, sauf demande explicite (les noms servent de clé à l'import : un nom changé = nouvelle épreuve).
   - **Réponses des extraits audio** : lance d'abord `python3 scripts/audio_tags.py <dossier> [--apply]` : il lit les étiquettes ID3 des mp3 (titre, artiste, année) et remplit `host_note` quand elles existent (donnée du fichier, pas une devinette). Attention : l'année d'une étiquette est souvent celle d'une réédition ; si l'épreuve demande l'année de sortie, corrige-la à la main. Une étiquette donne la chanson, pas forcément la réponse attendue (le film d'une BO, la couleur d'un titre…) : adapte selon le principe de l'épreuve.
   - **Images et visages** : n'identifie jamais une personne d'après son visage (acteur, barbe, célébrité). Les noms de fichiers (`brosnan.jpg`) ou le texte de la question sont, eux, de vraies sources. Sans source textuelle, laisse la réponse vide et dis-le : c'est à l'animateur de la fournir.
   - **Audio sans étiquettes** (extraits de film, répliques…) : tu ne peux pas l'écouter. Laisse vide et liste ces questions dans le compte rendu.
   - Un gabarit « Réponse 3 » est une réponse vide : remplace-le (le diff le signalera en « modifié »).
   - Ne remplis que les champs vides. Une réponse que tu déduis (buzzer/direct → `host_note`, QCM → bonne option) doit être **exacte et vérifiable** ; si tu n'es pas sûr, laisse vide et signale-le dans la liste des doutes plutôt que d'inventer.
   - Anecdotes courtes, vraies, utiles à l'animateur ; indices qui aident sans donner la réponse ; `teaser` précis (voir `design-guide.md`).
   - Ajouter des questions : à la fin de l'épreuve, dans le ton de l'existant.
   - Garde le dossier `medias/` tel quel (les fichiers déjà présents sont réutilisés par chemin).
4. **Vérifier** : `python3 scripts/diff_quiz.py <archive d'origine> <dossier>` doit annoncer « rien de perdu » et ne lister en `✎ MODIFIÉS` que ce qui a été demandé ; puis `validate_quiz.py`, `build_archive.py` et `preview.py` comme d'habitude.
5. **Livrer** le ZIP, l'aperçu, et un compte rendu court : champs complétés par épreuve (le résumé de `diff_quiz.py`), doutes à relire, et la consigne d'import avec la case **« Mettre à jour : remplacer les épreuves/scénarios de même nom »** (sans elle, l'import ignore l'existant). Rappelle que le remplacement est complet et conseille d'exporter d'abord l'état actuel comme sauvegarde.

### Renouveler les questions d'une épreuve (même épreuve, questions neuves)
Pour une épreuve que l'utilisateur veut « identique mais fraîche » (rejouer la soirée avec les mêmes joueurs, saison suivante…) :
1. `audit_quiz.py … --questions anciennes.md` écrit les énoncés actuels : **ne les répète pas** (ni en variante proche, ni la même réponse sous une autre formulation).
2. Garde de l'épreuve tout ce qui la définit (nom, type, catégorie, mode et modificateurs, points, minuteur, note générale, nombre de questions, répartition des difficultés, ton de la fiche) et remplace uniquement `questions`. Respecte le style des anciennes (longueur des énoncés, format des anecdotes, présence de `teaser`, de médias : même nature, ex. blind test → nouveaux extraits).
3. Demande si le **nom** doit rester le même : nom identique + case « Mettre à jour » = les anciennes questions sont remplacées ; nom nouveau (ex. « Blind test – saison 2 ») = les deux versions coexistent, l'ancienne reste utilisable. Dans le doute, propose la seconde option, qui ne détruit rien.
4. Contrôle avec `diff_quiz.py` : il signalera logiquement les énoncés modifiés ; vérifie que seuls les contenus de `questions` ont changé et que les réglages d'épreuve sont intacts.
5. Même exigence de vérification des faits et des médias que pour une création.
