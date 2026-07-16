import express from 'express';
import { Server } from '@modelcontextprotocol/sdk/server/index.js';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { CallToolRequestSchema, ListToolsRequestSchema } from '@modelcontextprotocol/sdk/types.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';

const app = express();
app.use(express.json());

// Load TMDB API Key from environment or fallback to user's developer key
const TMDB_API_KEY = process.env.TMDB_API_KEY || '25bc00107840f44965441428e8644833';
const BASE_URL = 'https://api.themoviedb.org/3';

// Map to track active client sessions
const transports = new Map<string, SSEServerTransport>();

// Surface async failures instead of letting them disappear silently.
process.on("unhandledRejection", (reason) => {
  console.error("Unhandled promise rejection:", reason);
});

process.on("uncaughtException", (err) => {
  console.error("Uncaught exception:", err);
  process.exit(1);
});

// Initialize the MCP Server
const server = new Server({
  name: "tmdb-mcp-server",
  version: "1.0.0"
}, {
  capabilities: {
    tools: {}
  }
});

// Helper function to fetch from TMDB API
async function fetchFromTMDB(endpoint: string, params: Record<string, string | number> = {}) {
  const url = new URL(`${BASE_URL}${endpoint}`);
  url.searchParams.append('api_key', TMDB_API_KEY);
  for (const [key, val] of Object.entries(params)) {
    if (val !== undefined && val !== null) {
      url.searchParams.append(key, String(val));
    }
  }

  let res: Response;
  try {
    res = await fetch(url.toString(), {
      headers: {
        'Accept': 'application/json'
      }
    });
  } catch (err) {
    // Network-level failures (DNS, connection refused, timeouts) never reach
    // TMDB, so surface them explicitly rather than letting a bare TypeError
    // bubble up with no context.
    throw new Error(
      `TMDB API request to ${endpoint} failed: ${(err as Error).message || String(err)}`,
      { cause: err }
    );
  }

  const rawBody = await res.text();

  if (!res.ok) {
    // TMDB error responses carry a JSON `status_message`; prefer it when present.
    let message = rawBody || res.statusText;
    try {
      const parsed = JSON.parse(rawBody);
      if (parsed && typeof parsed.status_message === 'string') {
        message = parsed.status_message;
      }
    } catch {
      // Body was not JSON; fall back to the raw text captured above.
    }
    throw new Error(`TMDB API HTTP error ${res.status} for ${endpoint}: ${message}`);
  }

  try {
    return JSON.parse(rawBody);
  } catch (err) {
    throw new Error(
      `TMDB API returned invalid JSON for ${endpoint}: ${(err as Error).message || String(err)}`,
      { cause: err }
    );
  }
}

// 1. Declare tools capability
server.setRequestHandler(ListToolsRequestSchema, async () => {
  return {
    tools: [
      {
        name: "search_movies",
        description: "Search for movies on The Movie Database (TMDB) by title/query.",
        inputSchema: {
          type: "object",
          properties: {
            query: { type: "string", description: "Title or search keyword (e.g. 'Inception')" },
            page: { type: "number", description: "The results page to retrieve (optional, default 1)" }
          },
          required: ["query"]
        }
      },
      {
        name: "get_movie_details",
        description: "Get detailed information about a specific movie on TMDB by its movie ID.",
        inputSchema: {
          type: "object",
          properties: {
            movie_id: { type: "number", description: "The TMDB movie ID (e.g. 27205 for Inception)" }
          },
          required: ["movie_id"]
        }
      },
      {
        name: "get_movie_recommendations",
        description: "Get list of recommended movies based on a specific movie ID.",
        inputSchema: {
          type: "object",
          properties: {
            movie_id: { type: "number", description: "The TMDB movie ID" },
            page: { type: "number", description: "The results page to retrieve (optional)" }
          },
          required: ["movie_id"]
        }
      },
      {
        name: "get_trending_movies",
        description: "Get the daily or weekly trending movies on TMDB.",
        inputSchema: {
          type: "object",
          properties: {
            time_window: { type: "string", enum: ["day", "week"], description: "Time window for trending list (optional, default: day)" }
          }
        }
      },
      {
        name: "get_list_details",
        description: "Retrieve details of a curated movie list on TMDB by its list ID.",
        inputSchema: {
          type: "object",
          properties: {
            list_id: { type: "string", description: "The TMDB list ID (can be numeric or alphanumeric)" }
          },
          required: ["list_id"]
        }
      }
    ]
  };
});

// 2. Implement tool execution handlers
server.setRequestHandler(CallToolRequestSchema, async (request) => {
  const args = (request.params.arguments || {}) as any;
  const { name } = request.params;
  console.error(`Executing tool: ${name} with args:`, args);

  try {
    if (name === "search_movies") {
      const query = String(args.query);
      const page = args.page ? Number(args.page) : 1;
      const data = await fetchFromTMDB('/search/movie', { query, page });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }

    if (name === "get_movie_details") {
      const movieId = Number(args.movie_id);
      const data = await fetchFromTMDB(`/movie/${movieId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }

    if (name === "get_movie_recommendations") {
      const movieId = Number(args.movie_id);
      const page = args.page ? Number(args.page) : 1;
      const data = await fetchFromTMDB(`/movie/${movieId}/recommendations`, { page });
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }

    if (name === "get_trending_movies") {
      const timeWindow = args.time_window === "week" ? "week" : "day";
      console.error(`Fetching trending movies for ${timeWindow}`);
      const data = await fetchFromTMDB(`/trending/movie/${timeWindow}`);
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }

    if (name === "get_list_details") {
      const listId = String(args.list_id);
      const data = await fetchFromTMDB(`/list/${listId}`);
      return {
        content: [{ type: "text", text: JSON.stringify(data, null, 2) }]
      };
    }

    throw new Error(`Tool not found: ${name}`);
  } catch (err) {
    console.error(`Error in tool execution (${name}):`, err);
    return {
      isError: true,
      content: [{ type: "text", text: String((err as Error).message || err) }]
    };
  }
});

const useSSE = process.argv.includes('--sse') || process.env.TRANSPORT === 'sse';

if (useSSE) {
  // SSE endpoint to accept new connections
  app.get("/sse", async (req, res) => {
    console.error("New client connection request on /sse");
    const transport = new SSEServerTransport("/messages", res);

    const sessionId = transport.sessionId;
    transports.set(sessionId, transport);
    console.error(`Session created: ${sessionId}. Total sessions: ${transports.size}`);

    res.on("close", () => {
      transports.delete(sessionId);
      console.error(`Session closed: ${sessionId}. Total sessions: ${transports.size}`);
    });

    try {
      await server.connect(transport);
    } catch (err) {
      // Without this the rejection is swallowed, leaving a dangling session
      // entry and a client that hangs waiting on a connection that never opened.
      console.error(`Failed to establish SSE session ${sessionId}:`, err);
      transports.delete(sessionId);
      if (!res.headersSent) {
        res.status(500).send("Failed to establish SSE connection");
      } else {
        res.end();
      }
    }
  });

  // Endpoint to receive client messages for a session
  app.post("/messages", async (req, res) => {
    const sessionId = req.query.sessionId as string;
    console.error(`Incoming message for session: ${sessionId}`);
    const transport = transports.get(sessionId);

    if (!transport) {
      res.status(404).send("Session not found");
      return;
    }

    try {
      await transport.handlePostMessage(req, res);
    } catch (err) {
      // Express 4 does not catch rejected async handlers, so an unhandled error
      // here would leave the client waiting forever with no response.
      console.error(`Failed to handle message for session ${sessionId}:`, err);
      if (!res.headersSent) {
        res.status(500).send("Failed to handle message");
      }
    }
  });

  const PORT = Number(process.env.PORT || 3015);
  const httpServer = app.listen(PORT, '0.0.0.0', () => {
    console.error(`TMDB MCP SSE Server running on http://localhost:${PORT}`);
    console.error(`SSE connection endpoint: http://localhost:${PORT}/sse`);
    console.error(`Messages receiver: http://localhost:${PORT}/messages`);
  });

  httpServer.on("error", (err) => {
    // e.g. EADDRINUSE would otherwise crash silently without explanation.
    console.error(`Failed to start SSE server on port ${PORT}:`, err);
    process.exit(1);
  });
} else {
  // Connect using StdioServerTransport directly to stdin/stdout
  const transport = new StdioServerTransport();
  try {
    await server.connect(transport);
    console.error("TMDB MCP Stdio Server running");
  } catch (err) {
    console.error("Failed to start TMDB MCP Stdio Server:", err);
    process.exit(1);
  }
}
