# Trouver et vérifier des médias

Principe : **chercher en ligne des ressources qu'on a le droit d'utiliser, les télécharger, les vérifier, garder la trace de la licence**. Un média non vérifié ne part pas dans l'archive.

## Images
1. **Wikimedia Commons** (licences libres, API publique) : `python3 scripts/fetch_media.py commons "drapeau italie" --count 5 --dir <dossier>/medias`. Le script affiche titre, licence, auteur, dimensions et télécharge la vignette 1200 px du meilleur résultat (ou `--pick N`). Il écrit `credits.md` (auteur, licence, URL source).
   - Préfère CC0 / domaine public / CC BY / CC BY-SA ; la mention d'auteur (CC BY*) va dans l'aperçu et le `credits.md`.
   - Vérifie à l'œil (ou en décrivant l'image) qu'elle montre bien le sujet et **ne contient pas la réponse** (légende, nom du pays, filigrane).
2. **URL précise** fournie ou trouvée : `fetch_media.py url <URL> --dir … --name drapeau-1.png` (contrôle du type réel par signature de fichier, taille maximale 15 Mo, extension corrigée).
3. Autres sources libres : Openverse (agrégateur CC), Pixabay/Unsplash/Pexels (licences propres, vérifie qu'elles autorisent l'usage ; pas d'API sans clé : lien manuel). Si tu ne peux pas télécharger toi-même (réseau bloqué), donne la liste des liens à l'utilisateur et laisse la question sans image.

Wikimedia limite les requêtes rapprochées (erreur 429, ou résultats vides par intermittence) : espace les recherches de quelques secondes, regroupe-les, et réessaie après une minute avant de conclure qu'il n'y a rien.

Taille : redimensionne au-delà de 1600 px (le script le fait si Pillow est installé). Formats : PNG/JPG/WebP ; GIF pour une animation. Nomme les fichiers simplement (`drapeau-1.png`) : ils servent de références dans le JSON.

## Musique et vidéos : liens YouTube / Spotify
- Utilise `media_url` (lien d'un **morceau** ou d'une vidéo, pas d'une playlist/album) et `media_start` en secondes pour YouTube.
- Vérifie chaque lien : `fetch_media.py check-link <url>` interroge l'oEmbed public (YouTube/Spotify) et affiche le titre et l'auteur. Compare au morceau voulu. Un lien privé, supprimé ou bloqué ne renvoie rien : remplace-le.
- Ne devine **jamais** un identifiant de vidéo : il doit venir d'une recherche ou d'un lien fourni. En l'absence d'accès à la recherche, demande les liens à l'utilisateur ou propose une question sans média.
- Limites à annoncer : lecture intégrée côté écran principal ; Spotify sans compte Premium connecté = extraits de 30 s ; un clip peut devenir indisponible (vérifie la veille de l'événement).
- Pour un blind test : le titre ne doit pas apparaître à l'écran. La plateforme joue le son depuis un lecteur caché, mais indique-le dans l'aperçu si le clip a une pochette/titre visibles.

## Sons et vidéos en fichiers
Uniquement libres de droits (Freesound CC0, Wikimedia Commons audio/vidéo) ou fournis par l'utilisateur. Ne génère pas de « reprise » de morceaux protégés. Pour des questions sonores simples (bruitages, notes, bips), un fichier synthétisé peut convenir. Extensions et tailles : voir `format.md` ; garde les fichiers légers (extrait ≤ 20 s, vidéo ≤ 10 Mo).

## Traçabilité
Tout média téléchargé est listé dans `credits.md` avec source, auteur, licence. `preview.py` reprend cette liste. Si une licence exige une attribution, signale-la à l'utilisateur dans la livraison.

## YouTube/Spotify : son seul par défaut, vidéo avec `media_show`
Par défaut le lecteur intégré est caché : un `media_url` ne produit que du **son** (idéal pour un blind test). Avec `"media_show": true` (YouTube uniquement), la vidéo s'affiche sur l'écran : pour un extrait de film ou un clip à regarder. Les chaînes qui interdisent l'intégration (souvent Disney, erreur 403 au `check-link`) ne fonctionnent pas. En scénario autonome, une vidéo/un son qui ne démarre pas fait zapper la question (repli automatique) : prévois assez de questions et vise environ 30 % de questions à média si on te le demande.
