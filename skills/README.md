# Skills Claude

## big-team-quiz-builder
Génère, complète ou renouvelle des épreuves et scénarios (archive ZIP importable : Atelier → Importer) à partir d'une interview.

Installation : copier le dossier `big-team-quiz-builder/` dans `~/.claude/skills/` (ou téléverser `big-team-quiz-builder.skill` dans l'interface Claude). `scripts/check_repo.py` compare les fichiers de la plateforme (`server/transfer.js`, `gamemodes.js`, `fx.js`) au dépôt GitHub pour savoir si le skill est à jour ; après une évolution du format d'archive ou des modes, relancer `python3 scripts/check_repo.py --update` et mettre à jour `references/`.
