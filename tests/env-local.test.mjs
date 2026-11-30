import { test } from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { spawnSync } from 'node:child_process';

function run(file, overrides = {}) {
  const dir = mkdtempSync(join(tmpdir(), 'pai-env-'));
  try {
    writeFileSync(join(dir, 'package.json'), '{"type":"module"}');
    writeFileSync(join(dir, 'database.js'), readFileSync(new URL('../database.js', import.meta.url)));
    const stub = join(dir, 'node_modules', 'mysql2');
    mkdirSync(stub, { recursive: true });
    writeFileSync(join(stub, 'package.json'), '{"type":"module","exports":{"./promise":"./promise.js"}}');
    writeFileSync(join(stub, 'promise.js'), 'export default {createPool(config){return {config,on(){}}}}');
    if (file !== undefined) writeFileSync(join(dir, '.env.local'), file);
    const result = spawnSync(process.execPath, ['--input-type=module','-e',
      'import db from "./database.js"; console.log(JSON.stringify(db.config));'], {
      cwd: dir, env: { ...overrides }, encoding: 'utf8'
    });
    assert.equal(result.status, 0, result.stderr);
    return JSON.parse(result.stdout);
  } finally { rmSync(dir, { recursive: true, force: true }); }
}
test('local values reach database pool before initialization', () => {
  const config = run('DB_HOST=local-test\nDB_USER=dummy\nDB_PORT=3307\n');
  assert.equal(config.host, 'local-test');
  assert.equal(config.user, 'dummy');
  assert.equal(config.port, 3307);
});
test('host values override local values, including empty strings', () => {
  const config = run('DB_HOST=local-test\nDB_PASSWORD=dummy\n', { DB_HOST: 'host-test', DB_PASSWORD: '' });
  assert.equal(config.host, 'host-test');
  assert.equal(config.password, '');
});
test('missing local file does not prevent pool creation', () => {
  assert.equal(run(undefined, { DB_HOST: 'host-test' }).host, 'host-test');
});
