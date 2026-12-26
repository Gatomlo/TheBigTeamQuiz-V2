# Format de l'archive (`format: "thebigteamquiz"`, version 1)

Source de vérité : `server/transfer.js`, `server/gamemodes.js`, `server/fx.js` du dépôt (copies dans `snapshot/`). L'import tolère les champs inconnus mais les **ignore** ; une valeur hors plage est ramenée silencieusement dans la plage : le validateur la signale pour que rien ne soit changé à ton insu.

## Archive
```
scenario.zip
├── quiz.json
└── medias/           (uniquement les fichiers référencés ; noms simples : lettres, chiffres, - _ .)
    ├── drapeau-1.png
    └── extrait-1.mp3
```
Un `quiz.json` seul (sans ZIP) est aussi importable, mais sans médias fichiers.
Extensions de médias autorisées : `.jpg .jpeg .png .gif .webp` (images), `.mp3 .wav .ogg .m4a .aac .flac` (sons), `.mp4 .webm .mov .m4v` (vidéos).

## Racine
```json
{ "format": "thebigteamquiz", "version": 1, "exported_at": "2026-01-01T00:00:00Z",
  "epreuves": [ … ], "fx": [ … ], "scenarios": [ … ] }
```
`fx` (effets personnalisés) est facultatif. Un fichier peut ne contenir que des épreuves, ou des épreuves + scénarios.

## Épreuve
| Champ | Type / valeurs | Défaut / remarque |
|---|---|---|
| `name` | texte, **obligatoire**, ≤ 200 | identifie l'épreuve ; un nom déjà présent sur la plateforme = épreuve **réutilisée** (pas recréée) |
| `response_type` | `"buzzer"` \| `"qcm"` \| `"direct"` | défaut `buzzer` |
| `category` | texte ≤ 100 | |
| `default_points` | entier ≥ 0 | défaut 10 |
| `timer_enabled` | booléen | |
| `timer_seconds` | entier ≥ 1 | défaut 30 |
| `description` | texte (≤ 500) | **petit descriptif pour choisir l'épreuve** (1-2 phrases : principe + particularité), affiché à l'animateur dans les listes et le menu, jamais aux joueurs. Ex. « Blind test : la réponse est toujours le prénom d'un Michel célèbre. » **Toujours le renseigner.** |
| `host_note` | texte | consigne générale pour l'animateur |
| `tags` | liste de textes courts (≤ 12 de ≤ 30 car.) | **étiquettes libres** pour filtrer la bibliothèque (ex. `["soirée 80", "famille"]`). Facultatif ; reprends celles que l'utilisateur emploie déjà |
| `mode_settings` | objet, voir `game-modes.md` | défaut : classique sans modificateur |
| `questions` | liste (≤ 5000) | ordre = ordre de jeu |

## Question
| Champ | Remarque |
|---|---|
| `text` | énoncé (≤ 5000) |
| `images` | liste de `"medias/x.png"` (ou lien `https://…`) |
| `audio`, `video` | `"medias/x.mp3"` / `"medias/x.mp4"` |
| `qcm_options` | liste de 2 à 12 textes (≤ 500 car.) — **obligatoire pour `qcm`** ; 4 recommandées |
| `qcm_correct_index` | entier, indice (à partir de 0) de la bonne option — obligatoire pour `qcm` |
| `host_note` | réponse attendue/anecdote pour l'animateur (utile en buzzer/direct : y mettre **la réponse**) |
| `hint` | indice affichable |
| `difficulty` | `1` facile, `2` moyen, `3` difficile (indicatif, animateur seulement, filtrable dans l'Atelier). Facultatif mais utile : renseigne-le quand l'utilisateur parle de répartition de difficulté |
| `teaser` | annonce affichée avant la question (≤ 1000). **Obligatoire si joker ou pari est activé** sur l'épreuve |
| `media_url` | lien **YouTube ou Spotify** d'un morceau/clip (pas de playlist ni d'album) ; réécrit en lien canonique à l'import |
| `media_start` | secondes de départ (YouTube seulement) |
| `media_show` | `true` = afficher la vidéo YouTube sur l'écran (extrait de film, clip) ; absent/`false` = son seul (blind test) |

Pour un buzzer ou une réponse directe, la bonne réponse n'a pas de champ dédié : mets-la dans `host_note` (l'animateur la voit).

## Scénario
```json
{ "name": "Soirée Culture G", "description": "Soirée de 1 h 15 en 5 manches, du plus facile au plus piégeux.", "show_menu_on_display": true,
  "vote_settings": { "auto": false, "count": 0, "duration": 30, "live": false, "autoLaunch": false, "autopilot": { "enabled": false, "readySeconds": 60, "questionSeconds": 20, "revealSeconds": 6, "recapSeconds": 12, "decisionSeconds": 20 } },
  "fx_rules": { "enabled": true, "phones": false, "rules": [ { "event": "first-correct", "fx": "confetti", "caption": "🎉 {team} !", "epreuve": null } ] },
  "epreuves": [ { "name": "Géographie", "response_type_override": null, "default_points_override": null, "mode_override": null, "duration_override": null, "pick_count": null, "vote_group": null, "vote_last": false } ] }
```
- `description` (≤ 500 car.) : petit texte pour choisir le scénario dans la liste de l'animateur (durée, ambiance, public, particularité). **Toujours le renseigner.**
- `epreuves[].name` doit correspondre à une épreuve de l'archive (ou déjà présente sur la plateforme) ; l'ordre de la liste = ordre de jeu. Une même épreuve peut apparaître plusieurs fois.
- `mode_override` : sous-ensemble de `mode_settings` qui remplace celui de l'épreuve pour ce scénario seulement (ex. `{"bet": {"enabled": true}}`).
- `duration_override` : durée prévue de l'étape en minutes (1–600) pour ce scénario ; `null` = estimation automatique. `pick_count` : **pioche** — ne jouer que N questions (≥ 1) tirées au hasard à chaque partie (utile pour une grosse banque de questions ; `null` = toutes). Une épreuve de 40 questions avec `pick_count: 8` donne une manche différente à chaque soirée.
- `vote_group` (entier ≥ 1) : les entrées **consécutives** de même numéro sont les options d'une **étape de vote** (les équipes en choisissent une ; la même épreuve peut y figurer plusieurs fois avec des `mode_override` différents). `vote_last: true` sur ces entrées : seules les équipes ayant le moins de points votent. `null` = étape normale.
- `vote_settings` : `stepLaunch` (`"manual"` ou `"auto"` : ouverture des étapes de vote), `lastOnly` (vote libre réservé aux derniers), `auto` (vote automatique après chaque épreuve), `count` (0–8 options, 0 = toutes), `duration` (0–600 s, 0 = clôture manuelle), `live` (votes visibles en direct), `autoLaunch` (lance l'épreuve gagnante), `autopilot` (**scénario autonome sans animateur** : `enabled`, `readySeconds` 0–600 attente max. des équipes avant de démarrer, `questionSeconds` 3–300 temps par question sans minuteur, `revealSeconds` 1–60 pause après la bonne réponse, `recapSeconds` 1–120 bilan entre épreuves, `decisionSeconds` 5–120 annonce joker/pari). En autonome : **uniquement des épreuves QCM**, avec `qcm_correct_index` partout, un `description` par épreuve (affiché aux joueurs comme explications) ; le serveur calcule les points et enchaîne seul.
- `fx_rules` : voir `fx-rules.md`.
- Un scénario de même nom que l'existant est ignoré à l'import par défaut : choisis un nom précis (date, public) pour éviter la collision.

## Effets personnalisés (`fx`, facultatif)
`{ "key": "fx-bravo-1", "name": "Bravo", "media": "medias/bravo.gif", "sound": "medias/applause.mp3", "animation": "confetti", "jingle": null, "duration": 4000, "caption": "Bravo !" }` — `key` : 3–60 caractères `[A-Za-z0-9_-]`, `duration` en **millisecondes**. Utilisable ensuite dans `fx_rules` par sa `key`.

## Import : gestion des noms déjà présents
`POST /api/import?conflict=` (case à cocher dans l'Atelier) : `skip` (défaut) réutilise l'épreuve de même nom et ignore le scénario de même nom ; `copy` crée « Nom (2) » ; **`replace`** (« Mettre à jour ») remplace le contenu de l'épreuve (réglages + toutes les questions) et le déroulé du scénario de même nom, en conservant leurs identifiants.
