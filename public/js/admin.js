import { people, places, session } from './api.js';
import { byId, escapeHtml } from './ui.js';

const gate = byId('admin-gate');
const panel = byId('admin-ui');
const loginForm = byId('gate-form');
const loginButton = loginForm.querySelector('button');
const logoutButton = byId('admin-logout');
const value = id => byId(id).value.trim();
const required = v => v !== '';
const between = (min, max) => v => required(v) && Number(v) >= min && Number(v) <= max;

let toastTimer;
function notify(message, error = false) {
  const toast = byId('admin-toast');
  toast.textContent = message;
  toast.style.background = error ? 'var(--color-accent)' : 'var(--color-primary-dark)';
  toast.classList.add('is-visible');
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => toast.classList.remove('is-visible'), 3200);
}

function showLogin(message = '') {
  panel.hidden = true;
  gate.hidden = false;
  byId('gate-error').textContent = message;
  byId('gate-password').value = '';
  byId('gate-login').focus();
}

// У каждой формы собственный список, состояние редактирования и правила проверки.
function editor({ kind, prefix, collection, api, rules, fields, build, meta, empty, question, deleted }) {
  const form = byId('form-' + kind);
  const list = byId('admin-' + collection + '-list');
  const submit = byId(prefix + '-submit');
  const cancel = byId(prefix + '-cancel');
  const addLabel = submit.textContent;
  const read = field => value(prefix + '-' + field);
  let rows = [];
  let editing = null;

  function validate(clear = false) {
    let valid = true;
    for (const [field, check, message] of rules) {
      const id = prefix + '-' + field;
      const invalid = !clear && !check(read(field));
      byId(id).classList.toggle('is-invalid', invalid);
      byId(id + '-err').textContent = invalid ? message : '';
      if (invalid) valid = false;
    }
    return valid;
  }

  function reset() {
    form.reset();
    validate(true);
    editing = null;
    submit.textContent = addLabel;
    cancel.hidden = true;
  }

  function edit(row) {
    validate(true);
    editing = row.id;
    for (const [field, text] of Object.entries(fields(row))) {
      byId(prefix + '-' + field).value = text ?? '';
    }
    submit.textContent = '💾 Сохранить изменения';
    cancel.hidden = false;
    form.scrollIntoView({ behavior: 'smooth', block: 'start' });
    byId(prefix + '-name').focus();
  }

  async function refresh() {
    try {
      rows = await api.list();
      list.innerHTML = rows.map(row => `<li class="admin-list-item">
        <div class="admin-list-item__info">
          <div class="admin-list-item__name" title="${escapeHtml(row.name)}">${escapeHtml(row.name)}</div>
          <div class="admin-list-item__meta">${escapeHtml(meta(row))}</div>
        </div>
        <button class="btn btn--edit" type="button" data-edit-${kind}="${escapeHtml(row.id)}">Изменить</button>
        <button class="btn btn--danger" type="button" data-delete-${kind}="${escapeHtml(row.id)}">Удалить</button>
      </li>`).join('') || `<li class="admin-empty">${empty}</li>`;
    } catch (error) {
      list.innerHTML = `<li class="admin-empty">${escapeHtml(error.message)}</li>`;
    }
  }

  function onError(error, action) {
    if (error.status === 401) showLogin(error.message);
    else notify(`Ошибка ${action}: ${error.message}`, true);
  }

  list.addEventListener('click', async event => {
    const button = event.target.closest('button');
    if (!button) return;
    const id = button.getAttribute('data-delete-' + kind);
    if (!id) {
      const row = rows.find(item => item.id === button.getAttribute('data-edit-' + kind));
      if (row) edit(row);
      return;
    }
    if (!confirm(question + '\nОтменить нельзя.')) return;
    try {
      await api.remove(id);
      await refresh();
      notify(deleted);
    } catch (error) {
      onError(error, 'удаления');
    }
  });

  cancel.addEventListener('click', reset);
  form.addEventListener('submit', async event => {
    event.preventDefault();
    if (!validate()) return;
    const name = read('name');
    const src = read('photo');
    const record = {
      id: editing || kind + '_' + Date.now(),
      name,
      photo: src ? { src, alt: name } : null,
      ...build(read),
    };
    const success = (editing ? 'Обновлено: ' : 'Добавлено: ') + name;
    submit.disabled = true;
    try {
      await api.save(record);
      reset();
      await refresh();
      notify(success);
    } catch (error) {
      onError(error, 'сохранения');
    } finally {
      submit.disabled = false;
    }
  });
  return { refresh, reset };
}

const editors = [
  editor({
    kind: 'place', prefix: 'pl', collection: 'places', api: places,
    empty: 'Нет ни одного места', question: 'Удалить это место?', deleted: 'Место удалено',
    rules: [
      ['name', required, 'Введите название'],
      ['lat', between(60, 70), 'Широта: 60–70'],
      ['lng', between(30, 55), 'Долгота: 30–55'],
      ['short', required, 'Введите краткое описание'],
      ['full', required, 'Введите полное описание'],
    ],
    meta: row => (row.year ? row.year + ' · ' : '') + row.coords.join(', '),
    fields: row => ({
      name: row.name, lat: row.coords[0], lng: row.coords[1], year: row.year,
      photo: row.photo?.src, short: row.shortDesc, full: row.fullDesc,
    }),
    build: read => ({
      coords: [Number(read('lat')), Number(read('lng'))],
      year: Number.parseInt(read('year'), 10) || new Date().getFullYear(),
      shortDesc: read('short'), fullDesc: read('full'),
    }),
  }),
  editor({
    kind: 'person', prefix: 'pe', collection: 'people', api: people,
    empty: 'Нет ни одного человека', question: 'Удалить этого человека?', deleted: 'Человек удалён',
    rules: [
      ['name', required, 'Введите имя'],
      ['role', required, 'Введите роль/должность'],
      ['text', required, 'Введите краткое описание'],
    ],
    meta: row => row.role + (row.years ? ' · ' + row.years : ''),
    fields: row => ({
      name: row.name, years: row.years, role: row.role, photo: row.photo?.src,
      text: row.text, bio: row.fullBio,
    }),
    build: read => ({
      years: read('years'), role: read('role'), text: read('text'), fullBio: read('bio') || read('text'),
    }),
  }),
];

async function enter() {
  gate.hidden = true;
  panel.hidden = false;
  await Promise.all(editors.map(item => item.refresh()));
}

loginForm.addEventListener('submit', async event => {
  event.preventDefault();
  loginButton.disabled = true;
  byId('gate-error').textContent = '';
  try {
    await session.login(value('gate-login'), byId('gate-password').value);
    await enter();
  } catch (error) {
    byId('gate-error').textContent = error.message;
    byId('gate-password').focus();
  } finally {
    byId('gate-password').value = '';
    loginButton.disabled = false;
  }
});

logoutButton.addEventListener('click', async () => {
  logoutButton.disabled = true;
  try {
    await session.logout();
    editors.forEach(item => item.reset());
    showLogin();
  } catch (error) {
    notify(error.message, true);
  } finally {
    logoutButton.disabled = false;
  }
});

loginButton.disabled = true;
try {
  if ((await session.check()).authenticated) await enter();
} catch (error) {
  byId('gate-error').textContent = error.message;
} finally {
  loginButton.disabled = false;
}
