/**
 * store.js — единый модуль данных людей с сохранением в localStorage.
 *
 * ПРИНЦИП РАБОТЫ:
 *   1. При первом открытии (или после сброса) берёт данные-«семена» из data.js
 *      (глобальный массив PEOPLE).
 *   2. После любого изменения (add/delete/import) сразу сохраняет в localStorage.
 *   3. Следующий вызов getPeople() читает из localStorage.
 *   4. Подписчики (app.js, admin.html) регистрируются через onPeopleChange
 *      и автоматически получают уведомление при каждом изменении.
 *
 * ЭКСПОРТ/ИМПОРТ:
 *   localStorage привязан к конкретному браузеру. Для переноса данных на другой
 *   компьютер используйте exportJSON / importJSON (admin.html).
 *
 * ОГРАНИЧЕНИЕ:
 *   Client-side хранение без сервера. При очистке браузера данные сбросятся.
 *   Для постоянного хранения экспортируйте JSON и подложите в data.js.
 *
 * Данные о МЕСТАХ в проекте больше не хранятся: карта — готовый виджет
 * Яндекс-Конструктора, метки заданы на стороне Яндекса.
 *
 * Объявлен как глобальная переменная (без ES-модулей).
 */
var Store = (function () {
  'use strict';

  /* Ключ хранилища (версионирован — _v1). */
  var KEY_PEOPLE = 'arkhdb_people_v1';

  /* Подписчики на изменения списка людей. */
  var peopleListeners = [];

  /* ===================================================================
   * ВНУТРЕННИЕ УТИЛИТЫ
   * ================================================================= */

  /** Глубокое копирование через JSON. */
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /** Читает данные из localStorage; при ошибке — копия семян из data.js. */
  function readStorage(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) {
      console.warn('Store: ошибка чтения из localStorage:', e);
    }
    return deepClone(fallback);
  }

  /** Сохраняет данные в localStorage (ошибки не бросает, только логирует). */
  function writeStorage(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn('Store: ошибка записи в localStorage:', e);
    }
  }

  /** Оповещает подписчиков актуальным массивом. */
  function notify(listeners, data) {
    listeners.forEach(function (fn) {
      try { fn(data); } catch (e) { console.error('Store listener error:', e); }
    });
  }

  /* ===================================================================
   * ПУБЛИЧНЫЙ API
   * ================================================================= */

  /** Возвращает актуальный список людей (из localStorage или из data.js). */
  function getPeople() {
    return readStorage(KEY_PEOPLE, PEOPLE);
  }

  /** Добавляет нового человека, сохраняет и уведомляет подписчиков. */
  function addPerson(person) {
    var list = getPeople();
    list.push(person);
    writeStorage(KEY_PEOPLE, list);
    notify(peopleListeners, list);
  }

  /** Удаляет человека по id, сохраняет и уведомляет подписчиков. */
  function deletePerson(id) {
    var list = getPeople().filter(function (p) { return p.id !== id; });
    writeStorage(KEY_PEOPLE, list);
    notify(peopleListeners, list);
  }

  /** Подписка на изменения списка людей: fn(newPeopleArray). */
  function onPeopleChange(fn) {
    peopleListeners.push(fn);
  }

  /**
   * Экспортирует текущие данные в строку JSON (для скачивания из admin.html).
   * @returns {string} JSON-строка { people: [...] }
   */
  function exportJSON() {
    return JSON.stringify({ people: getPeople() }, null, 2);
  }

  /**
   * Импортирует данные из JSON-строки.
   * Принимает объект { people: [...] } либо просто массив людей.
   * @param {string} jsonStr
   * @throws {Error} при невалидном JSON или неверной структуре
   */
  function importJSON(jsonStr) {
    var data;
    try {
      data = JSON.parse(jsonStr);
    } catch (e) {
      throw new Error('Невалидный JSON: ' + e.message);
    }

    // Допускаем и { people: [...] }, и голый массив [...]
    var people = Array.isArray(data) ? data : (data && data.people);
    if (!Array.isArray(people)) {
      throw new Error('Неверный формат: ожидается { people: [...] } или массив людей');
    }

    writeStorage(KEY_PEOPLE, people);
    notify(peopleListeners, people);
  }

  /** Сбрасывает данные к исходным (из data.js) и уведомляет подписчиков. */
  function resetToDefaults() {
    localStorage.removeItem(KEY_PEOPLE);
    notify(peopleListeners, deepClone(PEOPLE));
  }

  /* Публичный интерфейс */
  return {
    getPeople:       getPeople,
    addPerson:       addPerson,
    deletePerson:    deletePerson,
    onPeopleChange:  onPeopleChange,
    exportJSON:      exportJSON,
    importJSON:      importJSON,
    resetToDefaults: resetToDefaults,
  };
})();
