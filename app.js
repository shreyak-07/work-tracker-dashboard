const state = {
  today: "",
  items: [],
  people: {},
  clients: {},
  datasetMode: "normal", // normal | empty | overload
  quickFilter: "all",     // all | overdue | blocked | client_review | due_soon | done
  search: "",
  client: "",
  brand: "",
  owner: "",
  status: "",
  showDone: false,
};

const el = (id) => document.getElementById(id);

async function init() {
  const [workRes, metaRes] = await Promise.all([
    fetch("data/work-items.json"),
    fetch("data/people-and-clients.json"),
  ]);
  const workData = await workRes.json();
  const metaData = await metaRes.json();

  state.today = workData.today;
  state.items = workData.items || [];
  state.people = metaData.people || {};
  state.clients = metaData.clients || {};

  el("today-label").textContent = `Studio date: ${state.today}`;
  populateFilters();
  bindEvents();
  render();
}

function getActiveItems() {
  if (state.datasetMode === "empty") return [];
  if (state.datasetMode === "overload") {
    return Array.from({ length: 5 }, (_, copy) =>
      state.items.map((item) => ({
        ...item,
        _uid: `${item.id}-x${copy + 1}`,
        _copy: copy + 1,
      }))
    ).flat();
  }
  return state.items.map((item) => ({ ...item, _uid: item.id, _copy: 1 }));
}

function daysDiff(dueStr) {
  const a = new Date(`${state.today}T00:00:00`);
  const b = new Date(`${dueStr}T00:00:00`);
  return Math.round((b - a) / 86400000);
}

function isOverdue(item) {
  return item.status !== "done" && daysDiff(item.due) < 0;
}

function populateFilters() {
  const clients = [...new Set(state.items.map((i) => i.client))].sort();
  const brands = [...new Set(state.items.map((i) => i.brand))].sort();
  const owners = [...new Set(state.items.flatMap((i) => i.owners || []))].sort();

  for (const c of clients) el("client-filter").add(new Option(c, c));
  for (const b of brands) el("brand-filter").add(new Option(b, b));
  for (const o of owners) {
    const label = state.people[o]?.name ? `${state.people[o].name} (${o})` : o;
    el("owner-filter").add(new Option(label, o));
  }
}

function getFilteredItems() {
  const q = state.search.trim().toLowerCase();
  return getActiveItems().filter((item) => {
    if (state.client && item.client !== state.client) return false;
    if (state.brand && item.brand !== state.brand) return false;
    if (state.owner && !(item.owners || []).includes(state.owner)) return false;
    if (state.status && item.status !== state.status) return false;
    if (q && !`${item.id} ${item.title} ${item.client} ${item.brand}`.toLowerCase().includes(q)) return false;

    const diff = daysDiff(item.due);
    if (state.quickFilter === "overdue") return isOverdue(item);
    if (state.quickFilter === "blocked") return item.status === "blocked";
    if (state.quickFilter === "client_review") return item.status === "client_review";
    if (state.quickFilter === "due_soon") return item.status !== "done" && diff >= 0 && diff <= 3;
    if (state.quickFilter === "done") return item.status === "done";
    return true;
  });
}

function renderKPIs(baseItems) {
  const counts = [
    { key: "overdue", label: "Overdue", val: baseItems.filter(isOverdue).length },
    { key: "blocked", label: "Blocked", val: baseItems.filter((i) => i.status === "blocked").length },
    { key: "client_review", label: "Waiting on Client", val: baseItems.filter((i) => i.status === "client_review").length },
    { key: "due_soon", label: "Due ≤ 3d", val: baseItems.filter((i) => i.status !== "done" && daysDiff(i.due) >= 0 && daysDiff(i.due) <= 3).length },
    { key: "done", label: "Done", val: baseItems.filter((i) => i.status === "done").length },
  ];

  el("kpi-strip").innerHTML = counts
    .map(
      (c) => `
      <button type="button" class="kpi ${state.quickFilter === c.key ? "active" : ""}" data-kpi="${c.key}">
        <span class="muted">${c.label}</span>
        <strong>${c.val}</strong>
      </button>`
    )
    .join("");
}

function renderRow(item) {
  const diff = daysDiff(item.due);
  const overdue = isOverdue(item);
  const dueText = overdue ? `${Math.abs(diff)}d late` : diff === 0 ? "Due today" : `Due in ${diff}d`;
  const waitTag = item.status === "client_review" ? "Waiting on client" : "Waiting on us";
  const cls = ["row", overdue ? "overdue" : "", item.status === "blocked" ? "blocked" : "", item.status === "done" ? "done" : ""].join(" ");

  return `
    <button type="button" class="${cls}" data-uid="${item._uid}">
      <div>
        <strong>${item.title}</strong>
        <div class="muted">${item.client} · ${item.brand} · ${(item.owners || []).join(", ")}</div>
      </div>
      <span class="badge">${waitTag}</span>
      <span class="badge">${item.status.replace("_", " ")} · ${dueText}</span>
    </button>`;
}

function render() {
  const rawItems = getActiveItems();
  renderKPIs(rawItems);

  const filtered = getFilteredItems();
  if (rawItems.length === 0) {
    el("board").innerHTML = `<div class="kpi"><strong>No work items</strong><p class="muted">Switch back to Normal or load data to inspect the tracker.</p></div>`;
    return;
  }

  const attention = filtered.filter((i) => i.status !== "done" && (isOverdue(i) || i.status === "blocked"));
  const clientWait = filtered.filter((i) => i.status === "client_review" && !isOverdue(i));
  const active = filtered.filter((i) => i.status !== "done" && i.status !== "client_review" && !isOverdue(i) && i.status !== "blocked");
  const done = filtered.filter((i) => i.status === "done");

  const groups = [
    { title: "Needs Attention (Overdue & Blocked)", items: attention, open: true },
    { title: "Waiting on Client", items: clientWait, open: true },
    { title: "Active & Upcoming", items: active, open: true },
    { title: "Done", items: done, open: state.showDone || state.quickFilter === "done" },
  ];

  el("board").innerHTML = groups
    .map((g) => {
      const body = g.open
        ? g.items.map(renderRow).join("") || `<p class="muted">Nothing in this group.</p>`
        : `<button type="button" class="btn ghost" id="toggle-done">Show ${g.items.length} completed items</button>`;
      return `<section class="group"><h2 class="group-title">${g.title} (${g.items.length})</h2>${body}</section>`;
    })
    .join("");
}

function openDrawer(item) {
  const owners = (item.owners || []).map((o) => state.people[o]?.name || o).join(", ");
  el("drawer-content").innerHTML = `
    <button type="button" class="btn" id="close-drawer-btn">Close</button>
    <h2>${item.title}</h2>
    <p class="muted">${item.id}${item._copy > 1 ? ` (copy #${item._copy})` : ""}</p>
    <p><strong>Client:</strong> ${item.client} (${item.brand})</p>
    <p><strong>Status:</strong> ${item.status} · <strong>Priority:</strong> ${item.priority}</p>
    <p><strong>Due:</strong> ${item.due}</p>
    <p><strong>Owners:</strong> ${owners}</p>
    <p><strong>Type:</strong> ${item.type}</p>
  `;
  el("drawer").classList.remove("hidden");
  el("close-drawer-btn").onclick = () => el("drawer").classList.add("hidden");
}

function bindEvents() {
  document.querySelectorAll("[data-state]").forEach((btn) => {
    btn.addEventListener("click", () => {
      state.datasetMode = btn.dataset.state;
      document.querySelectorAll("[data-state]").forEach((b) => b.classList.toggle("active", b === btn));
      render();
    });
  });

  el("theme-toggle").addEventListener("click", () => {
    const next = document.documentElement.dataset.theme === "dark" ? "light" : "dark";
    document.documentElement.dataset.theme = next;
    el("theme-toggle").textContent = next === "dark" ? "Light mode" : "Dark mode";
  });

  el("kpi-strip").addEventListener("click", (e) => {
    const card = e.target.closest("[data-kpi]");
    if (!card) return;
    state.quickFilter = state.quickFilter === card.dataset.kpi ? "all" : card.dataset.kpi;
    render();
  });

  el("search-input").addEventListener("input", (e) => { state.search = e.target.value; render(); });
  el("client-filter").addEventListener("change", (e) => { state.client = e.target.value; render(); });
  el("brand-filter").addEventListener("change", (e) => { state.brand = e.target.value; render(); });
  el("owner-filter").addEventListener("change", (e) => { state.owner = e.target.value; render(); });
  el("status-filter").addEventListener("change", (e) => { state.status = e.target.value; render(); });

  el("reset-filters").addEventListener("click", () => {
    state.quickFilter = "all"; state.search = ""; state.client = ""; state.brand = ""; state.owner = ""; state.status = "";
    ["search-input", "client-filter", "brand-filter", "owner-filter", "status-filter"].forEach((id) => (el(id).value = ""));
    render();
  });

  el("board").addEventListener("click", (e) => {
    if (e.target.id === "toggle-done") { state.showDone = true; render(); return; }
    const row = e.target.closest("[data-uid]");
    if (!row) return;
    const item = getActiveItems().find((i) => i._uid === row.dataset.uid);
    if (item) openDrawer(item);
  });

  el("drawer-close").addEventListener("click", () => el("drawer").classList.add("hidden"));
}

init();
