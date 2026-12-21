export const byId = id => document.getElementById(id);

export function escapeHtml(value) {
  return String(value ?? '').replaceAll('&', '&amp;').replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;').replaceAll('"', '&quot;');
}

export function showError(container, error) {
  const message = document.createElement('p');
  message.className = 'data-error';
  message.textContent = error.message;
  container.append(message);
}

export function setOpen(element, open) {
  element.classList.toggle('is-open', open);
  element.setAttribute('aria-hidden', String(!open));
  // Карточка может открыться поверх списка людей.
  document.body.classList.toggle('no-scroll', Boolean(document.querySelector('.modal.is-open, .people-all.is-open')));
}

export function createModal() {
  const root = byId('modal');
  const dialog = root.querySelector('.modal__dialog');
  let previousFocus;

  function open(html) {
    previousFocus = document.activeElement;
    byId('modal-content').innerHTML = html;
    setOpen(root, true);
    root.querySelector('.modal__close').focus();
  }

  function close() {
    setOpen(root, false);
    previousFocus?.focus();
  }

  root.addEventListener('click', event => {
    if (event.target.hasAttribute('data-close')) close();
  });
  document.addEventListener('keydown', event => {
    if (!root.classList.contains('is-open')) return;
    if (event.key === 'Escape') {
      event.preventDefault();
      close();
      return;
    }
    if (event.key !== 'Tab') return;
    const items = [...dialog.querySelectorAll('button,[href],input,select,textarea,[tabindex]:not([tabindex="-1"])')]
      .filter(el => !el.disabled && el.offsetParent);
    const first = items[0] || dialog;
    const last = items.at(-1) || dialog;
    if (document.activeElement === (event.shiftKey ? first : last)) {
      event.preventDefault();
      (event.shiftKey ? last : first).focus();
    }
  });
  return open;
}
