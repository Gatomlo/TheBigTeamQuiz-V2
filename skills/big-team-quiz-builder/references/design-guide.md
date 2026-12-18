# Concevoir des manches qui fonctionnent

Leçons tirées de scénarios réellement joués. Elles servent de défaut ; l'interview du commanditaire a toujours priorité.

## Structure d'une soirée
- **Durée** : compte 10–15 min par manche de 10 questions (lecture, réponses, scores, anecdote). 5 manches ≈ 1 h 15 avec transitions. Ne dépasse pas la durée annoncée.
- **Courbe** : échauffement convivial → manches de plus en plus nerveuses → **finale à gros enjeux** (joker/pari/scores masqués). Une pause ou un vote entre deux manches casse la monotonie sur les longues soirées.
- **Variété** : change de mode, de rythme et de support (texte, image, son, vidéo) d'une manche à l'autre. Une manche musique/blind test et une manche visuelle (drapeaux, logos, photos) sont des classiques.
- **Équité** : évite les questions réservées à un seul profil (jargon, âge, pays) sauf si c'est le thème choisi. Mélange facile / moyen / difficile dans chaque manche (ex. 4-4-2).

## Régler le ton (deux curseurs, à demander en interview)
Propose chaque curseur sur 3 à 5 crans, globalement ou **par manche** (ex. échauffement connu/fun → finale originale/sérieuse).

| Curseur | Pôle A | Pôle B | Ce que ça change |
|---|---|---|---|
| **Sérieux ↔ Fun** | Sérieux : faits sourcés, dates, mécanismes, chiffres ; formulation neutre | Fun : anecdotes, paradoxes, culture pop, jeux de mots, énoncés décalés, distracteurs drôles (mais plausibles) | formulation de l'énoncé, choix des faits, ton des `host_note` et des `teaser` |
| **Connu ↔ Original** | Connu : incontournables, ce que presque tout le monde a vu/entendu/appris ; réponses reconnaissables | Original : découvertes, pépites, angles inattendus, liens surprenants, « le saviez-vous » | notoriété des sujets, difficulté perçue, intérêt de la révélation |

Règles de dosage :
- Le curseur **connu** rend une question facile à répondre, **original** la rend riche à découvrir : ne confonds pas avec la difficulté. Une question originale peut rester faisable si les options guident (QCM) ; une question connue peut être difficile par sa précision.
- **Fun + connu** = échauffement idéal ; **sérieux + original** = bon pour une finale ou un public curieux ; **fun + original** fait les meilleures anecdotes mais exige des faits vérifiés (les « faits insolites » circulent souvent faux) ; **sérieux + connu** = quiz scolaire, rassurant mais plus plat.
- Vérifie la réalité des faits « insolites » : une anecdote fun non sourcée est la première cause d'erreur dans un quiz.
- Reporte le réglage retenu (par manche) dans `host_note` de l'épreuve ou dans l'aperçu, pour que l'animateur sache quel ton adopter à voix haute.

## Qualité des questions
- Une seule bonne réponse, vérifiable, sans ambiguïté ni « ça dépend ». Pas de piège de formulation gratuit.
- Reformule pour qu'on puisse répondre en moins de 15 secondes de lecture ; énoncé ≤ 2 lignes à l'écran.
- QCM : 4 options de même nature et de longueur comparable, aucune « évidente » ; la bonne réponse **n'est pas toujours à la même place** (répartis 0,1,2,3).
- Faits datables : écris l'année dans la question (« en 2024 ») ou choisis des faits stables. Pas de classement ou de record « actuel » sans date.
- Ancrage local : si le public est belge/francophone, privilégie des références proches (artistes, lieux, actualité, expressions) sans exclure le reste.
- Sujets sensibles : respecte les thèmes à éviter déclarés par le commanditaire ; par défaut, pas de politique partisane, religion, deuil récent, ni moqueries.

## Selon la modalité
- **QCM** : distracteurs plausibles, ordre varié ; idéal pour les questions de culture, les médias et les modes automatiques.
- **Question ouverte** : une seule réponse courte, sans ambiguïté d'orthographe ; liste les **variantes acceptées** (« Léonard de Vinci / Vinci / De Vinci ») et la tolérance (« à une erreur d'orthographe près ») dans `host_note`. Évite les réponses à rallonge.
- **Buzzer** : question qui se comprend dès les premiers mots et dont la réponse est brève et incontestable ; prévois des questions « à tiroirs » (indices qui se précisent) en `text` + `hint`. Le buzzer favorise la rapidité : à doser avec les autres manches pour garder l'équité.
- **Mélange** : alterne les modalités d'une manche à l'autre (QCM posé, buzzer nerveux, question ouverte réfléchie) plutôt que de les mélanger dans une manche.

## Annonces (`teaser`) — joker et pari
L'équipe décide **sans voir** la question : l'annonce doit donc donner juste assez d'information pour miser, jamais la réponse.
- Bon : « Géographie : drapeau », « Cinéma : réplique culte », « Sciences : le corps humain », « Musique : années 90 ».
- Mauvais : « Culture générale », « Question 4 », ou une annonce qui contient la réponse.
- Une annonce par question, même catégorie répétée si c'est le thème de la manche : varie les sous-catégories.

## Enjeux
Fais varier les enjeux d'une manche à l'autre (points de base, modes, modificateurs) au lieu de tout régler pareil. Règle d'or : les joueurs doivent comprendre les règles de la manche en 20 secondes. Résume-les dans `host_note` de l'épreuve (consigne à lire par l'animateur) en 1–2 phrases.

## Notes de l'animateur
`host_note` de chaque question : la réponse (indispensable en buzzer/direct), puis une anecdote ou une explication d'une phrase. Elle nourrit l'animation entre deux questions.

## Médias
- Une question avec média doit rester lisible sans lui si le média échoue (le texte pose la question).
- Image : un seul sujet net, ≥ 800 px de large, pas de texte révélateur, pas de filigrane. Drapeaux, cartes, logos, œuvres, monuments, portraits d'époque fonctionnent bien.
- Son/vidéo : extraits courts (5–20 s) ; pour YouTube/Spotify, indique `media_start` pour tomber sur le bon passage et vérifie que le titre ne s'affiche pas à l'écran si la question demande de le deviner.
- Équilibre : 2–4 questions avec média par manche suffisent à varier ; au-delà, le chargement et l'attente pèsent.

## Nommage
Nom d'épreuve parlant et **unique** (« Géographie – Drapeaux du monde »). Nom de scénario avec le contexte (« Soirée Phoenix – 5 manches »). Rappelle qu'une épreuve homonyme déjà présente est réutilisée et non remplacée.


## Doser par manche
Le ton et les médias se règlent **manche par manche** : global = défaut, la fiche de la manche l'emporte. Contrastes qui marchent : une manche sérieuse/connue (échauffement ou finale d'enjeu) entre deux manches fun/originales ; un blind test purement audio ; une manche « cocasse » à scores en jeu faible (tous copains) pour détendre. Évite deux manches de même registre à la suite.
