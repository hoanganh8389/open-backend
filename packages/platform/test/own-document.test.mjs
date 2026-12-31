// [2026-12-31 04:52 PM Johnny Chu - Chu Hoàng Anh] APP-DOC-KEY — ownDocument: docKey is `<owner>:…` or the canonical doc_ref `<owner>.<type>:…`
import assert from 'node:assert/strict';
import { test } from 'node:test';
import { ownDocument } from '../dist/core/actions.js';

const refused = (docKey, extra = {}) => assert.throws(() => ownDocument('kiot', { docKey, ...extra }, 'app'), (e) => e.code === 'VALIDATION_ERROR');

test('accepts both key forms of the owner and stamps sourceSystem', () => {
  for (const docKey of ['kiot:CN01:HD0001', 'kiot.sale:01MB5NFKHQ634F5K6BBCBREE7E', 'kiot.shift_cash:2', 'kiot.cash-transfer:7']) {
    assert.deepEqual(ownDocument('kiot', { docKey }, 'app'), { docKey, sourceSystem: 'kiot' });
  }
  assert.equal(ownDocument('kiot', { docKey: 'kiot.sale:1', sourceSystem: 'external' }, 'module').sourceSystem, 'kiot');
});

test('refuses keys of another owner, including look-alike prefixes', () => {
  for (const docKey of ['pos:1', 'pos.sale:1', 'kiot2.sale:1', 'kiot-x.sale:1', 'xkiot.sale:1', 'pos.kiot:1', 'Kiot.sale:1', ' kiot.sale:1']) refused(docKey);
});

test('refuses malformed keys', () => {
  for (const docKey of [undefined, '', 'kiot', 'kiot:', 'kiot.sale', 'kiot.sale:', 'kiot.:1', 'kiot..sale:1', 'kiot.sale.x:1', 'kiot.Sale:1', 'kiot.sale:a b']) refused(docKey);
});

test('refuses a sourceSystem that is not the owner', () => refused('kiot.sale:1', { sourceSystem: 'pos' }));
