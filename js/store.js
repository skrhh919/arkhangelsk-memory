/**
 * store.js — единый модуль данных с сохранением в localStorage.
 *
 * ПРИНЦИП РАБОТЫ:
 *   1. При первом открытии (или после сброса) берёт данные-«семена» из data.js:
 *      глобальные константы PLACES, PEOPLE.
 *   2. После любого изменения (add/delete/import) сразу сохраняет в localStorage.
 *   3. Следующий вызов getPlaces()/getPeople() читает из localStorage.
 *   4. Подписчики (app.js) регистрируются через onPlacesChange / onPeopleChange
 *      и автоматически получают уведомление при каждом изменении.
 *
 * ЭКСПОРТ/ИМПОРТ:
 *   Поскольку localStorage привязан к конкретному браузеру, для переноса
 *   данных на другой компьютер используйте exportJSON / importJSON (admin.html).
 *
 * ОГРАНИЧЕНИЕ:
 *   Это client-side хранение без сервера. При очистке браузера данные сбросятся.
 *   Для постоянного хранения экспортируйте JSON и подложите в data.js.
 *
 * Объявлен как глобальная переменная (без ES-модулей), доступная app.js и admin.html.
 */
var Store = (function () {
  'use strict';

  /* ===================================================================
   * КЛЮЧИ ХРАНИЛИЩА
   * Версионированы (_v1) — при будущих несовместимых изменениях структуры
   * достаточно поднять версию, чтобы старые данные не сломали приложение.
   * ================================================================= */
  var KEYS = {
    places: 'arkhdb_places_v1',
    people: 'arkhdb_people_v1',
  };

  /* Списки подписчиков: функции, которые вызываются при изменении данных */
  var placesListeners = [];
  var peopleListeners = [];

  /* ===================================================================
   * ВНУТРЕННИЕ УТИЛИТЫ
   * ================================================================= */

  /** Глубокое копирование объекта через JSON (быстро и достаточно). */
  function deepClone(obj) {
    return JSON.parse(JSON.stringify(obj));
  }

  /**
   * Читает данные из localStorage.
   * При ошибке (пустое хранилище, поврежденный JSON) возвращает
   * глубокую копию fallback-данных (из data.js).
   */
  function readStorage(key, fallback) {
    try {
      var raw = localStorage.getItem(key);
      if (raw !== null) return JSON.parse(raw);
    } catch (e) {
      console.warn('Store: ошибка чтения из localStorage:', e);
    }
    return deepClone(fallback);
  }

  /**
   * Сохраняет данные в localStorage.
   * При ошибке (например, переполнении) выводит предупреждение — но не бросает,
   * чтобы UI не сломался.
   */
  function writeStorage(key, data) {
    try {
      localStorage.setItem(key, JSON.stringify(data));
    } catch (e) {
      console.warn('Store: ошибка записи в localStorage:', e);
    }
  }

  /** Оповещает всех подписчиков, передавая им актуальный массив данных. */
  function notify(listeners, data) {
    listeners.forEach(function (fn) {
      try { fn(data); } catch (e) { console.error('Store listener error:', e); }
    });
  }

  /* ===================================================================
   * ПУБЛИЧНЫЙ API
   * ================================================================= */

  /**
   * Возвращает актуальный список мест (из localStorage или из data.js).
   * Каждый вызов читает хранилище — нет проблемы с устаревшим кэшем.
   */
  function getPlaces() {
    return readStorage(KEYS.places, PLACES);
  }

  /**
   * Возвращает актуальный список людей.
   */
  function getPeople() {
    return readStorage(KEYS.people, PEOPLE);
  }

  /**
   * Добавляет новое место, сохраняет и уведомляет подписчиков.
   * @param {object} place — объект места (структура как в data.js)
   */
  function addPlace(place) {
    var list = getPlaces();
    list.push(place);
    writeStorage(KEYS.places, list);
    notify(placesListeners, list);
  }

  /**
   * Удаляет место по id, сохраняет и уведомляет подписчиков.
   * @param {string} id
   */
  function deletePlace(id) {
    var list = getPlaces().filter(function (p) { return p.id !== id; });
    writeStorage(KEYS.places, list);
    notify(placesListeners, list);
  }

  /**
   * Добавляет нового человека.
   * @param {object} person — объект человека (структура как в data.js)
   */
  function addPerson(person) {
    var list = getPeople();
    list.push(person);
    writeStorage(KEYS.people, list);
    notify(peopleListeners, list);
  }

  /**
   * Удаляет человека по id.
   * @param {string} id
   */
  function deletePerson(id) {
    var list = getPeople().filter(function (p) { return p.id !== id; });
    writeStorage(KEYS.people, list);
    notify(peopleListeners, list);
  }

  /**
   * Подписка на изменения списка мест.
   * @param {function} fn — колбэк(newPlacesArray)
   */
  function onPlacesChange(fn) {
    placesListeners.push(fn);
  }

  /**
   * Подписка на изменения списка людей.
   * @param {function} fn — колбэк(newPeopleArray)
   */
  function onPeopleChange(fn) {
    peopleListeners.push(fn);
  }

  /**
   * Экспортирует текущие данные в строку JSON.
   * Используется для скачивания файла из admin.html.
   * @returns {string} JSON-строка { places: [...], people: [...] }
   */
  function exportJSON() {
    return JSON.stringify(
      { places: getPlaces(), people: getPeople() },
      null,
      2  // человекочитаемый отступ
    );
  }

  /**
   * Импортирует данные из JSON-строки.
   * Применяет только те ключи, что присутствуют в файле.
   * @param {string} jsonStr — строка вида { places: [...], people: [...] }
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

  /**
   * Сбрасывает данные к исходным (из data.js).
   * Удаляет оба ключа из localStorage и уведомляет подписчиков.
   */
  function resetToDefaults() {
    localStorage.removeItem(KEYS.places);
    localStorage.removeItem(KEYS.people);
    notify(placesListeners, deepClone(PLACES));
    notify(peopleListeners, deepClone(PEOPLE));
  }

  /* Публичный интерфейс модуля */
  return {
    getPlaces:       getPlaces,
    getPeople:       getPeople,
    addPlace:        addPlace,
    deletePlace:     deletePlace,
    addPerson:       addPerson,
    deletePerson:    deletePerson,
    onPlacesChange:  onPlacesChange,
    onPeopleChange:  onPeopleChange,
    exportJSON:      exportJSON,
    importJSON:      importJSON,
    resetToDefaults: resetToDefaults,
  };
})();
