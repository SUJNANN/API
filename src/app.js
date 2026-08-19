const { URL } = require('node:url');

const DOG_API_BASE_URL = 'https://dogapi.dog/api/v2';

function sendJson(response, statusCode, payload) {
  response.writeHead(statusCode, { 'content-type': 'application/json; charset=utf-8' });
  response.end(JSON.stringify(payload));
}

function parsePositiveNumber(value, name) {
  if (value === null) return { value: null };

  const number = Number(value);
  if (!Number.isFinite(number) || number < 0) {
    return { error: `Query parameter \"${name}\" must be a non-negative number.` };
  }

  return { value: number };
}

function contains(range, value) {
  return range && Number.isFinite(range.min) && Number.isFinite(range.max)
    && range.min <= value && value <= range.max;
}

function matchesFilters(breed, life, weight) {
  const attributes = breed.attributes || {};

  return (life === null || contains(attributes.life, life))
    && (weight === null
      || contains(attributes.male_weight, weight)
      || contains(attributes.female_weight, weight));
}

function upstreamError(response, statusCode, message) {
  sendJson(response, statusCode, {
    error: {
      message
    }
  });
}

async function fetchAllBreeds(fetchImpl) {
  const fetchJson = async (url) => {
    let lastError;
    for (let attempt = 0; attempt < 3; attempt += 1) {
      try {
        const upstreamResponse = await fetchImpl(url);
        if (upstreamResponse.ok) return upstreamResponse.json();
        if (upstreamResponse.status < 500) {
          throw new Error('upstream response was not successful');
        }
        lastError = new Error('upstream response was not successful');
      } catch (error) {
        lastError = error;
      }
    }
    throw lastError;
  };

  const firstPayload = await fetchJson(`${DOG_API_BASE_URL}/breeds`);
  const allBreeds = Array.isArray(firstPayload.data) ? [...firstPayload.data] : [];
  const lastPage = Number(firstPayload.meta?.pagination?.last);

  if (Number.isInteger(lastPage) && lastPage > 1 && lastPage <= 100) {
    const pageResults = await Promise.allSettled(
      Array.from({ length: lastPage - 1 }, (_, index) => fetchJson(
        `${DOG_API_BASE_URL}/breeds?page[number]=${index + 2}`
      ))
    );
    for (const result of pageResults) {
      if (result.status !== 'fulfilled') continue;
      const payload = result.value;
      if (Array.isArray(payload.data)) allBreeds.push(...payload.data);
    }

    // Dog API can intermittently return a 500 for a list page. Its groups
    // endpoint exposes every breed ID, allowing us to recover only the
    // records omitted by failed list pages through stable breed-by-ID calls.
    if (pageResults.some((result) => result.status === 'rejected')) {
      const groupsPayload = await fetchJson(`${DOG_API_BASE_URL}/groups`);
      const groupLastPage = Number(groupsPayload.meta?.pagination?.last) || 1;
      const otherGroupPayloads = await Promise.all(
        Array.from({ length: Math.max(0, groupLastPage - 1) }, (_, index) => fetchJson(
          `${DOG_API_BASE_URL}/groups?page[number]=${index + 2}`
        ))
      );
      const groupPayloads = [groupsPayload, ...otherGroupPayloads];
      const breedIds = new Set(groupPayloads.flatMap((payload) => (payload.data || []).flatMap(
        (group) => group.relationships?.breeds?.data?.map((breed) => breed.id) || []
      )));
      const existingIds = new Set(allBreeds.map((breed) => breed.id));
      const missingIds = [...breedIds].filter((id) => !existingIds.has(id));
      const missingBreedPayloads = await Promise.all(missingIds.map((id) => fetchJson(
        `${DOG_API_BASE_URL}/breeds/${encodeURIComponent(id)}`
      )));
      allBreeds.push(...missingBreedPayloads.map((payload) => payload.data).filter(Boolean));
    }
  }

  return allBreeds;
}

function createApp({ fetchImpl = globalThis.fetch } = {}) {
  if (typeof fetchImpl !== 'function') {
    throw new TypeError('A fetch implementation is required.');
  }

  return async function app(request, response) {
    const url = new URL(request.url, 'http://localhost');
    const pathParts = url.pathname.split('/').filter(Boolean);

    if (request.method !== 'GET') {
      response.setHeader('allow', 'GET');
      return upstreamError(response, 405, 'Only GET requests are supported.');
    }

    if (url.pathname === '/') {
      return sendJson(response, 200, {
        message: 'Dog Breeds API is running.',
        endpoints: {
          health: '/health',
          breeds: '/api/breeds?life=12&weight=25',
          breedById: '/api/breeds/:id'
        }
      });
    }

    if (url.pathname === '/health') {
      return sendJson(response, 200, { status: 'ok' });
    }

    if (url.pathname === '/api/breeds') {
      const lifeResult = parsePositiveNumber(url.searchParams.get('life'), 'life');
      const weightResult = parsePositiveNumber(url.searchParams.get('weight'), 'weight');
      if (lifeResult.error || weightResult.error) {
        return upstreamError(response, 400, lifeResult.error || weightResult.error);
      }

      try {
        const breeds = await fetchAllBreeds(fetchImpl);
        const filteredBreeds = breeds.filter((breed) => matchesFilters(
          breed,
          lifeResult.value,
          weightResult.value
        ));

        return sendJson(response, 200, {
          data: filteredBreeds,
          meta: {
            filters: { life: lifeResult.value, weight: weightResult.value },
            records: filteredBreeds.length
          }
        });
      } catch {
        return upstreamError(response, 502, 'Unable to reach the Dog API.');
      }
    }

    if (pathParts.length === 3 && pathParts[0] === 'api' && pathParts[1] === 'breeds') {
      const breedId = pathParts[2];
      try {
        const upstreamResponse = await fetchImpl(`${DOG_API_BASE_URL}/breeds/${encodeURIComponent(breedId)}`);
        if (upstreamResponse.status === 404) {
          return upstreamError(response, 404, 'Breed not found.');
        }
        if (!upstreamResponse.ok) {
          return upstreamError(response, 502, 'Unable to retrieve the breed from the Dog API.');
        }

        return sendJson(response, 200, await upstreamResponse.json());
      } catch {
        return upstreamError(response, 502, 'Unable to reach the Dog API.');
      }
    }

    return upstreamError(response, 404, 'Route not found.');
  };
}

module.exports = { createApp, fetchAllBreeds, matchesFilters };
