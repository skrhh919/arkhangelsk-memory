/**
 * store.js — асинхронный клиент локального REST API (Express + SQLite).
 *
 * Что делает: заменяет прежнее хранилище в localStorage. Каждый метод делает
 * fetch к эндпоинту /api/* и возвращает Promise с данными (или бросает ошибку,
 * если сервер недоступен / ответил не-2xx). Имена методов сохранены, поэтому
 * вызывающий код почти не меняется — только переходит на async/await.
 *
 * Эндпоинты (их реализует server/server.js):
 *   GET    /api/places            GET    /api/people
 *   POST   /api/places            POST   /api/people
 *   DELETE /api/places/:id        DELETE /api/people/:id
 *
 * Используется и сайтом (app.js), и админкой (admin.js). Без зависимостей.
 */
var Store = (function () {
  'use strict';

  var BASE = '/api'; // фронт и API на одном адресе (localhost:3000) → без CORS

  /* req — общий помощник: делает fetch, проверяет статус, парсит JSON.
     При ошибке формирует понятное сообщение (текст из тела { error } или код). */
  async function req(url, opts) {
    var res;
    try {
      res = await fetch(BASE + url, opts);
    } catch (e) {
      // Сеть недоступна / сервер не запущен
      throw new Error('Сервер недоступен. Запущен ли бэкенд (node server/server.js)?');
    }
    if (!res.ok) {
      var msg = 'Сервер вернул ошибку ' + res.status;
      try { var j = await res.json(); if (j && j.error) msg = j.error; } catch (e) {}
      throw new Error(msg);
    }
    if (res.status === 204) return null;     // DELETE без тела
    return res.json();
  }

  /* jsonBody — опции для POST с JSON-телом. */
  function jsonBody(obj) {
    return {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify(obj),
    };
  }

  /* Публичный API (все методы возвращают Promise). */
  return {
    // Места
    getPlaces:    function ()   { return req('/places'); },
    addPlace:     function (p)  { return req('/places', jsonBody(p)); },
    deletePlace:  function (id) { return req('/places/' + encodeURIComponent(id), { method: 'DELETE' }); },
    // Люди
    getPeople:    function ()   { return req('/people'); },
    addPerson:    function (p)  { return req('/people', jsonBody(p)); },
    deletePerson: function (id) { return req('/people/' + encodeURIComponent(id), { method: 'DELETE' }); },
  };
})();
