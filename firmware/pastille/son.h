#pragma once
// Les petits sons d'arrivée de message, joués sur un buzzer piézo passif.
// Mêmes notes que dans l'app.
#include <Arduino.h>
#include "config.h"

struct Note { uint16_t freq; uint16_t debut; uint16_t duree; };

static const Note SON_RETRO[] = {{988, 0, 80}, {1319, 90, 80}};
static const Note SON_DOUX[] = {{880, 0, 220}, {1175, 130, 300}};
static const Note SON_FANTOME[] = {{659, 0, 70}, {784, 80, 70}, {1047, 160, 70}, {784, 260, 70}, {1319, 340, 90}};
// Le rappel : trois notes douces, une seule fois quand il apparaît (comme dans l'app).
static const Note SON_RAPPEL[] = {{1319, 0, 300}, {1047, 180, 300}, {1568, 360, 520}};

struct Melodie { const Note* notes; uint8_t n; };

static void tacheSon(void* arg) {
  Melodie* m = (Melodie*)arg;
  uint32_t t0 = millis();
  for (uint8_t i = 0; i < m->n; i++) {
    const Note& note = m->notes[i];
    while (millis() - t0 < note.debut) vTaskDelay(1);
    tone(BROCHE_BUZZER, note.freq);
    vTaskDelay(pdMS_TO_TICKS(note.duree));
    noTone(BROCHE_BUZZER);
  }
  delete m;
  vTaskDelete(nullptr);
}

// type : "retro", "soft", "ghost", "rappel" ou "off"
inline void jouerSon(const String& type) {
  if (BROCHE_BUZZER < 0 || type == "off") return;
  Melodie* m = new Melodie();
  if (type == "soft") *m = {SON_DOUX, 2};
  else if (type == "ghost") *m = {SON_FANTOME, 5};
  else if (type == "rappel") *m = {SON_RAPPEL, 3};
  else *m = {SON_RETRO, 2};
  xTaskCreate(tacheSon, "son", 2048, m, 1, nullptr);
}
