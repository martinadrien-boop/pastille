# Pastille

Ce dossier contient deux parties :

- `pastille-app/` : le site et l'app du groupe, à mettre en ligne sur Cloudflare.
- `firmware/pastille/` : le programme de la carte Waveshare ESP32-S3-LCD-3.16.

Les sources sont dans `server/` :
- `app.html`, `app.js` : l'app ;
- `render.js` : tout ce qui se dessine sur l'écran de la pastille (l'aperçu de l'app et la pastille suivent les mêmes règles) ;
- `gif.js` : le compresseur et le rogneur de GIF ;
- `worker.ts` : le serveur (messages, couleurs, rappels, sondages, météo) ;
- `stickers` : les GIF intégrés.

Après une modification, lance `python3 tools/build.py` : ça régénère `pastille-app/src/index.ts` et `demo/index.html`.
`tools/police.py` fabrique la police de la pastille, `tools/cloche.py` la cloche du rappel, `tools/simu.py` compare l'aperçu de l'app avec la simulation de la pastille.

## 1. Mettre l'app en ligne (sur le Mac, avec Claude Code)

1. Crée un compte gratuit sur cloudflare.com.
2. Installe Node.js 22 ou plus récent, puis tape `npm install --global cf`.
3. Dans `pastille-app/`, tape `cf dev` pour l'essayer en local, puis `cf auth login` et `cf deploy`.
4. Ouvre l'adresse donnée par Cloudflare sur ton iPhone, crée ton groupe, puis Partager > « Sur l'écran d'accueil ».

## Mettre à jour l'app déjà en ligne

Décompresse la nouvelle version, puis dis à Claude Code : « Remplace les fichiers du projet par ceux de la nouvelle version (garde package.json et node_modules), puis relance cf deploy. » Les groupes et les messages existants sont conservés.

## 2. Mettre le programme sur la pastille

1. Installe Arduino IDE, puis le paquet de cartes « esp32 by Espressif Systems » (version 3.1 ou plus).
2. Installe les bibliothèques LovyanGFX, ArduinoJson (version 7) et AnimatedGIF.
3. Ouvre `firmware/pastille/pastille.ino` et remplis `config.h` : WiFi, adresse de l'app, code du groupe.
4. Réglages de carte : ESP32S3 Dev Module, Flash 16 MB, PSRAM « OPI PSRAM », partition 16M, USB CDC On Boot activé.
5. Branche la carte en USB-C et téléverse.

**Important :** ce programme n'a pas encore été compilé sur une vraie carte. Tous les écrans (message, rappel, sondage, repos) ont été dessinés en simulation sur ordinateur (`firmware/simu`) et comparés à l'aperçu de l'app. Mais la compilation avec les vraies bibliothèques, le réseau et l'allumage de l'écran restent à vérifier.

- Si la compilation échoue, demande à Claude Code de corriger les erreurs.
- Si l'écran reste noir, demande-lui de copier la séquence d'initialisation du LCD depuis l'exemple Arduino officiel (github.com/waveshareteam/ESP32-S3-LCD-3.16) dans `ecran.h`.

## L'app sur le téléphone, avec notifications

Pas besoin de l'App Store : l'app s'installe depuis le navigateur et s'ouvre comme une vraie app, en plein écran avec son icône.

- **iPhone** (iOS 16.4 ou plus) : ouvre l'adresse de l'app dans Safari, touche le bouton Partager, puis « Sur l'écran d'accueil ». Ouvre ensuite Pastille depuis son icône : sur iPhone, les notifications ne marchent que dans l'app installée.
- **Android** : ouvre l'adresse dans Chrome, puis « Installer l'app ».

Dans chaque groupe, la carte « Notifications » permet de les activer sur ce téléphone. Tu reçois les nouveaux messages, les sondages et les rappels à leur heure, mais jamais tes propres messages. Touche une notification pour ouvrir le groupe. Tu peux les couper groupe par groupe.

Rien à configurer côté serveur : la clé des notifications est créée toute seule à la première utilisation et gardée par le serveur.

## Plusieurs groupes sur la même pastille

Ta pastille peut afficher plusieurs groupes à la fois, par exemple « Nous deux » et « Les potes ». Chaque groupe reste séparé : tes potes ne voient jamais les messages de l'autre groupe, seule ta pastille les mélange.

1. Dans l'app, page d'accueil, carte « Ma pastille » : touche « Configurer ma pastille ».
2. Coche les groupes à afficher et choisis :
   - **Le plus récent** : le dernier message arrivé passe devant, quel que soit le groupe ;
   - **Chacun son tour** : les groupes qui ont du neuf s'affichent à tour de rôle, toutes les 12 secondes.
3. Chaque groupe a sa couleur : une étiquette avec son nom en haut à gauche, et un liseré tout autour de l'écran. Au repos, chaque message porte le point de couleur de son groupe.
4. Copie le « Code de ta pastille » dans `CODE_PASTILLE` (config.h). Il remplace `CODE_GROUPE`.

Les priorités restent les mêmes : un rappel passe avant tout, puis un sondage, puis un nouveau message. Le son, la couleur du boîtier et l'écran de repos viennent du groupe choisi dans « Ma pastille ».

**Petite tape = message suivant.** La carte a un accéléromètre intégré (QMI8658). Une tape sur la pastille passe au message suivant ou rallume l'écran. Ses broches ne sont pas dans la doc Waveshare : au démarrage, la pastille les cherche toute seule et affiche le résultat dans le moniteur série. Si elle réagit quand tu fermes le frigo, monte `TAPE_SEUIL` (par exemple à 0.5).

## Le boîtier (dossier `boitier/`)

Version 2, ajustée à l'écran : **80,2 × 34,2 × 16,4 mm**. La vitre en acrylique fumé (78,2 × 32,2 mm, 2 mm d'épaisseur) couvre presque toute la face, avec un liseré de couleur d'environ 1 mm. L'écran allumé (74,8 × 29,2 mm) est centré dessous.
- `pastille_boitier.scad` : le modèle modifiable (OpenSCAD) ;
- `pastille_boitier.stl` : prêt à imprimer, environ 10 g de résine ;
- `facade_acrylique.svg` : la découpe laser de la vitre ;
- `tools/boitier.py` régénère les trois.

Derrière la carte, il reste 4 mm pour une batterie plate (3 mm, par exemple 303040), le capteur de présence et un buzzer piézo plat (disque). Avec la carte en main, vérifie la position de la prise USB-C et de l'écran, puis ajuste les cotes.

## Branchements plus tard

- Capteur de présence (LD2410S ou RCWL-0516) : sortie sur la broche RX (GPIO 44) du connecteur UART. Mets `BROCHE_PRESENCE` à 44.
- Buzzer piézo passif : broche TX (GPIO 43). Mets `BROCHE_BUZZER` à 43.
- Batterie LiPo 3,7 V plate (3 mm d'épaisseur maximum) : prise MX1.25. Attention au sens des fils rouge et noir.
- Mets ton prénom dans `MON_PRENOM` (config.h) : ta pastille ne te fêtera pas ton propre anniversaire.
