// RetroPlay — home em estilo streaming (Interface Streaming 1.0)

const SYSTEMS = [
  { name: "SNES", chip: "SNES", badge: "SNES", title: "Super Nintendo" },
  { name: "NES", chip: "NES", badge: "NES", title: "Nintendo (NES)" },
  { name: "Game Boy", chip: "Game Boy", badge: "GB", title: "Game Boy" },
  { name: "Game Boy Color", chip: "GB Color", badge: "GBC", title: "Game Boy Color" },
  { name: "Game Boy Advance", chip: "GBA", badge: "GBA", title: "Game Boy Advance" },
  { name: "Nintendo 64", chip: "N64", badge: "N64", title: "Nintendo 64" },
  { name: "Arcade", chip: "Arcade", badge: "ARCADE", title: "Arcade" },
  { name: "Neo Geo", chip: "Neo Geo", badge: "NEO GEO", title: "Neo Geo" }
];

const ROW_LIMIT = 16;

const state = {
  games: [],
  console: "Todos",
  query: "",
  sort: "recentes",
  favoritesOnly: false,
  showAll: location.hash === "#biblioteca",
  featuredGame: null,
  favorites: new Set(JSON.parse(localStorage.getItem("retroplay-favorites") || "[]"))
};

const elements = {
  hero: document.querySelector("#hero"),
  grid: document.querySelector("#games-grid"),
  gridView: document.querySelector("#grid-view"),
  gridTitle: document.querySelector("#grid-title"),
  rows: document.querySelector("#rows"),
  consoleButtons: document.querySelector("#console-buttons"),
  count: document.querySelector("#games-count"),
  search: document.querySelector("#search-input"),
  sort: document.querySelector("#sort-select"),
  empty: document.querySelector("#empty-state"),
  emptyTitle: document.querySelector("#empty-title"),
  emptyText: document.querySelector("#empty-text"),
  featuredTitle: document.querySelector("#featured-title"),
  featuredMeta: document.querySelector("#featured-meta"),
  featuredDesc: document.querySelector("#featured-desc"),
  featuredBanner: document.querySelector("#featured-banner"),
  featuredCover: document.querySelector("#featured-cover"),
  featuredPlay: document.querySelector("#featured-play"),
  featuredFav: document.querySelector("#featured-fav"),
  featuredFavLabel: document.querySelector("#featured-fav-label"),
  favoritesTop: document.querySelector("#favorites-top"),
  navHome: document.querySelector('[data-nav="home"]'),
  navGames: document.querySelector('[data-nav="games"]')
};

function escapeHtml(value = "") {
  return String(value)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll('"', "&quot;")
    .replaceAll("'", "&#039;");
}

function systemOf(consoleName) {
  return SYSTEMS.find(system => system.name === consoleName);
}

function placeholderCover(title) {
  const safeTitle = escapeHtml(title).slice(0, 20);
  const svg = `<svg xmlns="http://www.w3.org/2000/svg" width="600" height="800">
    <rect width="100%" height="100%" fill="#1c1c26"/>
    <rect x="250" y="250" width="100" height="70" rx="22" fill="none" stroke="#8b5cf6" stroke-width="10"/>
    <text x="300" y="420" text-anchor="middle" fill="#f2f1f7" font-family="sans-serif" font-size="40" font-weight="bold">${safeTitle}</text>
    <text x="300" y="470" text-anchor="middle" fill="#77758a" font-family="sans-serif" font-size="24">Sem capa</text>
  </svg>`;
  return `data:image/svg+xml;charset=UTF-8,${encodeURIComponent(svg)}`;
}

function byNewest(a, b) {
  return Number(b.ordem || 0) - Number(a.ordem || 0);
}

function isBrowsing() {
  return state.showAll || state.favoritesOnly || state.console !== "Todos" || state.query.trim() !== "";
}

async function loadCatalog() {
  try {
    const response = await fetch("./dados/games.json", { cache: "no-cache" });
    if (!response.ok) throw new Error(`Erro HTTP ${response.status}`);
    const data = await response.json();
    if (!Array.isArray(data)) throw new Error("games.json não contém uma lista.");
    state.games = data;
    renderFeatured();
    renderAll();
  } catch (error) {
    console.error(error);
    elements.rows.innerHTML = `
      <div class="rp-notice">
        <strong>O catálogo não carregou.</strong><br>
        Verifique se <code>dados/games.json</code> existe e se não há vírgula ou chave fora do lugar.
      </div>`;
  }
}

function renderAll() {
  const browsing = isBrowsing();
  elements.hero.classList.toggle("hidden", browsing);
  elements.rows.classList.toggle("hidden", browsing);
  elements.gridView.classList.toggle("hidden", !browsing);
  elements.favoritesTop.classList.toggle("active", state.favoritesOnly);
  elements.favoritesTop.setAttribute("aria-pressed", String(state.favoritesOnly));
  elements.navHome.classList.toggle("active", !browsing);
  elements.navGames.classList.toggle("active", browsing);

  renderConsoleButtons();
  if (browsing) renderGrid();
  else renderRows();
  syncFeaturedFavorite();
}

function renderConsoleButtons() {
  const chips = [{ name: "Todos", chip: "Todos", amount: state.games.length }];
  SYSTEMS.forEach(system => {
    const amount = state.games.filter(game => game.console === system.name).length;
    if (amount) chips.push({ ...system, amount });
  });

  elements.consoleButtons.innerHTML = chips.map(chip => `
    <button class="rp-chip ${!state.favoritesOnly && state.console === chip.name ? "active" : ""}"
            type="button"
            data-console="${escapeHtml(chip.name)}">
      ${escapeHtml(chip.chip)} <small>${chip.amount}</small>
    </button>`).join("");
}

function cardHtml(game) {
  const system = systemOf(game.console);
  const favorite = state.favorites.has(game.id);
  const details = [game.genero, game.ano].filter(Boolean).join(" · ") || "Jogo clássico";

  return `
    <article class="rp-card">
      <a class="rp-card-link" href="player.html?id=${encodeURIComponent(game.id)}" aria-label="Jogar ${escapeHtml(game.nome)}">
        <div class="rp-poster">
          <img class="rp-poster-bg" src="${escapeHtml(game.capa || "")}" alt="" aria-hidden="true"
               loading="lazy" decoding="async" onerror="this.remove()">
          <img src="${escapeHtml(game.capa || "")}" alt="Capa de ${escapeHtml(game.nome)}"
               loading="lazy" decoding="async" width="300" height="400"
               onerror="this.onerror=null;this.src='${placeholderCover(game.nome)}'">
          <span class="rp-badge">${escapeHtml(system?.badge || game.console || "Retrô")}</span>
          <span class="rp-play" aria-hidden="true">▶</span>
        </div>
        <h3>${escapeHtml(game.nome)}</h3>
        <p>${escapeHtml(details)}</p>
      </a>
      <button class="rp-fav ${favorite ? "active" : ""}" type="button"
              data-favorite="${escapeHtml(game.id)}"
              aria-pressed="${favorite}"
              aria-label="${favorite ? "Remover dos favoritos" : "Favoritar"}: ${escapeHtml(game.nome)}">★</button>
    </article>`;
}

function rowHtml(title, list, seeAttribute) {
  if (!list.length) return "";
  return `
    <section class="rp-row">
      <div class="rp-row-head">
        <h2>${escapeHtml(title)}</h2>
        <button class="rp-link" type="button" ${seeAttribute}>Ver todos ›</button>
      </div>
      <div class="rp-row-wrap">
        <button class="rp-arrow prev" type="button" data-scroll="-1" aria-label="Voltar a fileira">‹</button>
        <div class="rp-scroller">${list.slice(0, ROW_LIMIT).map(cardHtml).join("")}</div>
        <button class="rp-arrow next" type="button" data-scroll="1" aria-label="Avançar a fileira">›</button>
      </div>
    </section>`;
}

function renderRows() {
  const newest = [...state.games].sort(byNewest);
  const favorites = newest.filter(game => state.favorites.has(game.id));

  const classics = newest.filter(game => !game.homebrew);
  let html = rowHtml("Adicionados recentemente", classics.length ? classics : newest, "data-see-all");
  html += rowHtml("Seus favoritos", favorites, "data-see-favorites");

  // Jogos originais primeiro; os homebrew ficam em fileiras próprias, por console.
  SYSTEMS.forEach(system => {
    const list = classics.filter(game => game.console === system.name);
    html += rowHtml(system.title, list, `data-console="${escapeHtml(system.name)}"`);
  });
  SYSTEMS.forEach(system => {
    const list = newest.filter(game => game.homebrew && game.console === system.name);
    html += rowHtml(`Homebrew · ${system.title}`, list, `data-console="${escapeHtml(system.name)}"`);
  });

  elements.rows.innerHTML = html;
}

function filteredGames() {
  const term = state.query.trim().toLocaleLowerCase("pt-BR");

  const result = state.games.filter(game => {
    const byConsole = state.console === "Todos" || game.console === state.console;
    const searchable = `${game.nome} ${game.console} ${game.genero || ""} ${game.descricao || ""}`
      .toLocaleLowerCase("pt-BR");
    const bySearch = !term || searchable.includes(term);
    const byFavorite = !state.favoritesOnly || state.favorites.has(game.id);
    return byConsole && bySearch && byFavorite;
  });

  if (state.sort === "nome") result.sort((a, b) => a.nome.localeCompare(b.nome, "pt-BR"));
  else if (state.sort === "ano") result.sort((a, b) => Number(b.ano || 0) - Number(a.ano || 0));
  else result.sort((a, b) => Number(Boolean(a.homebrew)) - Number(Boolean(b.homebrew)) || byNewest(a, b));

  return result;
}

function renderGrid() {
  const list = filteredGames();
  const term = state.query.trim();

  let title = "Todos os jogos";
  if (state.favoritesOnly) title = "Seus favoritos";
  else if (state.console !== "Todos") title = systemOf(state.console)?.title || state.console;
  if (term) title = `Resultados para “${term}”`;

  elements.gridTitle.textContent = title;
  elements.count.textContent = `${list.length} ${list.length === 1 ? "jogo" : "jogos"}`;
  elements.grid.innerHTML = list.map(cardHtml).join("");
  elements.empty.classList.toggle("hidden", list.length !== 0);

  if (state.favoritesOnly && !term) {
    elements.emptyTitle.textContent = "Você ainda não tem favoritos";
    elements.emptyText.textContent = "Toque na estrela de um jogo para guardá-lo aqui.";
  } else {
    elements.emptyTitle.textContent = "Nenhum jogo encontrado";
    elements.emptyText.textContent = "Escolha outro console ou faça uma nova busca.";
  }
}

function pickFeaturedGame() {
  if (!state.games.length) return null;

  const previousId = sessionStorage.getItem("retroplay-last-featured-game");
  const classics = state.games.filter(game => !game.homebrew);
  const base = classics.length ? classics : state.games;
  const available = base.filter(game => game.id !== previousId);
  const pool = available.length ? available : base;
  const game = pool[Math.floor(Math.random() * pool.length)];

  sessionStorage.setItem("retroplay-last-featured-game", game.id);
  return game;
}

function showHeroImage(source, name) {
  elements.featuredBanner.src = source;
  elements.featuredCover.src = source;
  elements.featuredCover.alt = `Capa de ${name}`;
  requestAnimationFrame(() => {
    elements.featuredBanner.classList.add("ready");
    elements.featuredCover.classList.add("ready");
  });
}

function renderFeatured() {
  const game = state.featuredGame || pickFeaturedGame();
  if (!game) return;
  state.featuredGame = game;

  elements.featuredTitle.textContent = game.nome;
  elements.featuredMeta.textContent = [game.console, game.ano, game.genero].filter(Boolean).join(" · ");
  elements.featuredDesc.textContent = game.descricao || "Jogo clássico disponível no RetroPlay.";
  elements.featuredPlay.href = `player.html?id=${encodeURIComponent(game.id)}`;
  elements.featuredPlay.classList.remove("disabled");

  const cover = new Image();
  cover.onload = () => showHeroImage(cover.src, game.nome);
  cover.onerror = () => showHeroImage(placeholderCover(game.nome), game.nome);
  cover.src = game.capa || placeholderCover(game.nome);

  syncFeaturedFavorite();
}

function syncFeaturedFavorite() {
  const game = state.featuredGame;
  if (!game) return;
  const favorite = state.favorites.has(game.id);
  elements.featuredFav.classList.toggle("active", favorite);
  elements.featuredFav.setAttribute("aria-pressed", String(favorite));
  elements.featuredFavLabel.textContent = favorite ? "Nos favoritos" : "Favoritar";
}

function toggleFavorite(id) {
  if (state.favorites.has(id)) state.favorites.delete(id);
  else state.favorites.add(id);

  localStorage.setItem("retroplay-favorites", JSON.stringify([...state.favorites]));
  renderAll();
}

function browse(changes) {
  Object.assign(state, { console: "Todos", favoritesOnly: false, showAll: false }, changes);
  renderAll();
  window.scrollTo({ top: 0, behavior: "smooth" });
}

function goHome() {
  state.query = "";
  elements.search.value = "";
  history.replaceState(null, "", location.pathname + location.search);
  browse({});
}

document.addEventListener("click", event => {
  const favorite = event.target.closest("[data-favorite]");
  if (favorite) {
    event.preventDefault();
    toggleFavorite(favorite.dataset.favorite);
    return;
  }

  const consoleButton = event.target.closest("[data-console]");
  if (consoleButton) {
    browse({ console: consoleButton.dataset.console });
    return;
  }

  if (event.target.closest("[data-see-all]")) {
    browse({ showAll: true });
    return;
  }

  if (event.target.closest("[data-see-favorites]")) {
    browse({ favoritesOnly: true });
    return;
  }

  const arrow = event.target.closest("[data-scroll]");
  if (arrow) {
    const scroller = arrow.parentElement.querySelector(".rp-scroller");
    scroller.scrollBy({ left: Number(arrow.dataset.scroll) * scroller.clientWidth * 0.85, behavior: "smooth" });
    return;
  }

  const menu = document.querySelector(".rp-menu[open]");
  if (menu && !menu.contains(event.target)) menu.removeAttribute("open");
});

elements.navHome.addEventListener("click", event => {
  event.preventDefault();
  goHome();
});

elements.navGames.addEventListener("click", event => {
  event.preventDefault();
  browse({ showAll: true });
});

document.querySelector(".rp-brand").addEventListener("click", event => {
  event.preventDefault();
  goHome();
});

elements.search.addEventListener("input", () => {
  state.query = elements.search.value;
  renderAll();
});

elements.sort.addEventListener("change", () => {
  state.sort = elements.sort.value;
  renderGrid();
});

elements.favoritesTop.addEventListener("click", () => {
  browse({ favoritesOnly: !state.favoritesOnly });
});

elements.featuredFav.addEventListener("click", () => {
  if (state.featuredGame) toggleFavorite(state.featuredGame.id);
});

document.querySelector("#refresh-site").addEventListener("click", () => location.reload());

document.querySelector("#clear-memory").addEventListener("click", () => {
  document.body.classList.add("memory-clearing");
  try { sessionStorage.removeItem("retroplay-rom-em-memoria"); } catch (error) {}
  requestAnimationFrame(() => location.assign("limpar.html"));
});

window.addEventListener("pageshow", event => {
  if (event.persisted && state.games.length) renderAll();
});

if ("serviceWorker" in navigator) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("./service-worker.js").catch(error => {
      console.warn("Cache offline indisponível:", error);
    });
  }, { once: true });
}

loadCatalog();
