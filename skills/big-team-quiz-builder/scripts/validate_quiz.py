#!/usr/bin/env python3
"""Valide un dossier de travail (quiz.json + medias/) avant empaquetage. Reproduit les règles de l'import de la plateforme
(server/transfer.js, gamemodes.js, fx.js) : une valeur hors plage serait corrigée EN SILENCE à l'import, donc on la signale.

Usage : validate_quiz.py <dossier | quiz.json> [--strict]      Sortie : 0 = pas d'erreur · 1 = erreurs (--strict : avertissements aussi)"""
import json, os, re, sys, argparse

TYPES = ['buzzer', 'qcm', 'direct']
MODES = ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking', 'suddendeath']
MODES_BY_TYPE = {'buzzer': ['classic', 'timecounts', 'bestwins', 'suddendeath'],
                 'qcm': ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking'],
                 'direct': ['classic', 'allfriends', 'timecounts', 'bestwins', 'ranking']}
EXT = {'.jpg', '.jpeg', '.png', '.gif', '.webp', '.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac', '.mp4', '.webm', '.mov', '.m4v'}
EVENTS = ['epreuve-start', 'question-reveal', 'first-correct', 'correct', 'wrong', 'bet-won', 'bet-lost', 'joker-played', 'life-lost',
          'team-eliminated', 'last-standing', 'leader-change', 'epreuve-end', 'game-end']
BUILTIN_FX = ['confetti', 'fireworks', 'stars', 'flash', 'shake', 'rain', 'jingle-win', 'jingle-fanfare', 'jingle-lose', 'jingle-drumroll', 'jingle-reveal']
ANIMATIONS = ['confetti', 'fireworks', 'stars', 'flash', 'shake', 'rain']
JINGLES = ['win', 'fanfare', 'lose', 'drumroll', 'reveal']
RANGES = {  # clé : (min, max) pour mode_settings
    'timeFloorPct': (0, 100), 'timeWindow': (5, 600), 'penalty': (0, 1000), 'decisionSeconds': (0, 300), 'capPerQuestion': (0, 10000),
    'capPerEpreuve': (0, 100000), 'rank1': (0, 1000), 'rank2': (0, 1000), 'rankOthers': (0, 1000)}
GROUP_RANGES = {'joker': {'multiplier': (1, 10), 'count': (1, 20)}, 'elimination': {'lives': (1, 10), 'bonus': (0, 1000)},
                'chain': {'cap': (2, 10)}, 'catchup': {'maxBonusPct': (0, 300)}}
GROUP_KEYS = {'joker': {'enabled', 'multiplier', 'count', 'scope'}, 'bet': {'enabled'}, 'elimination': {'enabled', 'lives', 'bonus'},
              'chain': {'enabled', 'cap'}, 'catchup': {'enabled', 'maxBonusPct', 'onlyLast', 'visible'}}
TOP_KEYS = {'mode', 'revealWhenAllDecided', 'hideScores'} | set(RANGES) | set(GROUP_KEYS)
MEDIA_URL = re.compile(r'^https?://((www|m|music)\.)?(youtube\.com|youtu\.be|youtube-nocookie\.com|open\.spotify\.com|spotify\.link)/', re.I)

class Report:
    def __init__(s): s.errors, s.warnings = [], []
    def err(s, where, msg): s.errors.append(f'{where} : {msg}')
    def warn(s, where, msg): s.warnings.append(f'{where} : {msg}')

def isint(v): return isinstance(v, int) and not isinstance(v, bool)

def check_mode(r, where, ms, rtype, partial):
    """partial=True pour un mode_override (clés facultatives, pas de type de réponse fiable)."""
    if ms is None: return
    if not isinstance(ms, dict): r.err(where, 'doit être un objet'); return
    for k in ms:
        if k not in TOP_KEYS: r.warn(where, f'clé inconnue « {k} » (ignorée par la plateforme)')
    mode = ms.get('mode')
    if mode is not None and mode not in MODES: r.err(where, f'mode « {mode} » inconnu ({", ".join(MODES)})')
    elif mode and rtype in MODES_BY_TYPE and mode not in MODES_BY_TYPE[rtype]:
        r.warn(where, f'le mode « {mode} » n\'existe pas pour le type « {rtype} » : il sera ramené à « classic »')
    for k, (lo, hi) in RANGES.items():
        if k in ms and (not isint(ms[k]) or not lo <= ms[k] <= hi): r.warn(where, f'{k}={ms[k]!r} hors plage {lo}–{hi} (sera corrigé)')
    for g, keys in GROUP_KEYS.items():
        if g not in ms: continue
        if not isinstance(ms[g], dict): r.err(where, f'« {g} » doit être un objet'); continue
        for k in ms[g]:
            if k not in keys: r.warn(where, f'{g}.{k} inconnu (ignoré)')
        for k, (lo, hi) in GROUP_RANGES.get(g, {}).items():
            if k in ms[g] and (not isinstance(ms[g][k], (int, float)) or not lo <= ms[g][k] <= hi): r.warn(where, f'{g}.{k}={ms[g][k]!r} hors plage {lo}–{hi}')
        if g == 'joker' and ms[g].get('enabled') and (ms.get('bet') or {}).get('enabled'): r.warn(where, 'joker et pari sont exclusifs : le joker sera ignoré')
        if g == 'joker' and ms[g].get('scope') not in (None, 'scenario', 'epreuve'): r.warn(where, 'joker.scope doit être « scenario » ou « epreuve »')

def uses_announce(ms):
    return bool(ms and ((ms.get('joker') or {}).get('enabled') or (ms.get('bet') or {}).get('enabled')))

def media_ref(r, where, ref, root, used, kinds):
    if ref in (None, ''): return
    if not isinstance(ref, str): r.err(where, 'référence de média invalide'); return
    if re.match(r'^https?://', ref): return
    if not ref.startswith('medias/'): r.err(where, f'« {ref} » : les médias fichiers doivent être sous « medias/ »'); return
    ext = os.path.splitext(ref)[1].lower()
    if ext not in EXT: r.err(where, f'extension « {ext} » non autorisée'); return
    if kinds and ext not in kinds: r.err(where, f'« {ref} » : type de fichier inattendu ici')
    path = os.path.join(root, ref)
    if not os.path.isfile(path): r.err(where, f'fichier manquant : {ref}'); return
    used.add(ref)
    size = os.path.getsize(path)
    if size == 0: r.err(where, f'{ref} est vide')
    elif size > 25 * 1024 * 1024: r.warn(where, f'{ref} pèse {size // 1048576} Mo (lourd à charger)')
    elif ext in ('.png', '.jpg', '.jpeg', '.webp') and size > 3 * 1024 * 1024: r.warn(where, f'{ref} pèse {size // 1048576} Mo : réduis l\'image')

def validate(path):
    r = Report()
    root = path if os.path.isdir(path) else os.path.dirname(os.path.abspath(path))
    qfile = os.path.join(path, 'quiz.json') if os.path.isdir(path) else path
    try: doc = json.load(open(qfile, encoding='utf-8'))
    except Exception as e: r.err('quiz.json', f'illisible : {e}'); return r, set()
    if not isinstance(doc, dict) or doc.get('format') != 'thebigteamquiz': r.err('racine', 'format « thebigteamquiz » attendu')
    if doc.get('version') != 1: r.err('racine', 'version 1 attendue')
    eps = doc.get('epreuves') or []
    used, names = set(), {}
    if not isinstance(eps, list): r.err('epreuves', 'doit être une liste'); eps = []
    for i, e in enumerate(eps):
        w = f'épreuve #{i + 1}'
        if not isinstance(e, dict): r.err(w, 'doit être un objet'); continue
        name = e.get('name')
        if not isinstance(name, str) or not name.strip(): r.err(w, 'nom obligatoire'); continue
        w = f'épreuve « {name} »'
        if len(name) > 200: r.err(w, 'nom > 200 caractères')
        if name in names: r.err(w, 'nom en double dans l\'archive')
        names[name] = e
        rtype = e.get('response_type', 'buzzer')
        if rtype not in TYPES: r.err(w, f'response_type « {rtype} » invalide ({", ".join(TYPES)})'); rtype = 'buzzer'
        if 'default_points' in e and (not isint(e['default_points']) or e['default_points'] < 0): r.warn(w, 'default_points doit être un entier ≥ 0')
        if e.get('timer_enabled') and (not isint(e.get('timer_seconds')) or e['timer_seconds'] < 1): r.warn(w, 'timer_seconds doit être un entier ≥ 1 quand le minuteur est activé')
        ms = e.get('mode_settings')
        check_mode(r, w + ' › mode_settings', ms, rtype, False)
        announce = uses_announce(ms)
        qs = e.get('questions')
        if not isinstance(qs, list) or not qs: r.err(w, 'au moins une question attendue'); continue
        if len(qs) < 5: r.warn(w, f'seulement {len(qs)} question(s)')
        tg = e.get('tags')
        if tg is not None and (not isinstance(tg, list) or len(tg) > 12 or any(not isinstance(t, str) or not t.strip() or len(t) > 30 for t in tg)): r.err(w, 'tags : liste de 12 textes courts (≤ 30 caractères) au maximum')
        d = e.get('description')
        if d is None or not str(d).strip(): r.warn(w, 'pas de descriptif (« description ») : une phrase pour reconnaître l\'épreuve dans les listes')
        elif not isinstance(d, str) or len(d) > 500: r.err(w, 'description : texte de 500 caractères maximum')
        corr = []
        for j, q in enumerate(qs):
            qw = f'{w} › Q{j + 1}'
            if not isinstance(q, dict): r.err(qw, 'doit être un objet'); continue
            has_media = bool(q.get('images') or q.get('audio') or q.get('video') or q.get('media_url'))
            if not (isinstance(q.get('text'), str) and q['text'].strip()) and not has_media: r.err(qw, 'ni texte ni média')
            if isinstance(q.get('text'), str) and len(q['text']) > 5000: r.err(qw, 'texte > 5000 caractères')
            imgs = q.get('images') or []
            if not isinstance(imgs, list): r.err(qw, 'images doit être une liste'); imgs = []
            for im in imgs: media_ref(r, qw, im, root, used, {'.jpg', '.jpeg', '.png', '.gif', '.webp'})
            media_ref(r, qw, q.get('audio'), root, used, {'.mp3', '.wav', '.ogg', '.m4a', '.aac', '.flac'})
            media_ref(r, qw, q.get('video'), root, used, {'.mp4', '.webm', '.mov', '.m4v'})
            mu = q.get('media_url')
            if mu:
                if not (isinstance(mu, str) and MEDIA_URL.match(mu)): r.err(qw, 'media_url doit être un lien YouTube ou Spotify')
                elif re.search(r'(playlist|/album/|list=)', mu): r.err(qw, 'media_url : un morceau ou une vidéo, pas une playlist ni un album')
            if q.get('media_show') and 'youtube' not in str(q.get('media_url') or ''): r.warn(qw, 'media_show : vidéo affichée seulement pour un lien YouTube')
            if q.get('media_start') is not None and (not isint(q['media_start']) or q['media_start'] < 0): r.warn(qw, 'media_start : entier ≥ 0 (secondes)')
            if rtype == 'qcm':
                o = q.get('qcm_options')
                if not isinstance(o, list) or not 2 <= len(o) <= 12 or not all(isinstance(x, str) and x.strip() for x in o): r.err(qw, 'qcm_options : 2 à 12 textes non vides')
                else:
                    if len(o) != 4: r.warn(qw, f'{len(o)} options (4 recommandées)')
                    if len(set(x.strip().lower() for x in o)) != len(o): r.err(qw, 'options en double')
                    if any(len(x) > 500 for x in o): r.err(qw, 'option > 500 caractères')
                    ci = q.get('qcm_correct_index')
                    if not isint(ci) or not 0 <= ci < len(o): r.err(qw, 'qcm_correct_index doit être un entier valide (à partir de 0)')
                    else: corr.append(ci)
                    lens = [len(x) for x in o]
                    if isint(ci) and 0 <= ci < len(o) and len(o) > 2 and lens[ci] == max(lens) and max(lens) > 2 * (sorted(lens)[-2] or 1) and max(lens) > 25:
                        r.warn(qw, 'la bonne réponse est beaucoup plus longue que les autres (trop évidente)')
            else:
                if q.get('qcm_options'): r.warn(qw, f'qcm_options ignoré pour une épreuve « {rtype} »')
                if not q.get('host_note'): r.warn(qw, 'pas de host_note : l\'animateur n\'a pas la réponse sous les yeux')
            if q.get('difficulty') is not None and (not isint(q['difficulty']) or not 1 <= q['difficulty'] <= 3): r.err(qw, 'difficulty : 1, 2 ou 3')
            if announce and not (isinstance(q.get('teaser'), str) and q['teaser'].strip()): r.err(qw, 'teaser obligatoire (joker/pari activé)')
            if isinstance(q.get('teaser'), str):
                if len(q['teaser']) > 1000: r.err(qw, 'teaser > 1000 caractères')
                if len(q['teaser'].strip()) < 6 or re.fullmatch(r'(?i)\s*(culture g[ée]n[ée]rale|question\s*\d*|g[ée]n[ée]ral)\s*', q['teaser']): r.warn(qw, 'annonce trop vague (donne la catégorie ET la forme, ex. « Géographie : drapeau »)')
        if corr and len(corr) >= 6 and len(set(corr)) == 1: r.warn(w, 'la bonne réponse est toujours à la même position')
        elif corr and len(corr) >= 8 and max(corr.count(c) for c in set(corr)) > 0.55 * len(corr): r.warn(w, 'bonnes réponses mal réparties entre les positions')
    # effets personnalisés
    fxkeys = set()
    for k, f in enumerate(doc.get('fx') or []):
        w = f'fx #{k + 1}'
        if not isinstance(f, dict) or not re.fullmatch(r'[\w\-]{3,60}', str(f.get('key', ''))): r.err(w, 'key : 3–60 caractères [A-Za-z0-9_-]'); continue
        fxkeys.add(f['key'])
        if f.get('animation') not in (None, *ANIMATIONS): r.err(w, f'animation inconnue : {f.get("animation")}')
        if f.get('jingle') not in (None, *JINGLES): r.err(w, f'jingle inconnu : {f.get("jingle")}')
        if not (f.get('media') or f.get('sound') or f.get('animation') or f.get('jingle')): r.err(w, 'un effet doit faire quelque chose')
        media_ref(r, w, f.get('media'), root, used, None); media_ref(r, w, f.get('sound'), root, used, None)
    # scénarios
    scs = doc.get('scenarios') or []
    sc_names = set()
    for i, s in enumerate(scs):
        w = f'scénario #{i + 1}'
        if not isinstance(s, dict) or not isinstance(s.get('name'), str) or not s['name'].strip(): r.err(w, 'nom obligatoire'); continue
        w = f'scénario « {s["name"]} »'
        if s['name'] in sc_names: r.err(w, 'nom en double')
        sd = s.get('description')
        if sd is None or not str(sd).strip(): r.warn(w, 'pas de descriptif (« description ») : une phrase pour reconnaître le scénario dans la liste')
        elif not isinstance(sd, str) or len(sd) > 500: r.err(w, 'description : texte de 500 caractères maximum')
        sc_names.add(s['name'])
        vs = s.get('vote_settings')
        if vs is not None and not isinstance(vs, dict): r.err(w, 'vote_settings doit être un objet')
        ap = vs.get('autopilot') if isinstance(vs, dict) else None
        if ap is not None and not isinstance(ap, dict): r.err(w, 'vote_settings.autopilot doit être un objet'); ap = None
        auto_on = bool(ap and ap.get('enabled'))
        if ap:
            for key, lo, hi in (('readySeconds', 0, 600), ('questionSeconds', 3, 300), ('revealSeconds', 1, 60), ('recapSeconds', 1, 120), ('decisionSeconds', 5, 120)):
                if ap.get(key) is not None and (not isint(ap[key]) or not lo <= ap[key] <= hi): r.err(w, f'autopilot.{key} : entier de {lo} à {hi}')
        links = s.get('epreuves') or []
        if not links: r.err(w, 'aucune épreuve')
        for k, l in enumerate(links):
            lw = f'{w} › étape {k + 1}'
            if not isinstance(l, dict) or l.get('name') not in names:
                r.warn(lw, f'épreuve « {l.get("name") if isinstance(l, dict) else l} » absente de l\'archive (doit déjà exister sur la plateforme)'); continue
            if l.get('response_type_override') not in (None, *TYPES): r.err(lw, 'response_type_override invalide')
            eff_type = l.get('response_type_override') or names[l['name']].get('response_type', 'buzzer')
            if auto_on:
                if eff_type != 'qcm': r.err(lw, 'scénario autonome (autopilot) : seules les épreuves QCM sont jouables sans animateur')
                if not str(names[l['name']].get('description') or '').strip(): r.warn(lw, 'scénario autonome : pas de description d\'épreuve (c\'est l\'explication affichée aux joueurs)')
            g = l.get('vote_group')
            if g is not None and (not isint(g) or not 1 <= g <= 1000): r.err(lw, 'vote_group : entier de 1 à 1000 (ou null)')
            elif g is not None and sum(1 for x in links if isinstance(x, dict) and x.get('vote_group') == g) < 2: r.warn(lw, 'étape de vote avec une seule option')
            for key, mx in (('duration_override', 600), ('pick_count', 500)):
                if l.get(key) is not None and (not isint(l[key]) or not 1 <= l[key] <= mx): r.err(lw, f'{key} : entier de 1 à {mx} (ou null)')
            pc = l.get('pick_count')
            if isint(pc) and pc >= len(names[l['name']].get('questions') or []): r.warn(lw, 'pick_count ≥ nombre de questions : toutes seront jouées (pioche inutile)')
            ov = l.get('mode_override')
            check_mode(r, lw + ' › mode_override', ov, eff_type, True)
            if ov and uses_announce(ov) and not uses_announce(names[l['name']].get('mode_settings')):
                if any(not (isinstance(q, dict) and str(q.get('teaser') or '').strip()) for q in names[l['name']].get('questions') or []):
                    r.err(lw, 'mode_override active joker/pari mais certaines questions n\'ont pas de teaser')
        fr = s.get('fx_rules')
        if fr is not None:
            if not isinstance(fr, dict): r.err(w, 'fx_rules doit être un objet')
            else:
                rules = fr.get('rules') or []
                if len(rules) > 40: r.warn(w, 'plus de 40 règles d\'effets (les suivantes seront ignorées)')
                for k, rule in enumerate(rules):
                    rw = f'{w} › règle d\'effet {k + 1}'
                    if not isinstance(rule, dict) or rule.get('event') not in EVENTS: r.err(rw, f'event inconnu : {rule.get("event") if isinstance(rule, dict) else rule}'); continue
                    if rule.get('fx') not in BUILTIN_FX and rule.get('fx') not in fxkeys: r.err(rw, f'effet « {rule.get("fx")} » inconnu (intégrés : {", ".join(BUILTIN_FX)} ; ou une clé de « fx »)')
                    if len(str(rule.get('caption') or '')) > 80: r.warn(rw, 'légende > 80 caractères (tronquée)')
                    if rule.get('epreuve') is not None: r.warn(rw, 'epreuve : id numérique propre à la plateforme ; laisse null dans une archive')
                if fr.get('enabled') and not rules: r.warn(w, 'effets activés mais aucune règle')
    # médias orphelins
    mdir = os.path.join(root, 'medias')
    if os.path.isdir(mdir):
        for fn in sorted(os.listdir(mdir)):
            if os.path.isfile(os.path.join(mdir, fn)) and 'medias/' + fn not in used and fn.lower() not in ('credits.md',):
                r.warn('medias', f'« {fn} » n\'est référencé nulle part (ne sera pas empaqueté)')
    return r, used

def collapse(items):
    """Regroupe les messages identiques d'une même épreuve qui ne diffèrent que par le numéro de question."""
    groups, order = {}, []
    for m in items:
        mm = re.match(r'^(.*?) › Q(\d+) : (.*)$', m)
        key = (mm.group(1), mm.group(3)) if mm else (m, None)
        if key not in groups: groups[key] = []; order.append(key)
        if mm: groups[key].append(int(mm.group(2)))
    out = []
    for key in order:
        qs = groups[key]
        if key[1] is None: out.append(key[0])
        elif len(qs) > 3: out.append(f'{key[0]} › {len(qs)} questions (Q{qs[0]}…Q{qs[-1]}) : {key[1]}')
        else: out.extend(f'{key[0]} › Q{q} : {key[1]}' for q in qs)
    return out

def main():
    ap = argparse.ArgumentParser(); ap.add_argument('path'); ap.add_argument('--strict', action='store_true')
    a = ap.parse_args()
    r, used = validate(a.path)
    for e in collapse(r.errors): print('✗ ERREUR   ' + e)
    for w in collapse(r.warnings): print('⚠ avertis. ' + w)
    print(f'\n{len(r.errors)} erreur(s), {len(r.warnings)} avertissement(s), {len(used)} média(s) référencé(s).')
    sys.exit(1 if r.errors or (a.strict and r.warnings) else 0)

if __name__ == '__main__': main()
