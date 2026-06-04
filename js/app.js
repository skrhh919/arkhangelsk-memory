/**
 * app.js — основная логика проекта.
 *
 * ПРИНЦИП РАЗДЕЛЕНИЯ ОТВЕТСТВЕННОСТИ:
 *   • ВАНИЛЬНЫЙ JavaScript (ES6+) — вся смысловая логика:
 *       карта, метки, рендер, модалки, overlay, скролл-лок, доступность.
 *   • jQuery + Slick — ТОЛЬКО для UI-слайдеров.
 *   • Store (store.js) — единый источник данных (localStorage).
 *     app.js не обращается к глобальным PLACES/PEOPLE напрямую,
 *     а всегда читает через Store.getPlaces()/Store.getPeople().
 *
 * Ключевые архитектурные решения:
 *   - Делегированные обработчики кликов добавляются ОДИН РАЗ в DOMContentLoaded,
 *     а не внутри render-функций — это предотвращает дублирование слушателей
 *     при повторных перерисовках.
 *   - addPlacemarkToMap() вынесена отдельно от initMap(), чтобы refreshMap()
 *     мог пересоздать все метки после изменений в Store.
 *   - PeopleAll.invalidate() сбрасывает кэш сетки при изменении людей.
 */
(function () {
  'use strict';

  /* ===================================================================
   * СОСТОЯНИЕ
   * ================================================================= */
  var map      = null;      // экземпляр ymaps.Map
  var mapReady = false;     // флаг успешной инициализации карты
  var placemarks = {};      // { [id]: ymaps.Placemark }
  var currentId  = null;    // id выбранного места (для подсветки в списке)

  var CITY_CENTER = [64.539, 40.516]; // Архангельск
  var CITY_ZOOM   = 12;

  /* ===================================================================
   * ССЫЛКИ НА DOM-ЭЛЕМЕНТЫ
   * ================================================================= */
  var els = {
    list:           document.getElementById('places-list'),
    peopleCarousel: document.getElementById('people-carousel'),
    timelineList:   document.getElementById('timeline-list'),
    mapFallback:    document.getElementById('map-fallback'),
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
   * SVG-плейсхолдер (data-URI) — запасное изображение.
   * Проект работает офлайн и без реальных фотографий.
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

  /** <img> с автоподстановкой плейсхолдера через onerror. */
  function imgTag(src, alt, className) {
    var escapedAlt = escapeHtml(alt || '');
    var fallback   = placeholderImage(alt);
    return (
      '<img class="' + (className || '') + '"' +
      ' src="' + escapeHtml(src) + '"' +
      ' alt="' + escapedAlt + '"' +
      ' loading="lazy"' +
      ' onerror="this.onerror=null;this.src=\'' + fallback + '\'">'
    );
  }

  /* ===================================================================
   * СКРОЛЛ-ЛОК (Set-счётчик)
   *
   * Когда одновременно открыты два overlay (people-all + modal),
   * body.no-scroll снимается только после закрытия ОБОИХ.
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
   * УНИВЕРСАЛЬНОЕ МОДАЛЬНОЕ ОКНО
   *
   * Один DOM-элемент #modal, содержимое подставляется динамически.
   * Используется для: карточки места, деталей человека, «О проекте».
   *
   * Доступность: role="dialog", aria-modal, aria-labelledby,
   * перенос фокуса, фокус-трап Tab/Shift+Tab, возврат фокуса при закрытии.
   * ================================================================= */
  var Modal = (function () {
    var root      = document.getElementById('modal');
    var dialog    = root.querySelector('.modal__dialog');
    var contentEl = document.getElementById('modal-content');

    var lastFocused = null;
    var onCloseHook = null;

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

    /**
     * Открыть окно.
     * @param {string} html    — HTML-содержимое
     * @param {object} [opts]  — { afterOpen(), onClose() }
     *   afterOpen: вызывается ПОСЛЕ рендера (для init Slick, когда видим)
     *   onClose:   вызывается ПЕРЕД закрытием (для unslick)
     */
    function open(html, opts) {
      opts = opts || {};
      lastFocused = document.activeElement;
      onCloseHook = opts.onClose || null;

      contentEl.innerHTML = html;
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      lockScroll('modal');

      var closeBtn = root.querySelector('.modal__close');
      (closeBtn || dialog).focus();

      if (typeof opts.afterOpen === 'function') {
        requestAnimationFrame(function () {
          requestAnimationFrame(opts.afterOpen);
        });
      }
    }

    function close() {
      if (!root.classList.contains('is-open')) return;
      if (typeof onCloseHook === 'function') { onCloseHook(); onCloseHook = null; }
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
   * SLICK-ГАЛЕРЕЯ (jQuery + Slick)
   * Инициализируется только в afterOpen-колбэке модалки,
   * когда элемент видим и размеры корректно рассчитываются.
   * ================================================================= */
  function initGallerySlider(galleryEl) {
    if (!window.jQuery || !galleryEl) return;
    var $g = window.jQuery(galleryEl);
    if ($g.hasClass('slick-initialized')) $g.slick('unslick');
    $g.slick({
      slidesToShow: 1, slidesToScroll: 1,
      arrows: true, dots: true, infinite: true,
      speed: 400, autoplay: false, adaptiveHeight: true,
    });
  }

  function destroyGallerySlider(galleryEl) {
    if (!window.jQuery || !galleryEl) return;
    var $g = window.jQuery(galleryEl);
    if ($g.hasClass('slick-initialized')) $g.slick('unslick');
  }

  /* ===================================================================
   * РЕНДЕР СПИСКА МЕСТ
   * Только обновляет innerHTML; слушатели кликов добавлены один раз снаружи.
   * ================================================================= */
  function renderPlacesList() {
    var places = Store.getPlaces();
    els.list.innerHTML = places.map(function (place) {
      var cat = CATEGORIES[place.category] || {};
      return (
        '<li>' +
        '<button class="place-item" type="button"' +
        ' data-id="' + escapeHtml(place.id) + '"' +
        ' style="--item-color:' + (cat.color || 'var(--color-primary)') + '"' +
        ' aria-current="false" aria-haspopup="dialog">' +
        '<span class="place-item__name">' + escapeHtml(place.name) + '</span>' +
        '<span class="place-item__meta">' +
          escapeHtml(cat.label || '') + ' · ' + escapeHtml(String(place.year)) +
        '</span>' +
        '</button></li>'
      );
    }).join('');
  }

  /* ===================================================================
   * HTML КАРТОЧКИ МЕСТА (для модалки)
   * ================================================================= */
  function buildPlaceContent(place) {
    var cat    = CATEGORIES[place.category] || {};
    var images = Array.isArray(place.images) ? place.images : [];
    var slides = images.map(function (im) {
      return '<div class="gallery-slide">' + imgTag(im.src, im.alt, '') + '</div>';
    }).join('');

    return (
      '<div class="modal__gallery" data-role="gallery">' + slides + '</div>' +
      '<div class="place-card__body">' +
      '<span class="place-card__chip" style="--chip-color:' +
        (cat.color || 'var(--color-primary)') + '">' + escapeHtml(cat.label || '') +
      '</span>' +
      '<h2 id="modal-title" class="place-card__title">' + escapeHtml(place.name) + '</h2>' +
      '<p class="place-card__meta">' +
        escapeHtml(place.address || '') + ' · ' + escapeHtml(String(place.year || '')) + ' г.' +
      '</p>' +
      '<p class="place-card__desc">' + escapeHtml(place.fullDesc || '') + '</p>' +
      '<p class="place-card__fact"><strong>Исторический факт:</strong> ' +
        escapeHtml(place.fact || '') + '</p>' +
      '</div>'
    );
  }

  /* ===================================================================
   * ВЫБОР МЕСТА
   * Синхронизирует: активный пункт списка, центр карты, модальное окно.
   * ================================================================= */
  function selectPlace(id) {
    var place = Store.getPlaces().find(function (p) { return p.id === id; });
    if (!place) return;

    currentId = id;

    // Подсветка активного пункта
    els.list.querySelectorAll('.place-item').forEach(function (btn) {
      btn.setAttribute('aria-current', btn.dataset.id === id ? 'true' : 'false');
    });

    // Центрирование карты
    if (mapReady && map) {
      map.panTo(place.coords, { flying: true, duration: 500 });
    }

    // Открытие модалки; Slick стартует ПОСЛЕ (afterOpen)
    Modal.open(buildPlaceContent(place), {
      afterOpen: function () {
        var g = document.querySelector('#modal-content [data-role="gallery"]');
        initGallerySlider(g);
      },
      onClose: function () {
        var g = document.querySelector('#modal-content [data-role="gallery"]');
        destroyGallerySlider(g);
      },
    });
  }

  /* ===================================================================
   * КАРТОЧКА ЧЕЛОВЕКА — ШАБЛОН HTML
   *
   * Структура (три зоны фиксированной высоты):
   *   [.person-card__photo-wrap] — фото с object-fit: cover
   *   [.person-card__header]     — ФИО (2-line clamp) + роль (1-line clamp)
   *   [.person-card__body]       — годы + описание (3-line clamp)
   *
   * Карточка — <button> для клавиатурной доступности (Tab, Enter).
   * Высота строго фиксирована CSS-переменной --person-card-h.
   * ================================================================= */
  function buildPersonCard(person) {
    // Фото: из поля photo или image (обратная совместимость)
    var photoObj = person.photo || person.image || null;
    var photoSrc = photoObj ? photoObj.src : '';
    var photoAlt = photoObj ? (photoObj.alt || person.name) : person.name;

    // Если src пустой — сразу плейсхолдер
    var imgSrc = photoSrc || placeholderImage(person.name);
    var imgFallback = placeholderImage(person.name);

    return (
      '<button class="person-card" type="button"' +
      ' data-person-id="' + escapeHtml(person.id) + '"' +
      ' aria-haspopup="dialog"' +
      ' aria-label="Подробнее: ' + escapeHtml(person.name) + '">' +

      /* ЗОНА 1: Фото */
      '<div class="person-card__photo-wrap">' +
      '<img class="person-card__photo"' +
      ' src="' + escapeHtml(imgSrc) + '"' +
      ' alt="' + escapeHtml(photoAlt) + '"' +
      ' loading="lazy"' +
      ' onerror="this.onerror=null;this.src=\'' + imgFallback + '\'">' +
      '</div>' +

      /* ЗОНА 2: ФИО + роль (фиксированная высота) */
      '<div class="person-card__header">' +
      '<p class="person-card__name">' + escapeHtml(person.name) + '</p>' +
      '<p class="person-card__role">' + escapeHtml(person.role || '') + '</p>' +
      '</div>' +

      /* ЗОНА 3: Годы + краткое описание (3-line clamp) */
      '<div class="person-card__body">' +
      '<p class="person-card__years">' + escapeHtml(person.years || '') + '</p>' +
      '<p class="person-card__text">' + escapeHtml(person.text || '') + '</p>' +
      '</div>' +

      '</button>'
    );
  }

  /* ===================================================================
   * HTML ДЕТАЛЬНОЙ КАРТОЧКИ ЧЕЛОВЕКА (для модалки)
   * Показывает полную биографию (поле fullBio).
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
   *
   * renderPeople() вызывается при инициализации и при изменении людей в Store.
   * Слушатель кликов добавлен один раз в DOMContentLoaded — не внутри функции.
   * ================================================================= */
  function renderPeople() {
    // Уничтожаем Slick перед пересозданием (если был инициализирован)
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
   * КАРТА ЯНДЕКСА
   *
   * addPlacemarkToMap(place) — добавляет ОДНУ метку (вынесено из initMap).
   * refreshMap()             — пересоздаёт все метки после изменений в Store.
   * initMap()                — первоначальная инициализация карты.
   * ================================================================= */

  function showMapFallback() {
    if (els.mapFallback) els.mapFallback.hidden = false;
  }

  /** Добавляет метку одного места на карту и регистрирует обработчик клика. */
  function addPlacemarkToMap(place) {
    if (!map) return;
    var cat = CATEGORIES[place.category] || {};
    var pm  = new ymaps.Placemark(
      place.coords,
      { hintContent: escapeHtml(place.name) },
      {
        preset: 'islands#circleDotIcon',
        iconColor: cat.color || '#3f5d3a',
        openBalloonOnClick: false,
      }
    );
    pm.events.add('click', function () { selectPlace(place.id); });
    placemarks[place.id] = pm;
    map.geoObjects.add(pm);
  }

  /**
   * Полная перерисовка карты: удаляет все метки и создаёт новые из Store.
   * Вызывается подпиской Store.onPlacesChange.
   */
  function refreshMap() {
    if (map) {
      // Удаляем все текущие метки
      Object.keys(placemarks).forEach(function (id) {
        map.geoObjects.remove(placemarks[id]);
        delete placemarks[id];
      });
      // Добавляем актуальные из Store
      Store.getPlaces().forEach(addPlacemarkToMap);
    }
    // Обновляем список рядом с картой
    renderPlacesList();
  }

  function initMap() {
    try {
      map = new ymaps.Map(
        'map',
        { center: CITY_CENTER, zoom: CITY_ZOOM, controls: ['zoomControl', 'fullscreenControl'] },
        { suppressMapOpenBlock: true }
      );
      Store.getPlaces().forEach(addPlacemarkToMap);
      mapReady = true;
    } catch (err) {
      console.error('Ошибка инициализации карты:', err);
      showMapFallback();
    }
  }

  /* ===================================================================
   * OVERLAY «ВСЕ ЛЮДИ ВОЙНЫ» (#people-all)
   *
   * Полноэкранный (position: fixed, z-index: 80), ниже основной модалки (100).
   * Карточки в сетке кликабельны → открывают Modal с деталями.
   * Esc: если Modal открыт — закрывает Modal (его слушатель приоритетнее);
   *      если Modal закрыт — закрывает overlay.
   * ================================================================= */
  var PeopleAll = (function () {
    var root     = els.peopleAllRoot;
    var grid     = els.peopleAllGrid;
    var closeBtn = els.peopleAllClose;
    var gridReady = false; // lazy render: сетка строится при первом открытии

    /** Рендер сетки всех карточек. Слушатель кликов добавлен один раз (ниже). */
    function renderGrid() {
      grid.innerHTML = Store.getPeople().map(buildPersonCard).join('');
      gridReady = true;
    }

    function open() {
      // Если данные изменились с последнего открытия — перерисуем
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

    /** Инвалидирует кэш сетки — следующее open() перерисует её. */
    function invalidate() { gridReady = false; }

    // Закрытие по крестику
    if (closeBtn) closeBtn.addEventListener('click', close);

    // Esc: только если основная модалка не открыта
    document.addEventListener('keydown', function (e) {
      if (e.key === 'Escape' && isOpen() && !Modal.isOpen()) close();
    });

    // Делегированный клик по карточке в сетке (добавлен ОДИН РАЗ здесь)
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
  window.__onYmapsLoadError = showMapFallback;

  document.addEventListener('DOMContentLoaded', function () {

    /* --- Первоначальный рендер --- */
    renderPlacesList();
    renderPeople();
    renderTimeline();

    /* --- Делегированные слушатели: добавляем ОДИН РАЗ --- */

    // Клик по пункту списка мест
    els.list.addEventListener('click', function (e) {
      var btn = e.target.closest('.place-item');
      if (btn) selectPlace(btn.dataset.id);
    });

    // Клик по карточке в карусели «Люди войны»
    els.peopleCarousel.addEventListener('click', function (e) {
      var card = e.target.closest('.person-card');
      if (!card) return;
      var person = Store.getPeople().find(function (p) { return p.id === card.dataset.personId; });
      if (person) openPersonModal(person);
    });

    /* --- UI: кнопки шапки и секции «Люди» --- */
    initBurgerMenu();

    // Кнопка «О проекте»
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

    // Кнопка «Показать всех людей войны»
    if (els.peopleShowAll) {
      els.peopleShowAll.addEventListener('click', function () { PeopleAll.open(); });
    }

    /* --- Подписки Store: перерисовка при изменениях из admin.html --- */
    Store.onPlacesChange(function () {
      refreshMap();
    });
    Store.onPeopleChange(function () {
      PeopleAll.invalidate();
      renderPeople();
    });

    /* --- Карта Яндекса (асинхронная инициализация) --- */
    if (window.ymaps && typeof window.ymaps.ready === 'function') {
      ymaps.ready(initMap);
    } else {
      setTimeout(function () {
        if (window.ymaps && typeof window.ymaps.ready === 'function') {
          ymaps.ready(initMap);
        } else {
          showMapFallback();
        }
      }, 2500);
    }
  });
})();
