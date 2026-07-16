import express from 'express';
import { SSEServerTransport } from '@modelcontextprotocol/sdk/server/sse.js';
import { StdioServerTransport } from '@modelcontextprotocol/sdk/server/stdio.js';
import { createTmdbServer } from './server.js';
const app = express();
app.use(express.json());
const transports = new Map();
const server = createTmdbServer();
const useSSE = process.argv.includes('--sse') || process.env.TRANSPORT === 'sse';
if (useSSE) {
    app.get('/sse', async (req, res) => {
        console.log('New client connection request on /sse');
        const transport = new SSEServerTransport('/messages', res);
        const sessionId = transport.sessionId;
        transports.set(sessionId, transport);
        console.log(`Session created: ${sessionId}. Total sessions: ${transports.size}`);
        res.on('close', () => {
            transports.delete(sessionId);
            console.log(`Session closed: ${sessionId}. Total sessions: ${transports.size}`);
        });
        await server.connect(transport);
    });
    app.post('/messages', async (req, res) => {
        const sessionId = req.query.sessionId;
        console.log(`Incoming message for session: ${sessionId}`);
        const transport = transports.get(sessionId);
        if (transport) {
            await transport.handlePostMessage(req, res);
        }
        else {
            res.status(404).send('Session not found');
        }
    });
    const PORT = Number(process.env.PORT || 3015);
    app.listen(PORT, '0.0.0.0', () => {
        console.log(`TMDB MCP SSE Server running on http://localhost:${PORT}`);
        console.log(`SSE connection endpoint: http://localhost:${PORT}/sse`);
        console.log(`Messages receiver: http://localhost:${PORT}/messages`);
    });
}
else {
    const transport = new StdioServerTransport();
    await server.connect(transport);
    console.error('TMDB MCP Stdio Server running');
}
