# Four Years of Us

A personal photo album / coffee-table-book website for our 4th anniversary
(May 1, 2026). Closed-book cover, click to open, fullscreen page-flip
album, music sync'd to the auto-flip, plus mosaic + grid views.

## Setup

1. Drop your photos into `AnnivPhotos/` (HEIC / JPG / PNG / GIF / WEBP).
2. Install build deps and convert + generate thumbnails:

   ```bash
   npm install
   npm run build
   ```

   This converts HEIC -> JPG, resizes full-size to 1920px, generates
   480px thumbnails, and writes `photos.json`.

3. Serve the folder over HTTP (so `fetch('photos.json')` works):

   ```bash
   php -S localhost:8080
   # or any other static server
   ```

4. Open <http://localhost:8080>.

## Layout

- `index.html` — page shell: hero, toolbar, book / collage / grid views,
  lightbox, music toggle.
- `assets/style.css` — styling.
- `assets/app.js` — gallery logic, book navigation, page layouts,
  fullscreen, music (YouTube IFrame API).
- `build/build.js` — image conversion + thumbnail generation.
- `AnnivPhotos/`, `photos/`, `thumbs/`, `photos.json` — generated /
  source media (all gitignored — too large for GitHub).
