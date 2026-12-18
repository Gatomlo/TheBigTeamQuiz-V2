#!/usr/bin/env python3
"""Récupération de médias pour un quiz.
  fetch_media.py commons "<recherche>" [--count 5] [--pick N] [--dir medias] [--name fichier.jpg]   image libre (Wikimedia Commons)
  fetch_media.py url <URL> --dir medias --name fichier.png                                          télécharge + vérifie une image/son/vidéo
  fetch_media.py check-link <url YouTube|Spotify>                                                   vérifie l'existence et affiche titre/auteur (oEmbed)
Les téléchargements sont contrôlés (signature du fichier, taille ≤ 15 Mo) et tracés dans <dir>/credits.md."""
import argparse, json, os, re, sys, urllib.parse, urllib.request, urllib.error

UA = {'User-Agent': 'big-team-quiz-builder/1.0 (quiz generation; contact via repository)'}
MAX = 15 * 1024 * 1024
SIGS = [(b'\x89PNG', '.png'), (b'\xff\xd8\xff', '.jpg'), (b'GIF8', '.gif'), (b'RIFF', None), (b'ID3', '.mp3'), (b'\xff\xfb', '.mp3'), (b'\xff\xf3', '.mp3'),
        (b'OggS', '.ogg'), (b'fLaC', '.flac'), (b'\x1a\x45\xdf\xa3', '.webm')]

def get(url, timeout=30, tries=4):
    """GET avec attente et nouvelles tentatives sur 429/503 (Wikimedia limite les requêtes rapprochées)."""
    import time
    for n in range(tries):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=UA), timeout=timeout) as r:
                data = r.read(MAX + 1)
                if len(data) > MAX: raise ValueError('fichier trop gros (> 15 Mo)')
                return data, r.headers.get('Content-Type', '')
        except urllib.error.HTTPError as e:
            if e.code in (429, 503) and n < tries - 1:
                time.sleep(min(30, int(e.headers.get('Retry-After', '0') or 0) or 3 * (n + 1) ** 2)); continue
            raise

def sniff(b):
    if b[:4] == b'RIFF' and b[8:12] == b'WEBP': return '.webp'
    if b[:4] == b'RIFF' and b[8:12] == b'WAVE': return '.wav'
    if b[4:8] == b'ftyp': return '.mp4'
    for sig, ext in SIGS:
        if b.startswith(sig) and ext: return ext
    return None

def maybe_resize(path, maxw=1600):
    try:
        from PIL import Image
        im = Image.open(path)
        if im.width > maxw and im.format != 'GIF':
            im.thumbnail((maxw, maxw * 4)); im.save(path)
    except Exception: pass

def save(data, d, name, default_ext):
    ext = sniff(data)
    if not ext: raise ValueError('le fichier reçu n\'est ni une image, ni un son, ni une vidéo reconnus (page d\'erreur ?)')
    os.makedirs(d, exist_ok=True)
    base = re.sub(r'[^\w\-]+', '-', os.path.splitext(name or 'media')[0]).strip('-') or 'media'
    path = os.path.join(d, base + ext)
    open(path, 'wb').write(data)
    if ext in ('.png', '.jpg', '.webp'): maybe_resize(path)
    return path

def credit(d, line):
    with open(os.path.join(d, 'credits.md'), 'a', encoding='utf-8') as f: f.write(line + '\n')

def strip_html(s): return re.sub(r'<[^>]+>', '', s or '').strip()

def commons_search(query, count):
    """Recherche avec nouvelles tentatives (l'API renvoie parfois une page vide) puis sans filtre de type."""
    import time
    for attempt, suffix in enumerate((' filetype:bitmap', ' filetype:bitmap', '', '')):
        q = {'action': 'query', 'generator': 'search', 'gsrnamespace': '6', 'gsrsearch': query + suffix, 'gsrlimit': str(max(count, 1)),
             'prop': 'imageinfo', 'iiprop': 'url|extmetadata|size|mime', 'iiurlwidth': '1200', 'format': 'json'}
        data, _ = get('https://commons.wikimedia.org/w/api.php?' + urllib.parse.urlencode(q))
        pages = sorted((json.loads(data).get('query', {}).get('pages', {})).values(), key=lambda p: p.get('index', 0))
        pages = [p for p in pages if str((p.get('imageinfo') or [{}])[0].get('mime', '')).startswith('image/')]
        if pages: return pages
        time.sleep(1 + attempt)
    return []

def cmd_commons(a):
    pages = commons_search(a.query, a.count)
    if not pages: print('Aucun résultat (essaie des mots-clés plus simples ou en anglais).'); sys.exit(2)
    rows = []
    for i, p in enumerate(pages, 1):
        ii = (p.get('imageinfo') or [{}])[0]; md = ii.get('extmetadata', {})
        rows.append({'i': i, 'title': p['title'], 'license': strip_html(md.get('LicenseShortName', {}).get('value')), 'author': strip_html(md.get('Artist', {}).get('value'))[:80],
                     'w': ii.get('width'), 'h': ii.get('height'), 'url': ii.get('thumburl') or ii.get('url'), 'page': ii.get('descriptionurl'), 'mime': ii.get('mime')})
        print(f'{i}. {p["title"]} — {rows[-1]["license"] or "licence ?"} — {rows[-1]["author"] or "auteur ?"} — {ii.get("width")}×{ii.get("height")}')
    if a.pick is None and not a.name: print('\nChoisis avec --pick N --name fichier.png pour télécharger.'); return
    pick = rows[(a.pick or 1) - 1]
    if not pick['license']: print('Licence inconnue : téléchargement refusé.'); sys.exit(3)
    if not str(pick['mime']).startswith('image/'): print('Ce n\'est pas une image bitmap : choisis-en une autre.'); sys.exit(3)
    blob, _ = get(pick['url'])
    path = save(blob, a.dir, a.name or pick['title'].replace('File:', ''), '.jpg')
    credit(a.dir, f'- `{os.path.basename(path)}` — {pick["title"]} — {pick["author"]} — {pick["license"]} — {pick["page"]}')
    print(f'✓ {path} ({pick["license"]}, {pick["author"]})')

def cmd_url(a):
    blob, ctype = get(a.url)
    path = save(blob, a.dir, a.name, '')
    credit(a.dir, f'- `{os.path.basename(path)}` — source : {a.url} — licence à confirmer par l\'utilisateur')
    print(f'✓ {path} ({ctype or "type inconnu"}) — licence non vérifiée : note-la dans le compte rendu.')

def cmd_check(a):
    u = a.url
    if re.search(r'(youtube\.com|youtu\.be)', u): ep = 'https://www.youtube.com/oembed?format=json&url='
    elif 'spotify' in u: ep = 'https://open.spotify.com/oembed?url='
    else: print('Lien non reconnu (YouTube ou Spotify attendu).'); sys.exit(2)
    try:
        data, _ = get(ep + urllib.parse.quote(u, safe=''))
        j = json.loads(data); print(f'✓ Lien valide : « {j.get("title")} » — {j.get("author_name", "?")}')
    except urllib.error.HTTPError as e: print(f'✗ Lien invalide ou privé/supprimé (HTTP {e.code}).'); sys.exit(1)
    except Exception as e: print(f'✗ Vérification impossible : {e}'); sys.exit(1)

def main():
    ap = argparse.ArgumentParser(); sub = ap.add_subparsers(dest='cmd', required=True)
    c = sub.add_parser('commons'); c.add_argument('query'); c.add_argument('--count', type=int, default=5); c.add_argument('--pick', type=int); c.add_argument('--dir', default='medias'); c.add_argument('--name')
    u = sub.add_parser('url'); u.add_argument('url'); u.add_argument('--dir', default='medias'); u.add_argument('--name', required=True)
    k = sub.add_parser('check-link'); k.add_argument('url')
    a = ap.parse_args()
    try: {'commons': cmd_commons, 'url': cmd_url, 'check-link': cmd_check}[a.cmd](a)
    except (urllib.error.URLError, OSError, ValueError) as e: print(f'✗ {e}'); sys.exit(1)

if __name__ == '__main__': main()
