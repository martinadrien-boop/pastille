// ============================================================
//  Pastille : le programme de la carte Waveshare ESP32-S3-LCD-3.16
//  Affiche ce que le serveur demande : un message, un rappel, un sondage ou l'écran de repos.
//
//  Bibliothèques à installer (Arduino IDE > Gérer les bibliothèques) :
//    - LovyanGFX (lovyan03)
//    - ArduinoJson (Benoit Blanchon), version 7
//    - AnimatedGIF (Larry Bank / bitbank2)
//  Carte : « ESP32S3 Dev Module », Flash 16 MB, PSRAM « OPI PSRAM »,
//          Partition « 16M Flash (3MB APP/9.9MB FATFS) », USB CDC On Boot « Enabled ».
// ============================================================
#include <WiFi.h>
#include <WiFiClientSecure.h>
#include <HTTPClient.h>
#include <ArduinoJson.h>
#include <AnimatedGIF.h>
#include <time.h>
#include <sys/time.h>
#include "config.h"
#include "ecran.h"
#include "dessin.h"
#include "son.h"
#include "cloche.h"
#include "tape.h"

static LGFX_Pastille ecran;
static LGFX_Sprite image(&ecran);  // on dessine ici, puis on envoie tout d'un coup à l'écran

static String ecranActuel = "";     // "message", "reminder", "poll", "birthday" ou "idle"
static Message msg;
static Rappel rappel;
static Sondage sondage;
static Repos repos;
static Anniversaire anniv;
static Etiquette etiquette;          // groupe d'où vient ce qui est affiché (plusieurs groupes)
static uint32_t msgMasque = 0;      // message passé d'une tape : on montre l'écran de repos à la place
static String son = "retro";
static bool modeNuit = true;
static uint32_t debutAnim = 0;      // millis() quand l'écran actuel a commencé
static uint32_t dernierAppel = 0;
static uint32_t derniereVue = 0;    // dernière fois qu'on a vu quelqu'un
static bool allume = true;
static bool premierAppel = true;
static int batterieMv = 4200;

// ---------- GIF (message, icône, cloche) ----------
struct Lecteur {
  AnimatedGIF gif;
  LGFX_Sprite* sprite = nullptr;
  uint8_t* donnees = nullptr;   // nullptr pour la cloche, qui est dans la mémoire du programme
  bool aLiberer = true;
  uint32_t prochaine = 0;
  bool ouvert = false;
};
static Lecteur lecteurGif, lecteurIcone, lecteurCloche;

static void* gifAlloue(uint32_t taille) { return ps_malloc(taille); }
static void gifLibere(void* p) { free(p); }

// Appelée par AnimatedGIF pour chaque ligne d'image (déjà assemblée, en RGB565).
static void gifLigne(GIFDRAW* d) {
  Lecteur* l = (Lecteur*)d->pUser;
  if (!l || !l->sprite) return;
  int y = d->iY + d->y;
  if (y >= l->sprite->height() || d->iX >= l->sprite->width()) return;
  int n = min((int)d->iWidth, (int)l->sprite->width() - d->iX);
  l->sprite->pushImage(d->iX, y, n, 1, (const lgfx::swap565_t*)d->pPixels);
}
static void fermer(Lecteur& l) {
  if (l.ouvert) { l.gif.freeFrameBuf(gifLibere); l.gif.close(); l.ouvert = false; }
  if (l.donnees && l.aLiberer) free(l.donnees);
  l.donnees = nullptr;
  if (l.sprite) { l.sprite->deleteSprite(); delete l.sprite; l.sprite = nullptr; }
}
// Ouvre un GIF ; « aLiberer » = le fichier a été téléchargé et sera libéré à la fermeture.
static bool ouvrir(Lecteur& l, uint8_t* data, size_t taille, bool aLiberer) {
  fermer(l);
  l.donnees = data; l.aLiberer = aLiberer;
  if (taille < 10) { fermer(l); return false; }
  int largeur = data[6] | (data[7] << 8), hauteur = data[8] | (data[9] << 8);
  l.sprite = new LGFX_Sprite(&image);
  l.sprite->setPsram(true);
  l.sprite->setColorDepth(16);
  if (!l.sprite->createSprite(max(1, largeur), max(1, hauteur))) { fermer(l); return false; }
  l.sprite->fillScreen(TFT_BLACK);
  l.gif.begin(GIF_PALETTE_RGB565_BE);
  if (!l.gif.open(l.donnees, taille, gifLigne)) { fermer(l); return false; }
  l.gif.setDrawType(GIF_DRAW_COOKED);
  if (l.gif.allocFrameBuf(gifAlloue) != GIF_SUCCESS) { l.gif.close(); fermer(l); return false; }
  l.ouvert = true; l.prochaine = 0;
  return true;
}
static void avancer(Lecteur& l) {
  if (!l.ouvert || millis() < l.prochaine) return;
  int attente = 0;
  if (!l.gif.playFrame(false, &attente, &l)) l.gif.reset();
  l.prochaine = millis() + max(attente, 20);
}

// ---------- Réseau ----------
static WiFiClientSecure client;
// Une pastille à plusieurs groupes (CODE_PASTILLE) ou un seul groupe (CODE_GROUPE).
static String url(const String& chemin) {
  if (strlen(CODE_PASTILLE)) return String(SERVEUR) + "/api/pastilles/" + CODE_PASTILLE + chemin;
  return String(SERVEUR) + "/api/groups/" + CODE_GROUPE + chemin;
}
// Prénom dans l'adresse : les accents et les espaces sont codés (é → %C3%A9).
static String encoder(const char* s) {
  String out; const char* hex = "0123456789ABCDEF";
  for (; *s; s++) { uint8_t c = *s; if (isalnum(c) || c == '-' || c == '_' || c == '.') out += (char)c; else { out += '%'; out += hex[c >> 4]; out += hex[c & 15]; } }
  return out;
}

// Télécharge un fichier (image ou GIF) dans la PSRAM.
static uint8_t* telecharger(const String& adresse, size_t& taille, size_t max) {
  HTTPClient http;
  http.setTimeout(15000);
  if (!http.begin(client, adresse)) return nullptr;
  int code = http.GET();
  int lg = http.getSize();
  if (code != 200 || lg <= 0 || (size_t)lg > max) { http.end(); return nullptr; }
  uint8_t* buf = (uint8_t*)ps_malloc(lg);
  if (!buf) { http.end(); return nullptr; }
  WiFiClient* flux = http.getStreamPtr();
  size_t lu = 0; uint32_t t0 = millis();
  while (lu < (size_t)lg && millis() - t0 < 20000) {
    int dispo = flux->available();
    if (dispo > 0) lu += flux->readBytes(buf + lu, min((size_t)dispo, lg - lu)); else delay(2);
  }
  http.end();
  if (lu != (size_t)lg) { free(buf); return nullptr; }
  taille = lu;
  return buf;
}

// Petites images PNG (texte, bulles, sondage…), gardées en mémoire tant qu'elles servent.
struct Image { uint32_t id = 0; LGFX_Sprite* s = nullptr; uint32_t vu = 0; };
static Image images[14];
static LGFX_Sprite* png(JsonVariant v) {
  if (v.isNull()) return nullptr;
  uint32_t id = v.as<uint32_t>();
  for (auto& im : images) if (im.id == id && im.s) { im.vu = millis(); return im.s; }
  size_t taille = 0;
  uint8_t* d = telecharger(url("/media/" + String(id)), taille, 200 * 1024);
  if (!d || taille < 24) { if (d) free(d); return nullptr; }
  int l = (d[16] << 24) | (d[17] << 16) | (d[18] << 8) | d[19], h = (d[20] << 24) | (d[21] << 16) | (d[22] << 8) | d[23];
  LGFX_Sprite* s = nullptr;
  if (l > 0 && h > 0 && l <= W && h <= H) {
    s = new LGFX_Sprite(&image); s->setPsram(true); s->setColorDepth(16);
    if (s->createSprite(l, h)) { s->fillScreen(TFT_BLACK); s->drawPng(d, taille, 0, 0); } else { delete s; s = nullptr; }
  }
  free(d);
  if (!s) return nullptr;
  Image* place = &images[0];  // on remplace la plus ancienne
  for (auto& im : images) { if (!im.s) { place = &im; break; } if (im.vu < place->vu) place = &im; }
  if (place->s) { place->s->deleteSprite(); delete place->s; }
  place->id = id; place->s = s; place->vu = millis();
  return s;
}
static uint16_t couleurHex(const char* s, uint32_t defaut) { return couleur565(s && s[0] == '#' ? strtoul(s + 1, nullptr, 16) : defaut); }

static bool nuit() {
  struct tm t;
  if (!modeNuit || !getLocalTime(&t, 10)) return false;
  return t.tm_hour >= 22 || t.tm_hour < 7;
}
static void appliquerLuminosite() { ecran.setBrightness(allume ? (nuit() ? LUMINOSITE_NUIT : LUMINOSITE_JOUR) : 0); }
static float maintenant() { return (millis() - debutAnim) / 1000.0f; }

static void lireMessage(JsonVariant m) {
  uint32_t id = m["id"] | 0;
  if (!id || id == msg.id) return;
  fermer(lecteurGif); fermer(lecteurIcone);
  msg = Message();
  msg.id = id;
  msg.anim = (const char*)(m["a"] | "ghost");
  msg.texte = strlen(m["m"] | "") > 0;
  msg.img = png(m["img"]);
  msg.emoji = png(m["emo"]);
  JsonVariant lay = m["lay"];
  if (!lay.isNull()) {
    msg.tx = lay["tx"] | 0; msg.ty = lay["ty"] | 0; msg.bx = lay["bx"] | 0; msg.by = lay["by"] | 0;
    msg.bw = lay["bw"] | (msg.img ? msg.img->width() : 0); msg.bh = lay["bh"] | (msg.img ? msg.img->height() : 0);
    msg.icone = !lay["ax"].isNull(); msg.ax = lay["ax"] | 0; msg.ay = lay["ay"] | 0;
    msg.aGif = !lay["gx"].isNull(); msg.gx = lay["gx"] | 0; msg.gy = lay["gy"] | 0;
  } else if (msg.img) {  // message d'une ancienne version de l'app : on centre
    msg.bw = msg.img->width(); msg.bh = msg.img->height();
    msg.tx = (W - msg.bw) / 2 + 44; msg.ty = (H - msg.bh) / 2;
    msg.icone = true; msg.ax = msg.tx - 88; msg.ay = (H - AV_TAILLE) / 2;
  }
  size_t taille = 0;
  if (!m["gif"].isNull() && msg.aGif) {
    uint8_t* d = telecharger(url("/media/" + String((uint32_t)m["gif"])), taille, 1024 * 1024);
    if (d && ouvrir(lecteurGif, d, taille, true)) msg.gif = lecteurGif.sprite;
  }
  if (!m["av"].isNull() && msg.icone) {
    uint8_t* d = telecharger(url("/media/" + String((uint32_t)m["av"])), taille, 150 * 1024);
    if (d && ouvrir(lecteurIcone, d, taille, true)) msg.avatar = lecteurIcone.sprite;
  }
}
static void lireSondage(JsonVariant p, JsonDocument& doc) {
  uint32_t id = p["id"] | 0;
  if (id != sondage.id) {
    sondage = Sondage();
    sondage.id = id;
    sondage.question = png(p["qimg"]);
    JsonArray oimg = p["oimg"].as<JsonArray>();
    for (int i = 0; i < 3 && i < (int)oimg.size(); i++) sondage.options[i] = png(oimg[i]);
  }
  sondage.n = min(3, (int)p["opts"].as<JsonArray>().size());
  sondage.ferme = !p["closed"].isNull();
  sondage.par = (const char*)(p["by"] | "");
  bool change = false;
  JsonArray cnt = p["counts"].as<JsonArray>();
  for (int i = 0; i < 3; i++) { uint16_t v = i < (int)cnt.size() ? (uint16_t)cnt[i] : 0; if (v != sondage.votes[i]) change = true; sondage.votes[i] = v; }
  if (change) sondage.depuis = maintenant();
  sondage.nVotants = 0;
  for (JsonVariant v : p["voters"].as<JsonArray>()) {
    if (sondage.nVotants >= 16) break;
    Votant& vt = sondage.votants[sondage.nVotants++];
    strlcpy(vt.initiale, v["n"] | "?", sizeof vt.initiale);
    vt.couleur = couleurHex(v["color"] | "", 0x636366); vt.opt = v["opt"] | 0;
  }
  sondage.parCouleur = couleurHex(p["byColor"] | "", 0x636366);
}
static void lireRepos(JsonDocument& doc) {
  JsonVariant i = doc["idle"];
  repos.affichage = (const char*)(i["show"] | "all");
  repos.nombre = i["count"] | 3; repos.duree = i["per"] | 10; repos.heures = i["times"] | true;
  JsonVariant w = doc["weather"];
  if (!w.isNull()) {
    repos.meteo = true; repos.temp = w["temp"] | 0; repos.mini = w["min"] | 0; repos.maxi = w["max"] | 0;
    repos.icone = (const char*)(w["icon"] | "cloud"); repos.ville = (const char*)(w["city"] | "");
  }
  repos.nMsgs = 0;
  for (JsonVariant m : doc["msgs"].as<JsonArray>()) {
    if (repos.nMsgs >= 3) break;
    MessageRepos& r = repos.msgs[repos.nMsgs];
    r = MessageRepos();
    r.n = (const char*)(m["n"] | ""); r.couleur = couleurHex(m["color"] | "", 0x0a84ff);
    r.t = (time_t)((m["t"] | 0ULL) / 1000ULL); r.img = png(m["imgs"]);
    if (!m["tag"].isNull()) { r.groupe = (const char*)(m["tag"]["name"] | ""); r.groupeCouleur = couleurHex(m["tag"]["color"] | "", 0x0a84ff); }
    if (r.img) repos.nMsgs++;
  }
  // Les comptes à rebours passent entre les messages.
  for (JsonVariant cd : doc["countdowns"].as<JsonArray>()) {
    if (repos.nMsgs >= 6) break;
    MessageRepos& r = repos.msgs[repos.nMsgs];
    r = MessageRepos();
    r.compte = true; r.jours = cd["days"] | 0; r.img = png(cd["img"]);
    if (r.img) repos.nMsgs++;
  }
}

// Demande au serveur quoi afficher.
static void verifier() {
  if (WiFi.status() != WL_CONNECTED) return;
  HTTPClient http;
  http.setTimeout(10000);
  if (!http.begin(client, url("/latest?moi=" + encoder(MON_PRENOM)))) return;
  if (http.GET() != 200) { http.end(); return; }
  JsonDocument doc;
  DeserializationError err = deserializeJson(doc, http.getString());
  http.end();
  if (err) return;

  // Si l'heure n'est pas encore réglée par internet, on prend celle du serveur.
  if (time(nullptr) < 1700000000 && !doc["now"].isNull()) { struct timeval tv = {(time_t)((doc["now"] | 0ULL) / 1000ULL), 0}; settimeofday(&tv, nullptr); }

  son = (const char*)(doc["snd"] | "retro");
  modeNuit = doc["night"] | true;
  String nouvel = (const char*)(doc["screen"] | "idle");
  uint32_t avantMsg = msg.id, avantRappel = rappel.actif, avantSondage = sondage.id;

  if (!doc["msg"].isNull()) lireMessage(doc["msg"]);
  if (!doc["reminder"].isNull()) {
    JsonVariant r = doc["reminder"];
    uint32_t id = r["id"] | 0, actif = (uint32_t)((r["active"] | 0ULL) / 1000ULL);
    if (id != rappel.id) { rappel.img = nullptr; }
    rappel.id = id; rappel.actif = actif; rappel.img = png(r["img"]);
  } else rappel.actif = 0;
  if (!doc["poll"].isNull()) lireSondage(doc["poll"], doc);
  if (!doc["birthday"].isNull()) { anniv.n = (const char*)(doc["birthday"]["n"] | ""); anniv.img = png(doc["birthday"]["img"]); }
  lireRepos(doc);
  JsonVariant tg = doc["tag"];
  etiquette.active = !tg.isNull();
  if (etiquette.active) { etiquette.nom = (const char*)(tg["name"] | ""); etiquette.couleur = couleurHex(tg["color"] | "", 0x0a84ff); }

  bool silence = nuit() || premierAppel;
  if (nouvel != ecranActuel) { ecranActuel = nouvel; debutAnim = millis(); }
  if (nouvel == "reminder" && rappel.actif != avantRappel) { debutAnim = millis(); if (!silence) jouerSon("rappel"); }
  // Son seulement pour un vrai nouveau message (pas quand « Chacun son tour » repasse un message déjà vu).
  static uint64_t plusRecent = 0;
  uint64_t tMsg = doc["msg"].isNull() ? 0 : (doc["msg"]["t"] | 0ULL);
  if (nouvel == "message" && msg.id != avantMsg) { debutAnim = millis(); if (!silence && tMsg > plusRecent) jouerSon(son); }
  if (tMsg > plusRecent) plusRecent = tMsg;
  if (nouvel == "poll" && sondage.id != avantSondage) { debutAnim = millis(); sondage.depuis = 0; if (!silence) jouerSon(son); }
  premierAppel = false;
}

// ---------- Présence ----------
static void surveillerPresence() {
  uint32_t t = millis();
  bool quelquun = BROCHE_PRESENCE < 0 || digitalRead(BROCHE_PRESENCE) == HIGH;
  if (quelquun) derniereVue = t;
  bool doitEtreAllume = t - derniereVue < VEILLE_APRES_SECONDES * 1000UL;
  if (doitEtreAllume && !allume) debutAnim = t;  // on rejoue l'animation quand tu entres
  if (doitEtreAllume != allume) { allume = doitEtreAllume; appliquerLuminosite(); }
}
static void lireBatterie() { batterieMv = analogReadMilliVolts(4) * 2; }  // pont diviseur 200k / 200k
static void dessinerBatterieFaible() {
  if (batterieMv > 3450 || batterieMv < 2500) return;  // < 2,5 V : pas de batterie, sur câble
  image.fillRoundRect(W - 44, 12, 28, 14, 3, couleur565(0xff3b30));
  image.fillRect(W - 16, 16, 3, 6, couleur565(0xff3b30));
}

void setup() {
  Serial.begin(115200);
  if (BROCHE_PRESENCE >= 0) pinMode(BROCHE_PRESENCE, INPUT);
  ecran.init();
  ecran.setRotation(1);  // écran à l'horizontale : 820 × 320
  ecran.setBrightness(LUMINOSITE_JOUR);
  image.setPsram(true);
  image.setColorDepth(16);
  image.createSprite(W, H);
  ouvrir(lecteurCloche, (uint8_t*)CLOCHE_GIF, CLOCHE_TAILLE, false);

  WiFi.mode(WIFI_STA);
  WiFi.begin(WIFI_NOM, WIFI_MOT_DE_PASSE);
  uint32_t t0 = millis();
  while (WiFi.status() != WL_CONNECTED && millis() - t0 < 20000) {
    ecranInfo(image, "Pastille", "Connexion au WiFi…", (millis() - t0) / 1000.0f);
    image.pushSprite(&ecran, 0, 0);
    delay(30);
  }
  client.setInsecure();  // prototype : on ne vérifie pas le certificat
  configTzTime(FUSEAU, "pool.ntp.org", "time.google.com");
  derniereVue = millis();
  lireBatterie();
  tape::demarrer();
  verifier();
  dernierAppel = millis();
}

void loop() {
  static uint32_t derniereImage = 0, derniereBatterie = 0, dernierWifi = 0;
  uint32_t t = millis();
  surveillerPresence();

  // Petite tape : on passe au message suivant (et on rallume l'écran).
  static uint32_t derniereTape = 0;
  if (t - derniereTape >= 5) {
    derniereTape = t;
    if (tape::detecter()) {
      derniereVue = t;
      if (!allume) { allume = true; appliquerLuminosite(); }
      else if (ecranActuel == "message" && msg.id != msgMasque) { msgMasque = msg.id; repos.decalage = 1; debutAnim = t; }
      else if (ecranActuel == "idle" || (ecranActuel == "message" && msg.id == msgMasque)) { repos.decalage++; debutAnim = t; }
    }
  }

  uint32_t attente = (allume ? ATTENTE_SECONDES : ATTENTE_VEILLE_SECONDES) * 1000UL;
  if (t - dernierAppel > attente) { verifier(); dernierAppel = millis(); appliquerLuminosite(); }
  if (t - derniereBatterie > 30000) { lireBatterie(); derniereBatterie = t; }
  if (WiFi.status() != WL_CONNECTED && t - dernierWifi > 30000) { WiFi.reconnect(); dernierWifi = t; }

  if (!allume) { delay(50); return; }
  if (t - derniereImage < 33) { delay(1); return; }  // environ 30 images par seconde
  derniereImage = t;

  image.fillScreen(TFT_BLACK);
  float s = maintenant();
  if (ecranActuel == "") ecranInfo(image, "Pastille", WiFi.status() == WL_CONNECTED ? "En attente du serveur" : "Pas de WiFi", s);
  else if (ecranActuel == "reminder") { avancer(lecteurCloche); dessinerRappel(image, rappel, s, lecteurCloche.sprite); dessinerEtiquette(image, etiquette, false); }
  else if (ecranActuel == "poll") { dessinerSondage(image, sondage, s); dessinerEtiquette(image, etiquette, true); }
  else if (ecranActuel == "birthday") { dessinerAnniversaire(image, anniv, s); dessinerEtiquette(image, etiquette, true); }
  else if (ecranActuel == "message" && msg.id != msgMasque) { avancer(lecteurGif); avancer(lecteurIcone); dessinerMessage(image, msg, s); dessinerEtiquette(image, etiquette, true); }
  else dessinerRepos(image, repos, s, time(nullptr));
  dessinerBatterieFaible();
  image.pushSprite(&ecran, 0, 0);
}
