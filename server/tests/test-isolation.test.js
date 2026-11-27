import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { config } from '../src/config.js';
import { saveUpload } from '../src/services/upload.js';
import { tinyPng } from './helpers.js';

describe('test upload isolation', () => {
  test('upload directories are isolated from the workspace', async () => {
    assert.ok(process.env.UPLOAD_DIR, 'UPLOAD_DIR must be set by the test runner');
    assert.ok(process.env.PRIVATE_UPLOAD_DIR, 'PRIVATE_UPLOAD_DIR must be set by the test runner');

    const publicDir = path.resolve(config.uploadDir);
    const privateDir = path.resolve(config.privateUploadDir);
    const workspaceUploads = path.resolve(process.cwd(), 'uploads');
    const workspacePrivateUploads = path.resolve(process.cwd(), 'private-uploads');

    assert.equal(publicDir, path.resolve(process.env.UPLOAD_DIR));
    assert.equal(privateDir, path.resolve(process.env.PRIVATE_UPLOAD_DIR));
    assert.notEqual(publicDir, workspaceUploads);
    assert.notEqual(privateDir, workspacePrivateUploads);
    assert.equal(path.dirname(publicDir), os.tmpdir());
    assert.equal(path.dirname(privateDir), os.tmpdir());

    await fs.mkdir(publicDir, { recursive: true });
    await fs.mkdir(privateDir, { recursive: true });

    const saved = await saveUpload(
      { buffer: tinyPng, mimetype: 'image/png', size: tinyPng.length },
      { isPrivate: false }
    );
    assert.equal(path.dirname(saved.storagePath), publicDir);
  });
});
