import assert from 'node:assert/strict';
import test from 'node:test';

import { Client } from '@modelcontextprotocol/sdk/client/index.js';
import { InMemoryTransport } from '@modelcontextprotocol/sdk/inMemory.js';
import { CallToolResultSchema } from '@modelcontextprotocol/sdk/types.js';

import { createTmdbServer, executeTool, tools } from '../src/server.js';
import type { TmdbFetcher, TmdbParams } from '../src/tmdb.js';

interface FetchCall {
  endpoint: string;
  params?: TmdbParams;
}

function textContent(result: Awaited<ReturnType<typeof executeTool>>): string {
  const content = result.content[0];
  assert.equal(content?.type, 'text');
  return content.text;
}

test('declares all supported movie tools and required inputs', () => {
  assert.deepEqual(
    tools.map((tool) => ({
      name: tool.name,
      required: tool.inputSchema.required
    })),
    [
      { name: 'search_movies', required: ['query'] },
      { name: 'get_movie_details', required: ['movie_id'] },
      { name: 'get_movie_recommendations', required: ['movie_id'] },
      { name: 'get_trending_movies', required: undefined },
      { name: 'get_list_details', required: ['list_id'] }
    ]
  );
});

test('routes every supported tool to the expected TMDB endpoint', async (t) => {
  const cases = [
    {
      name: 'search_movies',
      args: { query: 'Arrival', page: '2' },
      expected: { endpoint: '/search/movie', params: { query: 'Arrival', page: 2 } }
    },
    {
      name: 'get_movie_details',
      args: { movie_id: '329865' },
      expected: { endpoint: '/movie/329865', params: undefined }
    },
    {
      name: 'get_movie_recommendations',
      args: { movie_id: 329865, page: 3 },
      expected: { endpoint: '/movie/329865/recommendations', params: { page: 3 } }
    },
    {
      name: 'get_trending_movies',
      args: { time_window: 'week' },
      expected: { endpoint: '/trending/movie/week', params: undefined }
    },
    {
      name: 'get_list_details',
      args: { list_id: 123 },
      expected: { endpoint: '/list/123', params: undefined }
    }
  ];

  for (const testCase of cases) {
    await t.test(testCase.name, async () => {
      const calls: FetchCall[] = [];
      const fetcher: TmdbFetcher = async (endpoint, params) => {
        calls.push({ endpoint, params });
        return { endpoint };
      };

      const result = await executeTool(testCase.name, testCase.args, fetcher);

      assert.deepEqual(calls, [testCase.expected]);
      assert.deepEqual(JSON.parse(textContent(result)), {
        endpoint: testCase.expected.endpoint
      });
      assert.equal(result.isError, undefined);
    });
  }
});

test('applies default pages and daily trending behavior', async () => {
  const calls: FetchCall[] = [];
  const fetcher: TmdbFetcher = async (endpoint, params) => {
    calls.push({ endpoint, params });
    return {};
  };

  await executeTool('search_movies', { query: 'Dune' }, fetcher);
  await executeTool('get_movie_recommendations', { movie_id: 438631 }, fetcher);
  await executeTool('get_trending_movies', { time_window: 'month' }, fetcher);

  assert.deepEqual(calls, [
    { endpoint: '/search/movie', params: { query: 'Dune', page: 1 } },
    { endpoint: '/movie/438631/recommendations', params: { page: 1 } },
    { endpoint: '/trending/movie/day', params: undefined }
  ]);
});

test('returns MCP errors for unknown tools and TMDB failures', async () => {
  const unknownResult = await executeTool('missing_tool');
  assert.equal(unknownResult.isError, true);
  assert.equal(textContent(unknownResult), 'Tool not found: missing_tool');

  const fetcher: TmdbFetcher = async () => {
    throw new Error('TMDB unavailable');
  };
  const failedResult = await executeTool('get_movie_details', { movie_id: 1 }, fetcher);
  assert.equal(failedResult.isError, true);
  assert.equal(textContent(failedResult), 'TMDB unavailable');

  const nonErrorFetcher: TmdbFetcher = async () => Promise.reject('Raw failure');
  const rawFailureResult = await executeTool(
    'get_movie_details',
    { movie_id: 1 },
    nonErrorFetcher
  );
  assert.equal(rawFailureResult.isError, true);
  assert.equal(textContent(rawFailureResult), 'Raw failure');
});

test('registers tool handlers with the MCP server', async (t) => {
  const fetcher: TmdbFetcher = async (endpoint) => ({ endpoint });
  const server = createTmdbServer(fetcher);
  const client = new Client({ name: 'test-client', version: '1.0.0' });
  const [clientTransport, serverTransport] = InMemoryTransport.createLinkedPair();

  t.after(async () => {
    await client.close();
    await server.close();
  });

  await server.connect(serverTransport);
  await client.connect(clientTransport);

  const listedTools = await client.listTools();
  assert.deepEqual(
    listedTools.tools.map((tool) => tool.name),
    tools.map((tool) => tool.name)
  );

  const result = await client.callTool(
    {
      name: 'get_movie_details',
      arguments: { movie_id: 27205 }
    },
    CallToolResultSchema
  );
  const content = CallToolResultSchema.parse(result).content[0];
  assert.equal(content?.type, 'text');
  assert.deepEqual(JSON.parse(content.text), { endpoint: '/movie/27205' });

  const defaultArgumentsResult = await client.callTool(
    {
      name: 'get_trending_movies'
    },
    CallToolResultSchema
  );
  const defaultArgumentsContent = CallToolResultSchema.parse(defaultArgumentsResult).content[0];
  assert.equal(defaultArgumentsContent?.type, 'text');
  assert.deepEqual(JSON.parse(defaultArgumentsContent.text), {
    endpoint: '/trending/movie/day'
  });
});
