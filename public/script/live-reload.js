const protocol = window.location.protocol === 'http:' ? "ws" : "wss";
const ws = new WebSocket(`${protocol}://${location.host}`);
ws.onmessage = (event) => {
    if (event.data === 'reload') {
        console.log('File change detected. Reloading...');
        window.location.reload();
    }
};