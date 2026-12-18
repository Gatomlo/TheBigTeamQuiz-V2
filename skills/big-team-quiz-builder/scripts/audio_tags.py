#!/usr/bin/env python3
"""Lit les étiquettes ID3 (titre, artiste, année) des mp3 d'un dossier de travail et propose la réponse des questions audio
qui n'en ont pas (host_note vide). Ne remplit que si `title` ET `artist` existent : c'est une donnée du fichier, pas une devinette.

Usage : audio_tags.py <dossier> [--apply] [--format "{artist} – {title} ({year})"]
Sans --apply : affiche seulement le tableau proposé. Avec --apply : écrit les host_note vides dans quiz.json (rien d'autre n'est modifié).
Nécessite ffprobe (ffmpeg)."""
import argparse, json, os, re, subprocess, sys
PLACEHOLDER = re.compile(r'^\s*(r[ée]ponse|answer)\s*\d*\s*$', re.I)  # « Réponse 3 » : gabarit non rempli, traité comme vide

def tags(path):
    try:
        out = subprocess.run(['ffprobe', '-v', 'quiet', '-print_format', 'json', '-show_entries', 'format_tags=title,artist,date', path],
                             capture_output=True, text=True, timeout=30).stdout
        return json.loads(out or '{}').get('format', {}).get('tags', {}) or {}
    except Exception:
        return {}

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('folder'); ap.add_argument('--apply', action='store_true')
    ap.add_argument('--format', default='{artist} – {title} ({year})')
    a = ap.parse_args()
    p = os.path.join(a.folder, 'quiz.json'); doc = json.load(open(p, encoding='utf-8'))
    filled = skipped = 0
    for e in doc.get('epreuves', []):
        for i, q in enumerate(e.get('questions', []), 1):
            ref = q.get('audio')
            if not ref or ((q.get('host_note') or '').strip() and not PLACEHOLDER.match(q.get('host_note'))): continue
            t = {k.lower(): v for k, v in tags(os.path.join(a.folder, ref)).items()}
            if not t.get('title') or not t.get('artist'): skipped += 1; print(f'  ? {e["name"]} Q{i} ({ref}) : pas d\'étiquettes titre/artiste'); continue
            year = (t.get('date') or '')[:4]
            ans = a.format.format(artist=t['artist'], title=t['title'], year=year).replace(' ()', '').strip()
            print(f'  ✓ {e["name"]} Q{i} : {ans}')
            if a.apply: q['host_note'] = ans
            filled += 1
    print(f'{filled} réponse(s) lue(s) dans les étiquettes, {skipped} sans étiquettes exploitables.')
    if a.apply and filled: json.dump(doc, open(p, 'w', encoding='utf-8'), ensure_ascii=False, indent=2); print('quiz.json mis à jour.')

main()
