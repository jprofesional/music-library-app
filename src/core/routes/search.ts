// Search, its counts, the tag list and the values of each filter.
// The searches run in read workers (read-pool.ts) and are dropped when the UI no longer waits for them.
import type { FastifyInstance, FastifyRequest } from 'fastify';
import { setProfileSetting } from '../profiles.js';
import { MAX_FILES_PER_EDIT } from '../edits.js';
import { getFilterKeys, listTagKeys, type SearchRequest, type SearchScope, type SortDir, type ValueSort } from '../search.js';
import { FILTERS, MAX_SONG_COLUMNS, SONG_SORT, untilClosed, type RouteContext } from './context.js';

export function searchRoutes(app: FastifyInstance, { db, reads, profileOf }: RouteContext): void {
  // The profile searching comes from the request's session, never from the body (BL-18).
  const asProfile = <T extends object>(req: FastifyRequest<{ Body: T }>) => ({ ...(req.body ?? ({} as T)), profile: profileOf(req) });
  const searchBody = {
    type: 'object',
    properties: {
      q: { type: 'string', maxLength: 500 },
      types: { type: 'array', items: { enum: ['song', 'album'] } },
      sort: { enum: ['artist', 'title', 'album', 'year', 'recent'] },
      songSort: SONG_SORT,
      limit: { type: 'integer', minimum: 1, maximum: 500 },
      offset: { type: 'integer', minimum: 0 },
      counts: { type: 'boolean' },
      filters: FILTERS,
    },
  } as const;
  app.post<{ Body: SearchRequest }>('/api/search', { schema: { body: searchBody } }, async (req, reply) =>
    reads.run('search', [asProfile(req)], untilClosed(reply)),
  );

  // Number of matching songs and albums, asked for after the first page (search with counts: false).
  app.post<{ Body: SearchRequest }>('/api/search/counts', { schema: { body: searchBody } }, async (req, reply) =>
    reads.run('searchCounts', [asProfile(req)], untilClosed(reply)),
  );

  // Values of any tags for the songs shown in the song list (tag columns, BL-5).
  app.post<{ Body: { ids: number[]; keys: string[] } }>(
    '/api/tracks/tag-values',
    {
      schema: {
        body: {
          type: 'object',
          additionalProperties: false,
          required: ['ids', 'keys'],
          properties: {
            ids: { type: 'array', maxItems: 1000, items: { type: 'integer' } },
            keys: { type: 'array', maxItems: MAX_SONG_COLUMNS, items: { type: 'string', minLength: 1, maxLength: 200 } },
          },
        },
      },
    },
    async (req, reply) => ({ values: await reads.run('trackTagValues', [req.body.ids, req.body.keys], untilClosed(reply)) }),
  );

  // Ids of every matching song (up to the edit limit), to open search results in the table editor.
  app.post<{ Body: SearchRequest }>('/api/search/ids', { schema: { body: searchBody } }, async (req, reply) =>
    reads.run('searchTrackIds', [asProfile(req), MAX_FILES_PER_EDIT], untilClosed(reply)),
  );

  app.get('/api/tags', async (req) => ({ keys: listTagKeys(db), filterKeys: getFilterKeys(db, profileOf(req)) }));

  app.get<{ Params: { key: string }; Querystring: { prefix?: string; limit?: number; sort?: ValueSort; dir?: SortDir } }>(
    '/api/tags/:key/values',
    {
      schema: {
        querystring: {
          type: 'object',
          properties: {
            prefix: { type: 'string', maxLength: 200 },
            limit: { type: 'integer', minimum: 1, maximum: 1000 },
            sort: { enum: ['count', 'name'] },
            dir: { enum: ['asc', 'desc'] },
          },
        },
      },
    },
    async (req, reply) => {
      const { key } = req.params;
      const signal = untilClosed(reply);
      const scope = { profile: profileOf(req) };
      const [values, blank, range] = await Promise.all([
        reads.run('tagValues', [key, req.query.prefix ?? '', req.query.limit ?? 100, req.query.sort, req.query.dir, scope], signal),
        reads.run('blankCount', [key, scope], signal),
        reads.run('numericRange', [key], signal),
      ]);
      return { values, blank, range };
    },
  );

  // The same within a search (its text and other filters), for a filter that is opened. The Blank count comes in its
  // own request, so the values show first.
  const scopedBody = {
    type: 'object',
    additionalProperties: false,
    properties: {
      q: searchBody.properties.q,
      filters: searchBody.properties.filters,
      prefix: { type: 'string', maxLength: 200 },
      limit: { type: 'integer', minimum: 1, maximum: 1000 },
      sort: { enum: ['count', 'name'] },
      dir: { enum: ['asc', 'desc'] },
    },
  } as const;
  type ScopedBody = SearchScope & { prefix?: string; limit?: number; sort?: ValueSort; dir?: SortDir };
  app.post<{ Params: { key: string }; Body: ScopedBody }>('/api/tags/:key/values', { schema: { body: scopedBody } }, async (req, reply) => {
    const { prefix, limit, sort, dir, q, filters } = req.body ?? {};
    const signal = untilClosed(reply);
    const [values, range] = await Promise.all([
      reads.run('tagValues', [req.params.key, prefix ?? '', limit ?? 100, sort, dir, { q, filters, profile: profileOf(req) }], signal),
      reads.run('numericRange', [req.params.key], signal),
    ]);
    return { values, range };
  });
  app.post<{ Params: { key: string }; Body: ScopedBody }>('/api/tags/:key/blank', { schema: { body: scopedBody } }, async (req, reply) => ({
    blank: await reads.run(
      'blankCount',
      [req.params.key, { q: req.body?.q, filters: req.body?.filters, profile: profileOf(req) }],
      untilClosed(reply),
    ),
  }));

  app.put<{ Body: { filterKeys: string[] } }>(
    '/api/settings/filters',
    {
      schema: {
        body: {
          type: 'object',
          properties: { filterKeys: { type: 'array', items: { type: 'string' }, maxItems: 100 } },
          required: ['filterKeys'],
        },
      },
    },
    async (req) => {
      setProfileSetting(db, profileOf(req), 'filterKeys', req.body.filterKeys);
      return { filterKeys: req.body.filterKeys };
    },
  );
}
