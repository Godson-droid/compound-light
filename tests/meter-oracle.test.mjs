import { test } from 'node:test';
import assert from 'node:assert';
import { makeMeter, signReading, makeVerifier, verifyReading } from '../src/meter-oracle.mjs';

const flats = [{ id: 'A', on: true, loadBand: 2 }, { id: 'B', on: false, loadBand: 1 }];
function setup() { const m = makeMeter('lekki-compound-1'); return { m, v: makeVerifier(m.compoundId, m.publicKey) }; }

test('honest signed minutes verify in sequence', () => {
  const { m, v } = setup();
  for (let i = 0; i < 5; i++)
    assert.equal(verifyReading(v, signReading(m, { generatorOn: true, litresUsed: 0.133, flats })).ok, true);
});
test('replay of a paid minute refused', () => {
  const { m, v } = setup();
  const r = signReading(m, { generatorOn: true, litresUsed: 0.133, flats });
  assert.equal(verifyReading(v, r).ok, true);
  assert.equal(verifyReading(v, r).reason, 'replay refused');
});
test('manager inflating litres refused', () => {
  const { m, v } = setup();
  const r = signReading(m, { generatorOn: true, litresUsed: 0.133, flats });
  assert.equal(verifyReading(v, { ...r, litresUsed: 9.9 }).ok, false);
});
test('manager flipping an absent flat on refused', () => {
  const { m, v } = setup();
  const r = signReading(m, { generatorOn: true, litresUsed: 0.133, flats });
  const evil = { ...r, flats: [{ id: 'A', on: true, loadBand: 2 }, { id: 'B', on: true, loadBand: 3 }] };
  assert.equal(verifyReading(v, evil).ok, false);
});
test('forged meter key refused', () => {
  const { m, v } = setup();
  const fake = makeMeter(m.compoundId);
  assert.equal(verifyReading(v, signReading(fake, { generatorOn: true, litresUsed: 0.133, flats })).ok, false);
});
test('skipped minute refused, chain cannot jump', () => {
  const { m, v } = setup();
  signReading(m, { generatorOn: true, litresUsed: 0.133, flats });
  const r2 = signReading(m, { generatorOn: true, litresUsed: 0.133, flats });
  assert.equal(verifyReading(v, r2).ok, false);
});
test('fuel claimed while generator off refused', () => {
  const { m, v } = setup();
  assert.equal(verifyReading(v, signReading(m, { generatorOn: false, litresUsed: 2, flats })).ok, false);
});
test('reading from another compound refused', () => {
  const { v } = setup();
  const other = makeMeter('ikeja-compound-9');
  assert.equal(verifyReading(v, signReading(other, { generatorOn: true, litresUsed: 0.1, flats })).ok, false);
});
