// Faux LovyanGFX + faux Arduino, juste assez pour faire tourner dessin.h sur un ordinateur
// et comparer le rendu avec l'aperçu de l'app.
#pragma once
#include <algorithm>
#include <cmath>
#include <cstdint>
#include <cstdio>
#include <cstring>
#include <string>
#include <vector>
using std::max;
using std::min;

struct String {
  std::string s;
  String() {}
  String(const char* c) : s(c ? c : "") {}
  String(const std::string& c) : s(c) {}
  String(int v) : s(std::to_string(v)) {}
  String(long v) : s(std::to_string(v)) {}
  String(unsigned v) : s(std::to_string(v)) {}
  size_t length() const { return s.size(); }
  const char* c_str() const { return s.c_str(); }
  char operator[](size_t i) const { return s[i]; }
  String substring(size_t a, size_t b) const { return String(s.substr(a, b - a)); }
  bool operator==(const char* o) const { return s == o; }
  bool operator==(const String& o) const { return s == o.s; }
  bool operator!=(const char* o) const { return s != o; }
  String operator+(const String& o) const { return String(s + o.s); }
  String operator+(const char* o) const { return String(s + o); }
  friend String operator+(const char* a, const String& b) { return String(std::string(a) + b.s); }
};
#define TFT_BLACK 0x0000
#define TFT_WHITE 0xFFFF
static size_t strlcpy_(char* d, const char* s, size_t n) { size_t l = strlen(s); if (n) { size_t k = l < n - 1 ? l : n - 1; memcpy(d, s, k); d[k] = 0; } return l; }
#define strlcpy strlcpy_

struct LGFX_Sprite {
  int w = 0, h = 0;
  std::vector<uint16_t> px;
  int cx0 = 0, cy0 = 0, cx1 = 1 << 20, cy1 = 1 << 20;
  float pvx = 0, pvy = 0;
  bool createSprite(int W, int H) { w = W; h = H; px.assign(W * H, 0); return true; }
  int width() const { return w; }
  int height() const { return h; }
  void setClipRect(int x, int y, int W, int H) { cx0 = x; cy0 = y; cx1 = x + W; cy1 = y + H; }
  void clearClipRect() { cx0 = cy0 = 0; cx1 = cy1 = 1 << 20; }
  void drawPixel(int x, int y, uint16_t c) { if (x >= max(0, cx0) && y >= max(0, cy0) && x < min(w, cx1) && y < min(h, cy1)) px[y * w + x] = c; }
  uint16_t readPixel(int x, int y) const { return (x >= 0 && y >= 0 && x < w && y < h) ? px[y * w + x] : 0; }
  void fillScreen(uint16_t c) { std::fill(px.begin(), px.end(), c); }
  void fillRect(int x, int y, int W, int H, uint16_t c) { for (int j = y; j < y + H; j++) for (int i = x; i < x + W; i++) drawPixel(i, j, c); }
  static bool inRound(float x, float y, int X, int Y, int W, int H, float r) {
    float cx = x < X + r ? X + r : x > X + W - r ? X + W - r : x, cy = y < Y + r ? Y + r : y > Y + H - r ? Y + H - r : y;
    return (x - cx) * (x - cx) + (y - cy) * (y - cy) <= r * r;
  }
  void fillRoundRect(int x, int y, int W, int H, int r, uint16_t c) { for (int j = y; j < y + H; j++) for (int i = x; i < x + W; i++) if (inRound(i + .5f, j + .5f, x, y, W, H, r)) drawPixel(i, j, c); }
  void drawRoundRect(int x, int y, int W, int H, int r, uint16_t c) {
    for (int j = y; j < y + H; j++) for (int i = x; i < x + W; i++) if (inRound(i + .5f, j + .5f, x, y, W, H, r) && !inRound(i + .5f, j + .5f, x + 1, y + 1, W - 2, H - 2, std::max(0, r - 1))) drawPixel(i, j, c);
  }
  void fillCircle(int x, int y, int r, uint16_t c) { for (int j = -r; j <= r; j++) for (int i = -r; i <= r; i++) if (i * i + j * j <= r * r) drawPixel(x + i, y + j, c); }
  void pushSprite(LGFX_Sprite* d, int x, int y, uint16_t transp) const { for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) { uint16_t c = px[j * w + i]; if (c != transp) d->drawPixel(x + i, y + j, c); } }
  void pushSprite(LGFX_Sprite* d, int x, int y) const { for (int j = 0; j < h; j++) for (int i = 0; i < w; i++) d->drawPixel(x + i, y + j, px[j * w + i]); }
  void setPivot(float x, float y) { pvx = x; pvy = y; }
  void pushRotateZoom(LGFX_Sprite* d, float x, float y, float, float zx, float zy, uint16_t transp) const {
    int x0 = (int)floorf(x - pvx * zx), y0 = (int)floorf(y - pvy * zy), x1 = (int)ceilf(x + (w - pvx) * zx), y1 = (int)ceilf(y + (h - pvy) * zy);
    for (int j = y0; j < y1; j++) for (int i = x0; i < x1; i++) {
      int sx = (int)floorf((i + 0.5f - x) / zx + pvx), sy = (int)floorf((j + 0.5f - y) / zy + pvy);
      if (sx < 0 || sy < 0 || sx >= w || sy >= h) continue;
      uint16_t c = px[sy * w + sx]; if (c != transp) d->drawPixel(i, j, c);
    }
  }
};
