# Pastille

A small magnetic screen for the fridge that shows messages from a group of friends or family.

Everyone in the group writes from their phone. The pastille picks up the newest message and plays it with an animation, a sound and a GIF if there is one. When nothing is new, it shows the time, the weather, upcoming countdowns and the last few messages.

![Pastille, rendered from the real 3D model](boitier/rendu_produit.jpg)

> The app and server run in production. The firmware has only run in a desktop simulation so far and still needs testing on real hardware (see [Status](#status)).

## Features

- **Messages** with 8 animations (ghost, slide, pop, bounce, shake, confetti, rain, hearts), GIFs, built-in stickers and emoji
- **Reminders** (once, daily or weekly) that take over the screen with a bell until someone marks them done
- **Polls** with up to 3 options, voted from the phones
- **Countdowns** and **birthdays**
- **Weather** on the idle screen (Open-Meteo, no API key)
- **Profile icons** and a bubble color per person
- **Several groups on one pastille**: newest first, or taking turns every 12 seconds, each group with its own color tag
- **Phone notifications** for new messages, polls and reminders (Web Push, no third-party service)
- **Tap to skip**: a tap on the pastille shows the next message (built-in accelerometer)
- Installs as an app from the browser, no App Store needed

## How it works

```
 phones (web app) ──▶ Cloudflare Worker ──▶ one Durable Object per group (SQLite)
                                ▲
 pastille (ESP32-S3) ── polls /latest every few seconds
```

- **Server**: one Cloudflare Worker. Each group is a Durable Object with its own small SQLite database, so groups never share data. Old images are cleaned up automatically, and the last 200 messages are kept.
- **App**: a single-page web app served by the same Worker. It can be installed on the home screen and receive notifications.
- **Pastille**: an ESP32-S3 board with a wide 3.16" LCD. It asks the server what to show (reminder, then poll, then new message, then idle screen) and draws it with the same rules as the app's preview.

## Repository layout

| Path | What it is |
| --- | --- |
| `server/` | Sources: `worker.ts` (server), `app.html` + `app.js` (app), `render.js` (screen drawing shared by the app preview and the pastille), `gif.js` (GIF compression and cropping), `stickers/` |
| `pastille-app/` | The deployable Cloudflare project. `src/index.ts` is **generated** from `server/` |
| `firmware/pastille/` | Arduino firmware for the board. Settings live in `config.h` |
| `firmware/simu/` | Desktop simulation of the firmware's drawing code |
| `boitier/` | The case: OpenSCAD model, printable STL and laser-cut front |
| `tools/` | `build.py` (regenerates `pastille-app/src/index.ts`), font, bell, case and simulation generators |
| `test/` | API and end-to-end tests |

## Deploy the app

You need a free Cloudflare account and Node.js 22.18 or later.

```bash
cd pastille-app
npm install
npx cf dev          # try it locally
npx cf auth login
npx cf deploy       # prints your address: https://pastille.<your-subdomain>.workers.dev
```

Open the address on your phone, create a group and share its link with the others.
- **iPhone** (iOS 16.4+): in Safari, tap Share, then "Add to Home Screen". Notifications only work in the installed app.
- **Android**: in Chrome, tap "Install app".

Deploying a new version keeps existing groups and messages. New database columns are added automatically.

After editing anything in `server/`, regenerate the deployable file and run the tests:

```bash
python3 tools/build.py
node --import ./test/register.mjs test/run.mjs
```

## Build the pastille

**Hardware**
- Waveshare ESP32-S3-LCD-3.16
- Optional: a presence sensor (LD2410S or RCWL-0516) on GPIO 44, a passive piezo buzzer on GPIO 43, and a flat 3.7 V LiPo battery (3 mm max) on the MX1.25 connector

**Firmware**
1. Install Arduino IDE and the "esp32 by Espressif Systems" boards package (3.1 or later).
2. Install the LovyanGFX, ArduinoJson (v7) and AnimatedGIF libraries.
3. Open `firmware/pastille/pastille.ino` and fill in `config.h`: Wi-Fi, your app address, and your group code (or your pastille code for several groups).
4. Board settings: ESP32S3 Dev Module, Flash 16 MB, PSRAM "OPI PSRAM", 16M partition, USB CDC On Boot enabled.
5. Plug in the board over USB-C and upload.

> **Do not commit your real `config.h`.** It holds your Wi-Fi password.

**Case**

The case measures 80.2 × 34.2 × 16.4 mm, with a smoked acrylic front (78.2 × 32.2 × 2 mm).
- `boitier/pastille_boitier.stl`: print it in resin (about 10 g).
- `boitier/facade_acrylique.svg`: laser-cut file for the front.
- `boitier/pastille_boitier.scad`: the editable model.

## Status

- **App and server**: deployed and tested, both locally and online.
- **Firmware**: not yet compiled on a real board. All screens were drawn in the desktop simulation and compared with the app preview. Compiling with the real libraries, the network and the display init still need checking. If the screen stays black, copy the LCD init sequence from [Waveshare's Arduino example](https://github.com/waveshareteam/ESP32-S3-LCD-3.16) into `ecran.h`.
- **Accelerometer**: its pins aren't documented, so the firmware scans for them at boot and prints the result to the serial monitor. If the pastille reacts when the fridge door closes, raise `TAPE_SEUIL` in `config.h`.

The code, comments and UI are in French. A French guide is in [LISEZMOI.md](LISEZMOI.md).
