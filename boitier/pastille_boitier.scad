// Pastille de message, boîtier v2 : ajusté à l'écran
// L'écran prend presque toute la face : liseré de couleur d'environ 1 mm, vitre de 78,2 × 32,2 mm.
// La batterie plate, le capteur de présence et le buzzer passent derrière la carte.
// À ouvrir avec OpenSCAD (gratuit) : F6 pour calculer, puis Fichier > Exporter en STL.
// Toutes les cotes sont en millimètres. Le même boîtier est généré par tools/boitier.py.

/* [Carte Waveshare ESP32-S3-LCD-3.16 : à vérifier avec la carte en main] */
board_L = 77;  board_W = 31;  board_T = 9;   // circuit + écran + composants
jeu = 0.2;                                   // jeu autour de la carte

/* [Boîtier] */
wall = 1.4;     // épaisseur des côtés
back = 1.4;     // épaisseur du dos
arriere = 4.0;  // place derrière la carte : batterie 3 mm (ex. 303040), capteur, buzzer
R = 4;          // arrondi des 4 coins
E = 0.6;        // petit arrondi des arêtes

/* [Vitre en acrylique fumé, affleurante] */
acr_t = 2.0;    // épaisseur
lip   = 1.0;    // liseré de couleur visible autour de la vitre

/* [Aimants : disques 10 x 1 mm] */
mag_d = 10.2;  mag_h = 1.1;
mag_x = [-26, 0, 26];

/* [Prise USB-C : à vérifier avec la carte en main] */
usb_on = true;
usb_w = 10;  usb_h = 5;

$fn = 64;

inner_L = board_L + 2*jeu;
inner_W = board_W + 2*jeu;
L = inner_L + 2*wall;                 // ≈ 80,2
W = inner_W + 2*wall;                 // ≈ 34,2
T = back + arriere + board_T + acr_t; // ≈ 16,4
acr_L = L - 2*lip;  acr_W = W - 2*lip;
board_z = back + arriere;             // la carte repose sur des rebords à cette hauteur
usb_z = board_z + 1.0;

module rrect(l, w, r, h) {
  r2 = min(r, w/2 - 0.01);
  hull() for (sx = [-1, 1], sy = [-1, 1])
    translate([sx*(l/2 - r2), sy*(w/2 - r2), 0]) cylinder(r = r2, h = h);
}
module outer() {
  minkowski() {
    translate([0, 0, E]) rrect(L - 2*E, W - 2*E, R - E, T - 2*E);
    sphere(r = E, $fn = 24);
  }
}

difference() {
  outer();
  // cavité : batterie + capteur derrière, carte au-dessus
  translate([0, 0, back]) rrect(inner_L, inner_W, R - wall, T);
  // feuillure de la vitre, affleurante
  translate([0, 0, T - acr_t]) rrect(acr_L, acr_W, R - lip, acr_t + 1);
  // aimants, côté dos
  for (x = mag_x) translate([x, 0, -0.01]) cylinder(d = mag_d, h = mag_h + 0.01);
  // USB-C sur le petit côté
  if (usb_on) translate([-L/2 - 1, -usb_w/2, usb_z]) cube([wall + 2, usb_w, usb_h]);
  // petits trous pour le son du buzzer, dans le dos
  for (dx = [-2, 0, 2]) translate([30 + dx, 8, -1]) cylinder(d = 1.2, h = back + 2, $fn = 20);
}
// rebords qui portent la carte (le long des grands côtés)
for (sy = [-1, 1])
  translate([-inner_L/2 + 6, sy > 0 ? inner_W/2 - 1.2 : -inner_W/2, back]) cube([inner_L - 12, 1.2, arriere]);
