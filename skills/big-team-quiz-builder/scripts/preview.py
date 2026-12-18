#!/usr/bin/env python3
"""Aperçu lisible (Markdown) d'un dossier quiz.json : déroulé, modes et règles en clair, questions, réponses, annonces, médias, sources.
Usage : preview.py <dossier> [-o apercu.md]"""
import argparse, json, os, sys
sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))
from validate_quiz import validate

MODE_LABEL = {'classic': 'Classique (points saisis à la main)', 'allfriends': 'Tous copains', 'timecounts': 'Le temps compte',
              'bestwins': 'Que le meilleur gagne', 'ranking': 'Classement', 'suddendeath': 'Mort subite'}
MODE_RULE = {'classic': 'L\'animateur valide et attribue les points.',
             'allfriends': 'Toutes les équipes qui répondent juste gagnent les points de la question.',
             'timecounts': 'Les points dépendent de la vitesse de réponse.',
             'bestwins': 'Seule la première équipe à répondre juste marque ; chaque erreur coûte des points.',
             'ranking': 'Points selon l\'ordre des bonnes réponses (1er, 2e, autres).',
             'suddendeath': 'La première équipe qui prend la main la garde tant qu\'elle répond juste dans les temps.'}
TYPE_LABEL = {'qcm': 'QCM (points automatiques)', 'buzzer': 'Buzzer (l\'animateur valide)', 'direct': 'Réponse directe'}

def rules(ms, pts):
    ms = ms or {}; out = []
    m = ms.get('mode', 'classic'); out.append(f'**{MODE_LABEL.get(m, m)}** — {MODE_RULE.get(m, "")} (base : {pts} pts)')
    if m == 'timecounts': out.append(f'Au bout du temps il reste {ms.get("timeFloorPct", 20)} % des points.')
    if m == 'bestwins': out.append(f'Mauvaise réponse : −{ms.get("penalty", 5)} pts.')
    if m == 'ranking': out.append(f'1er {ms.get("rank1", 10)} · 2e {ms.get("rank2", 6)} · autres {ms.get("rankOthers", 3)}.')
    j = ms.get('joker') or {}
    if j.get('enabled'): out.append(f'🃏 Joker ×{j.get("multiplier", 2)} ({j.get("count", 1)} par {"épreuve" if j.get("scope") == "epreuve" else "scénario"}).')
    if (ms.get('bet') or {}).get('enabled'): out.append('🎲 Pari : chaque équipe mise après l\'annonce (1 point minimum).')
    e = ms.get('elimination') or {}
    if e.get('enabled'): out.append(f'💀 Éliminatoire : {e.get("lives", 1)} vie(s), bonus {e.get("bonus", 20)} pts à la dernière équipe.')
    c = ms.get('chain') or {}
    if c.get('enabled'): out.append(f'🔗 Chaîne : multiplicateur jusqu\'à ×{c.get("cap", 3)}.')
    u = ms.get('catchup') or {}
    if u.get('enabled'): out.append(f'🪂 Rattrapage : jusqu\'à +{u.get("maxBonusPct", 50)} % pour les équipes en retard.')
    if ms.get('hideScores'): out.append('🔒 Scores masqués pendant l\'épreuve.')
    if ms.get('capPerQuestion'): out.append(f'Plafond : {ms["capPerQuestion"]} pts par question.')
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('folder'); ap.add_argument('-o', '--out')
    a = ap.parse_args()
    doc = json.load(open(os.path.join(a.folder, 'quiz.json'), encoding='utf-8'))
    r, used = validate(a.folder)
    L = []
    eps = {e['name']: e for e in doc.get('epreuves', []) if isinstance(e, dict) and e.get('name')}
    for s in doc.get('scenarios', []):
        L += [f'# Scénario : {s["name"]}', '']
        if s.get('description'): L += [f'**{s["description"]}**', '']
        L += ['| # | Épreuve | Type | Mode / enjeux | Questions | Points |', '|---|---|---|---|---|---|']
        total_q = total_pts = 0
        for i, l in enumerate(s.get('epreuves', []), 1):
            e = eps.get(l.get('name'), {})
            rt = l.get('response_type_override') or e.get('response_type', 'buzzer')
            pts = l.get('default_points_override') or e.get('default_points', 10)
            ms = dict(e.get('mode_settings') or {}); ov = l.get('mode_override') or {}
            for k, v in ov.items(): ms[k] = {**(ms.get(k) or {}), **v} if isinstance(v, dict) else v
            nq = len(e.get('questions', [])); total_q += nq; total_pts += nq * pts
            flags = [MODE_LABEL.get(ms.get('mode', 'classic'), '')] + [n for n, key in (('joker', 'joker'), ('pari', 'bet'), ('élimin.', 'elimination'), ('chaîne', 'chain'), ('rattrapage', 'catchup')) if (ms.get(key) or {}).get('enabled')]
            L.append(f'| {i} | {l.get("name")} | {TYPE_LABEL.get(rt, rt)} | {", ".join(f for f in flags if f)} | {nq} | {pts} |')
        L += ['', f'**Total : {total_q} questions** · environ {total_q * 90 // 60} min de jeu pur (≈ 1 min 30 par question), points de base cumulés : {total_pts}.', '']
        fx = s.get('fx_rules') or {}
        if fx.get('enabled'): L += ['**Effets automatiques** : ' + ' · '.join(f'{x["event"]} → {x["fx"]}' for x in fx.get('rules', [])), '']
        vs = s.get('vote_settings') or {}
        if vs.get('auto'): L += [f'**Vote** entre les manches ({vs.get("count") or "toutes"} options, {vs.get("duration", 30)} s).', '']
    for i, (name, e) in enumerate(eps.items(), 1):
        ms = e.get('mode_settings') or {}
        L += [f'## {i}. {name}', f'*{TYPE_LABEL.get(e.get("response_type", "buzzer"))} · {e.get("category") or "sans catégorie"} · minuteur : {str(e.get("timer_seconds")) + " s" if e.get("timer_enabled") else "non"}*', '']
        L += [f'- {x}' for x in rules(ms, e.get('default_points', 10))]
        if e.get('description'): L += [f'**{e["description"]}**', '']
        if e.get('host_note'): L += ['', f'> 🎤 {e["host_note"]}']
        L.append('')
        for j, q in enumerate(e.get('questions', []), 1):
            L.append(f'**Q{j}.** {q.get("text") or "(média seul)"}')
            if q.get('teaser'): L.append(f'  - 📣 Annonce : *{q["teaser"]}*')
            med = [f'🖼 {x}' for x in q.get('images') or []] + ([f'🔊 {q["audio"]}'] if q.get('audio') else []) + ([f'🎬 {q["video"]}'] if q.get('video') else []) + ([f'▶ {q["media_url"]}' + (f' (à {q["media_start"]} s)' if q.get('media_start') else '')] if q.get('media_url') else [])
            if med: L.append('  - Médias : ' + ' · '.join(med))
            opts = q.get('qcm_options')
            if opts:
                ci = q.get('qcm_correct_index')
                L.append('  - ' + ' · '.join(('**✔ ' + o + '**') if k == ci else o for k, o in enumerate(opts)))
            if q.get('host_note'): L.append(f'  - 🎤 {q["host_note"]}')
            L.append('')
    cred = os.path.join(a.folder, 'medias', 'credits.md')
    if os.path.isfile(cred): L += ['## Sources et licences des médias', '', open(cred, encoding='utf-8').read().strip(), '']
    L += ['## Contrôle automatique', f'{len(r.errors)} erreur(s), {len(r.warnings)} avertissement(s), {len(used)} média(s).', '']
    L += [f'- ✗ {x}' for x in r.errors] + [f'- ⚠ {x}' for x in r.warnings]
    text = '\n'.join(L) + '\n'
    if a.out: open(a.out, 'w', encoding='utf-8').write(text); print('✓ ' + a.out)
    else: print(text)

if __name__ == '__main__': main()
