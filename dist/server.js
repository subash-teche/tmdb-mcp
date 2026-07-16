import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { fetchFromTMDB } from './tmdb.js';
export const tools = [
    {
        name: 'search_movies',
        description: 'Search for movies on The Movie Database (TMDB) by title/query.',
        inputSchema: {
            type: 'object',
            properties: {
                query: { type: 'string', description: "Title or search keyword (e.g. 'Inception')" },
                page: { type: 'number', description: 'The results page to retrieve (optional, default 1)' }
            },
            required: ['query']
        }
    },
    {
        name: 'get_movie_details',
        description: 'Get detailed information about a specific movie on TMDB by its movie ID.',
        inputSchema: {
            type: 'object',
            properties: {
                movie_id: { type: 'number', description: 'The TMDB movie ID (e.g. 27205 for Inception)' }
            },
            required: ['movie_id']
        }
    },
    {
        name: 'get_movie_recommendations',
        description: 'Get list of recommended movies based on a specific movie ID.',
        inputSchema: {
            type: 'object',
            properties: {
                movie_id: { type: 'number', description: 'The TMDB movie ID' },
                page: { type: 'number', description: 'The results page to retrieve (optional)' }
            },
            required: ['movie_id']
        }
    },
    {
        name: 'get_trending_movies',
        description: 'Get the daily or weekly trending movies on TMDB.',
        inputSchema: {
            type: 'object',
            properties: {
                time_window: {
                    type: 'string',
                    enum: ['day', 'week'],
                    description: 'Time window for trending list (optional, default: day)'
                }
            }
        }
    },
    {
        name: 'get_list_details',
        description: 'Retrieve details of a curated movie list on TMDB by its list ID.',
        inputSchema: {
            type: 'object',
            properties: {
                list_id: {
                    type: 'string',
                    description: 'The TMDB list ID (can be numeric or alphanumeric)'
                }
            },
            required: ['list_id']
        }
    }
];
function textResult(data) {
    return {
        content: [{ type: 'text', text: JSON.stringify(data, null, 2) }]
    };
}
export async function executeTool(name, args = {}, fetcher = fetchFromTMDB) {
    try {
        if (name === 'search_movies') {
            const query = String(args.query);
            const page = args.page ? Number(args.page) : 1;
            return textResult(await fetcher('/search/movie', { query, page }));
        }
        if (name === 'get_movie_details') {
            return textResult(await fetcher(`/movie/${Number(args.movie_id)}`));
        }
        if (name === 'get_movie_recommendations') {
            const movieId = Number(args.movie_id);
            const page = args.page ? Number(args.page) : 1;
            return textResult(await fetcher(`/movie/${movieId}/recommendations`, { page }));
        }
        if (name === 'get_trending_movies') {
            const timeWindow = args.time_window === 'week' ? 'week' : 'day';
            return textResult(await fetcher(`/trending/movie/${timeWindow}`));
        }
        if (name === 'get_list_details') {
            return textResult(await fetcher(`/list/${String(args.list_id)}`));
        }
        throw new Error(`Tool not found: ${name}`);
    }
    catch (error) {
        return {
            isError: true,
            content: [
                {
                    type: 'text',
                    text: error instanceof Error ? error.message : String(error)
                }
            ]
        };
    }
}
export function createTmdbServer(fetcher = fetchFromTMDB) {
    const server = new Server({
        name: 'tmdb-mcp-server',
        version: '1.0.0'
    }, {
        capabilities: {
            tools: {}
        }
    });
    server.setRequestHandler(ListToolsRequestSchema, async () => ({ tools }));
    server.setRequestHandler(CallToolRequestSchema, async (request) => {
        const args = (request.params.arguments || {});
        return executeTool(request.params.name, args, fetcher);
    });
    return server;
}
