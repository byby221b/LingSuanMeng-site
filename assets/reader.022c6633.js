(function () {
  'use strict';

  var htmlEl = document.documentElement;
  var STORAGE_THEME = 'lsm_theme';
  var STORAGE_ZHIPI = 'lsm_zhipi_v2';
  var STORAGE_FONT = 'lsm_font_rem';
  var STORAGE_LAST = 'lsm_last_chapter';
  var KM = [132,234,126,153,232,80,42,194,182,17,94,166,121,11,249,231];
  var pageMeta = document.body.dataset;

  // 0. Register Service Worker relative to site root (supports GitHub Pages subpaths!)
  if ('serviceWorker' in navigator) {
    window.addEventListener('load', function () {
      var swPath = pageMeta.page === 'chapter' ? '../sw.js' : './sw.js';
      navigator.serviceWorker.register(swPath).catch(function () {});
    });
  }

  // 1. Basic anti-copy / anti-scraping protection (touch scroll & buttons untouched)
  document.addEventListener('copy', function (e) {
    e.preventDefault();
    if (e.clipboardData) {
      try { e.clipboardData.setData('text/plain', ''); } catch (err) {}
    }
  });
  document.addEventListener('cut', function (e) { e.preventDefault(); });
  document.addEventListener('contextmenu', function (e) { e.preventDefault(); });
  document.addEventListener('selectstart', function (e) { e.preventDefault(); });
  document.addEventListener('dragstart', function (e) { e.preventDefault(); });

  // 2. Restore saved preferences (zhipi defaults hidden via lsm_zhipi_v2)
  var savedTheme = localStorage.getItem(STORAGE_THEME);
  if (savedTheme === 'night' || savedTheme === 'paper') {
    htmlEl.setAttribute('data-theme', savedTheme);
  }
  var savedZhipi = localStorage.getItem(STORAGE_ZHIPI);
  htmlEl.setAttribute('data-zhipi', savedZhipi === 'show' ? 'show' : 'hide');

  var fontRem = parseFloat(localStorage.getItem(STORAGE_FONT) || '1.09');
  if (!isNaN(fontRem) && fontRem >= 0.92 && fontRem <= 1.38) {
    htmlEl.style.setProperty('--prose-size', fontRem.toFixed(2) + 'rem');
  } else {
    fontRem = 1.09;
  }

  // 3. Hero image smooth fade-in
  var heroImg = document.getElementById('heroImg');
  if (heroImg) {
    if (heroImg.complete && heroImg.naturalWidth > 0) {
      heroImg.classList.add('is-loaded');
    } else {
      heroImg.addEventListener('load', function () {
        heroImg.classList.add('is-loaded');
      });
    }
  }

  // 4. Smart Deduplicated Prefetch Helper (respects Save-Data & CORS font cache bucket)
  var prefetched = {};
  function prefetchResource(url, asType) {
    if (!url || prefetched[url]) return;
    if (navigator.connection && navigator.connection.saveData) return;
    prefetched[url] = true;
    var link = document.createElement('link');
    link.rel = 'prefetch';
    link.href = url;
    if (asType) link.as = asType;
    if (asType === 'font') link.crossOrigin = 'anonymous';
    document.head.appendChild(link);
  }

  function prefetchChapterBundle(prefix, slug, fontFile, imgFile) {
    if (!slug) return;
    prefetchResource(prefix + 'chapters/' + slug + '.html', 'document');
    if (fontFile) prefetchResource(prefix + 'assets/fonts/' + fontFile, 'font');
    if (imgFile) prefetchResource(prefix + 'assets/illustrations/' + imgFile, 'image');
  }

  // 5. Runtime Invisible Zero-Width Copyright Watermark Generator (zero HTML bloat!)
  function encodeZwWatermark(tag) {
    var out = '\u200d';
    for (var i = 0; i < tag.length; i++) {
      var code = tag.charCodeAt(i) & 127;
      for (var s = 6; s >= 0; s--) {
        out += ((code >> s) & 1) ? '\u200c' : '\u200b';
      }
    }
    return out + '\u200d';
  }

  // 6. Stream Decryptor (RC4-drop-256) + Raw Deflate Decompressor (native + pure-JS RFC1951 fallback)
  function b64ToBytes(b64) {
    var bin = atob(b64.trim());
    var out = new Uint8Array(bin.length);
    for (var i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
    return out;
  }

  function rc4Drop256(key, data) {
    var s = new Uint8Array(256);
    for (var i = 0; i < 256; i++) s[i] = i;
    var j = 0, klen = key.length, tmp;
    for (var i2 = 0; i2 < 256; i2++) {
      j = (j + s[i2] + key[i2 % klen]) & 255;
      tmp = s[i2]; s[i2] = s[j]; s[j] = tmp;
    }
    var a = 0, b = 0;
    for (var d = 0; d < 256; d++) {
      a = (a + 1) & 255;
      b = (b + s[a]) & 255;
      tmp = s[a]; s[a] = s[b]; s[b] = tmp;
    }
    var out = new Uint8Array(data.length);
    for (var n = 0; n < data.length; n++) {
      a = (a + 1) & 255;
      b = (b + s[a]) & 255;
      tmp = s[a]; s[a] = s[b]; s[b] = tmp;
      out[n] = data[n] ^ s[(s[a] + s[b]) & 255];
    }
    return out;
  }

  // Pure-JS RFC 1951 inflate-raw fallback for legacy browsers lacking DecompressionStream
  function inflateRawFallback(src) {
    var pos = 0, bitBuf = 0, bitCnt = 0;
    var out = [], LBASE = [3,4,5,6,7,8,9,10,11,13,15,17,19,23,27,31,35,43,51,59,67,83,99,115,131,163,195,227,258];
    var LEXT = [0,0,0,0,0,0,0,0,1,1,1,1,2,2,2,2,3,3,3,3,4,4,4,4,5,5,5,5,0];
    var DBASE = [1,2,3,4,5,7,9,13,17,25,33,49,65,97,129,193,257,385,513,769,1025,1537,2049,3073,4097,6145,8193,12289,16385,24577];
    var DEXT = [0,0,0,0,1,1,2,2,3,3,4,4,5,5,6,6,7,7,8,8,9,9,10,10,11,11,12,12,13,13];
    var CLORD = [16,17,18,0,8,7,9,6,10,5,11,4,12,3,13,2,14,1,15];

    function bits(n) {
      while (bitCnt < n) { bitBuf |= (src[pos++] || 0) << bitCnt; bitCnt += 8; }
      var v = bitBuf & ((1 << n) - 1);
      bitBuf >>>= n; bitCnt -= n;
      return v;
    }
    function buildTree(lens) {
      var maxL = 0, blCount = [], nextCode = [], map = {};
      for (var i = 0; i < lens.length; i++) {
        var l = lens[i];
        if (l > maxL) maxL = l;
        if (l > 0) blCount[l] = (blCount[l] || 0) + 1;
      }
      var code = 0;
      for (var b = 1; b <= maxL; b++) {
        code = (code + (blCount[b - 1] || 0)) << 1;
        nextCode[b] = code;
      }
      for (var s = 0; s < lens.length; s++) {
        var ln = lens[s];
        if (ln > 0) { map[(ln << 16) | nextCode[ln]++] = s; }
      }
      return { map: map, maxL: maxL };
    }
    function decodeSym(tree) {
      var code = 0;
      for (var l = 1; l <= tree.maxL; l++) {
        code = (code << 1) | bits(1);
        var sym = tree.map[(l << 16) | code];
        if (sym !== undefined) return sym;
      }
      throw new Error('Invalid deflate stream');
    }

    var bfinal = 0;
    while (!bfinal) {
      bfinal = bits(1);
      var btype = bits(2);
      if (btype === 0) {
        bitBuf = 0; bitCnt = 0;
        var len = src[pos] | (src[pos + 1] << 8);
        pos += 4;
        for (var k = 0; k < len; k++) out.push(src[pos++]);
      } else {
        var litTree, distTree;
        if (btype === 1) {
          var fl = [], fd = [];
          for (var i = 0; i <= 143; i++) fl[i] = 8;
          for (var i2 = 144; i2 <= 255; i2++) fl[i2] = 9;
          for (var i3 = 256; i3 <= 279; i3++) fl[i3] = 7;
          for (var i4 = 280; i4 <= 287; i4++) fl[i4] = 8;
          for (var i5 = 0; i5 < 32; i5++) fd[i5] = 5;
          litTree = buildTree(fl); distTree = buildTree(fd);
        } else {
          var hlit = bits(5) + 257, hdist = bits(5) + 1, hclen = bits(4) + 4;
          var clLens = new Array(19).fill(0);
          for (var c = 0; c < hclen; c++) clLens[CLORD[c]] = bits(3);
          var clTree = buildTree(clLens);
          var allLens = [];
          while (allLens.length < hlit + hdist) {
            var sym = decodeSym(clTree);
            if (sym < 16) { allLens.push(sym); }
            else if (sym === 16) { var r = bits(2) + 3, pv = allLens[allLens.length - 1]; while (r--) allLens.push(pv); }
            else if (sym === 17) { var r2 = bits(3) + 3; while (r2--) allLens.push(0); }
            else { var r3 = bits(7) + 11; while (r3--) allLens.push(0); }
          }
          litTree = buildTree(allLens.slice(0, hlit));
          distTree = buildTree(allLens.slice(hlit));
        }
        while (true) {
          var s = decodeSym(litTree);
          if (s < 256) { out.push(s); }
          else if (s === 256) { break; }
          else {
            var li = s - 257;
            var ml = LBASE[li] + bits(LEXT[li]);
            var di = decodeSym(distTree);
            var md = DBASE[di] + bits(DEXT[di]);
            while (ml--) out.push(out[out.length - md]);
          }
        }
      }
    }
    return new Uint8Array(out);
  }

  function inflateRawAsync(compressed) {
    if (typeof DecompressionStream === 'function') {
      try {
        var ds = new DecompressionStream('deflate-raw');
        var writer = ds.writable.getWriter();
        writer.write(compressed);
        writer.close();
        return new Response(ds.readable).arrayBuffer().then(function (ab) {
          return new Uint8Array(ab);
        }).catch(function () {
          return inflateRawFallback(compressed);
        });
      } catch (e) {}
    }
    return Promise.resolve(inflateRawFallback(compressed));
  }

  function decryptPayloadAsync(rawText, volStr, slugStr) {
    var parts = rawText.trim().split('.');
    if (parts.length !== 2) return Promise.resolve(null);
    var nonce = b64ToBytes(parts[0]);
    var ct = b64ToBytes(parts[1]);
    var suffix = '|' + volStr + '|' + slugStr;
    var key = new Uint8Array(nonce.length + KM.length + suffix.length);
    key.set(nonce, 0);
    for (var i = 0; i < KM.length; i++) key[nonce.length + i] = KM[i] ^ 90;
    for (var k = 0; k < suffix.length; k++) key[nonce.length + KM.length + k] = suffix.charCodeAt(k);
    var deflated = rc4Drop256(key, ct);
    return inflateRawAsync(deflated).then(function (rawUtf8) {
      return JSON.parse(new TextDecoder('utf-8').decode(rawUtf8));
    });
  }

  // 7. Hydrate chapter DOM + Strict Font-Load Gate (0.00% garbled flash!)
  function bindFootnoteEvents() {
    document.querySelectorAll('.fn-trigger').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var panelId = btn.getAttribute('data-fn-panel');
        var panel = panelId ? document.getElementById(panelId) : null;
        if (!panel) return;
        var willOpen = !panel.classList.contains('is-open');
        panel.classList.toggle('is-open', willOpen);
        document.querySelectorAll('[data-fn-panel="' + panelId + '"]').forEach(function (t) {
          t.setAttribute('aria-expanded', String(willOpen));
        });
      });
    });

    function highlightAppendix(num) {
      document.querySelectorAll('.appendix-entry').forEach(function (el) {
        el.classList.remove('is-highlighted');
      });
      var entry = document.getElementById('appendix-note-' + num);
      if (entry) entry.classList.add('is-highlighted');
      return entry;
    }

    document.querySelectorAll('[data-jump-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var entry = highlightAppendix(btn.getAttribute('data-jump-note'));
        if (entry) entry.scrollIntoView({ behavior: 'smooth', block: 'center' });
      });
    });

    document.querySelectorAll('[data-highlight-note]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        highlightAppendix(btn.getAttribute('data-highlight-note'));
      });
    });
  }

  function hydrateChapter() {
    var dataEl = document.getElementById('lsm-data');
    var articleEl = document.getElementById('chapterArticle');
    var appendixEl = document.getElementById('appendixSection');
    var loadingEl = document.getElementById('chapterLoading');
    if (!dataEl || !articleEl) return;

    var volStr = dataEl.getAttribute('data-v') || '1';
    var slugStr = dataEl.getAttribute('data-s') || '01';
    var chFontName = 'LsmCh' + slugStr;
    var coreFontUrl = pageMeta.coreFont ? '../assets/fonts/' + pageMeta.coreFont : '';
    var chFontUrl = pageMeta.chFont ? '../assets/fonts/' + pageMeta.chFont : '';

    var NO_BREAK_AFTER = '\u201c\u2018\uff08\u300a\u3010\u300c\u300e([';
    var NO_BREAK_BEFORE = '\uff0c\u3002\u3001\uff01\uff1f\uff1a\uff1b\u201d\u2019\uff09\u300b\u3011\u300d\u300f\u2026\u2014\u00b7,.;:!?)]';
    function isPuaCode(cp) { return cp >= 0xE100 && cp <= 0xF7FF; }
    function isZwCode(cp) { return cp === 0x200B || cp === 0x200C || cp === 0x200D; }

    function addPuaWbr(htmlStr) {
      var tokens = htmlStr.split(/(<[^>]+>|&[a-zA-Z0-9#]+;)/);
      for (var t = 0; t < tokens.length; t += 2) {
        var seg = tokens[t];
        if (!seg || seg.length < 2) continue;
        var out = seg.charAt(0);
        for (var i = 0; i < seg.length - 1; i++) {
          var c1 = seg.charAt(i), c2 = seg.charAt(i + 1);
          var cp1 = c1.charCodeAt(0), cp2 = c2.charCodeAt(0);
          if (
            (isPuaCode(cp1) || isPuaCode(cp2)) &&
            !isZwCode(cp1) && !isZwCode(cp2) &&
            NO_BREAK_AFTER.indexOf(c1) === -1 &&
            NO_BREAK_BEFORE.indexOf(c2) === -1
          ) {
            out += '<wbr>';
          }
          out += c2;
        }
        tokens[t] = out;
      }
      for (var k = 1; k < tokens.length; k += 2) {
        var tag = tokens[k];
        if ((tag === '<span class="lat">' || tag === '<em>' || tag === '<strong>') && k > 0 && tokens[k - 1]) {
          var prevEnd = tokens[k - 1].charAt(tokens[k - 1].length - 1);
          if (isPuaCode(prevEnd.charCodeAt(0)) && NO_BREAK_AFTER.indexOf(prevEnd) === -1) {
            tokens[k] = '<wbr>' + tag;
          }
        } else if ((tag === '</span>' || tag === '</em>' || tag === '</strong>') && k + 1 < tokens.length && tokens[k + 1]) {
          var nextStart = tokens[k + 1].charAt(0);
          if (isPuaCode(nextStart.charCodeAt(0)) && NO_BREAK_BEFORE.indexOf(nextStart) === -1) {
            tokens[k] = tag + '<wbr>';
          }
        }
      }
      return tokens.join('');
    }

    function showRetryState(retryFn) {
      if (!loadingEl) return;
      loadingEl.classList.remove('is-hidden');
      loadingEl.innerHTML = '<button class="veil-retry-btn" type="button" id="btnVeilRetry">字卷加载中断，轻点重试</button>';
      var btn = document.getElementById('btnVeilRetry');
      if (btn) {
        btn.addEventListener('click', function () {
          loadingEl.innerHTML = '<span class="veil-text">展卷中……</span>';
          retryFn(true);
        });
      }
    }

    function verifyFontFace(family, sampleChar, url, isRetry) {
      if (!sampleChar) return Promise.resolve(true);
      if (isRetry && url && typeof FontFace === 'function') {
        var fresh = new FontFace(family, 'url("' + url + '") format("woff2")');
        return fresh.load().then(function (loaded) {
          document.fonts.add(loaded);
          return loaded.status === 'loaded';
        }).catch(function () { return false; });
      }
      if (!document.fonts || typeof document.fonts.load !== 'function') {
        return Promise.resolve(true);
      }
      return document.fonts.load('1em "' + family + '"', sampleChar).then(function (faces) {
        return !!(faces && faces.length > 0 && faces.every(function (f) { return f.status === 'loaded'; }));
      }).catch(function () { return false; });
    }

    function selfHealDecryptError() {
      var rk = 'lsm_reload_' + slugStr;
      try {
        if (!sessionStorage.getItem(rk)) {
          sessionStorage.setItem(rk, '1');
          var reloadNow = function () { window.location.reload(); };
          if (typeof caches !== 'undefined' && caches.keys) {
            caches.keys().then(function (ks) {
              return Promise.all(ks.filter(function (k) { return k.indexOf('lsm-static-') === 0; }).map(function (k) { return caches.delete(k); }));
            }).then(reloadNow, reloadNow);
            return;
          }
          reloadNow();
          return;
        }
      } catch (err) {}
      showRetryState(function () { window.location.reload(); });
    }

    decryptPayloadAsync(dataEl.textContent || '', volStr, slugStr).then(function (data) {
      if (!data) { selfHealDecryptError(); return; }

      var zwFp = encodeZwWatermark('LSM|byby221b|Ch' + slugStr);
      var noteMap = {};
      (data.n || []).forEach(function (n) { noteMap[n.i] = n; });
      var jumpLabel = data.u && data.u.j ? data.u.j : '';
      var refHeadLabel = data.u && data.u.rf ? data.u.rf : '';
      var refAuthorLabel = data.u && data.u.ra ? data.u.ra : '';
      var refVenueLabel = data.u && data.u.rv ? data.u.rv : '';

      function renderRefs(refs) {
        if (!refs || !refs.length) return '';
        var h = '<div class="ref-block"><div class="ref-block-label">' + refHeadLabel + '</div><ol class="ref-list">';
        refs.forEach(function (r, idx) {
          h += '<li class="ref-item">';
          if (r.raw) {
            h += '<div class="ref-raw">' + addPuaWbr(r.raw) + '</div>';
          } else {
            h += '<div class="ref-head">' +
              '<span class="ref-idx">' + (idx + 1) + '.</span>' +
              '<div class="ref-main">' +
                '<div class="ref-title-row">' +
                  '<span class="ref-title">' + addPuaWbr(r.t) + '</span>' +
                  (r.y ? '<span class="ref-year">' + r.y + '</span>' : '') +
                '</div>' +
                (r.a ? '<div class="ref-meta ref-authors"><span class="ref-k">' + refAuthorLabel + '</span><span class="ref-v">' + addPuaWbr(r.a) + '</span></div>' : '') +
                (r.v ? '<div class="ref-meta ref-venue"><span class="ref-k">' + refVenueLabel + '</span><span class="ref-v">' + addPuaWbr(r.v) + '</span></div>' : '') +
              '</div></div>';
          }
          h += '</li>';
        });
        h += '</ol></div>';
        return h;
      }

      function renderWithCites(htmlText, prefixId, appendZw) {
        var seen = [];
        var out = addPuaWbr(htmlText).replace(/\[(\d+)\]/g, function (full, numStr) {
          var num = parseInt(numStr, 10);
          if (!noteMap[num]) return full;
          if (seen.indexOf(num) === -1) seen.push(num);
          var pid = prefixId + '-n' + num;
          return '<button class="fn-trigger" type="button" data-fn-panel="' + pid + '" aria-expanded="false" aria-controls="' + pid + '">[' + num + ']</button>';
        });
        if (appendZw) out += zwFp;
        var panels = '';
        seen.forEach(function (num) {
          var note = noteMap[num];
          var pid = prefixId + '-n' + num;
          panels += '<div class="inline-fn-panel" id="' + pid + '">' +
            '<div class="inline-fn-head"><span class="inline-fn-title">[' + num + '] ' + addPuaWbr(note.t) + '</span>' +
            '<button class="inline-fn-jump" type="button" data-jump-note="' + num + '">' + jumpLabel + ' ↓</button></div>' +
            '<div>' + addPuaWbr(note.b) + '</div>' + renderRefs(note.r) + '</div>';
        });
        return out + panels;
      }

      var parts = [];
      if (data.p && data.p.length) {
        parts.push(
          '<div class="poem-block"><div class="poem-label">' + (data.u && data.u.p ? data.u.p : '') + '</div>' +
          '<p class="poem-text">' + data.p.map(addPuaWbr).join('<br />') + '</p></div>'
        );
      }

      (data.b || []).forEach(function (blk, idx) {
        var t = blk.t;
        if (t === 'd') {
          parts.push('<div class="scene-divider" aria-hidden="true">◇</div>');
        } else if (t === 'p') {
          var rendered = renderWithCites(blk.h, 'fn-p' + idx, true);
          var splitAt = rendered.indexOf('<div class="inline-fn-panel"');
          if (splitAt !== -1) {
            parts.push('<p class="prose-p">' + rendered.slice(0, splitAt) + '</p>' + rendered.slice(splitAt));
          } else {
            parts.push('<p class="prose-p">' + rendered + '</p>');
          }
        } else if (t === 'z') {
          var zr = renderWithCites(blk.h, 'fn-z' + idx, false);
          var zSplit = zr.indexOf('<div class="inline-fn-panel"');
          var zBody = zSplit !== -1 ? zr.slice(0, zSplit) : zr;
          var zPanels = zSplit !== -1 ? zr.slice(zSplit) : '';
          parts.push(
            '<aside class="zhipi"><div class="zhipi-tag">' + addPuaWbr(blk.l) + '</div>' +
            '<p class="zhipi-text">' + zBody + '</p></aside>' + zPanels
          );
        } else if (t === 'c') {
          parts.push(
            '<div class="prose-couplet"><div class="prose-couplet-lead">' + addPuaWbr(blk.l) + '</div>' +
            '<div>' + blk.h.map(addPuaWbr).join('<br />') + '</div></div>'
          );
        } else if (t === 'v') {
          parts.push('<div class="prose-couplet">' + blk.h.map(addPuaWbr).join('<br />') + '</div>');
        } else if (t === 'e') {
          parts.push('<p class="prose-cliffhanger">' + addPuaWbr(blk.h) + '</p>');
        } else if (t === 'f') {
          parts.push('<p class="prose-fin">' + addPuaWbr(blk.h) + '</p>');
        }
      });

      articleEl.innerHTML = parts.join('');

      if (appendixEl && data.n && data.n.length) {
        var listHtml = '<h2 class="appendix-heading">' + (data.u && data.u.a ? data.u.a : '') + '</h2><ol class="appendix-list">';
        data.n.forEach(function (n) {
          listHtml += '<li class="appendix-entry" id="appendix-note-' + n.i + '">' +
            '<button class="appendix-entry-head" type="button" data-highlight-note="' + n.i + '">' +
            '<span class="appendix-num">[' + n.i + ']</span><span class="appendix-title">' + addPuaWbr(n.t) + '</span></button>' +
            '<p class="appendix-entry-body">' + addPuaWbr(n.b) + '</p>' + renderRefs(n.r) + '</li>';
        });
        listHtml += '</ol>';
        appendixEl.innerHTML = listHtml;
      }

      bindFootnoteEvents();

      var sampleCore = data.u && data.u.sc ? data.u.sc : '';
      var sampleDelta = data.u && data.u.sd ? data.u.sd : '';

      function loadFontsAndReveal(isRetry) {
        var timer = null;
        var timeoutPromise = new Promise(function (resolve) {
          timer = setTimeout(function () { resolve([false, false]); }, 18000);
        });
        var loadPromise = Promise.all([
          verifyFontFace('LsmCore', sampleCore, coreFontUrl, isRetry),
          verifyFontFace(chFontName, sampleDelta, chFontUrl, isRetry)
        ]);

        Promise.race([loadPromise, timeoutPromise]).then(function (results) {
          if (timer) clearTimeout(timer);
          if (results && results[0] && results[1]) {
            if (loadingEl) loadingEl.classList.add('is-hidden');
            articleEl.classList.add('is-mounted');
            if (appendixEl) appendixEl.classList.add('is-mounted');
            requestAnimationFrame(function () {
              articleEl.classList.add('is-ready');
              if (appendixEl) appendixEl.classList.add('is-ready');
            });
            // Quietly prefetch next chapter's HTML + delta WOFF2 + AVIF after current chapter is ready!
            if (pageMeta.nextSlug) {
              prefetchChapterBundle('../', pageMeta.nextSlug, pageMeta.nextFont || '', pageMeta.nextImg || '');
            }
          } else {
            showRetryState(loadFontsAndReveal);
          }
        });
      }

      loadFontsAndReveal(false);
    }).catch(function () {
      selfHealDecryptError();
    });
  }

  hydrateChapter();

  // 8. Theme Toggle (preserves Sun/Moon SVG icons)
  var btnTheme = document.getElementById('btnTheme');
  function syncThemeLabel() {
    if (!btnTheme) return;
    var cur = htmlEl.getAttribute('data-theme') || 'paper';
    var label = cur === 'paper' ? '暗夜松烟' : '温润宣纸';
    var txtEl = btnTheme.querySelector('.theme-btn-text');
    if (txtEl) txtEl.textContent = label;
    btnTheme.setAttribute('aria-label', '切换' + label);
    btnTheme.setAttribute('title', '切换' + label);
  }
  syncThemeLabel();
  if (btnTheme) {
    btnTheme.addEventListener('click', function () {
      var cur = htmlEl.getAttribute('data-theme') || 'paper';
      var next = cur === 'paper' ? 'night' : 'paper';
      htmlEl.setAttribute('data-theme', next);
      localStorage.setItem(STORAGE_THEME, next);
      syncThemeLabel();
    });
  }

  // 9. Zhipi & Notes Toggle (Top bar + Chapter-end synced)
  var btnZhipi = document.getElementById('btnZhipi');
  var btnZhipiBottom = document.getElementById('btnZhipiBottom');

  function syncZhipiButtons() {
    var show = (htmlEl.getAttribute('data-zhipi') || 'hide') === 'show';
    if (btnZhipi) {
      btnZhipi.classList.toggle('is-cinnabar', show);
      btnZhipi.setAttribute('aria-pressed', String(show));
      btnZhipi.textContent = show ? '隐藏脂批' : '显示脂批';
    }
    if (btnZhipiBottom) {
      btnZhipiBottom.classList.toggle('is-cinnabar', show);
      btnZhipiBottom.setAttribute('aria-pressed', String(show));
      btnZhipiBottom.textContent = show ? '收起脂批与技术注' : '显示本回脂批与技术注';
    }
  }
  syncZhipiButtons();

  function toggleZhipi() {
    var show = (htmlEl.getAttribute('data-zhipi') || 'hide') === 'show';
    var next = show ? 'hide' : 'show';
    htmlEl.setAttribute('data-zhipi', next);
    localStorage.setItem(STORAGE_ZHIPI, next);
    syncZhipiButtons();
  }

  if (btnZhipi) btnZhipi.addEventListener('click', toggleZhipi);
  if (btnZhipiBottom) btnZhipiBottom.addEventListener('click', toggleZhipi);

  // 10. Font Size A- / 默认 / A+
  var btnFontDown = document.getElementById('btnFontDown');
  var btnFontUp = document.getElementById('btnFontUp');
  var btnFontToggle = document.getElementById('btnFontToggle');
  var fontPopover = document.getElementById('fontPopover');
  var btnFontPopDown = document.getElementById('btnFontPopDown');
  var btnFontPopReset = document.getElementById('btnFontPopReset');
  var btnFontPopUp = document.getElementById('btnFontPopUp');

  function setFontRem(val) {
    fontRem = Math.min(1.36, Math.max(0.94, val));
    htmlEl.style.setProperty('--prose-size', fontRem.toFixed(2) + 'rem');
    localStorage.setItem(STORAGE_FONT, fontRem.toFixed(2));
  }
  function closeFontPopover() {
    if (!fontPopover || !btnFontToggle) return;
    fontPopover.classList.remove('open');
    btnFontToggle.classList.remove('is-active');
    btnFontToggle.setAttribute('aria-expanded', 'false');
  }
  if (btnFontDown) btnFontDown.addEventListener('click', function () { setFontRem(fontRem - 0.06); });
  if (btnFontUp) btnFontUp.addEventListener('click', function () { setFontRem(fontRem + 0.06); });
  if (btnFontPopDown) btnFontPopDown.addEventListener('click', function () { setFontRem(fontRem - 0.06); });
  if (btnFontPopReset) btnFontPopReset.addEventListener('click', function () { setFontRem(1.09); });
  if (btnFontPopUp) btnFontPopUp.addEventListener('click', function () { setFontRem(fontRem + 0.06); });

  if (btnFontToggle && fontPopover) {
    btnFontToggle.addEventListener('click', function (e) {
      e.stopPropagation();
      var willOpen = !fontPopover.classList.contains('open');
      fontPopover.classList.toggle('open', willOpen);
      btnFontToggle.classList.toggle('is-active', willOpen);
      btnFontToggle.setAttribute('aria-expanded', String(willOpen));
    });
    document.addEventListener('click', function (e) {
      if (!fontPopover.classList.contains('open')) return;
      if (!fontPopover.contains(e.target) && e.target !== btnFontToggle) {
        closeFontPopover();
      }
    });
  }

  // 11. Scroll progress & auto-dimming bar
  var topBar = document.getElementById('topBar');
  var progressFill = document.getElementById('progressFill');
  var lastY = 0;
  window.addEventListener('scroll', function () {
    var y = window.scrollY;
    var maxScroll = Math.max(1, document.documentElement.scrollHeight - window.innerHeight);
    if (progressFill) {
      progressFill.style.width = Math.min(100, Math.max(0, (y / maxScroll) * 100)).toFixed(1) + '%';
    }
    if (topBar) {
      topBar.classList.toggle('is-scrolled', y > 240);
      if (y > 240 && y > lastY + 4) {
        topBar.classList.add('is-dimmed');
        closeFontPopover();
      } else if (y < 160 || y < lastY - 12) {
        topBar.classList.remove('is-dimmed');
      }
    }
    lastY = y;
  }, { passive: true });

  // 12. Global keyboard guard + ← / → chapter flip
  var tocBackdrop = document.getElementById('tocBackdrop');
  var tocDrawer = document.getElementById('tocDrawer');

  function closeToc() {
    if (!tocDrawer || !tocBackdrop) return;
    tocBackdrop.classList.remove('open');
    tocDrawer.classList.remove('open');
  }

  document.addEventListener('keydown', function (e) {
    var key = (e.key || '').toLowerCase();
    if ((e.ctrlKey || e.metaKey) && (key === 'c' || key === 'x' || key === 'a' || key === 's' || key === 'p' || key === 'u')) {
      e.preventDefault();
      return;
    }
    if (e.key === 'Escape') {
      closeToc();
      closeFontPopover();
      return;
    }
    if (pageMeta.page === 'chapter' && !e.metaKey && !e.ctrlKey && !e.altKey) {
      var tag = (e.target && e.target.tagName) || '';
      if (tag === 'INPUT' || tag === 'TEXTAREA') return;
      if (e.key === 'ArrowLeft' && pageMeta.prevHref) {
        window.location.href = pageMeta.prevHref;
      } else if (e.key === 'ArrowRight' && pageMeta.nextHref) {
        window.location.href = pageMeta.nextHref;
      }
    }
  });

  // 13. Chapter TOC Drawer (with hover/touch instant prefetch!) & Reading Progress Persistence
  if (pageMeta.page === 'chapter') {
    var curSlug = pageMeta.slug || '01';
    try {
      localStorage.setItem(STORAGE_LAST, JSON.stringify({
        slug: curSlug,
        vol: pageMeta.vol || '',
        title: pageMeta.title || ''
      }));
    } catch (e) {}

    var tocBody = document.getElementById('tocDrawerBody');
    var btnOpenToc = document.getElementById('btnOpenToc');
    var btnCloseToc = document.getElementById('btnCloseToc');
    var tocLoaded = false;

    function openToc() {
      if (!tocDrawer || !tocBackdrop) return;
      tocBackdrop.classList.add('open');
      tocDrawer.classList.add('open');
      if (!tocLoaded && tocBody) {
        tocLoaded = true;
        fetch('../assets/toc.json?v=0da99c5d')
          .then(function (r) { return r.json(); })
          .then(function (tocObj) {
            var vols = Array.isArray(tocObj) ? tocObj : (tocObj.volumes || []);
            var html = '';
            vols.forEach(function (v) {
              html += '<div class="toc-vol-label">' + v.cn + ' · ' + v.name + '</div>';
              v.chapters.forEach(function (c) {
                var isCur = c.slug === curSlug;
                html += '<a class="toc-item' + (isCur ? ' is-current' : '') + '" href="' + c.slug + '.html" data-slug="' + c.slug + '" data-font="' + (c.font || '') + '" data-img="' + (c.img || '') + '">' +
                  '<span class="toc-num">' + c.slug + '</span>' +
                  '<span>' + c.title + '</span></a>';
              });
            });
            tocBody.innerHTML = html;
            tocBody.querySelectorAll('.toc-item').forEach(function (el) {
              var onWarm = function () {
                prefetchChapterBundle('../', el.getAttribute('data-slug'), el.getAttribute('data-font'), el.getAttribute('data-img'));
              };
              el.addEventListener('pointerenter', onWarm, { passive: true });
              el.addEventListener('touchstart', onWarm, { passive: true });
            });
            var curEl = tocBody.querySelector('.is-current');
            if (curEl) curEl.scrollIntoView({ block: 'center' });
          })
          .catch(function () {
            tocBody.innerHTML = '<p style="padding:12px;color:var(--ink-faint);font-size:0.85rem;">请返回封面查看全书目录。</p>';
          });
      }
    }

    if (btnOpenToc) btnOpenToc.addEventListener('click', openToc);
    if (btnCloseToc) btnCloseToc.addEventListener('click', closeToc);
    if (tocBackdrop) tocBackdrop.addEventListener('click', closeToc);
  }

  // 14. Cover Page: Continue Reading + Idle Smart Prefetch + Hover/Touch Chapter Card Prefetch
  if (pageMeta.page === 'cover') {
    var targetSlug = '01';
    try {
      var rawLast = localStorage.getItem(STORAGE_LAST);
      if (rawLast) {
        var last = JSON.parse(rawLast);
        var wrap = document.getElementById('continueWrap');
        var link = document.getElementById('continueLink');
        if (wrap && link && last && last.slug) {
          targetSlug = last.slug;
          link.href = 'chapters/' + last.slug + '.html';
          link.textContent = '继续阅读：' + (last.vol ? last.vol + ' · ' : '第 ' + last.slug + ' 回 · ') + (last.title || '');
          wrap.classList.add('is-visible');
        }
      }
    } catch (e) {}

    // Bind pointerenter & touchstart prefetch on every chapter card
    var cardMap = {};
    document.querySelectorAll('.chapter-card').forEach(function (card) {
      var sl = card.getAttribute('data-slug');
      var fn = card.getAttribute('data-font') || '';
      var im = card.getAttribute('data-img') || '';
      if (sl) cardMap[sl] = { font: fn, img: im };
      var onWarm = function () { prefetchChapterBundle('./', sl, fn, im); };
      card.addEventListener('pointerenter', onWarm, { passive: true });
      card.addEventListener('touchstart', onWarm, { passive: true });
    });

    // On idle, prefetch shared LsmCore font + target chapter (last read or Ch01)
    var runIdlePrefetch = function () {
      if (pageMeta.coreFont) prefetchResource('./assets/fonts/' + pageMeta.coreFont, 'font');
      var info = cardMap[targetSlug] || cardMap['01'];
      if (info) prefetchChapterBundle('./', targetSlug, info.font, info.img);
    };
    if (typeof requestIdleCallback === 'function') {
      requestIdleCallback(runIdlePrefetch, { timeout: 1500 });
    } else {
      setTimeout(runIdlePrefetch, 600);
    }
  }
})();
