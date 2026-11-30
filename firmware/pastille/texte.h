#pragma once
// Écrire du texte avec la police intégrée (police.h), avec les accents et un bord adouci.
#include "police.h"

static inline uint16_t couleur565(uint32_t rgb) { return ((rgb >> 8) & 0xF800) | ((rgb >> 5) & 0x07E0) | ((rgb >> 3) & 0x001F); }
static inline uint16_t melange(uint16_t fond, uint16_t coul, uint8_t a) {
  if (a == 255) return coul;
  if (a == 0) return fond;
  uint16_t r = (((coul >> 11) & 31) * a + ((fond >> 11) & 31) * (255 - a)) / 255;
  uint16_t g = (((coul >> 5) & 63) * a + ((fond >> 5) & 63) * (255 - a)) / 255;
  uint16_t b = ((coul & 31) * a + (fond & 31) * (255 - a)) / 255;
  return (r << 11) | (g << 5) | b;
}
static inline uint16_t assombrir(uint16_t c, uint8_t a) { return melange(0, c, a); }

// Lit un caractère UTF-8 et avance.
static uint32_t codeSuivant(const char*& s) {
  uint8_t c = (uint8_t)*s++;
  if (c < 0x80) return c;
  int n = c >= 0xF0 ? 3 : c >= 0xE0 ? 2 : 1;
  uint32_t v = c & (0x3F >> n);
  while (n-- && *s) v = (v << 6) | ((uint8_t)*s++ & 0x3F);
  return v;
}
static const Glyphe* glyphe(const Police& p, uint32_t code) {
  int lo = 0, hi = p.n - 1;
  while (lo <= hi) { int mid = (lo + hi) / 2; if (p.glyphes[mid].code == code) return &p.glyphes[mid]; if (p.glyphes[mid].code < code) lo = mid + 1; else hi = mid - 1; }
  return nullptr;
}
static int largeurTexte(const Police& p, const char* s) {
  int w = 0;
  while (*s) { const Glyphe* g = glyphe(p, codeSuivant(s)); w += g ? g->avance : p.taille / 3; }
  return w;
}
// align : 0 = à gauche de x, 1 = centré sur x. « opacite » sert aux fondus.
template <typename S>
static void ecrire(S& c, const Police& p, const char* s, int x, int base, uint16_t coul, int align = 0, uint8_t opacite = 255) {
  if (align == 1) x -= largeurTexte(p, s) / 2;
  const int W = c.width(), H = c.height();
  while (*s) {
    const Glyphe* g = glyphe(p, codeSuivant(s));
    if (!g) { x += p.taille / 3; continue; }
    const uint8_t* px = p.pixels + g->debut;
    for (int j = 0; j < g->h; j++) {
      int yy = base + g->y + j;
      if (yy < 0 || yy >= H) continue;
      for (int i = 0; i < g->w; i++) {
        uint8_t a = px[j * g->w + i];
        if (!a) continue;
        int xx = x + g->x + i;
        if (xx < 0 || xx >= W) continue;
        if (opacite != 255) a = (uint16_t)a * opacite / 255;
        c.drawPixel(xx, yy, a == 255 ? coul : melange(c.readPixel(xx, yy), coul, a));
      }
    }
    x += g->avance;
  }
}
// Coupe la fin d'un texte pour qu'il tienne dans « largeur » pixels.
static String couper(const Police& p, String s, int largeur) {
  while (s.length() > 1 && largeurTexte(p, s.c_str()) > largeur) {
    int n = s.length() - 1;
    while (n > 0 && ((uint8_t)s[n] & 0xC0) == 0x80) n--;  // ne pas couper un caractère accentué en deux
    s = s.substring(0, n);
  }
  return s;
}
