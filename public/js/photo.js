import { escapeHtml } from './ui.js';

function placeholderImage(text) {
  const label = escapeHtml(Array.from(text || 'Фото').slice(0, 36).join(''));
  const svg =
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

export function photoHtml({ name, photo }, className, lazy = false) {
  const fallback = placeholderImage(name);
  return `<img class="${className}" src="${escapeHtml(photo?.src || fallback)}"
    alt="${escapeHtml(photo?.alt || name)}"${lazy ? ' loading="lazy"' : ''}
    data-fallback="${escapeHtml(fallback)}">`;
}
