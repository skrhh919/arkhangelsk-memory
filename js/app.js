/**
 * app.js — основная логика проекта.
 *
 * ПРИНЦИП РАЗДЕЛЕНИЯ ОТВЕТСТВЕННОСТИ:
 *   • ВАНИЛЬНЫЙ JavaScript (ES6+) — вся смысловая логика:
 *       инициализация карты Leaflet, метки и попапы, рендер карточек людей,
 *       модальные окна, overlay «Показать всех», хронология, доступность.
 *   • Leaflet (CDN) — интерактивная карта с тёмной подложкой CARTO Dark Matter.
 *   • jQuery + Slick — ТОЛЬКО для карусели в секции «Люди войны».
 *   • Store (store.js) — единый источник данных (localStorage).
 *
 * Делегированные обработчики кликов добавляются ОДИН РАЗ в DOMContentLoaded,
 * а не внутри render-функций — это исключает дублирование слушателей.
 */
(function () {
  'use strict';

  /* ===================================================================
   * СОСТОЯНИЕ КАРТЫ
   * ================================================================= */
  var map = null;            // экземпляр L.Map
  var placesLayer = null;    // L.layerGroup со всеми метками
  var mapReady = false;

  var CITY_CENTER = [64.539, 40.516]; // Архангельск
  var CITY_ZOOM   = 13;

  /* ===================================================================
   * ССЫЛКИ НА DOM-ЭЛЕМЕНТЫ
   * ================================================================= */
  var els = {
    mapEl:          document.getElementById('map'),
    peopleCarousel: document.getElementById('people-carousel'),
    timelineList:   document.getElementById('timeline-list'),
    aboutTemplate:  document.getElementById('about-template'),
    peopleShowAll:  document.getElementById('people-show-all'),
    peopleAllRoot:  document.getElementById('people-all'),
    peopleAllGrid:  document.getElementById('people-all-grid'),
    peopleAllClose: document.getElementById('people-all-close'),
  };

  /* ===================================================================
   * УТИЛИТЫ
   * ================================================================= */

  /** Экранирование текста перед вставкой через innerHTML. */
  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /**
   * SVG-плейсхолдер (data-URI) — запасное фото, если файла нет в /assets
   * или у места photo == null. Проект работает офлайн и без реальных фото.
   */
  function placeholderImage(text) {
    var label = escapeHtml(String(text || 'Фото')).slice(0, 36);
    var svg =
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="300">' +
      '<rect width="100%" height="100%" fill="#ece6d8"/>' +
      '<rect x="6" y="6" width="388" height="288" fill="none" ' +
      'stroke="#bcae93" stroke-width="2" stroke-dasharray="8 5"/>' +
      '<text x="50%" y="46%" font-family="Georgia,serif" font-size="22" ' +
      'fill="#7a2e2e" text-anchor="middle">★ 1941—1945</text>' +
      '<text x="50%" y="60%" font-family="Georgia,serif" font-size="15" ' +
      'fill="#6b6457" text-anchor="middle">' + label + '</text>' +
      '</svg>';
    return 'data:image/svg+xml;charset=UTF-8,' + encodeURIComponent(svg);
  }

  /* ===================================================================
   * СКРОЛЛ-ЛОК (Set-счётчик)
   * ================================================================= */
  var _scrollLocks = new Set();

  function lockScroll(key) {
    _scrollLocks.add(key);
    document.body.classList.add('no-scroll');
  }

  function unlockScroll(key) {
    _scrollLocks.delete(key);
    if (_scrollLocks.size === 0) {
      document.body.classList.remove('no-scroll');
    }
  }

  /* ===================================================================
   * КАРТА LEAFLET + ПОДЛОЖКА CARTO VOYAGER
   *
   * buildPlaceContent(place) — HTML модалки: крупное фото + название + полное описание.
   * renderMarkers()        — пересоздаёт метки из Store.getPlaces().
   * initMap()              — инициализация карты и слоёв.
   * ================================================================= */

  /**
   * HTML содержимого БОЛЬШОЙ модалки места (тот же универсальный #modal,
   * что и для людей): крупное фото + название/год + полное описание.
   */
  function buildPlaceContent(place) {
    var photo = place.photo || null;
    var src   = (photo && photo.src) ? photo.src : placeholderImage(place.name);
    var alt   = (photo && photo.alt) ? photo.alt : place.name;
    var fallback = placeholderImage(place.name);

    return (
      '<img class="place-modal__photo"' +
      ' src="' + escapeHtml(src) + '"' +
      ' alt="' + escapeHtml(alt) + '"' +
      ' onerror="this.onerror=null;this.src=\'' + fallback + '\'">' +
      '<div class="place-modal__body">' +
      '<h2 id="modal-title" class="place-modal__title">' + escapeHtml(place.name) +
        (place.year ? ' <span class="place-modal__year">' + escapeHtml(String(place.year)) + ' г.</span>' : '') +
      '</h2>' +
      '<p class="place-modal__desc">' + escapeHtml(place.fullDesc || place.shortDesc || '') + '</p>' +
      '</div>'
    );
  }

  /** Открыть большую модалку места (вызывается по клику на метку). */
  function openPlaceModal(place) {
    Modal.open(buildPlaceContent(place));
  }

  /**
   * Пересоздаёт все метки: очищает слой и добавляет заново из Store.
   * Вызывается при инициализации и из подписки Store.onPlacesChange.
   */
  function renderMarkers() {
    if (!placesLayer) return;
    placesLayer.clearLayers();
    Store.getPlaces().forEach(function (place) {
      if (!place.coords) return;
      var marker = L.marker(place.coords);
      // Короткая подпись-tooltip с названием при наведении (не попап)
      marker.bindTooltip(escapeHtml(place.name), { direction: 'top', offset: [0, -8] });
      // Клик по метке → БОЛЬШАЯ универсальная модалка (не маленький попап Leaflet)
      marker.on('click', function () { openPlaceModal(place); });
      placesLayer.addLayer(marker);
    });
  }

  /** Инициализация карты Leaflet с тёмной подложкой CARTO Dark Matter. */
  function initMap() {
    if (!window.L || !els.mapEl) {
      console.warn('Leaflet не загружен — карта не инициализирована.');
      return;
    }

    // Метки Leaflet по умолчанию: задаём пути к иконкам на CDN (иначе они
    // не отображаются при подключении через unpkg — известная особенность).
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });

    map = L.map(els.mapEl, { scrollWheelZoom: true }).setView(CITY_CENTER, CITY_ZOOM);

    // Подложка CARTO Dark Matter (тёмная, бесплатно, без ключа). Атрибуция обязательна.
    L.tileLayer(
      'https://{s}.basemaps.cartocdn.com/rastertiles/dark_all/{z}/{x}/{y}{r}.png',
      {
        subdomains: 'abcd',
        maxZoom: 20,
        attribution:
          '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
          'contributors © <a href="https://carto.com/attributions">CARTO</a>',
      }
    ).addTo(map);

    // Общий слой для меток — его и пересоздаём при изменениях данных
    placesLayer = L.layerGroup().addTo(map);
    renderMarkers();

    mapReady = true;

    // Подстраховка: если контейнер дорисовался позже — пересчитать размер
    setTimeout(function () { if (map) map.invalidateSize(); }, 250);
  }

  /* ===================================================================
   * УНИВЕРСАЛЬНОЕ МОДАЛЬНОЕ ОКНО (для людей и «О проекте»)
   *
   * Доступность: role="dialog", aria-modal, перенос фокуса, фокус-трап,
   * возврат фокуса на триггер, блокировка прокрутки body.
   * ================================================================= */
  var Modal = (function () {
    var root      = document.getElementById('modal');
    var dialog    = root.querySelector('.modal__dialog');
    var contentEl = document.getElementById('modal-content');
    var lastFocused = null;

    function getFocusable() {
      return Array.prototype.slice.call(
        dialog.querySelectorAll(
          'button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])'
        )
      ).filter(function (el) { return !el.disabled && el.offsetParent !== null; });
    }

    function trapFocus(e) {
      if (e.key !== 'Tab') return;
      var focusable = getFocusable();
      if (!focusable.length) { e.preventDefault(); dialog.focus(); return; }
      var first = focusable[0], last = focusable[focusable.length - 1];
      if (e.shiftKey && document.activeElement === first) {
        e.preventDefault(); last.focus();
      } else if (!e.shiftKey && document.activeElement === last) {
        e.preventDefault(); first.focus();
      }
    }

    function open(html) {
      lastFocused = document.activeElement;
      contentEl.innerHTML = html;
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      lockScroll('modal');
      var closeBtn = root.querySelector('.modal__close');
      (closeBtn || dialog).focus();
    }

    function close() {
      if (!root.classList.contains('is-open')) return;
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      unlockScroll('modal');
      if (lastFocused && typeof lastFocused.focus === 'function') lastFocused.focus();
    }

    function isOpen() { return root.classList.contains('is-open'); }

    root.addEventListener('click', function (e) {
      if (e.target.hasAttribute('data-close')) close();
    });
    document.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'Tab') trapFocus(e);
    });

    return { open: open, close: close, isOpen: isOpen };
  })();

  /* ===================================================================
   * КАРТОЧКА ЧЕЛОВЕКА — ШАБЛОН HTML (три зоны фиксированной высоты)
   * ================================================================= */
  function buildPersonCard(person) {
    var photoObj = person.photo || person.image || null;
    var photoSrc = (photoObj && photoObj.src) ? photoObj.src : '';
    var photoAlt = (photoObj && photoObj.alt) ? photoObj.alt : person.name;
    var imgSrc      = photoSrc || placeholderImage(person.name);
    var imgFallback = placeholderImage(person.name);

    return (
      '<button class="person-card" type="button"' +
      ' data-person-id="' + escapeHtml(person.id) + '"' +
      ' aria-haspopup="dialog"' +
      ' aria-label="Подробнее: ' + escapeHtml(person.name) + '">' +
      '<div class="person-card__photo-wrap">' +
      '<img class="person-card__photo"' +
      ' src="' + escapeHtml(imgSrc) + '"' +
      ' alt="' + escapeHtml(photoAlt) + '"' +
      ' loading="lazy"' +
      ' onerror="this.onerror=null;this.src=\'' + imgFallback + '\'">' +
      '</div>' +
      '<div class="person-card__header">' +
      '<p class="person-card__name">' + escapeHtml(person.name) + '</p>' +
      '<p class="person-card__role">' + escapeHtml(person.role || '') + '</p>' +
      '</div>' +
      '<div class="person-card__body">' +
      '<p class="person-card__years">' + escapeHtml(person.years || '') + '</p>' +
      '<p class="person-card__text">' + escapeHtml(person.text || '') + '</p>' +
      '</div>' +
      '</button>'
    );
  }

  /* ===================================================================
   * HTML ДЕТАЛЬНОЙ КАРТОЧКИ ЧЕЛОВЕКА (для модалки)
   * ================================================================= */
  function buildPersonContent(person) {
    var photoObj = person.photo || person.image || null;
    var photoHtml = '';
    if (photoObj && photoObj.src) {
      var fallback = placeholderImage(person.name);
      photoHtml =
        '<img class="person-modal__photo"' +
        ' src="' + escapeHtml(photoObj.src) + '"' +
        ' alt="' + escapeHtml(photoObj.alt || person.name) + '"' +
        ' onerror="this.onerror=null;this.src=\'' + fallback + '\'">';
    }
    return (
      photoHtml +
      '<div class="person-modal__body">' +
      '<h2 id="modal-title" class="person-modal__name">' + escapeHtml(person.name) + '</h2>' +
      '<p class="person-modal__meta">' +
        '<strong>' + escapeHtml(person.role || '') + '</strong>' +
        (person.years ? ' · ' + escapeHtml(person.years) : '') +
      '</p>' +
      '<p class="person-modal__bio">' + escapeHtml(person.fullBio || person.text || '') + '</p>' +
      '</div>'
    );
  }

  function openPersonModal(person) {
    Modal.open(buildPersonContent(person));
  }

  /* ===================================================================
   * РЕНДЕР + КАРУСЕЛЬ «ЛЮДИ ВОЙНЫ» (jQuery + Slick)
   * ================================================================= */
  function renderPeople() {
    if (window.jQuery) {
      var $c = window.jQuery(els.peopleCarousel);
      if ($c.hasClass('slick-initialized')) $c.slick('unslick');
    }

    els.peopleCarousel.innerHTML = Store.getPeople().map(function (person) {
      return '<div class="person-slide">' + buildPersonCard(person) + '</div>';
    }).join('');

    if (window.jQuery) {
      window.jQuery(els.peopleCarousel).slick({
        slidesToShow: 3,
        slidesToScroll: 1,
        arrows: true,
        dots: true,
        infinite: true,
        speed: 450,
        autoplay: false,
        responsive: [
          { breakpoint: 1024, settings: { slidesToShow: 2 } },
          { breakpoint: 720,  settings: { slidesToShow: 1 } },
        ],
      });
    }
  }

  /* ===================================================================
   * OVERLAY «ВСЕ ЛЮДИ ВОЙНЫ» (#people-all)
   * ================================================================= */
  var PeopleAll = (function () {
    var root     = els.peopleAllRoot;
    var grid     = els.peopleAllGrid;
    var closeBtn = els.peopleAllClose;
    var gridReady = false;

    function renderGrid() {
      grid.innerHTML = Store.getPeople().map(buildPersonCard).join('');
      gridReady = true;
    }

    function open() {
      if (!gridReady) renderGrid();
      lockScroll('people-all');
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      if (closeBtn) closeBtn.focus();
    }

    function close() {
      if (!root.classList.contains('is-open')) return;
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      unlockScroll('people-all');
      if (els.peopleShowAll) els.peopleShowAll.focus();
    }

    function isOpen() { return root.classList.contains('is-open'); }
    function invalidate() { gridReady = false; }

    if (closeBtn) closeBtn.addEventListener('click', close);

    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen() && !Modal.isOpen()) close();
    });

    if (grid) {
      grid.addEventListener('click', function (e) {
        var card = e.target.closest('.person-card');
        if (!card) return;
        var person = Store.getPeople().find(function (p) { return p.id === card.dataset.personId; });
        if (person) openPersonModal(person);
      });
    }

    return { open: open, close: close, isOpen: isOpen, invalidate: invalidate };
  })();

  /* ===================================================================
   * ХРОНОЛОГИЯ (ванильный JS)
   * ================================================================= */
  function renderTimeline() {
    els.timelineList.innerHTML = TIMELINE.map(function (ev) {
      return (
        '<li class="timeline__item">' +
        '<span class="timeline__date">' + escapeHtml(ev.date) + '</span>' +
        '<h3 class="timeline__item-title">' + escapeHtml(ev.title) + '</h3>' +
        '<p class="timeline__text">' + escapeHtml(ev.text) + '</p>' +
        '</li>'
      );
    }).join('');
  }

  /* ===================================================================
   * МОБИЛЬНОЕ МЕНЮ (бургер)
   * ================================================================= */
  function initBurgerMenu() {
    var toggle = document.querySelector('.site-nav__toggle');
    var menu   = document.getElementById('primary-menu');
    if (!toggle || !menu) return;

    toggle.addEventListener('click', function () {
      var isOpen = menu.classList.toggle('is-open');
      toggle.setAttribute('aria-expanded', String(isOpen));
    });
    menu.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') {
        menu.classList.remove('is-open');
        toggle.setAttribute('aria-expanded', 'false');
      }
    });
  }

  /* ===================================================================
   * ТОЧКА ВХОДА
   * ================================================================= */
  document.addEventListener('DOMContentLoaded', function () {

    /* --- Карта Leaflet --- */
    initMap();

    /* --- Первоначальный рендер людей и хронологии --- */
    renderPeople();
    renderTimeline();

    /* --- Делегированный клик по карточке в карусели «Люди войны» --- */
    els.peopleCarousel.addEventListener('click', function (e) {
      var card = e.target.closest('.person-card');
      if (!card) return;
      var person = Store.getPeople().find(function (p) { return p.id === card.dataset.personId; });
      if (person) openPersonModal(person);
    });

    /* --- UI: бургер-меню --- */
    initBurgerMenu();

    /* --- Кнопка «О проекте» --- */
    document.querySelectorAll('[data-open-modal="about"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var menu   = document.getElementById('primary-menu');
        var toggle = document.querySelector('.site-nav__toggle');
        if (menu)   menu.classList.remove('is-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        var html = els.aboutTemplate ? els.aboutTemplate.innerHTML : '<p>О проекте</p>';
        Modal.open(html);
      });
    });

    /* --- Кнопка «Показать всех людей войны» --- */
    if (els.peopleShowAll) {
      els.peopleShowAll.addEventListener('click', function () { PeopleAll.open(); });
    }

    /* --- Подписки Store --- */
    // Места: пересоздаём метки на карте при изменениях из админки
    Store.onPlacesChange(function () { renderMarkers(); });
    // Люди: пересоздаём карусель и инвалидируем overlay
    Store.onPeopleChange(function () {
      PeopleAll.invalidate();
      renderPeople();
    });
  });
})();
