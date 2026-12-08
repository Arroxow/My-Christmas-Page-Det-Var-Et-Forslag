import express from "express";
import path from "path";
const router = express.Router();

// Ruter for url til html-dokument (app.get)
router.get("/", (_req, res) => {
    res.sendFile(path.resolve("public/pages/index.html"));
});



export default router;