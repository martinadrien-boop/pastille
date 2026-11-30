#pragma once
// Tout ce que la pastille dessine (820 × 320) : message, rappel, sondage, écran de repos.
// Mêmes règles que l'aperçu de l'app (server/render.js) : ce que tu vois sur ton téléphone,
// c'est ce que la pastille affiche.
#include <LovyanGFX.hpp>
#include <math.h>
#include <time.h>
#include "texte.h"
#include "icones.h"

static const int W = 820, H = 320;
static const float BOUCLE = 7.0f;  // une animation dure 7 secondes, puis recommence
static const int AV_TAILLE = 72;

// ---------- Ce que la pastille reçoit ----------
struct Message {
  uint32_t id = 0;
  String anim = "ghost";
  bool texte = false;
  LGFX_Sprite* img = nullptr;     // prénom + bulle, dessinés par le téléphone
  LGFX_Sprite* emoji = nullptr;   // 48 × 48 pour la pluie d'emoji
  LGFX_Sprite* gif = nullptr;     // image courante du GIF (déjà à la bonne taille, coins arrondis)
  LGFX_Sprite* avatar = nullptr;  // icône de la personne (72 × 72)
  int tx = 0, ty = 0, bx = 0, by = 0, bw = 0, bh = 0;  // où va l'image du texte, et la bulle dedans
  bool icone = false; int ax = 0, ay = 0;              // où va l'icône
  bool aGif = false; int gx = 0, gy = 0;               // où va le GIF
};
struct Rappel { uint32_t id = 0; uint32_t actif = 0; LGFX_Sprite* img = nullptr; };
struct Votant { char initiale[5]; uint16_t couleur; uint8_t opt; };
struct Sondage {
  uint32_t id = 0; uint8_t n = 0; bool ferme = false;
  String par; uint16_t parCouleur = 0;
  uint16_t votes[3] = {0, 0, 0};
  Votant votants[16]; uint8_t nVotants = 0;
  LGFX_Sprite* question = nullptr; LGFX_Sprite* options[3] = {nullptr, nullptr, nullptr};
  float depuis = 0;  // moment du dernier vote (pour l'animation des barres)
};
// Un élément de l'écran de repos : un message, ou un compte à rebours (« Vacances 🏖️ · 12 jours »).
struct MessageRepos { bool compte = false; int jours = 0; String n; uint16_t couleur; time_t t; LGFX_Sprite* img = nullptr;
  String groupe; uint16_t groupeCouleur = 0; };  // groupe : seulement quand la pastille affiche plusieurs groupes
struct Anniversaire { String n; LGFX_Sprite* img = nullptr; };
struct Repos {
  String affichage = "all"; uint8_t nombre = 3, duree = 10; bool heures = true;
  bool meteo = false; int temp = 0, mini = 0, maxi = 0; String icone = "cloud", ville;
  MessageRepos msgs[6]; uint8_t nMsgs = 0;
  uint8_t decalage = 0;  // +1 à chaque tape sur la pastille
};
// Étiquette du groupe (pastille à plusieurs groupes) : son nom et sa couleur.
struct Etiquette { bool active = false; String nom; uint16_t couleur = 0; };

// ---------- Petits calculs ----------
struct Hasard {  // identique à rng() de l'app (mulberry32)
  uint32_t a;
  explicit Hasard(uint32_t graine) : a(graine) {}
  float suivant() { a += 0x6D2B79F5u; uint32_t t = a; t = (t ^ (t >> 15)) * (t | 1u); t ^= t + (t ^ (t >> 7)) * (t | 61u); return (float)((t ^ (t >> 14))) / 4294967296.0f; }
};
static inline float borne(float x) { return x < 0 ? 0 : (x > 1 ? 1 : x); }
static inline float adoucir(float p) { p = borne(p); return 1 - powf(1 - p, 3); }
static float rebond(float x) {
  const float n = 7.5625f, d = 2.75f;
  if (x < 1 / d) return n * x * x;
  if (x < 2 / d) { x -= 1.5f / d; return n * x * x + 0.75f; }
  if (x < 2.5f / d) { x -= 2.25f / d; return n * x * x + 0.9375f; }
  x -= 2.625f / d; return n * x * x + 0.984375f;
}
static bool texteClair(uint16_t c) {  // même seuil que lightText() dans l'app
  float r = ((c >> 11) & 31) * 255.0f / 31, g = ((c >> 5) & 63) * 255.0f / 63, b = (c & 31) * 255.0f / 31;
  return (0.299f * r + 0.587f * g + 0.114f * b) / 255 < 0.72f;
}

// Pose une image avec un fondu (0 → 255) sur fond noir.
template <typename S>
static void poserFondu(LGFX_Sprite* src, S& c, int x, int y, uint8_t a) {
  if (!src) return;
  if (a >= 250) { src->pushSprite(&c, x, y); return; }
  for (int j = 0; j < src->height(); j++) {
    int yy = y + j; if (yy < 0 || yy >= c.height()) continue;
    for (int i = 0; i < src->width(); i++) { int xx = x + i; if (xx < 0 || xx >= c.width()) continue; c.drawPixel(xx, yy, assombrir(src->readPixel(i, j), a)); }
  }
}
// Pose un texte blanc sur noir en mode « écran » : le noir devient transparent (comme dans l'app).
template <typename S>
static void poserEcran(LGFX_Sprite* src, S& c, int x, int y) {
  if (!src) return;
  for (int j = 0; j < src->height(); j++) {
    int yy = y + j; if (yy < 0 || yy >= c.height()) continue;
    for (int i = 0; i < src->width(); i++) {
      uint16_t s = src->readPixel(i, j); if (!s) continue;
      int xx = x + i; if (xx < 0 || xx >= c.width()) continue;
      uint16_t d = c.readPixel(xx, yy);
      uint16_t r = 31 - (31 - ((s >> 11) & 31)) * (31 - ((d >> 11) & 31)) / 31;
      uint16_t g = 63 - (63 - ((s >> 5) & 63)) * (63 - ((d >> 5) & 63)) / 63;
      uint16_t b = 31 - (31 - (s & 31)) * (31 - (d & 31)) / 31;
      c.drawPixel(xx, yy, (r << 11) | (g << 5) | b);
    }
  }
}
// Rond de couleur avec l'initiale de la personne.
template <typename S>
static void personne(S& c, const char* nom, uint16_t coul, int x, int y, int taille, uint8_t a = 255) {
  c.fillCircle(x + taille / 2, y + taille / 2, taille / 2, assombrir(coul, a));
  char ini[5] = {0}; const char* s = nom; uint32_t code = codeSuivant(s);
  if (code >= 'a' && code <= 'z') code -= 32;
  if (code >= 0xE0 && code <= 0xFE && code != 0xF7) code -= 32;  // é → É
  if (code < 0x80) ini[0] = (char)code; else { ini[0] = 0xC0 | (code >> 6); ini[1] = 0x80 | (code & 0x3F); }
  const Police& p = taille >= 40 ? P22 : P16;
  ecrire(c, p, ini, x + taille / 2, y + taille / 2 + (taille >= 40 ? 8 : 6), texteClair(coul) ? couleur565(0xffffff) : couleur565(0x1c1c1e), 1, a);
}

// ---------- Écran « message » ----------
template <typename S>
static void confettis(S& c, float p, float cx, float cy, uint32_t graine) {
  static const uint32_t COUL[] = {0xff3b5c, 0xffd60a, 0x30d158, 0x0a84ff, 0xbf5af2, 0xff9f0a};
  Hasard r(graine * 7 + 1);
  for (int i = 0; i < 70; i++) {
    float ang = -M_PI / 2 + (r.suivant() - 0.5f) * M_PI * 1.3f, sp = 380 + r.suivant() * 520;
    uint32_t col = COUL[(int)floorf(r.suivant() * 6)]; float ph = r.suivant() * 6.28f;
    float x = cx + cosf(ang) * sp * p * 0.9f, y = cy + sinf(ang) * sp * p + 450 * p * p;
    if (y > H + 20) continue;
    c.fillRect(lroundf(x), lroundf(y), 8, max(2, (int)lroundf(10 * fabsf(sinf(p * 10 + ph)))), couleur565(col));
  }
}
// L'emoji arrive en deux moitiés : à gauche ses couleurs (sur noir), à droite sa transparence.
// On le pose sans fond : seules les parties visibles de l'emoji recouvrent ce qu'il y a derrière.
template <typename S>
static void poserEmoji(LGFX_Sprite* e, S& c, int x, int y) {
  const int t = e->height(), avecMasque = e->width() >= 2 * t;
  for (int j = 0; j < t; j++) {
    int yy = y + j; if (yy < 0 || yy >= c.height()) continue;
    for (int i = 0; i < t; i++) {
      int xx = x + i; if (xx < 0 || xx >= c.width()) continue;
      uint16_t col = e->readPixel(i, j);
      uint8_t a = avecMasque ? (uint8_t)(((e->readPixel(t + i, j) >> 5) & 63) * 255 / 63) : (col ? 255 : 0);
      if (!a) continue;
      if (a >= 250) { c.drawPixel(xx, yy, col); continue; }
      uint16_t d = c.readPixel(xx, yy), k = 255 - a;  // couleurs déjà multipliées par la transparence
      uint16_t r = min(31, ((col >> 11) & 31) + ((d >> 11) & 31) * k / 255);
      uint16_t g = min(63, ((col >> 5) & 63) + ((d >> 5) & 63) * k / 255);
      uint16_t b = min(31, (col & 31) + (d & 31) * k / 255);
      c.drawPixel(xx, yy, (r << 11) | (g << 5) | b);
    }
  }
}
template <typename S>
static void pluie(S& c, float p, uint32_t graine, LGFX_Sprite* emo) {
  if (!emo) return;
  Hasard r(graine * 13 + 5);
  for (int i = 0; i < 12; i++) {
    float x = r.suivant() * (W - 48), sp = 160 + r.suivant() * 140, d = r.suivant() * BOUCLE;
    poserEmoji(emo, c, lroundf(x), lroundf(fmodf((p + d) * sp, H + 60) - 56));
  }
}
template <typename S>
static void coeurs(S& c, float p, uint32_t graine) {
  const uint16_t rouge = couleur565(0xff3b5c), rose = couleur565(0xff7aa2);
  Hasard r(graine * 31 + 3);
  for (int i = 0; i < 10; i++) {
    float x0 = 40 + r.suivant() * (W - 80), sp = 70 + r.suivant() * 60, d = r.suivant() * BOUCLE;
    uint16_t col = r.suivant() < 0.5f ? rouge : rose; float age = fmodf(p + d, BOUCLE);
    dessinerMotif(c, COEUR, 6, 7, x0 + sinf(age * 2.4f + i) * 14, H + 10 - age * sp, 4, col);
  }
}
template <typename S>
static void dessinerMessage(S& c, const Message& m, float t) {
  float p = fmodf(t, BOUCLE);
  const String& a = m.anim;
  uint32_t graine = m.id ? m.id : 1;
  float dx = 0, dy = 0, sc = 1, revele = W;
  int bxx = m.tx + m.bx;
  if (a == "ghost") revele = bxx + (m.bw + 40) * adoucir(p / 1.6f);
  if (a == "slide") dx = (W - bxx) * (1 - adoucir(p / 0.8f));
  if (a == "pop" || a == "confetti") sc = 0.6f + 0.4f * adoucir(p / 0.45f) + sinf(min(1.0f, p / 0.6f) * M_PI) * 0.06f;
  if (a == "bounce") dy = -(m.ty + 180) * (1 - rebond(min(1.0f, p / 1.2f)));
  if (a == "shake") dx = sinf(p * 42) * 12 * max(0.0f, 1 - p / 0.9f) + ((p > 3.5f && p < 4.1f) ? sinf(p * 42) * 6 * (1 - (p - 3.5f) / 0.6f) : 0);
  float cx = m.texte ? bxx + m.bw / 2.0f : (m.aGif && m.gif ? m.gx + m.gif->width() / 2.0f : W / 2.0f);
  float cy = m.texte ? m.ty + m.by + m.bh / 2.0f : H / 2.0f;

  if (m.texte && m.img) {
    c.setClipRect(0, 0, max(0, (int)revele), H);
    if (sc == 1) m.img->pushSprite(&c, lroundf(m.tx + dx), lroundf(m.ty + dy), (uint16_t)0);
    else {
      m.img->setPivot(m.bx + m.bw / 2.0f, m.by + m.bh / 2.0f);
      m.img->pushRotateZoom(&c, cx + dx, cy + dy, 0, sc, sc, (uint16_t)0);
    }
    c.clearClipRect();
  }
  // L'icône de la personne saute quand le message arrive.
  float saut = p < 0.5f ? -sinf(p / 0.5f * M_PI) * 14 : 0;
  if (m.icone && !m.avatar) dessinerFantome(c, m.ax, lroundf(m.ay + saut), 9, ((int)floorf(t * 6)) % 2);
  if (a == "confetti") confettis(c, p, cx, cy, graine);
  if (a == "rain") pluie(c, p, graine, m.emoji);
  if (a == "hearts") coeurs(c, p, graine);
  // Dans l'app, l'icône et le GIF passent par-dessus : même ordre ici.
  if (m.icone && m.avatar) {
    int ay = lroundf(m.ay + saut);
    m.avatar->pushSprite(&c, m.ax, ay);
    const float r = AV_TAILLE / 2.0f;  // icône ronde : on noircit les coins
    for (int j = 0; j < AV_TAILLE; j++) {
      float yy = j + 0.5f - r; int gauche = (int)(r - ceilf(sqrtf(max(0.0f, r * r - yy * yy))));
      if (gauche > 0) { c.fillRect(m.ax, ay + j, gauche, 1, TFT_BLACK); c.fillRect(m.ax + AV_TAILLE - gauche, ay + j, gauche, 1, TFT_BLACK); }
    }
  }
  if (m.aGif && m.gif) m.gif->pushSprite(&c, m.gx, m.gy);
}

// ---------- Écran « rappel » ----------
static const int REM_X = 196;
// Le cadre jaune apparaît puis disparaît complètement (toutes les 1,6 s).
static float alphaCadre(float t) { float s = sinf(t * M_PI / 1.6f); return s * s; }
template <typename S>
static void dessinerRappel(S& c, const Rappel& r, float t, LGFX_Sprite* cloche) {
  uint8_t a = (uint8_t)lroundf(alphaCadre(t) * 255);
  uint16_t jaune = assombrir(couleur565(0xffd60a), a);
  for (int k = 0; k < 6; k++) c.drawRoundRect(k, k, W - 2 * k, H - 2 * k, 20 - k, jaune);  // tout le bord de l'écran
  if (cloche) cloche->pushSprite(&c, 14, 76);
  if (r.img) r.img->pushSprite(&c, REM_X, (H - r.img->height()) / 2);
}

// ---------- Écran « sondage » ----------
template <typename S>
static void dessinerSondage(S& c, const Sondage& s, float t) {
  const int x0 = 32, by = 128, bh = 156, gap = 14;
  personne(c, s.par.c_str(), s.parCouleur, 32, 34, 56);
  String tete = s.par + (s.ferme ? " · sondage terminé" : " · sondage");
  ecrire(c, P22, tete.c_str(), 104, 52, couleur565(0x8e8e93));
  if (s.question) poserEcran(s.question, c, 104, 64);
  int total = 0, top = 0;
  for (int i = 0; i < s.n; i++) { total += s.votes[i]; top = max(top, (int)s.votes[i]); }
  float bw = (W - 2 * x0 - gap * (s.n - 1)) / (float)s.n;
  for (int i = 0; i < s.n; i++) {
    int x = lroundf(x0 + i * (bw + gap)), w = (int)bw;
    bool gagne = s.ferme && s.votes[i] == top && top > 0;
    c.fillRoundRect(x, by, w, bh, 22, couleur565(0x1c1c1f));
    float part = total ? s.votes[i] / (float)total : 0;
    int fh = lroundf(bh * part * adoucir((t - s.depuis) / 0.6f + 0.0001f));
    if (fh > 0) {
      c.setClipRect(x, by + bh - fh, w, fh);
      c.fillRoundRect(x, by, w, bh, 22, couleur565(gagne ? 0x30d158 : 0x3a3a3f));
      c.clearClipRect();
    }
    if (s.options[i]) poserEcran(s.options[i], c, x + 20, by + 16);
    char nb[8]; snprintf(nb, sizeof nb, "%u", s.votes[i]);
    ecrire(c, P48, nb, x + 20, by + 124, couleur565(0xffffff));
    int k = 0, place = (w - 100) / 30;
    for (int v = 0; v < s.nVotants && k < place; v++)
      if (s.votants[v].opt == i) { personne(c, s.votants[v].initiale, s.votants[v].couleur, x + w - 42 - k * 30, by + 98, 24); k++; }
    if (gagne) dessinerMotif(c, TROPHEE, 7, 7, x + w - 44, by + 18, 4, couleur565(0xffd60a));
  }
}

// ---------- Écran « anniversaire » ----------
template <typename S>
static void dessinerAnniversaire(S& c, const Anniversaire& a, float t) {
  static const uint32_t COUL[] = {0xff3b5c, 0xffd60a, 0x30d158, 0x0a84ff, 0xbf5af2, 0xff9f0a};
  float p = fmodf(t, BOUCLE);
  Hasard r(3 * 17 + 9);
  for (int i = 0; i < 9; i++) {
    float x0 = 30 + r.suivant() * (W - 60), sp = 50 + r.suivant() * 40, d = r.suivant() * BOUCLE;
    uint16_t col = couleur565(COUL[(int)floorf(r.suivant() * 6)]); float age = fmodf(p + d, BOUCLE);
    dessinerBallon(c, x0 + sinf(age * 1.6f + i) * 10, H + 20 - age * sp, 6, col);
  }
  if (a.img) a.img->pushSprite(&c, (W - a.img->width()) / 2, (H - a.img->height()) / 2, (uint16_t)0);
  else {
    ecrire(c, P26, "C'EST L'ANNIVERSAIRE DE", W / 2, 130, couleur565(0xffd60a), 1);
    ecrire(c, P26, a.n.c_str(), W / 2, 190, couleur565(0xffffff), 1);
  }
  confettis(c, p, W / 2.0f, H / 2.0f, 5);
}

// ---------- Écran de repos ----------
static const char* JOURS[] = {"dimanche", "lundi", "mardi", "mercredi", "jeudi", "vendredi", "samedi"};
static const char* MOIS[] = {"janvier", "février", "mars", "avril", "mai", "juin", "juillet", "août", "septembre", "octobre", "novembre", "décembre"};
static const char* MOIS_COURT[] = {"janv.", "févr.", "mars", "avr.", "mai", "juin", "juil.", "août", "sept.", "oct.", "nov.", "déc."};
static String dateDuJour(const struct tm& d) { return String(JOURS[d.tm_wday]) + " " + String(d.tm_mday) + " " + MOIS[d.tm_mon]; }
// « il y a 20 min », « hier à 21:40 »… comme dans l'app.
static String ilYa(time_t t, time_t maintenant) {
  long s = (long)(maintenant - t); if (s < 0) s = 0;
  if (s < 60) return "à l'instant";
  if (s < 3600) return "il y a " + String(s / 60) + " min";
  struct tm d, n; localtime_r(&t, &d); localtime_r(&maintenant, &n);
  char hm[8]; snprintf(hm, sizeof hm, "%02d:%02d", d.tm_hour, d.tm_min);
  if (s < 6 * 3600) return "il y a " + String(s / 3600) + " h";
  if (d.tm_yday == n.tm_yday && d.tm_year == n.tm_year) return String("à ") + hm;
  time_t hier = maintenant - 86400; struct tm y; localtime_r(&hier, &y);
  if (d.tm_yday == y.tm_yday && d.tm_year == y.tm_year) return String("hier à ") + hm;
  return String(d.tm_mday) + " " + MOIS_COURT[d.tm_mon];
}
template <typename S>
static void heure(S& c, const Police& p, const struct tm& d, int x, int base, bool deuxPoints) {
  char hh[4], mm[4]; snprintf(hh, sizeof hh, "%02d", d.tm_hour); snprintf(mm, sizeof mm, "%02d", d.tm_min);
  const uint16_t blanc = couleur565(0xffffff);
  ecrire(c, p, hh, x, base, blanc); int w1 = largeurTexte(p, hh);
  ecrire(c, p, ":", x + w1, base, deuxPoints ? blanc : couleur565(0x444444));
  ecrire(c, p, mm, x + w1 + largeurTexte(p, ":"), base, blanc);
}
template <typename S>
static void dessinerRepos(S& c, const Repos& r, float t, time_t maintenant) {
  struct tm d; localtime_r(&maintenant, &d);
  const uint16_t gris = couleur565(0x8e8e93), blanc = couleur565(0xffffff);
  bool deuxPoints = (maintenant % 2) == 0;
  int x0 = 40;
  if (r.affichage != "msgs") {
    if (r.affichage == "clock") {
      const int cx = 60, cy = 196;
      heure(c, P120, d, cx, cy, deuxPoints);
      char hh[4], mm[4]; snprintf(hh, sizeof hh, "%02d", d.tm_hour); snprintf(mm, sizeof mm, "%02d", d.tm_min);
      int tw = largeurTexte(P120, hh) + largeurTexte(P120, ":") + largeurTexte(P120, mm);
      ecrire(c, P26, dateDuJour(d).c_str(), cx + 4, cy + 46, gris);
      int wx = cx + tw + 60;
      if (r.meteo) {
        dessinerMeteo(c, r.icone, wx, 92, 7);
        String deg = String(r.temp) + "°"; ecrire(c, P64, deg.c_str(), wx + 80, 150, blanc);
        ecrire(c, P26, r.ville.c_str(), wx, 200, gris);
        String mm = "min " + String(r.mini) + "° · max " + String(r.maxi) + "°"; ecrire(c, P26, mm.c_str(), wx, 238, gris);
      } else ecrire(c, P26, "Choisis une ville dans l'app", wx, 160, gris);
      return;
    }
    const int cx = 36;
    heure(c, P88, d, cx, 128, deuxPoints);
    String ds = dateDuJour(d);
    ecrire(c, largeurTexte(P26, ds.c_str()) <= 250 ? P26 : P22, ds.c_str(), cx + 2, 170, gris);
    if (r.meteo) {
      dessinerMeteo(c, r.icone, cx, 200, 4);
      String deg = String(r.temp) + "°"; ecrire(c, P36, deg.c_str(), cx + 48, 236, blanc);
      ecrire(c, P22, couper(P22, r.ville, 250 - 112).c_str(), cx + 112, 234, gris);
    }
    x0 = 330;
    c.fillRect(x0 - 26, 48, 2, H - 96, couleur565(0x2a2a2e));
  }
  if (!r.nMsgs) { ecrire(c, P22, "Pas encore de message", x0, H / 2 + 8, gris); return; }
  float per = r.duree; int k = ((int)floorf(t / per) + r.decalage) % r.nMsgs; float p = fmodf(t, per) / per, fondu = 0.6f / per;
  bool seul = r.nMsgs == 1;
  const MessageRepos& m = r.msgs[k];
  if (m.compte) {
    float g0 = seul ? 0 : (p < fondu ? (1 - adoucir(p / fondu)) * 50 : p > 1 - fondu ? -adoucir((p - 1 + fondu) / fondu) * 50 : 0);
    uint8_t a0 = seul ? 255 : (uint8_t)lroundf(255 * (p < fondu ? adoucir(p / fondu) : p > 1 - fondu ? 1 - adoucir((p - 1 + fondu) / fondu) : 1));
    int cx = lroundf(x0 + g0);
    poserFondu(m.img, c, cx, 92, a0);
    if (m.jours <= 0) ecrire(c, P26, "C'est aujourd'hui !", cx, 196, couleur565(0xffd60a), 0, a0);
    else {
      String nb = String(m.jours);
      ecrire(c, P64, nb.c_str(), cx, 214, blanc, 0, a0);
      ecrire(c, P26, m.jours == 1 ? "jour" : "jours", cx + largeurTexte(P64, nb.c_str()) + 12, 214, gris, 0, a0);
    }
    for (int i = 0; i < r.nMsgs && !seul; i++) c.fillCircle(x0 + (W - x0) / 2 - 20 + i * 20, H - 36, 5, i == k ? blanc : couleur565(0x3a3a3f));
    return;
  }
  float glisse = seul ? 0 : (p < fondu ? (1 - adoucir(p / fondu)) * 50 : p > 1 - fondu ? -adoucir((p - 1 + fondu) / fondu) * 50 : 0);
  uint8_t a = seul ? 255 : (uint8_t)lroundf(255 * (p < fondu ? adoucir(p / fondu) : p > 1 - fondu ? 1 - adoucir((p - 1 + fondu) / fondu) : 1));
  int bh = m.img ? m.img->height() : 76;
  int bx = lroundf(x0 + 76 + glisse), by = lroundf(H / 2.0f - bh / 2.0f) + 14;
  personne(c, m.n.c_str(), m.couleur, lroundf(x0 + glisse), lroundf(by + bh / 2.0f - 28), 56, a);
  String tete = m.n + (r.heures ? " · " + ilYa(m.t, maintenant) : "");
  int tx = bx + 16;
  if (m.groupe.length()) {  // point de couleur + nom du groupe
    c.fillCircle(tx + 6, by - 19, 6, assombrir(m.groupeCouleur, a));
    String g = m.groupe + " · "; tx += 20;
    ecrire(c, P22, g.c_str(), tx, by - 12, melange(m.groupeCouleur, couleur565(0xffffff), 110), 0, a);
    tx += largeurTexte(P22, g.c_str());
  }
  ecrire(c, P22, tete.c_str(), tx, by - 12, gris, 0, a);
  poserFondu(m.img, c, bx, by, a);
  if (!seul) for (int i = 0; i < r.nMsgs; i++) c.fillCircle(x0 + (W - x0) / 2 - 20 + i * 20, H - 36, 5, i == k ? blanc : couleur565(0x3a3a3f));
}

// Étiquette du groupe en haut à gauche, et liseré de sa couleur tout autour de l'écran.
template <typename S>
static void dessinerEtiquette(S& c, const Etiquette& e, bool lisere) {
  if (!e.active) return;
  if (lisere) for (int k = 0; k < 4; k++) c.drawRoundRect(k, k, W - 2 * k, H - 2 * k, 20 - k, e.couleur);
  String nom = couper(P16, e.nom, 220);
  int lw = largeurTexte(P16, nom.c_str()), x = 22, y = 16, h = 30;
  c.fillRoundRect(x, y, lw + 44, h, h / 2, melange(0, e.couleur, 55));
  c.fillCircle(x + 16, y + h / 2, 6, e.couleur);
  ecrire(c, P16, nom.c_str(), x + 30, y + 21, melange(e.couleur, couleur565(0xffffff), 120));
}

// Petit écran d'information (démarrage, WiFi…)
template <typename S>
static void ecranInfo(S& c, const char* ligne1, const char* ligne2, float t) {
  c.fillScreen(TFT_BLACK);
  dessinerFantome(c, 120, 110 + lroundf(sinf(t * 4) * 4), 10, ((int)floorf(t * 4)) % 2);
  ecrire(c, P26, ligne1, 250, 150, couleur565(0xffffff));
  ecrire(c, P22, ligne2, 250, 190, couleur565(0x8e8e93));
}
