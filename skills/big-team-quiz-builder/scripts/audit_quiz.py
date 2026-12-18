#!/usr/bin/env python3
"""Audite une archive existante (.zip, quiz.json ou dossier) : liste, épreuve par épreuve et question par question,
ce qui manque (réponse, bonne option QCM, anecdote, indice, annonce, médias absents).

Usage : audit_quiz.py <zip|json|dossier> [--extract DOSSIER] [--json SORTIE.json] [--md SORTIE.md]
  --extract : dézippe l'archive dans DOSSIER (nouveau ou vide) pour pouvoir la modifier puis la ré-empaqueter
  --json    : écrit la liste des manques (épreuve, n° de question, champs) pour piloter la complétion
Sortie : 0 toujours (c'est un état des lieux, pas une validation ; la validation est validate_quiz.py)."""
import argparse, json, os, sys, zipfile

def load(src, extract):
    if os.path.isdir(src):
        return json.load(open(os.path.join(src, 'quiz.json'), encoding='utf-8')), src
    if zipfile.is_zipfile(src):
        if not extract: sys.exit('Archive ZIP : indique --extract DOSSIER (dossier neuf) pour la dézipper.')
        if os.path.exists(extract) and os.listdir(extract): sys.exit(f'{extract} n\'est pas vide.')
        os.makedirs(extract, exist_ok=True)
        with zipfile.ZipFile(src) as z:
            for n in z.namelist():  # refuse les chemins qui sortent du dossier
                if n.startswith('/') or '..' in n.split('/'): sys.exit('Chemin suspect dans l\'archive : ' + n)
            z.extractall(extract)
        return json.load(open(os.path.join(extract, 'quiz.json'), encoding='utf-8')), extract
    return json.load(open(src, encoding='utf-8')), os.path.dirname(os.path.abspath(src))

OPTIONAL = ('hint', 'host_note (anecdote)')

def audit(doc, root):
    gaps, stats = [], []
    for e in doc.get('epreuves', []):
        rt, ms = e.get('response_type'), e.get('mode_settings') or {}
        needs_teaser = bool((ms.get('bet') or {}).get('enabled') or (ms.get('joker') or {}).get('enabled'))
        qs = e.get('questions', [])
        c = {'name': e.get('name'), 'type': rt, 'questions': len(qs), 'missing': {}}
        if not (e.get('description') or '').strip(): c['missing']['description (épreuve)'] = 1
        for i, q in enumerate(qs, 1):
            miss = []
            if not (q.get('text') or '').strip(): miss.append('text')
            if rt == 'qcm':
                opts = q.get('qcm_options') or []
                if len(opts) < 2: miss.append('qcm_options')
                ci = q.get('qcm_correct_index')
                if not isinstance(ci, int) or isinstance(ci, bool) or not 0 <= ci < len(opts): miss.append('qcm_correct_index')
            elif not (q.get('host_note') or '').strip():
                miss.append('host_note (réponse attendue)')
            if rt == 'qcm' and not (q.get('host_note') or '').strip(): miss.append('host_note (anecdote)')
            if not (q.get('hint') or '').strip(): miss.append('hint')
            if needs_teaser and not (q.get('teaser') or '').strip(): miss.append('teaser (obligatoire : joker/pari)')
            for ref in list(q.get('images') or []) + [q.get('audio'), q.get('video')]:
                if ref and ref.startswith('medias/') and not os.path.exists(os.path.join(root, ref)): miss.append('fichier absent : ' + ref)
            for m in miss:
                key = m.split(' (')[0].split(' :')[0]
                c['missing'][key] = c['missing'].get(key, 0) + 1
            if miss: gaps.append({'epreuve': e.get('name'), 'question': i, 'text': (q.get('text') or '')[:80], 'missing': miss})
        stats.append(c)
    for s in doc.get('scenarios', []):
        if not (s.get('description') or '').strip(): stats.append({'name': s.get('name'), 'type': 'scénario', 'questions': 0, 'missing': {'description (scénario)': 1}})
    return gaps, stats

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('source'); ap.add_argument('--extract'); ap.add_argument('--json'); ap.add_argument('--md'); ap.add_argument('--questions', help='écrit les énoncés existants par épreuve (pour éviter de les répéter en renouvelant les questions)'); ap.add_argument('--all', action='store_true', help='lister aussi les manques facultatifs (indice, anecdote)')
    a = ap.parse_args()
    doc, root = load(a.source, a.extract)
    gaps, stats = audit(doc, root)
    if not a.all:
        for g in gaps: g['missing'] = [m for m in g['missing'] if m not in OPTIONAL]
        gaps = [g for g in gaps if g['missing']]
    out = [f'# État des lieux : {len(doc.get("epreuves", []))} épreuve(s), {len(doc.get("scenarios", []))} scénario(s)', '']
    out += ['| Épreuve | Type | Questions | Manques (nb de questions concernées) |', '|---|---|---|---|']
    for c in stats:
        out.append(f'| {c["name"]} | {c["type"]} | {c["questions"]} | ' + (', '.join(f'{k} : {v}' for k, v in c['missing'].items()) or '✓ complet') + ' |')
    out += ['', f'**{len(gaps)} question(s) avec un manque obligatoire** (réponse, bonne option, teaser, fichiers). Indice (`hint`) et anecdote sont facultatifs : ils figurent dans le tableau ; `--all` les liste question par question.', '']
    for g in gaps[:200]:
        out.append(f'- {g["epreuve"]} · Q{g["question"]} « {g["text"]} » → ' + ', '.join(g['missing']))
    text = '\n'.join(out)
    print(text)
    if a.questions:
        with open(a.questions, 'w', encoding='utf-8') as f:
            for e in doc.get('epreuves', []):
                f.write(f'## {e.get("name")}\n')
                for i, q in enumerate(e.get('questions', []), 1): f.write(f'{i}. {q.get("text", "")}\n')
                f.write('\n')
    if a.md: open(a.md, 'w', encoding='utf-8').write(text + '\n')
    if a.json: json.dump(gaps, open(a.json, 'w', encoding='utf-8'), ensure_ascii=False, indent=2)
    if a.extract: print(f'\nArchive dézippée dans {root} : modifie {root}/quiz.json puis build_archive.py.')

main()
