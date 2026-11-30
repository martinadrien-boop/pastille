#pragma once
// ============================================================
//  Réglages de TA pastille : c'est le seul fichier à modifier.
// ============================================================

// Ton WiFi (2,4 GHz seulement, la carte ne capte pas le 5 GHz)
#define WIFI_NOM        "MonWiFi"
#define WIFI_MOT_DE_PASSE "motdepasse"

// L'adresse de ton app, sans « / » à la fin (celle que Cloudflare te donne)
#define SERVEUR         "https://pastille.ton-compte.workers.dev"

// Le code du groupe : dans l'app, « Réglages de la pastille » > « Code de ta pastille »
#define CODE_GROUPE     "abcd2345ef"

// Plusieurs groupes sur la même pastille : dans l'app, page d'accueil > « Ma pastille » > code.
// Si tu remplis CODE_PASTILLE, il remplace CODE_GROUPE et la pastille affiche les groupes cochés dans l'app.
#define CODE_PASTILLE   ""

// Ton prénom, écrit comme dans l'app : ta pastille ne te fêtera pas ton propre anniversaire
// (ce sont les pastilles des autres qui le font). Laisse vide si la pastille est partagée.
#define MON_PRENOM      ""

// Toutes les combien de secondes la pastille regarde s'il y a un nouveau message
#define ATTENTE_SECONDES        5    // quand quelqu'un est là
#define ATTENTE_VEILLE_SECONDES 30   // quand la cuisine est vide

// ---------- Branchements ----------
// Capteur de présence (LD2410S ou RCWL-0516) : sortie sur le connecteur UART, broche RX.
// Mets -1 si tu n'as pas encore de capteur : l'écran reste alors toujours allumé.
#define BROCHE_PRESENCE  -1     // 44 une fois le capteur branché
#define VEILLE_APRES_SECONDES 90 // éteindre l'écran après 90 s sans personne

// Buzzer piézo passif : broche TX du connecteur UART. Mets -1 pour aucun son.
#define BROCHE_BUZZER    -1     // 43 une fois le buzzer branché

// Petite tape sur la pastille = message suivant (accéléromètre QMI8658 intégré à la carte).
#define TAPE_ACTIVE      1      // 0 pour couper
#define TAPE_SEUIL       0.35f  // force de la tape, en g : monte si la pastille réagit quand on ferme le frigo
// Broches I2C de l'accéléromètre : -1 = la pastille les cherche toute seule au démarrage.
#define BROCHE_SDA       -1
#define BROCHE_SCL       -1

// Luminosité de l'écran, de 0 à 255
#define LUMINOSITE_JOUR  200
#define LUMINOSITE_NUIT  50

// Fuseau horaire (Suisse), pour le mode nuit de 22 h à 7 h
#define FUSEAU "CET-1CEST,M3.5.0,M10.5.0/3"
