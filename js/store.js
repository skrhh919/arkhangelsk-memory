/**
 * store.js — единый модуль данных (места + люди) с сохранением в localStorage.
 *
 * ПРИНЦИП РАБОТЫ:
 *   1. При первом открытии (или после сброса) берёт данные-«семена» из data.js
 *      (глобальные массивы PLACES, PEOPLE).
 *   2. После любого изменения (add/delete/import) сразу сохраняет в localStorage.
 *   3. Следующий вызов getPlaces()/getPeople() читает из localStorage.
 *   4. Подписчики (app.js, admin.html) регистрируются через onPlacesChange /
 *      onPeopleChange и автоматически получают уведомление при изменении.
 *
 * ЭКСПОРТ/ИМПОРТ:
 *   localStorage привязан к конкретному браузеру. Для переноса данных на другой
 *   компьютер используйте exportJSON / importJSON (admin.html).
 *
 * Объявлен как глобальная переменная (без ES-модулей).
 */
var Store = (function () {
  'use strict';

  /* Ключи хранилища (версионированы — _v1). */
  var KEYS = {
    places: 'arkhdb_places_v1',
    people: 'arkhdb_people_v1',
  };

  /* Списки подписчиков. */
  var placesListeners = [];
  var peopleListeners = [];

  /* ===================================================================
   * ВНУТРЕННИЕ УТИЛИТЫ
   * ================================================================= */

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
   * МЕСТА
   * ================================================================= */

  /** Возвращает актуальный список мест (из localStorage или из data.js). */
  function getPlaces() {
    return readStorage(KEYS.places, PLACES);
  }

  /** Добавляет место, сохраняет и уведомляет подписчиков. */
  function addPlace(place) {
    var list = getPlaces();
    list.push(place);
    writeStorage(KEYS.places, list);
    notify(placesListeners, list);
  }

  /** Удаляет место по id, сохраняет и уведомляет подписчиков. */
  function deletePlace(id) {
    var list = getPlaces().filter(function (p) { return p.id !== id; });
    writeStorage(KEYS.places, list);
    notify(placesListeners, list);
  }

  /** Подписка на изменения списка мест: fn(newPlacesArray). */
  function onPlacesChange(fn) {
    placesListeners.push(fn);
  }

  /* ===================================================================
   * ЛЮДИ
   * ================================================================= */

  /** Возвращает актуальный список людей. */
  function getPeople() {
    return readStorage(KEYS.people, PEOPLE);
  }

  /** Добавляет человека, сохраняет и уведомляет подписчиков. */
  function addPerson(person) {
    var list = getPeople();
    list.push(person);
    writeStorage(KEYS.people, list);
    notify(peopleListeners, list);
  }

  /** Удаляет человека по id. */
  function deletePerson(id) {
    var list = getPeople().filter(function (p) { return p.id !== id; });
    writeStorage(KEYS.people, list);
    notify(peopleListeners, list);
  }

  /** Подписка на изменения списка людей: fn(newPeopleArray). */
  function onPeopleChange(fn) {
    peopleListeners.push(fn);
  }

  /* ===================================================================
   * ЭКСПОРТ / ИМПОРТ / СБРОС
   * ================================================================= */

  /**
   * Экспортирует текущие данные в строку JSON (для скачивания из admin.html).
   * @returns {string} JSON-строка { places: [...], people: [...] }
   */
  function exportJSON() {
    return JSON.stringify(
      { places: getPlaces(), people: getPeople() },
      null,
      2
    );
  }

  /**
   * Импортирует данные из JSON-строки. Применяет те ключи, что есть в файле.
   * @param {string} jsonStr — { places: [...], people: [...] }
   * @throws {Error} при невалидном JSON или неверной структуре
   */
  function importJSON(jsonStr) {
    var data;
    try {
      data = JSON.parse(jsonStr);
    } catch (e) {
      throw new Error('Невалидный JSON: ' + e.message);
    }
    if (!data || typeof data !== 'object' || Array.isArray(data)) {
      throw new Error('Неверный формат: ожидается объект { places, people }');
    }
    if (Array.isArray(data.places)) {
      writeStorage(KEYS.places, data.places);
      notify(placesListeners, data.places);
    }
    if (Array.isArray(data.people)) {
      writeStorage(KEYS.people, data.people);
      notify(peopleListeners, data.people);
    }
  }

  /** Сбрасывает данные к исходным (из data.js) и уведомляет подписчиков. */
  function resetToDefaults() {
    localStorage.removeItem(KEYS.places);
    localStorage.removeItem(KEYS.people);
    notify(placesListeners, deepClone(PLACES));
    notify(peopleListeners, deepClone(PEOPLE));
  }

  /* Публичный интерфейс */
  return {
    getPlaces:       getPlaces,
    addPlace:        addPlace,
    deletePlace:     deletePlace,
    onPlacesChange:  onPlacesChange,
    getPeople:       getPeople,
    addPerson:       addPerson,
    deletePerson:    deletePerson,
    onPeopleChange:  onPeopleChange,
    exportJSON:      exportJSON,
    importJSON:      importJSON,
    resetToDefaults: resetToDefaults,
  };
})();
