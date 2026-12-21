/* Beer tasting – plain JavaScript, no dependencies. */
(function () {
  'use strict';

  var STORE_KEY = 'beerTasting.data.v1';   // the user's data – never thrown away
  var SEED_KEY = 'beerTasting.seed.v1';    // last good copy of beers.json
  var PREFS_KEY = 'beerTasting.prefs.v1';  // search text and sort order

  var SCORE_FIELDS = ['taste', 'aroma', 'body', 'aftertaste'];
  var SCORE_LABELS = { taste: 'Taste', aroma: 'Aroma', body: 'Body', aftertaste: 'Aftertaste' };
  // Fields the user fills in. For seed beers only these are stored, so that
  // corrections to names and styles in beers.json still come through.
  var USER_FIELDS = SCORE_FIELDS.concat(['buyAgain', 'price', 'abv', 'notes']);
  var BUY_OPTIONS = [['yes', 'Yes'], ['maybe', 'Maybe'], ['no', 'No']];

  var app = document.getElementById('app');
  var titleEl = document.getElementById('title');
  var backBtn = document.getElementById('backBtn');
  var tabbar = document.getElementById('tabbar');
  var toastEl = document.getElementById('toast');

  var seed = [];        // array from beers.json
  var store = loadStore();
  var prefs = loadJSON(PREFS_KEY, { query: '', sort: 'brewery' });
  if (!Array.isArray(prefs.breweryOrder)) prefs.breweryOrder = [];
  delete prefs.collapsed; // no longer saved: the list opens fully collapsed
  // Breweries the user has opened since the app started. Everything starts
  // collapsed each time the app is opened.
  var openBreweries = {};
  // While searching, every matching brewery opens; folding one then is only
  // temporary and does not change the saved state.
  var searchCollapsed = {};
  var listScrollY = 0;
  var inAppNavigations = 0;
  var currentRoute = '';
  var beerClickHandler = null;

  /* ---------------- Storage ---------------- */

  function loadJSON(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      return raw ? JSON.parse(raw) : fallback;
    } catch (e) {
      return fallback;
    }
  }

  function loadStore() {
    var data = loadJSON(STORE_KEY, null);
    if (!data || typeof data !== 'object' || !data.beers) data = { version: 1, beers: {} };
    return data;
  }

  function saveStore() {
    try {
      localStorage.setItem(STORE_KEY, JSON.stringify(store));
    } catch (e) {
      toast('Could not save – storage is full or blocked');
    }
  }

  function savePrefs() {
    try { localStorage.setItem(PREFS_KEY, JSON.stringify(prefs)); } catch (e) { /* not important */ }
  }

  function seedById(id) {
    for (var i = 0; i < seed.length; i++) if (seed[i].id === id) return seed[i];
    return null;
  }

  /* Merge seed data with stored user data. Stored data always wins.
     Beers the user added (or that were later removed from beers.json)
     are kept and shown after the seed beers. */
  function allBeers() {
    var result = [];
    var seen = {};
    seed.forEach(function (s) {
      var beer = blankBeer();
      copyAll(s, beer);
      var mine = store.beers[s.id];
      if (mine) USER_FIELDS.forEach(function (f) { if (f in mine) beer[f] = mine[f]; });
      beer.custom = false;
      seen[s.id] = true;
      result.push(beer);
    });
    var extras = Object.keys(store.beers)
      .filter(function (id) { return !seen[id]; })
      .map(function (id) {
        var beer = blankBeer();
        copyAll(store.beers[id], beer);
        beer.id = id;
        beer.custom = true;
        return beer;
      })
      .filter(function (b) { return b.beer || b.brewery; })
      .sort(function (a, b) { return (a.added || 0) - (b.added || 0); });
    return result.concat(extras);
  }

  function getBeer(id) {
    var list = allBeers();
    for (var i = 0; i < list.length; i++) if (list[i].id === id) return list[i];
    return null;
  }

  function blankBeer() {
    return {
      id: '', brewery: '', beer: '', style: '',
      taste: null, aroma: null, body: null, aftertaste: null,
      buyAgain: '', price: null, abv: null, notes: ''
    };
  }

  function copyAll(from, to) {
    Object.keys(from).forEach(function (k) { to[k] = from[k]; });
  }

  /* Save one field for one beer. */
  function setField(id, field, value) {
    var beer = getBeer(id);
    if (!beer) return;
    var rec = store.beers[id];
    if (!rec) {
      rec = {};
      if (beer.custom) {
        copyAll(beer, rec);
      } else {
        USER_FIELDS.forEach(function (f) { rec[f] = beer[f]; });
      }
      store.beers[id] = rec;
    }
    rec[field] = value;
    rec.updated = Date.now();
    saveStore();
  }

  /* ---------------- Maths and formatting ---------------- */

  function average(beer) {
    var vals = SCORE_FIELDS
      .map(function (f) { return beer[f]; })
      .filter(function (v) { return typeof v === 'number' && !isNaN(v); });
    if (!vals.length) return null;
    var sum = vals.reduce(function (a, b) { return a + b; }, 0);
    return sum / vals.length;
  }

  function fmtAvg(avg) {
    return avg === null ? '–' : avg.toFixed(1);
  }

  function fmtPrice(p) {
    return typeof p === 'number' && !isNaN(p) ? p.toFixed(2) : '';
  }

  function fmtNumber(n) {
    return typeof n === 'number' && !isNaN(n) ? String(n) : '';
  }

  function parseNumber(text) {
    var t = String(text).trim().replace(',', '.').replace(/[£%\s]/g, '');
    if (t === '') return null;
    var n = parseFloat(t);
    return isNaN(n) ? undefined : n;
  }

  function esc(s) {
    return String(s == null ? '' : s)
      .replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;').replace(/'/g, '&#39;');
  }

  function slug(s) {
    return String(s).toLowerCase().replace(/&/g, 'and').replace(/[^a-z0-9]+/g, '-').replace(/^-+|-+$/g, '');
  }

  function normalise(s) {
    return String(s || '').toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '');
  }

  /* ---------------- UI helpers ---------------- */

  var toastTimer = null;
  function toast(msg) {
    toastEl.textContent = msg;
    toastEl.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('show'); }, 2200);
  }

  function setChrome(title, showBack, tab) {
    titleEl.textContent = title;
    backBtn.classList.toggle('is-hidden', !showBack);
    backBtn.setAttribute('aria-hidden', String(!showBack));
    backBtn.tabIndex = showBack ? 0 : -1;
    Array.prototype.forEach.call(tabbar.querySelectorAll('a'), function (a) {
      if (a.getAttribute('data-tab') === tab) a.setAttribute('aria-current', 'page');
      else a.removeAttribute('aria-current');
    });
  }

  backBtn.addEventListener('click', function () {
    if (inAppNavigations > 0) history.back();
    else location.hash = '#/';
  });

  /* ---------------- Routing ---------------- */

  function route() {
    var hash = location.hash || '#/';
    if (currentRoute === '#/' || currentRoute === '') listScrollY = window.scrollY;
    var prev = currentRoute;
    currentRoute = hash;

    var m = hash.match(/^#\/beer\/(.+)$/);
    if (m) renderBeer(decodeURIComponent(m[1]));
    else if (hash === '#/add') renderAdd();
    else if (hash === '#/backup') renderBackup();
    else renderList(prev);
  }

  window.addEventListener('hashchange', function () {
    inAppNavigations++;
    route();
  });

  /* ---------------- Screen 1: list ---------------- */

  function renderList(prevRoute) {
    setChrome('Beer tasting', false, 'list');
    var beers = allBeers();
    var scored = beers.filter(function (b) { return average(b) !== null; }).length;

    app.innerHTML =
      '<div class="summary"><strong>' + scored + ' of ' + beers.length + ' scored</strong>' +
        '<button type="button" class="btn btn-small" id="foldAll"></button></div>' +
      '<div class="search">' +
        '<label for="search" class="label" hidden>Search</label>' +
        '<input id="search" class="input" type="search" placeholder="Search beers, breweries, styles" ' +
          'autocomplete="off" autocorrect="off" autocapitalize="off" spellcheck="false" enterkeyhint="search" value="' + esc(prefs.query) + '">' +
      '</div>' +
      '<div class="segmented" role="group" aria-label="Sort order">' +
        '<button type="button" data-sort="brewery" aria-pressed="' + (prefs.sort === 'brewery') + '">My order</button>' +
        '<button type="button" data-sort="breweryScore" aria-pressed="' + (prefs.sort === 'breweryScore') + '">Top breweries</button>' +
        '<button type="button" data-sort="score" aria-pressed="' + (prefs.sort === 'score') + '">Top beers</button>' +
      '</div>' +
      '<div id="results"></div>';

    var search = document.getElementById('search');
    search.addEventListener('input', function () {
      prefs.query = search.value;
      searchCollapsed = {};
      savePrefs();
      renderResults(beers);
    });
    search.addEventListener('keydown', function (e) {
      if (e.key === 'Enter') search.blur();
    });

    Array.prototype.forEach.call(app.querySelectorAll('[data-sort]'), function (btn) {
      btn.addEventListener('click', function () {
        prefs.sort = btn.getAttribute('data-sort');
        savePrefs();
        Array.prototype.forEach.call(app.querySelectorAll('[data-sort]'), function (b) {
          b.setAttribute('aria-pressed', String(b === btn));
        });
        renderResults(beers);
      });
    });

    document.getElementById('foldAll').addEventListener('click', function () {
      var names = breweryNames(beers);
      var anyOpen = names.some(function (n) { return openBreweries[n]; });
      openBreweries = {};
      if (!anyOpen) names.forEach(function (n) { openBreweries[n] = true; });
      renderResults(beers);
    });

    document.getElementById('results').addEventListener('click', function (e) {
      var btn = e.target.closest('[data-brewery]');
      if (!btn) return;
      var name = btn.getAttribute('data-brewery');
      var open;
      if (searching()) {
        if (searchCollapsed[name]) delete searchCollapsed[name]; else searchCollapsed[name] = true;
        open = !searchCollapsed[name];
      } else {
        if (openBreweries[name]) delete openBreweries[name]; else openBreweries[name] = true;
        open = !!openBreweries[name];
      }
      btn.setAttribute('aria-expanded', String(open));
      btn.closest('.group').classList.toggle('is-collapsed', !open);
      updateFoldAll(beers);
    });

    setupReorder(document.getElementById('results'), beers);
    renderResults(beers);

    if (prevRoute && /^#\/beer\//.test(prevRoute)) {
      window.scrollTo(0, listScrollY);
    } else {
      window.scrollTo(0, 0);
    }
  }

  function searching() {
    return normalise(prefs.query).trim() !== '';
  }

  function breweryNames(beers) {
    var names = [];
    beers.forEach(function (b) {
      var key = b.brewery || 'Unknown brewery';
      if (names.indexOf(key) === -1) names.push(key);
    });
    return names;
  }

  /* Brewery average = mean of the averages of its scored beers, so each
     beer counts once however many categories were scored. */
  function breweryStats(beers, name) {
    var mine = beers.filter(function (b) { return (b.brewery || 'Unknown brewery') === name; });
    var avgs = mine.map(average).filter(function (a) { return a !== null; });
    var avg = avgs.length ? avgs.reduce(function (x, y) { return x + y; }, 0) / avgs.length : null;
    return { total: mine.length, scored: avgs.length, avg: avg };
  }

  /* "My order": breweries the user has dragged into place come first, in that
     order; any others (new ones) follow in their usual order. */
  function applyBreweryOrder(groups) {
    var order = prefs.breweryOrder;
    return stableSort(groups, function (a, b) {
      var ia = order.indexOf(a), ib = order.indexOf(b);
      if (ia === -1) ia = Infinity;
      if (ib === -1) ib = Infinity;
      return ia === ib ? 0 : (ia < ib ? -1 : 1);
    });
  }

  function saveOrderFromDom(results) {
    var shown = Array.prototype.map.call(results.querySelectorAll('.group'), function (g) {
      return g.getAttribute('data-group');
    });
    var rest = prefs.breweryOrder.filter(function (n) { return shown.indexOf(n) === -1; });
    prefs.breweryOrder = shown.concat(rest);
    savePrefs();
  }

  /* Drag a brewery by its handle. While dragging, every brewery folds down to
     its header so the list is short and easy to move through. */
  function setupReorder(results, beers) {
    var drag = null;

    function groupsList() { return Array.prototype.slice.call(results.querySelectorAll('.group')); }

    function start(e, handle) {
      var el = handle.closest('.group');
      var grab = e.clientY - el.getBoundingClientRect().top;
      results.classList.add('reordering');
      var items = groupsList();
      var tops = items.map(function (g) { return g.getBoundingClientRect().top + window.scrollY; });
      var index = items.indexOf(el);
      var step = items.length > 1 ? Math.abs(tops[1] - tops[0]) : el.offsetHeight;
      el.classList.add('dragging');
      drag = { el: el, handle: handle, id: e.pointerId, grab: grab, items: items, tops: tops,
               from: index, to: index, step: step, y: e.clientY, raf: 0 };
      try { handle.setPointerCapture(e.pointerId); } catch (err) { /* ignore */ }
      layout();
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function layout() {
      var d = drag;
      var top = d.y + window.scrollY - d.grab;
      var offset = top - d.tops[d.from];
      d.el.style.transform = 'translateY(' + offset + 'px)';
      var centre = top + d.el.offsetHeight / 2;
      var to = 0;
      d.items.forEach(function (g, i) {
        if (i !== d.from && d.tops[i] + g.offsetHeight / 2 < centre) to++;
      });
      d.to = to;
      d.items.forEach(function (g, i) {
        if (i === d.from) return;
        var shift = 0;
        if (d.from < d.to && i > d.from && i <= d.to) shift = -d.step;
        if (d.from > d.to && i < d.from && i >= d.to) shift = d.step;
        g.style.transform = shift ? 'translateY(' + shift + 'px)' : '';
      });
    }

    function autoScroll() {
      if (!drag) return;
      var edge = 110;
      var bottomEdge = window.innerHeight - 170; // above the tab bar
      var speed = 0;
      if (drag.y < edge) speed = -Math.ceil((edge - drag.y) / 8);
      else if (drag.y > bottomEdge) speed = Math.ceil((drag.y - bottomEdge) / 8);
      if (speed) { window.scrollBy(0, speed); layout(); }
      drag.raf = requestAnimationFrame(autoScroll);
    }

    function finish(commit) {
      var d = drag;
      if (!d) return;
      drag = null;
      cancelAnimationFrame(d.raf);
      d.items.forEach(function (g) { g.style.transform = ''; });
      d.el.classList.remove('dragging');
      results.classList.remove('reordering');
      if (commit && d.to !== d.from) {
        var ref = d.items.filter(function (g) { return g !== d.el; })[d.to] || null;
        results.insertBefore(d.el, ref);
        saveOrderFromDom(results);
        toast('Order saved');
      }
    }

    results.addEventListener('pointerdown', function (e) {
      var handle = e.target.closest('.drag-handle');
      if (!handle || drag || (e.pointerType === 'mouse' && e.button !== 0)) return;
      e.preventDefault();
      start(e, handle);
    });
    results.addEventListener('pointermove', function (e) {
      if (!drag || e.pointerId !== drag.id) return;
      e.preventDefault();
      drag.y = e.clientY;
      layout();
    });
    results.addEventListener('pointerup', function (e) {
      if (drag && e.pointerId === drag.id) finish(true);
    });
    results.addEventListener('pointercancel', function (e) {
      if (drag && e.pointerId === drag.id) finish(false);
    });
    // Belt and braces for iOS: stop the page scrolling under a drag.
    results.addEventListener('touchmove', function (e) {
      if (drag) e.preventDefault();
    }, { passive: false });

    // Keyboard: arrow keys on a handle move that brewery one place.
    results.addEventListener('keydown', function (e) {
      var handle = e.target.closest('.drag-handle');
      if (!handle || (e.key !== 'ArrowUp' && e.key !== 'ArrowDown')) return;
      e.preventDefault();
      var el = handle.closest('.group');
      var sib = e.key === 'ArrowUp' ? el.previousElementSibling : el.nextElementSibling;
      if (!sib) return;
      if (e.key === 'ArrowUp') results.insertBefore(el, sib);
      else results.insertBefore(sib, el);
      saveOrderFromDom(results);
      handle.focus();
    });
  }

  /* Highest first; unscored last. */
  function compareAverages(a, b) {
    if (a === null && b === null) return 0;
    if (a === null) return 1;
    if (b === null) return -1;
    return b - a;
  }

  function stableSort(list, cmp) {
    return list
      .map(function (item, i) { return { item: item, i: i }; })
      .sort(function (a, b) { return cmp(a.item, b.item) || a.i - b.i; })
      .map(function (x) { return x.item; });
  }

  function sortByAverage(beers) {
    return stableSort(beers, function (a, b) { return compareAverages(average(a), average(b)); });
  }

  function updateFoldAll(beers) {
    var btn = document.getElementById('foldAll');
    if (!btn) return;
    var show = prefs.sort !== 'score' && !searching();
    btn.hidden = !show;
    if (!show) return;
    var anyOpen = breweryNames(beers).some(function (n) { return openBreweries[n]; });
    btn.textContent = anyOpen ? 'Collapse all' : 'Expand all';
  }

  function renderResults(beers) {
    updateFoldAll(beers);
    var results = document.getElementById('results');
    var q = normalise(prefs.query).trim();
    var terms = q ? q.split(/\s+/) : [];
    var filtered = beers.filter(function (b) {
      if (!terms.length) return true;
      var hay = normalise(b.brewery + ' ' + b.beer + ' ' + b.style);
      return terms.every(function (t) { return hay.indexOf(t) !== -1; });
    });

    if (!filtered.length) {
      results.innerHTML = '<p class="empty">No beers match “' + esc(prefs.query) + '”.</p>';
      return;
    }

    var html = '';
    if (prefs.sort === 'score') {
      var sorted = sortByAverage(filtered);
      html = '<ul class="rows">' + sorted.map(function (b) { return rowHtml(b, true); }).join('') + '</ul>';
    } else {
      var groups = [];
      var byBrewery = {};
      filtered.forEach(function (b) {
        var key = b.brewery || 'Unknown brewery';
        if (!byBrewery[key]) { byBrewery[key] = []; groups.push(key); }
        byBrewery[key].push(b);
      });
      if (prefs.sort === 'brewery') {
        groups = applyBreweryOrder(groups);
      } else if (prefs.sort === 'breweryScore') {
        // Best brewery first; ties go to the one with more scored beers.
        // Breweries with nothing scored keep brewery order at the bottom.
        var statsFor = {};
        groups.forEach(function (g) { statsFor[g] = breweryStats(beers, g); });
        groups = stableSort(groups, function (a, b) {
          return compareAverages(statsFor[a].avg, statsFor[b].avg) ||
            statsFor[b].scored - statsFor[a].scored;
        });
      }
      // Inside every brewery: highest average first, unscored beers last.
      groups.forEach(function (g) { byBrewery[g] = sortByAverage(byBrewery[g]); });
      var canReorder = prefs.sort === 'brewery' && !searching() && groups.length > 1;
      html = groups.map(function (g, i) {
        var list = byBrewery[g];
        // Stats always cover the whole brewery, even while searching.
        var stats = breweryStats(beers, g);
        var open = searching() ? !searchCollapsed[g] : !!openBreweries[g];
        var listId = 'grp-' + i;
        return '<section class="group' + (open ? '' : ' is-collapsed') + '" data-group="' + esc(g) + '">' +
          '<div class="group-head"><h2><button type="button" class="group-toggle" data-brewery="' + esc(g) + '" aria-expanded="' + open + '" aria-controls="' + listId + '">' +
            '<span class="group-chevron" aria-hidden="true">›</span>' +
            '<span class="group-text"><span class="group-name">' + esc(g) + '</span>' +
              '<span class="group-count">' + stats.total + ' beer' + (stats.total === 1 ? '' : 's') + ' · ' + stats.scored + ' scored</span></span>' +
            '<span class="row-score' + (stats.avg !== null ? ' has-score' : '') + '" aria-label="Brewery average ' +
              (stats.avg === null ? 'not scored' : fmtAvg(stats.avg)) + '">' + fmtAvg(stats.avg) + '</span>' +
          '</button></h2>' +
          (canReorder ? '<button type="button" class="drag-handle" aria-label="Move ' + esc(g) + '. Drag, or use the up and down arrow keys">' +
            '<span aria-hidden="true">≡</span></button>' : '') +
          '</div>' +
          '<ul class="rows" id="' + listId + '">' +
          list.map(function (b) { return rowHtml(b, false); }).join('') +
          '</ul></section>';
      }).join('');
    }
    results.innerHTML = html;
  }

  function rowHtml(b, showBrewery) {
    var avg = average(b);
    var meta = showBrewery ? b.brewery + ' · ' + (b.style || '') : (b.style || '');
    return '<li><a class="row" href="#/beer/' + encodeURIComponent(b.id) + '">' +
      '<span class="row-main"><span class="row-name">' + esc(b.beer) + '</span>' +
      '<span class="row-meta">' + esc(meta) + '</span></span>' +
      '<span class="row-score' + (avg !== null ? ' has-score' : '') + '" aria-label="Average ' + (avg === null ? 'not scored' : fmtAvg(avg)) + '">' + fmtAvg(avg) + '</span>' +
      '<span class="row-chevron" aria-hidden="true">›</span>' +
      '</a></li>';
  }

  /* ---------------- Screen 2: beer ---------------- */

  function renderBeer(id) {
    var beer = getBeer(id);
    if (!beer) {
      setChrome('Not found', true, 'list');
      app.innerHTML = '<p class="empty">That beer could not be found.</p><a class="btn" href="#/">Back to the list</a>';
      return;
    }
    setChrome(beer.brewery, true, 'list');

    var html =
      '<div class="beer-head">' +
        '<div class="beer-title"><h2>' + esc(beer.beer) + '</h2><p>' + esc(beer.brewery) + (beer.style ? ' · ' + esc(beer.style) : '') + '</p></div>' +
        '<div class="avg" id="avg"><span class="avg-value" id="avgValue"></span><span class="avg-label">Average</span></div>' +
      '</div>';

    SCORE_FIELDS.forEach(function (f) {
      html += '<div class="score-block" data-field="' + f + '">' +
        '<div class="score-head"><span class="label" id="lbl-' + f + '">' + SCORE_LABELS[f] + '</span><span class="current" id="cur-' + f + '"></span></div>' +
        '<div class="score-grid" role="group" aria-labelledby="lbl-' + f + '">';
      for (var n = 1; n <= 10; n++) {
        html += '<button type="button" data-score="' + n + '" aria-pressed="false">' + n + '</button>';
      }
      html += '</div></div>';
    });

    html += '<div class="score-block">' +
      '<div class="score-head"><span class="label" id="lbl-buy">Buy again?</span></div>' +
      '<div class="choice-grid" role="group" aria-labelledby="lbl-buy">' +
      BUY_OPTIONS.map(function (o) {
        return '<button type="button" data-value="' + o[0] + '" aria-pressed="false">' + o[1] + '</button>';
      }).join('') +
      '</div><p class="hint">Tap a selected button again to clear it.</p></div>';

    html += '<div class="two-col">' +
      '<div class="field"><label for="price">Price</label>' +
        '<div class="prefix-input"><span>£</span><input id="price" class="input" type="text" inputmode="decimal" autocomplete="off" placeholder="0.00" value="' + esc(fmtPrice(beer.price)) + '"></div></div>' +
      '<div class="field"><label for="abv">ABV</label>' +
        '<div class="suffix-input"><input id="abv" class="input" type="text" inputmode="decimal" autocomplete="off" placeholder="0.5" value="' + esc(fmtNumber(beer.abv)) + '"><span>%</span></div></div>' +
      '</div>';

    html += '<div class="field"><label for="notes">Notes</label>' +
      '<textarea id="notes" class="input" rows="7" placeholder="What did you think?">' + esc(beer.notes) + '</textarea></div>';

    html += '<p class="saved-note">Everything saves as you go.</p>';

    if (beer.custom) {
      html += '<button type="button" class="btn btn-danger" id="deleteBeer">Delete this beer</button>';
    }

    app.innerHTML = html;
    window.scrollTo(0, 0);

    function refresh() {
      var b = getBeer(id);
      var avg = average(b);
      document.getElementById('avgValue').textContent = fmtAvg(avg);
      document.getElementById('avg').classList.toggle('has-score', avg !== null);
      SCORE_FIELDS.forEach(function (f) {
        document.getElementById('cur-' + f).textContent = b[f] == null ? 'Not scored' : b[f] + ' / 10';
        Array.prototype.forEach.call(app.querySelectorAll('[data-field="' + f + '"] [data-score]'), function (btn) {
          btn.setAttribute('aria-pressed', String(Number(btn.getAttribute('data-score')) === b[f]));
        });
      });
      Array.prototype.forEach.call(app.querySelectorAll('.choice-grid button'), function (btn) {
        btn.setAttribute('aria-pressed', String(btn.getAttribute('data-value') === b.buyAgain));
      });
    }

    if (beerClickHandler) app.removeEventListener('click', beerClickHandler);
    beerClickHandler = onBeerClick;
    app.addEventListener('click', onBeerClick);
    function onBeerClick(e) {
      if (!/^#\/beer\//.test(location.hash)) return;
      var btn = e.target.closest('button');
      if (!btn) return;
      if (btn.hasAttribute('data-score')) {
        var field = btn.closest('[data-field]').getAttribute('data-field');
        var n = Number(btn.getAttribute('data-score'));
        var cur = getBeer(id)[field];
        setField(id, field, cur === n ? null : n);
        refresh();
      } else if (btn.hasAttribute('data-value')) {
        var v = btn.getAttribute('data-value');
        setField(id, 'buyAgain', getBeer(id).buyAgain === v ? '' : v);
        refresh();
      } else if (btn.id === 'deleteBeer') {
        if (confirm('Delete “' + beer.beer + '” and its scores? This cannot be undone.')) {
          delete store.beers[id];
          saveStore();
          toast('Beer deleted');
          location.hash = '#/';
        }
      }
    }

    bindNumber('price', 'price', function (n) { return fmtPrice(n); });
    bindNumber('abv', 'abv', function (n) { return fmtNumber(n); });

    var notes = document.getElementById('notes');
    notes.addEventListener('input', function () { setField(id, 'notes', notes.value); });

    function bindNumber(inputId, field, format) {
      var input = document.getElementById(inputId);
      input.addEventListener('input', function () {
        var n = parseNumber(input.value);
        if (n !== undefined) setField(id, field, n);
      });
      input.addEventListener('blur', function () {
        var n = parseNumber(input.value);
        if (n === undefined) {
          toast('That ' + (field === 'price' ? 'price' : 'ABV') + ' is not a number');
          input.value = format(getBeer(id)[field]);
        } else {
          input.value = format(n);
        }
      });
      input.addEventListener('keydown', function (e) { if (e.key === 'Enter') input.blur(); });
    }

    refresh();
  }

  /* ---------------- Screen 3: add beer ---------------- */

  function renderAdd() {
    setChrome('Add beer', false, 'add');
    var breweries = [];
    allBeers().forEach(function (b) { if (b.brewery && breweries.indexOf(b.brewery) === -1) breweries.push(b.brewery); });

    app.innerHTML =
      '<form id="addForm" class="card" novalidate>' +
        '<h2>New beer</h2>' +
        '<p>Add a beer to the list. You can score it straight away.</p>' +
        '<div class="field"><label for="fBrewery">Brewery</label>' +
          '<input id="fBrewery" class="input" list="breweryList" autocomplete="off" autocapitalize="words" required>' +
          '<datalist id="breweryList">' + breweries.map(function (b) { return '<option value="' + esc(b) + '">'; }).join('') + '</datalist></div>' +
        '<div class="field"><label for="fBeer">Beer</label>' +
          '<input id="fBeer" class="input" autocomplete="off" autocapitalize="words" required></div>' +
        '<div class="field"><label for="fStyle">Style</label>' +
          '<input id="fStyle" class="input" autocomplete="off" autocapitalize="words" placeholder="e.g. Pale Ale"></div>' +
        '<button type="submit" class="btn btn-primary">Add and score it</button>' +
      '</form>';
    window.scrollTo(0, 0);

    document.getElementById('addForm').addEventListener('submit', function (e) {
      e.preventDefault();
      var brewery = document.getElementById('fBrewery').value.trim();
      var name = document.getElementById('fBeer').value.trim();
      var style = document.getElementById('fStyle').value.trim();
      if (!brewery || !name) {
        toast('Please enter the brewery and the beer');
        (brewery ? document.getElementById('fBeer') : document.getElementById('fBrewery')).focus();
        return;
      }
      var beers = allBeers();
      var existing = beers.filter(function (b) {
        return normalise(b.brewery) === normalise(brewery) && normalise(b.beer) === normalise(name);
      })[0];
      if (existing) {
        toast('That beer is already on the list');
        location.hash = '#/beer/' + encodeURIComponent(existing.id);
        return;
      }
      var base = slug(brewery) + '--' + slug(name);
      var id = base, i = 2;
      while (store.beers[id] || seedById(id)) { id = base + '-' + i++; }
      var rec = blankBeer();
      rec.id = id;
      rec.brewery = brewery;
      rec.beer = name;
      rec.style = style;
      rec.added = Date.now();
      store.beers[id] = rec;
      saveStore();
      toast('Beer added');
      location.hash = '#/beer/' + encodeURIComponent(id);
    });
  }

  /* ---------------- Screen 4: backup ---------------- */

  function exportData() {
    return {
      app: 'beer-tasting',
      version: 1,
      exportedAt: new Date().toISOString(),
      beers: allBeers().map(function (b) {
        var out = {};
        ['id', 'brewery', 'beer', 'style'].concat(USER_FIELDS).forEach(function (f) { out[f] = b[f]; });
        if (b.custom) { out.custom = true; out.added = b.added || null; }
        return out;
      }),
      // The "My order" brewery order, if it has been changed from the default.
      breweryOrder: prefs.breweryOrder.length ? applyBreweryOrder(breweryNames(allBeers())) : []
    };
  }

  function importData(text) {
    var data;
    try { data = JSON.parse(text); } catch (e) { throw new Error('That is not valid JSON.'); }
    var list = Array.isArray(data) ? data : data && data.beers;
    if (!Array.isArray(list)) throw new Error('No beers found in that backup.');
    var count = 0;
    list.forEach(function (b) {
      if (!b || typeof b !== 'object' || !b.id) return;
      var rec = {};
      var isSeed = !!seedById(b.id);
      if (!isSeed) {
        rec.id = b.id;
        rec.brewery = String(b.brewery || '');
        rec.beer = String(b.beer || '');
        rec.style = String(b.style || '');
        rec.added = b.added || Date.now();
        if (!rec.beer && !rec.brewery) return;
      }
      SCORE_FIELDS.forEach(function (f) {
        var v = b[f];
        rec[f] = typeof v === 'number' && v >= 1 && v <= 10 ? Math.round(v) : null;
      });
      rec.buyAgain = ['yes', 'maybe', 'no'].indexOf(b.buyAgain) !== -1 ? b.buyAgain : '';
      rec.price = typeof b.price === 'number' ? b.price : (parseNumber(b.price || '') || null);
      rec.abv = typeof b.abv === 'number' ? b.abv : (parseNumber(b.abv || '') || null);
      rec.notes = String(b.notes || '');
      rec.updated = Date.now();
      store.beers[b.id] = rec;
      count++;
    });
    if (!count) throw new Error('No beers found in that backup.');
    saveStore();
    if (data && Array.isArray(data.breweryOrder)) {
      var order = data.breweryOrder.filter(function (n) { return typeof n === 'string' && n; });
      if (order.length) {
        prefs.breweryOrder = order;
        savePrefs();
      }
    }
    return count;
  }

  function backupFileName() {
    var d = new Date();
    var pad = function (n) { return (n < 10 ? '0' : '') + n; };
    return 'beer-tasting-backup-' + d.getFullYear() + '-' + pad(d.getMonth() + 1) + '-' + pad(d.getDate()) + '.json';
  }

  function renderBackup() {
    setChrome('Backup', false, 'backup');
    app.innerHTML =
      '<section class="card">' +
        '<h2>Save a backup</h2>' +
        '<p>Saves every beer and score, and your brewery order, as a JSON file. On iPhone choose “Save to Files”.</p>' +
        '<button type="button" class="btn btn-primary" id="exportBtn">Export backup file</button>' +
        '<button type="button" class="btn" id="copyBtn">Copy backup to clipboard</button>' +
      '</section>' +
      '<section class="card">' +
        '<h2>Restore</h2>' +
        '<p>Beers in the backup replace what is on this phone. Beers not in the backup are left alone. Your brewery order comes back too.</p>' +
        '<label class="btn file-btn">Import from a file<input type="file" id="importFile" accept="application/json,.json,text/plain"></label>' +
      '</section>' +
      '<section class="card">' +
        '<h2>Paste to restore</h2>' +
        '<p>If files are awkward, paste a copied backup here.</p>' +
        '<div class="field"><label for="pasteBox" hidden>Backup text</label>' +
          '<textarea id="pasteBox" class="input code" placeholder="Paste backup text here" autocapitalize="off" autocorrect="off" spellcheck="false"></textarea></div>' +
        '<button type="button" class="btn btn-primary" id="pasteBtn">Restore from pasted text</button>' +
      '</section>' +
      '<p class="muted" style="text-align:center">' + Object.keys(store.beers).length + ' beers have your own data on this phone.</p>';
    window.scrollTo(0, 0);

    document.getElementById('exportBtn').addEventListener('click', function () {
      var text = JSON.stringify(exportData(), null, 2);
      var name = backupFileName();
      var file = null;
      try { file = new File([text], name, { type: 'application/json' }); } catch (e) { file = null; }
      if (file && navigator.canShare && navigator.canShare({ files: [file] })) {
        navigator.share({ files: [file], title: 'Beer tasting backup' }).catch(function (err) {
          if (err && err.name !== 'AbortError') downloadFile(text, name);
        });
      } else {
        downloadFile(text, name);
      }
    });

    document.getElementById('copyBtn').addEventListener('click', function () {
      var text = JSON.stringify(exportData());
      copyText(text).then(function () {
        toast('Backup copied');
      }, function () {
        var box = document.getElementById('pasteBox');
        box.value = text;
        box.focus();
        box.select();
        toast('Could not copy – text selected below, copy it by hand');
      });
    });

    document.getElementById('importFile').addEventListener('change', function (e) {
      var f = e.target.files && e.target.files[0];
      if (!f) return;
      var reader = new FileReader();
      reader.onload = function () { doRestore(String(reader.result)); e.target.value = ''; };
      reader.onerror = function () { toast('Could not read that file'); };
      reader.readAsText(f);
    });

    document.getElementById('pasteBtn').addEventListener('click', function () {
      var text = document.getElementById('pasteBox').value.trim();
      if (!text) { toast('Paste a backup first'); return; }
      doRestore(text);
    });
  }

  function doRestore(text) {
    if (!confirm('Restore this backup? Matching beers on this phone will be replaced.')) return;
    try {
      var n = importData(text);
      toast('Restored ' + n + ' beer' + (n === 1 ? '' : 's'));
      renderBackup();
    } catch (e) {
      toast(e.message || 'Restore failed');
    }
  }

  function downloadFile(text, name) {
    var blob = new Blob([text], { type: 'application/json' });
    var url = URL.createObjectURL(blob);
    var a = document.createElement('a');
    a.href = url;
    a.download = name;
    document.body.appendChild(a);
    a.click();
    setTimeout(function () { URL.revokeObjectURL(url); a.remove(); }, 1000);
  }

  function copyText(text) {
    if (navigator.clipboard && navigator.clipboard.writeText) {
      return navigator.clipboard.writeText(text);
    }
    return new Promise(function (resolve, reject) {
      var ta = document.createElement('textarea');
      ta.value = text;
      ta.setAttribute('readonly', '');
      ta.style.position = 'fixed';
      ta.style.opacity = '0';
      document.body.appendChild(ta);
      ta.select();
      ta.setSelectionRange(0, text.length);
      var ok = false;
      try { ok = document.execCommand('copy'); } catch (e) { ok = false; }
      ta.remove();
      if (ok) resolve(); else reject();
    });
  }

  /* ---------------- Start-up ---------------- */

  function loadSeed() {
    // The changing query string gets past GitHub's 10-minute server cache.
    return fetch('/beers.json?t=' + Date.now(), { cache: 'no-store' })
      .then(function (r) {
        if (!r.ok) throw new Error('HTTP ' + r.status);
        return r.json();
      })
      .then(function (data) {
        var list = Array.isArray(data) ? data : data.beers;
        if (!Array.isArray(list)) throw new Error('Bad beers.json');
        try { localStorage.setItem(SEED_KEY, JSON.stringify(list)); } catch (e) { /* ignore */ }
        return list;
      })
      .catch(function () {
        return loadJSON(SEED_KEY, []);
      });
  }

  var lastCheck = Date.now();
  var swReg = null;

  loadSeed().then(function (list) {
    seed = list.filter(function (b) { return b && b.id; });
    route();
  });

  /* A Home Screen app is rarely restarted: iOS just brings it back. So when it
     comes back to the front, look for a newer beer list and a newer app. */
  function checkForUpdates() {
    if (Date.now() - lastCheck < 15000) return;
    lastCheck = Date.now();
    if (swReg) swReg.update().catch(function () { /* offline */ });
    loadSeed().then(function (list) {
      var fresh = list.filter(function (b) { return b && b.id; });
      if (JSON.stringify(fresh) === JSON.stringify(seed)) return;
      seed = fresh;
      // Redraw now unless a beer is open (that would interrupt typing);
      // the list picks up the change when you go back to it.
      if (!/^#\/beer\//.test(location.hash)) route();
    });
  }

  document.addEventListener('visibilitychange', function () {
    if (document.visibilityState === 'visible') checkForUpdates();
  });
  window.addEventListener('pageshow', function (e) { if (e.persisted) checkForUpdates(); });

  if ('serviceWorker' in navigator) {
    var hadController = !!navigator.serviceWorker.controller;
    var reloading = false;
    // A new version of the app has taken over: reload to use it, but not in
    // the middle of scoring a beer.
    navigator.serviceWorker.addEventListener('controllerchange', function () {
      if (!hadController) { hadController = true; return; }
      if (reloading) return;
      var reloadNow = function () {
        if (reloading) return;
        reloading = true;
        window.location.reload();
      };
      if (!/^#\/beer\//.test(location.hash)) reloadNow();
      else window.addEventListener('hashchange', function once() {
        window.removeEventListener('hashchange', once);
        reloadNow();
      });
    });
    window.addEventListener('load', function () {
      navigator.serviceWorker.register('/service-worker.js', { scope: '/' }).then(function (reg) {
        swReg = reg;
        reg.update();
      }).catch(function () { /* offline support unavailable */ });
    });
  }
})();
