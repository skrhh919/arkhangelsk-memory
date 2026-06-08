/**
 * app.js — логика публичной части сайта.
 *
 * Что делает и чем:
 *   • Leaflet (CDN) — интерактивная карта со светлой подложкой CARTO Voyager;
 *     метки и попап-модалки мест.
 *   • jQuery + Slick — карусель в секции «Люди войны».
 *   • Store (store.js) — АСИНХРОННО берёт места/людей с сервера (REST API).
 *   • utils.js — escapeHtml / placeholderImage.
 * Данные подгружаются с сервера через await; при ошибке показываем сообщение.
 * Делегированные обработчики кликов вешаются ОДИН РАЗ в DOMContentLoaded.
 */
(function () {
  'use strict';

  /* ===================================================================
   * СОСТОЯНИЕ
   * map/placesLayer — карта Leaflet и слой меток; peopleCache — последний
   * загруженный список людей (для карусели, overlay и поиска по клику).
   * ================================================================= */
  var map = null;
  var placesLayer = null;
  var peopleCache = [];

  var CITY_CENTER = [64.539, 40.516]; // Архангельск
  var CITY_ZOOM   = 13;

  /* ===================================================================
   * ССЫЛКИ НА DOM-ЭЛЕМЕНТЫ (берём один раз)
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
   * СКРОЛЛ-ЛОК (Set-счётчик)
   * Блокирует прокрутку body, пока открыта модалка/overlay; снимает блок
   * только когда закрыты все (хранит ключи в Set).
   * ================================================================= */
  var _scrollLocks = new Set();
  function lockScroll(key)   { _scrollLocks.add(key);   document.body.classList.add('no-scroll'); }
  function unlockScroll(key) { _scrollLocks.delete(key); if (_scrollLocks.size === 0) document.body.classList.remove('no-scroll'); }

  /* ===================================================================
   * ПОКАЗ ОШИБКИ ЗАГРУЗКИ
   * Вставляет понятное сообщение в указанный контейнер (вместо «молчаливой»
   * ошибки), когда данные не удалось получить с сервера.
   * ================================================================= */
  function showDataError(container, message) {
    if (!container) return;
    container.innerHTML = '<p class="data-error">' + escapeHtml(message) + '</p>';
  }

  /* ===================================================================
   * КАРТА LEAFLET + ПОДЛОЖКА CARTO VOYAGER
   * initMap() создаёт карту, подложку и пустой слой меток; loadPlaces()
   * асинхронно берёт места с сервера и рисует метки.
   * ================================================================= */

  /* HTML большой модалки места: квадратное фото + название/год + полное описание. */
  function buildPlaceContent(place) {
    var photo = place.photo || null;
    var src   = (photo && photo.src) ? photo.src : placeholderImage(place.name);
    var alt   = (photo && photo.alt) ? photo.alt : place.name;
    var fb    = placeholderImage(place.name);
    return (
      '<img class="place-modal__photo" src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt) + '"' +
      ' onerror="this.onerror=null;this.src=\'' + fb + '\'">' +
      '<div class="place-modal__body">' +
      '<h2 id="modal-title" class="place-modal__title">' + escapeHtml(place.name) +
        (place.year ? ' <span class="place-modal__year">' + escapeHtml(String(place.year)) + ' г.</span>' : '') +
      '</h2>' +
      '<p class="place-modal__desc">' + escapeHtml(place.fullDesc || place.shortDesc || '') + '</p>' +
      '</div>'
    );
  }

  /* Открыть модалку места (по клику на метку). */
  function openPlaceModal(place) { Modal.open(buildPlaceContent(place)); }

  /* Перерисовать метки из массива мест: очистить слой и добавить заново. */
  function renderMarkers(places) {
    if (!placesLayer) return;
    placesLayer.clearLayers();
    places.forEach(function (place) {
      if (!place.coords) return;
      var marker = L.marker(place.coords);
      marker.bindTooltip(escapeHtml(place.name), { direction: 'top', offset: [0, -8] }); // подпись при наведении
      marker.on('click', function () { openPlaceModal(place); });                        // клик → модалка
      placesLayer.addLayer(marker);
    });
  }

  /* Инициализация карты Leaflet (подложка + пустой слой меток). */
  function initMap() {
    if (!window.L || !els.mapEl) { console.warn('Leaflet не загружен.'); return; }

    // Пути к иконкам меток на CDN (иначе при подключении через unpkg не видны).
    delete L.Icon.Default.prototype._getIconUrl;
    L.Icon.Default.mergeOptions({
      iconRetinaUrl: 'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon-2x.png',
      iconUrl:       'https://unpkg.com/leaflet@1.9.4/dist/images/marker-icon.png',
      shadowUrl:     'https://unpkg.com/leaflet@1.9.4/dist/images/marker-shadow.png',
    });

    map = L.map(els.mapEl, { scrollWheelZoom: true }).setView(CITY_CENTER, CITY_ZOOM);
    L.tileLayer('https://{s}.basemaps.cartocdn.com/rastertiles/voyager/{z}/{x}/{y}{r}.png', {
      subdomains: 'abcd',
      maxZoom: 20,
      attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a> ' +
                   'contributors © <a href="https://carto.com/attributions">CARTO</a>',
    }).addTo(map);

    placesLayer = L.layerGroup().addTo(map);
    setTimeout(function () { if (map) map.invalidateSize(); }, 250); // на случай поздней раскладки
  }

  /* Асинхронно загрузить места с сервера и нарисовать метки. */
  async function loadPlaces() {
    try {
      var places = await Store.getPlaces();
      renderMarkers(places);
    } catch (e) {
      console.error('Не удалось загрузить места:', e);
      // Базовая карта остаётся, но предупреждаем под заголовком секции.
      var sec = document.querySelector('#map-section .section-head');
      if (sec) sec.insertAdjacentHTML('beforeend', '<p class="data-error">' + escapeHtml(e.message) + '</p>');
    }
  }

  /* ===================================================================
   * УНИВЕРСАЛЬНОЕ МОДАЛЬНОЕ ОКНО (#modal)
   * Один компонент для модалок места, человека и «О проекте».
   * Доступность: фокус-трап, Esc, клик по фону (data-close), возврат фокуса,
   * блокировка прокрутки.
   * ================================================================= */
  var Modal = (function () {
    var root      = document.getElementById('modal');
    var dialog    = root.querySelector('.modal__dialog');
    var contentEl = document.getElementById('modal-content');
    var lastFocused = null;

    function getFocusable() {
      return Array.prototype.slice.call(
        dialog.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')
      ).filter(function (el) { return !el.disabled && el.offsetParent !== null; });
    }
    function trapFocus(e) {
      if (e.key !== 'Tab') return;
      var f = getFocusable();
      if (!f.length) { e.preventDefault(); dialog.focus(); return; }
      var first = f[0], last = f[f.length - 1];
      if (e.shiftKey && document.activeElement === first) { e.preventDefault(); last.focus(); }
      else if (!e.shiftKey && document.activeElement === last) { e.preventDefault(); first.focus(); }
    }
    function open(html) {
      lastFocused = document.activeElement;
      contentEl.innerHTML = html;
      root.classList.add('is-open');
      root.setAttribute('aria-hidden', 'false');
      lockScroll('modal');
      (root.querySelector('.modal__close') || dialog).focus();
    }
    function close() {
      if (!root.classList.contains('is-open')) return;
      root.classList.remove('is-open');
      root.setAttribute('aria-hidden', 'true');
      unlockScroll('modal');
      if (lastFocused && lastFocused.focus) lastFocused.focus();
    }
    function isOpen() { return root.classList.contains('is-open'); }

    root.addEventListener('click', function (e) { if (e.target.hasAttribute('data-close')) close(); });
    document.addEventListener('keydown', function (e) {
      if (!isOpen()) return;
      if (e.key === 'Escape') close();
      else if (e.key === 'Tab') trapFocus(e);
    });
    return { open: open, close: close, isOpen: isOpen };
  })();

  /* ===================================================================
   * КАРТОЧКИ ЛЮДЕЙ (HTML-шаблоны)
   * buildPersonCard — карточка для карусели и сетки overlay (квадратное фото);
   * buildPersonContent — содержимое модалки человека (фото + биография).
   * ================================================================= */
  function buildPersonCard(person) {
    var photo = person.photo || null;
    var src   = (photo && photo.src) ? photo.src : placeholderImage(person.name);
    var alt   = (photo && photo.alt) ? photo.alt : person.name;
    var fb    = placeholderImage(person.name);
    return (
      '<button class="person-card" type="button" data-person-id="' + escapeHtml(person.id) + '"' +
      ' aria-haspopup="dialog" aria-label="Подробнее: ' + escapeHtml(person.name) + '">' +
      '<div class="person-card__photo-wrap">' +
      '<img class="person-card__photo" src="' + escapeHtml(src) + '" alt="' + escapeHtml(alt) + '"' +
      ' loading="lazy" onerror="this.onerror=null;this.src=\'' + fb + '\'"></div>' +
      '<div class="person-card__header">' +
      '<p class="person-card__name">' + escapeHtml(person.name) + '</p>' +
      '<p class="person-card__role">' + escapeHtml(person.role || '') + '</p></div>' +
      '<div class="person-card__body">' +
      '<p class="person-card__years">' + escapeHtml(person.years || '') + '</p>' +
      '<p class="person-card__text">' + escapeHtml(person.text || '') + '</p></div>' +
      '</button>'
    );
  }

  function buildPersonContent(person) {
    var photo = person.photo || null;
    var photoHtml = '';
    if (photo && photo.src) {
      var fb = placeholderImage(person.name);
      photoHtml = '<img class="person-modal__photo" src="' + escapeHtml(photo.src) +
        '" alt="' + escapeHtml(photo.alt || person.name) +
        '" onerror="this.onerror=null;this.src=\'' + fb + '\'">';
    }
    return (
      photoHtml +
      '<div class="person-modal__body">' +
      '<h2 id="modal-title" class="person-modal__name">' + escapeHtml(person.name) + '</h2>' +
      '<p class="person-modal__meta"><strong>' + escapeHtml(person.role || '') + '</strong>' +
        (person.years ? ' · ' + escapeHtml(person.years) : '') + '</p>' +
      '<p class="person-modal__bio">' + escapeHtml(person.fullBio || person.text || '') + '</p>' +
      '</div>'
    );
  }

  function openPersonModal(person) { Modal.open(buildPersonContent(person)); }

  /* ===================================================================
   * КАРУСЕЛЬ «ЛЮДИ ВОЙНЫ» (jQuery + Slick)
   * renderPeople(people) — вставляет карточки и (пере)инициализирует Slick;
   * loadPeople() — асинхронно берёт людей с сервера, кэширует и рисует.
   * ================================================================= */
  function renderPeople(people) {
    var $ = window.jQuery;
    // Корректно разрушаем прежний слайдер перед заменой разметки.
    if ($) { var $c = $(els.peopleCarousel); if ($c.hasClass('slick-initialized')) $c.slick('unslick'); }

    els.peopleCarousel.innerHTML = people.map(function (p) {
      return '<div class="person-slide">' + buildPersonCard(p) + '</div>';
    }).join('');

    // Инициализируем Slick заново на свежей разметке.
    if ($) {
      $(els.peopleCarousel).slick({
        slidesToShow: 3, slidesToScroll: 1, arrows: true, dots: true,
        infinite: true, speed: 450, autoplay: false,
        responsive: [
          { breakpoint: 1024, settings: { slidesToShow: 2 } },
          { breakpoint: 720,  settings: { slidesToShow: 1 } },
        ],
      });
    }
  }

  async function loadPeople() {
    try {
      peopleCache = await Store.getPeople();
      renderPeople(peopleCache);
      PeopleAll.invalidate(); // overlay перерисует сетку при следующем открытии
    } catch (e) {
      console.error('Не удалось загрузить людей:', e);
      showDataError(els.peopleCarousel, e.message);
    }
  }

  /* ===================================================================
   * OVERLAY «ВСЕ ЛЮДИ ВОЙНЫ» (#people-all)
   * Полноэкранная сетка всех людей; строится из peopleCache. Клик по карточке
   * открывает модалку человека. Esc закрывает overlay (если модалка закрыта).
   * ================================================================= */
  var PeopleAll = (function () {
    var root = els.peopleAllRoot, grid = els.peopleAllGrid, closeBtn = els.peopleAllClose;
    var gridReady = false;

    function renderGrid() { grid.innerHTML = peopleCache.map(buildPersonCard).join(''); gridReady = true; }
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
    if (grid) grid.addEventListener('click', function (e) {
      var card = e.target.closest('.person-card');
      if (!card) return;
      var person = peopleCache.find(function (p) { return p.id === card.dataset.personId; });
      if (person) openPersonModal(person);
    });

    return { open: open, close: close, isOpen: isOpen, invalidate: invalidate };
  })();

  /* ===================================================================
   * ХРОНОЛОГИЯ
   * Рендерит таймлайн из глобального массива TIMELINE (data.js) — эти данные
   * не хранятся в БД и не меняются из админки.
   * ================================================================= */
  function renderTimeline() {
    els.timelineList.innerHTML = TIMELINE.map(function (ev) {
      return '<li class="timeline__item">' +
        '<span class="timeline__date">' + escapeHtml(ev.date) + '</span>' +
        '<h3 class="timeline__item-title">' + escapeHtml(ev.title) + '</h3>' +
        '<p class="timeline__text">' + escapeHtml(ev.text) + '</p></li>';
    }).join('');
  }

  /* ===================================================================
   * МОБИЛЬНОЕ МЕНЮ (бургер)
   * Открывает/закрывает выпадающее меню в шапке на узких экранах.
   * ================================================================= */
  function initBurgerMenu() {
    var toggle = document.querySelector('.site-nav__toggle');
    var menu   = document.getElementById('primary-menu');
    if (!toggle || !menu) return;
    toggle.addEventListener('click', function () {
      toggle.setAttribute('aria-expanded', String(menu.classList.toggle('is-open')));
    });
    menu.addEventListener('click', function (e) {
      if (e.target.tagName === 'A') { menu.classList.remove('is-open'); toggle.setAttribute('aria-expanded', 'false'); }
    });
  }

  /* ===================================================================
   * ТОЧКА ВХОДА
   * Инициализирует карту/таймлайн/меню, навешивает обработчики и запускает
   * асинхронную загрузку данных с сервера.
   * ================================================================= */
  document.addEventListener('DOMContentLoaded', function () {
    initMap();
    renderTimeline();
    initBurgerMenu();

    // Клик по карточке в карусели → модалка человека (делегирование).
    els.peopleCarousel.addEventListener('click', function (e) {
      var card = e.target.closest('.person-card');
      if (!card) return;
      var person = peopleCache.find(function (p) { return p.id === card.dataset.personId; });
      if (person) openPersonModal(person);
    });

    // Кнопка «О проекте» → модалка с текстом из <template>.
    document.querySelectorAll('[data-open-modal="about"]').forEach(function (btn) {
      btn.addEventListener('click', function () {
        var menu = document.getElementById('primary-menu');
        var toggle = document.querySelector('.site-nav__toggle');
        if (menu) menu.classList.remove('is-open');
        if (toggle) toggle.setAttribute('aria-expanded', 'false');
        Modal.open(els.aboutTemplate ? els.aboutTemplate.innerHTML : '<p>О проекте</p>');
      });
    });

    // Кнопка «Показать всех людей войны».
    if (els.peopleShowAll) els.peopleShowAll.addEventListener('click', function () { PeopleAll.open(); });

    // Асинхронная загрузка данных с сервера (карта + карусель).
    loadPlaces();
    loadPeople();
  });
})();
