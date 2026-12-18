#!/usr/bin/env python3
"""Genere exemples/scenario-culture-g.zip : un scenario de 5 manches de culture generale (QCM, 10 questions chacune),
avec des medias fabriques ici meme (drapeaux et horloge dessines, melodies et bips synthetises, deux videos).
Import : Atelier > Importer une archive. Usage : python3 exemples/generer_scenario_culture_g.py"""
import json, math, os, random, shutil, struct, subprocess, tempfile, wave, zipfile
import numpy as np
from PIL import Image, ImageDraw, ImageFont

HERE = os.path.dirname(os.path.abspath(__file__))
OUT = os.path.join(HERE, 'scenario-culture-g.zip')
TMP = tempfile.mkdtemp(prefix='quizmedia-')
MED = os.path.join(TMP, 'medias'); os.makedirs(MED)
rnd = random.Random(20260101)

# ---------------------------------------------------------------- images
def font(size):
    for f in ('DejaVuSans-Bold.ttf', 'DejaVuSans.ttf'):
        try: return ImageFont.truetype(f, size)
        except Exception: pass
    return ImageFont.load_default()

def flag_stripes(name, colors, vertical):
    im = Image.new('RGB', (600, 400)); d = ImageDraw.Draw(im)
    n = len(colors)
    for i, c in enumerate(colors):
        if vertical: d.rectangle([i * 600 // n, 0, (i + 1) * 600 // n, 400], fill=c)
        else: d.rectangle([0, i * 400 // n, 600, (i + 1) * 400 // n], fill=c)
    im.save(os.path.join(MED, name))

def flag_japan(name):
    im = Image.new('RGB', (600, 400), '#FFFFFF'); d = ImageDraw.Draw(im)
    d.ellipse([300 - 120, 200 - 120, 300 + 120, 200 + 120], fill='#BC002D')
    im.save(os.path.join(MED, name))

def clock(name, hour, minute):
    S = 500; im = Image.new('RGB', (S, S), '#F4EBD6'); d = ImageDraw.Draw(im); c = S // 2
    d.ellipse([20, 20, S - 20, S - 20], fill='#FFFFFF', outline='#2A1D15', width=10)
    for h in range(1, 13):
        a = math.radians(h * 30)
        d.text((c + 190 * math.sin(a), c - 190 * math.cos(a)), str(h), fill='#2A1D15', font=font(34), anchor='mm')
    for m in range(60):
        a = math.radians(m * 6); r1 = 228 if m % 5 else 218
        d.line([c + r1 * math.sin(a), c - r1 * math.cos(a), c + 236 * math.sin(a), c - 236 * math.cos(a)], fill='#2A1D15', width=2)
    ah = math.radians((hour % 12 + minute / 60) * 30); am = math.radians(minute * 6)
    d.line([c, c, c + 110 * math.sin(ah), c - 110 * math.cos(ah)], fill='#2A1D15', width=14)
    d.line([c, c, c + 170 * math.sin(am), c - 170 * math.cos(am)], fill='#E0701F', width=8)
    d.ellipse([c - 12, c - 12, c + 12, c + 12], fill='#2A1D15')
    im.save(os.path.join(MED, name))

flag_stripes('drapeau-1.png', ['#009246', '#FFFFFF', '#CE2B37'], True)        # Italie
flag_stripes('drapeau-2.png', ['#AE1C28', '#FFFFFF', '#21468B'], False)       # Pays-Bas
flag_japan('drapeau-3.png')                                                   # Japon
clock('horloge.png', 4, 25)

# ---------------------------------------------------------------- sons
SR = 22050
def tone(freq, dur, vol=0.5):
    t = np.arange(int(SR * dur)) / SR
    w = np.sin(2 * np.pi * freq * t) + 0.35 * np.sin(4 * np.pi * freq * t) + 0.12 * np.sin(6 * np.pi * freq * t)
    env = np.minimum(1, t / 0.015) * np.exp(-2.2 * t / max(dur, 0.05)) * np.minimum(1, (dur - t) / 0.03)
    return vol * w * env / 1.5

def write_wav(name, samples):
    data = np.clip(samples, -1, 1)
    with wave.open(os.path.join(MED, name), 'wb') as w:
        w.setnchannels(1); w.setsampwidth(2); w.setframerate(SR)
        w.writeframes((data * 32000).astype('<i2').tobytes())

NOTE = {'C3': -21, 'G3': -14, 'C4': -9, 'D4': -7, 'E4': -5, 'F4': -4, 'G4': -2, 'A4': 0, 'B4': 2, 'C5': 3, 'D5': 5, 'E5': 7, 'F5': 8, 'G5': 10}
def melody(name, notes, bpm):
    beat = 60.0 / bpm; out = []
    for n, b in notes:
        out.append(tone(440 * 2 ** (NOTE[n] / 12), b * beat * 0.95))
        out.append(np.zeros(int(SR * b * beat * 0.05)))
    write_wav(name, np.concatenate(out + [np.zeros(SR // 4)]))

melody('melodie-1.wav', [(n, b) for n, b in zip('E4 E4 F4 G4 G4 F4 E4 D4 C4 C4 D4 E4 E4 D4 D4'.split(), [1]*12 + [1.5, .5, 2])], 120)  # Ode a la joie
fj = lambda seq: [(n, b) for n, b in seq]
melody('melodie-2.wav', fj([('C4',1),('D4',1),('E4',1),('C4',1)] * 2 + [('E4',1),('F4',1),('G4',2)] * 2 +
       [('G4',.5),('A4',.5),('G4',.5),('F4',.5),('E4',1),('C4',1)] * 2 + [('C4',1),('G3',1),('C4',2)] * 2), 132)  # Frere Jacques
melody('melodie-3.wav', fj([('G4',.75),('G4',.25),('A4',1),('G4',1),('C5',1),('B4',2),
       ('G4',.75),('G4',.25),('A4',1),('G4',1),('D5',1),('C5',2),
       ('G4',.75),('G4',.25),('G5',1),('E5',1),('C5',1),('B4',1),('A4',2),
       ('F5',.75),('F5',.25),('E5',1),('C5',1),('D5',1),('C5',2)]), 110)  # Joyeux anniversaire
gaps = [0.45, 0.30, 0.55, 0.35, 0.50]; parts = [np.zeros(SR // 3)]
for i in range(6):
    parts.append(tone(880, 0.18, 0.6))
    if i < 5: parts.append(np.zeros(int(SR * gaps[i])))
write_wav('bips.wav', np.concatenate(parts + [np.zeros(SR // 2)]))   # 6 bips

# ---------------------------------------------------------------- videos
def encode(name, frames, fps=30, size=(640, 360)):
    p = subprocess.Popen(['ffmpeg', '-y', '-loglevel', 'error', '-f', 'rawvideo', '-pix_fmt', 'rgb24', '-s', f'{size[0]}x{size[1]}', '-r', str(fps),
                          '-i', '-', '-an', '-c:v', 'libx264', '-pix_fmt', 'yuv420p', '-crf', '28', '-preset', 'veryfast', '-movflags', '+faststart',
                          os.path.join(MED, name)], stdin=subprocess.PIPE)
    for f in frames: p.stdin.write(f.tobytes())
    p.stdin.close(); p.wait()
    assert p.returncode == 0, 'ffmpeg a echoue'

def bounce_frames():
    W, H, FLOOR, R, E = 640, 360, 320, 20, 0.75
    t0 = 0.8; g = 2 * (FLOOR - R - 40) / t0 ** 2
    contacts = [t0]
    for k in range(1, 5): contacts.append(contacts[-1] + 2 * (E ** k) * t0)   # contacts[3] = 4e contact, contacts[4] = 5e
    vx = 160.0   # le 4e contact (x ~ 590) est encore visible ; le 5e a lieu hors de l'ecran (x > 670)
    for i in range(int(4.4 * 30)):
        t = i / 30; x = R + vx * t
        k = 0; start = 0.0; flight = t0; v0 = 0.0
        # position verticale par arcs
        if t < contacts[0]: y = 40 + 0.5 * g * t * t
        else:
            k = 1
            while k < 5 and t >= contacts[k]: k += 1
            tc = contacts[k - 1]; dt = t - tc; v = g * t0 * (E ** k)
            y = (FLOOR - R) - (v * dt - 0.5 * g * dt * dt)
        im = Image.new('RGB', (W, H), '#CFE8F5'); d = ImageDraw.Draw(im)
        d.rectangle([0, FLOOR, W, H], fill='#6B4F36'); d.rectangle([0, FLOOR, W, FLOOR + 6], fill='#4B967D')
        d.ellipse([x - R, y - R, x + R, y + R], fill='#E0701F', outline='#8A3E0C', width=3)
        yield im

def color_frames():
    seq = ['#D62828', '#1D5FD6', '#2E9E4F', '#F2C40F', '#7B2FBE']   # rouge, bleu, vert, jaune, violet (pas d'orange)
    for c in seq:
        for _ in range(36): yield Image.new('RGB', (640, 360), c)
    for _ in range(15): yield Image.new('RGB', (640, 360), '#222222')

encode('video-rebonds.mp4', bounce_frames())
encode('video-couleurs.mp4', color_frames())

# ---------------------------------------------------------------- questions
def Q(teaser, text, good, wrong, note, **media):
    opts = [good] + list(wrong); assert len(set(opts)) == 4, text
    rnd.shuffle(opts)
    q = dict(text=text, teaser=teaser, qcm_options=opts, qcm_correct_index=opts.index(good), host_note=note, images=[], audio=None, video=None)
    if 'image' in media: q['images'] = ['medias/' + media['image']]
    if 'audio' in media: q['audio'] = 'medias/' + media['audio']
    if 'video' in media: q['video'] = 'medias/' + media['video']
    return q

M1 = [
 Q('Géographie : capitales du monde', "Quelle est la capitale de l'Australie ?", 'Canberra', ['Sydney', 'Melbourne', 'Perth'], "Canberra, et non Sydney (piège classique)."),
 Q('Histoire : Révolution française', 'En quelle année a eu lieu la prise de la Bastille ?', '1789', ['1769', '1799', '1815'], "Le 14 juillet 1789."),
 Q('Sciences : le corps humain', "Combien d'os compte le squelette d'un adulte ?", '206', ['186', '256', '312'], "206 chez l'adulte, environ 300 à la naissance."),
 Q('Cinéma : films catastrophe', 'Qui a réalisé « Titanic » (1997) ?', 'James Cameron', ['Steven Spielberg', 'Ridley Scott', 'Christopher Nolan'], "James Cameron, aussi réalisateur d'Avatar."),
 Q('Musique : chanteurs belges', "Qui chante « Alors on danse » ?", 'Stromae', ['Bigflo & Oli', 'Soprano', 'Dadju'], "Stromae, Bruxellois, 2009."),
 Q('Sport : football', 'Quel pays a remporté la Coupe du monde 2018 ?', 'La France', ['La Croatie', 'La Belgique', "L'Angleterre"], "La France bat la Croatie 4-2 ; la Belgique termine 3e."),
 Q('Géographie : la Belgique', 'Quelle est la commune la plus peuplée de Wallonie ?', 'Charleroi', ['Liège', 'Namur', 'Mons'], "Charleroi (~200 000 hab.), juste devant Liège."),
 Q('Culture générale : les langues', 'Quelle langue compte le plus de locuteurs natifs dans le monde ?', 'Le mandarin', ["L'anglais", "L'espagnol", "L'hindi"], "Le mandarin devant l'espagnol ; l'anglais est premier si on compte toutes les personnes qui le parlent."),
 Q('Histoire : civilisations anciennes', 'Quelle civilisation a construit le Machu Picchu ?', 'Les Incas', ['Les Aztèques', 'Les Mayas', 'Les Olmèques'], "Les Incas, au XVe siècle, dans les Andes péruviennes."),
 Q('Gastronomie : cuisine du monde', "Quel fruit est l'ingrédient principal du guacamole ?", "L'avocat", ['La tomate', 'Le concombre', 'Le poivron'], "L'avocat, d'origine mexicaine."),
]
M2 = [
 Q('Géographie : drapeau', 'À quel pays appartient ce drapeau ?', "L'Italie", ["L'Irlande", 'La Hongrie', 'La Bulgarie'], "Italie : vert, blanc, rouge à la verticale (l'Irlande a de l'orange).", image='drapeau-1.png'),
 Q('Sciences : chimie', "Quel est le symbole chimique de l'or ?", 'Au', ['Ag', 'Or', 'Fe'], "Au vient du latin « aurum » ; Ag = argent."),
 Q('Histoire : XXe siècle', 'En quelle année la Seconde Guerre mondiale a-t-elle pris fin ?', '1945', ['1944', '1946', '1948'], "1945 (capitulation du Japon en septembre)."),
 Q('Cinéma : pirates', 'Quel acteur incarne Jack Sparrow dans « Pirates des Caraïbes » ?', 'Johnny Depp', ['Orlando Bloom', 'Brad Pitt', 'Tom Cruise'], "Johnny Depp, depuis 2003."),
 Q('Musique : mélodie célèbre', 'Quel est le titre de cette mélodie ?', "L'Ode à la joie", ['Au clair de la lune', 'Frère Jacques', 'Le Beau Danube bleu'], "Dernier mouvement de la 9e symphonie de Beethoven, hymne européen.", audio='melodie-1.wav'),
 Q('Géographie : les océans', 'Quel est le plus grand océan du monde ?', 'Le Pacifique', ["L'Atlantique", "L'océan Indien", "L'océan Arctique"], "Le Pacifique couvre environ un tiers de la surface du globe."),
 Q('Sciences : le système solaire', 'Quelle planète est la plus proche du Soleil ?', 'Mercure', ['Vénus', 'Mars', 'Jupiter'], "Mercure ; Vénus est la plus chaude."),
 Q('Actualité : réseaux sociaux', "Comment s'appelait « X » avant d'être rebaptisé en 2023 ?", 'Twitter', ['Tumblr', 'Pinterest', 'Snapchat'], "Twitter, racheté par Elon Musk en 2022."),
 Q('Sport : Jeux olympiques', "Combien d'anneaux compte le drapeau olympique ?", '5', ['4', '6', '7'], "Cinq anneaux, un par continent habité (symboliquement)."),
 Q('Bande dessinée : univers belge', 'Quel est le nom du chien de Tintin ?', 'Milou', ['Idéfix', 'Rantanplan', 'Snoopy'], "Milou (Snowy en anglais), créé par Hergé."),
]
M3 = [
 Q('Histoire : Moyen Âge', "Quel roi des Francs fut couronné empereur en l'an 800 ?", 'Charlemagne', ['Clovis', 'Louis XIV', 'Napoléon'], "Couronné à Rome par le pape Léon III, le jour de Noël 800."),
 Q('Géographie : fleuves', 'Quel est le plus long fleuve d\'Europe ?', 'La Volga', ['Le Danube', 'Le Rhin', 'La Loire'], "La Volga (~3 530 km) devant le Danube (~2 850 km)."),
 Q('Sciences : physique', 'Quelle est la vitesse approximative de la lumière dans le vide ?', '300 000 km/s', ['30 000 km/s', '150 000 km/s', '3 000 000 km/s'], "299 792 km/s."),
 Q('Observation : vidéo', 'Combien de fois la balle touche-t-elle le sol avant de sortir de l\'écran ?', '4', ['3', '5', '6'], "Quatre contacts avec le sol (la chute initiale compte pour le premier).", video='video-rebonds.mp4'),
 Q('Musique : comptines', 'Quel est le titre de cette comptine ?', 'Frère Jacques', ['Au clair de la lune', 'Une souris verte', 'Sur le pont d\'Avignon'], "Frère Jacques, mélodie en canon.", audio='melodie-2.wav'),
 Q('Actualité : Europe', "En quelle année les pièces et billets en euros sont-ils entrés en circulation ?", '2002', ['1999', '2000', '2004'], "1er janvier 2002 (1999 : monnaie scripturale)."),
 Q('Géographie : drapeau', 'À quel pays appartient ce drapeau ?', 'Les Pays-Bas', ['Le Luxembourg', 'La Russie', 'La Croatie'], "Pays-Bas : rouge, blanc, bleu foncé ; le Luxembourg a un bleu plus clair.", image='drapeau-2.png'),
 Q('Sciences : le corps humain', "Quel organe produit l'insuline ?", 'Le pancréas', ['Le foie', 'Les reins', 'La rate'], "Le pancréas ; son dérèglement cause le diabète."),
 Q('Cinéma : sagas', 'Dans « Star Wars », qui est le père de Luke Skywalker ?', 'Dark Vador', ['Obi-Wan Kenobi', 'Yoda', 'Han Solo'], "Dark Vador (Anakin Skywalker) : « Je suis ton père »."),
 Q('Histoire : XXe siècle', 'En quelle année le mur de Berlin est-il tombé ?', '1989', ['1961', '1979', '1991'], "Le 9 novembre 1989 ; il avait été érigé en 1961."),
]
M3.append(Q('Culture générale : arts', 'Qui a peint « La Joconde » ?', 'Léonard de Vinci', ['Michel-Ange', 'Raphaël', 'Botticelli'], "Léonard de Vinci, exposée au Louvre."))
M4 = [
 Q('Géographie : drapeau', 'À quel pays appartient ce drapeau ?', 'Le Japon', ['Le Bangladesh', 'Les Palaos', 'Le Laos'], "Japon : disque rouge sur fond blanc (le Bangladesh a un fond vert).", image='drapeau-3.png'),
 Q('Histoire : Révolution française', 'Quel roi de France fut guillotiné en 1793 ?', 'Louis XVI', ['Louis XIV', 'Louis XV', 'Charles X'], "Louis XVI, le 21 janvier 1793."),
 Q('Sciences : mathématiques', 'Quelle est la valeur approximative de π (pi) ?', '3,14', ['2,72', '1,62', '3,41'], "3,14159… ; 2,72 = e ; 1,62 = nombre d'or."),
 Q('Musique : chanson universelle', 'Quelle chanson est jouée ?', 'Joyeux anniversaire', ['Une souris verte', 'Au clair de la lune', 'Alouette'], "« Happy Birthday to You ».", audio='melodie-3.wav'),
 Q('Cinéma : films d\'animation', 'Quel studio a produit « Toy Story » (1995) ?', 'Pixar', ['DreamWorks', 'Illumination', 'Ghibli'], "Pixar, premier long métrage entièrement en images de synthèse."),
 Q('Géographie : monuments', 'Dans quelle ville se trouve le Colisée ?', 'Rome', ['Athènes', 'Naples', 'Florence'], "Rome, inauguré en 80 apr. J.-C."),
 Q('Actualité : Jeux olympiques', "Quelle ville a accueilli les Jeux olympiques d'été de 2024 ?", 'Paris', ['Tokyo', 'Los Angeles', 'Sydney'], "Paris (Tokyo 2021, Los Angeles 2028)."),
 Q('Observation : horloge', 'Quelle heure indique cette horloge ?', '4 h 25', ['5 h 20', '4 h 05', '5 h 25'], "La grande aiguille (orange) indique les minutes : sur le 5, soit 25 minutes.", image='horloge.png'),
 Q('Littérature : classiques', 'Qui a écrit « Les Misérables » ?', 'Victor Hugo', ['Émile Zola', 'Alexandre Dumas', 'Honoré de Balzac'], "Victor Hugo, 1862."),
 Q('Sport : cyclisme', 'De quelle couleur est le maillot du leader du Tour de France ?', 'Jaune', ['Rose', 'Vert', 'À pois'], "Jaune ; rose = Tour d'Italie ; vert = classement par points ; à pois = meilleur grimpeur."),
]
M5 = [
 Q('Géographie : records', 'Quel est le plus petit pays du monde ?', 'Le Vatican', ['Monaco', 'Saint-Marin', 'Le Liechtenstein'], "Le Vatican, ~0,44 km²."),
 Q('Histoire : Antiquité', 'Quel empereur romain fit de Byzance la capitale, rebaptisée Constantinople ?', 'Constantin', ['Néron', 'Auguste', 'Dioclétien'], "Constantin Ier, en 330."),
 Q('Écoute attentive : comptez les bips', 'Combien de bips entendez-vous ?', '6', ['4', '5', '7'], "Six bips, irréguliers. Faire écouter deux fois si besoin.", audio='bips.wav'),
 Q('Cinéma : réalisateurs', 'Qui a réalisé « Pulp Fiction » (1994) ?', 'Quentin Tarantino', ['Martin Scorsese', 'David Fincher', 'Guy Ritchie'], "Quentin Tarantino, Palme d'or 1994."),
 Q('Géographie : capitales du monde', 'Quelle est la capitale du Canada ?', 'Ottawa', ['Toronto', 'Montréal', 'Québec'], "Ottawa, pas Toronto."),
 Q('Observation : vidéo', 'Quelle couleur n\'apparaît PAS dans la vidéo ?', 'L\'orange', ['Le rouge', 'Le vert', 'Le violet'], "Défilé : rouge, bleu, vert, jaune, violet.", video='video-couleurs.mp4'),
 Q('Sciences : le vivant', 'Quel gaz les plantes absorbent-elles pour la photosynthèse ?', 'Le dioxyde de carbone', ["L'oxygène", "L'azote", "L'hydrogène"], "Le CO₂, elles rejettent de l'oxygène."),
 Q('Musique : inventions belges', "Quel instrument a été inventé par le Dinantais Adolphe Sax ?", 'Le saxophone', ['La clarinette', 'La trompette', 'Le hautbois'], "Adolphe Sax, né à Dinant en 1814, a breveté le saxophone en 1846."),
 Q('Histoire : la Belgique', "En quelle année la Belgique est-elle devenue indépendante ?", '1830', ['1815', '1848', '1914'], "Révolution de 1830, Léopold Ier roi en 1831."),
 Q('Histoire : conquête spatiale', 'Qui a été le premier homme à marcher sur la Lune, en 1969 ?', 'Neil Armstrong', ['Buzz Aldrin', 'Youri Gagarine', 'Michael Collins'], "Neil Armstrong (Apollo 11), suivi de Buzz Aldrin."),
]
# La manche 3 compte 11 questions le temps d'un controle : on en retire une (la moins originale).
M3 = M3[:9] + M3[10:]
for m in (M1, M2, M3, M4, M5): assert len(m) == 10, len(m)

def mode(**kw): return kw
EPREUVES = [
 dict(name='Manche 1 – Échauffement', default_points=5, timer_seconds=20,
      host_note="Tous copains : chaque équipe qui répond juste marque 5 pts. Chaîne : bonnes réponses d'affilée ×2, ×3 (max ×3).",
      mode_settings=mode(mode='allfriends', chain=dict(enabled=True, cap=3)), questions=M1),
 dict(name='Manche 2 – Contre la montre', default_points=10, timer_seconds=15,
      host_note="Le temps compte : jusqu'à 10 pts, 20 % du maximum à la fin des 15 s. Tout le monde peut marquer.",
      mode_settings=mode(mode='timecounts', timeFloorPct=20), questions=M2),
 dict(name='Manche 3 – Podium et jokers', default_points=10, timer_seconds=20,
      host_note="Classement : 1re bonne réponse 15 pts, 2e 9 pts, ensuite 4 pts. Deux jokers ×2 par équipe sur la manche, à annoncer avant chaque question d'après le thème.",
      mode_settings=mode(mode='ranking', rank1=15, rank2=9, rankOthers=4, joker=dict(enabled=True, multiplier=2, count=2, scope='epreuve'), decisionSeconds=15), questions=M3),
 dict(name='Manche 4 – Le meilleur gagne (paris)', default_points=15, timer_seconds=20,
      host_note="Seule la première bonne réponse marque 15 pts ; chaque erreur coûte 5 pts. Paris libres (min. 1 pt), gain plafonné à 60 pts par question.",
      mode_settings=mode(mode='bestwins', penalty=5, bet=dict(enabled=True), capPerQuestion=60, decisionSeconds=15), questions=M4),
 dict(name='Manche 5 – Survivor (finale)', default_points=20, timer_seconds=20,
      host_note="Éliminatoire : 2 vies par équipe, une faute coûte une vie ; la dernière équipe en jeu gagne 30 pts. Rattrapage discret (+50 % max), scores masqués jusqu'au bilan.",
      mode_settings=mode(mode='allfriends', elimination=dict(enabled=True, lives=2, bonus=30), catchup=dict(enabled=True, maxBonusPct=50, onlyLast=False, visible=False), hideScores=True), questions=M5),
]
for e in EPREUVES:
    e.update(response_type='qcm', category='culture_g', timer_enabled=True)

doc = dict(format='thebigteamquiz', version=1, exported_at='2026-01-01T00:00:00Z', epreuves=EPREUVES,
           scenarios=[dict(name='Soirée Culture G – 5 manches', show_menu_on_display=True,
                           epreuves=[dict(name=e['name']) for e in EPREUVES])])

with zipfile.ZipFile(OUT, 'w') as z:
    z.writestr(zipfile.ZipInfo('quiz.json'), json.dumps(doc, ensure_ascii=False, indent=2), compress_type=zipfile.ZIP_DEFLATED)
    for f in sorted(os.listdir(MED)):
        z.write(os.path.join(MED, f), 'medias/' + f, compress_type=zipfile.ZIP_STORED)
shutil.rmtree(TMP)
print('OK :', OUT, os.path.getsize(OUT) // 1024, 'Ko')
