import test from 'node:test';
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { formatMoneyParts } from '../domain/money';
import { createSeedDatabaseState } from '../domain/seed';
import type { CurrencyConfig, MediaAttachment } from '../domain/types';
import { pruneMediaCacheToCap } from './db';
import { resolveDuplicateCodesAndMergeState } from './driveClient';
import { computeMd5Hex } from './media';
import { buildPdfFromJpegPages } from './pdfExport';

function makeMediaItem(partial: Partial<MediaAttachment>): MediaAttachment {
  const now = '2026-12-01T10:00:00.000Z';
  return {
    uuid: 'm-' + Math.random().toString(36).slice(2, 8),
    ownerType: 'RECORD',
    ownerUuid: 'rec-seed-1',
    draftUuid: null,
    slot: 'INTAKE',
    kind: 'IMAGE',
    label: 'photo.jpg',
    originalName: 'photo.jpg',
    mimeType: 'image/jpeg',
    originalSize: 100_000,
    processedSize: 50_000,
    compressionResult: 'COMPRESSED',
    compressionNote: '',
    localDataUrl: null,
    thumbnailDataUrl: null,
    md5: '00000000000000000000000000000000',
    sha256: 'deadbeef',
    durationSec: null,
    width: 800,
    height: 600,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: null,
    bytesUploaded: 50_000,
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

test('RFC-1321 computeMd5Hex matches standard MD5 test vectors and multi-block payloads', () => {
  const enc = new TextEncoder();
  assert.equal(computeMd5Hex(enc.encode('')), 'd41d8cd98f00b204e9800998ecf8427e');
  assert.equal(computeMd5Hex(enc.encode('abc')), '900150983cd24fb0d6963f7d28e17f72');
  assert.equal(
    computeMd5Hex(enc.encode('message digest')),
    'f96b697d7cb7938d525a2f31aaf161d0'
  );

  // > 64 bytes (multi-block) payload compared directly with Node crypto MD5
  const longText =
    'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789-repair-shop-multi-block-payload-verify';
  const expected = createHash('md5').update(longText, 'utf8').digest('hex');
  assert.equal(computeMd5Hex(enc.encode(longText)), expected);
});

test('formatMoneyParts preserves BEFORE/AFTER currency position across AR and EN numerals', () => {
  const egpAfter: CurrencyConfig = {
    label: 'جنيه مصري',
    symbol: 'ج.م',
    decimals: 2,
    symbolPosition: 'AFTER',
  };
  const usdBefore: CurrencyConfig = {
    label: 'USD',
    symbol: '$',
    decimals: 2,
    symbolPosition: 'BEFORE',
  };

  assert.deepEqual(formatMoneyParts(155000, egpAfter, 'WESTERN'), {
    isNegative: false,
    numeric: '1,550.00',
    symbol: 'ج.م',
    symbolPosition: 'AFTER',
  });
  assert.deepEqual(formatMoneyParts(155000, egpAfter, 'ARABIC_INDIC'), {
    isNegative: false,
    numeric: '١,٥٥٠.٠٠',
    symbol: 'ج.م',
    symbolPosition: 'AFTER',
  });
  assert.deepEqual(formatMoneyParts(-25050, usdBefore, 'WESTERN'), {
    isNegative: true,
    numeric: '-250.50',
    symbol: '$',
    symbolPosition: 'BEFORE',
  });
  assert.deepEqual(formatMoneyParts(1200, usdBefore, 'WESTERN', false), {
    isNegative: false,
    numeric: '12.00',
    symbol: '',
    symbolPosition: 'BEFORE',
  });
});

test('resolveDuplicateCodesAndMergeState never reuses codes or regresses lastIssuedSeq', () => {
  const local = createSeedDatabaseState(new Date('2026-12-01T10:00:00.000Z'));
  const remote = createSeedDatabaseState(new Date('2026-12-01T10:00:00.000Z'));

  // Simulate higher historical watermark even after prior deletions
  local.counters.lastIssuedSeq = 20;
  remote.counters.lastIssuedSeq = 25;
  local.counters.lastIssuedExpenseSeq = 10;
  remote.counters.lastIssuedExpenseSeq = 12;

  // Duplicate REC-0001 and EXP-0001 across two distinct UUIDs (e.g. offline devices)
  const collidingRecord = {
    ...local.records[0],
    uuid: 'rec-offline-collide',
    customerName: 'عميل متعارض',
  };
  const collidingExpense = {
    ...local.expenses[0],
    uuid: 'exp-offline-collide',
    category: 'مصروف متعارض',
  };

  remote.records = [collidingRecord];
  remote.expenses = [collidingExpense];

  const { updatedState, conflicts } = resolveDuplicateCodesAndMergeState(
    local,
    remote,
    '2026-12-10T12:00:00.000Z'
  );

  const recCodes = updatedState.records.map((r) => r.recordId);
  const expNos = updatedState.expenses.map((e) => e.expenseNo);
  assert.equal(new Set(recCodes).size, recCodes.length);
  assert.equal(new Set(expNos).size, expNos.length);

  const reassignedRec = updatedState.records.find((r) => r.uuid === 'rec-offline-collide');
  const reassignedExp = updatedState.expenses.find((e) => e.uuid === 'exp-offline-collide');
  assert.equal(reassignedRec?.recordId, 'REC-0026');
  assert.equal(reassignedRec?.seq, 26);
  assert.equal(reassignedExp?.expenseNo, 'EXP-0013');
  assert.equal(reassignedExp?.seq, 13);

  assert.equal(updatedState.counters.lastIssuedSeq, 26);
  assert.equal(updatedState.counters.lastIssuedExpenseSeq, 13);
  assert.equal(conflicts.length, 2);
});

test('pruneMediaCacheToCap prunes oldest uploaded media first and never deletes un-uploaded local blobs', () => {
  const state = createSeedDatabaseState(new Date('2026-12-01T10:00:00.000Z'));
  // ~6 MB base64 string -> ~4.5 MB decoded each; cap min is 10 MB
  const sixMbPayload = 'data:image/jpeg;base64,' + 'A'.repeat(6 * 1024 * 1024);

  const unsynced = makeMediaItem({
    uuid: 'm-unsynced-old',
    driveFileId: null,
    status: 'PENDING',
    updatedAt: '2026-01-01T00:00:00.000Z',
    localDataUrl: sixMbPayload,
  });
  const uploadedOldest = makeMediaItem({
    uuid: 'm-uploaded-oldest',
    driveFileId: 'drv-1',
    status: 'UPLOADED',
    updatedAt: '2026-02-01T00:00:00.000Z',
    localDataUrl: sixMbPayload,
  });
  const uploadedNewer = makeMediaItem({
    uuid: 'm-uploaded-newer',
    driveFileId: 'drv-2',
    status: 'UPLOADED',
    updatedAt: '2026-03-01T00:00:00.000Z',
    localDataUrl: sixMbPayload,
  });

  state.media = [unsynced, uploadedOldest, uploadedNewer];
  const { nextState, prunedUuids } = pruneMediaCacheToCap(state, 10);

  assert.deepEqual(prunedUuids, ['m-uploaded-oldest']);
  assert.ok(nextState.media.find((m) => m.uuid === 'm-unsynced-old')?.localDataUrl);
  assert.equal(nextState.media.find((m) => m.uuid === 'm-uploaded-oldest')?.localDataUrl, null);
  assert.ok(nextState.media.find((m) => m.uuid === 'm-uploaded-newer')?.localDataUrl);
});

test('buildPdfFromJpegPages outputs valid PDF 1.4 header, page Count, DCTDecode streams, and EOF marker', () => {
  const fakeJpeg = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0xff, 0xd9]);
  const pdfBytes = buildPdfFromJpegPages([
    {
      jpegBytes: fakeJpeg,
      pixelWidth: 800,
      pixelHeight: 1100,
      pageWidthPt: 595.28,
      pageHeightPt: 841.89,
    },
    {
      jpegBytes: fakeJpeg,
      pixelWidth: 800,
      pixelHeight: 1100,
      pageWidthPt: 595.28,
      pageHeightPt: 841.89,
    },
  ]);

  const text = new TextDecoder('latin1').decode(pdfBytes);
  assert.ok(text.startsWith('%PDF-1.4\n'));
  assert.ok(text.includes('/Count 2'));
  assert.ok(text.includes('/Filter /DCTDecode'));
  assert.ok(text.trimEnd().endsWith('%%EOF'));
});
