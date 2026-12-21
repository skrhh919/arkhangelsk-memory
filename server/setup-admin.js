const { mkdir, mkdtemp, readFile, rename, rm, writeFile } = require('node:fs/promises');
const { join } = require('node:path');
const { argv, stdin, stdout } = require('node:process');
const { createInterface } = require('node:readline/promises');
const { Writable } = require('node:stream');
const { parseEnv } = require('node:util');
const { hashPassword } = require('./auth');

const root = join(__dirname, '..');
const envPath = join(root, '.env');
const secretsDir = join(root, 'secrets');
const adminLine = /^[ \t]*(?:export[ \t]+)?ADMIN_(?:USERNAME|PASSWORD_HASH)[ \t]*=/;

async function updateSecrets(username, passwordHash) {
  await mkdir(secretsDir, { recursive: true, mode: 0o700 });
  await writeFile(join(secretsDir, 'admin_username'), username + '\n', { mode: 0o600 });
  await writeFile(join(secretsDir, 'admin_hash'), passwordHash + '\n', { mode: 0o600 });
}

async function updateEnv(username, passwordHash) {
  const contents = await readFile(envPath, 'utf8').catch(error => {
    if (error.code !== 'ENOENT') throw error;
    return '';
  });
  const current = parseEnv(contents);
  if (current.ADMIN_USERNAME || current.ADMIN_PASSWORD_HASH || current.ADMIN_USERNAME_FILE || current.ADMIN_PASSWORD_HASH_FILE) {
    throw new Error('В .env уже настроен администратор.');
  }

  const otherSettings = contents.split(/\r?\n/).filter(line => !adminLine.test(line)).join('\n');
  const settings = `ADMIN_USERNAME=${username}\nADMIN_PASSWORD_HASH=${passwordHash}\n`;
  const temporary = await mkdtemp(join(root, '.env.'));
  try {
    const file = join(temporary, 'config');
    const separator = otherSettings && !otherSettings.endsWith('\n') ? '\n' : '';
    await writeFile(file, otherSettings + separator + settings, { mode: 0o600 });
    await rename(file, envPath);
  } finally {
    await rm(temporary, { recursive: true, force: true });
  }
}

async function setup() {
  if (!stdin.isTTY || !stdout.isTTY) throw new Error('Запустите команду в обычном терминале.');
  let hidden = false;
  const output = new Writable({
    write(chunk, encoding, done) {
      if (hidden) done();
      else stdout.write(chunk, encoding, done);
    },
  });
  const input = createInterface({ input: stdin, output, terminal: true });
  const interruption = new AbortController();
  input.on('SIGINT', () => interruption.abort());

  const options = { signal: interruption.signal };
  try {
    const username = (await input.question('Логин [admin]: ', options)).trim() || 'admin';
    if (!/^[\w.-]{1,128}$/.test(username)) throw new Error('Для логина используйте латинские буквы, цифры, точку, дефис или подчёркивание.');
    hidden = true;
    stdout.write('Пароль (не отображается): ');
    const password = await input.question('', options);
    stdout.write('\nПовторите пароль: ');
    const repeated = await input.question('', options);
    if (password !== repeated) throw new Error('Пароли не совпадают.');
    if (password.length < 12 || password.length > 1024) throw new Error('Пароль должен содержать от 12 до 1024 символов.');
    const useSecrets = argv.includes('--secrets');
    if (useSecrets) {
      await updateSecrets(username, await hashPassword(password));
      stdout.write('\nСекреты сохранены в secrets/admin_username и secrets/admin_hash.\n');
    } else {
      await updateEnv(username, await hashPassword(password));
      stdout.write('\nАдминистратор настроен. Перезапустите npm start.\n');
    }
  } finally {
    input.close();
  }
}

setup().catch(error => {
  console.error('\n' + (error.name === 'AbortError' ? 'Настройка прервана.' : error.message));
  process.exitCode = 1;
});
