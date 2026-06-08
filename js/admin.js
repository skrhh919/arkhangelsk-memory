/**
 * admin.js — логика админ-панели (вынесена из admin.html).
 *
 * Что делает и чем:
 *   • Клиентская «защита» по паролю (учебная, не настоящая безопасность).
 *   • Формы добавления/редактирования и списки мест/людей с удалением и валидацией.
 *   • Данные читает/пишет через Store (store.js) — это REST-запросы к Express,
 *     который хранит их в SQLite. Все операции асинхронные (async/await).
 *   • escapeHtml — из utils.js.
 * Подключается в admin.html ПОСЛЕ utils.js и store.js.
 *
 * Архитектура:
 *   • Вся специфика двух «видов» данных (места/люди) собрана в одном объекте
 *     LISTS — поэтому рендер списка, удаление и редактирование пишутся один раз
 *     и параметризуются видом ('place' | 'person').
 *   • Валидация форм — декларативная: массив правил { id, err, test, msg }.
 *   • Редактирование переиспользует POST: сервер делает INSERT OR REPLACE, то есть
 *     отправка объекта с уже существующим id перезаписывает запись (нового id нет).
 */
(function () {
  'use strict';

  /* ⚠️ УЧЕБНАЯ ЗАЩИТА: пароль в открытом виде. В реальном проекте — сервер. */
  var PASSWORD = 'admin1941';

  /* ---- Ссылки на элементы страницы ---- */
  var gateEl   = document.getElementById('admin-gate');
  var uiEl     = document.getElementById('admin-ui');
  var gateForm = document.getElementById('gate-form');
  var gatePass = document.getElementById('gate-password');
  var gateErr  = document.getElementById('gate-error');
  var toastEl  = document.getElementById('admin-toast');

  /* ===================================================================
   * СОСТОЯНИЕ
   * editing — какой id сейчас правим для каждого вида (null = режим добавления).
   * *Cache — последний загруженный с сервера список (чтобы «Изменить» брал
   * данные записи без повторного запроса).
   * ================================================================= */
  var editing = { place: null, person: null };
  var placesCache = [];
  var peopleCache = [];

  /* ===================================================================
   * TOAST — короткое всплывающее уведомление внизу справа.
   * ================================================================= */
  var toastTimer = null;
  function showToast(message, isError) {
    toastEl.textContent = message;
    toastEl.style.background = isError ? 'var(--color-accent)' : 'var(--color-primary-dark)';
    toastEl.classList.add('is-visible');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(function () { toastEl.classList.remove('is-visible'); }, 3200);
  }

  /* ===================================================================
   * АУТЕНТИФИКАЦИЯ
   * Пароль проверяется на клиенте; сессия запоминается в sessionStorage,
   * чтобы не вводить пароль после обновления страницы.
   * ================================================================= */
  function isAuthed() { return sessionStorage.getItem('admin_auth') === '1'; }

  async function enterAdmin() {
    gateEl.hidden = true;
    uiEl.hidden = false;
    await refreshAll(); // загрузить и показать актуальные данные с сервера
  }

  if (isAuthed()) enterAdmin();

  gateForm.addEventListener('submit', function (e) {
    e.preventDefault();
    gateErr.textContent = '';
    if (gatePass.value === PASSWORD) {
      sessionStorage.setItem('admin_auth', '1');
      enterAdmin();
    } else {
      gateErr.textContent = 'Неверный пароль. Попробуйте ещё раз.';
      gatePass.value = '';
      gatePass.focus();
    }
  });

  /* ===================================================================
   * ВАЛИДАЦИЯ ПОЛЕЙ
   * fieldError помечает поле красным и пишет сообщение; fieldOk снимает;
   * val — обрезанное значение поля; setVal — записать значение в поле.
   * ================================================================= */
  function fieldError(inputId, errId, message) {
    var inp = document.getElementById(inputId), err = document.getElementById(errId);
    if (inp) inp.classList.add('is-invalid');
    if (err) err.textContent = message;
  }
  function fieldOk(inputId, errId) {
    var inp = document.getElementById(inputId), err = document.getElementById(errId);
    if (inp) inp.classList.remove('is-invalid');
    if (err) err.textContent = '';
  }
  function val(id)         { return document.getElementById(id).value.trim(); }
  function setVal(id, v)   { var el = document.getElementById(id); if (el) el.value = (v == null ? '' : v); }

  /* validate — прогоняет массив правил по форме. Правило: { id, err, test, msg }.
     test(value) → true, если поле валидно. Возвращает общий результат (все ли ок). */
  function validate(rules) {
    var ok = true;
    rules.forEach(function (r) {
      if (r.test(val(r.id))) fieldOk(r.id, r.err);
      else { fieldError(r.id, r.err, r.msg); ok = false; }
    });
    return ok;
  }

  /* Снять все ошибки формы данного вида (по тем же правилам). */
  function clearErrors(kind) {
    (kind === 'place' ? placeRules : personRules).forEach(function (r) { fieldOk(r.id, r.err); });
  }

  /* ---- Декларативные правила валидации обеих форм ---- */
  var placeRules = [
    { id: 'pl-name',  err: 'pl-name-err',  test: function (v) { return v !== ''; }, msg: 'Введите название' },
    { id: 'pl-lat',   err: 'pl-lat-err',   test: function (v) { var n = parseFloat(v); return n >= 60 && n <= 70; }, msg: 'Широта: 60–70' },
    { id: 'pl-lng',   err: 'pl-lng-err',   test: function (v) { var n = parseFloat(v); return n >= 30 && n <= 55; }, msg: 'Долгота: 30–55' },
    { id: 'pl-short', err: 'pl-short-err', test: function (v) { return v !== ''; }, msg: 'Введите краткое описание' },
    { id: 'pl-full',  err: 'pl-full-err',  test: function (v) { return v !== ''; }, msg: 'Введите полное описание' },
  ];
  var personRules = [
    { id: 'pe-name', err: 'pe-name-err', test: function (v) { return v !== ''; }, msg: 'Введите имя' },
    { id: 'pe-role', err: 'pe-role-err', test: function (v) { return v !== ''; }, msg: 'Введите роль/должность' },
    { id: 'pe-text', err: 'pe-text-err', test: function (v) { return v !== ''; }, msg: 'Введите краткое описание' },
  ];

  /* ===================================================================
   * КОНФИГУРАЦИЯ ВИДОВ ДАННЫХ
   * Всё, чем места отличаются от людей, собрано здесь. Дальше рендер списка,
   * удаление и редактирование работают одинаково для обоих видов.
   * ================================================================= */
  var LISTS = {
    place: {
      listId: 'admin-places-list',
      formId: 'form-place', submitId: 'pl-submit', cancelId: 'pl-cancel', firstField: 'pl-name',
      addLabel: '+ Добавить место', editLabel: '💾 Сохранить изменения',
      empty: 'Нет ни одного места',
      confirmText: 'Удалить это место?\nОтменить нельзя.', deletedText: 'Место удалено',
      get:    function ()   { return Store.getPlaces(); },
      del:    function (id) { return Store.deletePlace(id); },
      save:   function (o)  { return Store.addPlace(o); },
      cache:  function ()   { return placesCache; },
      setCache: function (rows) { placesCache = rows; },
      meta:   function (p)  { return (p.year ? p.year + ' · ' : '') + (Array.isArray(p.coords) ? p.coords.join(', ') : ''); },
      fill:   function (it) {
        setVal('pl-name', it.name);
        setVal('pl-lat', Array.isArray(it.coords) ? it.coords[0] : '');
        setVal('pl-lng', Array.isArray(it.coords) ? it.coords[1] : '');
        setVal('pl-year', it.year || '');
        setVal('pl-photo', it.photo && it.photo.src ? it.photo.src : '');
        setVal('pl-short', it.shortDesc);
        setVal('pl-full', it.fullDesc);
      },
    },
    person: {
      listId: 'admin-people-list',
      formId: 'form-person', submitId: 'pe-submit', cancelId: 'pe-cancel', firstField: 'pe-name',
      addLabel: '+ Добавить человека', editLabel: '💾 Сохранить изменения',
      empty: 'Нет ни одного человека',
      confirmText: 'Удалить этого человека?\nОтменить нельзя.', deletedText: 'Человек удалён',
      get:    function ()   { return Store.getPeople(); },
      del:    function (id) { return Store.deletePerson(id); },
      save:   function (o)  { return Store.addPerson(o); },
      cache:  function ()   { return peopleCache; },
      setCache: function (rows) { peopleCache = rows; },
      meta:   function (p)  { return (p.role || '') + (p.years ? ' · ' + p.years : ''); },
      fill:   function (it) {
        setVal('pe-name', it.name);
        setVal('pe-years', it.years);
        setVal('pe-role', it.role);
        setVal('pe-photo', it.photo && it.photo.src ? it.photo.src : '');
        setVal('pe-text', it.text);
        setVal('pe-bio', it.fullBio || '');
      },
    },
  };

  /* ===================================================================
   * РЕНДЕР СПИСКОВ (из данных сервера) — один на оба вида
   * listItemHTML — строка списка с кнопками «Изменить» и «Удалить».
   * renderList(kind) — грузит данные, кэширует и рисует список.
   * ================================================================= */
  function listItemHTML(id, name, meta, kind) {
    return '<li class="admin-list-item">' +
      '<div class="admin-list-item__info">' +
      '<div class="admin-list-item__name" title="' + escapeHtml(name) + '">' + escapeHtml(name) + '</div>' +
      '<div class="admin-list-item__meta">' + escapeHtml(meta) + '</div>' +
      '</div>' +
      '<button class="btn btn--edit" type="button" data-edit-' + kind + '="' + escapeHtml(id) + '">Изменить</button>' +
      '<button class="btn btn--danger" type="button" data-delete-' + kind + '="' + escapeHtml(id) + '">Удалить</button>' +
      '</li>';
  }

  async function renderList(kind) {
    var cfg = LISTS[kind];
    var list = document.getElementById(cfg.listId);
    try {
      var rows = await cfg.get();
      cfg.setCache(rows);
      list.innerHTML = rows.length
        ? rows.map(function (r) { return listItemHTML(r.id, r.name, cfg.meta(r), kind); }).join('')
        : '<li class="admin-empty">' + cfg.empty + '</li>';
    } catch (e) {
      list.innerHTML = '<li class="admin-empty">' + escapeHtml(e.message) + '</li>';
    }
  }

  function refreshAll() { return Promise.all([renderList('place'), renderList('person')]); }

  /* ===================================================================
   * РЕДАКТИРОВАНИЕ
   * startEdit — заполняет форму данными записи и переключает её в режим правки;
   * resetForm — возвращает форму в режим добавления (используется и при «Отмене»,
   *             и после успешного сохранения).
   * ================================================================= */
  function startEdit(kind, id) {
    var cfg = LISTS[kind];
    var item = cfg.cache().find(function (x) { return x.id === id; });
    if (!item) return;
    clearErrors(kind);
    cfg.fill(item);
    editing[kind] = id; // дальше submit отправит объект с этим id → перезапись
    document.getElementById(cfg.submitId).textContent = cfg.editLabel;
    document.getElementById(cfg.cancelId).hidden = false;
    document.getElementById(cfg.formId).scrollIntoView({ behavior: 'smooth', block: 'start' });
    document.getElementById(cfg.firstField).focus();
  }

  function resetForm(kind) {
    var cfg = LISTS[kind];
    document.getElementById(cfg.formId).reset();
    clearErrors(kind);
    editing[kind] = null;
    document.getElementById(cfg.submitId).textContent = cfg.addLabel;
    document.getElementById(cfg.cancelId).hidden = true;
  }

  /* ===================================================================
   * УДАЛЕНИЕ + клик «Изменить» (делегирование, один обработчик на список)
   * ================================================================= */
  async function handleDelete(kind, id) {
    var cfg = LISTS[kind];
    if (!confirm(cfg.confirmText)) return;
    try { await cfg.del(id); await renderList(kind); showToast(cfg.deletedText); }
    catch (err) { showToast('Ошибка удаления: ' + err.message, true); }
  }

  function bindList(kind) {
    document.getElementById(LISTS[kind].listId).addEventListener('click', function (e) {
      var del = e.target.closest('[data-delete-' + kind + ']');
      if (del) { handleDelete(kind, del.getAttribute('data-delete-' + kind)); return; }
      var edit = e.target.closest('[data-edit-' + kind + ']');
      if (edit) { startEdit(kind, edit.getAttribute('data-edit-' + kind)); }
    });
  }

  /* ===================================================================
   * СБОРКА ОБЪЕКТОВ ИЗ ФОРМ
   * При редактировании берём существующий id (editing[kind]), иначе генерируем
   * новый ('place_'/'person_' + метка времени).
   * ================================================================= */
  function buildPlace() {
    var name = val('pl-name');
    var year = parseInt(val('pl-year'), 10) || 0;
    var photo = val('pl-photo');
    return {
      id: editing.place || ('place_' + Date.now()),
      name: name,
      coords: [parseFloat(val('pl-lat')), parseFloat(val('pl-lng'))],
      photo: photo ? { src: photo, alt: name } : null,
      shortDesc: val('pl-short'),
      fullDesc: val('pl-full'),
      year: year || new Date().getFullYear(),
    };
  }
  function buildPerson() {
    var name = val('pe-name'), text = val('pe-text'), bio = val('pe-bio');
    var photo = val('pe-photo');
    return {
      id: editing.person || ('person_' + Date.now()),
      name: name,
      years: val('pe-years'),
      role: val('pe-role'),
      photo: photo ? { src: photo, alt: name } : null,
      text: text,
      fullBio: bio || text,
    };
  }

  /* submitForm — общий сценарий отправки формы для обоих видов:
     валидация → блокировка кнопки → сохранение (add/upsert) → сброс → перерисовка → toast. */
  async function submitForm(kind, rules, build) {
    var cfg = LISTS[kind];
    if (!validate(rules)) return;
    var isEdit = !!editing[kind];
    var obj = build();
    var btn = document.getElementById(cfg.submitId);
    btn.disabled = true; // защита от двойного клика по медленной сети
    try {
      await cfg.save(obj);
      resetForm(kind);
      await renderList(kind);
      showToast((isEdit ? 'Обновлено: ' : 'Добавлено: ') + obj.name);
    } catch (err) {
      showToast('Ошибка сохранения: ' + err.message, true);
    } finally {
      btn.disabled = false;
    }
  }

  /* ===================================================================
   * ПРИВЯЗКА ОБРАБОТЧИКОВ (один раз; элементы есть в DOM даже до входа)
   * ================================================================= */
  bindList('place');
  bindList('person');

  document.getElementById('form-place').addEventListener('submit', function (e) {
    e.preventDefault(); submitForm('place', placeRules, buildPlace);
  });
  document.getElementById('form-person').addEventListener('submit', function (e) {
    e.preventDefault(); submitForm('person', personRules, buildPerson);
  });

  document.getElementById('pl-cancel').addEventListener('click', function () { resetForm('place'); });
  document.getElementById('pe-cancel').addEventListener('click', function () { resetForm('person'); });
})();