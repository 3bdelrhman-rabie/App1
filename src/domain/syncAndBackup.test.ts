import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {
  canonicalStringify,
  computeStateChangesToSync,
  getServerDocSchemaIssues,
  pickChangedUpdateFields,
  planCloudReconcileState,
  toRecordPayload,
} from '../data/firebasePayload';
import { parseAndValidateBackupJson } from '../data/db';
import { epochDayNoonInTimeZoneIso, toLocalDateDay } from './time';
import type { CloudShopSnapshot } from '../data/firebasePayload';

const BACKUP_FILE = path.resolve(
  process.cwd(),
  'src/domain/__fixtures__/cloud-backup-fixture.json'
);

function scrambleObjectKeys(value: unknown): unknown {
  if (Array.isArray(value)) {
    return value.map(scrambleObjectKeys);
  }
  if (value && typeof value === 'object') {
    const entries = Object.entries(value as Record<string, unknown>);
    const reversed = [...entries].reverse();
    const out: Record<string, unknown> = {};
    for (const [k, v] of reversed) {
      out[k] = scrambleObjectKeys(v);
    }
    return out;
  }
  return value;
}

test('parseAndValidateBackupJson restores uploaded backup cleanly and rebuilds full searchText', () => {
  const rawJson = fs.readFileSync(BACKUP_FILE, 'utf8');
  const parsed = parseAndValidateBackupJson(rawJson);

  assert.equal(parsed.ok, true, parsed.ok ? '' : parsed.error);
  if (!parsed.ok) return;

  assert.equal(parsed.integrity.passed, true);
  assert.equal(parsed.state.records.length, 4);
  assert.equal(parsed.state.payments.length, 2);
  assert.equal(parsed.state.settings.currency.symbol, 'ج.م');

  const rec1 = parsed.state.records.find((r) => r.recordId === 'REC-0001');
  const rec3 = parsed.state.records.find((r) => r.recordId === 'REC-0003');
  assert.ok(rec1 && rec3);

  // Recomputed searchText now includes line items and payment references that were missing before import
  assert.ok(rec1.searchText.includes('oled'), 'Expected REC-0001 searchText to include line item keyword');
  assert.ok(rec3.searchText.includes('type-c'), 'Expected REC-0003 searchText to include line item keyword');
  assert.ok(rec3.searchText.includes('vf-99402'), 'Expected REC-0003 searchText to include payment ref');
});

test('parseAndValidateBackupJson rejects malformed settings and non-array collections cleanly', () => {
  const rawJson = fs.readFileSync(BACKUP_FILE, 'utf8');
  const data = JSON.parse(rawJson) as Record<string, unknown>;

  const badSettings = parseAndValidateBackupJson(JSON.stringify({ ...data, settings: [] }));
  assert.equal(badSettings.ok, false);

  const badRecords = parseAndValidateBackupJson(JSON.stringify({ ...data, records: { bad: true } }));
  assert.equal(badRecords.ok, false);

  const partialCurrency = parseAndValidateBackupJson(
    JSON.stringify({
      ...data,
      settings: { ...(data.settings as Record<string, unknown>), currency: { symbol: 'USD' } },
    })
  );
  assert.equal(partialCurrency.ok, true);
  if (partialCurrency.ok) {
    assert.equal(partialCurrency.state.settings.currency.symbol, 'USD');
    assert.equal(partialCurrency.state.settings.currency.decimals, 2);
    assert.equal(partialCurrency.state.settings.currency.symbolPosition, 'AFTER');
  }
});

test('canonicalStringify & sync diffing produce zero false diffs when Firestore submap keys are scrambled', () => {
  const rawJson = fs.readFileSync(BACKUP_FILE, 'utf8');
  const parsed = parseAndValidateBackupJson(rawJson);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const scrambledState = {
    ...parsed.state,
    settings: scrambleObjectKeys(parsed.state.settings) as typeof parsed.state.settings,
    records: parsed.state.records.map((r) => scrambleObjectKeys(r) as typeof r),
    listItems: parsed.state.listItems.map((it) => scrambleObjectKeys(it) as typeof it),
  };

  assert.equal(canonicalStringify(parsed.state.records[0]), canonicalStringify(scrambledState.records[0]));

  const diff = computeStateChangesToSync(parsed.state, scrambledState);
  assert.equal(diff.rootChanged, false);
  assert.equal(diff.records.length, 0);
  assert.equal(diff.listItems.length, 0);

  const cloudSlice: CloudShopSnapshot = {
    shopRoot: {
      ownerUid: 'uid-1',
      schemaVersion: 1,
      lastIssuedSeq: parsed.state.counters.lastIssuedSeq,
      lastIssuedExpenseSeq: parsed.state.counters.lastIssuedExpenseSeq,
      driveRootId: parsed.state.counters.driveRootId,
      ownerPermissionId: parsed.state.counters.ownerPermissionId,
      settings: parsed.state.settings,
      clientUpdatedAt: '2026-12-11T13:34:19.306Z',
    },
    records: scrambledState.records,
    payments: parsed.state.payments,
    expenses: parsed.state.expenses,
    media: parsed.state.media,
    customLists: parsed.state.customLists,
    listFields: parsed.state.listFields,
    listItems: scrambledState.listItems,
    staff: parsed.state.staff,
    partners: parsed.state.partners,
    recurringTemplates: parsed.state.recurringTemplates,
    distributions: parsed.state.distributions,
    handovers: parsed.state.handovers,
    auditEvents: parsed.state.auditEvents,
  };
  const plan = planCloudReconcileState(parsed.state, cloudSlice, true, '2026-12-11T13:40:00.000Z');
  assert.equal(plan.uploadOrUpdateCount, 0);
  assert.equal(plan.markDeletedOnCloudCount, 0);

  const serverDoc = toRecordPayload(parsed.state.records[0], 'uid-1');
  const scrambledCandidate = toRecordPayload(scrambledState.records[0], 'uid-1');
  const changed = pickChangedUpdateFields(serverDoc, scrambledCandidate, [
    'lineItems',
    'customerName',
    'revision',
    'clientUpdatedAt',
  ]);
  assert.equal('lineItems' in changed, false);
  assert.equal('customerName' in changed, false);
});

test('epochDayNoonInTimeZoneIso preserves exact local calendar date across extreme timezones', () => {
  const zones = ['America/Los_Angeles', 'Africa/Cairo', 'UTC', 'Pacific/Kiritimati'];
  const sampleDays = [0, 19723, 20454, 20797];
  for (const tz of zones) {
    for (const day of sampleDays) {
      const iso = epochDayNoonInTimeZoneIso(day, tz);
      assert.equal(
        toLocalDateDay(iso, tz),
        day,
        `Timezone ${tz} failed round-trip for epochDay ${day} (got iso=${iso})`
      );
    }
  }
});

test('getServerDocSchemaIssues flags malformed Firestore documents accurately', () => {
  const rawJson = fs.readFileSync(BACKUP_FILE, 'utf8');
  const parsed = parseAndValidateBackupJson(rawJson);
  assert.equal(parsed.ok, true);
  if (!parsed.ok) return;

  const rec = parsed.state.records[0];
  const validPayload: Record<string, unknown> = {
    ...toRecordPayload(rec, 'owner-1'),
    createdAt: { seconds: 1700000000 },
    updatedAt: { seconds: 1700000100 },
  };
  assert.deepEqual(getServerDocSchemaIssues('records', rec.uuid, 'owner-1', validPayload), []);

  const invalidPayload = {
    ...validPayload,
    seq: 1.5,
    lineItems: ['bad'],
  };
  const issues = getServerDocSchemaIssues('records', rec.uuid, 'owner-1', invalidPayload);
  assert.ok(issues.includes('seq_invalid'));
  assert.ok(issues.includes('lineItems_invalid'));

  const badPartner = getServerDocSchemaIssues('partners', 'partner-1', 'owner-1', {
    ownerUid: 'owner-1',
    uuid: 'partner-1',
    name: 'Partner',
    percentBp: 15000,
    sortOrder: 0,
    clientCreatedAt: '2026-12-10T16:54:27.398Z',
    createdAt: { seconds: 1700000000 },
    updatedAt: { seconds: 1700000100 },
    revision: 1,
    deletedAt: null,
  });
  assert.ok(badPartner.includes('percentBp_invalid'));
});
