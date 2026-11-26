// ================= STATE & STORAGE =================
const STORAGE_KEY = "italiano_b1_srs_v1";
let progressMap = JSON.parse(localStorage.getItem(STORAGE_KEY) || "{}");
let currentDeck = [];
let currentIndex = 0;
let isFormal = true;
let speechRate = 1.0;
let italianVoice = null;
let activeAudio = null;

// ================= FALLBACK BROWSER TTS =================
function loadItalianVoice() {
  if (!("speechSynthesis" in window)) return;
  const voices = window.speechSynthesis.getVoices();
  if (!voices.length) return;

  const itVoices = voices.filter((v) => v.lang.toLowerCase().startsWith("it"));
  const preferredOrder = [
    "Isabella Online (Natural)",
    "Diego Online (Natural)",
    "Google italiano",
    "Federica",
    "Alice",
    "Luca"
  ];

  for (const name of preferredOrder) {
    const match = itVoices.find((v) => v.name.includes(name));
    if (match) {
      italianVoice = match;
      return;
    }
  }
  italianVoice = itVoices[0] || null;
}

if ("speechSynthesis" in window) {
  loadItalianVoice();
  window.speechSynthesis.onvoiceschanged = loadItalianVoice;
}

function speakItalianFallback(text) {
  if (!("speechSynthesis" in window)) return;
  window.speechSynthesis.cancel();
  if (!italianVoice) loadItalianVoice();

  const utterance = new SpeechSynthesisUtterance(text);
  utterance.lang = "it-IT";
  if (italianVoice) utterance.voice = italianVoice;
  utterance.rate = speechRate;
  window.speechSynthesis.speak(utterance);
}

// ================= NEURAL MP3 AUDIO PLAYER =================
function playCardAudio(card) {
  if (!card) return;

  if (activeAudio) {
    activeAudio.pause();
    activeAudio.currentTime = 0;
  }
  if ("speechSynthesis" in window) {
    window.speechSynthesis.cancel();
  }

  const hasDiffInformal = card.itInformal && card.itInformal !== card.itFormal;
  const variant = !isFormal && hasDiffInformal ? "i" : "f";
  const mp3Path = `audio/${card.id}_${variant}.mp3`;

  const audio = new Audio(mp3Path);
  audio.playbackRate = speechRate;
  activeAudio = audio;

  audio.play().catch(() => {
    speakItalianFallback(getActiveItalianText(card));
  });
}

// ================= SPEECH RECOGNITION (PRONUNCIATION CHECK) =================
const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
let recognition = null;

if (SpeechRecognition) {
  recognition = new SpeechRecognition();
  recognition.lang = "it-IT";
  recognition.interimResults = false;
  recognition.maxAlternatives = 1;
}

// ================= DOM ELEMENTS =================
const flashcard = document.getElementById("flashcard");
const pillarSelect = document.getElementById("pillarSelect");
const subFilterSelect = document.getElementById("subFilterSelect");
const tenseSelect = document.getElementById("tenseSelect");
const dueCounter = document.getElementById("dueCounter");

const cardTag = document.getElementById("cardTag");
const cardSubTag = document.getElementById("cardSubTag");
const promptEn = document.getElementById("promptEn");
const hintText = document.getElementById("hintText");
const answerIt = document.getElementById("answerIt");
const answerEn = document.getElementById("answerEn");
const grammarNote = document.getElementById("grammarNote");
const speechFeedback = document.getElementById("speechFeedback");

const speedToggle = document.getElementById("speedToggle");
const registerToggle = document.getElementById("registerToggle");
const hintBtn = document.getElementById("hintBtn");
const speakBtn = document.getElementById("speakBtn");
const speakBackBtn = document.getElementById("speakBackBtn");
const micBtn = document.getElementById("micBtn");

// ================= FILTERING & DECK MANAGEMENT =================
function populateSubFilters() {
  const pillar = pillarSelect.value;
  const filteredByPillar = pillar === "ALL" ? DECK_DATA : DECK_DATA.filter((c) => c.pillar === pillar);

  const subCats = [...new Set(filteredByPillar.map((c) => c.subCategory))];
  subFilterSelect.innerHTML = `<option value="ALL">All Sub-groups (${subCats.length})</option>`;
  subCats.forEach((sub) => {
    const opt = document.createElement("option");
    opt.value = sub;
    opt.textContent = sub;
    subFilterSelect.appendChild(opt);
  });

  if (pillar === "VERBS") {
    tenseSelect.classList.remove("hidden");
  } else {
    tenseSelect.classList.add("hidden");
    tenseSelect.value = "ALL";
  }
}

function buildDeck() {
  const pillar = pillarSelect.value;
  const sub = subFilterSelect.value;
  const tense = tenseSelect.value;
  const now = Date.now();

  let filtered = DECK_DATA.filter((card) => {
    if (pillar !== "ALL" && card.pillar !== pillar) return false;
    if (sub !== "ALL" && card.subCategory !== sub) return false;
    if (tense !== "ALL" && card.tense !== tense) return false;
    return true;
  });

  filtered.sort((a, b) => {
    const dueA = progressMap[a.id]?.nextReview || 0;
    const dueB = progressMap[b.id]?.nextReview || 0;
    return dueA - dueB;
  });

  const dueCount = filtered.filter((c) => (progressMap[c.id]?.nextReview || 0) <= now).length;
  dueCounter.textContent = `Cards in view: ${filtered.length} • Due now: ${dueCount}`;

  currentDeck = filtered;
  currentIndex = 0;
  renderCard();
}

function getActiveItalianText(card) {
  return isFormal ? card.itFormal : card.itInformal;
}

function renderCard() {
  flashcard.classList.remove("flipped");
  hintText.classList.add("hidden");
  speechFeedback.textContent = "";

  if (!currentDeck.length) {
    promptEn.textContent = "No cards match this filter.";
    return;
  }

  const card = currentDeck[currentIndex];
  const targetIt = getActiveItalianText(card);

  cardTag.textContent = card.pillar.replace("_", " ");
  cardSubTag.textContent = card.tense ? `${card.subCategory} • ${card.tense}` : card.subCategory;
  promptEn.textContent = card.en;
  hintText.textContent = `Hint: ${card.hint}`;

  answerIt.textContent = targetIt;
  answerEn.textContent = card.en;
  grammarNote.textContent = card.note;
}

// ================= SPACED REPETITION (SM-2 LITE) =================
function gradeCard(quality) {
  if (!currentDeck.length) return;
  const card = currentDeck[currentIndex];
  const prev = progressMap[card.id] || { interval: 0, ease: 2.5 };

  let interval;
  if (quality === 1) {
    interval = 0;
  } else if (quality === 3) {
    interval = prev.interval === 0 ? 1 : Math.round(prev.interval * 1.2);
  } else {
    interval = prev.interval === 0 ? 3 : Math.round(prev.interval * prev.ease);
  }

  const nextReview = Date.now() + interval * 24 * 60 * 60 * 1000;
  progressMap[card.id] = { interval, ease: prev.ease, nextReview };
  localStorage.setItem(STORAGE_KEY, JSON.stringify(progressMap));

  if (quality === 1) {
    currentDeck.splice(currentIndex, 1);
    currentDeck.splice(Math.min(currentIndex + 2, currentDeck.length), 0, card);
  } else {
    currentIndex = (currentIndex + 1) % currentDeck.length;
  }

  renderCard();
}

// ================= EVENT LISTENERS =================
flashcard.addEventListener("click", () => {
  flashcard.classList.toggle("flipped");
});

speakBtn.addEventListener("click", () => {
  if (currentDeck.length) playCardAudio(currentDeck[currentIndex]);
});

speakBackBtn.addEventListener("click", () => {
  if (currentDeck.length) playCardAudio(currentDeck[currentIndex]);
});

hintBtn.addEventListener("click", () => {
  hintText.classList.toggle("hidden");
});

speedToggle.addEventListener("click", () => {
  speechRate = speechRate === 1.0 ? 0.75 : 1.0;
  speedToggle.textContent = `${speechRate.toFixed(2).replace(".00", ".0")}x`;
  speedToggle.classList.toggle("active", speechRate === 0.75);
});

registerToggle.addEventListener("click", () => {
  isFormal = !isFormal;
  registerToggle.textContent = isFormal ? "Lei (Formale)" : "Tu (Informale)";
  registerToggle.classList.toggle("active", isFormal);
  renderCard();
});

micBtn.addEventListener("click", () => {
  if (!recognition) {
    speechFeedback.textContent = "Speech recognition unavailable in this browser.";
    return;
  }
  micBtn.classList.add("listening");
  speechFeedback.textContent = "Listening in Italian... speak now";

  recognition.start();

  recognition.onresult = (event) => {
    const spoken = event.results[0][0].transcript;
    const target = getActiveItalianText(currentDeck[currentIndex]);
    const cleanSpoken = spoken.toLowerCase().replace(/[.,?!']/g, "").trim();
    const cleanTarget = target.toLowerCase().replace(/[.,?!']/g, "").trim();

    if (cleanSpoken === cleanTarget) {
      speechFeedback.textContent = `✅ Exact match: "${spoken}"`;
    } else {
      speechFeedback.textContent = `🗣️ Heard: "${spoken}" (Tap card to compare)`;
    }
  };

  recognition.onerror = (e) => {
    speechFeedback.textContent = `Mic error: ${e.error}`;
  };

  recognition.onend = () => {
    micBtn.classList.remove("listening");
  };
});

document.querySelectorAll(".srs-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const q = parseInt(btn.dataset.quality, 10);
    gradeCard(q);
  });
});

pillarSelect.addEventListener("change", () => {
  syncBottomNav(pillarSelect.value);
  populateSubFilters();
  buildDeck();
});

subFilterSelect.addEventListener("change", buildDeck);
tenseSelect.addEventListener("change", buildDeck);

document.querySelectorAll(".nav-btn").forEach((btn) => {
  btn.addEventListener("click", () => {
    const p = btn.dataset.pillar;
    pillarSelect.value = p;
    syncBottomNav(p);
    populateSubFilters();
    buildDeck();
  });
});

function syncBottomNav(pillar) {
  document.querySelectorAll(".nav-btn").forEach((b) => {
    b.classList.toggle("active", b.dataset.pillar === pillar);
  });
}

// Export / Import / Reset Progress
document.getElementById("exportBtn").addEventListener("click", () => {
  const blob = new Blob([JSON.stringify(progressMap, null, 2)], { type: "application/json" });
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = "italiano-b1-progress.json";
  a.click();
});

document.getElementById("importBtn").addEventListener("click", () => {
  document.getElementById("importFile").click();
});

document.getElementById("importFile").addEventListener("change", (e) => {
  const file = e.target.files[0];
  if (!file) return;
  const reader = new FileReader();
  reader.onload = (evt) => {
    try {
      progressMap = JSON.parse(evt.target.result);
      localStorage.setItem(STORAGE_KEY, JSON.stringify(progressMap));
      buildDeck();
      alert("Progress imported successfully.");
    } catch {
      alert("Invalid backup JSON file.");
    }
  };
  reader.readAsText(file);
});

document.getElementById("resetBtn").addEventListener("click", () => {
  if (confirm("Reset all spaced-repetition progress?")) {
    progressMap = {};
    localStorage.removeItem(STORAGE_KEY);
    buildDeck();
  }
});

// Register Service Worker for Offline PWA Support
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("./sw.js").catch(() => {});
}

// Initialize App
populateSubFilters();
buildDeck();