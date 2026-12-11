import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDatabaseState } from '../domain/seed';
import { buildCloudDatabaseSnapshot, prepareRestoredStateFromCloud } from './db';
import {
  buildExpenseFolderName,
  buildRecordFolderName,
  isValidGoogleClientId,
  summarizeMediaAttachments,
} from './driveClient';
import type { MediaAttachment } from '../domain/types';

function makeMedia(partial: Partial<MediaAttachment>): MediaAttachment {
  const now = '2026-12-09T10:00:00.000Z';
  return {
    uuid: 'med-' + Math.random().toString(36).slice(2, 8),
    ownerType: 'RECORD',
    ownerUuid: 'rec-seed-1',
    draftUuid: null,
    slot: 'INTAKE',
    kind: 'IMAGE',
    label: 'photo.jpg',
    originalName: 'photo.jpg',
    mimeType: 'image/jpeg',
    originalSize: 120_000,
    processedSize: 45_000,
    compressionResult: 'COMPRESSED',
    compressionNote: 'تم الضغط',
    localDataUrl: null,
    thumbnailDataUrl: null,
    md5: 'abc12345',
    sha256: 'deadbeef',
    durationSec: null,
    width: 800,
    height: 600,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: null,
    bytesUploaded: 45_000,
    attempts: 0,
    lastError: null,
    audioConsentGiven: false,
    audioConsentAt: null,
    uploadedAt: now,
    createdAt: now,
    updatedAt: now,
    revision: 1,
    deletedAt: null,
    ...partial,
  };
}

test('Google Drive customer and expense folder names sanitize unsafe chars cleanly', () => {
  assert.equal(
    buildRecordFolderName({ recordId: 'REC-0001', customerName: 'أحمد / علي: VIP?' }),
    'REC-0001 — أحمد علي VIP'
  );
  assert.equal(
    buildExpenseFolderName({ expenseNo: 'EXP-0004', category: 'قطع غيار \\ صيانة' }),
    'EXP-0004 — قطع غيار صيانة'
  );
});

test('Google OAuth Client ID validation detects valid *.apps.googleusercontent.com IDs', () => {
  assert.equal(isValidGoogleClientId('752063711277-abc123xyz.apps.googleusercontent.com'), true);
  assert.equal(isValidGoogleClientId('not-a-valid-client-id'), false);
  assert.equal(isValidGoogleClientId(''), false);
});

test('Cloud snapshot strips localDataUrl for uploaded Drive files while preserving un-uploaded local files', () => {
  const state = createSeedDatabaseState();
  state.media = [
    makeMedia({
      uuid: 'med-uploaded',
      driveFileId: 'drive-file-1',
      localDataUrl: 'data:image/jpeg;base64,AAAA',
    }),
    makeMedia({
      uuid: 'med-local-only',
      driveFileId: null,
      status: 'PENDING',
      localDataUrl: 'data:image/jpeg;base64,BBBB',
    }),
  ];

  const snapshot = buildCloudDatabaseSnapshot(state);
  const uploaded = snapshot.media.find((m) => m.uuid === 'med-uploaded')!;
  const localOnly = snapshot.media.find((m) => m.uuid === 'med-local-only')!;

  assert.equal(uploaded.localDataUrl, null);
  assert.equal(uploaded.driveFileId, 'drive-file-1');
  assert.equal(localOnly.localDataUrl, 'data:image/jpeg;base64,BBBB');
});

test('Cloud restore preserves customer records and leaves Drive media un-downloaded (localDataUrl: null)', () => {
  const seed = createSeedDatabaseState();
  seed.media = [
    makeMedia({
      uuid: 'm-photo',
      ownerUuid: 'rec-seed-1',
      slot: 'INTAKE',
      kind: 'IMAGE',
      driveFileId: 'drv-img-1',
      localDataUrl: 'data:image/jpeg;base64,SHOULD_NOT_PRELOAD',
    }),
    makeMedia({
      uuid: 'm-video',
      ownerUuid: 'rec-seed-1',
      slot: 'POST_REPAIR',
      kind: 'VIDEO',
      mimeType: 'video/mp4',
      driveFileId: 'drv-vid-1',
      localDataUrl: 'data:video/mp4;base64,SHOULD_NOT_PRELOAD',
    }),
    makeMedia({
      uuid: 'm-audio',
      ownerUuid: 'rec-seed-1',
      slot: 'AUDIO_CONVERSATION',
      kind: 'AUDIO',
      mimeType: 'audio/mp4',
      audioConsentGiven: true,
      driveFileId: 'drv-aud-1',
      localDataUrl: null,
    }),
  ];

  const restored = prepareRestoredStateFromCloud(JSON.stringify(seed), {
    linkedOwnerEmail: 'shopowner@gmail.com',
    ownerPermissionId: 'perm-123',
    googleClientId: '123456-web.apps.googleusercontent.com',
  });

  assert.equal(restored.ok, true);
  if (!restored.ok) return;

  assert.equal(restored.integrity.passed, true);
  assert.equal(restored.state.records.length, seed.records.length);
  assert.equal(restored.state.records[0].customerName, seed.records[0].customerName);
  assert.equal(restored.state.records[0].phone1, seed.records[0].phone1);
  assert.equal(restored.state.settings.linkedOwnerEmail, 'shopowner@gmail.com');

  // Crucial: NO binary media preloaded on restore — user taps to download & view on demand
  for (const m of restored.state.media) {
    assert.equal(m.localDataUrl, null);
    assert.equal(m.status, 'UPLOADED');
    assert.ok(m.driveFileId);
  }

  // Counts still accurately reflect Drive-only media
  const summary = summarizeMediaAttachments(restored.state.media);
  assert.equal(summary.photosTotal, 1);
  assert.equal(summary.photosDriveOnly, 1);
  assert.equal(summary.photosLocal, 0);
  assert.equal(summary.videosTotal, 1);
  assert.equal(summary.videosDriveOnly, 1);
  assert.equal(summary.audioTotal, 1);
  assert.equal(summary.audioDriveOnly, 1);
});

test('Media summary accurately counts mixed local-and-Drive + Drive-only + local-only attachments', () => {
  const summary = summarizeMediaAttachments([
    makeMedia({ kind: 'IMAGE', localDataUrl: 'data:image/jpeg;base64,A', driveFileId: 'd1' }),
    makeMedia({ kind: 'IMAGE', localDataUrl: null, driveFileId: 'd2' }),
    makeMedia({ kind: 'VIDEO', localDataUrl: null, driveFileId: 'd3' }),
    makeMedia({ kind: 'AUDIO', localDataUrl: 'data:audio/mpeg;base64,B', driveFileId: null }),
  ]);

  assert.equal(summary.photosTotal, 2);
  assert.equal(summary.photosLocal, 1);
  assert.equal(summary.photosDriveOnly, 1);
  assert.equal(summary.videosTotal, 1);
  assert.equal(summary.videosDriveOnly, 1);
  assert.equal(summary.audioTotal, 1);
  assert.equal(summary.audioLocal, 1);
  assert.equal(summary.audioDriveOnly, 0);
});
