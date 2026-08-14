(function () {
  "use strict";

  var STORAGE_KEY = "mi-hipoteca-personalization-v1";
  var DB_NAME = "mi-hipoteca-personalization";
  var DB_STORE = "images";
  var MAX_IMAGE_SIZE = 8 * 1024 * 1024;
  var DEFAULT_CARD = "mortgage-summary";
  var DEFAULT_LAYOUT = { fit: "fit", x: 50, y: 50, scale: 100, opacity: 100, mirror: false };
  var EMPTY_LIGHT_LAYOUT = { fit: "fit", x: 0, y: 0, scale: 0, opacity: 0, mirror: false };
  var SIDEBAR_HOME_LAYOUT = { fit: "fit", x: 69, y: 58, scale: 100, opacity: 100, mirror: true };
  var DEFAULT_IMAGE = { imageKey: "", imageName: "", originalMode: "visible", userHidden: false };
  var EMPTY_LIGHT_IMAGE = { imageKey: "", imageName: "", originalMode: "hidden", userHidden: true };
  var LAYOUT_KEYS = ["fit", "x", "y", "scale", "opacity", "mirror"];
  var IMAGE_KEYS = ["imageKey", "imageName", "originalMode", "userHidden"];
  var cards = Array.from(document.querySelectorAll("[data-custom-card]"));
  var panel = document.getElementById("personalization-panel");
  if (!panel || !cards.length || !window.indexedDB) return;

  var controls = {
    open: document.getElementById("customize-summary"),
    close: document.getElementById("personalization-close"),
    cancel: document.getElementById("personalization-cancel"),
    save: document.getElementById("personalization-save"),
    backdrop: document.getElementById("personalization-backdrop"),
    profile: document.getElementById("personalization-profile"),
    newProfile: document.getElementById("personalization-new-profile"),
    renameProfile: document.getElementById("personalization-rename-profile"),
    deleteProfile: document.getElementById("personalization-delete-profile"),
    cardName: document.getElementById("personalization-card-name"),
    image: document.getElementById("personalization-image"),
    imageActionLabel: document.getElementById("personalization-image-action-label"),
    removeImage: document.getElementById("personalization-remove-image"),
    fileName: document.getElementById("personalization-file-name"),
    fit: document.getElementById("personalization-fit"),
    x: document.getElementById("personalization-x"),
    y: document.getElementById("personalization-y"),
    scale: document.getElementById("personalization-scale"),
    opacity: document.getElementById("personalization-opacity"),
    mirror: document.getElementById("personalization-mirror"),
    xOutput: document.getElementById("personalization-x-output"),
    yOutput: document.getElementById("personalization-y-output"),
    scaleOutput: document.getElementById("personalization-scale-output"),
    opacityOutput: document.getElementById("personalization-opacity-output"),
    scaleRow: document.getElementById("personalization-scale-row"),
    resetCard: document.getElementById("personalization-reset-card"),
    resetAll: document.getElementById("personalization-reset-all")
  };
  var store = loadStore();
  var savedSnapshot = "";
  var selectedCard = DEFAULT_CARD;
  var editingTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
  var isOpen = false;
  var dbPromise = openDatabase();
  var imageUrls = new Map();
  var sessionImageKeys = [];
  var factoryCards = {};
  var profileDefaults = {};

  function clone(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function freshStore() {
    return { version: 8, activeProfile: "default", profiles: { default: { name: "Mi estilo", cards: {} } } };
  }

  function clampNumber(value, fallback, minimum, maximum) {
    var number = Number(value);
    if (!Number.isFinite(number)) number = fallback;
    return Math.min(maximum, Math.max(minimum, number));
  }

  function normalizeFit(value) {
    if (value === "overlay" || value === "contain" || value === "custom") return "overlay";
    return "fit";
  }

  function normalizeLayout(value) {
    value = value || {};
    return {
      fit: normalizeFit(value.fit),
      x: clampNumber(value.x, DEFAULT_LAYOUT.x, 0, 100),
      y: clampNumber(value.y, DEFAULT_LAYOUT.y, 0, 100),
      scale: clampNumber(value.scale, DEFAULT_LAYOUT.scale, 0, 300),
      opacity: clampNumber(value.opacity, DEFAULT_LAYOUT.opacity, 0, 100),
      mirror: Boolean(value.mirror)
    };
  }

  function normalizeImage(value) {
    value = value || {};
    return {
      imageKey: typeof value.imageKey === "string" ? value.imageKey : "",
      imageName: typeof value.imageName === "string" ? value.imageName : "",
      originalMode: ["visible", "editable", "hidden"].indexOf(value.originalMode) >= 0 ? value.originalMode : "visible",
      userHidden: Boolean(value.userHidden)
    };
  }

  function migrateStore(source) {
    if (!source || !source.profiles || !Object.keys(source.profiles).length) return freshStore();
    var previousVersion = Number(source.version) || 1;
    Object.keys(source.profiles).forEach(function (profileId) {
      var profile = source.profiles[profileId];
      profile.cards = profile.cards || {};
      Object.keys(profile.cards).forEach(function (cardId) {
        var oldCard = profile.cards[cardId] || {};
        if (oldCard.layouts && oldCard.images) {
          profile.cards[cardId] = {
            layouts: {
              light: normalizeLayout(oldCard.layouts.light),
              dark: normalizeLayout(oldCard.layouts.dark)
            },
            images: {
              light: normalizeImage(oldCard.images.light),
              dark: normalizeImage(oldCard.images.dark)
            }
          };
          return;
        }
        if (oldCard.layout && oldCard.images) {
          var sharedLayout = normalizeLayout(oldCard.layout);
          profile.cards[cardId] = {
            layouts: { light: clone(sharedLayout), dark: clone(sharedLayout) },
            images: {
              light: normalizeImage(oldCard.images.light),
              dark: normalizeImage(oldCard.images.dark)
            }
          };
          return;
        }
        var layoutSource = oldCard.light || oldCard.dark || oldCard;
        profile.cards[cardId] = {
          layouts: {
            light: normalizeLayout(oldCard.light || layoutSource),
            dark: normalizeLayout(oldCard.dark || layoutSource)
          },
          images: {
            light: normalizeImage(oldCard.light),
            dark: normalizeImage(oldCard.dark)
          }
        };
      });
      Object.keys(profile.initialCards || {}).forEach(function (cardId) {
        var initialCard = profile.initialCards[cardId];
        if (!initialCard.layouts || !initialCard.images) return;
        initialCard.layouts.light = normalizeLayout(initialCard.layouts.light);
        initialCard.layouts.dark = normalizeLayout(initialCard.layouts.dark);
        initialCard.images.light = normalizeImage(initialCard.images.light);
        initialCard.images.dark = normalizeImage(initialCard.images.dark);
      });
      if (previousVersion < 8) {
        [profile.cards, profile.initialCards || {}].forEach(function (profileCards) {
          Object.keys(profileCards).forEach(function (cardId) {
            profileCards[cardId].layouts = profileCards[cardId].layouts || {};
            profileCards[cardId].layouts.light = clone(EMPTY_LIGHT_LAYOUT);
            profileCards[cardId].images = profileCards[cardId].images || {};
            profileCards[cardId].images.light = clone(EMPTY_LIGHT_IMAGE);
          });
        });
      }
    });
    source.version = 8;
    if (!source.profiles[source.activeProfile]) source.activeProfile = Object.keys(source.profiles)[0];
    return source;
  }

  function loadStore() {
    try {
      return migrateStore(JSON.parse(localStorage.getItem(STORAGE_KEY) || "null"));
    } catch (error) {
      return freshStore();
    }
  }

  function activeProfile() {
    return store.profiles[store.activeProfile];
  }

  function cardConfig(cardId, create) {
    var profile = activeProfile();
    if (!profile.cards[cardId] && create) {
      profile.cards[cardId] = {
        layouts: { light: clone(EMPTY_LIGHT_LAYOUT), dark: clone(DEFAULT_LAYOUT) },
        images: { light: clone(EMPTY_LIGHT_IMAGE), dark: clone(DEFAULT_IMAGE) }
      };
    }
    return profile.cards[cardId] || null;
  }

  function cardSettings(cardId, theme, create) {
    var config = cardConfig(cardId, create);
    var fallbackLayout = theme === "light" ? EMPTY_LIGHT_LAYOUT : DEFAULT_LAYOUT;
    var fallbackImage = theme === "light" ? EMPTY_LIGHT_IMAGE : DEFAULT_IMAGE;
    if (!config) return Object.assign({}, fallbackLayout, fallbackImage);
    config.layouts = config.layouts || {};
    if (!config.layouts[theme] && create) config.layouts[theme] = clone(fallbackLayout);
    var layout = normalizeLayout(config.layouts[theme] || fallbackLayout);
    config.images = config.images || {};
    if (!config.images[theme] && create) config.images[theme] = clone(fallbackImage);
    return Object.assign({}, fallbackLayout, layout, fallbackImage, normalizeImage(config.images[theme] || fallbackImage));
  }

  function setCardSettings(cardId, theme, value) {
    var config = cardConfig(cardId, true);
    var layout = {};
    var image = {};
    LAYOUT_KEYS.forEach(function (key) { layout[key] = value[key]; });
    IMAGE_KEYS.forEach(function (key) { image[key] = value[key]; });
    config.layouts[theme] = normalizeLayout(layout);
    config.images[theme] = normalizeImage(image);
  }

  function openDatabase() {
    return new Promise(function (resolve, reject) {
      var request = indexedDB.open(DB_NAME, 1);
      request.onupgradeneeded = function () {
        if (!request.result.objectStoreNames.contains(DB_STORE)) request.result.createObjectStore(DB_STORE);
      };
      request.onsuccess = function () { resolve(request.result); };
      request.onerror = function () { reject(request.error); };
    });
  }

  function putImage(key, file) {
    return dbPromise.then(function (db) {
      return new Promise(function (resolve, reject) {
        var request = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).put(file, key);
        request.onsuccess = function () { resolve(); };
        request.onerror = function () { reject(request.error); };
      });
    });
  }

  function getImage(key) {
    return dbPromise.then(function (db) {
      return new Promise(function (resolve, reject) {
        var request = db.transaction(DB_STORE, "readonly").objectStore(DB_STORE).get(key);
        request.onsuccess = function () { resolve(request.result || null); };
        request.onerror = function () { reject(request.error); };
      });
    });
  }

  function deleteImage(key) {
    if (!key) return Promise.resolve();
    if (imageUrls.has(key)) {
      URL.revokeObjectURL(imageUrls.get(key));
      imageUrls.delete(key);
    }
    return dbPromise.then(function (db) {
      return new Promise(function (resolve) {
        var request = db.transaction(DB_STORE, "readwrite").objectStore(DB_STORE).delete(key);
        request.onsuccess = request.onerror = function () { resolve(); };
      });
    });
  }

  function imageUrl(key) {
    if (!key) return Promise.resolve("");
    if (imageUrls.has(key)) return Promise.resolve(imageUrls.get(key));
    return getImage(key).then(function (blob) {
      if (!blob) return "";
      var url = URL.createObjectURL(blob);
      imageUrls.set(key, url);
      return url;
    });
  }

  function sourceIllustration(card) {
    return card ? card.querySelector(".theme-illustration:not(.custom-card-original)") : null;
  }

  function currentIllustrationSource(card, theme) {
    var illustration = sourceIllustration(card);
    if (!illustration) return "";
    var image = illustration.querySelector(theme === "dark" ? ".illustration-dark" : ".illustration-light");
    if (!image) image = illustration.querySelector("img");
    return image ? image.currentSrc || image.src : "";
  }

  function currentIllustrationName(card, theme) {
    var source = currentIllustrationSource(card, theme);
    if (!source) return "";
    try {
      var path = new URL(source, window.location.href).pathname;
      return decodeURIComponent(path.split("/").pop()) || "Imagen";
    } catch (error) {
      return decodeURIComponent(source.split(/[\\/]/).pop().split("?")[0]) || "Imagen";
    }
  }

  function hasPairedIllustration(card) {
    return Boolean(currentIllustrationSource(card, "light") && currentIllustrationSource(card, "dark"));
  }

  function linkOriginalVariants(card, config) {
    if (!hasPairedIllustration(card) || !config || !config.images) return;
    var dark = config.images.dark || clone(DEFAULT_IMAGE);
    if (!dark.imageKey && !dark.userHidden) {
      dark.imageName = currentIllustrationName(card, "dark") || "Imagen";
      dark.originalMode = "editable";
    }
    config.images.dark = dark;
  }

  function transformIsMirrored(element) {
    if (!element) return false;
    var transform = window.getComputedStyle(element).transform;
    if (!transform || transform === "none") return false;
    var match = transform.match(/^matrix\(([^,]+)/);
    return Boolean(match && Number(match[1]) < 0);
  }

  function measuredOriginalLayout(card) {
    var illustration = sourceIllustration(card);
    if (!illustration) return clone(DEFAULT_LAYOUT);
    var cardRect = card.getBoundingClientRect();
    var illustrationRect = illustration.getBoundingClientRect();
    var image = illustration.querySelector("img");
    return normalizeLayout({
      fit: "fit",
      x: cardRect.width ? ((illustrationRect.left + illustrationRect.width / 2 - cardRect.left) / cardRect.width) * 100 : 50,
      y: cardRect.height ? ((illustrationRect.top + illustrationRect.height / 2 - cardRect.top) / cardRect.height) * 100 : 50,
      scale: 100,
      opacity: Math.round(clampNumber(window.getComputedStyle(illustration).opacity, 1, 0.05, 1) * 100),
      mirror: transformIsMirrored(illustration) || transformIsMirrored(image)
    });
  }

  function factoryLayout(card) {
    return card.dataset.customCard === "sidebar-home"
      ? clone(SIDEBAR_HOME_LAYOUT)
      : measuredOriginalLayout(card);
  }

  function factoryImage(card, theme) {
    if (!currentIllustrationSource(card, theme)) return clone(DEFAULT_IMAGE);
    return { imageKey: "", imageName: currentIllustrationName(card, theme) || "Imagen", originalMode: "editable", userHidden: false };
  }

  function captureFactoryCards() {
    cards.forEach(function (card) {
      var cardId = card.dataset.customCard;
      var layout = factoryLayout(card);
      factoryCards[cardId] = {
        layouts: { light: clone(EMPTY_LIGHT_LAYOUT), dark: clone(layout) },
        images: {
          light: clone(EMPTY_LIGHT_IMAGE),
          dark: factoryImage(card, "dark")
        }
      };
    });
  }

  function activateExistingIllustration(card) {
    if (!currentIllustrationSource(card, "light") && !currentIllustrationSource(card, "dark")) return;
    var existing = cardConfig(card.dataset.customCard, false);
    if (!existing) {
      activeProfile().cards[card.dataset.customCard] = clone(factoryCards[card.dataset.customCard]);
    }
    var config = cardConfig(card.dataset.customCard, true);
    ["dark"].forEach(function (theme) {
      if (!currentIllustrationSource(card, theme)) return;
      var image = config.images[theme] || clone(DEFAULT_IMAGE);
      if (!image.imageKey && !image.userHidden) {
        image.imageName = currentIllustrationName(card, theme) || "Imagen";
        image.originalMode = "editable";
        config.images[theme] = image;
      }
    });
    linkOriginalVariants(card, config);
  }

  function ensureOriginalLayer(card) {
    var layer = card.querySelector(":scope > .custom-card-original");
    var source = sourceIllustration(card);
    if (!source) return null;
    var theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    var url = currentIllustrationSource(card, theme);
    if (layer) {
      var existingImage = layer.querySelector("img");
      if (existingImage && url) existingImage.src = url;
      return layer;
    }
    var rect = source.getBoundingClientRect();
    var sourceImage = source.querySelector("img");
    var sourceImageStyle = sourceImage ? window.getComputedStyle(sourceImage) : null;
    layer = document.createElement("span");
    layer.className = "custom-card-original";
    layer.setAttribute("aria-hidden", "true");
    var image = document.createElement("img");
    image.className = "custom-card-original-image";
    image.src = url;
    image.alt = "";
    layer.appendChild(image);
    card.style.setProperty("--custom-original-width", Math.max(1, rect.width).toFixed(2) + "px");
    card.style.setProperty("--custom-original-height", Math.max(1, rect.height).toFixed(2) + "px");
    card.style.setProperty("--custom-original-object-fit", sourceImageStyle ? sourceImageStyle.objectFit : "contain");
    card.style.setProperty("--custom-original-object-position", sourceImageStyle ? sourceImageStyle.objectPosition : "center");
    card.insertBefore(layer, card.firstChild);
    return layer;
  }

  function ensureCustomLayer(card) {
    var layer = card.querySelector(":scope > .custom-card-background");
    if (layer) return layer;
    layer = document.createElement("span");
    layer.className = "custom-card-background";
    layer.setAttribute("aria-hidden", "true");
    layer.innerHTML = "<img alt=\"\">";
    card.insertBefore(layer, card.firstChild);
    return layer;
  }

  function applyCardStyles(card, settings) {
    card.style.setProperty("--custom-card-anchor-x", settings.x + "%");
    card.style.setProperty("--custom-card-anchor-y", settings.y + "%");
    card.style.setProperty("--custom-card-scale", String(settings.scale / 100));
    card.style.setProperty("--custom-card-opacity", String(settings.opacity / 100));
    card.style.setProperty("--custom-card-mirror", settings.mirror ? "-1" : "1");
    card.style.setProperty("--custom-card-mode-scale", normalizeFit(settings.fit) === "overlay" ? "1.1" : "1");
    card.dataset.customFit = normalizeFit(settings.fit);
  }

  function applyCard(card, settings) {
    var source = sourceIllustration(card);
    var customLayer = card.querySelector(":scope > .custom-card-background");
    var originalLayer = card.querySelector(":scope > .custom-card-original");
    applyCardStyles(card, settings);
    card.classList.remove("has-custom-background", "has-custom-original", "hide-custom-original");
    delete card.dataset.customImageLayer;

    if (settings.imageKey) {
      if (source) source.classList.add("personalization-source-hidden");
      if (originalLayer) originalLayer.hidden = true;
      return imageUrl(settings.imageKey).then(function (url) {
        if (!url) return;
        var layer = ensureCustomLayer(card);
        layer.hidden = false;
        layer.querySelector("img").src = url;
        card.classList.add("has-custom-background");
        card.dataset.customImageLayer = "active";
      });
    }

    if (customLayer) customLayer.hidden = true;
    if (settings.originalMode === "editable") {
      if (source) source.classList.add("personalization-source-hidden");
      originalLayer = ensureOriginalLayer(card);
      if (originalLayer) originalLayer.hidden = false;
      card.classList.add("has-custom-original");
    } else if (settings.originalMode === "hidden") {
      if (source) source.classList.add("personalization-source-hidden");
      if (originalLayer) originalLayer.hidden = true;
      card.classList.add("hide-custom-original");
    } else {
      if (source) source.classList.remove("personalization-source-hidden");
      if (originalLayer) originalLayer.hidden = true;
    }
    return Promise.resolve();
  }

  function applyProfile() {
    var theme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    return Promise.all(cards.map(function (card) {
      return applyCard(card, cardSettings(card.dataset.customCard, theme, false));
    }));
  }

  function activateProfileIllustrations() {
    cards.forEach(activateExistingIllustration);
  }

  function rememberProfileDefaults(force) {
    var profileId = store.activeProfile;
    var profile = activeProfile();
    if (force || !profile.initialCards) profile.initialCards = clone(profile.cards || {});
    profileDefaults[profileId] = clone(profile.initialCards);
  }

  function referencedImageKeys(source) {
    var keys = [];
    Object.keys(source.profiles).forEach(function (profileId) {
      var profile = source.profiles[profileId];
      [profile.cards || {}, profile.initialCards || {}].forEach(function (profileCards) {
        Object.keys(profileCards).forEach(function (cardId) {
          var images = profileCards[cardId].images || {};
          ["light", "dark"].forEach(function (theme) {
            if (images[theme] && images[theme].imageKey) keys.push(images[theme].imageKey);
          });
        });
      });
    });
    return keys;
  }

  function fillProfiles() {
    controls.profile.innerHTML = Object.keys(store.profiles).map(function (id) {
      return "<option value=\"" + id + "\">" + escapeHtml(store.profiles[id].name) + "</option>";
    }).join("");
    controls.profile.value = store.activeProfile;
    controls.deleteProfile.disabled = Object.keys(store.profiles).length === 1;
  }

  function escapeHtml(value) {
    return String(value).replace(/[&<>\"]/g, function (character) {
      return { "&": "&amp;", "<": "&lt;", ">": "&gt;", "\"": "&quot;" }[character];
    });
  }

  function syncEditor() {
    var card = document.querySelector("[data-custom-card=\"" + selectedCard + "\"]");
    var settings = cardSettings(selectedCard, editingTheme, false);
    controls.cardName.textContent = card ? card.dataset.cardLabel : "Tarjeta";
    controls.fit.value = normalizeFit(settings.fit);
    controls.x.value = settings.x;
    controls.y.value = settings.y;
    controls.scale.value = settings.scale / 3;
    controls.opacity.value = settings.opacity;
    controls.mirror.checked = Boolean(settings.mirror);
    var hasOriginal = Boolean(currentIllustrationSource(card, editingTheme));
    var hasActiveImage = Boolean(settings.imageKey || (hasOriginal && settings.originalMode !== "hidden"));
    controls.fileName.textContent = settings.imageKey
      ? (settings.imageName || "Imagen seleccionada")
      : (hasActiveImage ? (currentIllustrationName(card, editingTheme) || "Imagen") : "Sin imagen personalizada");
    controls.removeImage.disabled = !settings.imageKey && (!hasOriginal || settings.originalMode === "hidden");
    controls.imageActionLabel.textContent = hasActiveImage ? "Sustituir imagen" : "Elegir imagen";
    controls.scaleRow.hidden = false;
    controls.xOutput.textContent = settings.x + "%";
    controls.yOutput.textContent = settings.y + "%";
    controls.scaleOutput.textContent = Math.round(settings.scale / 3) + "%";
    controls.opacityOutput.textContent = settings.opacity + "%";
    document.querySelectorAll("[data-personalization-theme]").forEach(function (button) {
      button.classList.toggle("active", button.dataset.personalizationTheme === editingTheme);
    });
    cards.forEach(function (item) { item.classList.toggle("custom-card-selected", item.dataset.customCard === selectedCard); });
  }

  function updateFromControls() {
    var settings = cardSettings(selectedCard, editingTheme, true);
    settings.fit = normalizeFit(controls.fit.value);
    settings.x = Number(controls.x.value);
    settings.y = Number(controls.y.value);
    settings.scale = Number(controls.scale.value) * 3;
    settings.opacity = Number(controls.opacity.value);
    settings.mirror = controls.mirror.checked;
    setCardSettings(selectedCard, editingTheme, settings);
    controls.xOutput.textContent = settings.x + "%";
    controls.yOutput.textContent = settings.y + "%";
    controls.scaleOutput.textContent = Math.round(Number(controls.scale.value)) + "%";
    controls.opacityOutput.textContent = settings.opacity + "%";
    if (document.documentElement.dataset.theme === editingTheme) {
      var card = document.querySelector("[data-custom-card=\"" + selectedCard + "\"]");
      if (card) applyCardStyles(card, settings);
    }
  }

  function switchVisibleTheme(theme) {
    editingTheme = theme;
    if (document.documentElement.dataset.theme !== theme) document.getElementById("theme-mode-switch").click();
    syncEditor();
  }

  function openPanel() {
    activateProfileIllustrations();
    rememberProfileDefaults();
    savedSnapshot = JSON.stringify(store);
    sessionImageKeys = [];
    editingTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    isOpen = true;
    panel.hidden = false;
    controls.backdrop.hidden = false;
    panel.setAttribute("aria-hidden", "false");
    document.body.classList.add("personalization-active");
    controls.open.setAttribute("aria-pressed", "true");
    fillProfiles();
    applyProfile().then(syncEditor);
    window.requestAnimationFrame(function () { panel.classList.add("open"); });
  }

  function finishClose() {
    panel.hidden = true;
    controls.backdrop.hidden = true;
  }

  function closePanel(keepChanges) {
    if (!isOpen) return;
    isOpen = false;
    if (!keepChanges && savedSnapshot) {
      store = migrateStore(JSON.parse(savedSnapshot));
      var retainedKeys = referencedImageKeys(store);
      sessionImageKeys.filter(function (key) { return retainedKeys.indexOf(key) === -1; }).forEach(deleteImage);
      applyProfile();
    }
    panel.classList.remove("open");
    panel.setAttribute("aria-hidden", "true");
    document.body.classList.remove("personalization-active");
    controls.open.setAttribute("aria-pressed", "false");
    cards.forEach(function (card) { card.classList.remove("custom-card-selected"); });
    window.setTimeout(finishClose, 220);
  }

  function saveProfile() {
    var retainedKeys = referencedImageKeys(store);
    sessionImageKeys.filter(function (key) { return retainedKeys.indexOf(key) === -1; }).forEach(deleteImage);
    localStorage.setItem(STORAGE_KEY, JSON.stringify(store));
    savedSnapshot = JSON.stringify(store);
    sessionImageKeys = [];
    showMessage("Perfil de apariencia guardado");
    closePanel(true);
  }

  function showMessage(message) {
    var toast = document.getElementById("toast");
    toast.textContent = "✓ " + message;
    toast.hidden = false;
    window.clearTimeout(showMessage.timer);
    showMessage.timer = window.setTimeout(function () { toast.hidden = true; }, 2200);
  }

  controls.open.addEventListener("click", openPanel);
  controls.close.addEventListener("click", function () { closePanel(false); });
  controls.cancel.addEventListener("click", function () { closePanel(false); });
  controls.backdrop.addEventListener("click", function () { closePanel(false); });
  controls.save.addEventListener("click", saveProfile);

  cards.forEach(function (card) {
    card.classList.add("customizable-card");
    card.setAttribute("tabindex", "-1");
  });

  document.addEventListener("click", function (event) {
    if (!isOpen) return;
    var card = event.target.closest("[data-custom-card]");
    if (!card) return;
    event.preventDefault();
    event.stopImmediatePropagation();
    selectedCard = card.dataset.customCard;
    syncEditor();
  }, true);

  document.addEventListener("keydown", function (event) {
    if (!isOpen || event.key !== "Escape") return;
    event.preventDefault();
    closePanel(false);
  });

  document.querySelectorAll("[data-personalization-theme]").forEach(function (button) {
    button.addEventListener("click", function () { switchVisibleTheme(button.dataset.personalizationTheme); });
  });

  [controls.fit, controls.x, controls.y, controls.scale, controls.opacity, controls.mirror].forEach(function (control) {
    control.addEventListener("input", updateFromControls);
    control.addEventListener("change", updateFromControls);
  });

  controls.image.addEventListener("change", function () {
    var file = controls.image.files && controls.image.files[0];
    if (!file) return;
    if (!/^image\/(png|jpeg|webp)$/.test(file.type)) {
      showMessage("Formato de imagen no compatible");
      controls.image.value = "";
      return;
    }
    if (file.size > MAX_IMAGE_SIZE) {
      showMessage("La imagen supera el máximo de 8 MB");
      controls.image.value = "";
      return;
    }
    var key = "image-" + Date.now() + "-" + Math.random().toString(36).slice(2);
    putImage(key, file).then(function () {
      sessionImageKeys.push(key);
      var settings = cardSettings(selectedCard, editingTheme, true);
      settings.imageKey = key;
      settings.imageName = file.name;
      settings.originalMode = "hidden";
      settings.userHidden = false;
      settings.x = 50;
      settings.y = 50;
      settings.scale = 150;
      settings.opacity = 100;
      setCardSettings(selectedCard, editingTheme, settings);
      controls.image.value = "";
      syncEditor();
      var card = document.querySelector("[data-custom-card=\"" + selectedCard + "\"]");
      if (card && document.documentElement.dataset.theme === editingTheme) applyCard(card, settings);
    }).catch(function () { showMessage("No se pudo guardar la imagen"); });
  });

  controls.removeImage.addEventListener("click", function () {
    var settings = cardSettings(selectedCard, editingTheme, true);
    var removedKey = settings.imageKey;
    settings.imageKey = "";
    settings.imageName = "";
    settings.originalMode = "hidden";
    settings.userHidden = true;
    setCardSettings(selectedCard, editingTheme, settings);
    if (removedKey && sessionImageKeys.indexOf(removedKey) === -1) sessionImageKeys.push(removedKey);
    syncEditor();
    applyProfile();
  });

  controls.resetCard.addEventListener("click", function () {
    var config = cardConfig(selectedCard, false);
    var card = document.querySelector("[data-custom-card=\"" + selectedCard + "\"]");
    var initialCard = profileDefaults[store.activeProfile] && profileDefaults[store.activeProfile][selectedCard];
    if (config && card && initialCard) {
      var key = config.images && config.images[editingTheme] && config.images[editingTheme].imageKey;
      if (key && sessionImageKeys.indexOf(key) === -1) sessionImageKeys.push(key);
      config.layouts[editingTheme] = clone(initialCard.layouts[editingTheme]);
      config.images[editingTheme] = clone(initialCard.images[editingTheme]);
    }
    syncEditor();
    applyProfile();
  });

  controls.resetAll.addEventListener("click", function () {
    var defaults = profileDefaults[store.activeProfile] || {};
    Object.keys(defaults).forEach(function (cardId) {
      var initialCard = defaults[cardId];
      var config = cardConfig(cardId, true);
      var key = config.images && config.images[editingTheme] && config.images[editingTheme].imageKey;
      if (key && sessionImageKeys.indexOf(key) === -1) sessionImageKeys.push(key);
      config.layouts[editingTheme] = clone(initialCard.layouts[editingTheme]);
      config.images[editingTheme] = clone(initialCard.images[editingTheme]);
    });
    applyProfile().then(syncEditor);
    showMessage("Tema " + (editingTheme === "dark" ? "oscuro" : "claro") + " restaurado");
  });

  controls.profile.addEventListener("change", function () {
    store.activeProfile = controls.profile.value;
    activateProfileIllustrations();
    rememberProfileDefaults();
    applyProfile();
    syncEditor();
  });

  controls.newProfile.addEventListener("click", function () {
    var name = window.prompt("Nombre del nuevo perfil", "Nuevo estilo");
    if (!name || !name.trim()) return;
    var id = "profile-" + Date.now();
    store.profiles[id] = { name: name.trim(), cards: clone(activeProfile().cards) };
    store.activeProfile = id;
    activateProfileIllustrations();
    rememberProfileDefaults(true);
    fillProfiles();
    applyProfile();
    syncEditor();
  });

  controls.renameProfile.addEventListener("click", function () {
    var profile = activeProfile();
    var name = window.prompt("Nuevo nombre del perfil", profile.name);
    if (!name || !name.trim()) return;
    profile.name = name.trim();
    fillProfiles();
  });

  controls.deleteProfile.addEventListener("click", function () {
    if (Object.keys(store.profiles).length === 1) return;
    if (!window.confirm("¿Eliminar el perfil «" + activeProfile().name + "»?")) return;
    delete store.profiles[store.activeProfile];
    store.activeProfile = Object.keys(store.profiles)[0];
    activateProfileIllustrations();
    rememberProfileDefaults();
    fillProfiles();
    applyProfile();
    syncEditor();
  });

  new MutationObserver(function (mutations) {
    if (!mutations.some(function (mutation) { return mutation.attributeName === "data-theme"; })) return;
    var visibleTheme = document.documentElement.dataset.theme === "dark" ? "dark" : "light";
    if (isOpen) editingTheme = visibleTheme;
    activateProfileIllustrations();
    applyProfile().then(function () {
      if (isOpen) syncEditor();
    });
  }).observe(document.documentElement, { attributes: true, attributeFilter: ["data-theme"] });

  window.addEventListener("beforeunload", function () {
    imageUrls.forEach(function (url) { URL.revokeObjectURL(url); });
  });

  fillProfiles();
  captureFactoryCards();
  activateProfileIllustrations();
  rememberProfileDefaults();
  applyProfile();
}());
