// Build script: converts HEIC -> JPG, generates thumbnails, writes photos.json
// Usage: node build/build.js
// Re-runs are idempotent — already-processed files are skipped.

const fs = require('fs');
const path = require('path');
const sharp = require('sharp');
const heicConvert = require('heic-convert');

const ROOT = path.resolve(__dirname, '..');
const SRC_DIR = path.join(ROOT, 'AnnivPhotos');
const PHOTO_DIR = path.join(ROOT, 'photos');
const THUMB_DIR = path.join(ROOT, 'thumbs');
const MANIFEST = path.join(ROOT, 'photos.json');

const THUMB_WIDTH = 480;
const FULL_MAX_WIDTH = 1920;
const FULL_QUALITY = 82;
const THUMB_QUALITY = 75;

const HEIC_EXT = new Set(['.heic']);
const RASTER_EXT = new Set(['.jpg', '.jpeg', '.png', '.webp', '.gif']);

function ensureDir(p) {
  if (!fs.existsSync(p)) fs.mkdirSync(p, { recursive: true });
}

function safeName(name) {
  return name.replace(/[^a-zA-Z0-9_.()-]/g, '_');
}

async function processOne(file) {
  const ext = path.extname(file).toLowerCase();
  const base = path.basename(file, path.extname(file));
  const safeBase = safeName(base);
  const srcPath = path.join(SRC_DIR, file);

  // Output names — always JPG (browser-friendly), webp/gif kept as-is for animation
  let fullName, thumbName;
  if (ext === '.gif') {
    fullName = safeBase + '.gif';
    thumbName = safeBase + '.jpg';
  } else if (ext === '.webp') {
    fullName = safeBase + '.webp';
    thumbName = safeBase + '.jpg';
  } else {
    fullName = safeBase + '.jpg';
    thumbName = safeBase + '.jpg';
  }

  const fullPath = path.join(PHOTO_DIR, fullName);
  const thumbPath = path.join(THUMB_DIR, thumbName);

  const fullExists = fs.existsSync(fullPath);
  const thumbExists = fs.existsSync(thumbPath);
  if (fullExists && thumbExists) {
    // already processed — read meta from existing thumb so manifest is complete
    const meta = await sharp(thumbPath).metadata();
    return {
      full: fullName,
      thumb: thumbName,
      width: meta.width || THUMB_WIDTH,
      height: meta.height || THUMB_WIDTH,
      orig: file,
      skipped: true,
    };
  }

  try {
    let inputBuffer;

    if (HEIC_EXT.has(ext)) {
      const raw = fs.readFileSync(srcPath);
      inputBuffer = await heicConvert({
        buffer: raw,
        format: 'JPEG',
        quality: 0.9,
      });
    } else {
      inputBuffer = fs.readFileSync(srcPath);
    }

    // Generate full-size (resized to max width)
    if (!fullExists) {
      if (ext === '.gif') {
        // preserve GIF animation
        fs.copyFileSync(srcPath, fullPath);
      } else if (ext === '.webp') {
        // keep webp full as-is
        fs.copyFileSync(srcPath, fullPath);
      } else {
        await sharp(inputBuffer, { failOn: 'none' })
          .rotate() // honor EXIF orientation
          .resize({ width: FULL_MAX_WIDTH, withoutEnlargement: true })
          .jpeg({ quality: FULL_QUALITY, mozjpeg: true })
          .toFile(fullPath);
      }
    }

    // Generate thumbnail
    if (!thumbExists) {
      await sharp(inputBuffer, { failOn: 'none', animated: false })
        .rotate()
        .resize({ width: THUMB_WIDTH, withoutEnlargement: true })
        .jpeg({ quality: THUMB_QUALITY, mozjpeg: true })
        .toFile(thumbPath);
    }

    // capture image meta for masonry layout
    const meta = await sharp(thumbPath).metadata();

    return {
      full: fullName,
      thumb: thumbName,
      width: meta.width || THUMB_WIDTH,
      height: meta.height || THUMB_WIDTH,
      orig: file,
      skipped: false,
    };
  } catch (err) {
    console.error('  ! failed:', file, '-', err.message);
    return null;
  }
}

(async () => {
  ensureDir(PHOTO_DIR);
  ensureDir(THUMB_DIR);

  const files = fs.readdirSync(SRC_DIR)
    .filter(f => {
      const ext = path.extname(f).toLowerCase();
      return HEIC_EXT.has(ext) || RASTER_EXT.has(ext);
    })
    .sort();

  console.log(`Found ${files.length} source files`);

  // Existing manifest (so we can resume mid-build)
  let manifest = [];
  if (fs.existsSync(MANIFEST)) {
    try { manifest = JSON.parse(fs.readFileSync(MANIFEST, 'utf8')); } catch {}
  }
  const seen = new Set(manifest.map(m => m.orig));

  const startedAt = Date.now();
  let processed = 0, skipped = 0, failed = 0;
  const out = manifest.slice();

  // Process sequentially to keep memory predictable on a 1GB+ batch
  for (let i = 0; i < files.length; i++) {
    const f = files[i];
    if (seen.has(f)) {
      // already in manifest — confirm files exist; if so, skip
      const m = manifest.find(x => x.orig === f);
      if (m && fs.existsSync(path.join(PHOTO_DIR, m.full)) && fs.existsSync(path.join(THUMB_DIR, m.thumb))) {
        skipped++;
        continue;
      }
    }

    const result = await processOne(f);
    if (!result) { failed++; continue; }
    if (result.skipped) { skipped++; }
    else { processed++; }

    // Add or update manifest entry
    const existingIdx = out.findIndex(x => x.orig === f);
    if (existingIdx >= 0) out[existingIdx] = result; else out.push(result);

    if ((processed + skipped) % 25 === 0 || i === files.length - 1) {
      const pct = (((processed + skipped) / files.length) * 100).toFixed(1);
      const elapsed = ((Date.now() - startedAt) / 1000).toFixed(0);
      console.log(`  [${pct}%] processed=${processed} skipped=${skipped} failed=${failed}  (${elapsed}s)`);
      // periodic manifest save so progress survives an interruption
      fs.writeFileSync(MANIFEST, JSON.stringify(out, null, 0));
    }
  }

  // Filter out malformed entries, then sort manifest by original filename
  const clean = out.filter(x => x && typeof x.orig === 'string');
  clean.sort((a, b) => a.orig.localeCompare(b.orig));
  fs.writeFileSync(MANIFEST, JSON.stringify(clean, null, 0));
  out.length = 0;
  out.push(...clean);

  console.log(`\nDone. processed=${processed} skipped=${skipped} failed=${failed}`);
  console.log(`Manifest: ${MANIFEST}  (${out.length} entries)`);
})();
