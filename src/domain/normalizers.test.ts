import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesSearchQuery,
  normalizeArabicText,
  normalizePhone,
  normalizeSerial,
} from './normalizers';
import { calendarPartsToEpochDay, computePeriodBounds, epochDayToIsoDate, toLocalDateDay } from './time';

test('normalizeArabicText normalizes hamza, alef maqsura, ta marbuta, diacritics, tatweel and digits', () => {
  assert.equal(normalizeArabicText('أَحْمَـــد إِبْرَاهِيم ٱلْـمِصْرِيّ ة ى ١٢٣'), 'احمد ابراهيم المصري ه ي 123');
  assert.equal(normalizeArabicText('  iPhone   14  Pro  '), 'iphone 14 pro');
});

test('normalizeSerial uppercases and strips spaces and dashes', () => {
  assert.equal(normalizeSerial(' sn-12 34-ab '), 'SN1234AB');
});

test('normalizePhone handles 00, +, leading 0 with default country code, and validates length', () => {
  assert.deepEqual(normalizePhone('01012345678', '+20'), {
    normalized: '+201012345678',
    valid: true,
  });
  assert.deepEqual(normalizePhone('00201012345678', '+20'), {
    normalized: '+201012345678',
    valid: true,
  });
  assert.deepEqual(normalizePhone('١٢٣', '+20'), {
    normalized: '123',
    valid: false,
  });
});

test('matchesSearchQuery performs token-AND match with Arabic normalization', () => {
  const haystack = 'REC-0001 أحمد محمود أيفون 13 برو قيد الإصلاح';
  assert.equal(matchesSearchQuery(haystack, 'احمد ايفون'), true);
  assert.equal(matchesSearchQuery(haystack, 'احمد سامسونج'), false);
});

test('time period bounds handle month boundaries, leap years, and shop time zone', () => {
  const feb29 = calendarPartsToEpochDay(2024, 2, 29);
  const last1Month = computePeriodBounds('LAST_X_MONTHS', feb29, { xMonths: 1 });
  assert.equal(epochDayToIsoDate(last1Month.start), '2024-01-30');
  assert.equal(epochDayToIsoDate(last1Month.end), '2024-02-29');

  const curMonth = computePeriodBounds('CURRENT_MONTH', calendarPartsToEpochDay(2026, 12, 9));
  assert.equal(epochDayToIsoDate(curMonth.start), '2026-12-01');
  assert.equal(epochDayToIsoDate(curMonth.end), '2026-12-09');

  // Timezone check: 2026-12-09T23:00:00Z is Dec 10 in Africa/Cairo (UTC+2)
  const cairoDay = toLocalDateDay('2026-12-09T23:00:00Z', 'Africa/Cairo');
  assert.equal(epochDayToIsoDate(cairoDay), '2026-12-10');
});
