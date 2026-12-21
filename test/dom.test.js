"use strict";
/* Поведение src/core.js на странице: скрипт запускается в jsdom так же, как
   контент-скрипт, а API сайта подменяется моком fetch. */
const test = require("node:test");
const assert = require("node:assert/strict");
const fs = require("fs");
const path = require("path");
const { JSDOM, VirtualConsole } = require("jsdom");

const CODE = fs.readFileSync(path.join(__dirname, "..", "src", "core.js"), "utf8");

function setup(body, routes = {}, prepare = () => {}) {
  const dom = new JSDOM(`<!doctype html><html><head></head><body>${body}</body></html>`, {
    url: "https://www.songsterr.com/a/wsa/song-tab-s1",
    pretendToBeVisual: true,
    runScripts: "outside-only",
    virtualConsole: new VirtualConsole(), // CSS с :has jsdom разбирает с предупреждениями
  });
  const { window } = dom;
  const calls = [];

  window.fetch = async (url, opts = {}) => {
    const method = opts.method || "GET";
    calls.push(`${method} ${url}`);
    const route = routes[`${method} ${url}`] ?? routes[method] ?? { status: 404 };
    const { status = 200, json = null } = typeof route === "function" ? route() : route;
    return { ok: status >= 200 && status < 300, status, json: async () => json };
  };

  prepare(window);
  window.eval(CODE);
  return { window, document: window.document, calls };
}

// дождаться rAF-обработки мутаций и промисов fetch
const settle = (window) =>
  new Promise((resolve) => window.requestAnimationFrame(() => setTimeout(resolve, 0)))
    .then(() => new Promise((resolve) => setTimeout(resolve, 0)))
    .then(() => new Promise((resolve) => window.requestAnimationFrame(() => setTimeout(resolve, 0))));

const SEARCH = `
  <div id="panel-search">
    <a href="/a/wsa/one-tab-s1"><div>One</div></a>
    <a href="/a/wsa/two-tab-s2t3"><div>Two</div></a>
    <a href="/a/wsa/some-artist-tabs-a7"><div>Artist</div></a>
  </div>`;

test("звёздочки в поиске отражают избранное", async () => {
  const { window, document, calls } = setup(SEARCH, { "GET /api/favorites": { json: [{ songId: 2 }] } });
  await settle(window);

  const stars = [...document.querySelectorAll("#panel-search .fx-star")];
  assert.equal(stars.length, 2, "у строки артиста звёздочки нет");
  assert.equal(stars[0].getAttribute("aria-pressed"), "false");
  assert.equal(stars[1].getAttribute("aria-pressed"), "true");
  assert.deepEqual(calls, ["GET /api/favorites"]);
});

test("клик по звёздочке добавляет в избранное и не открывает таб", async () => {
  const { window, document, calls } = setup(SEARCH, {
    "GET /api/favorites": { json: [{ songId: 2 }] },
    PUT: { status: 200 },
    DELETE: { status: 204 },
  });
  await settle(window);

  let opened = 0;
  document.querySelectorAll("#panel-search a").forEach((a) => a.addEventListener("click", () => opened++));

  const [star1, star2] = document.querySelectorAll("#panel-search .fx-star");
  const click = new window.MouseEvent("click", { bubbles: true, cancelable: true });
  star1.dispatchEvent(click);
  await settle(window);

  assert.equal(opened, 0);
  assert.ok(click.defaultPrevented, "переход по ссылке отменён");
  assert.equal(star1.getAttribute("aria-pressed"), "true");
  assert.ok(calls.includes("PUT /api/favorites/1"));

  star2.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await settle(window);
  assert.equal(star2.getAttribute("aria-pressed"), "false");
  assert.ok(calls.includes("DELETE /api/favorites/2"));
});

test("ошибка API откатывает звёздочку", async () => {
  const { window, document } = setup(SEARCH, {
    "GET /api/favorites": { json: [] },
    PUT: { status: 500 },
  });
  window.console.warn = () => {};
  await settle(window);

  const star = document.querySelector("#panel-search .fx-star");
  star.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await settle(window);

  assert.equal(star.getAttribute("aria-pressed"), "false");
  assert.equal(star.hasAttribute("aria-busy"), false);
});

test("без входа (401) звёздочек нет", async () => {
  const { window, document } = setup(SEARCH, { "GET /api/favorites": { status: 401 } });
  await settle(window);
  assert.equal(document.querySelectorAll(".fx-star").length, 0);
});

test("избранное перечитывается при каждом открытии поиска", async () => {
  const { window, document, calls } = setup("", { "GET /api/favorites": { json: [] } });
  await settle(window);
  assert.deepEqual(calls, []);

  for (let i = 0; i < 2; i++) {
    document.body.insertAdjacentHTML("beforeend", SEARCH);
    await settle(window);
    document.getElementById("panel-search").remove();
    await settle(window);
  }
  assert.deepEqual(calls, ["GET /api/favorites", "GET /api/favorites"]);
});

test("окно скорости не закрывается кликом мимо: атрибут-исключение на <html>", async () => {
  const { window, document } = setup("");
  const root = document.documentElement;

  document.body.insertAdjacentHTML("beforeend", '<div role="dialog" data-tab-control="speed">Speed</div>');
  await settle(window);
  assert.equal(root.getAttribute("data-floating-direction"), "fx-pin");

  document.querySelector('[data-tab-control="speed"]').remove();
  await settle(window);
  assert.equal(root.hasAttribute("data-floating-direction"), false);
});

test("чужой data-floating-direction на <html> не трогаем", async () => {
  const { window, document } = setup("");
  const root = document.documentElement;
  root.setAttribute("data-floating-direction", "up");

  document.body.insertAdjacentHTML("beforeend", '<div data-tab-control="speed"></div>');
  await settle(window);
  document.querySelector('[data-tab-control="speed"]').remove();
  await settle(window);

  assert.equal(root.getAttribute("data-floating-direction"), "up");
});

test("док: разделители между группами кнопок", async () => {
  const ids = ["c-play", "c-loop", "c-solo", "c-transpose", "c-export", "c-settings"];
  const items = ids.map((id) => `<div id="${id}" class="idrtTa_item"></div>`).join("");
  const { window, document } = setup(`<aside id="controls"><div class="idrtTa_controls">${items}</div></aside>`);
  await settle(window);

  const seps = [...document.querySelectorAll(".idrtTa_controls > .fx-sep")].map((s) => s.style.order);
  assert.deepEqual(seps, ["10", "20"], "группа без первой кнопки (микшера) — разделитель всё равно есть");
});

test("окна дока встают над настоящей высотой дока, даже если он перенёсся во второй ряд", async () => {
  let notify = null;
  const prepare = (window) => {
    window.ResizeObserver = class {
      constructor(cb) { notify = cb; }
      observe() {}
      disconnect() {}
    };
  };
  const { window, document } = setup('<aside id="controls"><div class="idrtTa_controls"></div></aside>', {}, prepare);
  await settle(window);
  const bar = document.querySelector(".idrtTa_controls");
  Object.defineProperty(bar, "offsetHeight", { configurable: true, get: () => 118 });
  notify([]);
  assert.equal(document.documentElement.style.getPropertyValue("--fx-dock-h"), "118px");

  const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  assert.match(css, /--panel-bottom: calc\(var\(--dock-bottom\) \+ var\(--fx-dock-h, var\(--dock-height\)\)/);
});

test("смена хэша на сайте: классы находятся заново, CSS пересобирается", async () => {
  const { window, document } = setup(
    '<aside id="controls"><div class="NEWdck_controlsCard"><div class="NEWdck_controls"></div></div></aside>'
  );
  window.console.info = () => {};
  await settle(window);

  const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  assert.match(css, /#controls \.NEWdck_controls \{/);
  assert.doesNotMatch(css, /idrtTa_controls \{/);
});

test("окно из слоя попапов дока (Download) встаёт как окно дока — над доком", async () => {
  const { window, document } = setup('<div class="idrtTa_viewportHost idrtTa_popupsLayer"></div>');
  const rect = window.HTMLElement.prototype.getBoundingClientRect;
  window.HTMLElement.prototype.getBoundingClientRect = function () {
    return this.style.position === "fixed" ? { ...rect.call(this), width: 360 } : rect.call(this);
  };
  await settle(window);

  document.querySelector(".idrtTa_popupsLayer").innerHTML =
    '<div><div class="NxM00W_root" style="position: fixed"><div role="dialog">Choose file format</div></div></div>';
  await settle(window);

  assert.equal(document.querySelector(".NxM00W_root").getAttribute("data-fixpopup"), "1");
  assert.equal(document.querySelector("[role=dialog]").hasAttribute("data-fixpopup"), false);
});

// Кнопка скорости в разметке сайта и подмена Resource Timing: entries — уже загруженные
// ресурсы, emit(url) — новый ресурс через PerformanceObserver
const SPEED = (label) => `
  <div id="c-speed"><button id="control-speed" aria-label="${label}"><div class="x_speed">
    <svg class="x_icon"><use href="/static/controls-sprite.svg#speed"></use></svg><text>${label}</text>
  </div></button></div>`;
const PART = (song, rev) => `https://cdn.example.net/${song}/${rev}/v0-abc/0.json`;

function withTiming(entries) {
  const timing = {};
  timing.prepare = (window) => {
    window.performance.getEntriesByType = (type) => (type === "resource" ? entries.map((name) => ({ name })) : []);
    window.PerformanceObserver = class {
      constructor(cb) { timing.emit = (name) => cb({ getEntries: () => [{ name }] }); }
      observe() {}
    };
  };
  return timing;
}

test("кнопка скорости: темп из JSON партии с учётом скорости", async () => {
  const timing = withTiming([PART(1, 10)]);
  const { window, document, calls } = setup(
    SPEED("Speed 100%"),
    { [`GET ${PART(1, 10)}`]: { json: { automations: { tempo: [{ measure: 0, position: 0, bpm: 123, type: 4 }] } } } },
    timing.prepare
  );
  await settle(window);

  const box = document.querySelector("#control-speed .x_speed");
  assert.equal(box.getAttribute("data-fx-bpm"), "123");
  assert.deepEqual(calls, [`GET ${PART(1, 10)}`]);

  document.getElementById("control-speed").setAttribute("aria-label", "Speed 50%");
  await settle(window);
  assert.equal(box.getAttribute("data-fx-bpm"), "62");

  // повторная загрузка той же ревизии JSON заново не читает
  timing.emit(PART(1, 10));
  await settle(window);
  assert.equal(calls.length, 1);
});

test("кнопка скорости: чужая песня или нет темпа — остаётся иконка", async () => {
  const timing = withTiming([PART(2, 20)]);
  const { window, document } = setup(
    SPEED("Speed 100%"),
    {
      [`GET ${PART(2, 20)}`]: { json: { automations: { tempo: [{ bpm: 90 }] } } },
      [`GET ${PART(1, 11)}`]: { json: { automations: {} } },
    },
    timing.prepare
  );
  await settle(window);
  const box = document.querySelector("#control-speed .x_speed");
  assert.equal(box.hasAttribute("data-fx-bpm"), false, "JSON от песни 2, а открыта песня 1");

  timing.emit(PART(1, 11));
  await settle(window);
  assert.equal(box.hasAttribute("data-fx-bpm"), false);
});

// окно скорости как на сайте: ползунок 0–100 равными долями между пресетами 15…175
const SPEED_POPUP = `
  <div data-tab-control="speed"><div class="DhZNRW_popup">
    <input type="range" aria-label="Speed" aria-valuetext="100%" min="0" max="100" step="any">
    <section><div class="DhZNRW_grid">
      ${[15, 25, 50, 75, 100, 125, 150, 175].map((v) =>
        `<button type="button" class="qzgWxW_button DhZNRW_preset${v === 100 ? " DhZNRW_active" : ""}">${v}%</button>`).join("")}
      <button type="button" aria-label="Fine tuning" class="qzgWxW_button DhZNRW_preset">- | +</button>
    </div></section>
  </div></div>`;

test("пресеты скорости: родные спрятаны, свои 50–100 перед «− | +» ставят скорость ползунком", async () => {
  const { window, document } = setup(SPEED_POPUP);
  await settle(window);
  const grid = document.querySelector(".DhZNRW_grid");
  const slider = document.querySelector('input[type="range"]');

  const ours = [...grid.querySelectorAll("[data-fx-speed]")];
  assert.deepEqual(ours.map((b) => b.textContent), ["50%", "60%", "70%", "80%", "90%", "100%"]);
  assert.equal(grid.querySelectorAll("[data-fx-native]").length, 8, "родные пресеты спрятаны");
  assert.equal(grid.lastElementChild.getAttribute("aria-label"), "Fine tuning", "«− | +» остаётся последней");
  assert.equal(ours[0].className, "qzgWxW_button DhZNRW_preset", "вид родных, без класса активного");
  assert.equal(grid.querySelector('[data-fx-speed="100"]').getAttribute("aria-pressed"), "true");

  let input = 0;
  slider.addEventListener("input", () => input++);
  grid.querySelector('[data-fx-speed="60"]').click();
  assert.equal(input, 1, "React узнаёт о смене через input");
  assert.equal(Number(slider.value), ((2 + 10 / 25) / 7) * 100);

  // сайт обновил ползунок — подсветка переезжает
  slider.setAttribute("aria-valuetext", "60%");
  document.body.appendChild(document.createElement("i"));
  await settle(window);
  assert.equal(grid.querySelector('[data-fx-speed="60"]').getAttribute("aria-pressed"), "true");
  assert.equal(grid.querySelector('[data-fx-speed="100"]').getAttribute("aria-pressed"), "false");

  await settle(window);
  assert.equal(grid.querySelectorAll("[data-fx-speed]").length, 6, "повторно не добавляются");
});

// Док с кнопкой тюнера (образец вида) и родная кнопка строя в начале трека, как на сайте
const PITCH_DOCK = `
  <aside id="controls"><div class="idrtTa_controls">
    <div id="c-play" class="idrtTa_item"></div>
    <div id="c-tuner" class="idrtTa_item"><button id="control-tuner" aria-label="Tuner" aria-pressed="true"
      class="idrtTa_btn idrtTa_active"><svg class="idrtTa_icon"><use href="/s.svg#tuner"></use></svg><span>Tuner</span></button></div>
  </div></aside>`;
const TUNING = (shift) => `
  <svg><g id="tuning-button-location" data-tab-control="tuning-button" role="button" aria-pressed="${shift ? "true" : "false"}">
    <rect class="_7S0n8W_tuningWrapper"></rect><path id="tuning-location" d="M 6 0 L 7 9 Z"></path>
    <path class="_7S0n8W_line" d="M 1 17 L 15 19 Z"></path>${shift ? `<text x="14" y="2">${shift}</text>` : ""}
  </g></svg>
  <button id="tuning-button-layer" class="z4h9UW_layerButton"></button>`;
const PITCH_POPUP = `
  <div role="dialog" aria-label="Shift Pitch" data-tab-control="pitch" class="wPj0UG_pitchshift" style="top: -16px; left: 36px;">
    <p class="wPj0UG_title">Shift pitch</p>
    <button type="button" aria-label="Step down">-</button><button type="button" aria-label="Step up">+</button>
  </div>`;

test("строй: кнопка в доке после тюнера — копия его вида с камертоном родной кнопки", async () => {
  const { window, document } = setup(PITCH_DOCK + TUNING("+1"));
  await settle(window);

  const item = document.getElementById("c-fx-pitch");
  assert.ok(item, "кнопка есть");
  assert.equal(item.parentElement.className, "idrtTa_controls");
  assert.equal(item.className, "idrtTa_item");
  assert.equal(item.hidden, false);
  const btn = item.querySelector("button");
  assert.equal(btn.className, "idrtTa_btn", "класс «нажата» тюнера не копируется");
  assert.equal(btn.hasAttribute("aria-pressed"), false);
  assert.equal(btn.getAttribute("aria-label"), "Shift pitch");
  assert.equal(btn.querySelector("span"), null, "подпись тюнера убрана");
  assert.equal(item.querySelectorAll("[id]").length, 0, "id тюнера не задваиваются");
  assert.deepEqual([...btn.querySelectorAll("svg > path")].map((p) => p.getAttribute("d")), ["M 6 0 L 7 9 Z", "M 1 17 L 15 19 Z"]);
  assert.equal(btn.querySelector("use"), null);

  const badge = item.querySelector(".fx-pitch-badge");
  assert.equal(badge.textContent, "+1");
  assert.equal(badge.hidden, false);

  const css = [...document.querySelectorAll("style")].map((s) => s.textContent).join("\n");
  assert.match(css, /#controls \.idrtTa_controls > #c-tuner \{[^}]*order: 6/);
  assert.match(css, /#controls \.idrtTa_controls > #c-fx-pitch \{[^}]*order: 7/);
});

test("строй: без родной кнопки строя кнопки в доке не видно, появилась — видно", async () => {
  const { window, document } = setup(PITCH_DOCK);
  await settle(window);
  assert.equal(document.getElementById("c-fx-pitch").hidden, true);

  document.body.insertAdjacentHTML("beforeend", TUNING(""));
  await settle(window);
  const item = document.getElementById("c-fx-pitch");
  assert.equal(item.hidden, false);
  assert.equal(item.querySelector(".fx-pitch-badge").hidden, true, "без сдвига бейджа нет");
});

test("строй: клик открывает родное окно, оно встаёт окном дока; повторный клик закрывает", async () => {
  const { window, document } = setup(PITCH_DOCK + TUNING(""));
  await settle(window);

  // сайт: клик по слою над значком переключает окно
  const layer = document.getElementById("tuning-button-layer");
  let presses = 0;
  layer.addEventListener("click", () => {
    presses++;
    const pop = document.querySelector('[data-tab-control="pitch"]');
    if (pop) pop.remove();
    else document.body.insertAdjacentHTML("beforeend", PITCH_POPUP);
  });

  const btn = document.querySelector("#c-fx-pitch button");
  const tap = () => {
    btn.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
    btn.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  };

  tap();
  await settle(window);
  assert.equal(presses, 1);
  const pop = document.querySelector('[data-tab-control="pitch"]');
  assert.equal(pop.getAttribute("data-fixpopup"), "1", "окно — в правой колонке, как окна дока");
  assert.equal(btn.getAttribute("aria-expanded"), "true");

  tap();
  await settle(window);
  assert.equal(presses, 2);
  assert.equal(document.querySelector('[data-tab-control="pitch"]'), null);
  assert.equal(btn.getAttribute("aria-expanded"), "false");
});

test("строй: если сайт сам закрыл окно «кликом снаружи», кнопка не открывает его снова", async () => {
  const { window, document } = setup(PITCH_DOCK + TUNING("") + PITCH_POPUP);
  await settle(window);
  let presses = 0;
  document.getElementById("tuning-button-layer").addEventListener("click", () => presses++);
  // обработчик сайта «клик снаружи» на pointerdown
  document.addEventListener("pointerdown", () => document.querySelector('[data-tab-control="pitch"]')?.remove());

  const btn = document.querySelector("#c-fx-pitch button");
  btn.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
  btn.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  await settle(window);
  assert.equal(presses, 0);
});

test("строй: бейдж следует за сдвигом в родном значке", async () => {
  const { window, document } = setup(PITCH_DOCK + TUNING("+1"));
  await settle(window);
  const badge = document.querySelector("#c-fx-pitch .fx-pitch-badge");

  document.querySelector('[data-tab-control="tuning-button"] text').firstChild.nodeValue = "-2";
  await settle(window);
  assert.equal(badge.textContent, "\u22122");
  assert.equal(document.querySelector("#c-fx-pitch button").title, "Shift pitch (\u22122)");
});

// сайт: значок строя окно только открывает; закрывают Esc или клик снаружи (клики в доке — не «снаружи»)
function pitchSite(window, document, { esc = false, outside = false } = {}) {
  const site = { presses: 0 };
  const popup = () => document.querySelector('[data-tab-control="pitch"]');
  document.getElementById("tuning-button-layer").addEventListener("click", () => {
    site.presses++;
    if (!popup()) document.body.insertAdjacentHTML("beforeend", PITCH_POPUP);
  });
  if (esc) document.addEventListener("keydown", (e) => e.key === "Escape" && popup()?.remove());
  if (outside) {
    document.addEventListener("mousedown", (e) => {
      if (!e.target.closest('#controls, [data-tab-control="pitch"]')) popup()?.remove();
    });
  }
  const btn = document.querySelector("#c-fx-pitch button");
  site.tap = () => {
    btn.dispatchEvent(new window.MouseEvent("pointerdown", { bubbles: true }));
    btn.dispatchEvent(new window.MouseEvent("mousedown", { bubbles: true }));
    btn.dispatchEvent(new window.MouseEvent("click", { bubbles: true, cancelable: true }));
  };
  site.popup = popup;
  return site;
}

for (const [name, opts] of [["Esc", { esc: true }], ["кликом снаружи", { outside: true }]]) {
  test(`строй: повторный клик закрывает окно, даже если значок его только открывает (${name})`, async () => {
    const { window, document } = setup(PITCH_DOCK + TUNING(""));
    await settle(window);
    const site = pitchSite(window, document, opts);

    site.tap();
    await settle(window);
    assert.ok(site.popup(), "открылось");

    site.tap();
    await settle(window);
    assert.equal(site.popup(), null, "закрылось");
    assert.equal(site.presses, 1, "значок второй раз не нажат");

    site.tap();
    await settle(window);
    assert.ok(site.popup(), "и снова открывается");
  });
}

test("строй: кнопка сброса — «Reset to» и настоящий строй, «Convert to standard» не трогаем", async () => {
  // на табе уже сдвинутый на +1 строй: Drop D, значит настоящий — Drop C#
  const notes = ["E", "B", "G", "D", "A", "D"]
    .map((n, i) => `<text y="${i * 12}" aria-label="Open string note" class="-0AoUa_tuning">${n}</text>`).join("");
  const popup = (label) => `
    <div role="dialog" data-tab-control="pitch">
      <p>Shift pitch</p>
      <div><button aria-label="Step down">-</button><div aria-label="Current key"><span>+1</span><span>semitone</span></div>
      <button aria-label="Step up">+</button></div>
      <button aria-label="${label}">${label}</button>
    </div>`;
  const { window, document } = setup(PITCH_DOCK + TUNING("+1") + `<svg><g>${notes}</g></svg>` + popup("Shift to original pitch"));
  await settle(window);

  const reset = document.querySelector('[data-tab-control="pitch"] > button');
  assert.equal(reset.getAttribute("data-fx-reset"), "Reset to D#A#F#C#G#C#");
  assert.equal(reset.textContent, "Shift to original pitch", "текст React не трогаем");

  document.querySelector('[data-tab-control="pitch"]').outerHTML = popup("Convert to standard");
  await settle(window);
  assert.equal(document.querySelector('[data-tab-control="pitch"] > button').hasAttribute("data-fx-reset"), false);
});
