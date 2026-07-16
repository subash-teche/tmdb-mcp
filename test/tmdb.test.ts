import assert from 'node:assert/strict';
import test from 'node:test';

import { createTmdbFetcher } from '../src/tmdb.js';

test('TMDB fetcher builds an authenticated request and returns JSON', async () => {
  let requestedUrl = '';
  let requestedInit: RequestInit | undefined;
  const fetchImplementation: typeof fetch = async (input, init) => {
    requestedUrl = String(input);
    requestedInit = init;
    return Response.json({ results: [{ id: 27205 }] });
  };

  const fetchFromTMDB = createTmdbFetcher('test-key', fetchImplementation);
  const result = await fetchFromTMDB('/search/movie', {
    query: 'Inception',
    page: 2,
    ignoredUndefined: undefined,
    ignoredNull: null
  });

  const url = new URL(requestedUrl);
  assert.equal(url.pathname, '/3/search/movie');
  assert.deepEqual(Object.fromEntries(url.searchParams), {
    api_key: 'test-key',
    query: 'Inception',
    page: '2'
  });
  assert.deepEqual(requestedInit, {
    headers: {
      Accept: 'application/json'
    }
  });
  assert.deepEqual(result, { results: [{ id: 27205 }] });
});

test('TMDB fetcher includes response text in HTTP errors', async () => {
  const fetchImplementation: typeof fetch = async () =>
    new Response('Invalid API key', {
      status: 401,
      statusText: 'Unauthorized'
    });

  const fetchFromTMDB = createTmdbFetcher('bad-key', fetchImplementation);

  await assert.rejects(
    fetchFromTMDB('/movie/1'),
    new Error('TMDB API HTTP error 401: Invalid API key')
  );
});

test('TMDB fetcher falls back to the HTTP status text for empty error bodies', async () => {
  const fetchImplementation: typeof fetch = async () =>
    new Response('', {
      status: 503,
      statusText: 'Service Unavailable'
    });

  const fetchFromTMDB = createTmdbFetcher('test-key', fetchImplementation);

  await assert.rejects(
    fetchFromTMDB('/trending/movie/day'),
    new Error('TMDB API HTTP error 503: Service Unavailable')
  );
});
