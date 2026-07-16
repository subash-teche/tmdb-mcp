# TMDB MCP Server

An MCP server that exposes TMDB movie search, detail, recommendation, trending, and list tools over stdio or authenticated SSE.

## Setup

```bash
npm install
npm run build
```

Set `TMDB_API_KEY` to a TMDB v3 API key before starting the server.

### Stdio

```bash
TMDB_API_KEY=... npm start
```

### SSE

SSE transport requires a bearer token and binds to loopback by default:

```bash
MCP_AUTH_TOKEN="$(openssl rand -hex 32)"
TMDB_API_KEY=... MCP_AUTH_TOKEN="$MCP_AUTH_TOKEN" TRANSPORT=sse npm start
```

Clients must send `Authorization: Bearer <MCP_AUTH_TOKEN>` to both `/sse` and `/messages`. The token must be at least 32 bytes. Set `HOST=0.0.0.0` only when remote access is required and the service is protected by TLS.
