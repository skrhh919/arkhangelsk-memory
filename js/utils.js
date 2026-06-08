/**
 * utils.js — мелкие переиспользуемые помощники для сайта и админки.
 *
 * Что делает: даёт две глобальные функции, которыми пользуются и app.js, и
 * admin.js, чтобы не дублировать код:
 *   • escapeHtml(str)       — экранирует текст перед вставкой через innerHTML
 *                             (защита от поломки разметки спецсимволами);
 *   • placeholderImage(txt) — генерирует SVG-плейсхолдер (data-URI) как
 *                             запасное фото, если у объекта нет картинки.
 * Чистый ванильный JS, без зависимостей. Подключается ДО store.js/app.js/admin.js.
 */

/* escapeHtml — заменяет &, <, >, " на HTML-сущности. */
function escapeHtml(str) {
  return String(str)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/* placeholderImage — рисует простой SVG «★ 1941—1945 + подпись» и кодирует
   его в data-URI. Используется в onerror у <img> и когда photo == null. */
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
