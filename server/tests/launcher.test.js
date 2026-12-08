import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '../..');
const read = (name) => readFileSync(path.join(root, name), 'utf8');

test('start launcher resolves its own folder and checks its prerequisites', () => {
  const script = read('start-continuous-craft.bat');

  assert.match(script, /set "PROJECT_ROOT=%~dp0"/);
  assert.match(script, /cd \/d "%PROJECT_ROOT%"/);
  assert.match(script, /where node/);
  assert.match(script, /Node\.js 20 or newer is required/);
  assert.match(script, /server\\node_modules/);
  assert.match(script, /client\\node_modules/);
});

test('start launcher checks PostgreSQL and tries the Windows service', () => {
  const script = read('start-continuous-craft.bat');

  assert.match(script, /5432/);
  assert.match(script, /Get-Service -Name 'postgres\*'/);
  assert.match(script, /Start-Service -Name '%PG_SERVICE%'/);
  assert.match(script, /PostgreSQL is not listening on port 5432 and no PostgreSQL/);
  assert.match(script, /Could not start the PostgreSQL service/);
});

test('start launcher opens one server and one client window, then waits and opens the site', () => {
  const script = read('start-continuous-craft.bat');

  assert.match(script, /set "SERVER_TITLE=Continuous Craft - Server"/);
  assert.match(script, /set "CLIENT_TITLE=Continuous Craft - Client"/);
  assert.match(script, /start "%SERVER_TITLE%"/);
  assert.match(script, /start "%CLIENT_TITLE%"/);
  assert.match(script, /:wait_for_client/);
  assert.match(script, /if %WAIT_TRIES% GEQ 60 exit \/b 1/);
  assert.match(script, /start "" "%CLIENT_URL%"/);
});

test('stop launcher closes only the two launcher windows and never every node or cmd process', () => {
  const script = read('stop-continuous-craft.bat');

  assert.match(script, /call :close_matching "Continuous Craft - Server"/);
  assert.match(script, /call :close_matching "Continuous Craft - Client"/);
  assert.match(script, /taskkill \/T \/F \/PID/);
  assert.doesNotMatch(script, /taskkill[^\r\n]*\/IM/);
  assert.doesNotMatch(script, /taskkill[^\r\n]*node\.exe/i);
});

test('README documents the local run steps and environment variable names', () => {
  const readme = read('README.md');

  assert.match(readme, /## Run locally/);
  assert.match(readme, /DATABASE_URL/);
  assert.match(readme, /JWT_SECRET/);
  assert.match(readme, /RATE_LIMIT_HMAC_SECRET/);
  assert.match(readme, /start-continuous-craft\.bat/);
  assert.match(readme, /stop-continuous-craft\.bat/);
  assert.match(readme, /127\.0\.0\.1:5173/);
});
