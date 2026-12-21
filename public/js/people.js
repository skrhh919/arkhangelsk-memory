import { people } from './api.js';
import { byId, escapeHtml as html, setOpen, showError } from './ui.js';
import { photoHtml } from './photo.js';

function card(person) {
  return `<button class="person-card" type="button" data-person-id="${html(person.id)}"
      aria-haspopup="dialog" aria-label="Подробнее: ${html(person.name)}">
    <div class="person-card__photo-wrap">${photoHtml(person, 'person-card__photo', true)}</div>
    <div class="person-card__header">
      <p class="person-card__name">${html(person.name)}</p>
      <p class="person-card__role">${html(person.role)}</p>
    </div>
    <div class="person-card__body">
      <p class="person-card__years">${html(person.years)}</p>
      <p class="person-card__text">${html(person.text)}</p>
    </div>
  </button>`;
}

function biography(person) {
  const photo = person.photo?.src ? photoHtml(person, 'person-modal__photo') : '';
  const years = person.years ? ' · ' + html(person.years) : '';
  return `${photo}<div class="person-modal__body">
    <h2 id="modal-title" class="person-modal__name">${html(person.name)}</h2>
    <p class="person-modal__meta"><strong>${html(person.role)}</strong>${years}</p>
    <p class="person-modal__bio">${html(person.fullBio || person.text)}</p>
  </div>`;
}

export async function initPeople(openModal) {
  const carousel = byId('people-carousel');
  const overlay = byId('people-all');
  const grid = byId('people-all-grid');
  const showAll = byId('people-show-all');
  const closeButton = byId('people-all-close');
  let records = [];

  function openCard(event) {
    const button = event.target.closest('.person-card');
    const person = records.find(item => item.id === button?.dataset.personId);
    if (person) openModal(biography(person));
  }

  function closeAll() {
    setOpen(overlay, false);
    showAll.focus();
  }

  carousel.addEventListener('click', openCard);
  grid.addEventListener('click', openCard);
  showAll.addEventListener('click', () => {
    if (!grid.children.length) grid.innerHTML = records.map(card).join('');
    setOpen(overlay, true);
    closeButton.focus();
  });
  closeButton.addEventListener('click', closeAll);
  document.addEventListener('keydown', event => {
    if (event.key === 'Escape' && !event.defaultPrevented && overlay.classList.contains('is-open')) closeAll();
  });

  try {
    records = await people.list();
    carousel.innerHTML = records.map(person => `<div class="person-slide">${card(person)}</div>`).join('');
    if (overlay.classList.contains('is-open')) grid.innerHTML = records.map(card).join('');
    if (window.jQuery?.fn.slick) {
      window.jQuery(carousel).slick({
        slidesToShow: 3, slidesToScroll: 1, arrows: true, dots: true,
        infinite: true, speed: 450, autoplay: false,
        responsive: [
          { breakpoint: 1024, settings: { slidesToShow: 2 } },
          { breakpoint: 720, settings: { slidesToShow: 1 } },
        ],
      });
    }
  } catch (error) {
    carousel.replaceChildren();
    showError(carousel, error);
  }
}
