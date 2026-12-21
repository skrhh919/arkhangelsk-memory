async function request(path, method = 'GET', body) {
  let response;
  try {
    response = await fetch('/api/' + path, {
      method,
      cache: 'no-store',
      headers: body && { 'Content-Type': 'application/json' },
      body: body && JSON.stringify(body),
    });
  } catch {
    throw new Error('Сервер недоступен. Попробуйте ещё раз позже.');
  }
  if (!response.ok) {
    const data = await response.json().catch(() => null);
    const error = new Error(data?.error || 'Сервер вернул ошибку ' + response.status);
    error.status = response.status;
    throw error;
  }
  return response.status === 204 ? null : response.json();
}

function collection(path) {
  return {
    list: () => request(path),
    save: record => request(path, 'POST', record),
    remove: id => request(path + '/' + encodeURIComponent(id), 'DELETE'),
  };
}

export const places = collection('places');
export const people = collection('people');
export const session = {
  check: () => request('auth/session'),
  login: (login, password) => request('auth/login', 'POST', { login, password }),
  logout: () => request('auth/logout', 'POST'),
};
