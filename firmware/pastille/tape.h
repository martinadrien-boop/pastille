#pragma once
// Petite tape sur la pastille → message suivant.
// L'accéléromètre QMI8658 est déjà sur la carte Waveshare. Ses broches I2C ne sont pas écrites
// dans la doc : si BROCHE_SDA / BROCHE_SCL valent -1, on essaie les broches libres de la carte.
#include <Wire.h>
#include "config.h"

namespace tape {
static uint8_t adresse = 0;
static float base = 1.0f;          // force mesurée au repos (environ 1 g)
static uint32_t derniere = 0;

static bool ecrireReg(uint8_t reg, uint8_t v) {
  Wire.beginTransmission(adresse); Wire.write(reg); Wire.write(v); return Wire.endTransmission() == 0;
}
static bool lireRegs(uint8_t reg, uint8_t* out, uint8_t n) {
  Wire.beginTransmission(adresse); Wire.write(reg);
  if (Wire.endTransmission(false) != 0) return false;
  if (Wire.requestFrom((int)adresse, (int)n) != n) return false;
  for (uint8_t i = 0; i < n; i++) out[i] = Wire.read();
  return true;
}
// Cherche la puce (registre 0x00 = 0x05) sur une paire de broches.
static bool essayer(int sda, int scl) {
  Wire.end();
  if (!Wire.begin(sda, scl, 400000)) return false;
  for (uint8_t a : {0x6B, 0x6A}) {
    adresse = a; uint8_t id = 0;
    if (lireRegs(0x00, &id, 1) && id == 0x05) return true;
  }
  adresse = 0;
  return false;
}
static bool demarrer() {
#if TAPE_ACTIVE
  bool ok = false;
  if (BROCHE_SDA >= 0 && BROCHE_SCL >= 0) ok = essayer(BROCHE_SDA, BROCHE_SCL);
  else {
    const int libres[] = {7, 15, 42};  // broches que l'écran n'utilise pas
    for (int a : libres) { for (int b : libres) if (a != b && (ok = essayer(a, b))) { Serial.printf("Accéléromètre : SDA %d, SCL %d\n", a, b); break; } if (ok) break; }
  }
  if (!ok) { Serial.println("Accéléromètre introuvable : la tape est coupée."); return false; }
  ecrireReg(0x60, 0xB0); delay(20);      // remise à zéro
  ecrireReg(0x02, 0x40);                 // lecture de plusieurs registres d'affilée
  ecrireReg(0x03, 0x15);                 // ± 4 g, environ 250 mesures par seconde
  ecrireReg(0x08, 0x01);                 // accéléromètre seul
  delay(30);
  return true;
#else
  return false;
#endif
}
// À appeler souvent (dans loop) : vrai une fois par tape.
static bool detecter() {
  if (!adresse) return false;
  uint8_t d[6];
  if (!lireRegs(0x35, d, 6)) return false;
  float x = (int16_t)(d[0] | (d[1] << 8)) / 8192.0f, y = (int16_t)(d[2] | (d[3] << 8)) / 8192.0f, z = (int16_t)(d[4] | (d[5] << 8)) / 8192.0f;
  float f = sqrtf(x * x + y * y + z * z);
  float ecart = fabsf(f - base);
  base += (f - base) * 0.02f;            // suit doucement la gravité
  uint32_t t = millis();
  if (ecart > TAPE_SEUIL && t - derniere > 700) { derniere = t; return true; }
  return false;
}
}  // namespace tape
