import test, { beforeEach, describe } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import request from 'supertest';
import sharp from 'sharp';
import { app } from '../src/app.js';
import { config } from '../src/config.js';
import { prisma } from '../src/db.js';
import { contractorInput, createAdmin, resetDb, tinyPng } from './helpers.js';
import { saveUploadAndCommit } from '../src/services/upload.js';

let admin;
let contractorId;

beforeEach(async () => {
  await resetDb();
  admin = await createAdmin();
  const created = await request(app)
    .post('/api/admin/contractors')
    .set('Cookie', admin.cookies)
    .send(contractorInput());
  contractorId = created.body.contractor.id;
});

describe('upload validation', () => {
  test('rejects a non-image file', async () => {
    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .attach('photo', Buffer.from('not an image'), 'test.txt');
    assert.equal(response.status, 400);
    assert.match(response.body.error, /JPG, PNG and WebP/);
  });

  test('rejects files larger than 5 MB', async () => {
    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .attach('photo', Buffer.alloc(6 * 1024 * 1024, 1), 'large.png');
    assert.equal(response.status, 400);
  });

  test('rejects files that are not decodable images', async () => {
    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .attach('photo', Buffer.from('fake image bytes'), 'fake.png');
    assert.equal(response.status, 400);
    assert.match(response.body.error, /Image could not be processed/);
  });
});

describe('upload processing', () => {
  test('resizes to 1600px wide WebP and stores only the link in the database', async () => {
    const large = await sharp({
      create: { width: 2400, height: 1200, channels: 3, background: '#ffffff' },
    })
      .png()
      .toBuffer();

    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'portfolio')
      .field('caption', 'Large photo')
      .attach('photo', large, 'large.png');
    assert.equal(response.status, 201);
    assert.equal(response.body.photo.mimeType, 'image/webp');
    assert.match(response.body.photo.url, /^\/uploads\/[a-f0-9-]+\.webp$/);

    const stored = await prisma.portfolioItem.findUnique({ where: { id: response.body.photo.id } });
    assert.equal(stored.storagePath, path.join(config.uploadDir, path.basename(stored.storagePath)));

    const bytes = await fs.readFile(stored.storagePath);
    const metadata = await sharp(bytes).metadata();
    assert.equal(metadata.format, 'webp');
    assert.equal(metadata.width, 1600);
    assert.equal(metadata.height, 800);
    assert.ok(stored.size < large.length);
  });

  test('does not enlarge small images', async () => {
    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'material')
      .attach('photo', tinyPng, 'tiny.png');
    assert.equal(response.status, 201);
    const stored = await prisma.portfolioItem.findUnique({ where: { id: response.body.photo.id } });
    const metadata = await sharp(await fs.readFile(stored.storagePath)).metadata();
    assert.equal(metadata.width, 1);
    assert.equal(metadata.height, 1);
  });

  test('ID proof is stored privately and has no public URL', async () => {
    const response = await request(app)
      .post(`/api/admin/contractors/${contractorId}/photos`)
      .set('Cookie', admin.cookies)
      .field('kind', 'id')
      .attach('photo', tinyPng, 'id.png');
    assert.equal(response.status, 201);
    assert.equal(response.body.photo.url, null);

    const stored = await prisma.portfolioItem.findUnique({ where: { id: response.body.photo.id } });
    assert.match(stored.storagePath, /private-uploads/);

    const contractor = await prisma.contractorProfile.findUnique({ where: { id: contractorId } });
    assert.ok(contractor.idProofUrl);
  });
});

describe('upload cleanup', () => {
  test('failed DB write after upload removes the saved file', async () => {
    let saved;
    await assert.rejects(
      saveUploadAndCommit(
        { buffer: tinyPng, mimetype: 'image/png', size: tinyPng.length },
        { isPrivate: false },
        async (upload) => {
          saved = upload;
          await prisma.$transaction(async (tx) => {
            await tx.portfolioItem.create({
              data: {
                contractorId: '00000000-0000-4000-8000-000000000000',
                kind: 'portfolio',
                url: upload.url,
                storagePath: upload.storagePath,
                mimeType: upload.mimeType,
                size: upload.size,
                caption: 'will fail',
                uploadedById: '00000000-0000-4000-8000-000000000000',
                approvalStatus: 'pending',
              },
            });
          });
        }
      )
    );
    assert.ok(saved?.storagePath);
    await assert.rejects(fs.access(saved.storagePath));
  });
});
