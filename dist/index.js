import { timingSafeEqual } from 'node:crypto';
import express from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
const app = express();
app.disable('x-powered-by');
const jsonBodyParser = express.json({ limit: '32kb' });
const BASE_URL = 'https://api.themoviedb.org/3';
const MAX_PAGE = 500;
const MAX_QUERY_LENGTH = 200;
const MAX_LIST_ID_LENGTH = 64;
const useSSE = process.argv.includes('--sse') || process.env.TRANSPORT === 'sse';
function requireEnvironmentVariable(name) {
    const value = process.env[name]?.trim();
    if (!value) {
        throw new Error(`${name} is required`);
    }
    return value;
}
const TMDB_API_KEY = requireEnvironmentVariable('TMDB_API_KEY');
const MCP_AUTH_TOKEN = useSSE ? requireEnvironmentVariable('MCP_AUTH_TOKEN') : undefined;
if (MCP_AUTH_TOKEN && Buffer.byteLength(MCP_AUTH_TOKEN, 'utf8') < 32) {
    throw new Error('MCP_AUTH_TOKEN must be at least 32 bytes');
}
const transports = new Map();
const server = new Server({
    name: "tmdb-mcp-server",
    version: "1.0.0"
}, {
    capabilities: {
        tools: {}
    }
});
async function fetchFromTMDB(endpoint, params = {}) {
    const url = new URL(`${BASE_URL}${endpoint}`);
    url.searchParams.append('api_key', TMDB_API_KEY);
    for (const [key, val] of Object.entries(params)) {
        if (val !== undefined && val !== null) {
            url.searchParams.append(key, String(val));
        }
    }
    const res = await fetch(url.toString(), {
        headers: {
            'Accept': 'application/json'
        },
        signal: AbortSignal.timeout(10_000)
    });
    if (!res.ok) {
        throw new Error(`TMDB API request failed with status ${res.status}`);
    }
    return res.json();
}
class ToolInputError extends Error {
}
function getToolArguments(value) {
    if (value === undefined) {
        return {};
    }
    if (typeof value !== 'object' || value === null || Array.isArray(value)) {
        throw new ToolInputError('Tool arguments must be an object');
    }
    return value;
}
function getRequiredString(args, key, maxLength, pattern) {
    const value = args[key];
    if (typeof value !== 'string') {
        throw new ToolInputError(`${key} must be a string`);
    }
    const normalized = value.trim();
    if (!normalized || normalized.length > maxLength || (pattern && !pattern.test(normalized))) {
        throw new ToolInputError(`${key} is invalid`);
    }
    return normalized;
}
function getPositiveInteger(args, key, defaultValue, maximum = Number.MAX_SAFE_INTEGER) {
    const value = args[key];
    if (value === undefined && defaultValue !== undefined) {
        return defaultValue;
    }
    if (typeof value !== 'number' || !Number.isSafeInteger(value) || value < 1 || value > maximum) {
        throw new ToolInputError(`${key} must be a positive integer`);
    }
    return value;
}
function authenticateRequest(req, res, next) {
    const authorization = req.header('authorization');
    if (!authorization?.startsWith('Bearer ') || !MCP_AUTH_TOKEN) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    const suppliedToken = Buffer.from(authorization.slice('Bearer '.length), 'utf8');
    const expectedToken = Buffer.from(MCP_AUTH_TOKEN, 'utf8');
    if (suppliedToken.length !== expectedToken.length || !timingSafeEqual(suppliedToken, expectedToken)) {
        res.status(401).json({ error: 'Unauthorized' });
        return;
    }
    next();
}
server.setRequestHandler(ListToolsRequestSchema, async () => {
    return {
        tools: [
            {
                name: "search_movies",
                description: "Search for movies on The Movie Database (TMDB) by title/query.",
                inputSchema: {
                    type: "object",
                    properties: {
                        query: {
                            type: "string",
                            minLength: 1,
                            maxLength: MAX_QUERY_LENGTH,
                            description: "Title or search keyword (e.g. 'Inception')"
                        },
                        page: {
                            type: "integer",
                            minimum: 1,
                            maximum: MAX_PAGE,
                            description: "The results page to retrieve (optional, default 1)"
                        }
                    },
                    required: ["query"],
                    additionalProperties: false
                }
            },
            {
                name: "get_movie_details",
                description: "Get detailed information about a specific movie on TMDB by its movie ID.",
                inputSchema: {
                    type: "object",
                    properties: {
                        movie_id: {
                            type: "integer",
                            minimum: 1,
                            description: "The TMDB movie ID (e.g. 27205 for Inception)"
                        }
                    },
                    required: ["movie_id"],
                    additionalProperties: false
                }
            },
            {
                name: "get_movie_recommendations",
                description: "Get list of recommended movies based on a specific movie ID.",
                inputSchema: {
                    type: "object",
                    properties: {
                        movie_id: { type: "integer", minimum: 1, description: "The TMDB movie ID" },
                        page: {
                            type: "integer",
                            minimum: 1,
                            maximum: MAX_PAGE,
                            description: "The results page to retrieve (optional)"
                        }
                    },
                    required: ["movie_id"],
                    additionalProperties: false
                }
            },
            {
                name: "get_trending_movies",
                description: "Get the daily or weekly trending movies on TMDB.",
                inputSchema: {
                    type: "object",
                    properties: {
                        time_window: { type: "string", enum: ["day", "week"], description: "Time window for trending list (optional, default: day)" }
                    },
                    additionalProperties: false
                }
            },
            {
                name: "get_list_details",
                description: "Retrieve details of a curated movie list on TMDB by its list ID.",
                inputSchema: {
                    type: "object",
                    properties: {
                        list_id: {
                            type: "string",
                            minLength: 1,
                            maxLength: MAX_LIST_ID_LENGTH,
                            pattern: "^[A-Za-z0-9_-]+$",
                            description: "The TMDB list ID (can be numeric or alphanumeric)"
                        }
                    },
                    required: ["list_id"],
                    additionalProperties: false
                }
            }
        ]
    };
});
server.setRequestHandler(CallToolRequestSchema, async (request) => {
    const { name } = request.params;
    try {
        const args = getToolArguments(request.params.arguments);
        if (name === "search_movies") {
            const query = getRequiredString(args, 'query', MAX_QUERY_LENGTH);
            const page = getPositiveInteger(args, 'page', 1, MAX_PAGE);
            const data = await fetchFromTMDB('/search/movie', { query, page });
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
            };
        }
        if (name === "get_movie_details") {
            const movieId = getPositiveInteger(args, 'movie_id');
            const data = await fetchFromTMDB(`/movie/${movieId}`);
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
            };
        }
        if (name === "get_movie_recommendations") {
            const movieId = getPositiveInteger(args, 'movie_id');
            const page = getPositiveInteger(args, 'page', 1, MAX_PAGE);
            const data = await fetchFromTMDB(`/movie/${movieId}/recommendations`, { page });
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
            };
        }
        if (name === "get_trending_movies") {
            const timeWindow = args.time_window ?? "day";
            if (timeWindow !== "day" && timeWindow !== "week") {
                throw new ToolInputError('time_window must be day or week');
            }
            const data = await fetchFromTMDB(`/trending/movie/${timeWindow}`);
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
            };
        }
        if (name === "get_list_details") {
            const listId = getRequiredString(args, 'list_id', MAX_LIST_ID_LENGTH, /^[A-Za-z0-9_-]+$/);
            const data = await fetchFromTMDB(`/list/${encodeURIComponent(listId)}`);
            return {
                content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
            };
        }
        throw new ToolInputError('Tool not found');
    }
    catch (err) {
        const message = err instanceof Error ? err.message : 'Tool execution failed';
        console.error(`Tool execution failed (${name}): ${message}`);
        return {
            isError: true,
            content: [{ type: "text", text: message }]
        };
    }
});
if (useSSE) {
    app.get("/sse", authenticateRequest, async (_req, res) => {
        const transport = new SSEServerTransport("/messages", res);
        const sessionId = transport.sessionId;
        transports.set(sessionId, transport);
        res.on("close", () => {
            transports.delete(sessionId);
        });
        await server.connect(transport);
    });
    app.post("/messages", authenticateRequest, jsonBodyParser, async (req, res) => {
        const sessionId = req.query.sessionId;
        if (typeof sessionId !== 'string' || !/^[A-Za-z0-9_-]{1,128}$/.test(sessionId)) {
            res.status(400).json({ error: 'Invalid session ID' });
            return;
        }
        const transport = transports.get(sessionId);
        if (transport) {
            await transport.handlePostMessage(req, res);
        }
        else {
            res.status(404).send("Session not found");
        }
    });
    const PORT = Number(process.env.PORT || 3015);
    if (!Number.isInteger(PORT) || PORT < 1 || PORT > 65_535) {
        throw new Error('PORT must be an integer between 1 and 65535');
    }
    const HOST = process.env.HOST?.trim() || '127.0.0.1';
    app.listen(PORT, HOST, () => {
        console.log(`TMDB MCP SSE Server listening on ${HOST}:${PORT}`);
    });
}
else {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error("TMDB MCP Stdio Server running");
}
