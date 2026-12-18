#!/usr/bin/env python3
"""Empaquette <dossier>/quiz.json + les médias référencés (medias/…) dans un ZIP importable par la plateforme.
Valide d'abord (refuse s'il y a des erreurs). Usage : build_archive.py <dossier> -o <fichier.zip>"""
import argparse, json, os, sys, zipfile
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate_quiz import validate

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('folder'); ap.add_argument('-o', '--out', required=True)
    a = ap.parse_args()
    r, used = validate(a.folder)
    for e in r.errors: print('✗ ' + e)
    if r.errors: print('\nArchive non créée : corrige les erreurs ci-dessus.'); sys.exit(1)
    doc = json.load(open(os.path.join(a.folder, 'quiz.json'), encoding='utf-8'))
    import datetime; doc["exported_at"] = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    with zipfile.ZipFile(a.out, 'w', zipfile.ZIP_DEFLATED) as z:
        z.writestr('quiz.json', json.dumps(doc, ensure_ascii=False, indent=2))
        for ref in sorted(used): z.write(os.path.join(a.folder, ref), ref, compress_type=zipfile.ZIP_STORED)
    size = os.path.getsize(a.out)
    print(f'✓ {a.out} : {len(doc.get("epreuves", []))} épreuve(s), {len(doc.get("scenarios", []))} scénario(s), {len(used)} média(s), {size / 1048576:.1f} Mo.')
    for w in r.warnings: print('⚠ ' + w)

if __name__ == '__main__': main()
