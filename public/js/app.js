import { byId, createModal } from './ui.js';
import { initMap } from './map.js';
import { initPeople } from './people.js';

const openModal = createModal();
const toggle = document.querySelector('.site-nav__toggle');
const menu = byId('primary-menu');

function setMenu(open) {
  toggle.setAttribute('aria-expanded', String(open));
  menu.classList.toggle('is-open', open);
}

toggle.addEventListener('click', () => setMenu(!menu.classList.contains('is-open')));
menu.addEventListener('click', event => {
  if (event.target.closest('a,button')) setMenu(false);
  if (event.target.closest('[data-open-modal="about"]')) openModal(byId('about-template').innerHTML);
});

document.addEventListener('error', ({ target }) => {
  if (!(target instanceof HTMLImageElement) || !target.dataset.fallback) return;
  const fallback = target.dataset.fallback;
  delete target.dataset.fallback;
  target.src = fallback;
}, true);

initMap(openModal);
initPeople(openModal);
