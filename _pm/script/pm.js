const STATUSES = [
    { id: "backlog", label: "Backlog", color: "#3fb950" },
    { id: "ready", label: "Ready", color: "#2f81f7" },
    { id: "in-progress", label: "In progress", color: "#d29922" },
    { id: "in-review", label: "In review", color: "#a371f7" },
    { id: "done", label: "Done", color: "#f0883e" }
];

const PRIORITIES = ["P0", "P1", "P2", "P3"];
const SIZES = ["XS", "S", "M", "L", "XL"];

const TYPOGRAPHY_TARGETS = [
    ["h1", "h1 – tittel"],
    ["h2", "h2 – Hovedoverskrift"],
    ["h3", "H3 – overskrift"],
    ["h4", "h4 – overskrift"],
    ["h5", "h5 – overskrift"],
    ["h6", "h6 – overskrift"],
    ["p", "p – brødtekst"],
    ["a", "a – lenke"],
    ["button", "button – knapp"],
    ["label", "label – skjematekst"],
    ["li", "li – listepunkt"],
    ["input", "input – tekstfelt"],
    ["textarea", "textarea – tekstområde"]
];
const DEFAULT_FONT_SIZES = {
    h1: "2.82rem",
    h2: "2rem",
    h3: "1.41rem",
    h4: "1rem",
    h5: "0.71rem",
    h6: "0.71rem",
    p: "1rem",
    a: "1rem",
    button: "1rem",
    label: "1rem",
    li: "1rem",
    input: "1rem",
    textarea: "1rem"
};
const DAY_MS = 86_400_000;

let project = null;
let colorsConfig = null;
let fontsConfig = null;
let activeView = "kanban";
let activeTicketId = null;
let saveTimer = null;
let colorsSaveTimer = null;
let fontsSaveTimer = null;
let dragTicketId = null;
let roadmapDrag = null;

const app = document.querySelector("#app");
const projectTitle = document.querySelector("#project-title");
const saveState = document.querySelector("#save-state");
const newTicketButton = document.querySelector("#new-ticket");
const drawer = document.querySelector("#ticket-drawer");
const backdrop = document.querySelector("#drawer-backdrop");

const ticketFields = {
    id: document.querySelector("#drawer-ticket-id"),
    heading: document.querySelector("#drawer-title-heading"),
    title: document.querySelector("#ticket-title"),
    description: document.querySelector("#ticket-description"),
    status: document.querySelector("#ticket-status"),
    priority: document.querySelector("#ticket-priority"),
    size: document.querySelector("#ticket-size"),
    start: document.querySelector("#ticket-start"),
    end: document.querySelector("#ticket-end"),
    criteria: document.querySelector("#criteria-list")
};

init();

async function init() {
    fillSelect(ticketFields.status, STATUSES.map(s => [s.id, s.label]));
    fillSelect(ticketFields.priority, PRIORITIES.map(v => [v, v]));
    fillSelect(ticketFields.size, SIZES.map(v => [v, v]));

    bindGlobalEvents();

    try {
        const [projectResponse, colorsResponse, fontsResponse] = await Promise.all([
            fetch("/pm/api/project"),
            fetch("/pm/api/colors"),
            fetch("/pm/api/fonts")
        ]);
        if (!projectResponse.ok || !colorsResponse.ok || !fontsResponse.ok) {
            throw new Error("Kunne ikke laste PM-data");
        }

        project = await projectResponse.json();
        colorsConfig = await colorsResponse.json();
        fontsConfig = await fontsResponse.json();
        normalizeProject();
        normalizeDesignConfigs();
        projectTitle.value = project.title || "PM Project";
        render();
    } catch (error) {
        console.error(error);
        app.innerHTML = '<div class="empty-state">Kunne ikke laste PM-data.</div>';
        setSaveState("Feil", "error");
    }
}

function normalizeProject() {
    project.tickets ??= [];
    project.nextTicketNumber ??= 1;

    for (const ticket of project.tickets) {
        ticket.status ??= "backlog";
        ticket.priority ??= "P2";
        ticket.size ??= "M";
        ticket.description ??= "";
        ticket.criteria ??= [];
        ticket.startDate ??= "";
        ticket.endDate ??= "";
    }
}

function normalizeDesignConfigs() {
    colorsConfig ??= { dirty: false, colors: [] };
    colorsConfig.dirty = Boolean(colorsConfig.dirty);
    colorsConfig.colors ??= [];
    colorsConfig.colors.forEach(color => {
        color.id ||= newId("color");
        color.name ??= "";
        color.variable ??= "";
        color.hex ??= "#2F81F7";
        color.pendingDelete = Boolean(color.pendingDelete);
    });

    fontsConfig ??= { dirty: false, fonts: [] };
    fontsConfig.dirty = Boolean(fontsConfig.dirty);
    fontsConfig.fonts ??= [];
    fontsConfig.fonts.forEach(font => {
        font.id ||= newId("font");
        font.target ||= "p";
        font.linkHtml ??= "";
        font.href ??= "";
        font.cssSnippet ??= "";
        font.fontFamily ??= "";
        font.opticalSizing ??= "";
        font.weight = Number(font.weight || 400);
        font.fontSize ||= defaultFontSize(font.target);
        font.style ||= "normal";
        font.variationSettings ??= "";
        font.pendingDelete = Boolean(font.pendingDelete);
    });
}

function bindGlobalEvents() {
    document.querySelectorAll(".tab").forEach(button => {
        button.addEventListener("click", () => {
            activeView = button.dataset.view;
            document.querySelectorAll(".tab").forEach(tab => tab.classList.toggle("is-active", tab === button));
            closeDrawer();
            render();
        });
    });

    newTicketButton.addEventListener("click", createTicket);
    document.querySelector("#close-drawer").addEventListener("click", closeDrawer);
    backdrop.addEventListener("click", closeDrawer);
    document.querySelector("#add-criterion").addEventListener("click", addCriterion);
    document.querySelector("#delete-ticket").addEventListener("click", deleteActiveTicket);
    document.querySelector("#export-svg").addEventListener("click", exportActiveTicketSvg);

    projectTitle.addEventListener("input", () => {
        if (!project) return;
        project.title = projectTitle.value;
        scheduleSave();
    });

    ticketFields.title.addEventListener("input", updateActiveTicketFromDrawer);
    ticketFields.description.addEventListener("input", updateActiveTicketFromDrawer);
    ticketFields.status.addEventListener("change", updateActiveTicketFromDrawer);
    ticketFields.priority.addEventListener("change", updateActiveTicketFromDrawer);
    ticketFields.size.addEventListener("change", updateActiveTicketFromDrawer);
    ticketFields.start.addEventListener("change", updateActiveTicketFromDrawer);
    ticketFields.end.addEventListener("change", updateActiveTicketFromDrawer);

    document.addEventListener("keydown", event => {
        if (event.key === "Escape") closeDrawer();
    });

    window.addEventListener("pointermove", handleRoadmapPointerMove);
    window.addEventListener("pointerup", endRoadmapPointerAction);
}

function render() {
    if (!project || !colorsConfig || !fontsConfig) return;

    newTicketButton.hidden = activeView === "colors" || activeView === "typography";

    if (activeView === "kanban") renderKanban();
    if (activeView === "backlog") renderBacklog();
    if (activeView === "roadmap") renderRoadmap();
    if (activeView === "colors") renderColors();
    if (activeView === "typography") renderTypography();
}

function renderKanban() {
    const board = document.createElement("section");
    board.className = "kanban";

    for (const status of STATUSES) {
        const tickets = project.tickets.filter(ticket => ticket.status === status.id);
        const column = document.createElement("section");
        column.className = "kanban-column";
        column.innerHTML = `
            <div class="column-header" style="color:${status.color}">
                <span class="column-dot"></span>
                <span class="column-title" style="color:var(--text)">${escapeHtml(status.label)}</span>
                <span class="column-count">${tickets.length}</span>
            </div>
            <div class="column-items" data-status="${status.id}"></div>
        `;

        const items = column.querySelector(".column-items");
        for (const ticket of tickets) items.append(createTicketCard(ticket));

        items.addEventListener("dragover", event => {
            event.preventDefault();
            items.classList.add("is-over");
        });
        items.addEventListener("dragleave", () => items.classList.remove("is-over"));
        items.addEventListener("drop", event => {
            event.preventDefault();
            items.classList.remove("is-over");
            const ticket = getTicket(dragTicketId);
            if (!ticket) return;
            ticket.status = status.id;
            scheduleSave();
            renderKanban();
        });

        board.append(column);
    }

    app.replaceChildren(board);
}

function createTicketCard(ticket) {
    const card = document.createElement("article");
    card.className = "ticket-card";
    card.draggable = true;
    card.dataset.ticketId = ticket.id;
    card.innerHTML = `
        <div class="ticket-card-id">${escapeHtml(ticket.id)}</div>
        <div class="ticket-card-title">${escapeHtml(ticket.title || "Uten tittel")}</div>
        <div class="ticket-meta">
            <span class="badge priority-${ticket.priority.toLowerCase()}">${escapeHtml(ticket.priority)}</span>
            <span class="badge">${escapeHtml(ticket.size)}</span>
        </div>
    `;

    card.addEventListener("click", () => openTicket(ticket.id));
    card.addEventListener("dragstart", event => {
        dragTicketId = ticket.id;
        event.dataTransfer.effectAllowed = "move";
        event.dataTransfer.setData("text/plain", ticket.id);
    });
    card.addEventListener("dragend", () => { dragTicketId = null; });

    return card;
}

function renderBacklog() {
    const wrap = document.createElement("section");
    wrap.className = "backlog-wrap";

    if (project.tickets.length === 0) {
        wrap.innerHTML = '<div class="empty-state">Ingen tickets ennå. Opprett den første.</div>';
        app.replaceChildren(wrap);
        return;
    }

    const table = document.createElement("table");
    table.className = "backlog-table";
    table.innerHTML = `
        <thead>
            <tr>
                <th>Ticket</th>
                <th>Status</th>
                <th>Prioritet</th>
                <th>Størrelse</th>
                <th>Start</th>
                <th>Slutt</th>
            </tr>
        </thead>
        <tbody></tbody>
    `;

    const tbody = table.querySelector("tbody");
    for (const ticket of project.tickets) {
        const row = document.createElement("tr");
        const status = getStatus(ticket.status);
        row.style.setProperty("--status-color", status.color);
        row.innerHTML = `
            <td class="ticket-title-cell"><span class="status-dot" aria-hidden="true"></span><span class="ticket-sub-id">${escapeHtml(ticket.id)}</span>${escapeHtml(ticket.title || "Uten tittel")}</td>
            <td>${inlineSelect("status", ticket, STATUSES.map(s => [s.id, s.label]))}</td>
            <td>${inlineSelect("priority", ticket, PRIORITIES.map(v => [v, v]))}</td>
            <td>${inlineSelect("size", ticket, SIZES.map(v => [v, v]))}</td>
            <td>${escapeHtml(ticket.startDate || "—")}</td>
            <td>${escapeHtml(ticket.endDate || "—")}</td>
        `;

        row.addEventListener("click", event => {
            if (event.target.closest("select")) return;
            openTicket(ticket.id);
        });

        row.querySelectorAll("select").forEach(select => {
            select.addEventListener("change", event => {
                event.stopPropagation();
                ticket[select.dataset.field] = select.value;
                scheduleSave();
                renderBacklog();
            });
        });

        tbody.append(row);
    }

    wrap.append(table);
    app.replaceChildren(wrap);
}

function inlineSelect(field, ticket, options) {
    return `<select class="inline-select" data-field="${field}">${options.map(([value, label]) =>
        `<option value="${escapeAttr(value)}" ${ticket[field] === value ? "selected" : ""}>${escapeHtml(label)}</option>`
    ).join("")}</select>`;
}

function renderRoadmap() {
    const wrap = document.createElement("section");
    wrap.className = "roadmap-wrap";

    if (project.tickets.length === 0) {
        wrap.innerHTML = '<div class="empty-state">Ingen tickets ennå. Opprett den første.</div>';
        app.replaceChildren(wrap);
        return;
    }

    const dated = project.tickets.filter(ticket => ticket.startDate && ticket.endDate);
    const range = getRoadmapRange(dated);
    const dayCount = daysBetween(range.start, range.end) + 1;
    const dayWidth = Math.max(54, Math.min(96, 1100 / Math.max(dayCount, 1)));

    const roadmap = document.createElement("div");
    roadmap.className = "roadmap";
    roadmap.style.setProperty("--day-width", `${dayWidth}px`);

    const header = document.createElement("div");
    header.className = "roadmap-header";
    header.innerHTML = '<div class="roadmap-label">Ticket</div><div class="timeline-header"></div>';
    const timelineHeader = header.querySelector(".timeline-header");
    timelineHeader.style.width = `${dayCount * dayWidth}px`;

    for (let i = 0; i < dayCount; i++) {
        const date = addDays(range.start, i);
        const label = document.createElement("div");
        label.className = roadmapDayClasses(date, "day-label");
        label.style.left = `${i * dayWidth}px`;
        label.style.width = `${dayWidth}px`;
        label.innerHTML = `<span class="day-weekday">${escapeHtml(formatRoadmapWeekday(date))}</span><span class="day-date">${escapeHtml(formatRoadmapDate(date))}</span>`;
        timelineHeader.append(label);
    }

    roadmap.append(header);

    for (const ticket of project.tickets) {
        const row = document.createElement("div");
        row.className = "roadmap-row";
        const status = getStatus(ticket.status);
        row.style.setProperty("--status-color", status.color);
        row.innerHTML = `<div class="roadmap-label"><span class="status-dot" aria-hidden="true"></span><strong>${escapeHtml(ticket.id)}</strong> · ${escapeHtml(ticket.title || "Uten tittel")}</div><div class="timeline-cell"></div>`;
        row.querySelector(".roadmap-label").addEventListener("click", () => openTicket(ticket.id));
        const cell = row.querySelector(".timeline-cell");
        cell.style.width = `${dayCount * dayWidth}px`;
        appendRoadmapGuides(cell, range.start, dayCount, dayWidth);

        if (ticket.startDate && ticket.endDate) {
            const startOffset = daysBetween(range.start, parseDate(ticket.startDate));
            const duration = Math.max(1, daysBetween(parseDate(ticket.startDate), parseDate(ticket.endDate)) + 1);
            const bar = document.createElement("div");
            bar.className = "timeline-bar";
            bar.dataset.ticketId = ticket.id;
            bar.style.setProperty("--status-color", status.color);
            bar.style.left = `${startOffset * dayWidth}px`;
            bar.style.width = `${duration * dayWidth}px`;
            bar.innerHTML = `
                <span class="resize-handle left" data-action="resize-start"></span>
                <span class="timeline-status-dot status-dot" aria-hidden="true"></span>
                <span class="timeline-bar-text">${escapeHtml(ticket.title || ticket.id)}</span>
                <span class="resize-handle right" data-action="resize-end"></span>
            `;

            bar.addEventListener("pointerdown", event => beginRoadmapPointerAction(event, ticket, dayWidth));
            bar.addEventListener("dblclick", () => openTicket(ticket.id));
            cell.append(bar);
        } else {
            const unscheduled = document.createElement("div");
            unscheduled.className = "unscheduled";
            unscheduled.textContent = "Mangler start/slutt — åpne ticket";
            unscheduled.addEventListener("click", () => openTicket(ticket.id));
            cell.append(unscheduled);
        }

        roadmap.append(row);
    }

    wrap.append(roadmap);
    app.replaceChildren(wrap);
}

function getStatus(statusId) {
    return STATUSES.find(status => status.id === statusId) || STATUSES[0];
}

function isSameDay(a, b) {
    return a.getFullYear() === b.getFullYear()
        && a.getMonth() === b.getMonth()
        && a.getDate() === b.getDate();
}

function roadmapDayClasses(date, baseClass) {
    const classes = [baseClass];
    if (date.getDay() === 1) classes.push("is-week-start");
    if (date.getDay() === 0 || date.getDay() === 6) classes.push("is-weekend");
    if (isSameDay(date, new Date())) classes.push("is-today");
    return classes.join(" ");
}

function appendRoadmapGuides(cell, rangeStart, dayCount, dayWidth) {
    for (let i = 0; i < dayCount; i++) {
        const date = addDays(rangeStart, i);
        const guide = document.createElement("div");
        guide.className = roadmapDayClasses(date, "timeline-day-guide");
        guide.style.left = `${i * dayWidth}px`;
        guide.style.width = `${dayWidth}px`;
        cell.append(guide);
    }
}

function getRoadmapRange(tickets) {
    if (tickets.length === 0) {
        const today = startOfDay(new Date());
        return { start: addDays(today, -2), end: addDays(today, 12) };
    }

    let min = parseDate(tickets[0].startDate);
    let max = parseDate(tickets[0].endDate);

    for (const ticket of tickets) {
        const start = parseDate(ticket.startDate);
        const end = parseDate(ticket.endDate);
        if (start < min) min = start;
        if (end > max) max = end;
    }

    return { start: addDays(min, -2), end: addDays(max, 3) };
}

function beginRoadmapPointerAction(event, ticket, dayWidth) {
    event.preventDefault();
    const action = event.target.dataset.action || "move";
    roadmapDrag = {
        ticketId: ticket.id,
        action,
        startX: event.clientX,
        dayWidth,
        originalStart: ticket.startDate,
        originalEnd: ticket.endDate,
        changed: false
    };
    event.currentTarget.setPointerCapture?.(event.pointerId);
}

function handleRoadmapPointerMove(event) {
    if (!roadmapDrag) return;
    const ticket = getTicket(roadmapDrag.ticketId);
    if (!ticket) return;

    const deltaDays = Math.round((event.clientX - roadmapDrag.startX) / roadmapDrag.dayWidth);
    const originalStart = parseDate(roadmapDrag.originalStart);
    const originalEnd = parseDate(roadmapDrag.originalEnd);

    if (roadmapDrag.action === "move") {
        ticket.startDate = toDateInput(addDays(originalStart, deltaDays));
        ticket.endDate = toDateInput(addDays(originalEnd, deltaDays));
    } else if (roadmapDrag.action === "resize-start") {
        const candidate = addDays(originalStart, deltaDays);
        ticket.startDate = toDateInput(candidate > originalEnd ? originalEnd : candidate);
    } else if (roadmapDrag.action === "resize-end") {
        const candidate = addDays(originalEnd, deltaDays);
        ticket.endDate = toDateInput(candidate < originalStart ? originalStart : candidate);
    }

    roadmapDrag.changed = deltaDays !== 0;
    renderRoadmap();
}

function endRoadmapPointerAction() {
    if (!roadmapDrag) return;
    if (roadmapDrag.changed) scheduleSave();
    roadmapDrag = null;
}

function createTicket() {
    const number = project.nextTicketNumber++;
    const today = startOfDay(new Date());
    const ticket = {
        id: `PM-${number}`,
        title: "Ny ticket",
        description: "",
        criteria: [],
        status: "backlog",
        priority: "P2",
        size: "M",
        startDate: toDateInput(today),
        endDate: toDateInput(today)
    };

    project.tickets.push(ticket);
    scheduleSave();
    render();
    openTicket(ticket.id);
    requestAnimationFrame(() => ticketFields.title.select());
}

function openTicket(id) {
    const ticket = getTicket(id);
    if (!ticket) return;

    activeTicketId = id;
    ticketFields.id.textContent = ticket.id;
    ticketFields.heading.textContent = ticket.title || "Ticket";
    ticketFields.title.value = ticket.title || "";
    ticketFields.description.value = ticket.description || "";
    ticketFields.status.value = ticket.status;
    ticketFields.priority.value = ticket.priority;
    ticketFields.size.value = ticket.size;
    ticketFields.start.value = ticket.startDate || "";
    ticketFields.end.value = ticket.endDate || "";
    renderCriteria(ticket);

    drawer.classList.add("is-open");
    backdrop.classList.add("is-open");
    drawer.setAttribute("aria-hidden", "false");
}

function closeDrawer() {
    drawer.classList.remove("is-open");
    backdrop.classList.remove("is-open");
    drawer.setAttribute("aria-hidden", "true");
    activeTicketId = null;
}

function updateActiveTicketFromDrawer() {
    const ticket = getTicket(activeTicketId);
    if (!ticket) return;

    ticket.title = ticketFields.title.value;
    ticket.description = ticketFields.description.value;
    ticket.status = ticketFields.status.value;
    ticket.priority = ticketFields.priority.value;
    ticket.size = ticketFields.size.value;
    ticket.startDate = ticketFields.start.value;
    ticket.endDate = ticketFields.end.value;

    if (ticket.startDate && ticket.endDate && ticket.endDate < ticket.startDate) {
        ticket.endDate = ticket.startDate;
        ticketFields.end.value = ticket.endDate;
    }

    ticketFields.heading.textContent = ticket.title || "Ticket";
    scheduleSave();
    render();
}

function renderCriteria(ticket) {
    ticketFields.criteria.replaceChildren();

    ticket.criteria.forEach((criterion, index) => {
        const row = document.createElement("div");
        row.className = "criterion-row";
        row.innerHTML = `
            <input type="checkbox" ${criterion.done ? "checked" : ""} aria-label="Ferdig">
            <input type="text" value="${escapeAttr(criterion.text || "")}" aria-label="Akseptansekriterium">
            <button class="criterion-remove" type="button" aria-label="Fjern">×</button>
        `;

        const checkbox = row.querySelector('input[type="checkbox"]');
        const text = row.querySelector('input[type="text"]');
        const remove = row.querySelector("button");

        checkbox.addEventListener("change", () => {
            criterion.done = checkbox.checked;
            scheduleSave();
        });
        text.addEventListener("input", () => {
            criterion.text = text.value;
            scheduleSave();
        });
        remove.addEventListener("click", () => {
            ticket.criteria.splice(index, 1);
            renderCriteria(ticket);
            scheduleSave();
        });

        ticketFields.criteria.append(row);
    });
}

function addCriterion() {
    const ticket = getTicket(activeTicketId);
    if (!ticket) return;
    ticket.criteria.push({ text: "", done: false });
    renderCriteria(ticket);
    scheduleSave();
    ticketFields.criteria.lastElementChild?.querySelector('input[type="text"]')?.focus();
}

function deleteActiveTicket() {
    const ticket = getTicket(activeTicketId);
    if (!ticket) return;
    if (!confirm(`Slette ${ticket.id} – ${ticket.title}?`)) return;

    project.tickets = project.tickets.filter(item => item.id !== ticket.id);
    closeDrawer();
    scheduleSave();
    render();
}


function renderColors() {
    const view = document.createElement("section");
    view.className = "design-view";

    const activeColors = colorsConfig.colors.filter(color => !color.pendingDelete);
    view.innerHTML = `
        <div class="design-toolbar">
            <div>
                <h2>Fargepalett</h2>
                <p>Endringer lagres i PM. De skrives først til prosjektet når du velger <strong>Oppdater prosjekt</strong>.</p>
            </div>
            <div class="design-actions">
                <button class="secondary-button" id="add-color" type="button">+ Ny farge</button>
                <button class="primary-button" id="sync-colors" type="button">Oppdater prosjekt</button>
            </div>
        </div>
        ${designSyncStatus(colorsConfig.dirty, "Fargene i PM er ikke oppdatert i prosjektets CSS ennå.")}
        <div class="palette-preview" id="palette-preview"></div>
        <div class="design-list" id="color-list"></div>
    `;

    const palette = view.querySelector("#palette-preview");
    if (activeColors.length === 0) {
        palette.innerHTML = '<div class="design-empty">Ingen farger i paletten ennå.</div>';
    } else {
        activeColors.forEach(color => {
            const swatch = document.createElement("div");
            swatch.className = "palette-chip";
            const hex = normalizeHex(color.hex);
            swatch.innerHTML = `
                <span class="palette-chip-color" style="background:${hex || "transparent"}"></span>
                <span><strong>${escapeHtml(color.name || "Uten navn")}</strong><small>${escapeHtml(hex || color.hex || "Ugyldig HEX")}</small></span>
            `;
            palette.append(swatch);
        });
    }

    const list = view.querySelector("#color-list");
    colorsConfig.colors.forEach(color => list.append(createColorEditor(color)));

    view.querySelector("#add-color").addEventListener("click", addColor);
    view.querySelector("#sync-colors").addEventListener("click", syncColors);
    app.replaceChildren(view);
}

function createColorEditor(color) {
    const card = document.createElement("article");
    card.className = `design-card color-editor${color.pendingDelete ? " is-pending-delete" : ""}`;
    const normalized = normalizeHex(color.hex);
    card.innerHTML = `
        <div class="color-preview" style="background:${normalized || "transparent"}"></div>
        <div class="color-fields">
            <label class="compact-field">
                <span>Navn</span>
                <input class="color-name" type="text" value="${escapeAttr(color.name)}" ${color.pendingDelete ? "disabled" : ""}>
            </label>
            <label class="compact-field">
                <span>CSS-variabel</span>
                <input class="color-variable code-input" type="text" value="${escapeAttr(color.variable)}" placeholder="--primaer" ${color.pendingDelete ? "disabled" : ""}>
            </label>
            <label class="compact-field color-value-field">
                <span>HEX</span>
                <span class="color-value-controls">
                    <input class="color-picker" type="color" value="${normalized || "#2F81F7"}" ${color.pendingDelete ? "disabled" : ""}>
                    <input class="color-hex code-input" type="text" value="${escapeAttr(color.hex)}" placeholder="#2F81F7" ${color.pendingDelete ? "disabled" : ""}>
                </span>
            </label>
        </div>
        <div class="design-card-actions">
            ${color.pendingDelete ? '<span class="pending-badge">Slettes</span>' : ""}
            <button class="${color.pendingDelete ? "secondary-button" : "danger-button compact"} toggle-delete" type="button">${color.pendingDelete ? "Angre" : "Slett"}</button>
        </div>
    `;

    const nameInput = card.querySelector(".color-name");
    const variableInput = card.querySelector(".color-variable");
    const hexInput = card.querySelector(".color-hex");
    const picker = card.querySelector(".color-picker");
    const preview = card.querySelector(".color-preview");

    nameInput?.addEventListener("input", () => {
        const previousAuto = `--${slugifyCssName(color.name || "farge")}`;
        color.name = nameInput.value;
        if (!color.variable || color.variable === previousAuto || /^--ny-farge-\d+$/.test(color.variable)) {
            color.variable = `--${slugifyCssName(color.name || "farge")}`;
            variableInput.value = color.variable;
        }
        markColorsDirty();
    });

    variableInput?.addEventListener("input", () => {
        color.variable = variableInput.value.trim();
        markColorsDirty();
    });

    hexInput?.addEventListener("input", () => {
        color.hex = hexInput.value.trim();
        const value = normalizeHex(color.hex);
        if (value) {
            picker.value = value;
            preview.style.background = value;
        }
        markColorsDirty();
    });

    hexInput?.addEventListener("blur", () => {
        const value = normalizeHex(color.hex);
        if (!value) return;
        color.hex = value;
        hexInput.value = value;
        scheduleColorsSave();
    });

    picker?.addEventListener("input", () => {
        color.hex = picker.value.toUpperCase();
        hexInput.value = color.hex;
        preview.style.background = color.hex;
        markColorsDirty();
    });

    card.querySelector(".toggle-delete").addEventListener("click", () => {
        color.pendingDelete = !color.pendingDelete;
        markColorsDirty();
        renderColors();
    });

    return card;
}

function addColor() {
    const number = colorsConfig.colors.length + 1;
    colorsConfig.colors.push({
        id: newId("color"),
        name: `Ny farge ${number}`,
        variable: `--ny-farge-${number}`,
        hex: "#2F81F7",
        pendingDelete: false
    });
    markColorsDirty();
    renderColors();
    requestAnimationFrame(() => document.querySelector(".color-editor:last-child .color-name")?.select());
}

function markColorsDirty() {
    colorsConfig.dirty = true;
    markCurrentDesignStatusDirty("Fargene i PM er ikke oppdatert i prosjektets CSS ennå.");
    scheduleColorsSave();
}

function scheduleColorsSave() {
    setSaveState("Farger lagres i PM …", "saving");
    clearTimeout(colorsSaveTimer);
    colorsSaveTimer = setTimeout(saveColors, 400);
}

async function saveColors() {
    clearTimeout(colorsSaveTimer);
    colorsSaveTimer = null;
    try {
        const response = await fetch("/pm/api/colors", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(colorsConfig)
        });
        if (!response.ok) throw new Error("Lagring feilet");
        setSaveState(colorsConfig.dirty ? "Lagret i PM · venter på oppdatering" : "Lagret");
        return true;
    } catch (error) {
        console.error(error);
        setSaveState("Fargene ble ikke lagret", "error");
        return false;
    }
}

async function syncColors() {
    if (!await saveColors()) return;
    setSaveState("Oppdaterer prosjekt …", "saving");
    try {
        const response = await fetch("/pm/api/colors/sync", { method: "POST" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Oppdatering feilet");
        colorsConfig = result.config;
        setSaveState(`Farger oppdatert · ${result.htmlFiles} HTML-fil(er)`);
        renderColors();
    } catch (error) {
        console.error(error);
        setSaveState(error.message, "error");
        alert(error.message);
    }
}

function renderTypography() {
    refreshPreviewFontLinks();
    const view = document.createElement("section");
    view.className = "design-view";
    view.innerHTML = `
        <div class="design-toolbar">
            <div>
                <h2>Typografi</h2>
                <p>Hver regel styrer ett HTML-element. Den sammenfoldede raden viser fonten raskt; åpne raden for å endre font, størrelse, vekt og stil.</p>
            </div>
            <div class="design-actions">
                <button class="secondary-button" id="add-font" type="button">+ Legg til font</button>
                <button class="primary-button" id="sync-fonts" type="button">Oppdater prosjekt</button>
            </div>
        </div>
        ${designSyncStatus(fontsConfig.dirty, "Typografien i PM er ikke oppdatert i prosjektets HTML/CSS ennå.")}
        <div class="typography-help">
            <strong>Fra Google Fonts:</strong> Lim inn både <code>&lt;link href="…" rel="stylesheet"&gt;</code> og CSS-blokken med <code>font-family</code>. Hvis Google viser <code>font-weight: &lt;weight&gt;</code>, velger du den faktiske vekten selv.
        </div>
        <div class="design-list typography-list" id="font-list"></div>
    `;

    const list = view.querySelector("#font-list");
    if (fontsConfig.fonts.length === 0) {
        list.innerHTML = '<div class="design-empty">Ingen typografiregler ennå.</div>';
    } else {
        fontsConfig.fonts.forEach(font => list.append(createFontEditor(font)));
    }

    view.querySelector("#add-font").addEventListener("click", addFont);
    view.querySelector("#sync-fonts").addEventListener("click", syncFonts);
    app.replaceChildren(view);
}

function createFontEditor(font) {
    const card = document.createElement("details");
    card.className = `design-card font-editor${font.pendingDelete ? " is-pending-delete" : ""}`;
    if (font.open) card.open = true;
    const weightInfo = parseGoogleFontWeightInfo(font.href);
    card.innerHTML = `
        <summary class="font-summary">
            <div class="font-summary-main">
                <span class="font-summary-target">${escapeHtml(targetLabel(font.target))}</span>
                <span class="font-summary-sample">${escapeHtml(previewTextForTarget(font.target))}</span>
            </div>
            <div class="font-summary-meta">
                <span class="font-summary-family">${escapeHtml(font.fontFamily || "Font ikke valgt")}</span>
                <span>${escapeHtml(String(font.weight || 400))}</span>
                <span>${escapeHtml(font.fontSize || defaultFontSize(font.target))}</span>
                ${font.pendingDelete ? '<span class="pending-badge">Slettes</span>' : ""}
            </div>
        </summary>
        <div class="font-editor-body">
            <div class="font-editor-header">
                <label class="compact-field target-field">
                    <span>Brukes på</span>
                    <select class="font-target" ${font.pendingDelete ? "disabled" : ""}>
                        ${TYPOGRAPHY_TARGETS.map(([value, label]) => `<option value="${value}" ${font.target === value ? "selected" : ""}>${escapeHtml(label)}</option>`).join("")}
                    </select>
                </label>
                <div class="design-card-actions">
                    ${font.pendingDelete ? '<span class="pending-badge">Slettes ved neste oppdatering</span>' : ""}
                    <button class="${font.pendingDelete ? "secondary-button" : "danger-button compact"} toggle-delete" type="button">${font.pendingDelete ? "Angre sletting" : "Slett"}</button>
                </div>
            </div>
            <div class="font-input-grid">
                <label class="compact-field wide">
                    <span>Google Fonts &lt;link&gt;</span>
                    <textarea class="font-link code-input" rows="2" placeholder='&lt;link href="https://fonts.googleapis.com/css2?family=..." rel="stylesheet"&gt;' ${font.pendingDelete ? "disabled" : ""}>${escapeHtml(font.linkHtml)}</textarea>
                </label>
                <label class="compact-field wide">
                    <span>CSS fra Google Fonts</span>
                    <textarea class="font-css code-input" rows="6" placeholder='font-family: "Pliant", sans-serif;\nfont-optical-sizing: auto;\nfont-weight: &lt;weight&gt;;\nfont-style: normal;' ${font.pendingDelete ? "disabled" : ""}>${escapeHtml(font.cssSnippet)}</textarea>
                </label>
                <label class="compact-field">
                    <span>Font size</span>
                    <input class="font-size" type="text" value="${escapeAttr(font.fontSize || defaultFontSize(font.target))}" placeholder="f.eks. 2.5rem" ${font.pendingDelete ? "disabled" : ""}>
                    <small>Bruk en CSS-størrelse, for eksempel <code>2.5rem</code>, <code>32px</code> eller <code>1em</code>.</small>
                </label>
                <label class="compact-field">
                    <span>Font weight</span>
                    <input class="font-weight" type="number" min="${weightInfo.min}" max="${weightInfo.max}" step="1" value="${escapeAttr(font.weight)}" ${font.pendingDelete ? "disabled" : ""}>
                    <small class="weight-help">${escapeHtml(weightInfo.label)}</small>
                </label>
                <label class="compact-field">
                    <span>Font style</span>
                    <select class="font-style" ${font.pendingDelete ? "disabled" : ""}>
                        <option value="normal" ${font.style === "normal" ? "selected" : ""}>normal</option>
                        <option value="italic" ${font.style === "italic" ? "selected" : ""}>italic</option>
                    </select>
                </label>
            </div>
            <div class="font-parsed-info"></div>
            <div class="font-preview-wrap">
                <span class="preview-label">Forhåndsvisning i valgt størrelse</span>
                <div class="font-preview"></div>
            </div>
        </div>
    `;

    const targetInput = card.querySelector(".font-target");
    const linkInput = card.querySelector(".font-link");
    const cssInput = card.querySelector(".font-css");
    const sizeInput = card.querySelector(".font-size");
    const weightInput = card.querySelector(".font-weight");
    const styleInput = card.querySelector(".font-style");

    card.addEventListener("toggle", () => { font.open = card.open; });

    targetInput.addEventListener("change", () => {
        font.target = targetInput.value;
        if (!font.fontSize) font.fontSize = defaultFontSize(font.target);
        markFontsDirty();
        refreshFontCard(card, font);
    });

    linkInput.addEventListener("input", () => {
        font.linkHtml = linkInput.value;
        applyParsedFontData(font, { preserveWeight: true });
        markFontsDirty();
        refreshPreviewFontLinks();
        refreshFontCard(card, font);
    });

    cssInput.addEventListener("input", () => {
        font.cssSnippet = cssInput.value;
        const currentWeight = font.weight;
        applyParsedFontData(font, { preserveWeight: true });
        font.weight = currentWeight || font.weight;
        markFontsDirty();
        refreshFontCard(card, font);
    });

    sizeInput.addEventListener("input", () => {
        font.fontSize = sizeInput.value.trim();
        markFontsDirty();
        refreshFontCard(card, font);
    });

    weightInput.addEventListener("input", () => {
        font.weight = Number(weightInput.value || 400);
        markFontsDirty();
        refreshFontCard(card, font);
    });

    styleInput.addEventListener("change", () => {
        font.style = styleInput.value;
        markFontsDirty();
        refreshFontCard(card, font);
    });

    card.querySelector(".toggle-delete").addEventListener("click", () => {
        font.pendingDelete = !font.pendingDelete;
        markFontsDirty();
        renderTypography();
    });

    refreshFontCard(card, font);
    return card;
}

function addFont() {
    const usedTargets = new Set(fontsConfig.fonts.filter(font => !font.pendingDelete).map(font => font.target));
    const target = TYPOGRAPHY_TARGETS.find(([value]) => !usedTargets.has(value))?.[0] || "p";
    fontsConfig.fonts.push({
        id: newId("font"),
        target,
        linkHtml: "",
        href: "",
        cssSnippet: "",
        fontFamily: "",
        opticalSizing: "",
        weight: target.startsWith("h") ? 700 : 400,
        fontSize: defaultFontSize(target),
        style: "normal",
        variationSettings: "",
        pendingDelete: false,
        open: true
    });
    markFontsDirty();
    renderTypography();
    requestAnimationFrame(() => document.querySelector(".font-editor:last-child .font-link")?.focus());
}

function refreshFontCard(card, font) {
    const preview = card.querySelector(".font-preview");
    const parsedInfo = card.querySelector(".font-parsed-info");
    const weightInput = card.querySelector(".font-weight");
    const weightHelp = card.querySelector(".weight-help");
    const summaryTarget = card.querySelector(".font-summary-target");
    const summarySample = card.querySelector(".font-summary-sample");
    const summaryFamily = card.querySelector(".font-summary-family");
    const summaryMeta = card.querySelector(".font-summary-meta");
    const info = parseGoogleFontWeightInfo(font.href);

    if (weightInput) {
        weightInput.min = String(info.min);
        weightInput.max = String(info.max);
        weightInput.value = String(font.weight || 400);
    }
    if (weightHelp) weightHelp.textContent = info.label;

    const validation = validateFontRuleClient(font);
    const familyLabel = font.fontFamily || "Font-family er ikke lest ennå";
    parsedInfo.innerHTML = `
        <span><strong>Font:</strong> ${escapeHtml(familyLabel)}</span>
        ${font.opticalSizing ? `<span><strong>Optical sizing:</strong> ${escapeHtml(font.opticalSizing)}</span>` : ""}
        ${font.variationSettings ? `<span><strong>Variation:</strong> ${escapeHtml(font.variationSettings)}</span>` : ""}
        ${validation ? `<span class="validation-error">${escapeHtml(validation)}</span>` : ""}
    `;

    if (summaryTarget) summaryTarget.textContent = targetLabel(font.target);
    if (summarySample) {
        summarySample.textContent = previewTextForTarget(font.target);
        summarySample.style.fontFamily = font.fontFamily || "";
        summarySample.style.fontWeight = String(font.weight || 400);
        summarySample.style.fontStyle = font.style || "normal";
        if (font.opticalSizing) summarySample.style.fontOpticalSizing = font.opticalSizing;
        if (font.variationSettings) summarySample.style.fontVariationSettings = font.variationSettings;
    }
    if (summaryFamily) summaryFamily.textContent = font.fontFamily || "Font ikke valgt";
    if (summaryMeta) {
        const spans = summaryMeta.querySelectorAll(":scope > span:not(.font-summary-family):not(.pending-badge)");
        if (spans[0]) spans[0].textContent = String(font.weight || 400);
        if (spans[1]) spans[1].textContent = font.fontSize || defaultFontSize(font.target);
    }

    renderFontPreview(preview, font);
}

function renderFontPreview(container, font) {
    container.replaceChildren();
    let preview;
    const text = previewTextForTarget(font.target);

    if (["input", "textarea"].includes(font.target)) {
        preview = document.createElement(font.target);
        preview.value = text;
        preview.readOnly = true;
    } else if (font.target === "button") {
        preview = document.createElement("button");
        preview.type = "button";
        preview.textContent = text;
    } else {
        preview = document.createElement(font.target || "p");
        preview.textContent = text;
        if (font.target === "a") preview.href = "#";
    }

    preview.classList.add("typography-preview-element");
    if (font.fontFamily) preview.style.fontFamily = font.fontFamily;
    preview.style.fontSize = font.fontSize || defaultFontSize(font.target);
    preview.style.fontWeight = String(font.weight || 400);
    preview.style.fontStyle = font.style || "normal";
    if (font.opticalSizing) preview.style.fontOpticalSizing = font.opticalSizing;
    if (font.variationSettings) preview.style.fontVariationSettings = font.variationSettings;
    container.append(preview);
}

function targetLabel(target) {
    return TYPOGRAPHY_TARGETS.find(([value]) => value === target)?.[1] || target.toUpperCase();
}

function defaultFontSize(target) {
    return DEFAULT_FONT_SIZES[target] || "1rem";
}

function previewTextForTarget(target) {
    const samples = {
        h1: "Dette er en hovedoverskrift",
        h2: "Dette er en H2-overskrift",
        h3: "Dette er en H3-overskrift",
        h4: "Dette er en H4-overskrift",
        h5: "Dette er en H5-overskrift",
        h6: "Dette er en H6-overskrift",
        p: "Dette er et eksempel på brødtekst. Lesbarhet og uttrykk er lettere å vurdere når teksten vises i riktig sammenheng.",
        a: "Dette er en lenke",
        button: "Dette er en knapp",
        label: "Dette er tekst til et skjema",
        li: "Dette er et listepunkt",
        input: "Dette er et tekstfelt",
        textarea: "Dette er et tekstområde"
    };
    return samples[target] || "Eksempeltekst";
}

function applyParsedFontData(font, { preserveWeight = false } = {}) {
    font.href = extractGoogleFontHref(font.linkHtml);

    const css = parseCssSnippet(font.cssSnippet);
    font.fontFamily = css.fontFamily || "";
    font.opticalSizing = css.opticalSizing || "";
    font.variationSettings = css.variationSettings || "";
    if (css.style && ["normal", "italic"].includes(css.style)) font.style = css.style;
    if (!preserveWeight && Number.isFinite(css.weight)) font.weight = css.weight;
    if (!font.weight) font.weight = font.target?.startsWith("h") ? 700 : 400;
}

function extractGoogleFontHref(linkHtml) {
    const text = String(linkHtml || "").trim();
    if (!text) return "";

    try {
        if (/^https:\/\//i.test(text)) {
            const url = new URL(text);
            return url.hostname === "fonts.googleapis.com" && url.pathname.startsWith("/css") ? url.href : "";
        }
        const doc = new DOMParser().parseFromString(text, "text/html");
        const link = [...doc.querySelectorAll("link[href]")].find(item => {
            try {
                const url = new URL(item.href);
                return url.hostname === "fonts.googleapis.com" && url.pathname.startsWith("/css");
            } catch { return false; }
        });
        return link?.getAttribute("href") || "";
    } catch {
        return "";
    }
}

function parseCssSnippet(cssText) {
    const get = property => {
        const match = String(cssText || "").match(new RegExp(`${property}\\s*:\\s*([^;]+)`, "i"));
        return match?.[1]?.trim() || "";
    };
    const weightRaw = get("font-weight");
    const weight = /^\d+$/.test(weightRaw) ? Number(weightRaw) : NaN;
    return {
        fontFamily: get("font-family"),
        opticalSizing: get("font-optical-sizing"),
        weight,
        style: get("font-style"),
        variationSettings: get("font-variation-settings")
    };
}

function parseGoogleFontWeightInfo(href) {
    const fallback = { min: 1, max: 1000, values: [], variable: true, label: "Velg font-weight mellom 1 og 1000." };
    if (!href) return fallback;

    let decoded;
    try { decoded = decodeURIComponent(href.replaceAll("+", " ")); }
    catch { decoded = href; }

    const rangeMatch = decoded.match(/\b(\d{2,4})\.\.(\d{2,4})\b/);
    if (rangeMatch) {
        const min = Number(rangeMatch[1]);
        const max = Number(rangeMatch[2]);
        return { min, max, values: [], variable: true, label: `Variabel font: velg weight ${min}–${max}.` };
    }

    const values = [...decoded.matchAll(/(?:@|;|,)([1-9]\d{1,3})(?=;|,|&|$)/g)]
        .map(match => Number(match[1]))
        .filter(value => value >= 1 && value <= 1000);
    const unique = [...new Set(values)].sort((a, b) => a - b);
    if (unique.length > 0) {
        return {
            min: Math.min(...unique),
            max: Math.max(...unique),
            values: unique,
            variable: false,
            label: `Tilgjengelig i lenken: ${unique.join(", ")}.`
        };
    }
    return fallback;
}

function validateFontRuleClient(font) {
    if (font.pendingDelete) return "";
    if (!font.href) return "Lim inn en gyldig Google Fonts-lenke.";
    if (!font.fontFamily) return "Lim inn CSS-blokken slik at font-family kan leses.";

    const duplicates = fontsConfig.fonts.filter(item => !item.pendingDelete && item.target === font.target);
    if (duplicates.length > 1) return `${font.target} er valgt mer enn én gang.`;
    if (!isValidCssSize(font.fontSize)) return "Font size må være en gyldig CSS-størrelse, for eksempel 2rem eller 32px.";

    const info = parseGoogleFontWeightInfo(font.href);
    if (font.weight < info.min || font.weight > info.max) return `Weight må være mellom ${info.min} og ${info.max}.`;
    if (!info.variable && info.values.length > 0 && !info.values.includes(Number(font.weight))) {
        return `Weight ${font.weight} finnes ikke i lenken. Velg ${info.values.join(", ")}.`;
    }
    if (font.style === "italic" && !/ital/i.test(decodeURIComponent(font.href))) {
        return "Italic er valgt, men Google Fonts-lenken ser ikke ut til å laste italic.";
    }
    return "";
}

function isValidCssSize(value) {
    return /^(?:0|(?:\d+(?:\.\d+)?|\.\d+)(?:px|rem|em|%|vw|vh|vmin|vmax|ch|ex))$/i.test(String(value || "").trim());
}

function refreshPreviewFontLinks() {
    document.querySelectorAll('link[data-pm-preview-font="true"]').forEach(link => link.remove());
    if (!fontsConfig?.fonts) return;

    const hrefs = [...new Set(fontsConfig.fonts
        .filter(font => !font.pendingDelete)
        .map(font => extractGoogleFontHref(font.linkHtml) || font.href)
        .filter(Boolean))];

    for (const href of hrefs) {
        try {
            const url = new URL(href);
            if (url.hostname !== "fonts.googleapis.com" || !url.pathname.startsWith("/css")) continue;
            const link = document.createElement("link");
            link.rel = "stylesheet";
            link.href = href;
            link.dataset.pmPreviewFont = "true";
            document.head.append(link);
        } catch {
            // Ugyldig lenke vises som valideringsfeil i editoren.
        }
    }
}

function markFontsDirty() {
    fontsConfig.dirty = true;
    markCurrentDesignStatusDirty("Typografien i PM er ikke oppdatert i prosjektets HTML/CSS ennå.");
    scheduleFontsSave();
}

function scheduleFontsSave() {
    setSaveState("Typografi lagres i PM …", "saving");
    clearTimeout(fontsSaveTimer);
    fontsSaveTimer = setTimeout(saveFonts, 400);
}

async function saveFonts() {
    clearTimeout(fontsSaveTimer);
    fontsSaveTimer = null;
    try {
        const response = await fetch("/pm/api/fonts", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(fontsConfig)
        });
        if (!response.ok) throw new Error("Lagring feilet");
        setSaveState(fontsConfig.dirty ? "Lagret i PM · venter på oppdatering" : "Lagret");
        return true;
    } catch (error) {
        console.error(error);
        setSaveState("Typografien ble ikke lagret", "error");
        return false;
    }
}

async function syncFonts() {
    const activeFonts = fontsConfig.fonts.filter(font => !font.pendingDelete);
    for (const font of activeFonts) {
        applyParsedFontData(font, { preserveWeight: true });
        const validation = validateFontRuleClient(font);
        if (validation) {
            setSaveState(validation, "error");
            alert(`${font.target}: ${validation}`);
            renderTypography();
            return;
        }
    }

    if (!await saveFonts()) return;
    setSaveState("Oppdaterer prosjekt …", "saving");
    try {
        const response = await fetch("/pm/api/fonts/sync", { method: "POST" });
        const result = await response.json();
        if (!response.ok) throw new Error(result.error || "Oppdatering feilet");
        fontsConfig = result.config;
        refreshPreviewFontLinks();
        setSaveState(`Typografi oppdatert · ${result.htmlFiles} HTML-fil(er)`);
        renderTypography();
    } catch (error) {
        console.error(error);
        setSaveState(error.message, "error");
        alert(error.message);
    }
}

function designSyncStatus(dirty, message) {
    return dirty
        ? `<div class="sync-status is-dirty"><span class="sync-dot"></span><span class="sync-status-text">${escapeHtml(message)}</span></div>`
        : '<div class="sync-status"><span class="sync-dot"></span><span class="sync-status-text">PM og prosjekt er synkronisert.</span></div>';
}

function markCurrentDesignStatusDirty(message) {
    const status = app.querySelector(".sync-status");
    if (!status) return;
    status.classList.add("is-dirty");
    const text = status.querySelector(".sync-status-text");
    if (text) text.textContent = message;
}

function normalizeHex(value) {
    let hex = String(value || "").trim().toUpperCase();
    if (!hex.startsWith("#")) hex = `#${hex}`;
    if (/^#[0-9A-F]{3}$/.test(hex)) {
        hex = `#${hex[1]}${hex[1]}${hex[2]}${hex[2]}${hex[3]}${hex[3]}`;
    }
    return /^#[0-9A-F]{6}$/.test(hex) ? hex : "";
}

function slugifyCssName(value) {
    return String(value)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "farge";
}

function newId(prefix) {
    if (globalThis.crypto?.randomUUID) return `${prefix}-${globalThis.crypto.randomUUID()}`;
    return `${prefix}-${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

async function saveProject() {
    if (!project) return;
    setSaveState("Lagrer …", "saving");

    try {
        const response = await fetch("/pm/api/project", {
            method: "PUT",
            headers: { "Content-Type": "application/json" },
            body: JSON.stringify(project)
        });
        if (!response.ok) throw new Error("Lagring feilet");
        setSaveState("Lagret");
    } catch (error) {
        console.error(error);
        setSaveState("Ikke lagret", "error");
    }
}

function scheduleSave() {
    setSaveState("Endret", "saving");
    clearTimeout(saveTimer);
    saveTimer = setTimeout(saveProject, 350);
}

function setSaveState(text, state = "") {
    saveState.textContent = text;
    saveState.className = `save-state${state ? ` is-${state}` : ""}`;
}

function exportActiveTicketSvg() {
    const ticket = getTicket(activeTicketId);
    if (!ticket) return;

    const width = 900;
    const padding = 48;
    const lineHeight = 30;
    const descriptionLines = wrapText(ticket.description || "", 75);
    const criteriaLines = ticket.criteria.flatMap(item => wrapText(`${item.done ? "☒" : "☐"} ${item.text || ""}`, 72));
    const height = Math.max(520, 360 + descriptionLines.length * lineHeight + criteriaLines.length * lineHeight);

    let y = 58;
    const svgParts = [
        `<svg xmlns="http://www.w3.org/2000/svg" width="${width}" height="${height}" viewBox="0 0 ${width} ${height}">`,
        `<rect width="100%" height="100%" fill="#ffffff"/>`,
        `<rect x="1" y="1" width="${width - 2}" height="${height - 2}" rx="18" fill="none" stroke="#d0d7de" stroke-width="2"/>`,
        `<style>text{font-family:Arial,Helvetica,sans-serif;fill:#1f2328}.muted{fill:#656d76}.h1{font-size:30px;font-weight:700}.h2{font-size:18px;font-weight:700}.body{font-size:18px}.meta{font-size:16px;font-weight:700}</style>`,
        `<text x="${padding}" y="${y}" class="muted" font-size="16">${svgEscape(ticket.id)}</text>`
    ];

    y += 45;
    svgParts.push(`<text x="${padding}" y="${y}" class="h1">${svgEscape(ticket.title || "Uten tittel")}</text>`);
    y += 54;

    const status = STATUSES.find(s => s.id === ticket.status)?.label || ticket.status;
    svgParts.push(`<text x="${padding}" y="${y}" class="meta">Prioritet: ${svgEscape(ticket.priority)}   Størrelse: ${svgEscape(ticket.size)}   Status: ${svgEscape(status)}</text>`);
    y += 44;
    svgParts.push(`<line x1="${padding}" y1="${y}" x2="${width - padding}" y2="${y}" stroke="#d8dee4"/>`);
    y += 42;
    svgParts.push(`<text x="${padding}" y="${y}" class="h2">User story / spesifikasjon</text>`);
    y += 34;

    for (const line of descriptionLines.length ? descriptionLines : ["—"]) {
        svgParts.push(`<text x="${padding}" y="${y}" class="body">${svgEscape(line)}</text>`);
        y += lineHeight;
    }

    y += 20;
    svgParts.push(`<text x="${padding}" y="${y}" class="h2">Akseptansekriterier</text>`);
    y += 34;

    for (const line of criteriaLines.length ? criteriaLines : ["—"]) {
        svgParts.push(`<text x="${padding}" y="${y}" class="body">${svgEscape(line)}</text>`);
        y += lineHeight;
    }

    if (ticket.startDate || ticket.endDate) {
        y += 28;
        svgParts.push(`<text x="${padding}" y="${Math.min(y, height - 45)}" class="muted" font-size="16">${svgEscape(ticket.startDate || "—")} → ${svgEscape(ticket.endDate || "—")}</text>`);
    }

    svgParts.push("</svg>");

    const blob = new Blob([svgParts.join("")], { type: "image/svg+xml;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `${ticket.id}-${slugify(ticket.title || "ticket")}.svg`;
    link.click();
    URL.revokeObjectURL(url);
}

function fillSelect(select, options) {
    select.innerHTML = options.map(([value, label]) => `<option value="${escapeAttr(value)}">${escapeHtml(label)}</option>`).join("");
}

function getTicket(id) {
    return project?.tickets.find(ticket => ticket.id === id);
}

function parseDate(value) {
    const [year, month, day] = value.split("-").map(Number);
    return new Date(year, month - 1, day);
}

function toDateInput(date) {
    const year = date.getFullYear();
    const month = String(date.getMonth() + 1).padStart(2, "0");
    const day = String(date.getDate()).padStart(2, "0");
    return `${year}-${month}-${day}`;
}

function startOfDay(date) {
    return new Date(date.getFullYear(), date.getMonth(), date.getDate());
}

function addDays(date, days) {
    const copy = new Date(date);
    copy.setDate(copy.getDate() + days);
    return copy;
}

function daysBetween(a, b) {
    return Math.round((startOfDay(b) - startOfDay(a)) / DAY_MS);
}

function formatRoadmapDate(date) {
    return new Intl.DateTimeFormat("nb-NO", { day: "2-digit", month: "2-digit" }).format(date);
}

function formatRoadmapWeekday(date) {
    return new Intl.DateTimeFormat("nb-NO", { weekday: "short" })
        .format(date)
        .replace(".", "");
}

function wrapText(text, maxLength) {
    const paragraphs = String(text).split(/\r?\n/);
    const lines = [];

    for (const paragraph of paragraphs) {
        if (!paragraph.trim()) {
            lines.push("");
            continue;
        }

        const words = paragraph.split(/\s+/);
        let line = "";
        for (const word of words) {
            const candidate = line ? `${line} ${word}` : word;
            if (candidate.length > maxLength && line) {
                lines.push(line);
                line = word;
            } else {
                line = candidate;
            }
        }
        if (line) lines.push(line);
    }

    return lines;
}

function slugify(value) {
    return String(value)
        .toLowerCase()
        .normalize("NFD")
        .replace(/[\u0300-\u036f]/g, "")
        .replace(/[^a-z0-9]+/g, "-")
        .replace(/^-|-$/g, "") || "ticket";
}

function escapeHtml(value) {
    return String(value)
        .replaceAll("&", "&amp;")
        .replaceAll("<", "&lt;")
        .replaceAll(">", "&gt;")
        .replaceAll('"', "&quot;")
        .replaceAll("'", "&#039;");
}

function escapeAttr(value) { return escapeHtml(value); }
function svgEscape(value) { return escapeHtml(value); }
