const gameId = new URLSearchParams(location.search).get("id");
const statusBox = document.querySelector("#player-status");
const stage = document.querySelector("#emulator-stage");
const gameContainer = document.querySelector("#game");
const fullscreenButton = document.querySelector("#fullscreen-button");
const clearMemoryButton = document.querySelector("#clear-player-memory");
const backButton = document.querySelector(".player-back");
const quickMenu = document.querySelector("#retro-quick-menu");
const quickMenuToggle = document.querySelector("#retro-quick-menu-toggle");
const quickMenuPanel = document.querySelector("#retro-quick-menu-panel");
const quickClearMemoryButton = document.querySelector("#retro-quick-clear-memory");
const quickHomeButton = document.querySelector("#retro-quick-home");

let loaderScript = null;
let memoryWasReleased = false;
let cleanupInProgress = false;

const isIOS = /iPhone|iPad|iPod/i.test(navigator.userAgent)
  || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);

function showError(message) {
  statusBox.classList.remove("hidden");
  statusBox.innerHTML = `
    <div style="font-size:44px">⚠️</div>
    <p>${message}</p>
    <a href="index.html" class="player-back">VOLTAR AO SITE</a>`;
}

function buildRomUrl(game) {
  const url = new URL(String(game.rom || ""), document.baseURI);
  const version = String(game.sha256 || game.bytes || game.adicionadoEm || "").trim();
  if (version) url.searchParams.set("retroplay_rom", version.slice(0, 24));
  return url.href;
}

// ROMs grandes (ex.: N64 de 32 MB) falham no iPhone quando baixadas de uma vez só.
// Acima deste tamanho o player baixa em partes pequenas, com novas tentativas,
// e entrega o arquivo pronto ao EmulatorJS.
const CHUNKED_ROM_MIN_BYTES = 16 * 1024 * 1024;
const ROM_CHUNK_BYTES = 4 * 1024 * 1024;
const ROM_CHUNK_ATTEMPTS = 4;

function showRomProgress(percent) {
  statusBox.classList.remove("hidden");
  statusBox.innerHTML = `
    <div class="loading-pixel"></div>
    <p>Baixando o jogo... ${percent}%</p>`;
}

async function fetchRomChunk(url, start, end) {
  let lastError = null;
  for (let attempt = 1; attempt <= ROM_CHUNK_ATTEMPTS; attempt += 1) {
    try {
      const response = await fetch(url, {
        headers: { Range: `bytes=${start}-${end}` },
        cache: "no-store"
      });
      if (response.status !== 206 && !response.ok) throw new Error(`Erro HTTP ${response.status}`);
      return { partial: response.status === 206, data: await response.arrayBuffer() };
    } catch (error) {
      lastError = error;
      await new Promise(resolve => window.setTimeout(resolve, 700 * attempt));
    }
  }
  throw lastError;
}

async function downloadRomInChunks(game, url) {
  const total = Number(game.bytes) || 0;
  const fileName = String(game.rom || "jogo").split("/").pop().split("?")[0] || "jogo";
  const parts = [];

  showRomProgress(0);
  for (let start = 0; start < total; start += ROM_CHUNK_BYTES) {
    const end = Math.min(start + ROM_CHUNK_BYTES, total) - 1;
    const chunk = await fetchRomChunk(url, start, end);

    // Servidor que ignora "Range" devolve o arquivo inteiro de uma vez.
    if (!chunk.partial) return new File([chunk.data], fileName, { type: "application/octet-stream" });
    if (chunk.data.byteLength !== end - start + 1) throw new Error("Parte da ROM veio incompleta.");

    parts.push(chunk.data);
    showRomProgress(Math.round(((end + 1) / total) * 100));
  }

  return new File(parts, fileName, { type: "application/octet-stream" });
}

// Opções do núcleo enviadas ao EmulatorJS. Um jogo pode trazer as suas em "opcoes" no games.json.
// Modo desempenho do N64: resolução interna nativa (4x menos pixels que o padrão)
// e efeitos gráficos pesados desligados, para aliviar a placa de vídeo do celular.
const N64_PERFORMANCE_OPTIONS = {
  "mupen64plus-43screensize": "320x240",
  "mupen64plus-FrameDuping": "True",
  "mupen64plus-EnableLegacyBlending": "True",
  "mupen64plus-EnableFragmentDepthWrite": "False",
  "mupen64plus-EnableLODEmulation": "False"
};

const GAME_CORE_OPTIONS = {
  "n64-003": N64_PERFORMANCE_OPTIONS
};

function buildCoreOptions(game) {
  const options = { ...(GAME_CORE_OPTIONS[game.id] || {}), ...(game.opcoes || {}) };
  return Object.keys(options).length ? options : null;
}

function numericGameId(text) {
  let hash = 0;
  for (let index = 0; index < text.length; index += 1) {
    hash = ((hash << 5) - hash + text.charCodeAt(index)) | 0;
  }
  return Math.abs(hash) || 1;
}

function fullscreenElement() {
  return document.fullscreenElement || document.webkitFullscreenElement || null;
}

function pseudoFullscreenActive() {
  return document.body.classList.contains("retro-pseudo-fullscreen");
}

function updateFullscreenButton() {
  const active = Boolean(fullscreenElement()) || pseudoFullscreenActive();
  fullscreenButton.textContent = active ? "SAIR" : "TELA CHEIA";
  fullscreenButton.setAttribute("aria-pressed", String(active));
}

function refreshEmulatorSize() {
  [80, 260, 620].forEach(delay => {
    window.setTimeout(() => window.dispatchEvent(new Event("resize")), delay);
  });
}

function enterPseudoFullscreen() {
  document.documentElement.classList.add("retro-pseudo-fullscreen");
  document.body.classList.add("retro-pseudo-fullscreen");
  window.scrollTo(0, 0);
  updateFullscreenButton();
  refreshEmulatorSize();
}

function exitPseudoFullscreen() {
  document.documentElement.classList.remove("retro-pseudo-fullscreen");
  document.body.classList.remove("retro-pseudo-fullscreen");
  updateFullscreenButton();
  refreshEmulatorSize();
}

async function enterRealFullscreen() {
  const request = stage.requestFullscreen || stage.webkitRequestFullscreen;
  if (typeof request !== "function") return false;

  try {
    const result = request.call(stage, { navigationUI: "hide" });
    if (result && typeof result.then === "function") await result;

    // Alguns Safaris antigos expõem o método, mas não entram de fato.
    await new Promise(resolve => window.setTimeout(resolve, 180));
    return Boolean(fullscreenElement());
  } catch (error) {
    console.warn("Tela cheia real indisponível.", error);
    return false;
  }
}

async function exitRealFullscreen() {
  const exit = document.exitFullscreen || document.webkitExitFullscreen;
  if (typeof exit !== "function") return;
  const result = exit.call(document);
  if (result && typeof result.then === "function") await result;
}

async function toggleFullscreen() {
  if (pseudoFullscreenActive()) {
    exitPseudoFullscreen();
    return;
  }

  if (fullscreenElement()) {
    await exitRealFullscreen();
    return;
  }

  const entered = await enterRealFullscreen();
  if (!entered) enterPseudoFullscreen();
}

function callEmulatorStopMethod() {
  const emulator = window.EJS_emulator;
  if (!emulator) return;

  for (const methodName of ["exit", "stop", "destroy", "unload"]) {
    try {
      if (typeof emulator[methodName] === "function") {
        emulator[methodName]();
        break;
      }
    } catch (error) {
      console.warn(`Não foi possível executar ${methodName} no emulador.`, error);
    }
  }
}

function releaseMediaElements() {
  document.querySelectorAll("#game audio, #game video").forEach(media => {
    try { media.pause(); } catch (error) {}
    media.removeAttribute("src");
    try { media.load(); } catch (error) {}
  });
}

function clearEJSReferences() {
  const names = [
    "EJS_player", "EJS_core", "EJS_gameUrl", "EJS_biosUrl",
    "EJS_pathtodata", "EJS_gameName", "EJS_gameID", "EJS_emulator",
    "EJS_ready", "EJS_onGameStart", "EJS_onExit",
    "EJS_startOnLoaded", "EJS_startButtonName", "EJS_alignStartButton", "EJS_backgroundColor"
  ];

  names.forEach(name => {
    try { window[name] = null; } catch (error) {}
    try { delete window[name]; } catch (error) {}
  });
}

async function saveBeforeLeaving() {
  try { await window.RetroPlayAutoSave?.stopAndSave(); } catch (error) { console.warn(error); }
}


function releaseEmulatorMemory(showBlackScreen = true) {
  if (memoryWasReleased || cleanupInProgress) return;
  cleanupInProgress = true;

  callEmulatorStopMethod();
  releaseMediaElements();

  if (loaderScript) {
    loaderScript.remove();
    loaderScript = null;
  }

  gameContainer.replaceChildren();
  clearEJSReferences();
  try { performance.clearResourceTimings(); } catch (error) {}
  try { sessionStorage.removeItem("retroplay-rom-em-memoria"); } catch (error) {}

  if (showBlackScreen) {
    document.body.classList.add("memory-cleared");
    statusBox.classList.add("hidden");
    stage.setAttribute("aria-label", "Memória do jogo limpa");
  }

  memoryWasReleased = true;
  cleanupInProgress = false;
}

function setQuickMenuOpen(open) {
  if (!quickMenuPanel || !quickMenuToggle) return;
  quickMenuPanel.hidden = !open;
  quickMenu.classList.toggle("open", open);
  quickMenuToggle.setAttribute("aria-expanded", String(open));
}

function closeQuickMenu() {
  setQuickMenuOpen(false);
}

async function clearMemoryAndOpenBlackScreen() {
  closeQuickMenu();
  if (clearMemoryButton) {
    clearMemoryButton.disabled = true;
    clearMemoryButton.textContent = "SALVANDO...";
  }
  if (quickClearMemoryButton) {
    quickClearMemoryButton.disabled = true;
    quickClearMemoryButton.textContent = "SALVANDO...";
  }
  await saveBeforeLeaving();
  releaseEmulatorMemory(true);
  location.replace("limpar.html");
}

async function openMainMenu() {
  closeQuickMenu();
  if (quickHomeButton) {
    quickHomeButton.disabled = true;
    quickHomeButton.textContent = "SALVANDO...";
  }
  await saveBeforeLeaving();
  releaseEmulatorMemory(true);
  location.replace("index.html");
}

async function startPlayer() {
  if (!gameId) {
    showError("Nenhum jogo foi selecionado.");
    return;
  }

  try {
    const response = await fetch("./dados/games.json", { cache: "no-store" });
    if (!response.ok) throw new Error(`Erro HTTP ${response.status}`);

    const games = await response.json();
    const game = games.find(item => item.id === gameId);

    if (!game) {
      showError("Este jogo não foi encontrado no games.json.");
      return;
    }

    document.title = `${game.nome} — RetroPlay`;
    document.querySelector("#player-title").textContent = game.nome;
    document.querySelector("#player-console").textContent = game.console;

    // Player padrão em todos os consoles.
    // As skins personalizadas de Game Boy Advance e Game Boy Color foram removidas.
    // O menu cristal e os controles nativos do EmulatorJS continuam funcionando normalmente.
    const isPortraitMobile = window.matchMedia("(orientation: portrait) and (max-width: 760px)").matches;
    document.body.classList.remove("retro-console-gbc", "retro-console-gba");
    document.querySelectorAll(".retro-gbc-skin, .retro-gba-skin").forEach(skin => skin.remove());
    try { sessionStorage.setItem("retroplay-rom-em-memoria", game.id); } catch (error) {}

    window.EJS_player = "#game";
    window.EJS_core = game.core;
    let romSource = buildRomUrl(game);
    if (Number(game.bytes) >= CHUNKED_ROM_MIN_BYTES) {
      try {
        romSource = await downloadRomInChunks(game, romSource);
      } catch (error) {
        // Se o download em partes falhar, o EmulatorJS tenta o download direto.
        console.warn("Download em partes falhou; usando o download direto.", error);
      }
    }
    window.EJS_gameUrl = romSource;
    window.EJS_pathtodata = "https://cdn.emulatorjs.org/stable/data/";
    // iPhone/Safari: quando o player é aberto diretamente por NFC, o iOS pode
    // bloquear a inicialização automática por falta de uma interação do usuário.
    // No iPhone mostramos o botão nativo do EmulatorJS para liberar a execução
    // com um toque. Android continua iniciando automaticamente no modo vertical.
    const iosNeedsUserGesture = isIOS && isPortraitMobile;
    window.EJS_startOnLoaded = isPortraitMobile && !iosNeedsUserGesture;
    window.EJS_startButtonName = iosNeedsUserGesture ? "TOQUE PARA INICIAR" : "JOGAR";
    window.EJS_alignStartButton = "center";
    window.EJS_backgroundColor = "#000000";
    window.EJS_gameName = game.nome;
    window.EJS_gameID = numericGameId(game.id);
    window.EJS_disableAutoUnload = false;
    // N64 Safe Mode: desativa o ciclo interno frequente durante a partida.
    const isN64Game = String(game.core || '').toLowerCase() === 'n64'
      || String(game.console || '').toLowerCase().includes('nintendo 64');
    window.EJS_fixedSaveInterval = isN64Game ? 86400000 : 10000;

    const coreOptions = buildCoreOptions(game);
    if (coreOptions) window.EJS_defaultOptions = coreOptions;

    // Cloud 3.1: N64 sem autosave periódico; salva somente ao sair.
    await window.RetroPlayAutoSave?.prepare(game);

    window.EJS_ready = () => {
      statusBox.classList.add("hidden");
      refreshEmulatorSize();
    };

    window.EJS_onGameStart = () => {
      statusBox.classList.add("hidden");
      refreshEmulatorSize();
      window.RetroPlayAutoSave?.start();
      window.RetroPlayStats?.recordGameStarted(game).catch(error => {
        console.warn("Não foi possível registrar o jogo na conta.", error);
      });
      window.dispatchEvent(new CustomEvent("retroplay:emulator-ready"));
    };

    window.EJS_onExit = async () => {
      if (cleanupInProgress) return;
      await saveBeforeLeaving();
      releaseEmulatorMemory(true);
    };

    if (game.bios) window.EJS_biosUrl = game.bios;

    loaderScript = document.createElement("script");
    loaderScript.src = "https://cdn.emulatorjs.org/stable/data/loader.js";
    loaderScript.async = true;
    loaderScript.onload = () => {
      statusBox.classList.add("hidden");
      refreshEmulatorSize();
    };
    loaderScript.onerror = () => showError("Não foi possível carregar o EmulatorJS. Verifique sua internet.");
    document.body.appendChild(loaderScript);
  } catch (error) {
    console.error(error);
    showError("O catálogo não carregou. Verifique o arquivo dados/games.json.");
  }
}

fullscreenButton.addEventListener("click", toggleFullscreen);
clearMemoryButton.addEventListener("click", clearMemoryAndOpenBlackScreen);

quickMenuToggle?.addEventListener("click", event => {
  event.preventDefault();
  event.stopPropagation();
  setQuickMenuOpen(Boolean(quickMenuPanel?.hidden));
});

quickMenuPanel?.addEventListener("click", event => event.stopPropagation());
quickClearMemoryButton?.addEventListener("click", clearMemoryAndOpenBlackScreen);
quickHomeButton?.addEventListener("click", openMainMenu);

document.addEventListener("pointerdown", event => {
  if (!quickMenu?.classList.contains("open")) return;
  if (!quickMenu.contains(event.target)) closeQuickMenu();
});

document.addEventListener("keydown", event => {
  if (event.key === "Escape") closeQuickMenu();
});

backButton.addEventListener("click", async event => {
  event.preventDefault();
  backButton.textContent = "SALVANDO...";
  await saveBeforeLeaving();
  releaseEmulatorMemory(true);
  location.replace("index.html");
});

document.addEventListener("fullscreenchange", () => {
  updateFullscreenButton();
  refreshEmulatorSize();
});

document.addEventListener("webkitfullscreenchange", () => {
  updateFullscreenButton();
  refreshEmulatorSize();
});

window.addEventListener("orientationchange", refreshEmulatorSize);
window.addEventListener("resize", updateFullscreenButton);
if (window.visualViewport) window.visualViewport.addEventListener("resize", refreshEmulatorSize);

window.addEventListener("pagehide", () => releaseEmulatorMemory(false));
window.addEventListener("beforeunload", () => releaseEmulatorMemory(false));

window.addEventListener("pageshow", event => {
  if (event.persisted && memoryWasReleased) location.replace("index.html");
});

updateFullscreenButton();
startPlayer();


// Player isolado: menu compacto para deixar somente o jogo visível.
const isolatedMenuToggle = document.querySelector("#isolated-menu-toggle");
const isolatedActions = document.querySelector("#isolated-actions");

isolatedMenuToggle?.addEventListener("click", () => {
  const open = isolatedActions?.classList.toggle("open");
  isolatedMenuToggle.setAttribute("aria-expanded", String(Boolean(open)));
});

isolatedActions?.addEventListener("click", event => {
  if (event.target?.tagName === "BUTTON" && event.target?.id !== "cloud-load-save") {
    isolatedActions.classList.remove("open");
    isolatedMenuToggle?.setAttribute("aria-expanded", "false");
  }
});
