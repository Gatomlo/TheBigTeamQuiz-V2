# Modes de jeu

Réglages dans `mode_settings` (épreuve) et `mode_override` (scénario). Dès qu'un mode ou un modificateur est actif, le **serveur calcule et attribue les points** (QCM : automatiquement dès la réponse ; buzzer : quand l'animateur valide). « Classique » sans modificateur = l'animateur saisit les points à la main.

## Mode de score (un seul) — `mode`
| Valeur | Principe | Types compatibles |
|---|---|---|
| `classic` | points fixes (`default_points`) | tous |
| `allfriends` | « tous copains » : **toutes les équipes qui répondent juste** gagnent les points de la question (pas de course, ambiance détendue) | qcm, direct |
| `timecounts` | « le temps compte » : les points dépendent de la vitesse, tout le monde peut en gagner (`timeFloorPct` % restant à la fin, `timeWindow` s sans minuteur) | tous |
| `bestwins` | « que le meilleur gagne » : seule la **première** équipe à répondre juste marque ; chaque mauvaise réponse fait perdre `penalty` points | tous |
| `ranking` | classement : 1er `rank1`, 2e `rank2`, suivants `rankOthers` | qcm, direct |
| `suddendeath` | mort subite : la première équipe qui prend la main la garde tant qu'elle répond juste et dans les temps | buzzer |

Un mode incompatible avec le type de réponse est ramené à `classic` : le validateur le signale.

## Modalités de réponse (`response_type`) et ce qu'elles impliquent
| Type | Comment on répond | Points | À écrire dans le contenu |
|---|---|---|---|
| `qcm` | 4 choix sur le téléphone | **automatiques** dès la réponse | `qcm_options` + `qcm_correct_index` |
| `direct` (question ouverte) | l'équipe répond librement (ardoise, téléphone) ; l'animateur valide | validation animateur (ou calcul auto selon le mode) | la réponse attendue **et les variantes acceptées** dans `host_note` |
| `buzzer` | la 1re équipe qui appuie répond | validation animateur (juste/faux) | la réponse dans `host_note` ; pas de `qcm_options` |

Un scénario peut mêler les modalités **d'une manche à l'autre** (une épreuve = un type). Pour changer de modalité au milieu d'une manche, il faut deux épreuves ; `response_type_override` d'une étape de scénario permet aussi de rejouer une épreuve dans un autre type.

## Modificateurs (cumulables)
- `joker` : `{enabled, multiplier (1–10, déf. 2), count (1–20, déf. 1), scope: "scenario"|"epreuve"}` — l'équipe peut doubler (ou plus) une question. **Nécessite `teaser`** sur chaque question.
- `bet` (pari) : `{enabled}` — chaque équipe mise après l'annonce ; minimum 1 point ; si juste, l’équipe gagne **uniquement sa mise** (pas les points de la question en plus, ni le joker) ; si faux, elle la perd ; **sans mise, aucun point même si juste**. **Nécessite `teaser`.**
- `elimination` : `{enabled, lives (1–10), bonus}` — vies ; la dernière équipe en jeu gagne `bonus`.
- `chain` : `{enabled, cap (2–10)}` — bonnes réponses consécutives = multiplicateur croissant jusqu'à `cap`.
- `catchup` (rattrapage) : `{enabled, maxBonusPct (0–300), onlyLast, visible}` — bonus pour les équipes en retard.

## Options générales
`decisionSeconds` (joker/pari, 0–300, déf. 20 ; 0 = l'animateur révèle à la main), `revealWhenAllDecided` (révélation auto 2 s après unanimité, déf. true), `capPerQuestion`, `capPerEpreuve` (0 = aucun), `hideScores` (scores masqués pendant l'épreuve : bon pour le suspense d'une finale).

## Règles d'association conseillées
- Joker ou pari **exigent** une annonce : ne les active que si tu écris les `teaser`.
- `hideScores` + gros enjeux (pari, joker ×3) = finale ; ne le mets pas dès la première manche.
- Évite d'empiler plus de **deux** modificateurs dans une même manche : les règles deviennent illisibles pour les joueurs (l'animateur doit pouvoir les expliquer en 20 secondes).
- `elimination` demande assez de questions (≥ 8) pour que l'élimination ait du sens ; `suddendeath` convient à une manche courte et nerveuse.
- `allfriends` fait un bon **échauffement** ou une manche conviviale ; `ranking` récompense l'ordre d'arrivée en QCM ; `bestwins` crée de la tension (pénalités).
- Points : `default_points` entre 5 et 20 ; une manche à enjeux (pari/joker) peut monter à 20–30 de base.

## Exemples de combinaisons
- Échauffement / convivial : `{"mode":"allfriends"}`, QCM, 10 pts (+ `catchup` pour aider les équipes en retard).
- Rapidité : `{"mode":"timecounts","timeFloorPct":20,"timeWindow":20}`.
- Prises de risque : `{"mode":"classic","bet":{"enabled":true},"decisionSeconds":15}` (+ `teaser` partout).
- Survie : `{"mode":"classic","elimination":{"enabled":true,"lives":2,"bonus":30}}`.
- Finale : `{"mode":"allfriends","joker":{"enabled":true,"multiplier":2,"count":1,"scope":"epreuve"},"bet":{"enabled":true},"hideScores":true,"capPerQuestion":60}` (modèle « Finale » de la plateforme).
- Duel : `{"mode":"bestwins","penalty":5}` en buzzer.
- Modèles de la plateforme (pour s'en inspirer) : Quiz musical (`timecounts`, plancher 30 %), Culture G (`allfriends` + `chain` cap 3), Survivor (`allfriends` + `elimination` 2 vies, bonus 20), Convivial (`allfriends` + `catchup` 50 %, non visible).
