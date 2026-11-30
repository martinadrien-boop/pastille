// Fait tourner le dessin de la pastille sur l'ordinateur et écrit des images .ppm.
// Les images d'entrée (.raw, RGB565) sont préparées par tools/simu.py.
#include <cstdio>
#include <cstdlib>
#include <ctime>
#include "LovyanGFX.hpp"
#include "../pastille/dessin.h"

static bool charger(LGFX_Sprite& s, const std::string& f) {
  FILE* fp = fopen(f.c_str(), "rb"); if (!fp) return false;
  int w = 0, h = 0; if (fread(&w, 4, 1, fp) != 1 || fread(&h, 4, 1, fp) != 1) { fclose(fp); return false; }
  s.createSprite(w, h); size_t n = fread(s.px.data(), 2, w * h, fp); fclose(fp); return n == (size_t)(w * h);
}
static void ecrireImage(const LGFX_Sprite& img, const char* f) {
  FILE* o = fopen(f, "wb"); fprintf(o, "P6 %d %d 255\n", W, H);
  for (uint16_t c : img.px) { fputc((c >> 11) << 3, o); fputc(((c >> 5) & 63) << 2, o); fputc((c & 31) << 3, o); }
  fclose(o);
}

int main(int argc, char** argv) {
  std::string dir = argv[1];
  LGFX_Sprite img; img.createSprite(W, H);
  // 1) Message avec icône, GIF et confettis
  {
    LGFX_Sprite texte, gif, av; Message m;
    charger(texte, dir + "/msg_text.raw"); charger(gif, dir + "/msg_gif.raw"); charger(av, dir + "/avatar.raw");
    FILE* f = fopen((dir + "/msg_lay.txt").c_str(), "r");
    fscanf(f, "%d %d %d %d %d %d %d %d %d %d", &m.tx, &m.ty, &m.bx, &m.by, &m.bw, &m.bh, &m.ax, &m.ay, &m.gx, &m.gy); fclose(f);
    m.id = 7; m.texte = true; m.img = &texte; m.icone = true; m.avatar = &av; m.aGif = true; m.gif = &gif;
    for (auto [anim, t, out] : {std::tuple{"confetti", 0.5f, "/s1.ppm"}, {"ghost", 0.9f, "/s2.ppm"}, {"pop", 3.0f, "/s3.ppm"}}) {
      m.anim = anim; img.fillScreen(0); dessinerMessage(img, m, t); ecrireImage(img, (dir + out).c_str());
    }
  }
  // 2) Rappel
  {
    LGFX_Sprite r, cl; Rappel rp; charger(r, dir + "/rem.raw"); charger(cl, dir + "/cloche.raw"); rp.img = &r;
    img.fillScreen(0); dessinerRappel(img, rp, 0.8f, &cl); ecrireImage(img, (dir + "/s4.ppm").c_str());
  }
  // 3) Sondage fermé, 3 réponses
  {
    LGFX_Sprite q, o[3]; Sondage s;
    charger(q, dir + "/poll_q.raw"); for (int i = 0; i < 3; i++) charger(o[i], dir + "/poll_o" + std::to_string(i) + ".raw");
    s.id = 3; s.n = 3; s.ferme = true; s.par = "Max"; s.parCouleur = couleur565(0x30d158); s.question = &q;
    for (int i = 0; i < 3; i++) s.options[i] = &o[i];
    s.votes[0] = 3; s.votes[1] = 1; s.votes[2] = 0;
    const char* n[] = {"Léa", "Max", "Tom", "Inès"}; uint32_t c[] = {0xff6fb5, 0x30d158, 0xff9f0a, 0x00c7be}; uint8_t op[] = {0, 0, 1, 0};
    for (int i = 0; i < 4; i++) { strlcpy(s.votants[i].initiale, n[i], 5); s.votants[i].couleur = couleur565(c[i]); s.votants[i].opt = op[i]; }
    s.nVotants = 4;
    img.fillScreen(0); dessinerSondage(img, s, 2.0f); ecrireImage(img, (dir + "/s5.ppm").c_str());
  }
  // 4) Repos : tout, horloge seule, messages seuls
  {
    setenv("TZ", "CET-1CEST,M3.5.0,M10.5.0/3", 1); tzset();
    LGFX_Sprite b[3]; Repos r;
    const char* n[] = {"Léa", "Max", "Tom"}; uint32_t c[] = {0xff6fb5, 0x30d158, 0xff9f0a};
    time_t now = 1796060460;  // dimanche 29 novembre 2026, 18:01
    for (int i = 0; i < 3; i++) { charger(b[i], dir + "/idle" + std::to_string(i) + ".raw"); r.msgs[i].n = n[i]; r.msgs[i].couleur = couleur565(c[i]); r.msgs[i].t = now - (i == 0 ? 1200 : i == 1 ? 7200 : 80000); r.msgs[i].img = &b[i]; }
    r.nMsgs = 3; r.meteo = true; r.temp = 6; r.mini = 2; r.maxi = 9; r.icone = "partly"; r.ville = "Lausanne";
    const char* modes[] = {"all", "clock", "msgs"};
    for (int k = 0; k < 3; k++) { r.affichage = modes[k]; img.fillScreen(0); dessinerRepos(img, r, k == 2 ? 12.0f : 2.0f, now); ecrireImage(img, (dir + "/s" + std::to_string(6 + k) + ".ppm").c_str()); }
  }
  // 5) Pluie d'emoji (sans fond) sur une bulle, anniversaire, repos avec compte à rebours
  {
    LGFX_Sprite texte, emo; Message m;
    charger(texte, dir + "/msg_text.raw"); charger(emo, dir + "/emo.raw");
    FILE* f = fopen((dir + "/msg_lay.txt").c_str(), "r");
    fscanf(f, "%d %d %d %d %d %d %d %d", &m.tx, &m.ty, &m.bx, &m.by, &m.bw, &m.bh, &m.ax, &m.ay); fclose(f);
    m.id = 7; m.texte = true; m.img = &texte; m.icone = true; m.anim = "rain"; m.emoji = &emo;
    img.fillScreen(0); dessinerMessage(img, m, 2.4f); ecrireImage(img, (dir + "/s9.ppm").c_str());
    LGFX_Sprite carte; Anniversaire a; charger(carte, dir + "/bday.raw"); a.n = "Inès"; a.img = &carte;
    img.fillScreen(0); dessinerAnniversaire(img, a, 1.3f); ecrireImage(img, (dir + "/s10.ppm").c_str());
    LGFX_Sprite cdi; Repos r; charger(cdi, dir + "/cd.raw");
    r.msgs[0].compte = true; r.msgs[0].jours = 12; r.msgs[0].img = &cdi; r.nMsgs = 1; r.affichage = "all";
    r.meteo = true; r.temp = 6; r.mini = 2; r.maxi = 9; r.icone = "partly"; r.ville = "Lausanne";
    img.fillScreen(0); dessinerRepos(img, r, 2.0f, 1796060460); ecrireImage(img, (dir + "/s11.ppm").c_str());
  }
  // 6) Plusieurs groupes : message avec étiquette et liseré, repos avec le groupe de chaque message
  {
    setenv("TZ", "CET-1CEST,M3.5.0,M10.5.0/3", 1); tzset();
    LGFX_Sprite texte, gif, av; Message m;
    charger(texte, dir + "/msg_text.raw"); charger(gif, dir + "/msg_gif.raw"); charger(av, dir + "/avatar.raw");
    FILE* f = fopen((dir + "/msg_lay.txt").c_str(), "r");
    fscanf(f, "%d %d %d %d %d %d %d %d %d %d", &m.tx, &m.ty, &m.bx, &m.by, &m.bw, &m.bh, &m.ax, &m.ay, &m.gx, &m.gy); fclose(f);
    m.id = 9; m.anim = "ghost"; m.texte = true; m.img = &texte; m.icone = true; m.avatar = &av; m.aGif = true; m.gif = &gif;
    Etiquette e; e.active = true; e.nom = "Nous deux"; e.couleur = couleur565(0xff6fb5);
    img.fillScreen(0); dessinerMessage(img, m, 3.0f); dessinerEtiquette(img, e, true); ecrireImage(img, (dir + "/s12.ppm").c_str());
    LGFX_Sprite b[3]; Repos r;
    const char* n[] = {"Lou", "Max", "Tom"}; uint32_t c[] = {0xff6fb5, 0x30d158, 0xff9f0a};
    const char* g[] = {"Nous deux", "Les potes", "Les potes"}; uint32_t gc[] = {0xff6fb5, 0x0a84ff, 0x0a84ff};
    time_t now = 1796060460;
    for (int i = 0; i < 3; i++) { charger(b[i], dir + "/idle" + std::to_string(i) + ".raw"); r.msgs[i].n = n[i]; r.msgs[i].couleur = couleur565(c[i]); r.msgs[i].t = now - (i == 0 ? 300 : 720 + i * 600); r.msgs[i].img = &b[i];
      r.msgs[i].groupe = g[i]; r.msgs[i].groupeCouleur = couleur565(gc[i]); }
    r.nMsgs = 3; r.meteo = true; r.temp = 4; r.mini = 1; r.maxi = 7; r.icone = "partly"; r.ville = "Lausanne"; r.affichage = "all";
    img.fillScreen(0); dessinerRepos(img, r, 2.0f, now); ecrireImage(img, (dir + "/s13.ppm").c_str());
    r.decalage = 1; img.fillScreen(0); dessinerRepos(img, r, 2.0f, now); ecrireImage(img, (dir + "/s14.ppm").c_str());
  }
  printf("ok\n");
}
