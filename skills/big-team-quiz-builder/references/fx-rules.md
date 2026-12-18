# Effets d'écran et règles automatiques

Dans `scenarios[].fx_rules` : `{ "enabled": true, "phones": false, "rules": [ {event, fx, caption, epreuve} ] }` (≤ 40 règles). `phones: true` envoie aussi l'effet sur les téléphones. `epreuve: null` = toutes les épreuves, sinon l'**id numérique** d'épreuve (inconnu avant l'import : laisse `null`).

## Événements (`event`)
`epreuve-start`, `question-reveal` (après annonce), `first-correct`, `correct`, `wrong`, `bet-won`, `bet-lost`, `joker-played`, `life-lost`, `team-eliminated`, `last-standing`, `leader-change`, `epreuve-end`, `game-end`.

## Effets intégrés (`fx`)
`confetti`, `fireworks`, `stars`, `flash`, `shake`, `rain`, `jingle-win`, `jingle-fanfare`, `jingle-lose`, `jingle-drumroll`, `jingle-reveal`. Les identifiants personnalisés viennent de `fx[].key` du même fichier. Un effet supprimé ou inconnu ne joue rien (sans erreur).

## Légende
`caption` (≤ 80 car.) accepte `{team}` = équipe concernée. Court, lisible de loin, avec un emoji au plus.

## Règles conseillées (identiques au bouton « Règles conseillées » de l'Atelier)
| Événement | Effet | Légende |
|---|---|---|
| epreuve-start | jingle-drumroll | |
| question-reveal | jingle-reveal | |
| first-correct | confetti | 🎉 {team} ! |
| bet-won | stars | 🎲 {team} gagne son pari ! |
| bet-lost | rain | |
| team-eliminated | shake | 💀 {team} est éliminée |
| last-standing | fireworks | 🏆 {team} survit ! |
| leader-change | flash | 👑 {team} prend la tête |
| epreuve-end | jingle-fanfare | |
| game-end | fireworks | |

Ne pas surcharger : sans anti-rafale chez l'animateur, trop d'effets fatiguent. Propose un sous-ensemble adapté à ce que le commanditaire a choisi (ex. pas de `bet-*` sans pari). Si on te demande des effets automatiques, active `enabled: true`.
