import { test } from 'node:test';
import assert from 'node:assert/strict';
import { t, makeT, defineMessages, messages, KEYS } from './labels.mjs';

test('Vietnamese labels for every screen field', () => {
  assert.equal(t('vi', 'receipt.title'), 'Nhập kho');
  assert.equal(t('vi', 'receipt.item'), 'Mặt hàng');
  assert.equal(t('vi', 'receipt.lot'), 'Số lô');
  assert.equal(t('vi', 'receipt.expiry'), 'Hạn sử dụng');
  assert.equal(t('vi', 'receipt.quantity'), 'Số lượng');
  assert.equal(t('vi', 'receipt.save'), 'Lưu');
});

test('English labels for every screen field', () => {
  assert.equal(t('en', 'receipt.title'), 'Stock receipt');
  assert.equal(t('en', 'receipt.item'), 'Item');
  assert.equal(t('en', 'receipt.lot'), 'Lot');
  assert.equal(t('en', 'receipt.expiry'), 'Expiry date');
  assert.equal(t('en', 'receipt.quantity'), 'Quantity');
  assert.equal(t('en', 'receipt.save'), 'Save');
});

test('error message interpolates {min} in both languages', () => {
  assert.equal(t('en', 'receipt.error.quantityMin', { min: 0 }), 'Quantity must be greater than 0');
  assert.equal(t('vi', 'receipt.error.quantityMin', { min: 5 }), 'Số lượng phải lớn hơn 5');
});

test('missing param leaves the placeholder visible rather than blank', () => {
  assert.equal(t('en', 'receipt.error.quantityMin'), 'Quantity must be greater than {min}');
});

test('R01: every English key exists in Vietnamese with the same params', () => {
  for (const key of Object.keys(messages.en)) {
    assert.ok(KEYS.includes(key), key);
  }
  for (const key of KEYS) {
    assert.ok(messages.vi[key], `vi missing ${key}`);
  }
});

test('R01: Vietnamese source is required', () => {
  assert.throws(() => defineMessages({ en: { a: 'A' } }), /Vietnamese \(vi\) catalog is required/);
});

test('R01: translation with an unknown key is refused at declaration', () => {
  assert.throws(
    () => defineMessages({ vi: { a: 'A' }, en: { a: 'A', b: 'B' } }),
    /unknown key "b"/,
  );
});

test('R01: translation with different params is refused at declaration', () => {
  assert.throws(
    () => defineMessages({ vi: { m: 'lớn hơn {min}' }, en: { m: 'greater than {max}' } }),
    /params/,
  );
  assert.throws(
    () => defineMessages({ vi: { m: 'lớn hơn {min}' }, en: { m: 'greater than' } }),
    /params/,
  );
});

test('R02: missing translation falls back to Vietnamese, then to the key', () => {
  const tt = makeT(defineMessages({ vi: { a: 'Chỉ tiếng Việt {n}' }, en: {} }));
  assert.equal(tt('en', 'a', { n: 2 }), 'Chỉ tiếng Việt 2');
  assert.equal(tt('en', 'missing'), 'missing');
  // Real catalog: unknown key returns the key itself, never blank.
  assert.equal(t('en', 'receipt.unknown'), 'receipt.unknown');
  assert.equal(t('vi', 'receipt.unknown'), 'receipt.unknown');
});

test('R03: unknown or missing locale means Vietnamese', () => {
  assert.equal(t(undefined, 'receipt.save'), 'Lưu');
  assert.equal(t('fr', 'receipt.save'), 'Lưu');
  assert.equal(t('__proto__', 'receipt.save'), 'Lưu');
});

test('screen is never blank: every key gives non-empty text in every locale', () => {
  for (const locale of ['vi', 'en', 'xx']) {
    for (const key of KEYS) {
      assert.ok(t(locale, key, { min: 1 }).trim().length > 0, `${locale}:${key}`);
    }
  }
});

test('catalogs are frozen', () => {
  assert.ok(Object.isFrozen(messages.vi));
  assert.ok(Object.isFrozen(messages.en));
});
