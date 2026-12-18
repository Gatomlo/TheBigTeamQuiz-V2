#!/usr/bin/env python3
"""Compare deux quiz.json (avant / après modification) pour vérifier qu'on n'a rien perdu : le remplacement à l'import est
complet, donc une question disparue ou un nom changé serait définitif.

Usage : diff_quiz.py <avant : zip|json|dossier> <après : zip|json|dossier>"""
import json, os, sys, zipfile

def load(p):
    if os.path.isdir(p): p = os.path.join(p, 'quiz.json')
    if zipfile.is_zipfile(p): return json.loads(zipfile.ZipFile(p).read('quiz.json'))
    return json.load(open(p, encoding='utf-8'))

a, b = load(sys.argv[1]), load(sys.argv[2])
bad = 0
def say(s): print(s)
ea = {e['name']: e for e in a.get('epreuves', [])}; eb = {e['name']: e for e in b.get('epreuves', [])}
for n in ea:
    if n not in eb: say(f'⚠ épreuve SUPPRIMÉE ou renommée : {n}'); bad += 1
for n in eb:
    if n not in ea: say(f'+ épreuve ajoutée : {n}')
for n in ea.keys() & eb.keys():
    qa, qb = ea[n].get('questions', []), eb[n].get('questions', [])
    if len(qb) < len(qa): say(f'⚠ {n} : {len(qa)} → {len(qb)} questions (perte)'); bad += 1
    elif len(qb) > len(qa): say(f'+ {n} : {len(qb) - len(qa)} question(s) ajoutée(s)')
    filled, changed = {}, {}
    for i, (x, y) in enumerate(zip(qa, qb), 1):
        if (x.get('text') or '') != (y.get('text') or ''): say(f'⚠ {n} Q{i} : énoncé modifié'); bad += 1
        for k in set(x) | set(y):
            if k == 'text': continue
            if x.get(k) == y.get(k): continue
            if x.get(k) in (None, '', [], 0) : filled[k] = filled.get(k, 0) + 1
            else: changed[k] = changed.get(k, 0) + 1
    if filled: say(f'✚ {n} : champs complétés → ' + ', '.join(f'{k} ×{v}' for k, v in filled.items()))
    if changed: say(f'✎ {n} : champs MODIFIÉS (déjà renseignés) → ' + ', '.join(f'{k} ×{v}' for k, v in changed.items()))
    for k in ('response_type', 'default_points', 'timer_seconds', 'mode_settings'):
        if ea[n].get(k) != eb[n].get(k): say(f'✎ {n} : réglage « {k} » changé'); 
sa = {s['name']: s for s in a.get('scenarios', [])}; sb = {s['name']: s for s in b.get('scenarios', [])}
for n in sa:
    if n not in sb: say(f'⚠ scénario SUPPRIMÉ ou renommé : {n}'); bad += 1
    elif [x['name'] for x in sa[n]['epreuves']] != [x['name'] for x in sb[n]['epreuves']]: say(f'✎ scénario {n} : déroulé modifié')
say('✓ rien de perdu' if not bad else f'{bad} point(s) d\'attention')
