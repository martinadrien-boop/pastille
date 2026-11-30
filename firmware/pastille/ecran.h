#pragma once
// Écran Waveshare ESP32-S3-LCD-3.16 : 320 × 820, contrôleur ST7701, interface RGB 16 bits.
// Broches relevées sur le schéma Waveshare et confirmées par des projets qui tournent sur cette carte.
#include <LovyanGFX.hpp>
#include <lgfx/v1/platforms/esp32s3/Panel_RGB.hpp>
#include <lgfx/v1/platforms/esp32s3/Bus_RGB.hpp>

// ------------------------------------------------------------------
// Séquence de démarrage du ST7701.
// On part de la séquence standard de LovyanGFX. Si l'écran reste noir,
// clignote ou affiche des couleurs fausses, remplace-la par celle de
// l'exemple officiel Waveshare (dépôt github.com/waveshareteam/ESP32-S3-LCD-3.16,
// dossier examples/arduino, fonction d'init du LCD) : même format
// { commande, nombre d'octets, octets... }, puis 0xFF, 0xFF à la fin.
// Mets PASTILLE_INIT_WAVESHARE à 1 une fois la séquence collée.
// ------------------------------------------------------------------
#define PASTILLE_INIT_WAVESHARE 0

class Panel_Pastille : public lgfx::Panel_ST7701 {
#if PASTILLE_INIT_WAVESHARE
 protected:
  const uint8_t* getInitCommands(uint8_t listno) const override {
    static constexpr uint8_t list0[] = {
      // >>> Colle ici la séquence Waveshare <<<
      0xFF, 0xFF,
    };
    return listno == 0 ? list0 : nullptr;
  }
#endif
};

class LGFX_Pastille : public lgfx::LGFX_Device {
  Panel_Pastille _panel;
  lgfx::Bus_RGB _bus;
  lgfx::Light_PWM _light;

 public:
  LGFX_Pastille() {
    {
      auto cfg = _panel.config();
      cfg.memory_width = 320;
      cfg.memory_height = 820;
      cfg.panel_width = 320;
      cfg.panel_height = 820;
      cfg.offset_x = 0;
      cfg.offset_y = 0;
      cfg.pin_rst = 16;
      _panel.config(cfg);
    }
    {
      auto cfg = _panel.config_detail();
      cfg.pin_cs = 0;    // le schéma dit 42, mais l'exemple Waveshare et les projets qui marchent utilisent 0
      cfg.pin_sclk = 2;
      cfg.pin_mosi = 1;
      cfg.use_psram = 1; // image de l'écran en PSRAM
      _panel.config_detail(cfg);
    }
    {
      auto cfg = _bus.config();
      cfg.panel = &_panel;
      // Bleu B0..B4
      cfg.pin_d0 = GPIO_NUM_21;
      cfg.pin_d1 = GPIO_NUM_5;
      cfg.pin_d2 = GPIO_NUM_45;
      cfg.pin_d3 = GPIO_NUM_48;
      cfg.pin_d4 = GPIO_NUM_47;
      // Vert G0..G5
      cfg.pin_d5 = GPIO_NUM_14;
      cfg.pin_d6 = GPIO_NUM_13;
      cfg.pin_d7 = GPIO_NUM_12;
      cfg.pin_d8 = GPIO_NUM_11;
      cfg.pin_d9 = GPIO_NUM_10;
      cfg.pin_d10 = GPIO_NUM_9;
      // Rouge R0..R4
      cfg.pin_d11 = GPIO_NUM_17;
      cfg.pin_d12 = GPIO_NUM_46;
      cfg.pin_d13 = GPIO_NUM_3;
      cfg.pin_d14 = GPIO_NUM_8;
      cfg.pin_d15 = GPIO_NUM_18;

      cfg.pin_henable = GPIO_NUM_40;
      cfg.pin_vsync = GPIO_NUM_39;
      cfg.pin_hsync = GPIO_NUM_38;
      cfg.pin_pclk = GPIO_NUM_41;
      cfg.freq_write = 16000000;  // 16 à 18 MHz ; baisse à 12 MHz si l'image tremble

      cfg.hsync_polarity = 0;
      cfg.hsync_front_porch = 30;
      cfg.hsync_pulse_width = 6;
      cfg.hsync_back_porch = 30;
      cfg.vsync_polarity = 0;
      cfg.vsync_front_porch = 20;
      cfg.vsync_pulse_width = 40;
      cfg.vsync_back_porch = 20;
      cfg.pclk_idle_high = 1;
      cfg.de_idle_high = 0;
      _bus.config(cfg);
    }
    _panel.setBus(&_bus);
    {
      auto cfg = _light.config();
      cfg.pin_bl = 6;
      cfg.invert = true;  // sur cette carte, le rétroéclairage est inversé
      cfg.freq = 12000;
      cfg.pwm_channel = 7;
      _light.config(cfg);
    }
    _panel.setLight(&_light);
    setPanel(&_panel);
  }
};
