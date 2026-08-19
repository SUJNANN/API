const http = require('node:http');
const test = require('node:test');
const assert = require('node:assert/strict');
const { createApp, matchesFilters } = require('../src/app');

const breeds = [
  { id: 'small', attributes: { life: { min: 10, max: 15 }, male_weight: { min: 5, max: 10 }, female_weight: { min: 4, max: 9 } } },
  { id: 'large', attributes: { life: { min: 8, max: 12 }, male_weight: { min: 60, max: 90 }, female_weight: { min: 45, max: 70 } } }
];

test('filter matching uses lifespan and either sex weight range', () => {
  assert.equal(matchesFilters(breeds[0], 12, 9), true);
  assert.equal(matchesFilters(breeds[0], 9, 9), false);
  assert.equal(matchesFilters(breeds[1], 10, 50), true);
});

test('GET /api/breeds filters the upstream collection', async (t) => {
  const app = createApp({
    fetchImpl: async () => new Response(JSON.stringify({ data: breeds }), { status: 200 })
  });
  const server = http.createServer(app);
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());

  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/breeds?life=12&weight=9`);
  const body = await response.json();
  assert.equal(response.status, 200);
  assert.deepEqual(body.data.map((breed) => breed.id), ['small']);
});

test('invalid filters return 400', async (t) => {
  const server = http.createServer(createApp({ fetchImpl: async () => { throw new Error('not called'); } }));
  await new Promise((resolve) => server.listen(0, resolve));
  t.after(() => server.close());

  const { port } = server.address();
  const response = await fetch(`http://127.0.0.1:${port}/api/breeds?life=old`);
  assert.equal(response.status, 400);
});
