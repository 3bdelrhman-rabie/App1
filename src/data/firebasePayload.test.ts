import test from 'node:test';
import assert from 'node:assert/strict';
import { createSeedDatabaseState } from '../domain/seed';
import type { MediaAttachment } from '../domain/types';
import {
  buildAppStateFromCloudSnapshot,
  computeStateChangesToSync,
  fromExpenseDoc,
  fromMediaMetaDoc,
  fromRecordDoc,
  hasCloudSubcollectionItems,
  hasKnownCloudSubcollectionDocs,
  isDefaultSeedState,
  mergeCloudSnapshotIntoState,
  mergeEntityByUuid,
  mergeMediaMetaWithLocalBlobs,
  pickChangedUpdateFields,
  planCloudReconcileState,
  sanitizeFirestoreId,
  stripSeedCollections,
  toExpensePayload,
  toMediaMetaPayload,
  toRecordPayload,
  truncateStr,
} from './firebasePayload';

test('sanitizeFirestoreId and truncateStr respect Firestore blueprint bounds', () => {
  assert.equal(sanitizeFirestoreId('abc/123.xyz?foo=bar'), 'abc-123-xyz-foo-bar');
  assert.equal(sanitizeFirestoreId('x'.repeat(200)).length, 128);
  assert.equal(truncateStr('hello world', 5), 'hello');
  assert.equal(truncateStr(null, 10), '');
});

test('toRecordPayload & fromRecordDoc preserve fields and truncate oversized strings', () => {
  const seed = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const rec = {
    ...seed.records[0],
    customerName: 'أ'.repeat(300),
    repairDescription: 'وصف '.repeat(800),
  };

  const payload = toRecordPayload(rec, 'owner_123');
  assert.equal(payload.ownerUid, 'owner_123');
  assert.equal(payload.customerName.length, 200);
  assert.equal(payload.repairDescription.length, 2000);

  const decoded = fromRecordDoc(payload as unknown as Record<string, unknown>);
  assert.equal(decoded.uuid, rec.uuid);
  assert.equal(decoded.seq, rec.seq);
  assert.equal(decoded.customerName.length, 200);
  assert.equal(decoded.syncState, 'SYNCED');
});

test('toExpensePayload & fromExpenseDoc round-trip expense fields safely', () => {
  const seed = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const exp = seed.expenses[0];
  const payload = toExpensePayload(exp, 'uid/unsafe');
  assert.equal(payload.ownerUid, 'uid-unsafe');
  assert.equal(payload.amount, exp.amount);
  const decoded = fromExpenseDoc(payload as unknown as Record<string, unknown>);
  assert.equal(decoded.uuid, exp.uuid);
  assert.equal(decoded.expenseNo, exp.expenseNo);
  assert.equal(decoded.syncState, 'SYNCED');
});

test('toMediaMetaPayload strips base64 blobs and fromMediaMetaDoc retains local blobs', () => {
  const nowIso = '2026-01-10T10:00:00.000Z';
  const mediaItem: MediaAttachment = {
    uuid: 'media-1',
    ownerType: 'RECORD',
    ownerUuid: 'rec-1',
    draftUuid: null,
    slot: 'PHOTO',
    kind: 'IMAGE',
    label: 'صورة العطل',
    originalName: 'crack.jpg',
    mimeType: 'image/jpeg',
    originalSize: 102400,
    processedSize: 51200,
    compressionResult: 'COMPRESSED',
    compressionNote: '',
    localDataUrl: 'data:image/jpeg;base64,/9j/VERY_LARGE_BLOB',
    thumbnailDataUrl: 'data:image/jpeg;base64,/9j/THUMB_BLOB',
    md5: 'md5hash',
    sha256: 'sha256hash',
    durationSec: null,
    width: 800,
    height: 600,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: 'drive-file-999',
    bytesUploaded: 51200,
    attempts: 1,
    lastError: null,
    audioConsentGiven: false,
    audioConsentAt: null,
    uploadedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    revision: 2,
    deletedAt: null,
  };

  const payload = toMediaMetaPayload(mediaItem, 'owner-1') as Record<string, unknown>;
  assert.equal('localDataUrl' in payload, false);
  assert.equal('thumbnailDataUrl' in payload, false);
  assert.equal(payload.driveFileId, 'drive-file-999');

  const merged = mergeMediaMetaWithLocalBlobs(
    [mediaItem],
    [
      fromMediaMetaDoc({
        ...payload,
        label: 'تم التحديث من الموبايل',
        revision: 3,
        clientUpdatedAt: '2026-01-10T11:00:00.000Z',
      }),
    ]
  );

  assert.equal(merged.length, 1);
  assert.equal(merged[0].label, 'تم التحديث من الموبايل');
  assert.equal(merged[0].revision, 3);
  assert.equal(merged[0].localDataUrl, mediaItem.localDataUrl);
  assert.equal(merged[0].thumbnailDataUrl, mediaItem.thumbnailDataUrl);
});

test('isDefaultSeedState identifies fresh seed vs edited shop state', () => {
  const seed = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  assert.equal(isDefaultSeedState(seed), true);

  const afterWizard = {
    ...seed,
    settings: { ...seed.settings, wizardCompleted: true },
  };
  assert.equal(isDefaultSeedState(afterWizard), false);

  const withCustomRecord = {
    ...seed,
    records: [
      ...seed.records,
      { ...seed.records[0], uuid: 'rec-custom-1', seq: 5, recordId: 'REC-0005' },
    ],
  };
  assert.equal(isDefaultSeedState(withCustomRecord), false);
});

test('mergeEntityByUuid picks higher revision then newer updatedAt', () => {
  const local = [
    { uuid: 'a', revision: 2, updatedAt: '2026-01-10T10:00:00.000Z', val: 'local-rev2' },
    { uuid: 'b', revision: 1, updatedAt: '2026-01-10T12:00:00.000Z', val: 'local-newer-time' },
  ];
  const cloud = [
    { uuid: 'a', revision: 3, updatedAt: '2026-01-10T09:00:00.000Z', val: 'cloud-rev3' },
    { uuid: 'b', revision: 1, updatedAt: '2026-01-10T11:00:00.000Z', val: 'cloud-older-time' },
    { uuid: 'c', revision: 1, updatedAt: '2026-01-10T10:00:00.000Z', val: 'cloud-new' },
  ];
  const merged = mergeEntityByUuid(local, cloud);
  const byId = Object.fromEntries(merged.map((m) => [m.uuid, m.val]));
  assert.equal(byId.a, 'cloud-rev3');
  assert.equal(byId.b, 'local-newer-time');
  assert.equal(byId.c, 'cloud-new');
});

test('mergeCloudSnapshotIntoState drops untouched local seed when secondary device logs in', () => {
  const freshSecondarySeed = createSeedDatabaseState(new Date('2026-01-11T10:00:00.000Z'));
  const cloudRecord = {
    ...freshSecondarySeed.records[0],
    uuid: 'rec-cloud-real-1',
    seq: 12,
    recordId: 'REC-0012',
    customerName: 'عميل حقيقي',
    revision: 1,
  };

  const merged = mergeCloudSnapshotIntoState(
    freshSecondarySeed,
    {
      shopRoot: {
        ownerUid: 'owner-1',
        schemaVersion: 1,
        lastIssuedSeq: 12,
        lastIssuedExpenseSeq: 5,
        driveRootId: 'drv-root-1',
        ownerPermissionId: null,
        settings: { ...freshSecondarySeed.settings, wizardCompleted: true, shopName: 'مركز الأمل' },
        clientUpdatedAt: '2026-01-11T11:00:00.000Z',
      },
      records: [cloudRecord],
      payments: [],
      expenses: [],
      media: [],
      customLists: [],
      listFields: [],
      listItems: [],
      staff: [],
      partners: [],
      recurringTemplates: [],
      distributions: [],
      handovers: [],
      auditEvents: [],
    },
    { isInitialCloudLoad: true }
  );

  assert.equal(merged.records.length, 1);
  assert.equal(merged.records[0].uuid, 'rec-cloud-real-1');
  assert.equal(merged.settings.shopName, 'مركز الأمل');
  assert.equal(merged.settings.wizardCompleted, true);
  assert.equal(merged.counters.lastIssuedSeq, 12);
  assert.equal(merged.counters.lastIssuedExpenseSeq, 5);
  assert.equal(merged.counters.driveRootId, 'drv-root-1');
});

test('computeStateChangesToSync detects real changes and ignores media blob-only updates', () => {
  const base = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const mediaItem: MediaAttachment = {
    uuid: 'm-1',
    ownerType: 'RECORD',
    ownerUuid: base.records[0].uuid,
    draftUuid: null,
    slot: 'PHOTO',
    kind: 'IMAGE',
    label: 'صورة',
    originalName: 'p.jpg',
    mimeType: 'image/jpeg',
    originalSize: 1000,
    processedSize: 500,
    compressionResult: 'COMPRESSED',
    compressionNote: '',
    localDataUrl: null,
    thumbnailDataUrl: null,
    md5: '1',
    sha256: '2',
    durationSec: null,
    width: 100,
    height: 100,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: 'drv-1',
    bytesUploaded: 500,
    attempts: 1,
    lastError: null,
    audioConsentGiven: false,
    audioConsentAt: null,
    uploadedAt: null,
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T10:00:00.000Z',
    revision: 1,
    deletedAt: null,
  };
  const stateWithMedia = { ...base, media: [mediaItem] };

  const identicalDiff = computeStateChangesToSync(stateWithMedia, stateWithMedia);
  assert.equal(identicalDiff.rootChanged, false);
  assert.equal(identicalDiff.records.length, 0);
  assert.equal(identicalDiff.media.length, 0);

  // Blob-only download on another device should NOT trigger a Firestore write
  const stateWithDownloadedBlob = {
    ...stateWithMedia,
    media: [{ ...mediaItem, localDataUrl: 'data:image/jpeg;base64,ABC', thumbnailDataUrl: 'data:image/jpeg;base64,XYZ' }],
  };
  const blobOnlyDiff = computeStateChangesToSync(stateWithMedia, stateWithDownloadedBlob);
  assert.equal(blobOnlyDiff.media.length, 0);

  // Record modification IS detected
  const editedRecordState = {
    ...stateWithMedia,
    records: [
      { ...stateWithMedia.records[0], repairDescription: 'تم الإصلاح بالكامل', revision: 2 },
      ...stateWithMedia.records.slice(1),
    ],
  };
  const recDiff = computeStateChangesToSync(stateWithMedia, editedRecordState);
  assert.equal(recDiff.records.length, 1);
  assert.equal(recDiff.records[0].uuid, stateWithMedia.records[0].uuid);
});

test('buildAppStateFromCloudSnapshot restores cloud data even when local has higher-revision deletions', () => {
  const base = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const cloudRecord = {
    ...base.records[0],
    uuid: 'rec-cloud-1',
    recordId: 'REC-0010',
    seq: 10,
    customerName: 'عميل السحابة',
    deletedAt: null,
    revision: 2,
  };
  const localDeletedRecord = {
    ...cloudRecord,
    deletedAt: '2026-01-11T12:00:00.000Z',
    revision: 9,
  };
  const localMedia: MediaAttachment = {
    uuid: 'media-keep-1',
    ownerType: 'RECORD',
    ownerUuid: 'rec-cloud-1',
    draftUuid: null,
    slot: 'PHOTO',
    kind: 'IMAGE',
    label: 'صورة',
    originalName: 'a.jpg',
    mimeType: 'image/jpeg',
    originalSize: 1000,
    processedSize: 500,
    compressionResult: 'COMPRESSED',
    compressionNote: '',
    localDataUrl: 'data:image/jpeg;base64,LOCAL_BLOB',
    thumbnailDataUrl: 'data:image/jpeg;base64,LOCAL_THUMB',
    md5: '1',
    sha256: '2',
    durationSec: null,
    width: 100,
    height: 100,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: 'drv-m1',
    bytesUploaded: 500,
    attempts: 1,
    lastError: null,
    audioConsentGiven: false,
    audioConsentAt: null,
    uploadedAt: null,
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T10:00:00.000Z',
    revision: 1,
    deletedAt: null,
  };

  const localState = {
    ...base,
    records: [localDeletedRecord],
    media: [localMedia],
  };

  const restored = buildAppStateFromCloudSnapshot(
    {
      shopRoot: {
        ownerUid: 'owner-1',
        schemaVersion: 1,
        lastIssuedSeq: 10,
        lastIssuedExpenseSeq: 1,
        driveRootId: 'drv-root',
        ownerPermissionId: null,
        settings: { ...base.settings, shopName: 'ورشة السحابة', wizardCompleted: true },
        clientUpdatedAt: '2026-01-11T10:00:00.000Z',
      },
      records: [cloudRecord],
      payments: [],
      expenses: [],
      media: [{ ...localMedia, localDataUrl: null, thumbnailDataUrl: null }],
      customLists: [],
      listFields: [],
      listItems: [],
      staff: [],
      partners: [],
      recurringTemplates: [],
      distributions: [],
      handovers: [],
      auditEvents: [],
    },
    localState
  );

  assert.equal(restored.records.length, 1);
  assert.equal(restored.records[0].deletedAt, null);
  assert.equal(restored.records[0].customerName, 'عميل السحابة');
  assert.equal(restored.settings.shopName, 'ورشة السحابة');
  assert.equal(restored.media[0].localDataUrl, 'data:image/jpeg;base64,LOCAL_BLOB');
  assert.equal(restored.media[0].thumbnailDataUrl, 'data:image/jpeg;base64,LOCAL_THUMB');
});

test('planCloudReconcileState reconciles local changes and archives extra cloud items without hard-deleting history', () => {
  const base = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const localRec = {
    ...base.records[0],
    uuid: 'rec-shared',
    customerName: 'اسم محدث محلياً',
    revision: 1,
  };
  const newLocalRec = {
    ...base.records[0],
    uuid: 'rec-local-new',
    recordId: 'REC-0099',
    seq: 99,
    revision: 1,
  };
  const cloudExtraRec = {
    ...base.records[0],
    uuid: 'rec-cloud-extra',
    recordId: 'REC-0088',
    seq: 88,
    deletedAt: null,
    revision: 2,
  };
  const cloudDist = {
    uuid: 'dist-1',
    confirmedAt: '2026-01-10T10:00:00.000Z',
    startLocalDate: 20260101,
    endLocalDate: 20260110,
    expenseMode: 'DEDUCTED' as const,
    grossIncluded: 1000,
    expensesDeducted: 200,
    netBase: 800,
    isManualOverride: false,
    overrideNote: '',
    statementAr: '',
    statementEn: '',
    partnerLines: [],
    paymentAllocations: [],
    expenseAllocations: [],
    status: 'ACTIVE' as const,
    voidedAt: null,
    voidReason: null,
    adjustedDeltaNote: null,
    adjustedDeltaAmount: 0,
    createdAt: '2026-01-10T10:00:00.000Z',
    updatedAt: '2026-01-10T10:00:00.000Z',
    revision: 1,
    deletedAt: null,
  };

  const plan = planCloudReconcileState(
    {
      ...base,
      records: [localRec, newLocalRec],
      payments: [],
      expenses: [],
      media: [],
      customLists: [],
      listFields: [],
      listItems: [],
      staff: [],
      partners: [],
      recurringTemplates: [],
      distributions: [],
      handovers: [],
    },
    {
      shopRoot: {
        ownerUid: 'owner-1',
        schemaVersion: 1,
        lastIssuedSeq: 88,
        lastIssuedExpenseSeq: 1,
        driveRootId: null,
        ownerPermissionId: null,
        settings: base.settings,
        clientUpdatedAt: '2026-01-10T10:00:00.000Z',
      },
      records: [
        { ...localRec, customerName: 'اسم قديم على السحابة', revision: 4 },
        cloudExtraRec,
      ],
      payments: [],
      expenses: [],
      media: [],
      customLists: [],
      listFields: [],
      listItems: [],
      staff: [],
      partners: [],
      recurringTemplates: [],
      distributions: [cloudDist],
      handovers: [],
      auditEvents: [],
    },
    true,
    '2026-01-12T10:00:00.000Z'
  );

  assert.equal(plan.uploadOrUpdateCount, 2);
  assert.equal(plan.markDeletedOnCloudCount, 1);

  const shared = plan.targetCloudState.records.find((r) => r.uuid === 'rec-shared');
  assert.equal(shared?.customerName, 'اسم محدث محلياً');
  assert.equal(shared?.revision, 5);

  const archived = plan.targetCloudState.records.find((r) => r.uuid === 'rec-cloud-extra');
  assert.equal(archived?.deletedAt, '2026-01-12T10:00:00.000Z');
  assert.equal(archived?.revision, 3);

  // Immutable distribution on cloud is preserved
  assert.equal(plan.targetCloudState.distributions.length, 1);
  assert.equal(plan.targetCloudState.distributions[0].uuid, 'dist-1');

  const diff = computeStateChangesToSync(plan.cloudBaselineState, plan.targetCloudState);
  assert.equal(diff.records.length, 3);
});

test('stripSeedCollections and cloud subcollection presence helpers handle orphaned root recovery', () => {
  const seed = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  assert.equal(hasCloudSubcollectionItems(seed), true);
  assert.equal(hasCloudSubcollectionItems({}), false);
  assert.equal(hasCloudSubcollectionItems({ records: [], expenses: [] }), false);
  assert.equal(hasCloudSubcollectionItems({ records: [seed.records[0]] }), true);

  assert.equal(hasKnownCloudSubcollectionDocs(['shop:root']), false);
  assert.equal(hasKnownCloudSubcollectionDocs(['shop:root', 'records:rec-seed-1']), true);

  const stripped = stripSeedCollections(seed);
  assert.equal(stripped.records.length, 0);
  assert.equal(stripped.payments.length, 0);
  assert.equal(stripped.expenses.length, 0);
  assert.equal(stripped.customLists.length, 0);
  assert.equal(stripped.staff.length, 0);
  assert.equal(stripped.counters.lastIssuedSeq, 0);
  assert.equal(stripped.counters.lastIssuedExpenseSeq, 0);
});

test('pickChangedUpdateFields produces minimal diff and normalizes -0 and nested undefined values', () => {
  const seed = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const baseRec = {
    ...seed.records[0],
    status: 'IN_REPAIR' as const,
    adjustment: -0,
    lineItems: [
      {
        uuid: 'li-1',
        recordUuid: seed.records[0].uuid,
        kind: 'LABOR' as const,
        name: 'فحص أولي',
        quantity: '1',
        unitPrice: 1000,
        sourceListUuid: null,
        sourceItemUuid: null,
        sourceListName: null,
        attributesSnapshotJson: '{}',
        sortOrder: 0,
        createdAt: '2026-01-10T10:00:00.000Z',
        updatedAt: '2026-01-10T10:00:00.000Z',
        revision: 1,
        deletedAt: null,
        extra: undefined,
      } as unknown as (typeof seed.records)[0]['lineItems'][0],
    ],
    notes: [
      {
        uuid: 'note-1',
        recordUuid: seed.records[0].uuid,
        kind: 'CALL' as const,
        text: 'ملاحظة أولى',
        createdAt: '2026-01-10T10:00:00.000Z',
        updatedAt: '2026-01-10T10:00:00.000Z',
        revision: 1,
        deletedAt: null,
      },
    ],
  };

  const prevPayload = toRecordPayload(baseRec, 'owner_1');
  assert.equal(Object.is(prevPayload.adjustment, -0), false);
  assert.equal(prevPayload.adjustment, 0);
  assert.equal('extra' in (prevPayload.lineItems[0] as unknown as Record<string, unknown>), false);

  const updatedRec = {
    ...baseRec,
    customerName: 'عميل معدل',
    status: 'READY' as const,
    warrantyDays: 30,
    revision: baseRec.revision + 1,
    updatedAt: '2026-01-11T10:00:00.000Z',
  };
  const nextPayload = toRecordPayload(updatedRec, 'owner_1');
  const diff = pickChangedUpdateFields(prevPayload, nextPayload, [
    'customerName',
    'status',
    'warrantyDays',
    'adjustment',
    'lineItems',
    'notes',
    'revision',
    'clientUpdatedAt',
  ]);

  assert.deepEqual(Object.keys(diff).sort(), [
    'clientUpdatedAt',
    'customerName',
    'revision',
    'status',
    'warrantyDays',
  ]);
  assert.equal(diff.customerName, 'عميل معدل');
  assert.equal(diff.status, 'READY');
  assert.equal(diff.warrantyDays, 30);
  assert.equal(diff.revision, 2);

  const decoded = fromRecordDoc(nextPayload as unknown as Record<string, unknown>);
  assert.equal(decoded.customerName, 'عميل معدل');
  assert.equal(decoded.status, 'READY');
  assert.equal(decoded.warrantyDays, 30);
  assert.equal(decoded.notes.length, 1);
  assert.equal(decoded.lineItems.length, 1);
});

test('payload builders normalize NaN, Infinity, -0, and nested undefined values across collections', async () => {
  const {
    toPaymentPayload: toPay,
    toDistributionPayload: toDist,
    toHandoverPayload: toHand,
    toCustomListPayload: toList,
    toPartnerPayload: toPart,
  } = await import('./firebasePayload');

  const pay = toPay(
    {
      uuid: 'pay-1',
      recordUuid: 'rec-1',
      type: 'PAYMENT',
      amount: 0.5,
      method: 'CASH',
      reference: '',
      paidAt: '2026-01-10T10:00:00.000Z',
      paidLocalDate: -0,
      receivedByStaffUuid: null,
      receivedByName: 'Cashier',
      note: '',
      voidedAt: null,
      voidReason: null,
      handoverUuid: null,
      createdAt: '2026-01-10T10:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
      revision: Number.NaN,
      deletedAt: null,
    },
    'owner_1'
  );
  assert.equal(pay.amount, 0.5);
  assert.equal(Object.is(pay.paidLocalDate, -0), false);
  assert.equal(pay.paidLocalDate, 0);
  assert.equal(pay.revision, 1);

  const dist = toDist(
    {
      uuid: 'dist-1',
      confirmedAt: '2026-01-10T10:00:00.000Z',
      startLocalDate: 20260101,
      endLocalDate: 20260110,
      expenseMode: 'DEDUCTED',
      grossIncluded: -0,
      expensesDeducted: Number.POSITIVE_INFINITY,
      netBase: Number.NaN,
      isManualOverride: false,
      overrideNote: '',
      statementAr: '',
      statementEn: '',
      partnerLines: [
        { partnerUuid: 'p1', partnerName: 'A', percentBp: 10000, amount: 0, extra: undefined } as unknown as never,
      ],
      paymentAllocations: [],
      expenseAllocations: [],
      status: 'ACTIVE',
      voidedAt: null,
      voidReason: null,
      adjustedDeltaNote: null,
      adjustedDeltaAmount: -0,
      createdAt: '2026-01-10T10:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
      revision: 1,
      deletedAt: null,
    },
    'owner_1'
  );
  assert.equal(Object.is(dist.grossIncluded, -0), false);
  assert.equal(dist.expensesDeducted, 0);
  assert.equal(dist.netBase, 0);
  assert.equal('extra' in (dist.partnerLines[0] as unknown as Record<string, unknown>), false);

  const hand = toHand(
    {
      uuid: 'h-1',
      collectorKey: 'owner',
      collectorName: 'Owner',
      startLocalDate: 20260101,
      endLocalDate: 20260110,
      amount: -0,
      paymentUuids: ['pay-1'],
      note: '',
      revertedAt: null,
      createdAt: '2026-01-10T10:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
      revision: 0,
      deletedAt: null,
    },
    'owner_1'
  );
  assert.equal(Object.is(hand.amount, -0), false);
  assert.equal(hand.revision, 1);

  const list = toList(
    {
      uuid: 'l-1',
      name: 'List',
      role: 'INFO',
      sortOrder: Number.NaN,
      createdAt: '2026-01-10T10:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
      revision: 1,
      deletedAt: null,
    },
    'owner_1'
  );
  assert.equal(list.sortOrder, 0);

  const partner = toPart(
    {
      uuid: 'p-1',
      name: 'Partner',
      percentBp: 15000,
      sortOrder: -0,
      createdAt: '2026-01-10T10:00:00.000Z',
      updatedAt: '2026-01-10T10:00:00.000Z',
      revision: 1,
      deletedAt: null,
    },
    'owner_1'
  );
  assert.equal(partner.percentBp, 10000);
  assert.equal(Object.is(partner.sortOrder, -0), false);
});

test('getSingleEntityFingerprint and extractCloudFingerprintsFromSnapshot detect edits and keep single doc ID', async () => {
  const {
    extractCloudFingerprintsFromSnapshot,
    getSingleEntityFingerprint,
    sanitizeFirestoreId,
  } = await import('./firebasePayload');

  const baseState = createSeedDatabaseState(new Date('2026-01-10T10:00:00.000Z'));
  const baseRec = {
    ...baseState.records[0],
    uuid: 'rec-0002-uuid',
    recordId: 'REC-0002',
    customerName: 'Ahmed Ali',
    lineItems: [
      {
        uuid: 'li-1',
        recordUuid: 'rec-0002-uuid',
        name: 'Screen',
        kind: 'PART' as const,
        unitPrice: 500,
        quantity: '1',
        sourceListUuid: null,
        sourceItemUuid: null,
        sourceListName: null,
        attributesSnapshotJson: '{}',
        sortOrder: 0,
        createdAt: '2026-01-10T10:00:00.000Z',
        updatedAt: '2026-01-10T10:00:00.000Z',
        revision: 1,
        deletedAt: null,
      },
    ],
    revision: 1,
    updatedAt: '2026-01-10T10:00:00.000Z',
    syncState: 'SYNCED' as const,
  };
  const basePayment = {
    ...baseState.payments[0],
    uuid: 'pay-rec-2',
    recordUuid: 'rec-0002-uuid',
    amount: 200,
    note: 'Deposit',
    revision: 1,
    updatedAt: '2026-01-10T10:00:00.000Z',
  };

  baseState.records = [baseRec];
  baseState.payments = [basePayment];

  const serverFingerprints = extractCloudFingerprintsFromSnapshot({
    records: [baseRec],
    payments: [basePayment],
    customLists: baseState.customLists,
    listFields: baseState.listFields,
    expenses: baseState.expenses,
  });
  const fpKey = `records:${sanitizeFirestoreId(baseRec.uuid)}`;
  assert.ok(serverFingerprints[fpKey]);

  // Changing only volatile fields (revision, updatedAt, syncState) stays SYNCED
  const volatileOnlyState = {
    ...baseState,
    records: [
      {
        ...baseRec,
        revision: 4,
        updatedAt: '2026-02-01T12:00:00.000Z',
        syncState: 'PENDING' as const,
      },
    ],
  };
  assert.equal(
    getSingleEntityFingerprint('records', baseRec.uuid, volatileOnlyState),
    serverFingerprints[fpKey]
  );

  // Changing customerName on REC-0002 flips fingerprint while keeping identical doc ID
  const renamedCustomerState = {
    ...baseState,
    records: [{ ...baseRec, customerName: 'Mahmoud Hassan', revision: 2 }],
  };
  assert.notEqual(
    getSingleEntityFingerprint('records', baseRec.uuid, renamedCustomerState),
    serverFingerprints[fpKey]
  );
  assert.equal(
    sanitizeFirestoreId(renamedCustomerState.records[0].uuid),
    sanitizeFirestoreId(baseRec.uuid)
  );

  // Changing linked lineItems or linked PaymentEntry also flips REC-0002 fingerprint
  const modifiedPaymentState = {
    ...baseState,
    payments: [{ ...basePayment, note: 'Updated deposit note', amount: 300 }],
  };
  assert.notEqual(
    getSingleEntityFingerprint('records', baseRec.uuid, modifiedPaymentState),
    serverFingerprints[fpKey]
  );

  // Changing a linked expense amount flips expense fingerprint
  const exp = baseState.expenses[0];
  const expFpKey = `expenses:${sanitizeFirestoreId(exp.uuid)}`;
  assert.equal(
    getSingleEntityFingerprint('expenses', exp.uuid, baseState),
    serverFingerprints[expFpKey]
  );
  const modifiedExpState = {
    ...baseState,
    expenses: [{ ...exp, amount: exp.amount + 50 }],
  };
  assert.notEqual(
    getSingleEntityFingerprint('expenses', exp.uuid, modifiedExpState),
    serverFingerprints[expFpKey]
  );
});

test('all 14 payload builders satisfy COLLECTION_RULE_SPECS and getServerDocSchemaIssues flags legacy docs', async () => {
  const {
    COLLECTION_RULE_SPECS,
    getServerDocSchemaIssues,
    toAuditEventPayload,
    toCustomListPayload,
    toDistributionPayload,
    toExpensePayload,
    toHandoverPayload,
    toListFieldPayload,
    toListItemPayload,
    toPartnerPayload,
    toPaymentPayload,
    toRecurringTemplatePayload,
    toShopRootPayload,
    toStaffPayload,
  } = await import('./firebasePayload');

  const ownerUid = 'owner_test_uid';
  const nowIso = '2026-01-15T10:00:00.000Z';
  const base = createSeedDatabaseState(new Date(nowIso));
  const fakeTs = { seconds: 1768471200, nanoseconds: 0 };

  const sampleMedia: MediaAttachment = {
    uuid: 'media-test-1',
    ownerType: 'RECORD',
    ownerUuid: base.records[0].uuid,
    draftUuid: null,
    slot: 'PHOTO',
    kind: 'IMAGE',
    label: 'صورة',
    originalName: 'photo.jpg',
    mimeType: 'image/jpeg',
    originalSize: 1000,
    processedSize: 500,
    compressionResult: 'COMPRESSED',
    compressionNote: '',
    localDataUrl: null,
    thumbnailDataUrl: null,
    md5: 'md5',
    sha256: 'sha256',
    durationSec: null,
    width: 100,
    height: 100,
    status: 'UPLOADED',
    waitReason: null,
    driveFileId: 'drv-1',
    bytesUploaded: 500,
    attempts: 1,
    lastError: null,
    audioConsentGiven: false,
    audioConsentAt: null,
    uploadedAt: nowIso,
    createdAt: nowIso,
    updatedAt: nowIso,
    revision: 1,
    deletedAt: null,
  };

  const sampleCases: Array<{ col: string; docId: string; payload: Record<string, unknown> }> = [
    {
      col: 'shops',
      docId: ownerUid,
      payload: {
        ...(toShopRootPayload(base, ownerUid, nowIso) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'records',
      docId: base.records[0].uuid,
      payload: {
        ...(toRecordPayload(base.records[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'payments',
      docId: base.payments[0].uuid,
      payload: {
        ...(toPaymentPayload(base.payments[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'expenses',
      docId: base.expenses[0].uuid,
      payload: {
        ...(toExpensePayload(base.expenses[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'media',
      docId: sampleMedia.uuid,
      payload: {
        ...(toMediaMetaPayload(sampleMedia, ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'customLists',
      docId: base.customLists[0].uuid,
      payload: {
        ...(toCustomListPayload(base.customLists[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'listFields',
      docId: base.listFields[0].uuid,
      payload: {
        ...(toListFieldPayload(base.listFields[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'listItems',
      docId: base.listItems[0].uuid,
      payload: {
        ...(toListItemPayload(base.listItems[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'staff',
      docId: base.staff[0].uuid,
      payload: {
        ...(toStaffPayload(base.staff[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'partners',
      docId: base.partners[0].uuid,
      payload: {
        ...(toPartnerPayload(base.partners[0], ownerUid) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'recurringTemplates',
      docId: 'rec-tpl-1',
      payload: {
        ...(toRecurringTemplatePayload(
          {
            uuid: 'rec-tpl-1',
            title: 'إيجار المحل',
            amount: 3000,
            category: 'إيجار',
            payee: 'المالك',
            paidByKind: 'OWNER',
            paidByStaffUuid: null,
            paidByName: 'الخزينة',
            deductionPolicy: 'OFFER',
            dayOfMonth: 1,
            lastPostedYearMonth: null,
            createdAt: nowIso,
            updatedAt: nowIso,
            revision: 1,
            deletedAt: null,
          },
          ownerUid
        ) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'distributions',
      docId: 'dist-test-1',
      payload: {
        ...(toDistributionPayload(
          {
            uuid: 'dist-test-1',
            confirmedAt: nowIso,
            startLocalDate: 20260101,
            endLocalDate: 20260115,
            expenseMode: 'DEDUCTED',
            grossIncluded: 2000,
            expensesDeducted: 500,
            netBase: 1500,
            isManualOverride: false,
            overrideNote: '',
            statementAr: '',
            statementEn: '',
            partnerLines: [],
            paymentAllocations: [],
            expenseAllocations: [],
            status: 'ACTIVE',
            voidedAt: null,
            voidReason: null,
            adjustedDeltaNote: null,
            adjustedDeltaAmount: 0,
            createdAt: nowIso,
            updatedAt: nowIso,
            revision: 1,
            deletedAt: null,
          },
          ownerUid
        ) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'handovers',
      docId: 'hand-test-1',
      payload: {
        ...(toHandoverPayload(
          {
            uuid: 'hand-test-1',
            collectorKey: 'owner',
            collectorName: 'المالك',
            startLocalDate: 20260101,
            endLocalDate: 20260115,
            amount: 500,
            paymentUuids: ['pay-1'],
            note: '',
            revertedAt: null,
            createdAt: nowIso,
            updatedAt: nowIso,
            revision: 1,
            deletedAt: null,
          },
          ownerUid
        ) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
        updatedAt: fakeTs,
      },
    },
    {
      col: 'auditEvents',
      docId: 'audit-test-1',
      payload: {
        ...(toAuditEventPayload(
          {
            uuid: 'audit-test-1',
            timestamp: nowIso,
            actingStaffUuid: null,
            actingStaffName: 'Admin',
            subjectType: 'RECORD',
            subjectUuid: base.records[0].uuid,
            type: 'CREATED',
            detailsJson: '{}',
          },
          ownerUid
        ) as unknown as Record<string, unknown>),
        createdAt: fakeTs,
      },
    },
  ];

  assert.deepEqual(
    sampleCases.map((c) => c.col).sort(),
    Object.keys(COLLECTION_RULE_SPECS).sort()
  );

  for (const c of sampleCases) {
    assert.deepEqual(
      getServerDocSchemaIssues(c.col, c.docId, ownerUid, c.payload),
      [],
      `Expected no schema issues for ${c.col}`
    );
  }

  // Negative checks for legacy/malformed server docs
  const recSample = sampleCases.find((c) => c.col === 'records')!;
  const legacyExtra = { ...recSample.payload, syncState: 'SYNCED' };
  assert.ok(
    getServerDocSchemaIssues('records', recSample.docId, ownerUid, legacyExtra).includes(
      'extra:syncState'
    )
  );

  const missingReq = { ...recSample.payload };
  delete missingReq.externalRef;
  delete missingReq.intakeCondition;
  const missingIssues = getServerDocSchemaIssues('records', recSample.docId, ownerUid, missingReq);
  assert.ok(missingIssues.includes('missing:externalRef'));
  assert.ok(missingIssues.includes('missing:intakeCondition'));

  const stringCreatedAt = { ...recSample.payload, createdAt: nowIso };
  assert.ok(
    getServerDocSchemaIssues('records', recSample.docId, ownerUid, stringCreatedAt).includes(
      'createdAt_not_timestamp'
    )
  );

  const badClientCreatedAt = { ...recSample.payload, clientCreatedAt: '' };
  assert.ok(
    getServerDocSchemaIssues('records', recSample.docId, ownerUid, badClientCreatedAt).includes(
      'clientCreatedAt_invalid'
    )
  );

  const wrongIds = { ...recSample.payload, ownerUid: 'other_uid', uuid: 'other_doc' };
  const idIssues = getServerDocSchemaIssues('records', recSample.docId, ownerUid, wrongIds);
  assert.ok(idIssues.includes('ownerUid_mismatch'));
  assert.ok(idIssues.includes('uuid_mismatch'));
});





