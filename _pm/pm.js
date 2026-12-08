import express from "express";
import fs from "fs/promises";
import path from "path";
import { fileURLToPath } from "url";


const router = express.Router();

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);
const projectRoot = path.resolve(__dirname, "..");
const publicDir = path.join(__dirname, "pages");
const projectPublicDir = path.join(projectRoot, "public");
const projectStyleDir = path.join(projectPublicDir, "style");

const projectFile = path.join(__dirname, "json-storage/project.json");
const colorsFile = path.join(__dirname, "json-storage/colors.json");
const fontsFile = path.join(__dirname, "json-storage/fonts.json");

const defaultColors = { dirty: false, colors: [] };
const defaultFonts = { dirty: false, fonts: [] };
const allowedTypographyTargets = new Set([
    "h1", "h2", "h3", "h4", "h5", "h6",
    "p", "a", "button", "label", "li", "input", "textarea"
]);

router.use(express.json({ limit: "1mb" }));

router.get("/api/project", async (_req, res) => {
    try {
        const data = await fs.readFile(projectFile, "utf8");
        res.type("application/json").send(data);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lese prosjektet." });
    }
});

router.put("/api/project", async (req, res) => {
    try {
        const project = req.body;

        if (!project || !Array.isArray(project.tickets)) {
            return res.status(400).json({ error: "Ugyldig prosjektdata." });
        }

        await writeJsonAtomic(projectFile, project);
        res.json({ saved: true });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lagre prosjektet." });
    }
});

router.get("/api/colors", async (_req, res) => {
    try {
        const data = await readJsonOrCreate(colorsFile, defaultColors);
        res.json(data);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lese fargepaletten." });
    }
});

router.put("/api/colors", async (req, res) => {
    try {
        const config = normalizeColorsConfig(req.body);
        if (!config) return res.status(400).json({ error: "Ugyldige fargedata." });
        await writeJsonAtomic(colorsFile, config);
        res.json({ saved: true });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lagre fargepaletten." });
    }
});

router.post("/api/colors/sync", async (_req, res) => {
    try {
        const stored = normalizeColorsConfig(await readJsonOrCreate(colorsFile, defaultColors));
        if (!stored) return res.status(400).json({ error: "Ugyldige fargedata." });

        const activeColors = stored.colors.filter(color => !color.pendingDelete);
        validateColors(activeColors);

        await fs.mkdir(projectStyleDir, { recursive: true });
        const css = buildColorsCss(activeColors);
        await writeTextAtomic(path.join(projectStyleDir, "colors.css"), css);

        await ensureDesignStylesheetsExist();
        const htmlResult = await updateProjectHtml("design-styles", [
            '<link rel="stylesheet" href="/style/colors.css">',
            '<link rel="stylesheet" href="/style/typography.css">'
        ]);
        await updateProjectHtml("colors", []);

        const committed = {
            ...stored,
            dirty: false,
            colors: activeColors.map(color => ({ ...color, pendingDelete: false }))
        };
        await writeJsonAtomic(colorsFile, committed);

        res.json({
            synced: true,
            config: committed,
            htmlFiles: htmlResult.total,
            skippedHtml: htmlResult.skipped
        });
    } catch (error) {
        console.error(error);
        res.status(error.statusCode || 500).json({ error: error.message || "Kunne ikke oppdatere fargene i prosjektet." });
    }
});

router.get("/api/fonts", async (_req, res) => {
    try {
        const data = await readJsonOrCreate(fontsFile, defaultFonts);
        res.json(data);
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lese typografien." });
    }
});

router.put("/api/fonts", async (req, res) => {
    try {
        const config = normalizeFontsConfig(req.body);
        if (!config) return res.status(400).json({ error: "Ugyldige typografidata." });
        await writeJsonAtomic(fontsFile, config);
        res.json({ saved: true });
    } catch (error) {
        console.error(error);
        res.status(500).json({ error: "Kunne ikke lagre typografien." });
    }
});

router.post("/api/fonts/sync", async (_req, res) => {
    try {
        const stored = normalizeFontsConfig(await readJsonOrCreate(fontsFile, defaultFonts));
        if (!stored) return res.status(400).json({ error: "Ugyldige typografidata." });

        const activeFonts = stored.fonts.filter(font => !font.pendingDelete);
        validateFonts(activeFonts);

        await fs.mkdir(projectStyleDir, { recursive: true });
        const css = buildTypographyCss(activeFonts);
        await writeTextAtomic(path.join(projectStyleDir, "typography.css"), css);

        const uniqueHrefs = [...new Set(activeFonts.map(font => font.href).filter(Boolean))];
        const headLines = activeFonts.length > 0
            ? [
                '<link rel="preconnect" href="https://fonts.googleapis.com">',
                '<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>',
                ...uniqueHrefs.map(href => `<link href="${escapeHtmlAttribute(href)}" rel="stylesheet">`)
            ]
            : [];

        await ensureDesignStylesheetsExist();
        const htmlResult = await updateProjectHtml("design-styles", [
            '<link rel="stylesheet" href="/style/colors.css">',
            '<link rel="stylesheet" href="/style/typography.css">'
        ]);
        await updateProjectHtml("typography", headLines);
        await updateProjectHtml("colors", []);

        const committed = {
            ...stored,
            dirty: false,
            fonts: activeFonts.map(font => ({ ...font, pendingDelete: false }))
        };
        await writeJsonAtomic(fontsFile, committed);

        res.json({
            synced: true,
            config: committed,
            htmlFiles: htmlResult.total,
            skippedHtml: htmlResult.skipped
        });
    } catch (error) {
        console.error(error);
        res.status(error.statusCode || 500).json({ error: error.message || "Kunne ikke oppdatere typografien i prosjektet." });
    }
});

router.use(express.static(publicDir));
router.use("/style", express.static(path.join(process.cwd(), "_pm/style")));
router.use("/script", express.static(path.join(process.cwd(), "_pm/script")));

router.get("/", (_req, res) => {
    res.sendFile(path.join(publicDir, "index.html"));
});

async function readJsonOrCreate(filePath, fallback) {
    try {
        const raw = await fs.readFile(filePath, "utf8");
        return JSON.parse(raw);
    } catch (error) {
        if (error.code !== "ENOENT") throw error;
        const copy = JSON.parse(JSON.stringify(fallback));
        await writeJsonAtomic(filePath, copy);
        return copy;
    }
}

async function writeJsonAtomic(filePath, value) {
    const tempFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    const contents = `${JSON.stringify(value, null, 2)}\n`;
    await fs.writeFile(tempFile, contents, "utf8");
    await fs.rename(tempFile, filePath);
}

async function writeTextAtomic(filePath, contents) {
    const tempFile = `${filePath}.${process.pid}.${Date.now()}.tmp`;
    await fs.writeFile(tempFile, contents, "utf8");
    await fs.rename(tempFile, filePath);
}

function normalizeColorsConfig(value) {
    if (!value || !Array.isArray(value.colors)) return null;
    return {
        dirty: Boolean(value.dirty),
        colors: value.colors.map(color => ({
            id: String(color.id || ""),
            name: String(color.name || ""),
            variable: String(color.variable || ""),
            hex: String(color.hex || ""),
            pendingDelete: Boolean(color.pendingDelete)
        }))
    };
}

function normalizeFontsConfig(value) {
    if (!value || !Array.isArray(value.fonts)) return null;
    return {
        dirty: Boolean(value.dirty),
        fonts: value.fonts.map(font => ({
            id: String(font.id || ""),
            target: String(font.target || ""),
            linkHtml: String(font.linkHtml || ""),
            href: String(font.href || ""),
            cssSnippet: String(font.cssSnippet || ""),
            fontFamily: String(font.fontFamily || ""),
            opticalSizing: String(font.opticalSizing || ""),
            weight: Number(font.weight || 400),
            fontSize: String(font.fontSize || defaultFontSize(String(font.target || "p"))),
            style: String(font.style || "normal"),
            variationSettings: String(font.variationSettings || ""),
            pendingDelete: Boolean(font.pendingDelete)
        }))
    };
}

function validateColors(colors) {
    const variables = new Set();
    for (const color of colors) {
        if (!color.name.trim()) throw badRequest("Alle farger må ha et navn.");
        if (!/^--[a-zA-Z0-9_-]+$/.test(color.variable)) {
            throw badRequest(`Ugyldig CSS-variabel for «${color.name}». Bruk for eksempel --primaer.`);
        }
        if (!/^#[0-9a-fA-F]{6}$/.test(color.hex)) {
            throw badRequest(`Ugyldig HEX-kode for «${color.name}». Bruk formatet #RRGGBB.`);
        }
        if (variables.has(color.variable)) throw badRequest(`CSS-variabelen ${color.variable} brukes mer enn én gang.`);
        variables.add(color.variable);
    }
}

function validateFonts(fonts) {
    const targets = new Set();
    for (const font of fonts) {
        if (!allowedTypographyTargets.has(font.target)) throw badRequest(`Ugyldig HTML-element: ${font.target}.`);
        if (targets.has(font.target)) throw badRequest(`Det finnes mer enn én typografiregel for ${font.target}.`);
        targets.add(font.target);

        let url;
        try {
            url = new URL(font.href);
        } catch {
            throw badRequest(`Google Fonts-lenken for ${font.target} er ugyldig.`);
        }
        if (url.protocol !== "https:" || url.hostname !== "fonts.googleapis.com" || !url.pathname.startsWith("/css")) {
            throw badRequest(`Fonten for ${font.target} må bruke en stylesheet-lenke fra fonts.googleapis.com.`);
        }
        if (!font.fontFamily.trim()) throw badRequest(`Mangler font-family for ${font.target}.`);
        if (!Number.isFinite(font.weight) || font.weight < 1 || font.weight > 1000) {
            throw badRequest(`Ugyldig font-weight for ${font.target}.`);
        }
        if (!isValidCssSize(font.fontSize)) throw badRequest(`Ugyldig font-size for ${font.target}. Bruk for eksempel 2rem eller 32px.`);
        if (!new Set(["normal", "italic"]).has(font.style)) throw badRequest(`Ugyldig font-style for ${font.target}.`);
    }
}

function buildColorsCss(colors) {
    const lines = [
        "/* Generert av PM > Farger. Endre paletten i PM og bruk «Oppdater prosjekt». */",
        ":root {"
    ];
    for (const color of colors) lines.push(`    ${color.variable}: ${color.hex.toUpperCase()};`);
    lines.push("}", "");
    return lines.join("\n");
}

function buildTypographyCss(fonts) {
    const lines = ["/* Generert av PM > Typografi. Endre typografien i PM og bruk «Oppdater prosjekt». */"];

    for (const font of fonts) {
        lines.push("", `${font.target} {`);
        lines.push(`    font-family: ${sanitizeCssValue(font.fontFamily)};`);
        if (font.opticalSizing) lines.push(`    font-optical-sizing: ${sanitizeCssValue(font.opticalSizing)};`);
        lines.push(`    font-size: ${sanitizeCssValue(font.fontSize)};`);
        lines.push(`    font-weight: ${Math.round(font.weight)};`);
        lines.push(`    font-style: ${font.style};`);
        if (font.variationSettings) lines.push(`    font-variation-settings: ${sanitizeCssValue(font.variationSettings)};`);
        lines.push("}");
    }

    lines.push("");
    return lines.join("\n");
}

function defaultFontSize(target) {
    const sizes = {
        h1: "2.5rem",
        h2: "2rem",
        h3: "1.75rem",
        h4: "1.5rem",
        h5: "1.25rem",
        h6: "1rem"
    };
    return sizes[target] || "1rem";
}

function isValidCssSize(value) {
    return /^(?:0|(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|ex))$/i.test(String(value || "").trim());
}

async function ensureDesignStylesheetsExist() {
    await fs.mkdir(projectStyleDir, { recursive: true });
    const files = [
        [path.join(projectStyleDir, "colors.css"), "/* Generert av PM > Farger. */\n:root {\n}\n"],
        [path.join(projectStyleDir, "typography.css"), "/* Generert av PM > Typografi. */\n"]
    ];

    for (const [filePath, fallback] of files) {
        try {
            await fs.access(filePath);
        } catch {
            await writeTextAtomic(filePath, fallback);
        }
    }
}

function sanitizeCssValue(value) {
    return String(value).replace(/[{};]/g, "").trim();
}

async function updateProjectHtml(blockName, lines) {
    const files = await findHtmlFiles(projectPublicDir);
    let updated = 0;
    const skipped = [];

    for (const file of files) {
        const before = await fs.readFile(file, "utf8");
        const result = replaceHeadManagedBlock(before, blockName, lines);
        if (result.skipped) {
            skipped.push(path.relative(projectRoot, file));
            continue;
        }
        if (result.html !== before) {
            await writeTextAtomic(file, result.html);
            updated++;
        }
    }

    return { updated, skipped, total: files.length };
}

async function findHtmlFiles(rootDir) {
    const result = [];
    let entries;
    try {
        entries = await fs.readdir(rootDir, { withFileTypes: true });
    } catch (error) {
        if (error.code === "ENOENT") return result;
        throw error;
    }

    for (const entry of entries) {
        const fullPath = path.join(rootDir, entry.name);
        if (entry.isDirectory()) result.push(...await findHtmlFiles(fullPath));
        else if (entry.isFile() && entry.name.toLowerCase().endsWith(".html")) result.push(fullPath);
    }
    return result;
}

function replaceHeadManagedBlock(html, blockName, lines) {
    const start = `<!-- pm-${blockName}:start -->`;
    const end = `<!-- pm-${blockName}:end -->`;
    const escapedStart = escapeRegExp(start);
    const escapedEnd = escapeRegExp(end);
    const existing = new RegExp(`\\s*${escapedStart}[\\s\\S]*?${escapedEnd}\\s*`, "i");
    const block = lines.length > 0
        ? `${start}\n${lines.map(line => `    ${line}`).join("\n")}\n    ${end}`
        : "";

    if (existing.test(html)) {
        return { html: html.replace(existing, block ? `\n    ${block}\n` : "\n"), skipped: false };
    }

    if (!block) return { html, skipped: false };
    if (!/<\/head\s*>/i.test(html)) return { html, skipped: true };

    return {
        html: html.replace(/<\/head\s*>/i, `    ${block}\n</head>`),
        skipped: false
    };
}

function escapeRegExp(value) {
    return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

function escapeHtmlAttribute(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll('"', "&quot;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;");
}

function badRequest(message) {
    const error = new Error(message);
    error.statusCode = 400;
    return error;
}

export default router;
