import { places } from './api.js';
import { byId, escapeHtml, showError } from './ui.js';
import { photoHtml } from './photo.js';

function placeHtml(place) {
  const year = place.year ? ` <span class="place-modal__year">${escapeHtml(place.year)} г.</span>` : '';
  return `${photoHtml(place, 'place-modal__photo')}
    <div class="place-modal__body">
      <h2 id="modal-title" class="place-modal__title">${escapeHtml(place.name)}${year}</h2>
      <p class="place-modal__desc">${escapeHtml(place.fullDesc || place.shortDesc)}</p>
    </div>`;
}

function updateStatus(message) {
  const status = byId('map-status');
  status.textContent = message;
  status.hidden = !message;
  byId('map-places').hidden = !message || !byId('map-places-list').children.length;
}

function createMap() {
  const container = byId('map');
  const L = window.L;
  if (!L) {
    container.hidden = true;
    updateStatus('Интерактивная карта недоступна.');
    return null;
  }

  const map = L.map(container, { scrollWheelZoom: true }).setView([64.539, 40.516], 13);
  const tiles = L.tileLayer('https://tile.openstreetmap.org/{z}/{x}/{y}.png', {
    maxNativeZoom: 19,
    maxZoom: 20,
    attribution: '© <a href="https://www.openstreetmap.org/copyright">OpenStreetMap</a>',
  });
  tiles.on('load', () => {
    const loaded = tiles.getContainer().querySelector('.leaflet-tile-loaded');
    updateStatus(loaded ? '' : 'Подложка карты недоступна. Можно открыть место по метке.');
  });
  tiles.addTo(map);
  setTimeout(() => map.invalidateSize(), 250);
  return map;
}

export async function initMap(openModal) {
  const map = createMap();
  const list = byId('map-places-list');
  try {
    for (const place of await places.list()) {
      const open = () => openModal(placeHtml(place));
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = place.name;
      button.addEventListener('click', open);
      const item = document.createElement('li');
      item.append(button);
      list.append(item);

      const coords = place.coords;
      if (!map || !Array.isArray(coords) || coords.length !== 2 || !coords.every(Number.isFinite)
          || Math.abs(coords[0]) > 90 || Math.abs(coords[1]) > 180) continue;
      window.L.marker(coords, { alt: place.name })
        .bindTooltip(escapeHtml(place.name), { direction: 'top', offset: [0, -8] })
        .on('click', open).addTo(map);
    }
    updateStatus(byId('map-status').textContent);
  } catch (error) {
    showError(document.querySelector('#map-section .section-head'), error);
  }
}
