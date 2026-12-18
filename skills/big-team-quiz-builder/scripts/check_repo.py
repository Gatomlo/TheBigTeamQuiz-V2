#!/usr/bin/env python3
"""Vérifie que les références du skill correspondent au dépôt GitHub (branche main).

Compare les empreintes SHA-256 des fichiers qui définissent le format (transfer.js, gamemodes.js, fx.js) à celles
enregistrées dans references/fingerprints.json, et affiche un diff lisible contre la copie de référence
(references/snapshot/). Accès au dépôt : `gh api` si disponible, sinon GITHUB_TOKEN / GH_TOKEN, sinon accès public.

Codes de sortie : 0 à jour · 10 différences · 20 dépôt injoignable.
Option --update : après relecture des différences, réécrit la copie de référence et les empreintes."""
import argparse, base64, datetime, difflib, hashlib, json, os, shutil, subprocess, sys, urllib.request, urllib.error

HERE = os.path.dirname(os.path.abspath(__file__))
REF = os.path.join(HERE, '..', 'references')
FP = os.path.join(REF, 'fingerprints.json')
SNAP = os.path.join(REF, 'snapshot')
FILES = ['server/transfer.js', 'server/gamemodes.js', 'server/fx.js']
DEFAULT_REPO = 'Gatomlo/TheBigTeamQuiz-V2'

def sha(b): return hashlib.sha256(b).hexdigest()

def fetch(repo, path, ref):
    """Contenu binaire du fichier, ou None si injoignable."""
    if shutil.which('gh'):
        try:
            out = subprocess.run(['gh', 'api', f'repos/{repo}/contents/{path}?ref={ref}', '-H', 'Accept: application/vnd.github.raw'],
                                 capture_output=True, timeout=40)
            if out.returncode == 0 and out.stdout: return out.stdout
        except Exception: pass
    tok = os.environ.get('GITHUB_TOKEN') or os.environ.get('GH_TOKEN')
    hdr = {'User-Agent': 'big-team-quiz-builder', 'Accept': 'application/vnd.github.raw'}
    if tok: hdr['Authorization'] = 'Bearer ' + tok
    for url in (f'https://api.github.com/repos/{repo}/contents/{path}?ref={ref}', f'https://raw.githubusercontent.com/{repo}/{ref}/{path}'):
        try:
            with urllib.request.urlopen(urllib.request.Request(url, headers=hdr), timeout=30) as r: return r.read()
        except (urllib.error.URLError, OSError): continue
    return None

def head_commit(repo, ref):
    if shutil.which('gh'):
        try:
            out = subprocess.run(['gh', 'api', f'repos/{repo}/commits/{ref}', '--jq', '.sha'], capture_output=True, text=True, timeout=30)
            if out.returncode == 0: return out.stdout.strip()
        except Exception: pass
    return None

def main():
    ap = argparse.ArgumentParser(description=__doc__, formatter_class=argparse.RawDescriptionHelpFormatter)
    ap.add_argument('--repo', default=DEFAULT_REPO); ap.add_argument('--ref', default='main')
    ap.add_argument('--update', action='store_true', help='mettre à jour la copie de référence et les empreintes')
    ap.add_argument('--max-diff', type=int, default=160, help='lignes de diff affichées par fichier')
    a = ap.parse_args()
    try: known = json.load(open(FP, encoding='utf-8'))
    except Exception: known = {'files': {}}
    remote, unreachable = {}, []
    for f in FILES:
        b = fetch(a.repo, f, a.ref)
        if b is None: unreachable.append(f)
        else: remote[f] = b
    if unreachable:
        print(f"⚠ Dépôt injoignable pour : {', '.join(unreachable)}.")
        print(f"  Références embarquées datées du {known.get('checked_at', '?')} (commit {str(known.get('commit', '?'))[:7]}). Continue avec elles et préviens l'utilisateur.")
        sys.exit(20)
    changed = []
    for f in FILES:
        if known.get('files', {}).get(f) != sha(remote[f]): changed.append(f)
    if not changed:
        print(f"✓ À jour avec {a.repo}@{a.ref} (références du {known.get('checked_at', '?')}).")
        if not a.update: return
    for f in changed:
        name = os.path.basename(f)
        try: old = open(os.path.join(SNAP, name), encoding='utf-8').read().splitlines()
        except Exception: old = []
        new = remote[f].decode('utf-8', 'replace').splitlines()
        diff = list(difflib.unified_diff(old, new, f'référence/{name}', f'{a.ref}/{name}', lineterm='', n=2))
        print(f'\n=== {f} : {len(diff)} lignes de diff ===')
        print('\n'.join(diff[:a.max_diff]))
        if len(diff) > a.max_diff: print(f'… ({len(diff) - a.max_diff} lignes de plus ; relis le fichier complet dans le dépôt)')
    if a.update:
        os.makedirs(SNAP, exist_ok=True)
        for f in FILES: open(os.path.join(SNAP, os.path.basename(f)), 'wb').write(remote[f])
        json.dump({'repo': a.repo, 'ref': a.ref, 'commit': head_commit(a.repo, a.ref),
                   'checked_at': datetime.date.today().isoformat(), 'files': {f: sha(remote[f]) for f in FILES}},
                  open(FP, 'w', encoding='utf-8'), indent=2)
        print('\n✓ Références et empreintes mises à jour.')
        return
    if changed:
        print('\n→ Le format a évolué depuis les références du skill. Lis le diff, adapte ta façon de générer (champs, modes, effets), '
              'corrige validate_quiz.py si une règle est devenue fausse, puis relance avec --update.')
        sys.exit(10)

if __name__ == '__main__': main()
