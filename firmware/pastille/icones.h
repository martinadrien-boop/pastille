#pragma once
// Petits dessins en pixels : fantôme, cœur, trophée, météo. Mêmes motifs que dans l'app (render.js).
static const char* FANTOME[] = {"..XXXX..", ".XXXXXX.", "XXXXXXXX", "XWBXXWBX", "XWWXXWWX", "XXXXXXXX", "XXXXXXXX"};
static const char* COEUR[] = {".XX.XX.", "XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X..."};
static const char* TROPHEE[] = {"XXXXXXX", "XXXXXXX", ".XXXXX.", "..XXX..", "...X...", "..XXX..", ".XXXXX."};
static const char* BALLON[] = {".XXX.", "XXXXX", "XXXXX", "XXXXX", ".XXX.", "..X..", "..S..", "...S.", "..S.."};

struct IconeMeteo { const char* nom; const char* l[9]; };
static const IconeMeteo METEO[] = {
  {"sun", {"....Y....", ".Y.....Y.", "...YYY...", "..YYYYY..", "YYYYYYYYY", "..YYYYY..", "...YYY...", ".Y.....Y.", "....Y...."}},
  {"moon", {"...YYY...", "..YY.....", ".YY......", ".YY......", ".YY......", ".YY......", "..YY.....", "...YYYY..", "........."}},
  {"partly", {".Y..Y....", "..YYY....", "YYYYY....", "..YYWWW..", ".YYWWWWW.", "..WWWWWWW", ".WWWWWWWW", "..WWWWWW.", "........."}},
  {"cloud", {".........", "...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", "WWWWWWWWW", ".WWWWWWW.", ".........", "........."}},
  {"fog", {".........", "GGGGGGG..", ".........", "..GGGGGGG", ".........", "GGGGGGG..", ".........", "..GGGGGGG", "........."}},
  {"rain", {"...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", ".WWWWWWW.", ".B..B..B.", "B..B..B..", ".B..B..B.", "........."}},
  {"snow", {"...WWW...", "..WWWWW..", ".WWWWWWW.", "WWWWWWWWW", ".WWWWWWW.", ".W..W..W.", "..W..W..W", ".W..W..W.", "........."}},
  {"storm", {"...GGG...", "..GGGGG..", ".GGGGGGG.", "GGGGGGGGG", ".GGGLGGG.", "....LL...", "...LL....", "....L....", "........."}},
};

static uint16_t couleurMeteo(char ch) {
  switch (ch) {
    case 'Y': case 'L': return couleur565(0xffd60a);
    case 'W': return couleur565(0xf2f2f7);
    case 'G': return couleur565(0x8e8e93);
    case 'B': return couleur565(0x64d2ff);
  }
  return 0;
}

template <typename S>
static void dessinerFantome(S& c, int x, int y, int s, bool pas) {
  const uint16_t lilas = couleur565(0xb69cff), blanc = couleur565(0xffffff), nuit = couleur565(0x1b1340);
  for (int j = 0; j < 8; j++) {
    const char* row = j < 7 ? FANTOME[j] : (pas ? "XX.XX.XX" : "X.XX.XX.");
    for (int i = 0; i < 8; i++) {
      char ch = row[i];
      if (ch == '.') continue;
      c.fillRect(x + i * s, y + j * s, s, s, ch == 'X' ? lilas : ch == 'W' ? blanc : nuit);
    }
  }
}
template <typename S>
static void dessinerMotif(S& c, const char* const* lignes, int n, int largeur, float x, float y, int s, uint16_t coul) {
  for (int j = 0; j < n; j++)
    for (int i = 0; i < largeur; i++)
      if (lignes[j][i] == 'X') c.fillRect(lroundf(x + i * s), lroundf(y + j * s), s, s, coul);
}
// Comme dessinerMotif, avec la ficelle (S) en gris clair.
template <typename S>
static void dessinerBallon(S& c, float x, float y, int s, uint16_t coul) {
  const uint16_t ficelle = couleur565(0xd0d0d8);
  for (int j = 0; j < 9; j++)
    for (int i = 0; i < 5; i++) {
      char ch = BALLON[j][i];
      if (ch != '.') c.fillRect(lroundf(x + i * s), lroundf(y + j * s), s, s, ch == 'X' ? coul : ficelle);
    }
}
template <typename S>
static void dessinerMeteo(S& c, const String& nom, int x, int y, int s) {
  const IconeMeteo* ic = &METEO[3];
  for (const auto& m : METEO) if (nom == m.nom) ic = &m;
  for (int j = 0; j < 9; j++)
    for (int i = 0; i < 9; i++) {
      char ch = ic->l[j][i];
      if (ch != '.') c.fillRect(x + i * s, y + j * s, s, s, couleurMeteo(ch));
    }
}
