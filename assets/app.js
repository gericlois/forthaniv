// Four Years of Us — gallery script
// Loads photos.json, renders a book-style album with page-flip nav,
// plus an optional grid view. Lightbox for full-size viewing.

(() => {
  'use strict';

  // ---------- config ----------
  const ANNIV_DATE = new Date('2022-05-01T00:00:00');
  const NEXT_ANNIV = new Date('2026-05-01T00:00:00');
  const SLIDESHOW_MS = 2000;       // book auto-flip interval
  const FLIP_MS = 700;             // page-flip animation length
  const PAGE_SIZE = 60;            // grid view: tiles per batch

  // ---------- state ----------
  let allPhotos = [];           // full manifest
  let order = [];               // current display order (indexes into allPhotos)
  let bookSpread = 0;           // 0-based; page indices = bookSpread*2, bookSpread*2 + 1
  let isFlipping = false;
  let slideshowTimer = null;
  let viewMode = 'book';        // 'book' | 'grid'
  let renderedCount = 0;        // for grid view
  let currentLightbox = -1;     // index in `order` while lightbox is open
  let lightboxFromGrid = false;
  let photosFolderAvailable = false;  // detected on init; if false, fall back to thumbs

  // Returns the URL for a full-size photo, falling back to the thumbnail
  // if the `photos/` folder isn't deployed.
  function fullPhotoUrl(p) {
    if (!p) return '';
    return photosFolderAvailable ? `photos/${p.full}` : `thumbs/${p.thumb}`;
  }

  // ---------- el refs ----------
  const $ = (id) => document.getElementById(id);
  const photoCount = $('photoCount');
  const heroBg = $('heroBg');
  const heroYears = $('heroYears');
  const counter = $('counter');

  const bookEl = $('book');
  const galleryEl = $('gallery');
  const bookLoading = $('bookLoading');
  const bookClosedEl = $('bookClosed');
  const bookStage = $('bookStage');
  const bookProgress = $('bookProgress');
  const bookTip = $('bookTip');
  const bookSpreadEl = $('bookSpread');
  const pageLeft = $('pageLeft');
  const pageRight = $('pageRight');
  const contentLeft = $('contentLeft');
  const contentRight = $('contentRight');
  const captionLeft = $('captionLeft');
  const captionRight = $('captionRight');
  const numLeft = $('numLeft');
  const numRight = $('numRight');
  const bookPageNum = $('bookPageNum');
  const bookPageTotal = $('bookPageTotal');
  const bookPrev = $('bookPrev');
  const bookNext = $('bookNext');

  const grid = $('grid');
  const gridEnd = $('gridEnd');
  const mosaicEl = $('mosaic');
  const mosaicGrid = $('mosaicGrid');

  const lightbox = $('lightbox');
  const lbImg = $('lbImg');
  const lbCount = $('lbCount');
  const lbStage = $('lbStage');

  const isMobile = () => window.matchMedia('(max-width: 768px)').matches;
  const pagesPerSpread = () => isMobile() ? 1 : 2;

  // ---------- page layouts (dense collage variants) ----------
  // Each layout: cols x rows grid; tiles is array of [colSpan, rowSpan].
  // grid-auto-flow: dense will pack tiles into the grid.
  // Layouts hold 12-16 photos each so the album compresses to under 100 pages.
  const ones = (n) => Array.from({ length: n }, () => [1, 1]);
  const PAGE_LAYOUTS = [
    // 12 photos — 4x3 grid
    { cols: 4, rows: 3, tiles: ones(12) },
    // 15 photos — 5x3 grid
    { cols: 5, rows: 3, tiles: ones(15) },
    // 16 photos — 4x4 grid
    { cols: 4, rows: 4, tiles: ones(16) },
    // 13 photos — feature 2x2 + 12 thumbs in 4x4
    { cols: 4, rows: 4, tiles: [[2,2], ...ones(12)] },
    // 11 photos — wide banner + 10 thumbs in 5x3
    { cols: 5, rows: 3, tiles: [[5,1], ...ones(10)] },
    // 12 photos — two 2x2 features + 10 thumbs in 6x3
    { cols: 6, rows: 3, tiles: [[2,2], [2,2], ...ones(10)] },
    // 14 photos — tall feature 2x3 + 12 thumbs in 5x3
    { cols: 5, rows: 3, tiles: [[2,3], ...ones(12)] },
    // 13 photos — top banner + 12 thumbs in 4x4
    { cols: 4, rows: 4, tiles: [[4,1], ...ones(12)] },
  ];

  // ---------- counter / years ----------
  function updateCounter() {
    const now = new Date();
    if (now < NEXT_ANNIV) {
      const diffMs = NEXT_ANNIV - now;
      const days = Math.floor(diffMs / 86400000);
      const hours = Math.floor((diffMs % 86400000) / 3600000);
      const mins = Math.floor((diffMs % 3600000) / 60000);
      counter.textContent = `${days}d  ${hours}h  ${mins}m  until May 1`;
    } else {
      const totalDays = Math.floor((now - ANNIV_DATE) / 86400000);
      counter.textContent = `${totalDays.toLocaleString()} days together`;
    }
  }
  function updateHeroYears() {
    heroYears.textContent = `${ANNIV_DATE.getFullYear()} — ${(new Date()).getFullYear()}`;
  }

  // ---------- shuffle ----------
  function shuffle(arr) {
    const a = arr.slice();
    for (let i = a.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [a[i], a[j]] = [a[j], a[i]];
    }
    return a;
  }

  // ---------- BOOK: rendering ----------
  // The full letter — first page of the book.
  const LETTER_FULL = `From the first heart on your story, to more hearts that came, and to more stories that we will create. From the first time you laughed at something silly I said, to the long drives, the quiet mornings, and every ordinary day made better by being with you. Four years in, and I still find new reasons to choose you. Some of these photos you'll remember; some you might not — that's kind of the point. Turn the pages slowly. Here's to the chapters already written, and to every page we haven't gotten to yet.`;

  // Half of the letter — last page of the book.
  const LETTER_HALF = `Four years in, and I still find new reasons to choose you. Here's to the chapters already written, and to every page we haven't gotten to yet.`;

  // Letter split into phrases — cycled across the collage pages so the love note
  // unfolds as you flip through the album.
  const LETTER_PHRASES = [
    "From the first heart on your story,",
    "to more hearts that came,",
    "and to more stories that we will create.",
    "From the first time you laughed at something silly I said,",
    "to the long drives,",
    "the quiet mornings,",
    "and every ordinary day made better by being with you.",
    "Four years in,",
    "and I still find new reasons to choose you.",
    "Some of these photos you'll remember;",
    "some you might not — that's kind of the point.",
    "Turn the pages slowly.",
    "Here's to the chapters already written,",
    "and to every page we haven't gotten to yet.",
  ];

  // bookPages: array of either
  //   { type: 'collage', layoutIdx, photoIdxs[] }
  //   { type: 'text',    kind: 'intro' | 'outro' }
  let bookPages = [];

  function buildBookPages() {
    bookPages = [];
    // First page: opening dedication
    bookPages.push({ type: 'text', kind: 'intro' });

    let offset = 0;
    let layoutCursor = 0;
    while (offset < order.length) {
      const layoutIdx = layoutCursor % PAGE_LAYOUTS.length;
      const layout = PAGE_LAYOUTS[layoutIdx];
      const need = layout.tiles.length;
      const photoIdxs = order.slice(offset, offset + need);
      bookPages.push({ type: 'collage', layoutIdx, photoIdxs });
      offset += need;
      layoutCursor++;
    }

    // Last page: closing reprise
    bookPages.push({ type: 'text', kind: 'outro' });
  }

  function totalSpreads() {
    return Math.max(1, Math.ceil(bookPages.length / pagesPerSpread()));
  }

  function renderPage(side, pageIdx) {
    const pageEl = side === 'left' ? pageLeft : pageRight;
    const contentEl = side === 'left' ? contentLeft : contentRight;
    const captionEl = side === 'left' ? captionLeft : captionRight;
    const numEl = side === 'left' ? numLeft : numRight;

    contentEl.innerHTML = '';
    contentEl.style.gridTemplateColumns = '';
    contentEl.style.gridTemplateRows = '';
    captionEl.textContent = '';
    pageEl.classList.remove('is-empty', 'is-text');

    if (pageIdx >= bookPages.length || pageIdx < 0) {
      pageEl.classList.add('is-empty');
      numEl.textContent = '';
      return;
    }

    const page = bookPages[pageIdx];

    // Text pages (intro / outro)
    if (page.type === 'text') {
      pageEl.classList.add('is-text');
      numEl.textContent = String(pageIdx + 1);
      if (page.kind === 'intro') {
        contentEl.innerHTML = `
          <div class="tp-mark">&#10084;</div>
          <p class="tp-script">to my favorite person,</p>
          <div class="tp-divider"></div>
          <p class="tp-body">${LETTER_FULL}</p>
          <p class="tp-sign">&mdash; always yours</p>
        `;
      } else {
        contentEl.innerHTML = `
          <div class="tp-mark">&#10084;</div>
          <p class="tp-body">${LETTER_HALF}</p>
          <div class="tp-divider"></div>
          <p class="tp-sign">&mdash; always yours</p>
        `;
      }
      return;
    }

    // Collage pages
    const layout = PAGE_LAYOUTS[page.layoutIdx];
    numEl.textContent = String(pageIdx + 1);
    if (page.caption) captionEl.textContent = page.caption;

    contentEl.style.gridTemplateColumns = `repeat(${layout.cols}, 1fr)`;
    contentEl.style.gridTemplateRows = `repeat(${layout.rows}, 1fr)`;

    page.photoIdxs.forEach((photoIdx, i) => {
      if (photoIdx == null || allPhotos[photoIdx] == null) return;
      const p = allPhotos[photoIdx];
      const [colSpan, rowSpan] = layout.tiles[i];

      const tile = document.createElement('div');
      tile.className = 'page-tile';
      tile.style.gridColumn = `span ${colSpan}`;
      tile.style.gridRow = `span ${rowSpan}`;

      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      img.src = `thumbs/${p.thumb}`;

      tile.appendChild(img);
      tile.addEventListener('click', (e) => {
        e.stopPropagation();
        const orderIdx = order.indexOf(photoIdx);
        if (orderIdx >= 0) openLightbox(orderIdx, false);
      });
      contentEl.appendChild(tile);
    });
  }

  function renderSpread() {
    const total = totalSpreads();
    bookSpread = Math.max(0, Math.min(bookSpread, total - 1));

    const per = pagesPerSpread();
    const basePage = bookSpread * per;

    if (per === 1) {
      pageLeft.style.display = 'none';
      renderPage('right', basePage);
    } else {
      pageLeft.style.display = '';
      renderPage('left', basePage);
      renderPage('right', basePage + 1);
    }

    bookPageNum.textContent = String(bookSpread + 1);
    bookPageTotal.textContent = String(total);
    bookPrev.disabled = (bookSpread === 0);
    bookNext.disabled = (bookSpread >= total - 1);

    preloadNeighbors();
  }

  function preloadNeighbors() {
    const per = pagesPerSpread();
    [-1, 1, 2].forEach(off => {
      const sIdx = bookSpread + off;
      if (sIdx < 0 || sIdx >= totalSpreads()) return;
      for (let k = 0; k < per; k++) {
        const pageIdx = sIdx * per + k;
        if (pageIdx < 0 || pageIdx >= bookPages.length) continue;
        const pg = bookPages[pageIdx];
        if (pg.type !== 'collage') continue;
        pg.photoIdxs.forEach(photoIdx => {
          if (photoIdx != null && allPhotos[photoIdx]) {
            const pre = new Image();
            pre.src = `thumbs/${allPhotos[photoIdx].thumb}`;
          }
        });
      }
    });
  }

  function flipPage(direction) {
    // direction: 'next' or 'prev'
    if (isFlipping) return;
    const total = totalSpreads();
    if (direction === 'next' && bookSpread >= total - 1) return;
    if (direction === 'prev' && bookSpread === 0) return;

    isFlipping = true;
    const targetSpread = bookSpread + (direction === 'next' ? 1 : -1);

    bookSpreadEl.classList.remove('is-in-next', 'is-in-prev');
    bookSpreadEl.classList.add(direction === 'next' ? 'is-out-next' : 'is-out-prev');

    setTimeout(() => {
      bookSpread = targetSpread;
      renderSpread();
      bookSpreadEl.classList.remove('is-out-next', 'is-out-prev');
      bookSpreadEl.classList.add(direction === 'next' ? 'is-in-next' : 'is-in-prev');
      setTimeout(() => {
        bookSpreadEl.classList.remove('is-in-next', 'is-in-prev');
        isFlipping = false;
      }, 290);
    }, 290);
  }

  function jumpToSpread(target) {
    const total = totalSpreads();
    bookSpread = Math.max(0, Math.min(target, total - 1));
    renderSpread();
  }

  // ---------- BOOK: open from closed cover ----------
  let bookOpened = false;

  function openClosedBook() {
    if (bookOpened) return;
    bookOpened = true;
    bookClosedEl.classList.add('opening');

    // Kick off music synchronously while the click gesture is fresh —
    // browsers require user-gesture context for audio playback.
    playMusic();

    // After cover-open animation, hide closed book and enter fullscreen
    setTimeout(() => {
      bookClosedEl.hidden = true;
      bookClosedEl.classList.remove('opening');
      bookStage.hidden = false;
      bookProgress.hidden = false;
      bookTip.hidden = false;
      enterBookFullscreen();
      // Give the user a beat to take in the first spread, then start flipping
      setTimeout(startBookAutoflip, 1800);
    }, 950);
  }

  // ---------- Music (YouTube IFrame API) ----------
  // INDEX_SONG plays on the homepage; BOOK_SONG kicks in once the book is opened.
  const INDEX_SONG_ID = 'orU-h3eX-Gc';
  const BOOK_SONG_ID  = 'RqfkE_Lw6U8';
  const SONG_START_S  = 10; // skip past the intro

  let ytPlayer = null;
  let ytReady = false;
  let musicMuted = false;      // we want unmuted, but browser may force-mute autoplay
  let currentSongId = INDEX_SONG_ID;
  let firstGestureUnmuted = false;

  function loadYouTubeAPI() {
    if (window.YT && window.YT.Player) return;
    const tag = document.createElement('script');
    tag.src = 'https://www.youtube.com/iframe_api';
    document.head.appendChild(tag);
  }

  function updateMusicButton() {
    const btn = $('musicToggle');
    if (!btn) return;
    const ic_on = btn.querySelector('.ic-on');
    const ic_off = btn.querySelector('.ic-off');
    if (musicMuted) {
      btn.classList.remove('is-playing');
      if (ic_on) ic_on.hidden = true;
      if (ic_off) ic_off.hidden = false;
      btn.title = 'Play music';
      btn.setAttribute('aria-label', 'Unmute music');
    } else {
      btn.classList.add('is-playing');
      if (ic_on) ic_on.hidden = false;
      if (ic_off) ic_off.hidden = true;
      btn.title = 'Mute music';
      btn.setAttribute('aria-label', 'Mute music');
    }
  }

  // Global callback the YouTube API invokes once loaded
  window.onYouTubeIframeAPIReady = function () {
    ytPlayer = new YT.Player('ytPlayer', {
      height: '1',
      width: '1',
      videoId: INDEX_SONG_ID,
      playerVars: {
        autoplay: 1,                    // muted autoplay is browser-allowed
        mute: 1,
        controls: 0,
        loop: 1,
        playlist: INDEX_SONG_ID,        // required for loop on a single video
        modestbranding: 1,
        rel: 0,
        iv_load_policy: 3,
        playsinline: 1,
        fs: 0,
        start: SONG_START_S,
      },
      events: {
        onReady: () => {
          ytReady = true;
          // Show the toggle so the user can see (and tap) the music control
          const btn = $('musicToggle');
          if (btn) btn.hidden = false;
          musicMuted = true;
          updateMusicButton();
        },
        onStateChange: (e) => {
          if (e.data === 0) {
            // ENDED
            if (currentSongId === BOOK_SONG_ID) {
              // The book's song ran out — let the album rest on its final spread.
              stopBookAutoflip();
            } else {
              // INDEX song — keep looping while the user is on the cover.
              try { ytPlayer.seekTo(SONG_START_S, true); ytPlayer.playVideo(); } catch (err) {}
            }
          } else if (e.data === 1) {
            // PLAYING — once the BOOK song actually starts, recompute auto-flip interval
            // so the page-turn cadence finishes exactly when the song does.
            if (currentSongId === BOOK_SONG_ID && slideshowTimer) {
              resyncAutoflipToMusic();
            }
          }
        },
      },
    });
  };

  function ensureSong(songId) {
    currentSongId = songId;
    if (!ytReady || !ytPlayer) return;
    try {
      // load + autoplay the new track, skipping the intro
      ytPlayer.loadVideoById({ videoId: songId, startSeconds: SONG_START_S });
    } catch (e) {}
  }

  function playMusic() {
    // Called when the closed book is opened — switch to BOOK song and unmute.
    const btn = $('musicToggle');
    if (btn) btn.hidden = false;
    if (currentSongId !== BOOK_SONG_ID) {
      ensureSong(BOOK_SONG_ID);
    }
    if (ytReady && ytPlayer) {
      try {
        ytPlayer.unMute();
        ytPlayer.playVideo();
      } catch (e) {}
    }
    musicMuted = false;
    updateMusicButton();
  }

  function toggleMusic() {
    if (!ytReady || !ytPlayer) return;
    if (musicMuted) {
      try { ytPlayer.unMute(); ytPlayer.playVideo(); } catch (e) {}
      musicMuted = false;
    } else {
      try { ytPlayer.mute(); } catch (e) {}
      musicMuted = true;
    }
    firstGestureUnmuted = true;
    updateMusicButton();
  }

  // Unmute on the first user gesture so the index song goes audible.
  function forceUnmuteOnFirstGesture() {
    if (firstGestureUnmuted) return;
    firstGestureUnmuted = true;
    if (ytReady && ytPlayer) {
      try {
        ytPlayer.unMute();
        ytPlayer.playVideo();
      } catch (e) {}
    }
    musicMuted = false;
    updateMusicButton();
  }
  ['pointerdown', 'click', 'touchstart', 'keydown'].forEach(ev => {
    document.addEventListener(ev, forceUnmuteOnFirstGesture, { capture: true, once: true });
  });


  // ---------- BOOK: fullscreen ----------
  function isBookFullscreen() {
    return bookEl.classList.contains('is-fullscreen');
  }

  function setExpandIcon(isFs) {
    const btn = $('btnExpand');
    if (!btn) return;
    btn.setAttribute('aria-label', isFs ? 'Exit fullscreen' : 'Open fullscreen');
    btn.title = isFs ? 'Exit fullscreen' : 'Open fullscreen';
    const ex = btn.querySelector('.icon-expand');
    const co = btn.querySelector('.icon-collapse');
    if (ex) ex.hidden = isFs;
    if (co) co.hidden = !isFs;
  }

  function enterBookFullscreen() {
    bookEl.classList.add('is-fullscreen');
    document.body.style.overflow = 'hidden';
    setExpandIcon(true);
    // Try real browser fullscreen too — silently fall back if blocked
    const req = bookEl.requestFullscreen
      || bookEl.webkitRequestFullscreen
      || bookEl.msRequestFullscreen;
    if (req) {
      try {
        const p = req.call(bookEl);
        if (p && p.catch) p.catch(() => {});
      } catch (e) { /* ignore */ }
    }
    // re-render so the spread re-fits the bigger area
    renderSpread();
  }

  function exitBookFullscreen() {
    bookEl.classList.remove('is-fullscreen');
    document.body.style.overflow = '';
    setExpandIcon(false);
    const fsEl = document.fullscreenElement
      || document.webkitFullscreenElement
      || document.msFullscreenElement;
    if (fsEl) {
      const exit = document.exitFullscreen
        || document.webkitExitFullscreen
        || document.msExitFullscreen;
      if (exit) {
        try {
          const p = exit.call(document);
          if (p && p.catch) p.catch(() => {});
        } catch (e) { /* ignore */ }
      }
    }
    renderSpread();
  }

  function toggleBookFullscreen() {
    if (isBookFullscreen()) exitBookFullscreen();
    else enterBookFullscreen();
  }

  // Sync state if browser exits fullscreen via Esc / OS chrome
  ['fullscreenchange', 'webkitfullscreenchange', 'msfullscreenchange'].forEach(ev => {
    document.addEventListener(ev, () => {
      const fsEl = document.fullscreenElement
        || document.webkitFullscreenElement
        || document.msFullscreenElement;
      if (!fsEl && isBookFullscreen()) {
        // user pressed Esc — exit our overlay too
        bookEl.classList.remove('is-fullscreen');
        document.body.style.overflow = '';
        setExpandIcon(false);
        renderSpread();
      }
    });
  });

  // ---------- BOOK: auto-flip slideshow ----------
  function computeAutoflipInterval() {
    // Aim to finish the book exactly when the song ends.
    let interval = SLIDESHOW_MS;
    try {
      if (currentSongId === BOOK_SONG_ID && ytPlayer && ytPlayer.getDuration) {
        const dur = ytPlayer.getDuration() || 0;
        const cur = ytPlayer.getCurrentTime ? (ytPlayer.getCurrentTime() || 0) : 0;
        const remainingSec = Math.max(0, dur - cur);
        const remainingSpreads = Math.max(1, totalSpreads() - bookSpread - 1);
        if (dur > 0 && remainingSpreads > 0) {
          interval = (remainingSec * 1000) / remainingSpreads;
          // sanity clamp so a weird duration can't break the slideshow
          interval = Math.max(700, Math.min(interval, 6000));
        }
      }
    } catch (e) {}
    return interval;
  }

  function startBookAutoflip() {
    stopBookAutoflip();
    const interval = computeAutoflipInterval();
    slideshowTimer = setInterval(() => {
      if (bookSpread >= totalSpreads() - 1) { stopBookAutoflip(); return; }
      flipPage('next');
    }, interval);
    $('btnSlideshow').classList.add('is-active');
    $('btnSlideshow').querySelector('span').textContent = 'Pause';
  }
  function resyncAutoflipToMusic() {
    if (!slideshowTimer) return; // only resync if currently auto-flipping
    clearInterval(slideshowTimer);
    const interval = computeAutoflipInterval();
    slideshowTimer = setInterval(() => {
      if (bookSpread >= totalSpreads() - 1) { stopBookAutoflip(); return; }
      flipPage('next');
    }, interval);
  }
  function stopBookAutoflip() {
    if (slideshowTimer) { clearInterval(slideshowTimer); slideshowTimer = null; }
    $('btnSlideshow').classList.remove('is-active');
    $('btnSlideshow').querySelector('span').textContent = 'Auto flip';
  }
  function toggleAutoflip() {
    if (slideshowTimer) stopBookAutoflip(); else startBookAutoflip();
  }

  // ---------- GRID view ----------
  const tileObserver = new IntersectionObserver((entries) => {
    entries.forEach((entry) => {
      if (entry.isIntersecting) {
        const t = entry.target;
        t.classList.add('in');
        const img = t.querySelector('img');
        if (img && img.dataset.src && !img.src) img.src = img.dataset.src;
        tileObserver.unobserve(t);
      }
    });
  }, { rootMargin: '300px 0px' });

  const loadMoreSentinel = document.createElement('div');
  loadMoreSentinel.style.cssText = 'height: 1px; width: 100%;';
  const loadMoreObserver = new IntersectionObserver((entries) => {
    if (entries[0].isIntersecting && renderedCount < order.length) {
      renderGridBatch();
      grid.parentNode.insertBefore(loadMoreSentinel, gridEnd);
    }
  }, { rootMargin: '600px 0px' });

  function renderGridBatch() {
    const start = renderedCount;
    const end = Math.min(start + PAGE_SIZE, order.length);
    const frag = document.createDocumentFragment();

    for (let i = start; i < end; i++) {
      const photoIdx = order[i];
      const p = allPhotos[photoIdx];
      if (!p) continue;

      const tile = document.createElement('div');
      tile.className = 'tile';

      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      img.style.aspectRatio = `${p.width || 1} / ${p.height || 1}`;
      img.dataset.src = `thumbs/${p.thumb}`;

      const overlay = document.createElement('div');
      overlay.className = 'tile-overlay';
      const heart = document.createElement('div');
      heart.className = 'tile-heart';
      heart.innerHTML = '&#10084;';

      tile.appendChild(img);
      tile.appendChild(overlay);
      tile.appendChild(heart);
      tile.addEventListener('click', () => openLightbox(i, true));
      frag.appendChild(tile);
    }
    grid.appendChild(frag);
    renderedCount = end;
    grid.querySelectorAll('.tile:not(.observed)').forEach(t => {
      t.classList.add('observed');
      tileObserver.observe(t);
    });
    if (renderedCount >= order.length) gridEnd.hidden = false;
  }

  function resetGrid() {
    renderedCount = 0;
    grid.innerHTML = '';
    gridEnd.hidden = true;
    if (loadMoreSentinel.parentNode) loadMoreSentinel.parentNode.removeChild(loadMoreSentinel);
    if (viewMode === 'grid') {
      renderGridBatch();
      grid.parentNode.insertBefore(loadMoreSentinel, gridEnd);
      loadMoreObserver.observe(loadMoreSentinel);
    }
  }

  // ---------- view switching ----------
  function setView(mode) {
    if (mode === viewMode) return;
    viewMode = mode;
    ['book', 'mosaic', 'grid'].forEach(m => {
      const btn = $('view' + m[0].toUpperCase() + m.slice(1));
      if (btn) {
        btn.classList.toggle('is-active', mode === m);
        btn.setAttribute('aria-selected', mode === m);
      }
    });

    bookEl.hidden = (mode !== 'book');
    mosaicEl.hidden = (mode !== 'mosaic');
    galleryEl.hidden = (mode !== 'grid');

    if (mode === 'grid' && renderedCount === 0) resetGrid();
    if (mode === 'book') renderSpread();
    if (mode === 'mosaic' && mosaicGrid.children.length === 0) renderMosaic();
  }

  // ---------- MOSAIC / collage ----------
  const MOSAIC_COUNT = 100;
  const SIZE_CLASSES = [
    { cls: 's-1x1', weight: 50 },
    { cls: 's-2x1', weight: 14 },
    { cls: 's-1x2', weight: 14 },
    { cls: 's-2x2', weight: 13 },
    { cls: 's-3x2', weight: 5 },
    { cls: 's-2x3', weight: 3 },
    { cls: 's-3x3', weight: 1 },
  ];

  function pickSize() {
    const total = SIZE_CLASSES.reduce((s, c) => s + c.weight, 0);
    let r = Math.random() * total;
    for (const c of SIZE_CLASSES) {
      r -= c.weight;
      if (r <= 0) return c.cls;
    }
    return SIZE_CLASSES[0].cls;
  }

  function renderMosaic() {
    if (allPhotos.length === 0) return;
    mosaicGrid.innerHTML = '';

    const count = Math.min(MOSAIC_COUNT, allPhotos.length);
    const picks = shuffle(allPhotos.map((_, i) => i)).slice(0, count);

    const frag = document.createDocumentFragment();
    picks.forEach((photoIdx, i) => {
      const p = allPhotos[photoIdx];
      if (!p) return;

      const tile = document.createElement('div');
      // Bias size by orientation so tall photos get tall tiles, wide photos get wide tiles
      const isPortrait = (p.height || 1) > (p.width || 1) * 1.15;
      const isLandscape = (p.width || 1) > (p.height || 1) * 1.15;
      let cls = pickSize();
      if (cls === 's-2x1' && isPortrait) cls = 's-1x2';
      else if (cls === 's-1x2' && isLandscape) cls = 's-2x1';
      else if (cls === 's-3x2' && isPortrait) cls = 's-2x3';
      else if (cls === 's-2x3' && isLandscape) cls = 's-3x2';

      tile.className = 'mosaic-tile ' + cls;
      tile.style.animationDelay = `${(i / count) * 0.6}s`;

      const img = document.createElement('img');
      img.loading = 'lazy';
      img.decoding = 'async';
      img.alt = '';
      img.src = `thumbs/${p.thumb}`;
      tile.appendChild(img);

      tile.addEventListener('click', () => {
        const orderIdx = order.indexOf(photoIdx);
        if (orderIdx >= 0) openLightbox(orderIdx, true);
      });
      frag.appendChild(tile);
    });
    mosaicGrid.appendChild(frag);
  }

  // ---------- LIGHTBOX ----------
  function openLightbox(orderIdx, fromGrid) {
    currentLightbox = orderIdx;
    lightboxFromGrid = !!fromGrid;
    // If the book is in browser-fullscreen, only its subtree renders.
    // Move the lightbox into bookEl so it can appear above.
    const fsEl = document.fullscreenElement
      || document.webkitFullscreenElement
      || document.msFullscreenElement;
    if (fsEl === bookEl && lightbox.parentElement !== bookEl) {
      bookEl.appendChild(lightbox);
    }
    lightbox.hidden = false;
    document.body.style.overflow = 'hidden';
    showLightboxImg();
  }
  function showLightboxImg() {
    const photoIdx = order[currentLightbox];
    const p = allPhotos[photoIdx];
    if (!p) return;
    lbImg.src = fullPhotoUrl(p);
    lbImg.alt = '';
    lbCount.textContent = `${currentLightbox + 1} of ${order.length}`;
    [-1, 1].forEach(off => {
      const n = currentLightbox + off;
      if (n >= 0 && n < order.length) {
        const np = allPhotos[order[n]];
        if (np) { const pre = new Image(); pre.src = fullPhotoUrl(np); }
      }
    });
  }
  function closeLightbox() {
    lightbox.hidden = true;
    document.body.style.overflow = '';
    stopLightboxSlideshow();
    lbImg.removeAttribute('src');
    // Restore lightbox to body if we moved it under the book for fullscreen
    if (lightbox.parentElement !== document.body) {
      document.body.appendChild(lightbox);
    }
  }
  function nextLightbox() {
    currentLightbox = (currentLightbox + 1) % order.length;
    showLightboxImg();
  }
  function prevLightbox() {
    currentLightbox = (currentLightbox - 1 + order.length) % order.length;
    showLightboxImg();
  }
  let lbSlideshow = null;
  function startLightboxSlideshow() {
    stopLightboxSlideshow();
    lbSlideshow = setInterval(nextLightbox, 3500);
    $('lbPlayIcon').innerHTML = '<rect x="6" y="5" width="4" height="14"/><rect x="14" y="5" width="4" height="14"/>';
  }
  function stopLightboxSlideshow() {
    if (lbSlideshow) {
      clearInterval(lbSlideshow);
      lbSlideshow = null;
      $('lbPlayIcon').innerHTML = '<polygon points="5 3 19 12 5 21 5 3"></polygon>';
    }
  }
  function toggleLightboxSlideshow() {
    if (lbSlideshow) stopLightboxSlideshow(); else startLightboxSlideshow();
  }

  // ---------- shuffle action ----------
  function reshuffle() {
    order = shuffle(allPhotos.map((_, i) => i));
    bookSpread = 0;
    renderedCount = 0;
    grid.innerHTML = '';
    gridEnd.hidden = true;
    buildBookPages();
    if (viewMode === 'book') renderSpread();
    else if (viewMode === 'grid') resetGrid();
    else if (viewMode === 'mosaic') renderMosaic();
  }

  // ---------- HERO rotating background ----------
  function startHeroRotation() {
    if (allPhotos.length === 0) return;
    const picks = shuffle(allPhotos.map((_, i) => i)).slice(0, 8);
    let i = 0;
    const swap = () => {
      const p = allPhotos[picks[i % picks.length]];
      const url = fullPhotoUrl(p);
      const pre = new Image();
      pre.onload = () => {
        heroBg.style.backgroundImage = `url("${url}")`;
        heroBg.style.opacity = '1';
      };
      pre.src = url;
      i++;
    };
    swap();
    setInterval(swap, 7000);
  }

  // ---------- events ----------
  function bindEvents() {
    // toolbar
    $('btnShuffle').addEventListener('click', reshuffle);
    $('btnSlideshow').addEventListener('click', () => {
      if (viewMode === 'book') toggleAutoflip();
      else openLightbox(0, true);
    });
    $('viewBook').addEventListener('click', () => setView('book'));
    $('viewMosaic').addEventListener('click', () => setView('mosaic'));
    $('viewGrid').addEventListener('click', () => setView('grid'));
    $('btnMosaicShuffle').addEventListener('click', renderMosaic);
    $('btnExpand').addEventListener('click', toggleBookFullscreen);
    bookClosedEl.addEventListener('click', openClosedBook);
    $('musicToggle').addEventListener('click', toggleMusic);

    // book nav
    bookPrev.addEventListener('click', () => flipPage('prev'));
    bookNext.addEventListener('click', () => flipPage('next'));
    $('bpFirst').addEventListener('click', () => jumpToSpread(0));
    $('bpLast').addEventListener('click', () => jumpToSpread(totalSpreads() - 1));

    // (collage tiles handle their own clicks; the page itself has no click)

    // lightbox controls
    $('lbClose').addEventListener('click', closeLightbox);
    $('lbPrev').addEventListener('click', prevLightbox);
    $('lbNext').addEventListener('click', nextLightbox);
    $('lbPlay').addEventListener('click', toggleLightboxSlideshow);
    lbStage.addEventListener('click', (e) => {
      if (e.target === lbStage) closeLightbox();
    });

    // keyboard
    document.addEventListener('keydown', (e) => {
      if (!lightbox.hidden) {
        if (e.key === 'Escape') closeLightbox();
        else if (e.key === 'ArrowRight') nextLightbox();
        else if (e.key === 'ArrowLeft') prevLightbox();
        else if (e.key === ' ') { e.preventDefault(); toggleLightboxSlideshow(); }
        return;
      }
      if (viewMode === 'book' && !bookEl.hidden) {
        if (e.key === 'ArrowRight') flipPage('next');
        else if (e.key === 'ArrowLeft') flipPage('prev');
        else if (e.key === 'Home') jumpToSpread(0);
        else if (e.key === 'End') jumpToSpread(totalSpreads() - 1);
        else if (e.key === ' ') { e.preventDefault(); toggleAutoflip(); }
        else if (e.key === 'Escape' && isBookFullscreen()) exitBookFullscreen();
        else if ((e.key === 'f' || e.key === 'F') && !e.ctrlKey && !e.metaKey) toggleBookFullscreen();
      }
    });

    // touch swipe — book + lightbox
    bindSwipe(bookSpreadEl, (dir) => {
      if (dir === 'left') flipPage('next');
      else if (dir === 'right') flipPage('prev');
    });
    bindSwipe(lbStage, (dir) => {
      if (dir === 'left') nextLightbox();
      else if (dir === 'right') prevLightbox();
    });

    // re-render on resize crossing the desktop/mobile breakpoint
    let lastIsMobile = isMobile();
    window.addEventListener('resize', () => {
      const m = isMobile();
      if (m !== lastIsMobile) {
        lastIsMobile = m;
        // remap so we stay on roughly the same page
        const beforePage = bookSpread * (m ? 2 : 1);
        bookSpread = Math.floor(beforePage / (m ? 1 : 2));
        renderSpread();
      }
    });
  }

  function bindSwipe(el, onDir) {
    let sx = 0, sy = 0, t = 0;
    el.addEventListener('touchstart', (e) => {
      const t0 = e.changedTouches[0];
      sx = t0.clientX; sy = t0.clientY; t = Date.now();
    }, { passive: true });
    el.addEventListener('touchend', (e) => {
      const t1 = e.changedTouches[0];
      const dx = t1.clientX - sx;
      const dy = t1.clientY - sy;
      const dt = Date.now() - t;
      if (dt > 800) return;
      if (Math.abs(dx) > 50 && Math.abs(dx) > Math.abs(dy)) {
        onDir(dx < 0 ? 'left' : 'right');
      }
    }, { passive: true });
  }

  // ---------- init ----------
  async function loadManifest() {
    try {
      const res = await fetch('photos.json', { cache: 'no-store' });
      if (!res.ok) throw new Error('manifest fetch failed: ' + res.status);
      return await res.json();
    } catch (err) {
      console.error(err);
      return [];
    }
  }

  // Probe whether the `photos/` folder is deployed. If a HEAD on the first
  // photo 404s (or fails outright), we fall back to thumbs everywhere.
  async function detectPhotosAvailable(manifest) {
    if (!manifest || !manifest.length) return false;
    const sample = manifest[0];
    if (!sample || !sample.full) return false;
    try {
      const res = await fetch('photos/' + encodeURIComponent(sample.full), { method: 'HEAD' });
      return res.ok;
    } catch (e) {
      return false;
    }
  }

  async function init() {
    updateHeroYears();
    updateCounter();
    setInterval(updateCounter, 60000);

    bindEvents();

    const manifest = await loadManifest();
    allPhotos = Array.isArray(manifest) ? manifest : [];

    if (allPhotos.length === 0) {
      bookLoading.innerHTML = `
        <div class="loader" style="opacity:0.4"></div>
        <p>The album is still being prepared…<br/>
        <span style="font-size:14px;font-style:normal;opacity:0.7">Run <code>npm run build</code> to generate photos.</span></p>
      `;
      photoCount.textContent = '0';
      return;
    }

    photoCount.textContent = allPhotos.length.toLocaleString();
    order = allPhotos.map((_, i) => i);
    buildBookPages();

    // Probe whether the full-size photos folder is deployed; if not we'll
    // use thumbs everywhere (lightbox + hero rotation).
    photosFolderAvailable = await detectPhotosAvailable(allPhotos);

    // Show the closed book first; the spread renders when it's opened.
    bookLoading.style.display = 'none';
    bookClosedEl.hidden = false;
    renderSpread(); // pre-render so the spread is ready behind the cover

    // Pre-load the YouTube IFrame API so the song can start instantly on click
    loadYouTubeAPI();

    startHeroRotation();
  }

  if (document.readyState === 'loading') {
    document.addEventListener('DOMContentLoaded', init);
  } else {
    init();
  }
})();
