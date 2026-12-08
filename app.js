import express from "express";
import path from "path";
import pmRouter from "./_pm/pm.js"; // Use in dev, not in prod!
import { websocket } from "./_pm/script/websocket.js";
import router from "./routes.js";

// express initialiseres og portnummeret settes
const app = express();
const PORT = 3000;

// Utvidelser og mapper serves her (app.use)
app.use("/style", express.static(path.join(process.cwd(), "public/style")));
app.use("/script", express.static(path.join(process.cwd(), "public/script")));
app.use("/img", express.static(path.join(process.cwd(), "public/img")));
app.use("/pm", pmRouter); // Use in dev, not in prod!

app.use(router);

// GLOBAL ERROR-HANDLER
app.use((err, req, res, next) => {
    console.error(err);
    res.status(500).send("Internal server error");
});

// Der server blir kjørt (listen - åpner en port)
const server = app.listen(PORT, () => {
    console.log(`Server kjører på http://localhost:${PORT}`);
});
websocket(server);