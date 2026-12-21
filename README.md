# NutriLens AI — Local-First Food Analyzer & Calorie Deficit PWA

**NutriLens AI** is a zero-build, mobile-first Progressive Web App (PWA) for snapping food photos, analyzing calories and macros with Google Gemini's free-tier multimodal models, and tracking your daily calorie deficit.

**100% Local Data:** All goals, TDEE profiles, and daily meal logs stay strictly on your device in `localStorage`. Only the compressed meal photo/note is sent directly to the Gemini API when you tap **Analyze**.

## Features

- **100% Local On-Device Storage**
  - All calorie targets, macro splits, and date-keyed meal logs live locally in `localStorage`.
  - Built-in JSON **Export / Import** for manual backups.
- **Direct Gemini Multimodal Food Analyzer**
  - Paste a free API key from [Google AI Studio](https://aistudio.google.com/apikey) in Settings.
  - Supports current free-tier fast multimodal models: `gemini-3.8-flash` (default), `gemini-3.5-flash-lite`, `gemini-3.6-flash`, and rolling `gemini-flash-latest` / `gemini-flash-lite-latest` aliases — plus a **Refresh live models** button in Settings to query Google's `/v1beta/models` endpoint directly.
  - Opens a built-in **Rear-Camera-First Live Viewfinder** (`getUserMedia` with `facingMode: { exact: "environment" }`) so Android Chrome & iOS Safari always default to the back camera, with a Flip Lens toggle, native camera fallback, and photo gallery picker.
  - Resizes and compresses photos client-side on an HTML5 `<canvas>` (max width `1024px`, JPEG `0.8` quality) before upload.
  - Interactive **Review Bottom Sheet** with `0.5x`, `1x`, `1.5x`, `2x` portion multipliers, inline item editing, confidence badge, and actionable deficit tip.
- **Garmin Connect Exercise Sync & Dynamic Calorie Budget**
  - Connects to Garmin's official **Personal API** (`connect.garmin.com` → Account Settings → Personal API Key) via a stateless `/api/garmin` Vercel Function (zero server storage) to pull daily active calories, BMR/total burn, and step counts.
  - Supports 3 calorie-adjustment modes: **Add 100% Active kcal**, **Add 50% Active kcal (Conservative)**, or **Garmin Total Burn − Deficit** (avoids double-counting with TDEE), plus quick manual exercise entry.
- **Daily Calorie Deficit & Macro Dashboard**
  - Mifflin-St Jeor BMR/TDEE calculator with `-300`, `-500`, `-750` kcal/day deficit presets and auto-balancing Protein/Carbs/Fat sliders.
  - Animated circular SVG calorie ring, horizontal macro bars, date switcher (Yesterday / Today / Calendar picker), and swipe-left or tap-to-delete meal logs grouped by Breakfast, Lunch, Dinner, and Snacks.

## Project Structure

```text
Nutrition-AI/
├── index.html          # Mobile-first PWA shell & views
├── manifest.json       # Web App Manifest (standalone, portrait, icons)
├── sw.js               # Service Worker (cache-first UI, network-first Gemini API)
├── styles.css          # Mobile-first responsive dark/light theme styles
├── app.js              # Main app entrypoint & event orchestration
├── js/
│   ├── config.js       # Constants, defaults, date helpers
│   ├── calculator.js   # Mifflin-St Jeor TDEE & macro calculations
│   ├── state.js        # LocalStorage state store & JSON import/export
│   ├── gemini.js       # Canvas compressor, Gemini REST API & demo analyzer
│   └── ui.js           # Dashboard renderer, swipe gestures & review sheet
└── icons/
    ├── favicon.svg
    ├── icon-192.png
    ├── icon-512.png
    ├── icon-maskable-512.png
    └── apple-touch-icon.png
```

## Deploy to Vercel (Recommended for Mobile PWA)

This repo includes [vercel.json](./vercel.json) with proper PWA headers (`manifest.json` MIME type, `sw.js` `no-cache`/`Service-Worker-Allowed`, and camera permissions).

1. Go to [vercel.com/new](https://vercel.com/new) and import this GitHub repository.
2. Leave **Framework Preset** as **Other** and **Build Command** empty (zero-build static PWA).
3. Click **Deploy** — Vercel provides automatic HTTPS so Android Chrome's **Install app** prompt and iOS Safari **Add to Home Screen** offline caching work out of the box.

## Run Locally

```bash
python3 -m http.server 8088 --bind 0.0.0.0
```

Open `http://localhost:8088` on your computer (or `http://<your-mac-ip>:8088` on your phone; note Android Chrome requires HTTPS such as Vercel for PWA installation).
