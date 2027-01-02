// [2027-01-02 03:32 PM Johnny Chu - Chu Hoàng Anh] OB-L4 L-417 step 4 — G22's uar area runs be-mat only with the app checkouts it must read.
//   be-mat --check without OPENSILK_CAKE_DIR / OPENSILK_KETOAN_DIR reads no app imports, so the 9 undeclared names of L-417 were invisible to it. A review made that
//   way must not count: uar = not_run, naming what is missing.
import { test } from 'node:test';
import assert from 'node:assert/strict';

const R = await import(new URL('../../../tools/candidate-review.mjs', import.meta.url).href);

test('missingAppDirs: both app checkouts named when unset or not a folder; none missing when both exist', () => {
  assert.deepEqual(R.BE_MAT_APP_ENV, ['OPENSILK_CAKE_DIR', 'OPENSILK_KETOAN_DIR']);
  assert.deepEqual(R.missingAppDirs({}, () => true), ['OPENSILK_CAKE_DIR not set', 'OPENSILK_KETOAN_DIR not set']);
  assert.deepEqual(R.missingAppDirs({ OPENSILK_CAKE_DIR: 'a', OPENSILK_KETOAN_DIR: 'b' }, (d) => d === 'a'), ['OPENSILK_KETOAN_DIR=b is not a folder']);
  assert.deepEqual(R.missingAppDirs({ OPENSILK_CAKE_DIR: 'a', OPENSILK_KETOAN_DIR: 'b' }, () => true), []);
});

test('uarArea: app checkouts missing ⇒ not_run with the reason, whatever be-mat exited; present ⇒ as before', () => {
  const u = R.uarArea({ apiSurface: 0, beMat: 0, missingApps: ['OPENSILK_CAKE_DIR not set'] });
  assert.equal(u.result, 'not_run');
  assert.equal(u.beMat, 'not_run');
  assert.match(u.why, /OPENSILK_CAKE_DIR/);
  assert.equal(R.uarArea({ apiSurface: 0, beMat: 0, missingApps: [] }).result, 'pass');
  assert.equal(R.uarArea({ apiSurface: 0, beMat: 1, missingApps: [] }).result, 'fail');
  assert.equal(R.uarArea({ apiSurface: 0, beMat: 0 }).result, 'pass', 'callers that give no list keep the old reading');
});
