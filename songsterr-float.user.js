// ==UserScript==
// @name         Songsterr Float
// @namespace    https://github.com/BigBlackBug/songsterr-float
// @version      1.5.3
// @description  Desktop layout for Songsterr: top pill navigation, floating dock, centered panels, favorites in search
// @match        https://www.songsterr.com/*
// @match        https://songsterr.com/*
// @run-at       document-start
// @grant        none
// @homepageURL  https://github.com/BigBlackBug/songsterr-float
// @supportURL   https://github.com/BigBlackBug/songsterr-float/issues
// @updateURL    https://raw.githubusercontent.com/BigBlackBug/songsterr-float/main/songsterr-float.user.js
// @downloadURL  https://raw.githubusercontent.com/BigBlackBug/songsterr-float/main/songsterr-float.user.js
// ==/UserScript==

/*
 * Структура файла:
 *   1. КОНФИГ        — все числа и имена классов сайта в одном месте
 *   2. СТИЛИ         — CSS собирается из функций; каждое свойство задано ОДИН раз
 *   3. ЧИСТЫЕ ФУНКЦИИ — без DOM; их же проверяют тесты (test/*.test.js)
 *   4. УТИЛИТЫ
 *   5. ФУНКЦИИ       — classNames, dock, topBar, logo, videoStack, popups, pinned,
 *                      scrollGuard, favorites, bpm, speedPresets, pitch
 *   6. ЗАПУСК        — один MutationObserver, который вызывает функции по порядку
 *
 * Сайт собран из CSS-модулей: класс = «хэш модуля» + «_» + «имя», например
 * _0meAjW_bottomBarCenter. Хэш меняется при каждом редеплое Songsterr, имя — нет.
 * Поэтому здесь хранятся только имена и последний известный хэш каждого модуля;
 * если хэш устарел, classNames находит новый прямо на странице и пересобирает CSS.
 */
(function () {
  "use strict";

  /* ==========================================================
     1. КОНФИГ
     ========================================================== */

  // Геометрия (px). Из этих чисел генерируются и CSS-переменные, и JS-расчёты.
  const G = {
    pillBg: "#252529",
    pillShadow: "0 4px 16px rgba(0, 0, 0, 0.4)",
    pillHeight: 56,
    pillOffset: 12,
    navPad: 14,            // отступ пункта верхней плашки с каждой стороны
    panelGap: 12,
    barWidth: 958,         // полный ряд кнопок дока: play + 12 кнопок + 2 разделителя
    sideWidth: 380,        // ширина правой колонки (микшер, настройки, видео)
    toolsMin: 270,         // самая узкая плашка инструментов: селект «Tab» сжат до упора
    btnSize: 48,
    dockInset: 6,          // отступ дока со всех сторон
    dockBottom: 12,
    dockGap: 10,
    dockRadius: 22,
    btnGap: 10,            // зазор между кнопками внутри группы
    rowGap: 8,
    editColGap: 8,
    sepSpace: 14,          // воздух вокруг разделителя групп
    sepHeight: 30,
    wideMin: 1769,         // от этой ширины справа есть место под видео-панель (док + 2 боковые колонки)
    logoHeight: 43,
    diffShift: 22,         // сдвиг страницы сравнения ревизий
    helpMenuBottom: -165,
    profilePopupBottom: -101,
    starSize: 36,          // кнопка «в избранное» в строке поиска
    animMs: 180,
  };
  const CONTENT_TOP = G.pillOffset + G.pillHeight + G.panelGap;
  // от этой ширины плашка инструментов влезает в строку слева от дока
  const SIDE_MIN = 2 * G.pillOffset + G.toolsMin + G.panelGap + G.barWidth;

  const Z = { dock: 900, video: 940, popupWindow: 950, tabs: 1000, panels: 1001, popup: 1100 };

  /* Модули сайта: последний известный хэш и «якорь» — имя класса, по которому
     модуль ищется на странице, когда хэш устарел. scope сужает поиск, confirm —
     имена, которые обязаны быть у того же модуля (якорь вроде «panel» есть у многих). */
  const MODULES = {
    nav: { hash: "_0meAjW", anchor: "bottomBarCenter", scope: "#tablist" },
    tools: { hash: "_5pcfpW", anchor: "controlsTopPanelRow" },
    dock: { hash: "idrtTa", anchor: "controlsCard", scope: "#controls" },
    video: { hash: "oCvYpa", anchor: "panel", confirm: ["video"] },
    badge: { hash: "_8e144G", anchor: "date", confirm: ["badge"], scope: "#controls" },
    fancy: { hash: "_6_NcWG", anchor: "labelChecked" },
    logo: { hash: "_9HBv-q", anchor: "logoContainer" },
  };

  // Классы сайта: [модуль, имя]. Готовые имена (с хэшем) лежат в C и D.
  const CLASSES = {
    barLeft: ["nav", "bottomBarLeft"],
    barRight: ["nav", "bottomBarRight"],
    profile: ["nav", "profile"],
    navItem: ["nav", "item"],
    navText: ["nav", "text"],
    navWrapper: ["nav", "itemWrapper"],
    toolsRow: ["tools", "controlsTopPanelRow"],
    toolsPanel: ["tools", "controlsTopPanel"],
    toolsSelect: ["tools", "controlsTopItemSel"],
    dockBar: ["dock", "controls"],
    dockCard: ["dock", "controlsCard"],
    dockItem: ["dock", "item"],
    dockSettings: ["dock", "settings"],
    popupsLayer: ["dock", "popupsLayer"],
    video: ["video", "panel"],
    revisionDate: ["badge", "date"],
    fancyBox: ["fancy", "container"],
    fancyChecked: ["fancy", "labelChecked"],
    logo: ["logo", "logoContainer"],
  };

  const C = {}; // имена классов с хэшем — для classList
  const D = {}; // те же классы как CSS-селекторы: ".имя" (экранированные)
  const S = {}; // составные селекторы

  // Кнопки основного дока: группы слева направо. Между группами — разделитель.
  const MAIN_GROUPS = [
    ["c-play", "c-loop", "c-speed", "c-countin", "c-metronome", "c-tuner", "c-fx-pitch"],
    ["mixer-button", "c-solo", "c-mute"],
    ["c-export", "c-revision", "c-settings"],
  ];
  // Лишние кнопки сайта: прячем (транспонирование, распознавание аккордов, печать)
  const HIDDEN_IDS = ["c-transpose", "c-detectchords", "c-print"];
  const KNOWN_IDS = new Set([...MAIN_GROUPS.flat(), ...HIDDEN_IDS]);
  const btnOrder = (group, i) => group * 10 + i + 1;
  const sepOrder = (group) => group * 10;

  /* Режим редактирования таба. Кнопки, которых нет в MAIN_GROUPS, считаются
     кнопками редактирования; числа — их номера в порядке DOM (с нуля).
     Массив задаёт группы и порядок. Кнопка 4 (сброс) вынесена в конец. */
  const EDIT_LAYOUT = [[0, 1], [2, 3], [5, 6, 7], [8, 9, 10, 11], [4]];
  const EDIT_BASE = -1000;
  const EDIT_MIN = 8; // меньше «лишних» кнопок — это не режим редактирования

  // Окна дока, которые находим по тексту заголовка
  const POPUP_TITLES = new Set([
    "Mixer", "Микшер",
    "Transpose", "Transpose notation", "Транспонирование",
    "Settings", "Настройки",
    "Revisions", "Ревизии",
  ]);
  const REVISION_TITLES = new Set(["Revisions", "Ревизии"]);
  const POPUP_TITLE_RE = /^(metronome|метроном|count[\s-]?in|speed|скорост|loop|зацикл)/i;

  /* Окна, которые не закрываются кликом мимо них — только крестиком (или Esc).
     У сайта один обработчик «клика снаружи» на все окна, и он пропускает клики
     внутри [data-floating-direction]. Пока такое окно открыто, вешаем этот
     атрибут на <html> — для обработчика любой клик оказывается «внутри». */
  const PINNED_POPUPS = ['[data-tab-control="speed"]'];
  const PIN_ATTR = "data-floating-direction";
  const PIN_VALUE = "fx-pin"; // CSS сайта смотрит только на значение "up"

  // Параметры детекции окон и подъёма видео-панели
  const POPUP = {
    titleMinW: 250, titleMaxW: 520,   // ширина окна, найденного по заголовку
    maxW: 560, minW: 100, minH: 40,   // окна, влияющие на видео-панель
    blockTolerance: 24,               // запас до переноса панели влево
    maxCandidatesPerBatch: 60,
    maxDepth: 2,
    maxChildren: 40,
  };

  const RESOLVE_EVERY_MS = 2000; // как часто можно искать новые хэши модулей

  /* BPM на кнопке скорости: вместо иконки-человечка — темп с учётом скорости.
     Иконку узнаём по фрагменту спрайта (имя файла спрайта меняется с деплоем). */
  const SPEED_BTN = "#control-speed";
  const SPEED_ICON = 'svg:has(> use[href$="#speed"])';
  const BPM_ATTR = "data-fx-bpm";

  /* Пресеты окна скорости: вместо родных (15 25 50 75 … 175) — свои. Скорость
     ставим ползунком окна: он идёт равными долями между родными пресетами. */
  const SPEED = {
    presets: [50, 60, 70, 80, 90, 100],
    popup: '[data-tab-control="speed"]',
    attr: "data-fx-speed",   // наши кнопки
    hide: "data-fx-native",  // спрятанные родные пресеты
  };

  /* Строй (pitch shift) в доке. Родная кнопка — камертон в начале трека, и её окно
     «Shift pitch» стоит там же: посреди песни до него надо скроллить к началу.
     Наша кнопка в доке (вид — копия кнопки тюнера) нажимает родную, а окно встаёт
     в правую колонку, как окна дока. Бейдж на кнопке — текущий сдвиг из родного значка. */
  const PITCH = {
    id: "c-fx-pitch",
    // что нажимать: HTML-слой над значком, иначе сам значок в SVG таба
    triggers: ["#tuning-button-layer", '[data-tab-control="tuning-button"]'],
    native: '[data-tab-control="tuning-button"]',
    popup: '[data-tab-control="pitch"]',
    templates: ["c-tuner", "c-metronome", "c-countin", "c-loop"], // с кого копировать вид
    badge: "fx-pitch-badge",
    notes: '[aria-label="Open string note"]', // буквы строя в начале трека (уже со сдвигом)
    reset: "data-fx-reset", // подпись кнопки сброса: «Reset to D#A#F#C#G#C#»
  };

  /* ==========================================================
     2. СТИЛИ
     ========================================================== */

  // rule: все декларации с !important (кроме important=false); camelCase → kebab-case
  const rule = (sel, decls, important = true) =>
    `${sel} {\n` +
    Object.entries(decls)
      .map(([k, v]) => {
        const prop = k.startsWith("--") ? k : k.replace(/[A-Z]/g, (m) => "-" + m.toLowerCase());
        return `  ${prop}: ${v}${important ? " !important" : ""};`;
      })
      .join("\n") +
    "\n}\n";

  const media = (query, ...rules) => `@media ${query} {\n${rules.join("\n")}}\n`;
  const WIDE = `(min-width: ${G.wideMin}px)`;
  const NARROW = `(max-width: ${G.wideMin - 1}px)`;
  const SIDE = `(min-width: ${SIDE_MIN}px)`;
  const NO_SIDE = `(max-width: ${SIDE_MIN - 1}px)`;

  const tokens = () => `:root {
  --pill-bg: ${G.pillBg};
  --pill-shadow: ${G.pillShadow};
  --pill-height: ${G.pillHeight}px;
  --pill-offset: ${G.pillOffset}px;
  --panel-gap: ${G.panelGap}px;
  --bar-width: ${G.barWidth}px;
  --nav-pad: ${G.navPad}px;
  --fx-accent: rgb(0, 122, 255);
  --left-width: ${G.sideWidth}px;
  --btn-size: ${G.btnSize}px;
  --dock-inset: ${G.dockInset}px;
  --dock-bottom: ${G.dockBottom}px;
  --dock-gap: ${G.dockGap}px;
  --dock-radius: ${G.dockRadius}px;
  --btn-gap: ${G.btnGap}px;
  --dock-row-gap: ${G.rowGap}px;
  --dock-col-gap: ${G.editColGap}px;
  --sep-space: ${G.sepSpace}px;
  --sep-height: ${G.sepHeight}px;
  --divider: rgba(255, 255, 255, 0.10);
  --diff-shift: ${G.diffShift}px;
  --fx-dur: ${G.animMs}ms;
  --help-menu-bottom: ${G.helpMenuBottom}px;
  --profile-popup-bottom: ${G.profilePopupBottom}px;
  --star-size: ${G.starSize}px;
  --tools-min: ${G.toolsMin}px;

  /* производные */
  --dock-height: calc(var(--btn-size) + 2 * var(--dock-inset));
  --dock-width: min(var(--bar-width), calc(100vw - 2 * var(--pill-offset)));
  --btn-radius: calc(var(--dock-radius) - var(--dock-inset));
  --content-top: calc(var(--pill-offset) + var(--pill-height) + var(--panel-gap));
  /* --fx-dock-h — настоящая высота дока (ставит watchDockHeight): если сайт добавит кнопку
     и док перенесётся во второй ряд, окна всё равно встанут над ним, а не под него */
  --panel-bottom: calc(var(--dock-bottom) + var(--fx-dock-h, var(--dock-height)) + var(--panel-gap));
  /* плашка инструментов слева от дока: всё место до него, но не уже --tools-min */
  --tools-width: clamp(var(--tools-min),
    calc((100vw - var(--dock-width)) / 2 - var(--pill-offset) - var(--panel-gap)), var(--left-width));
}
`;

  // Лишние пункты верхней плашки: прячем (New tab, Inbox, Help)
  const HIDDEN_NAV = ["#menu-newtab", "#menu-inbox", "#bottombar-help"];

  /* Верхняя плашка: одна, по ширине содержимого. [вкладки | разделитель | профиль].
     У пунктов одинаковый отступ — расстояние между надписями везде одно.
     Части плашки сайт переставляет между версиями, поэтому порядок задаётся
     по содержимому (id пунктов меню), а не по позиции.
     Привязана к странице (absolute) и едет со скроллом, как логотип. */
  const topBarCss = () => [
    rule("*:has(> #tablist)", {
      position: "absolute", top: 0, left: 0, right: "auto", bottom: "auto",
      width: "100%", minWidth: 0, maxWidth: "none", height: 0,
      margin: 0, padding: 0, transform: "none",
      background: "none", border: "none", boxShadow: "none", zIndex: Z.tabs,
    }),
    rule(S.tabs, {
      position: "absolute", top: "var(--pill-offset)", bottom: "auto",
      left: "50%", right: "auto", transform: "translateX(-50%)",
      width: "max-content", maxWidth: "calc(100vw - 2 * var(--pill-offset))", height: "var(--pill-height)",
      margin: 0, padding: "0 10px",
      display: "flex", flexDirection: "row", direction: "ltr", // у сайта порядок зеркальный
      alignItems: "center", justifyContent: "flex-start", boxSizing: "border-box",
      background: "var(--pill-bg)", borderRadius: "var(--dock-radius)",
      boxShadow: "var(--pill-shadow)", zIndex: Z.tabs,
    }),

    // все части плашки: в строку, без своего фона; по умолчанию — правая группа
    rule(`${S.tabs} > *`, {
      position: "static", top: "auto", bottom: "auto", left: "auto", right: "auto",
      transform: "none", order: 1, flex: "0 0 auto", width: "auto", maxWidth: "none",
      height: "100%", margin: 0, padding: 0, gap: 0,
      display: "flex", alignItems: "center", boxSizing: "border-box",
      background: "none", border: "none", boxShadow: "none", borderRadius: 0,
    }),
    // вкладки (Search, My tabs…) — слева
    rule(S.nav, { order: -1 }),
    rule(S.helpPart, { order: 2 }),
    rule(S.barLeft, { order: 3 }), // профиль / Sign In — последним

    // пункты и текст
    rule(`${S.tabs} > * > :not(.fx-sep), ${S.tabs} ${D.profile}`, {
      display: "flex", alignItems: "center", justifyContent: "center",
      width: "auto", minWidth: 0, height: "100%", margin: 0, padding: 0,
    }),
    rule(`${S.tabs} a${D.navItem}, ${S.tabs} ${D.profile}`, {
      width: "auto", minWidth: 0, margin: 0, padding: "0 var(--nav-pad)", boxSizing: "border-box",
    }),
    rule(`${S.tabs} a${D.navItem}`, {
      display: "flex", flexDirection: "column", alignItems: "center", justifyContent: "center",
      height: "100%", gap: "3px", textDecoration: "none",
    }),
    rule(`${S.tabs} :is(${HIDDEN_NAV.join(", ")}), ${S.tabs} ${D.navWrapper}:has(> :is(${HIDDEN_NAV.join(", ")}))`, {
      display: "none",
    }),
    rule(`${S.tabs} ${D.navText}`, {
      display: "block", visibility: "visible", opacity: 1, whiteSpace: "nowrap",
    }),

    // разделитель между вкладками и правой группой (создаёт JS)
    rule(`${S.tabs} > .fx-sep`, {
      order: 0, flex: "0 0 1px", width: "1px", height: "var(--sep-height)",
      margin: "0 10px", padding: 0, border: 0,
      background: "var(--divider)", alignSelf: "center", pointerEvents: "none",
    }),
  ].join("\n");

  // Центральные панели (поиск, My tabs, New tab) и попапы верхней плашки
  const panelsCss = () => [
    rule(S.panels, {
      position: "fixed", top: "var(--content-top)", bottom: "var(--panel-bottom)",
      left: "50%", right: "auto", transform: "translateX(-50%)",
      width: "var(--bar-width)", maxWidth: "calc(100vw - 2 * var(--pill-offset))",
      height: "auto", maxHeight: "none", margin: 0,
      display: "flex", flexDirection: "column", boxSizing: "border-box", zIndex: Z.panels,
    }),
    rule("#header", { margin: "calc(var(--pill-offset) + var(--pill-height)) 0 0 0" }, false),

    // inbox — absolute внутри плашки (у неё transform, поэтому fixed считался бы от неё)
    rule(S.inbox, {
      position: "absolute", top: "calc(var(--pill-height) + var(--panel-gap))",
      right: 0, left: "auto", bottom: "auto",
      width: "var(--left-width)",
      maxHeight: "calc(100vh - var(--content-top) - var(--panel-bottom))",
      transform: "none", borderRadius: "var(--dock-radius)", zIndex: Z.popup,
    }),
    // help и профиль — на --panel-gap ниже, чтобы не налезали на плашку
    rule(S.help, { bottom: "calc(var(--help-menu-bottom) - var(--panel-gap))", zIndex: Z.popup }),
    rule(S.profilePopup, { bottom: "var(--profile-popup-bottom)", zIndex: Z.popup }),
  ].join("\n");

  /* Нижний док. Ритм: внутри группы --btn-gap, вокруг разделителя ещё --sep-space.
     Полный набор кнопок заполняет док, неполный (сравнение ревизий) — кучка по центру. */
  const dockCss = () => [
    rule("#controls-panel-handle", { display: "none" }),
    rule(S.dock, {
      position: "fixed", top: "auto", bottom: "var(--dock-bottom)",
      left: "calc(50% - var(--dock-width) / 2)", right: "auto", // без transform: иначе fixed-потомки считаются от дока
      width: "var(--dock-width)", maxWidth: "calc(100vw - 2 * var(--pill-offset))",
      height: "auto", maxHeight: "calc(100vh - var(--content-top) - var(--dock-bottom))",
      margin: 0, padding: 0, transform: "none", overflow: "visible",
      display: "flex", flexDirection: "column", alignItems: "stretch", justifyContent: "flex-end",
      gap: "var(--dock-gap)", background: "none", boxShadow: "none", border: "none",
      borderRadius: 0, boxSizing: "border-box", zIndex: Z.dock,
    }),
    rule(S.dock, { pointerEvents: "none" }, false),
    rule("#controls > *", { pointerEvents: "auto" }, false),

    rule(`#controls ${D.dockCard}`, {
      width: "100%", minWidth: 0, maxWidth: "100%", overflow: "visible", boxSizing: "border-box",
    }),
    rule(S.bar, {
      width: "100%", minWidth: 0, maxWidth: "100%", height: "auto",
      minHeight: "var(--dock-height)", maxHeight: "unset", margin: 0,
      padding: "var(--dock-inset)", transform: "none", overflow: "visible",
      display: "flex", flexWrap: "wrap", alignItems: "center", justifyContent: "center",
      columnGap: "var(--btn-gap)", rowGap: "var(--dock-row-gap)",
      background: "var(--pill-bg)", borderRadius: "var(--dock-radius)",
      boxShadow: "var(--pill-shadow)", boxSizing: "border-box",
    }),

    // порядок кнопок и ячейки
    ...MAIN_GROUPS.flatMap((ids, g) =>
      ids.map((id, i) => rule(`${S.bar} > #${id}`, { order: btnOrder(g, i) }))
    ),
    rule(`${S.bar} > :is(${HIDDEN_IDS.map((id) => `#${id}`).join(", ")})`, { display: "none" }),
    rule(`${S.bar} > ${D.dockItem}`, {
      position: "relative", flex: "0 0 var(--btn-size)",
      width: "var(--btn-size)", height: "var(--btn-size)", minWidth: 0,
      margin: 0, padding: 0,
      display: "flex", alignItems: "center", justifyContent: "center", boxSizing: "border-box",
    }),
    rule(`${S.bar} > ${D.dockItem} > button:not(${D.dockSettings})`, {
      width: "100%", height: "100%", margin: 0,
    }),
    rule(`${S.bar} > #c-play`, {
      flex: "0 0 auto", width: "auto", height: "var(--btn-size)", alignItems: "center", gap: "6px",
    }),
    rule(`${S.bar} > ${D.dockItem}:not(#c-play) > button, ${S.bar} > #c-play > button:first-child`, {
      borderRadius: "var(--btn-radius)",
    }),

    // разделители групп (создаёт JS)
    rule(`${S.bar} > .fx-sep`, {
      flex: "0 0 1px", width: "1px", height: "var(--sep-height)",
      margin: "0 var(--sep-space)", padding: 0, border: 0,
      background: "var(--divider)", pointerEvents: "none",
    }),

    // режим редактирования: два ряда на всю ширину, между ними линия-перенос
    rule(`${S.bar}[data-fx-edit]`, {
      justifyContent: "space-between", columnGap: "var(--dock-col-gap)",
    }),
    // плашка инструментов не помещается слева от дока по центру — док сдвигается вправо
    media(SIDE, rule(`body:has(${S.tools}) ${S.dock}`, {
      left: "max(calc(50% - var(--dock-width) / 2), calc(var(--pill-offset) + var(--tools-width) + var(--panel-gap)))",
    })),
    rule(`${S.bar}[data-fx-edit] > .fx-sep`, { margin: 0 }),
    rule(`${S.bar}[data-fx-edit]::after`, {
      content: '""', order: 0, flex: "0 0 calc(100% - 24px)", height: "1px",
      margin: "0 12px", background: "var(--divider)",
    }),
  ].join("\n");

  // Левая нижняя плашка инструментов (Play, ORIG./SYNTH, loop, speed...)
  const toolsCss = () => [
    rule(S.tools, {
      position: "fixed", top: "auto", right: "auto",
      left: "var(--pill-offset)", bottom: "var(--dock-bottom)",
      width: "var(--left-width)", height: "var(--dock-height)",
      margin: 0, padding: 0, transform: "none", visibility: "visible", opacity: 1,
      display: "flex", boxSizing: "border-box", pointerEvents: "auto",
      background: "none", border: "none", boxShadow: "none", borderRadius: 0, zIndex: Z.dock,
    }),
    rule(`${S.toolsPanel}, #controls ${S.toolsPanel}`, {
      flex: "1 1 auto", width: "100%", height: "100%", minHeight: 0, margin: 0,
      padding: "var(--dock-inset)",
      display: "flex", flexWrap: "nowrap", alignItems: "center", justifyContent: "space-between",
      gap: "0 var(--dock-col-gap)", boxSizing: "border-box",
      background: "var(--pill-bg)", border: "none",
      borderRadius: "var(--dock-radius)", boxShadow: "var(--pill-shadow)",
    }),
    rule(`${S.tools} #c-play`, { margin: 0 }),
    rule(`${S.toolsPanel} > button`, { borderRadius: "var(--btn-radius)" }),
    // селект «Tab / Sheet» отдаёт ширину, когда плашка сжимается до --tools-min
    rule(`${S.tools} ${D.toolsSelect}`, { flexShrink: 1, minWidth: 0 }),
    // в строке с доком плашка занимает место от края до дока
    media(SIDE, rule(S.tools, { width: "var(--tools-width)" })),
    // места слева от дока нет — плашка над доком
    media(NO_SIDE, rule(S.tools, { bottom: "var(--panel-bottom)" })),
  ].join("\n");

  /* Видео-панель («оригинальное аудио»): справа над окнами микшера и т.д.
     --fx-stack (подъём) и --fx-video-h (высота) ставит videoStack ниже. */
  const videoCss = () => [
    rule(`*:has(> ${S.video})`, { width: "100%" }),
    rule(S.video, {
      width: "100%", margin: 0, padding: "15px",
      background: "var(--pill-bg)", borderRadius: "var(--dock-radius)",
      boxShadow: "var(--pill-shadow)", boxSizing: "border-box",
    }),
    // узкий экран: панель в доке над кнопками — не шире половины дока, по центру
    // (слева плашка инструментов, справа окна дока)
    media(NARROW, rule(S.video, { maxWidth: "50%", margin: "0 auto" })),
    media(
      WIDE,
      rule(S.video, {
        position: "fixed", top: "auto", left: "auto", right: "var(--pill-offset)",
        bottom: "calc(var(--dock-bottom) + var(--fx-stack, 0px))",
        width: "var(--left-width)",
        maxHeight: "calc(100vh - var(--content-top) - var(--dock-bottom))",
        overflow: "auto", pointerEvents: "auto", zIndex: Z.video,
        transition: "bottom 0.18s ease-out",
      }),
      // окна справа ниже на высоту видео-панели — вместе помещаются под плашкой
      rule(`body:has(${S.video}) ${S.popup}`, {
        maxHeight:
          "calc(100vh - var(--content-top) - var(--dock-bottom) - var(--fx-video-h, 0px) - var(--panel-gap))",
      }),
      // справа открыто высокое окно (ревизии) — панель уходит в левую колонку
      rule(`:root[data-fx-video="left"] ${S.video}`, {
        right: "auto", left: "var(--pill-offset)", bottom: "var(--dock-bottom)",
      }),
      rule(`:root[data-fx-video="left"] body:has(${S.tools}) ${S.video}`, {
        bottom: "var(--panel-bottom)",
      })
    ),
  ].join("\n");

  /* Окна микшера, транспонирования, настроек, ревизий, Download и прочие окна
     из слоя попапов дока (помечает JS: data-fixpopup).
     Они живут в слое попапов сайта (position: fixed; z-index ниже дока), поэтому
     поднять их над доком через z-index нельзя — только не пересекаться с ним. */
  const popupsCss = () => [
    rule(S.popup, {
      position: "fixed", top: "auto", left: "auto",
      right: "var(--pill-offset)", bottom: "var(--dock-bottom)",
      width: "var(--left-width)",
      maxHeight: "calc(100vh - var(--content-top) - var(--dock-bottom))",
      margin: 0, paddingBottom: 0, transform: "none",
      boxSizing: "border-box", borderRadius: "var(--dock-radius)", zIndex: Z.popupWindow,
    }),
    // ревизии — правая колонка во всю высоту
    rule(S.revisions, { top: "var(--content-top)", bottom: "var(--dock-bottom)", height: "auto" }),
    rule(`html body:has(${S.video}) ${S.revisions}`, {
      maxHeight: "calc(100vh - var(--content-top) - var(--dock-bottom))",
    }),
    // на широком экране плашка не доходит до правой колонки — окно до уровня её верха
    media(
      WIDE,
      rule(`${S.revisions}, html body:has(${S.video}) ${S.revisions}`, {
        top: "var(--pill-offset)", maxHeight: "calc(100vh - 2 * var(--pill-offset))",
      })
    ),
    // на узком экране док доходит до правой колонки — окна стоят над ним
    media(
      NARROW,
      rule(`${S.popup}, html body:has(${S.video}) ${S.popup}`, {
        bottom: "var(--panel-bottom)",
        maxHeight: "calc(100vh - var(--content-top) - var(--panel-bottom))",
      })
    ),
  ].join("\n");

  /* Кнопка скорости: темп текстом на месте иконки (значение ставит bpm.sync).
     Колонка кнопки — space-between, поэтому число занимает всё место над плашкой
     «100%» и стоит в нём по центру. */
  const bpmCss = () => [
    rule(`${SPEED_BTN} [${BPM_ATTR}] > ${SPEED_ICON}`, { display: "none" }),
    rule(`${SPEED_BTN} [${BPM_ATTR}]::before`, {
      content: `attr(${BPM_ATTR})`, flex: "1 1 auto", height: "auto",
      display: "flex", alignItems: "center", justifyContent: "center",
      fontSize: "15px", fontWeight: 600, lineHeight: "17px", fontVariantNumeric: "tabular-nums",
    }),
  ].join("\n");

  // Окно скорости: наши пресеты (их ставит speedPresets) вместо родных
  const speedCss = () => [
    rule(`${SPEED.popup} [${SPEED.attr}][aria-pressed="true"]`, { background: "var(--fx-accent)", color: "#fff" }),
    rule(`${SPEED.popup} [${SPEED.hide}]`, { display: "none" }),
    rule(`${SPEED.popup} :has(> [${SPEED.attr}])`, { justifyContent: "center" }),
    // сайт подсвечивает «− | +», когда скорость не из его пресетов — с нашими это лишнее
    rule(`${SPEED.popup} :has(> [${SPEED.attr}]) > button[aria-expanded="false"]`, {
      background: "rgba(0, 0, 0, 0.35)", color: "#939191",
    }),

  ].join("\n");

  const PITCH_POP = `[data-fixpopup]${PITCH.popup}`; // окно строя, когда оно встало окном дока

  // Кнопка строя в доке (создаёт pitch): без родной кнопки строя её нет, сдвиг — бейджем
  const pitchCss = () => [
    rule(`${S.bar} > #${PITCH.id}[hidden]`, { display: "none" }),
    rule(`#${PITCH.id} .${PITCH.badge}`, {
      position: "absolute", top: "2px", right: "2px", minWidth: "18px", height: "14px",
      padding: "0 4px", borderRadius: "7px", boxSizing: "border-box",
      background: "var(--fx-accent)", color: "#fff", pointerEvents: "none",
      fontSize: "10px", fontWeight: 600, lineHeight: "14px", textAlign: "center",
      fontVariantNumeric: "tabular-nums",
    }),
    rule(`#${PITCH.id} .${PITCH.badge}[hidden]`, { display: "none" }),

    /* Окно «Shift pitch» в правой колонке — компактное: по ширине содержимого, «− 0 +»
       одной строкой, число мельче, без подписи «semitones». Общее правило окон дока снимает нижний отступ
       (padding-bottom: 0) — здесь он возвращается. Классы сайта не нужны: только структура. */
    rule(PITCH_POP, { width: "max-content", minWidth: "240px", padding: "12px 14px 14px" }),
    rule(`${PITCH_POP} > p`, { margin: "0 0 8px", fontSize: "12px", lineHeight: "16px", textAlign: "center" }),
    rule(`${PITCH_POP} > div`, {
      display: "flex", alignItems: "center", justifyContent: "space-between", gap: "12px", margin: 0,
    }),
    rule(`${PITCH_POP} > div > button`, { width: "40px", height: "40px", minWidth: 0, minHeight: 0, padding: 0 }),
    rule(`${PITCH_POP} > div > button svg`, { width: "16px", height: "16px" }),
    rule(`${PITCH_POP} [aria-label="Current key"]`, {
      display: "flex", flexDirection: "row", alignItems: "baseline", justifyContent: "center", gap: "6px", margin: 0,
    }),
    rule(`${PITCH_POP} [aria-label="Current key"] > :first-child`, {
      fontSize: "28px", lineHeight: "32px", fontVariantNumeric: "tabular-nums",
    }),
    // подпись «semitones» лишняя — число и так понятно
    rule(`${PITCH_POP} [aria-label="Current key"] > :last-child:not(:first-child)`, { display: "none" }),
    rule(`${PITCH_POP} > button`, {
      width: "100%", height: "32px", minHeight: 0, margin: "10px 0 0", padding: "0 12px",
      fontSize: "13px", lineHeight: "32px",
    }),
    // «Shift to original pitch» → «Reset to <настоящий строй>»: свой текст поверх родного,
    // сам текст кнопки не трогаем — им владеет React
    rule(`${PITCH_POP} > button[${PITCH.reset}]`, { fontSize: 0 }),
    rule(`${PITCH_POP} > button[${PITCH.reset}]::after`, {
      content: `attr(${PITCH.reset})`, fontSize: "13px", whiteSpace: "nowrap",
    }),
  ].join("\n");

  // Мелкие правки: логотип, баннер ревизий, декоративная линия, страница diff
  const miscCss = () => [
    // вид логотипа родной, меняется только top (центр совпадает с центром плашки);
    // точную поправку на странице сравнения добавляет alignLogo()
    rule(`${D.logo}`, {
      top: `calc(var(--pill-offset) + (var(--pill-height) - ${G.logoHeight}px) / 2)`,
    }),
    rule(`${D.revisionDate}`, { top: "-6px" }, false),
    rule(`${D.fancyBox}:before, ${D.fancyBox}:has(${D.fancyChecked}:first-child):before`, {
      content: "unset", animation: "unset",
    }),
    // страница сравнения ревизий: заголовок не под плашкой (флаг ставит JS)
    rule("html[data-fx-diff] body", { paddingTop: "var(--diff-shift)" }),
  ].join("\n");

  // Звёздочка «в избранное» в строках поиска (создаёт favorites)
  const favoritesCss = () => [
    rule(`${S.searchPanel} .fx-star`, {
      flex: "0 0 var(--star-size)", width: "var(--star-size)", height: "var(--star-size)",
      margin: "0 0 0 4px", padding: 0, border: 0, borderRadius: "50%",
      display: "inline-flex", alignItems: "center", justifyContent: "center",
      background: "transparent", color: "rgba(255, 255, 255, 0.35)", cursor: "pointer",
      transition: "color 0.12s ease-out, background-color 0.12s ease-out",
    }),
    rule(`${S.searchPanel} .fx-star:hover, ${S.searchPanel} .fx-star:focus-visible`, {
      color: "#fff", background: "rgba(255, 255, 255, 0.08)", outline: "none",
    }),
    rule(`${S.searchPanel} .fx-star[aria-pressed="true"]`, { color: "#f5c518" }),
    rule(`${S.searchPanel} .fx-star[aria-busy="true"]`, { opacity: 0.5, pointerEvents: "none" }),
    rule(`${S.searchPanel} .fx-star svg`, { width: "20px", height: "20px", display: "block" }),
    rule(`${S.searchPanel} .fx-star[aria-pressed="true"] svg`, { fill: "currentColor" }),
  ].join("\n");

  /* Анимации появления. Родные у большинства окон заглушены transform: none !important,
     поэтому анимируем только opacity. Класс .fx-enter вешает JS и снимает по окончании. */
  const animationsCss = () => `@media (prefers-reduced-motion: no-preference) {
  @keyframes fx-pop-in { from { opacity: 0; } to { opacity: 1; } }
  .fx-enter { animation: fx-pop-in var(--fx-dur) ease-out backwards; }

  /* раскрытие дока в режиме редактирования; старт с 0.5, иначе кнопки на миг «пропадают» */
  @keyframes fx-expand { from { opacity: 0.5; } to { opacity: 1; } }
  ${D.dockBar}.fx-expand > * { animation: fx-expand var(--fx-dur) ease-out backwards; }
}
`;

  /* ==========================================================
     3. ЧИСТЫЕ ФУНКЦИИ
     ========================================================== */

  // Класс модуля → годный CSS-идентификатор (хэш может начинаться с «-цифры»)
  const escapeClass = (name) => name.replace(/^(-?)(\d)/, (_, dash, d) => `${dash}\\3${d} `);

  // Пересчитать C, D и S из текущих хэшей MODULES
  function refreshNames() {
    for (const [key, [mod, local]] of Object.entries(CLASSES)) {
      C[key] = `${MODULES[mod].hash}_${local}`;
      D[key] = "." + escapeClass(C[key]);
    }
    Object.assign(S, {
      tabs: "#tablist",
      nav: "#tablist > :has(#menu-search)",
      helpPart: "#tablist > :has(#bottombar-help)",
      barLeft: `#tablist > ${D.barLeft}`,
      dock: "#controls",
      bar: `#controls ${D.dockBar}`,
      tools: `${D.toolsRow}`,
      // без входа рядом с плашкой лежит скрытый бургер — :only-child не срабатывает
      toolsPanel: `${D.toolsRow} > :is(:only-child, ${D.toolsPanel})`,
      video: `${D.video}`,
      popup: "[data-fixpopup]",
      revisions: '[data-fixpopup="revisions"]',
      inbox: "#inbox-popup",
      help: "#help-menu",
      profilePopup: "#profile-popup-desktop",
      panels: "#panel-search, #panel-favorites, #panel-newtab",
      searchPanel: "#panel-search",
    });
  }
  refreshNames();

  const buildCss = () => [
    tokens(), topBarCss(), panelsCss(), dockCss(), toolsCss(),
    videoCss(), popupsCss(), bpmCss(), speedCss(), pitchCss(), miscCss(), favoritesCss(), animationsCss(),
  ].join("\n");

  /* Новый хэш модуля по классам, найденным на странице.
     tokens — классы, оканчивающиеся на «_якорь»; hasClass(name) — есть ли такой класс
     в документе (для проверки confirm). Возвращает хэш или null. */
  function findModuleHash(tokens, mod, hasClass) {
    const suffix = "_" + mod.anchor;
    for (const token of tokens) {
      if (!token.endsWith(suffix)) continue;
      const hash = token.slice(0, -suffix.length);
      if (!/^[\w-]{4,12}$/.test(hash)) continue;
      if ((mod.confirm || []).every((name) => hasClass(`${hash}_${name}`))) return hash;
    }
    return null;
  }

  function planEditLayout(extras) {
    const groups = EDIT_LAYOUT.map((g) => g.filter((i) => i < extras.length)).filter((g) => g.length);

    // кнопки, не попавшие в раскладку, — отдельной группой перед последней
    const used = new Set(groups.flat());
    const leftovers = extras.map((_, i) => i).filter((i) => !used.has(i));
    if (leftovers.length) groups.splice(Math.max(groups.length - 1, 0), 0, leftovers);

    const order = new Map();
    const seps = [];
    let k = 0;

    groups.forEach((g, gi) => {
      if (gi > 0) seps.push(EDIT_BASE + k++);
      g.forEach((i) => order.set(extras[i], EDIT_BASE + k++));
    });

    return { order, seps };
  }

  const isPopupTitle = (t) =>
    POPUP_TITLES.has(t) || (t.length < 40 && POPUP_TITLE_RE.test(t));

  // /a/wsa/metallica-master-of-puppets-tab-s455118(t3)? → 455118
  function parseSongId(href) {
    const m = /-s(\d+)(?:t\d+)?\/?(?:[?#].*)?$/.exec(href || "");
    return m ? Number(m[1]) : null;
  }

  // Ответ GET /api/favorites → Set songId
  function parseFavoriteIds(data) {
    const list = Array.isArray(data) ? data : [];
    return new Set(
      list
        .map((song) => (song && typeof song === "object" ? song.songId ?? song.id : song))
        .map(Number)
        .filter((id) => Number.isInteger(id) && id > 0)
    );
  }

  // JSON партии с CDN: …/{songId}/{revisionId}/{image}/{n}.json → { song, revision } | null
  function parsePartUrl(url) {
    const m = /\/(\d+)\/(\d+)\/[^/]+\/\d+\.json(?:[?#].*)?$/.exec(url || "");
    return m && !/\/api\//.test(url) ? { song: Number(m[1]), revision: Number(m[2]) } : null;
  }

  // Темп в начале песни из JSON партии: automations.tempo — точки { measure, position, bpm }
  function parseBaseBpm(part) {
    const list = part && part.automations && Array.isArray(part.automations.tempo)
      ? part.automations.tempo : [];
    const first = list
      .filter((t) => t && Number(t.bpm) > 0)
      .sort((a, b) => (a.measure || 0) - (b.measure || 0) || (a.position || 0) - (b.position || 0))[0];
    return first ? Number(first.bpm) : null;
  }

  // aria-label кнопки скорости («Speed 75%») → 75
  function parseSpeed(label) {
    const m = /(\d+(?:[.,]\d+)?)\s*%/.exec(label || "");
    return m ? Number(m[1].replace(",", ".")) : null;
  }

  // Темп при данной скорости, целым числом
  const bpmAtSpeed = (base, speed) => Math.round((base * speed) / 100);

  /* Положение ползунка скорости (0–100) для скорости speed. Ползунок делит путь
     поровну между родными пресетами stops (по возрастанию), внутри — линейно. */
  function speedToSlider(speed, stops) {
    const last = stops.length - 1;
    if (last < 1 || speed <= stops[0]) return 0;
    for (let i = 0; i < last; i++) {
      if (speed <= stops[i + 1]) return ((i + (speed - stops[i]) / (stops[i + 1] - stops[i])) / last) * 100;
    }
    return 100;
  }

  // Текст значка родной кнопки строя («+1», «-2», «−2») → сдвиг в полутонах; 0 и прочее → null
  function parseShift(text) {
    const m = /^([+\-\u2212]?)\s*(\d+)$/.exec(String(text ?? "").trim());
    const n = m ? Number(m[2]) * (m[1] && m[1] !== "+" ? -1 : 1) : 0;
    return n || null;
  }

  // Сдвиг → подпись бейджа: «+1», «−2» (типографский минус)
  const formatShift = (n) => (n > 0 ? `+${n}` : `\u2212${-n}`);

  /* Нота открытой струны («E», «C#», «Bb») + полутона → имя ноты. Диезы, если flats
     не задан; null, если это не нота. */
  const SHARPS = ["C", "C#", "D", "D#", "E", "F", "F#", "G", "G#", "A", "A#", "B"];
  const FLATS = ["C", "Db", "D", "Eb", "E", "F", "Gb", "G", "Ab", "A", "Bb", "B"];
  const NATURAL = { C: 0, D: 2, E: 4, F: 5, G: 7, A: 9, B: 11 };
  function transposeNote(name, by, flats = false) {
    const m = /^([A-G])([#\u266fb\u266d]?)$/.exec(String(name ?? "").trim());
    if (!m) return null;
    const acc = m[2] === "#" || m[2] === "\u266f" ? 1 : m[2] ? -1 : 0;
    return (flats ? FLATS : SHARPS)[(((NATURAL[m[1]] + acc + by) % 12) + 12) % 12];
  }

  /* Настоящий строй трека: буквы в начале трека сайт рисует уже со сдвигом,
     поэтому сдвигаем их обратно. Порядок — как на табе, сверху вниз («EBGDAD»). */
  function originalTuning(notes, shift) {
    const list = [...notes].map((n) => String(n ?? "").trim());
    if (!list.length) return null;
    const flats = list.some((n) => /^[A-G][b\u266d]$/.test(n));
    const out = list.map((n) => transposeNote(n, -(shift || 0), flats));
    return out.every(Boolean) ? out.join("") : null;
  }

  const API = {
    G, MODULES, CLASSES, C, D, S, MAIN_GROUPS, HIDDEN_IDS, HIDDEN_NAV, PINNED_POPUPS, PIN_ATTR, PIN_VALUE,
    rule, escapeClass, refreshNames, buildCss, findModuleHash, planEditLayout,
    isPopupTitle, parseSongId, parseFavoriteIds, parsePartUrl, parseBaseBpm, parseSpeed, bpmAtSpeed,
    SPEED, speedToSlider, PITCH, parseShift, formatShift, transposeNote, originalTuning,
  };

  // Без DOM (node, тесты) — только отдаём чистые функции
  if (typeof document === "undefined") {
    if (typeof module === "object" && module.exports) module.exports = API;
    return;
  }

  /* ==========================================================
     4. УТИЛИТЫ
     ========================================================== */

  const root = document.documentElement;

  // Вызов не чаще раза за кадр
  function rafOnce(fn) {
    let pending = false;
    return () => {
      if (pending) return;
      pending = true;
      requestAnimationFrame(() => {
        pending = false;
        fn();
      });
    };
  }

  // CSS-переменная на <html> с кэшем последнего значения
  const rootVars = new Map();
  function setRootVar(name, value) {
    if (rootVars.get(name) === value) return;
    rootVars.set(name, value);
    root.style.setProperty(name, value);
  }

  function makeSep() {
    const sep = document.createElement("div");
    sep.className = "fx-sep";
    return sep;
  }

  // Стили: свой <style>, чтобы пересобрать его при смене хэшей
  let styleEl = null;

  function applyStyles() {
    const css = buildCss();
    if (styleEl && styleEl.isConnected) {
      styleEl.textContent = css;
      return;
    }
    try {
      if (typeof GM_addStyle === "function") {
        const el = GM_addStyle(css);
        if (el instanceof HTMLStyleElement) styleEl = el;
        return;
      }
    } catch {
      // падаем на обычный <style>
    }
    styleEl = document.createElement("style");
    styleEl.textContent = css;
    (document.head || root).appendChild(styleEl);
  }

  applyStyles();

  /* fetch от имени страницы. Расширение запускается в мире страницы ("world": "MAIN"),
     там content нет. Firefox старше 128 мир не поддерживает и запускает скрипт
     изолированно: там fetch идёт от расширения (без cookies сайта), а content.fetch —
     от страницы. */
  const pageFetch =
    typeof content !== "undefined" && content && typeof content.fetch === "function"
      ? content.fetch.bind(content)
      : fetch.bind(window);

  /* ==========================================================
     5. ФУНКЦИИ
     ========================================================== */

  /* ---------- 5.1 Хэши модулей ----------
     Если якорный класс модуля пропал со страницы, ищем класс с тем же именем,
     но другим хэшем. Нашли — пересобираем CSS. Не чаще RESOLVE_EVERY_MS. */

  let lastResolve = -Infinity;

  function resolveModules() {
    const now = performance.now();
    if (now - lastResolve < RESOLVE_EVERY_MS) return;
    lastResolve = now;

    let changed = false;

    for (const [name, mod] of Object.entries(MODULES)) {
      if (document.getElementsByClassName(`${mod.hash}_${mod.anchor}`).length) continue;

      const scope = document.querySelector(mod.scope || "body");
      if (!scope) continue; // модуля на этой странице просто нет

      const tokens = new Set();
      const found = [scope, ...scope.querySelectorAll(`[class*="_${mod.anchor}"]`)];
      found.forEach((el) => el.classList.forEach((c) => tokens.add(c)));

      const hash = findModuleHash(tokens, mod, (cls) => document.getElementsByClassName(cls).length > 0);
      if (hash && hash !== mod.hash) {
        console.info(`[Songsterr Float] модуль ${name}: хэш ${mod.hash} → ${hash}`);
        mod.hash = hash;
        changed = true;
      }
    }

    if (changed) {
      refreshNames();
      applyStyles();
    }
  }

  /* ---------- 5.2 Анимации появления ---------- */

  const enterSel = () => `${S.inbox}, ${S.help}, ${S.profilePopup}, ${S.video}`;

  function playEnter(el) {
    if (el instanceof HTMLElement && !el.classList.contains("fx-enter")) el.classList.add("fx-enter");
  }

  function markEnter(node) {
    if (!(node instanceof HTMLElement)) return;
    const sel = enterSel();
    if (node.matches(sel)) playEnter(node);
    node.querySelectorAll(sel).forEach(playEnter);
  }

  function cleanupAnimation(e) {
    if (!(e.target instanceof HTMLElement)) return;

    if (e.animationName === "fx-pop-in") {
      e.target.classList.remove("fx-enter");
    } else if (e.animationName === "fx-expand") {
      const bar = e.target.closest(D.dockBar);
      if (bar) bar.classList.remove("fx-expand");
    }
  }

  /* ---------- 5.3 Нижний док ----------
     Функция идемпотентная: каждый раз считает нужное состояние по текущему DOM.
     React переиспользует узлы между режимами, поэтому наш order нужно не только
     ставить, но и снимать с узлов, которые перестали быть кнопками редактирования. */

  const isSep = (el) => el.classList.contains("fx-sep");

  function applyOrders(items, orderMap) {
    items.forEach((el) => {
      const want = orderMap.get(el);
      const have = el.getAttribute("data-fx-k");

      if (want === undefined) {
        if (have !== null) {
          el.style.removeProperty("order");
          el.removeAttribute("data-fx-k");
        }
      } else if (have !== String(want)) {
        el.style.setProperty("order", String(want), "important");
        el.setAttribute("data-fx-k", String(want));
      }
    });
  }

  // пересоздаём разделители, только если набор изменился
  function syncSeparators(bar, current, wanted) {
    if (current.map((el) => el.style.order).join("|") === wanted.join("|")) return;

    current.forEach((el) => el.remove());
    wanted.forEach((order) => {
      const sep = makeSep();
      sep.style.order = String(order);
      bar.appendChild(sep);
    });
  }

  function syncEditMode(bar, editing) {
    if (editing) {
      if (!bar.hasAttribute("data-fx-edit")) {
        bar.setAttribute("data-fx-edit", "1");
        bar.classList.add("fx-expand"); // при входе в режим — анимация раскрытия
      }
    } else {
      bar.removeAttribute("data-fx-edit");
      bar.classList.remove("fx-expand");
    }
  }

  function syncDockBar(bar) {
    const kids = Array.from(bar.children);
    const seps = kids.filter(isSep);
    const items = kids.filter((el) => !isSep(el));

    const rawExtras = items.filter(
      (el) => el.classList.contains(C.dockItem) && !KNOWN_IDS.has(el.id)
    );
    const extras = rawExtras.length >= EDIT_MIN ? rawExtras : [];
    const plan = extras.length ? planEditLayout(extras) : { order: new Map(), seps: [] };

    // разделитель ставим перед группой, если в доке есть хоть одна её кнопка
    const present = new Set(items.map((el) => el.id));
    const wantSeps = MAIN_GROUPS.flatMap((ids, g) =>
      g > 0 && ids.some((id) => present.has(id)) ? [sepOrder(g)] : []
    ).concat(plan.seps);

    applyOrders(items, plan.order);
    syncSeparators(bar, seps, wantSeps);
    syncEditMode(bar, extras.length > 0);
  }

  function syncDock() {
    document.querySelectorAll(S.bar).forEach(syncDockBar);
    watchDockHeight(document.querySelector(S.bar));
  }

  /* Окна дока живут в слое попапов сайта (z-index ниже дока) и стоят над доком
     только за счёт отступа --panel-bottom. Поэтому отступ считаем от настоящей
     высоты дока: ResizeObserver следит за ним и пишет --fx-dock-h на <html>. */
  let dockSizeObserver = null;
  let watchedDock = null;

  function setDockHeight(px) {
    const root = document.documentElement;
    const value = px ? `${Math.round(px)}px` : "";
    if (root.style.getPropertyValue("--fx-dock-h") === value) return;
    if (value) root.style.setProperty("--fx-dock-h", value);
    else root.style.removeProperty("--fx-dock-h");
  }

  function watchDockHeight(bar) {
    if (bar === watchedDock || typeof ResizeObserver !== "function") return;
    watchedDock = bar;
    dockSizeObserver ??= new ResizeObserver(() => setDockHeight(watchedDock && watchedDock.offsetHeight));
    dockSizeObserver.disconnect();
    if (bar) dockSizeObserver.observe(bar);
    else setDockHeight(0);
  }

  /* ---------- 5.4 Логотип ----------
     На странице сравнения ревизий родной контейнер стоит ниже, поэтому CSS-значения
     top мало: измеряем, где логотип стоит сейчас, и подправляем top так, чтобы его
     центр совпал с центром плашки. На обычных страницах поправка ~0. */

  let logoEl = null;

  const sameSize = (a, b) => {
    const ra = a.getBoundingClientRect();
    const rb = b.getBoundingClientRect();
    return Math.abs(ra.width - rb.width) < 4 && Math.abs(ra.height - rb.height) < 4;
  };

  // ищем по виду: блок ~212x43 у левого края, затем поднимаемся к внешней обёртке того же размера
  function findLogo() {
    const cands = document.querySelectorAll(`${D.logo}, [class*="logo" i], a[href="/"]`);

    for (const c of cands) {
      if (c.closest("#tablist, #controls, #help-menu, #profile-popup-desktop")) continue;

      const r = c.getBoundingClientRect();
      if (r.left > 40 || r.width < 120 || r.width > 320 || r.height < 30 || r.height > 70) continue;
      if (r.top + window.scrollY > 400) continue;

      let el = c;
      while (el.parentElement && el.parentElement !== document.body && sameSize(el, el.parentElement)) {
        el = el.parentElement;
      }
      return el;
    }
    return null;
  }

  function alignLogo() {
    if (!logoEl || !logoEl.isConnected) logoEl = findLogo();
    const el = logoEl;
    if (!el) return;

    let cs = getComputedStyle(el);

    // обычный блок — делаем relative, чтобы работал top
    if (cs.position === "static") {
      el.style.setProperty("position", "relative", "important");
      cs = getComputedStyle(el);
    }

    const curTop = parseFloat(cs.top) || 0;
    const target = G.pillOffset + (G.pillHeight - G.logoHeight) / 2;

    const r = el.getBoundingClientRect();
    const docTop = cs.position === "fixed" ? r.top : r.top + window.scrollY;
    const delta = target - docTop;

    if (Math.abs(delta) < 0.5) return;
    el.style.setProperty("top", curTop + delta + "px", "important");
  }

  const scheduleLogo = rafOnce(alignLogo);
  window.addEventListener("resize", scheduleLogo);
  window.addEventListener("load", scheduleLogo);

  /* ---------- 5.5 Верхняя плашка и флаги страницы ---------- */

  // Страница сравнения ревизий: адрес вида .../r9196866...r9465942
  function syncPageFlag() {
    const isDiff = /\/r\d+\D+r\d+/.test(location.pathname);
    const has = root.hasAttribute("data-fx-diff");

    if (isDiff && !has) root.setAttribute("data-fx-diff", "1");
    else if (!isDiff && has) root.removeAttribute("data-fx-diff");
  }

  function syncTopBar() {
    syncPageFlag();
    scheduleLogo();

    // разделитель между вкладками и правой группой (inbox / help / профиль)
    const tabs = document.getElementById("tablist");
    if (tabs && !tabs.querySelector(":scope > .fx-sep")) tabs.appendChild(makeSep());
  }

  /* ---------- 5.6 Видео-панель над всплывающими окнами ----------
     Любое окно, налезающее на правую колонку, поднимает видео-панель выше себя:
     высота подъёма → --fx-stack, высота панели → --fx-video-h.
     Если окно слишком высокое — панель переносится влево (data-fx-video="left"). */

  const ignoreSel = () =>
    `${S.video}, #tablist, ${S.tools}, ${S.inbox}, ${S.help}, ${S.profilePopup}, .fx-sep`;

  const videoStack = (() => {
    const tracked = new Set();
    let observedPanel = null;
    let panelWasShown = false;
    let blockedLeft = false;

    const schedule = rafOnce(update);
    const resizeObs = typeof ResizeObserver === "function" ? new ResizeObserver(schedule) : null;

    function track(el) {
      if (!(el instanceof HTMLElement) || tracked.has(el)) return;
      tracked.add(el);
      if (resizeObs) resizeObs.observe(el);
    }

    // fixed где угодно или absolute внутри дока — считаем всплывающим окном
    function consider(el, depth) {
      if (!(el instanceof HTMLElement)) return;
      if (el.closest(ignoreSel()) || el.querySelector(S.video)) return;

      const pos = getComputedStyle(el).position;
      const inDock = !!el.closest("#controls");
      // слишком широкие fixed-элементы (подложки, оверлеи) — не окна; ищем окно внутри них
      const tooWide = el.getBoundingClientRect().width > POPUP.maxW;

      if ((pos === "fixed" || (pos === "absolute" && inDock)) && !tooWide) {
        track(el);
        return;
      }

      if (depth < POPUP.maxDepth && el.childElementCount <= POPUP.maxChildren) {
        for (const child of el.children) consider(child, depth + 1);
      }
    }

    // на сколько px от низа окна должна стоять нижняя граница панели
    function computeLift(videoH) {
      const W = root.clientWidth;
      const H = window.innerHeight;
      const slot = {
        left: W - G.pillOffset - G.sideWidth,
        right: W - G.pillOffset,
        top: H - G.dockBottom - videoH,
        bottom: H - G.dockBottom,
      };

      let need = 0;

      for (const el of Array.from(tracked)) {
        if (!el.isConnected) {
          tracked.delete(el);
          if (resizeObs) resizeObs.unobserve(el);
          continue;
        }

        const cs = getComputedStyle(el);
        if (cs.display === "none" || cs.visibility === "hidden") continue;

        const r = el.getBoundingClientRect();
        if (r.width < POPUP.minW || r.height < POPUP.minH || r.width > POPUP.maxW) continue;
        if (r.right <= slot.left || r.left >= slot.right) continue;
        if (r.bottom <= slot.top || r.top >= slot.bottom) continue;

        need = Math.max(need, H - r.top + G.panelGap);
      }

      // выше окна можно подняться только до верхней плашки
      const maxNeed = Math.max(H - CONTENT_TOP - videoH, G.dockBottom);
      if (need > maxNeed + POPUP.blockTolerance) return { need: 0, blocked: true };
      return { need: Math.min(need, maxNeed), blocked: false };
    }

    function update() {
      const panel = document.querySelector(S.video);

      // панель может не добавляться в DOM, а показываться через display: none → block
      const shown = !!panel && panel.getClientRects().length > 0;
      if (shown && !panelWasShown) playEnter(panel);
      panelWasShown = shown;

      const wide = window.matchMedia(WIDE).matches;
      const videoH = panel && wide ? panel.scrollHeight : 0; // scrollHeight — без обрезки max-height
      setRootVar("--fx-video-h", videoH + "px");

      if (panel && panel !== observedPanel && resizeObs) {
        resizeObs.observe(panel);
        observedPanel = panel;
      }

      const { need, blocked } = videoH > 0 ? computeLift(videoH) : { need: 0, blocked: false };

      if (blocked !== blockedLeft) {
        blockedLeft = blocked;
        if (blocked) root.setAttribute("data-fx-video", "left");
        else root.removeAttribute("data-fx-video");
      }

      setRootVar("--fx-stack", need > G.dockBottom ? Math.ceil(need - G.dockBottom) + "px" : "0px");
    }

    return { track, consider, update, schedule };
  })();

  // окна часто появляются через анимацию — пересчитываем по её окончании
  document.addEventListener("transitionend", videoStack.schedule, true);
  document.addEventListener(
    "animationend",
    (e) => {
      videoStack.schedule();
      cleanupAnimation(e);
    },
    true
  );

  /* ---------- 5.7 Окна дока: поиск по заголовку ---------- */

  const EXCLUDE = "#tablist, #inbox-popup, #help-menu, #profile-popup-desktop";

  function tagPopupFromText(textNode) {
    const title = textNode.nodeValue.trim();
    if (!isPopupTitle(title)) return;

    let el = textNode.parentElement;
    if (!el || el.closest(EXCLUDE)) return;

    // поднимаемся до ближайшего fixed/absolute-предка подходящей ширины
    for (; el && el !== document.body; el = el.parentElement) {
      const pos = getComputedStyle(el).position;
      if (pos !== "fixed" && pos !== "absolute") continue;

      const w = el.getBoundingClientRect().width;
      if (w < POPUP.titleMinW || w > POPUP.titleMaxW) continue;

      tagPopup(el, REVISION_TITLES.has(title) ? "revisions" : "1");
      return;
    }
  }

  function tagPopup(el, kind) {
    if (!el.hasAttribute("data-fixpopup")) playEnter(el);
    if (el.getAttribute("data-fixpopup") !== "revisions") el.setAttribute("data-fixpopup", kind);
    videoStack.track(el);
  }

  /* Окна без известного заголовка (Download, «Get … Plus» и т.п.) сайт открывает
     в своём слое попапов дока. Внешний fixed-блок шириной с окно — тоже окно дока. */
  function tagLayerPopups(el = null, depth = 0) {
    if (!el) {
      document.querySelectorAll(D.popupsLayer).forEach((layer) => tagLayerPopups(layer, 0));
      return;
    }
    for (const child of el.children) {
      const w = child.getBoundingClientRect().width;
      if (getComputedStyle(child).position === "fixed" && w >= POPUP.minW && w <= POPUP.titleMaxW) {
        tagPopup(child, "1");
      } else if (depth < POPUP.maxDepth) {
        tagLayerPopups(child, depth + 1);
      }
    }
  }

  function scanForPopupTitles(node) {
    if (node.nodeType === Node.TEXT_NODE) {
      tagPopupFromText(node);
      return;
    }
    if (node.nodeType !== Node.ELEMENT_NODE) return;

    const walker = document.createTreeWalker(node, NodeFilter.SHOW_TEXT);
    let t;
    while ((t = walker.nextNode())) tagPopupFromText(t);
  }

  /* ---------- 5.8 Окна, которые закрываются только крестиком ---------- */

  function syncPinned() {
    const open = PINNED_POPUPS.some((sel) => document.querySelector(sel));
    const ours = root.getAttribute(PIN_ATTR) === PIN_VALUE;

    if (open && !root.hasAttribute(PIN_ATTR)) root.setAttribute(PIN_ATTR, PIN_VALUE);
    else if (!open && ours) root.removeAttribute(PIN_ATTR);
  }

  /* ---------- 5.9 Защита прокрутки при открытии/закрытии панелей ----------
     При закрытии поиска / My tabs / New tab сайт подбрасывает страницу вниз.
     Запоминаем прокрутку до открытия и возвращаем после закрытия: ~0.7 с откатываем
     скачки, пока пользователь сам ничего не крутил. */

  const scrollGuard = (() => {
    const GUARD_MS = 700;
    let free = window.scrollY; // последняя прокрутка, пока панелей не было
    let saved = null;
    let panelOpen = false;
    let guardUntil = 0;

    // вызывается синхронно из MutationObserver — раньше событий scroll
    function checkPanels() {
      const open = !!document.querySelector(S.panels);

      if (open && !panelOpen) {
        panelOpen = true;
        saved = free;
        guardUntil = 0;
      } else if (!open && panelOpen) {
        panelOpen = false;
        guardUntil = performance.now() + GUARD_MS;

        if (saved !== null && Math.abs(window.scrollY - saved) > 1) window.scrollTo(0, saved);
      }
    }

    window.addEventListener(
      "scroll",
      () => {
        if (panelOpen) return;

        if (saved !== null && performance.now() < guardUntil && Math.abs(window.scrollY - saved) > 1) {
          window.scrollTo(0, saved);
          return;
        }
        free = window.scrollY;
      },
      true
    );

    // пользователь сам начал крутить/нажимать — больше не вмешиваемся
    ["wheel", "touchmove", "keydown", "mousedown"].forEach((type) =>
      window.addEventListener(
        type,
        () => {
          if (!panelOpen) guardUntil = 0;
        },
        { capture: true, passive: true }
      )
    );

    return { checkPanels };
  })();

  /* ---------- 5.10 Избранное в поиске ----------
     В каждую строку поиска добавляем звёздочку. Список избранного берём тем же
     API, что и сайт (GET /api/favorites), при каждом открытии панели;
     клик — PUT / DELETE /api/favorites/{songId}. Без входа API отвечает 401 —
     тогда звёздочек нет. */

  const STAR_SVG =
    '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" ' +
    'stroke-linejoin="round" aria-hidden="true"><path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 ' +
    '1 5.8L12 16.9l-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/></svg>';

  const favorites = (() => {
    let ids = null;       // Set songId, пока панель открыта и список загружен
    let state = "idle";   // idle → loading → ready | off
    let generation = 0;   // ответ от прошлого открытия панели не применяем

    const request = (path, method) =>
      pageFetch(path, { method, credentials: "same-origin", headers: { Accept: "application/json" } });

    async function load(gen) {
      try {
        const res = await request("/api/favorites", "GET");
        if (gen !== generation) return;
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        ids = parseFavoriteIds(await res.json());
        if (gen !== generation) return;
        state = "ready";
        render();
      } catch {
        if (gen === generation) state = "off";
      }
    }

    function makeStar() {
      const star = document.createElement("span");
      star.className = "fx-star";
      star.setAttribute("role", "button");
      star.setAttribute("tabindex", "0");
      star.innerHTML = STAR_SVG;
      return star;
    }

    function paint(star, id) {
      const on = ids.has(id);
      if (star.dataset.songId !== String(id)) star.dataset.songId = String(id);
      if (star.getAttribute("aria-pressed") !== String(on)) {
        star.setAttribute("aria-pressed", String(on));
        star.title = on ? "Remove from My tabs" : "Add to My tabs";
        star.setAttribute("aria-label", star.title);
      }
    }

    function render() {
      const panel = document.querySelector(S.searchPanel);
      if (!panel || !ids) return;

      panel.querySelectorAll("a[href]").forEach((row) => {
        const id = parseSongId(row.getAttribute("href"));
        let star = row.querySelector(":scope > .fx-star");

        if (!id) {
          if (star) star.remove();
          return;
        }
        if (!star) {
          star = makeStar();
          row.appendChild(star);
        }
        paint(star, id);
      });
    }

    function sync() {
      const open = !!document.querySelector(S.searchPanel);

      if (!open) {
        if (state !== "idle") {
          generation++;
          ids = null;
          state = "idle";
        }
        return;
      }
      if (state === "idle") {
        state = "loading";
        load(generation);
        return;
      }
      if (state === "ready") render();
    }

    async function toggle(star) {
      const id = Number(star.dataset.songId);
      if (!ids || !id || star.getAttribute("aria-busy") === "true") return;

      const add = !ids.has(id);
      if (add) ids.add(id);
      else ids.delete(id);
      paint(star, id);
      star.setAttribute("aria-busy", "true");

      try {
        const res = await request(`/api/favorites/${id}`, add ? "PUT" : "DELETE");
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      } catch (e) {
        console.warn("[Songsterr Float] не удалось изменить избранное:", e);
        if (ids) {
          if (add) ids.delete(id);
          else ids.add(id);
        }
      } finally {
        star.removeAttribute("aria-busy");
        if (ids) paint(star, id);
      }
    }

    // клик по звёздочке не должен открывать таб: ловим раньше обработчиков строки
    function onActivate(e) {
      const star = e.target instanceof Element ? e.target.closest(".fx-star") : null;
      if (!star) return;
      if (e.type === "keydown" && e.key !== "Enter" && e.key !== " ") return;

      e.preventDefault();
      e.stopPropagation();
      if (e.type === "click" || e.type === "keydown") toggle(star);
    }

    ["pointerdown", "mousedown", "click", "keydown"].forEach((type) =>
      document.addEventListener(type, onActivate, true)
    );

    return { sync };
  })();

  /* ---------- 5.11 BPM на кнопке скорости ----------
     Сайт грузит JSON партий с CDN; ловим их адреса через Resource Timing и читаем
     ещё раз (браузер отдаёт из кэша) — оттуда базовый темп. Скорость берём из
     aria-label кнопки. Темп неизвестен — остаётся родная иконка. */

  const bpm = (() => {
    const songs = new Map(); // songId → { revision, base } (base null, пока грузится)

    async function load(url, part) {
      songs.set(part.song, { revision: part.revision, base: null });
      let base = null;
      try {
        const res = await pageFetch(url);
        if (res.ok) base = parseBaseBpm(await res.json());
      } catch {
        // нет темпа — нет и числа на кнопке
      }
      const cur = songs.get(part.song);
      if (!cur || cur.revision !== part.revision) return; // уже пришла другая ревизия
      if (base) {
        cur.base = base;
        sync();
      } else {
        songs.delete(part.song);
      }
    }

    function consider(url) {
      const part = parsePartUrl(url);
      if (!part) return;
      const known = songs.get(part.song);
      if (known && known.revision === part.revision) return;
      load(url, part);
    }

    function sync() {
      const btn = document.querySelector(SPEED_BTN);
      const icon = btn && btn.querySelector(SPEED_ICON);
      const box = icon && icon.parentElement;
      if (!box) return;

      const song = songs.get(parseSongId(location.pathname));
      const speed = parseSpeed(btn.getAttribute("aria-label"));
      const value = song && song.base && speed ? String(bpmAtSpeed(song.base, speed)) : null;

      if (value === null) box.removeAttribute(BPM_ATTR);
      else if (box.getAttribute(BPM_ATTR) !== value) box.setAttribute(BPM_ATTR, value);
    }

    try {
      performance.getEntriesByType("resource").forEach((e) => consider(e.name));
      if (typeof PerformanceObserver === "function") {
        // буфер Resource Timing ограничен (реклама его быстро забивает) — observer видит всё
        new PerformanceObserver((list) => list.getEntries().forEach((e) => consider(e.name)))
          .observe({ type: "resource" });
      }
    } catch {
      // нет Resource Timing — кнопка остаётся родной
    }

    return { sync };
  })();

  /* ---------- 5.12 Пресеты скорости ----------
     В окне скорости прячем родные пресеты и ставим свои (SPEED.presets) перед кнопкой
     «− | +». Скорость выставляем родным ползунком окна: значение через нативный
     сеттер + input/change — так React его принимает. Шкалу ползунка берём из родных
     пресетов, поэтому она не устаревает. */
  const speedPresets = (() => {
    const PERCENT = /^(\d+)\s*%$/;
    const valueSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value").set;

    function setSpeed(slider, speed, stops) {
      valueSetter.call(slider, String(speedToSlider(speed, stops)));
      slider.dispatchEvent(new Event("input", { bubbles: true }));
      slider.dispatchEvent(new Event("change", { bubbles: true }));
    }

    function sync() {
      const pop = document.querySelector(SPEED.popup);
      const slider = pop && pop.querySelector('input[type="range"]');
      if (!slider) return;
      const natives = [...pop.querySelectorAll("button")].filter(
        (b) => !b.hasAttribute(SPEED.attr) && PERCENT.test(b.textContent.trim())
      );
      if (natives.length < 2) return;
      const stops = natives.map((b) => Number(PERCENT.exec(b.textContent.trim())[1])).sort((a, b) => a - b);
      const grid = natives[0].parentElement;

      natives.forEach((b) => b.hasAttribute(SPEED.hide) || b.setAttribute(SPEED.hide, ""));

      // вид — общие классы родных пресетов (без класса активного, он есть только у одного)
      const shared = [...natives[0].classList].filter((c) => natives.every((b) => b.classList.contains(c)));
      const anchor = [...grid.children].find((b) => !natives.includes(b) && !b.hasAttribute(SPEED.attr)) || null;
      for (const v of SPEED.presets) {
        let b = grid.querySelector(`:scope > [${SPEED.attr}="${v}"]`);
        if (!b) {
          b = document.createElement("button");
          b.type = "button";
          b.setAttribute(SPEED.attr, String(v));
          b.textContent = `${v}%`;
          b.addEventListener("click", () => {
            const s = pop.isConnected && pop.querySelector('input[type="range"]');
            if (s) setSpeed(s, v, stops);
          });
          grid.insertBefore(b, anchor);
        }
        const cls = shared.join(" ");
        if (b.className !== cls) b.className = cls;
      }

      const current = parseSpeed(slider.getAttribute("aria-valuetext"));
      grid.querySelectorAll(`:scope > [${SPEED.attr}]`).forEach((b) => {
        const pressed = String(Number(b.getAttribute(SPEED.attr)) === current);
        if (b.getAttribute("aria-pressed") !== pressed) b.setAttribute("aria-pressed", pressed);
      });
    }

    return { sync };
  })();

  /* ---------- 5.13 Строй (pitch shift) в доке ----------
     Кнопка в доке — копия кнопки тюнера (тот же вид без её обработчиков) с камертоном
     родной кнопки строя. Клик нажимает родную кнопку; её окно помечаем как окно дока
     (data-fixpopup) — CSS ставит его в правую колонку над доком. Повторный клик закрывает:
     открыто ли окно, смотрим на pointerdown — сайт может закрыть его «кликом снаружи»
     раньше, чем дойдёт наш click. */
  const pitch = (() => {
    const SVG_NS = "http://www.w3.org/2000/svg";
    const STATE_ATTRS = ["aria-pressed", "aria-expanded", "aria-checked", "aria-selected", "data-state", "disabled", "style"];
    const STATE_CLASS = /active|selected|pressed|open|checked/i;
    // свой камертон — если родного значка нет на странице
    const FALLBACK_ICON = "M5 0h2v9a1 1 0 0 0 2 0V0h2v9a3 3 0 0 1-2 2.83V16H7v-4.17A3 3 0 0 1 5 9z M0 17h16v2H0z";

    let press = null; // { open } — было ли окно открыто на pointerdown по нашей кнопке
    let watched = [];
    const nativeObs = new MutationObserver(() => paint());

    const findTrigger = () => PITCH.triggers.map((sel) => document.querySelector(sel)).find(Boolean) || null;
    const isOpen = () => !!document.querySelector(PITCH.popup);
    const ourButton = (e) => (e.target instanceof Element ? e.target.closest(`#${PITCH.id}`) : null);

    // у <g> в SVG нет .click() — шлём событие, React его ловит так же
    const mouse = (el, type) =>
      el.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, view: window }));
    const pressTrigger = (el) => mouse(el, "click");

    /* Закрыть окно. Клик в доке сайт «кликом снаружи» не считает, а родной значок окно
       только открывает — поэтому по очереди: Esc, клик по пустому месту, значок. */
    function close(trigger) {
      const steps = [
        // Esc — с самого окна: всплывает и через React, и до document
        () => (document.querySelector(PITCH.popup) || document).dispatchEvent(
          new KeyboardEvent("keydown", { key: "Escape", code: "Escape", keyCode: 27, bubbles: true })
        ),
        () => ["pointerdown", "mousedown", "pointerup", "mouseup", "click"].forEach((t) => mouse(document.body, t)),
        () => pressTrigger(trigger),
      ];
      for (const step of steps) {
        if (!isOpen()) return;
        step();
      }
    }

    function icon(svg) {
      const native = [...document.querySelectorAll(`${PITCH.native} > path`)].map((p) => {
        const c = p.cloneNode(false);
        c.removeAttribute("id");
        c.removeAttribute("class");
        return c;
      });
      if (!native.length) {
        const p = document.createElementNS(SVG_NS, "path");
        p.setAttribute("d", FALLBACK_ICON);
        native.push(p);
      }
      svg.replaceChildren(...native);
      svg.setAttribute("viewBox", "-1 -1 18 21");
      svg.setAttribute("fill", "currentColor");
      svg.setAttribute("aria-hidden", "true");
    }

    // копия кнопки-образца без id, состояния «нажата» и всего, кроме значка
    function build(bar) {
      const tpl = PITCH.templates.map((id) => bar.querySelector(`:scope > #${id}`)).find(Boolean);
      const btnTpl = tpl && tpl.querySelector("button");
      if (!btnTpl) return null;

      const item = tpl.cloneNode(true);
      [item, ...item.querySelectorAll("*")].forEach((el) => {
        el.removeAttribute("id");
        STATE_ATTRS.forEach((a) => el.removeAttribute(a));
        [...el.classList].filter((c) => STATE_CLASS.test(c)).forEach((c) => el.classList.remove(c));
      });
      item.id = PITCH.id;

      const btn = item.querySelector("button");
      let svg = btn.querySelector("svg");
      if (svg) {
        for (let el = svg; el !== btn; el = el.parentNode) {
          [...el.parentNode.childNodes].forEach((n) => n !== el && n.remove());
        }
      } else {
        svg = document.createElementNS(SVG_NS, "svg");
        btn.replaceChildren(svg);
      }
      icon(svg);
      btn.type = "button";
      btn.setAttribute("aria-haspopup", "dialog");
      btn.setAttribute("aria-label", "Shift pitch");
      btn.title = "Shift pitch";

      const badge = document.createElement("span");
      badge.className = PITCH.badge;
      badge.hidden = true;
      item.appendChild(badge);
      return item;
    }

    // текущий сдвиг: из значка родной кнопки, иначе из открытого окна
    function currentShift() {
      const badge = document.querySelector(`${PITCH.native} text`);
      const value = document.querySelector(`${PITCH.popup} [aria-label="Current key"] > :first-child`);
      return parseShift(badge && badge.textContent) ?? parseShift(value && value.textContent);
    }

    // кнопка сброса («Shift to original pitch», не «Convert to standard») → «Reset to EBGDAD»
    function paintReset(shift) {
      const reset = document.querySelector(`${PITCH.popup} > button[aria-label*="original" i]`);
      if (!reset) return;
      // одна строка букв — первые в документе с общим родителем
      const first = document.querySelector(PITCH.notes);
      const notes = first ? [...first.parentNode.children].filter((el) => el.matches(PITCH.notes)) : [];
      const tuning = shift ? originalTuning(notes.map((el) => el.textContent), shift) : null;
      const label = tuning ? `Reset to ${tuning}` : null;
      if (label === null) reset.removeAttribute(PITCH.reset);
      else if (reset.getAttribute(PITCH.reset) !== label) reset.setAttribute(PITCH.reset, label);
    }

    function paint() {
      const shift = currentShift();
      paintReset(shift);
      const item = document.getElementById(PITCH.id);
      const badge = item && item.querySelector(`.${PITCH.badge}`);
      if (!badge) return;
      const label = shift ? formatShift(shift) : "";
      if (badge.textContent !== label) badge.textContent = label;
      if (badge.hidden !== !label) badge.hidden = !label;
      const btn = item.querySelector("button");
      const title = label ? `Shift pitch (${label})` : "Shift pitch";
      if (btn && btn.title !== title) btn.title = title;
    }

    // сдвиг меняется текстом внутри значка — его общий наблюдатель не видит
    // (и число в открытом окне — тоже текстом)
    function watch(native, pop) {
      if (native === watched[0] && pop === watched[1]) return;
      watched = [native, pop];
      nativeObs.disconnect();
      [native, pop].forEach((el) => el && nativeObs.observe(el, { subtree: true, childList: true, characterData: true }));
    }

    function sync() {
      const bar = document.querySelector(S.bar);
      let item = document.getElementById(PITCH.id);
      if (item && item.parentElement !== bar) {
        item.remove(); // док пересоздан — кнопку тоже
        item = null;
      }
      if (!bar) return;
      if (!item) {
        item = build(bar);
        if (!item) return;
        bar.appendChild(item);
      }

      const hidden = !findTrigger();
      if (item.hidden !== hidden) item.hidden = hidden;

      const pop = document.querySelector(PITCH.popup);
      if (pop) tagPopup(pop, "1");
      const btn = item.querySelector("button");
      if (btn.getAttribute("aria-expanded") !== String(!!pop)) btn.setAttribute("aria-expanded", String(!!pop));

      watch(document.querySelector(PITCH.native), pop);
      paint();
    }

    window.addEventListener("pointerdown", (e) => {
      press = ourButton(e) ? { open: isOpen() } : null;
    }, true);

    document.addEventListener("click", (e) => {
      if (!ourButton(e)) return;
      const trigger = findTrigger();
      const wasOpen = press ? press.open : isOpen(); // без pointerdown — Enter/пробел с клавиатуры
      press = null;
      if (!trigger) return;
      if (!wasOpen && !isOpen()) pressTrigger(trigger);
      else if (wasOpen && isOpen()) close(trigger); // сайт сам не закрыл
      // закрыто на pointerdown, а сайт уже успел открыть, или было открыто и сайт закрыл — ничего
    }, true);

    return { sync };
  })();

  /* ==========================================================
     6. ЗАПУСК
     ========================================================== */

  function watchDom() {
    const pending = new Set();
    let queued = false;
    // id — панели поиска и т.п. распознаются по id, он может смениться на месте;
    // href — строки поиска переиспользуются под другие песни;
    // aria-label — в нём кнопка скорости сообщает текущую скорость
    const opts = {
      childList: true, subtree: true, attributes: true, attributeFilter: ["id", "href", "aria-label"],
    };

    const mo = new MutationObserver((mutations) => {
      scrollGuard.checkPanels();

      for (const m of mutations) m.addedNodes.forEach((n) => pending.add(n));

      if (queued) return;
      queued = true;
      requestAnimationFrame(flush);
    });

    function flush() {
      queued = false;

      // отключаем наблюдатель, чтобы свои вставки (разделители и т.п.) не зацикливали его
      mo.disconnect();

      try {
        resolveModules();

        let considered = 0;

        pending.forEach((node) => {
          markEnter(node);
          scanForPopupTitles(node);
          if (node.nodeType === Node.ELEMENT_NODE && considered++ < POPUP.maxCandidatesPerBatch) {
            videoStack.consider(node, 0);
          }
        });
        pending.clear();

        tagLayerPopups();
        syncDock();
        syncTopBar();
        syncPinned();
        favorites.sync();
        bpm.sync();
        speedPresets.sync();
        pitch.sync();
        videoStack.update();
      } finally {
        mo.observe(document.body, opts);
      }
    }

    mo.observe(document.body, opts);
  }

  function init() {
    watchDom();
    resolveModules();
    syncDock();
    syncTopBar();
    syncPinned();
    favorites.sync();
    bpm.sync();
    speedPresets.sync();
    pitch.sync();
  }

  if (document.body) init();
  else document.addEventListener("DOMContentLoaded", init);
})();
