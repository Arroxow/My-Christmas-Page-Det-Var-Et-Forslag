import { WebSocketServer } from 'ws';
import fs from "fs";
import path from "path";

// Opprett WebSocket-server
export function websocket(server) {
    const wss = new WebSocketServer({ server });
    wss.on('connection', (ws) => {
        console.log('WebSocket connection established');
    });
    // Send live-reload-melding til alle klienter
    const broadcastReload = () => {
        wss.clients.forEach((client) => {
            if (client.readyState === 1) { // WebSocket er åpen
                client.send('reload');
            }
        });
    };
    // Overvåk filendringer i `public`-mappen
    fs.watch(path.join(process.cwd(), "public"), { recursive: true }, (eventType, filename) => {
        console.log(`File changed: ${filename}`);
        broadcastReload();
    });
    return wss
}