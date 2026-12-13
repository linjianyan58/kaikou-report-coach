const $ = (id) => document.getElementById(id);
const steps = [...document.querySelectorAll(".steps li")];
const recorder = document.querySelector(".recorder");
const input = $("answer");
const isPresentation = new URLSearchParams(window.location.search).get("mode") === "ppt";
const questionLimit = isPresentation ? 2 : 1;
const speechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
const recordingAvailable = Boolean(navigator.mediaDevices?.getUserMedia && window.MediaRecorder);
const defaultRecordingStatus = recordingAvailable
  ? "录音可回听，也可以直接输入。"
  : "当前浏览器环境无法录音，可以直接输入。";
const stageCopy = {
  opening: {
    title: "先用自己的话讲一遍",
    hint: "30 秒是参考时间，想好了就开口。",
    label: "你会怎么说？",
    placeholder: "写下你会说的话，或填入你刚才的口述。",
    button: "提交汇报"
  },
  question: {
    title: "用一两句接住追问",
    hint: "先回答对方最关心的那一点。",
    label: "你会怎么回答？",
    placeholder: "写下你会对负责人说的话。",
    button: "查看反馈"
  },
  retry: {
    title: "从头再汇报一次",
    hint: "把刚才发现的缺口补进这次汇报。",
    label: "这次你会怎么说？",
    placeholder: "用自己的话把整段汇报重新讲一遍。",
    button: "对照两次说法"
  }
};

const HISTORY_KEY = "kaikou_history_v1";
const SESSION_KEY = isPresentation ? "kaikou_session_ppt_v1" : "kaikou_session_quick_v1";

let sceneIndex = 0;
let activeCategory = "aipm";
let stage = "opening";
let first = "";
let questions = [];
let answers = [];
let lastReview = null;
let lastResult = null;
let rawBeforePolish = "";
let requestBusy = false;
let restoring = false;
let capture;
let playbackUrl;
let deck;
let deckKind;
let deckPage = 0;
let presentation;
let importRequest = 0;

document.body.dataset.mode = isPresentation ? "ppt" : "quick";

$("speech-option").hidden = !speechRecognition || !recordingAvailable;
if (!$("speech-option").hidden) {
  $("speech-option").title = "启用后，转写可能使用浏览器提供的在线语音服务。";
}
function visibleScenarioIndices() {
  return scenarios
    .map((scene, index) => ({ scene, index }))
    .filter(({ scene }) => activeCategory === "all" || scene.category === activeCategory)
    .map(({ index }) => index);
}

function renderScenarioList() {
  const indices = visibleScenarioIndices();
  const list = $("scenarios");
  list.replaceChildren();
  for (const index of indices) {
    const scene = scenarios[index];
    const button = document.createElement("button");
    button.type = "button";
    button.className = "scenario-button";
    button.dataset.index = String(index);
    if (index === sceneIndex) button.setAttribute("aria-current", "true");
    const icon = document.createElement("span");
    icon.className = "scenario-icon";
    icon.setAttribute("aria-hidden", "true");
    icon.textContent = scene.icon;
    const words = document.createElement("span");
    words.className = "scenario-text";
    const title = document.createElement("strong");
    title.textContent = scene.menu;
    const caption = document.createElement("small");
    caption.textContent = scene.caption;
    words.append(title, caption);
    button.append(icon, words);
    button.addEventListener("click", () => {
      if (index === sceneIndex) return;
      const hasProgress = Boolean(input.value.trim()) || (stage !== "opening" && stage !== "result");
      if (hasProgress && !window.confirm("当前练习尚未完成，切换场景会清空已写内容，确定切换吗？")) {
        return;
      }
      showScene(index, true);
    });
    list.append(button);
  }
}

for (const tab of document.querySelectorAll("#scenario-filter .filter-tab")) {
  tab.addEventListener("click", () => {
    const nextCat = tab.dataset.category;
    if (!nextCat || nextCat === activeCategory) return;
    activeCategory = nextCat;
    for (const btn of document.querySelectorAll("#scenario-filter .filter-tab")) {
      btn.setAttribute("aria-pressed", String(btn.dataset.category === activeCategory));
    }
    const indices = visibleScenarioIndices();
    renderScenarioList();
    if (!indices.includes(sceneIndex) && indices.length) {
      showScene(indices[0], false);
    }
  });
}
renderScenarioList();

function currentScene() {
  return isPresentation ? presentation : scenarios[sceneIndex];
}

function reached(criteria, text) {
  return criteria.required.every((pattern) => pattern.test(text));
}

function quoteFor(criteria, text) {
  const fragments = text.split(/[。！？!?；;\n]+/u).map((part) => part.trim()).filter(Boolean);
  const excerpt = fragments.find((line) => criteria.anchors.some((anchor) => anchor.test(line)));
  return (excerpt || fragments[0] || text).slice(0, 90);
}

function setSourcePill(id, source, model) {
  const pill = $(id);
  if (!pill) return;
  if (!source) {
    pill.hidden = true;
    return;
  }
  pill.hidden = false;
  pill.dataset.source = source;
  pill.textContent = source === "ai" ? `真实模型 · ${model || "AI"}` : "本地规则生成";
}

function showFallbackBanner(message) {
  $("fallback-banner-text").textContent = message;
  $("fallback-banner").hidden = false;
}

function hideFallbackBanner() {
  $("fallback-banner").hidden = true;
}

$("fallback-dismiss").addEventListener("click", hideFallbackBanner);

function setBusyState(busy, label = "") {
  requestBusy = busy;
  $("submit").disabled = busy || capture?.media?.state === "recording";
  if (busy && label) {
    $("submit").textContent = label;
  }
}

function syncOpeningPromptCopy() {
  if (!isPresentation || stage !== "opening") return;
  const hasCues = !$("slide-coach").hidden;
  $("record-title").textContent = hasCues ? "看着材料和提词讲一遍" : "看着材料讲一遍";
  $("record-hint").textContent = "建议约 2 分钟，按自己的话串起来讲。";
}

function loadHistory() {
  try {
    const raw = localStorage.getItem(HISTORY_KEY);
    const parsed = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

function writeHistory(items) {
  try {
    localStorage.setItem(HISTORY_KEY, JSON.stringify(items.slice(0, 50)));
  } catch {}
  updateHistoryBadge();
}

function updateHistoryBadge() {
  const count = loadHistory().length;
  const el = $("history-count");
  if (el) el.textContent = String(count);
}

function saveHistoryRecord(entry) {
  const list = loadHistory();
  const top = list[0];
  if (top && top.title === entry.title && top.first === entry.first && top.retry === entry.retry) {
    return;
  }
  list.unshift({
    id: `${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
    savedAt: new Date().toISOString(),
    ...entry
  });
  writeHistory(list);
}

function formatRecordTime(iso) {
  try {
    const d = new Date(iso);
    const pad = (n) => String(n).padStart(2, "0");
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  } catch {
    return "";
  }
}

function renderHistoryDialog() {
  const list = loadHistory();
  const container = $("history-list");
  $("history-clear-all").hidden = list.length === 0;
  if (!list.length) {
    container.replaceChildren();
    const empty = document.createElement("div");
    empty.className = "history-empty";
    empty.textContent = "还没有已保存的练习记录。完成任意一题汇报与重说后，会自动保存在这里。";
    container.append(empty);
    return;
  }

  container.replaceChildren(...list.map((item) => {
    const card = document.createElement("article");
    card.className = "history-card";

    const top = document.createElement("div");
    top.className = "history-card-top";
    const meta = document.createElement("div");
    meta.className = "history-card-meta";

    const modePill = document.createElement("span");
    modePill.className = "source-pill";
    modePill.dataset.source = item.mode === "ppt" ? "ai" : "local";
    modePill.textContent = item.mode === "ppt" ? "PPT 陪练" : "30 秒汇报";

    const title = document.createElement("span");
    title.className = "history-card-title";
    title.textContent = item.title || "未命名练习";

    const time = document.createElement("span");
    time.className = "history-card-time";
    time.textContent = formatRecordTime(item.savedAt);

    meta.append(modePill, title, time);

    const delBtn = document.createElement("button");
    delBtn.type = "button";
    delBtn.className = "ghost-button danger-button";
    delBtn.textContent = "删除";
    delBtn.addEventListener("click", () => {
      writeHistory(loadHistory().filter((row) => row.id !== item.id));
      renderHistoryDialog();
    });

    top.append(meta, delBtn);

    const summary = document.createElement("p");
    summary.className = "history-card-summary";
    summary.textContent = item.summary || "";

    const details = document.createElement("details");
    const sum = document.createElement("summary");
    sum.textContent = "展开回看原话与标准示范";
    const grid = document.createElement("div");
    grid.className = "history-detail-grid";

    const addBox = (label, text) => {
      if (!text) return;
      const box = document.createElement("div");
      box.className = "history-detail-box";
      const strong = document.createElement("strong");
      strong.textContent = label;
      const p = document.createElement("div");
      p.textContent = text;
      box.append(strong, p);
      grid.append(box);
    };

    addBox("首次汇报", item.first);
    if (Array.isArray(item.qa) && item.qa.length) {
      addBox("追问与回答", item.qa.map((q, i) => `Q${i + 1}：${q.question}\nA${i + 1}：${q.answer}`).join("\n\n"));
    }
    addBox("重说版本", item.retry);
    addBox("高分标准示范", item.standardAnswer);

    details.append(sum, grid);
    card.append(top, summary, details);
    return card;
  }));
}

function setupHistoryDialog() {
  const dialog = $("history-dialog");
  $("history-btn").addEventListener("click", () => {
    renderHistoryDialog();
    dialog.showModal();
  });
  $("history-close").addEventListener("click", () => dialog.close());
  $("history-clear-all").addEventListener("click", () => {
    if (!window.confirm("确定清空所有已保存的练习记录吗？")) return;
    writeHistory([]);
    renderHistoryDialog();
  });
  updateHistoryBadge();
}

function saveActiveSession() {
  if (restoring) return;
  try {
    const payload = {
      mode: isPresentation ? "ppt" : "quick",
      sceneIndex,
      activeCategory,
      stage,
      first,
      questions,
      answers,
      lastReview,
      lastResult,
      draftInput: input.value,
      savedAt: Date.now()
    };
    if (isPresentation) {
      payload.deck = deckKind === "sample" ? null : deck;
      payload.deckKind = deckKind || "";
      payload.deckPage = deckPage;
      payload.brief = {
        topic: $("brief-topic")?.value || "",
        audience: $("brief-audience")?.value || "",
        aim: $("brief-aim")?.value || "",
        points: $("brief-points")?.value || ""
      };
    }
    localStorage.setItem(SESSION_KEY, JSON.stringify(payload));
  } catch {}
}

function applyReviewToDOM(review, scene) {
  $("review-title").textContent = review.title || "";
  $("review-quote").textContent = "「" + String(review.quote || "").replace(/^[「」]+|[「」]+$/gu, "") + "」";

  const issues = Array.isArray(review.issues) ? review.issues.filter(Boolean) : [];
  $("review-issues-wrap").hidden = issues.length === 0;
  $("review-issues").replaceChildren(...issues.map((text) => {
    const li = document.createElement("li");
    li.textContent = text;
    return li;
  }));

  $("review-detail").textContent = review.detail || "";
  $("review-detail").hidden = !review.detail || (issues.length === 1 && issues[0] === review.detail);
  $("example-text").textContent = review.example || scene.example || "";

  const tips = Array.isArray(review.tips) ? review.tips.filter(Boolean) : [];
  $("review-tips-wrap").hidden = tips.length === 0;
  $("review-tips").replaceChildren(...tips.map((tip) => {
    const li = document.createElement("li");
    li.textContent = tip;
    return li;
  }));

  setSourcePill("review-source", review.source || "local", review.model || null);
}

function applyResultToDOM(res) {
  $("result-summary").textContent = res.summary || "";
  setSourcePill("result-source", res.source || "local", res.model || null);
  $("result-checks").replaceChildren(...(res.checks || []).map((check) => {
    const item = document.createElement("li");
    item.toggleAttribute("data-said", Boolean(check.passed));
    item.textContent = check.label + " · " + (check.passed ? "已讲清" : "可补充");
    return item;
  }));
  $("before").textContent = res.first || first;
  $("after").textContent = res.retry || "";
  $("result-standard-text").textContent = res.standardAnswer || "";
  $("result-standard-box").hidden = !res.standardAnswer;
  $("save-notice").textContent = "已自动保存到「练习记录」，刷新页面不会丢失。";
}

function restoreActiveSession() {
  let saved;
  try {
    const raw = localStorage.getItem(SESSION_KEY);
    saved = raw ? JSON.parse(raw) : null;
  } catch {
    return false;
  }
  if (!saved || typeof saved !== "object") return false;

  restoring = true;
  try {
    if (isPresentation) {
      if (saved.brief) {
        $("brief-topic").value = saved.brief.topic || "";
        $("brief-audience").value = saved.brief.audience || "";
        $("brief-aim").value = saved.brief.aim || "";
        $("brief-points").value = saved.brief.points || "";
      }
      if (saved.deckKind === "sample") {
        $("deck-panel").hidden = false;
        loadDeck(samplePresentation, "sample");
      } else if (saved.deck && Array.isArray(saved.deck.pages) && saved.deck.pages.length) {
        $("deck-panel").hidden = false;
        loadDeck(saved.deck, saved.deckKind || "draft", saved.deck.audience || "");
      } else {
        return true;
      }
      if (typeof saved.deckPage === "number") displayDeckPage(saved.deckPage, 0);
    } else {
      if (saved.activeCategory && ["aipm", "general", "all"].includes(saved.activeCategory)) {
        activeCategory = saved.activeCategory;
        for (const btn of document.querySelectorAll("#scenario-filter .filter-tab")) {
          btn.setAttribute("aria-pressed", String(btn.dataset.category === activeCategory));
        }
        renderScenarioList();
      }
      const idx = typeof saved.sceneIndex === "number" && scenarios[saved.sceneIndex] ? saved.sceneIndex : 0;
      showScene(idx, false);
    }

    first = saved.first || "";
    questions = Array.isArray(saved.questions) ? saved.questions : [];
    answers = Array.isArray(saved.answers) ? saved.answers : [];
    lastReview = saved.lastReview || null;
    lastResult = saved.lastResult || null;

    const restoredStage = saved.stage || "opening";
    if (restoredStage === "question" && questions.length) {
      $("question-label").textContent = isPresentation ? `对方的追问 ${questions.length} / ${questionLimit}` : "对方的追问";
      $("question-text").textContent = questions[questions.length - 1];
      $("opening-recap-text").textContent = first;
      $("question-history").hidden = questions.length < 2;
      if (questions.length >= 2) {
        $("previous-question").textContent = questions[0];
        $("previous-answer").textContent = answers[0] || "";
      }
      showStage("question", false);
    } else if (restoredStage === "retry" && lastReview) {
      applyReviewToDOM(lastReview, currentScene());
      showStage("retry", false);
    } else if (restoredStage === "result" && lastResult) {
      if (lastReview) applyReviewToDOM(lastReview, currentScene());
      applyResultToDOM(lastResult);
      showStage("result", false);
    } else {
      showStage("opening", false);
    }

    if (saved.draftInput && restoredStage !== "result") {
      input.value = saved.draftInput;
      syncPolishButtons();
    }
    return true;
  } finally {
    restoring = false;
  }
}

function resetPractice(focus) {
  first = "";
  questions = [];
  answers = [];
  lastReview = null;
  lastResult = null;
  const scene = currentScene();
  $("role").textContent = scene.listener;
  $("scene-title").textContent = scene.title;
  $("scene-intro").textContent = scene.intro;
  $("brief").hidden = false;
  $("practice-steps").hidden = false;
  setSourcePill("question-source", null);
  setSourcePill("review-source", null);
  setSourcePill("result-source", null);
  showStage("opening", focus);
}

function showScene(index, focus) {
  sceneIndex = index;
  const scene = currentScene();
  [...$("scenarios").children].forEach((button) => {
    if (Number(button.dataset.index) === index) button.setAttribute("aria-current", "true");
    else button.removeAttribute("aria-current");
  });
  const ctx = scene.context;
  $("scene-context").hidden = !ctx;
  if (ctx) {
    $("context-who").textContent = ctx.who;
    $("context-where").textContent = ctx.where;
    $("context-bg").textContent = ctx.background;
    $("context-focus-text").textContent = ctx.focus;
  }
  $("scene-notes").replaceChildren(...scene.notes.map((note) => {
    const item = document.createElement("li");
    item.textContent = note;
    return item;
  }));
  setNotesVisible(true);
  resetPractice(focus);
}

function setNotesVisible(visible) {
  $("scene-notes").hidden = !visible;
  $("toggle-notes").textContent = visible ? "收起笔记" : "展开笔记";
  $("toggle-notes").setAttribute("aria-expanded", visible);
}

function replayAnimation(el, className) {
  el.classList.remove("anim-next", "anim-prev");
  void el.offsetWidth;
  if (className) el.classList.add(className);
}

function showStage(nextStage, focus = true) {
  clearRecording();
  stage = nextStage;
  const stepIndex = stage === "opening" ? 0 : stage === "question" ? 1 : 2;
  steps.forEach((step, index) => {
    if (index === stepIndex) step.setAttribute("aria-current", "step");
    else step.removeAttribute("aria-current");
    step.toggleAttribute("data-complete", index < stepIndex || stage === "result");
  });
  $("question").hidden = stage !== "question";
  $("review").hidden = stage !== "retry";
  $("attempt").hidden = stage === "result";
  $("result").hidden = stage !== "result";
  input.value = "";
  rawBeforePolish = "";
  syncPolishButtons();
  $("error").hidden = true;
  input.removeAttribute("aria-invalid");

  if (stage !== "result") {
    const copy = stageCopy[stage];
    $("record-title").textContent = copy.title;
    $("record-hint").textContent = copy.hint;
    $("answer-label").textContent = copy.label;
    input.placeholder = copy.placeholder;
    $("submit").textContent = copy.button;
    syncOpeningPromptCopy();
    if (isPresentation && stage === "question" && questions.length < questionLimit) {
      $("submit").textContent = "提交回答并继续";
    }
    $("starter").textContent = stage === "opening" ? "卡住了？可以说「" + currentScene().starter + "」" : "";
  }
  if (focus) {
    const targets = { opening: "scene-title", question: "question-text", retry: "review-title", result: "result-title" };
    $(targets[stage]).focus();
  }
  saveActiveSession();
}

function currentAnswers() {
  return [first, ...answers].join("。");
}

function qaHistory() {
  return questions.map((question, idx) => ({ question, answer: answers[idx] || "" })).filter((item) => item.answer);
}

async function askQuestion() {
  const scene = currentScene();
  const round = questions.length + 1;
  let questionText = "";
  let source = "local";
  let model = null;

  if (window.kaikouAI?.getStatus().ready) {
    setBusyState(true, "正在生成追问…");
    try {
      const payload = isPresentation
        ? { deck, audience: deck?.audience || scene.listener, aim: deck?.aim || "", opening: first, history: qaHistory(), round }
        : { scene, audience: scene.listener, opening: first, history: qaHistory(), round };
      const res = await window.kaikouAI.followup(payload);
      questionText = res.question;
      source = res.source || "ai";
      model = res.model || window.kaikouAI.getStatus().model;
      syncAIStatus();
    } catch (error) {
      syncAIStatus();
      showFallbackBanner(`真实模型生成追问失败（${error.message}），已自动切回本地规则继续练习。`);
    } finally {
      setBusyState(false);
    }
  }

  if (!questionText) {
    if (isPresentation && deckKind === "draft" && typeof createLocalFollowup === "function") {
      const local = createLocalFollowup(deck, first, qaHistory(), round);
      questionText = local.question;
      source = "local";
    } else {
      const combined = currentAnswers();
      const missing = scene.criteria.find((criterion) =>
        !questions.includes(criterion.question) && !reached(criterion, combined)
      );
      const alternatives = [scene.strongQuestion, ...(scene.additionalQuestions || [])];
      questionText = missing?.question || alternatives.find((item) => !questions.includes(item));
      source = "local";
    }
  }

  questions.push(questionText);
  $("question-label").textContent = isPresentation ? `对方的追问 ${questions.length} / ${questionLimit}` : "对方的追问";
  $("question-text").textContent = questionText;
  setSourcePill("question-source", source, model);
  $("opening-recap").open = false;
  $("opening-recap-text").textContent = first;
  $("question-history").hidden = questions.length < 2;
  $("question-history").open = false;
  $("previous-question").textContent = questions[0];
  $("previous-answer").textContent = answers[0] || "";
  showStage("question");
}

function buildLocalQuickReview(scene) {
  const combined = currentAnswers();
  const missingList = scene.criteria.filter((criterion) => !reached(criterion, combined));
  const delayedList = scene.criteria.filter((criterion) => !reached(criterion, first) && reached(criterion, combined));
  const focus = missingList[0] || delayedList[0] || scene.criteria[0];
  const sourceText = delayedList.length && !missingList.length ? answers.join("。") : first;

  const issues = [];
  for (const item of missingList) {
    issues.push(`缺少「${item.label}」：${item.hint}`);
  }
  for (const item of delayedList) {
    issues.push(`「${item.label}」在被追问后才补上，首轮汇报没有主动交代。`);
  }
  if (!issues.length) {
    issues.push("要点已覆盖，但可以把最关键的结论或请示再往前提前到第一句。");
  }

  const tips = [
    "结论先行：第一句直接给判断或请示，再补事实依据，避免铺垫过长。",
    "量化风险与边界：尽量带出具体数字、影响面和明确时间节点，减少对方反复追问。",
    "带方案向上汇报：不要只抛问题，同步给出你的推荐选项和需要拍板的事项。"
  ];

  return {
    source: "local",
    model: null,
    title: missingList.length ? focus.coaching : delayedList.length ? "把追问里才补的信息提前到首轮" : "把核心结论放到第一句",
    quote: quoteFor(focus, sourceText),
    issues,
    detail: missingList.length
      ? "重说时把上面标出的缺口补齐，整段汇报会明显更扎实。"
      : delayedList.length
        ? "你追问时答出了关键信息，重说时直接合并进首轮汇报。"
        : "三个核心要点都已经讲到了，重说时重点打磨开头第一句的果断感。",
    example: scene.example,
    tips
  };
}

async function showFeedback() {
  const scene = currentScene();
  let review = null;

  if (window.kaikouAI?.getStatus().ready) {
    setBusyState(true, "AI 正在生成点评与建议…");
    try {
      const payload = isPresentation
        ? { deck, audience: deck?.audience || scene.listener, aim: deck?.aim || "", opening: first, history: qaHistory() }
        : { scene, audience: scene.listener, opening: first, history: qaHistory() };
      review = await window.kaikouAI.review(payload);
      syncAIStatus();
    } catch (error) {
      syncAIStatus();
      showFallbackBanner(`真实模型生成点评失败（${error.message}），已自动切回本地规则。`);
    } finally {
      setBusyState(false);
    }
  }

  if (!review) {
    if (isPresentation && deckKind === "draft" && typeof createLocalReview === "function") {
      const base = createLocalReview(deck, first, qaHistory());
      review = {
        ...base,
        issues: [base.detail],
        tips: [
          "每页只讲一个主结论，先抛判断再念数据，听众更容易跟上。",
          "收尾必须明确「需要谁、在什么时候、确认什么决定」。"
        ]
      };
    } else {
      review = buildLocalQuickReview(scene);
    }
  }

  lastReview = review;
  applyReviewToDOM(review, scene);
  showStage("retry");
}

async function showResult(retry) {
  let comparison = null;
  const scene = currentScene();

  if (window.kaikouAI?.getStatus().ready) {
    setBusyState(true, "正在对照两次说法并生成标准示范…");
    try {
      const payload = isPresentation
        ? { deck, first, retry, reviewTitle: lastReview?.title || "" }
        : { scene, first, retry, reviewTitle: lastReview?.title || "" };
      comparison = await window.kaikouAI.compare(payload);
      syncAIStatus();
    } catch (error) {
      syncAIStatus();
      showFallbackBanner(`真实模型对照失败（${error.message}），已自动切回本地规则。`);
    } finally {
      setBusyState(false);
    }
  }

  let resultPayload;
  const fallbackStandard = lastReview?.example || scene.example || "";

  if (comparison) {
    resultPayload = {
      source: comparison.source || "ai",
      model: comparison.model || window.kaikouAI.getStatus().model,
      summary: comparison.summary,
      checks: (comparison.checks || []).map((c) => ({ label: c.label, passed: Boolean(c.passed) })),
      standardAnswer: comparison.standardAnswer || fallbackStandard,
      first,
      retry
    };
  } else if (isPresentation && deckKind === "draft" && typeof createLocalCompare === "function") {
    const local = createLocalCompare(deck, first, retry);
    resultPayload = {
      source: "local",
      model: null,
      summary: local.summary,
      checks: local.checks.map((c) => ({ label: c.label, passed: Boolean(c.passed) })),
      standardAnswer: fallbackStandard,
      first,
      retry
    };
  } else {
    const checks = scene.criteria.map((criterion) => ({
      label: criterion.label,
      first: reached(criterion, first),
      passed: reached(criterion, retry)
    }));
    const gains = checks.filter((check) => check.passed && !check.first).map((check) => check.label);
    const missed = checks.filter((check) => !check.passed).map((check) => check.label);
    const summary = gains.length
      ? "这次重说补齐了「" + gains.join("」「") + "」，表达更完整了。"
      : missed.length
        ? "重说版里还可以再补上「" + missed.join("」「") + "」，对照下面的标准示范再试一遍。"
        : "这几个关键点都讲到了！可以对照标准示范打磨一下节奏，或换下一题继续练。";
    resultPayload = {
      source: "local",
      model: null,
      summary,
      checks: checks.map((c) => ({ label: c.label, passed: c.passed })),
      standardAnswer: fallbackStandard,
      first,
      retry
    };
  }

  lastResult = resultPayload;
  applyResultToDOM(resultPayload);
  saveHistoryRecord({
    mode: isPresentation ? "ppt" : "quick",
    title: scene.title,
    first,
    retry,
    qa: qaHistory(),
    summary: resultPayload.summary,
    checks: resultPayload.checks,
    standardAnswer: resultPayload.standardAnswer
  });
  showStage("result");
}

function materialStatus(id, message, error = false) {
  const status = $(id);
  status.textContent = message;
  status.toggleAttribute("data-error", error);
}

function renderLineWithTodoMarks(text) {
  const item = document.createElement("li");
  const parts = String(text).split(/(\[待补充[：:][^\]]+\])/gu);
  for (const part of parts) {
    if (!part) continue;
    if (/^\[待补充[：:][^\]]+\]$/u.test(part)) {
      const mark = document.createElement("mark");
      mark.className = "todo-tag";
      mark.textContent = part.slice(1, -1);
      item.append(mark);
    } else {
      item.append(document.createTextNode(part));
    }
  }
  return item;
}

function canEditCurrentDeck() {
  return deckKind === "draft" || deckKind === "outline" || deckKind === "pptx";
}

function displayDeckPage(index, direction = 0) {
  deckPage = Math.max(0, Math.min(index, deck.pages.length - 1));
  const page = deck.pages[deckPage];
  const image = $("deck-image");
  const useImage = deckKind === "sample";
  image.hidden = !useImage;
  $("deck-text").hidden = useImage;
  if (useImage) {
    image.alt = page.alt;
    image.onerror = () => {
      image.hidden = true;
      $("deck-text").hidden = false;
    };
    image.src = `ppt/slide-${deckPage + 1}.png`;
  } else {
    image.removeAttribute("src");
    $("deck-slide-badge").textContent = `SLIDE ${String(deckPage + 1).padStart(2, "0")} / ${String(deck.pages.length).padStart(2, "0")}`;
    if (direction !== 0) {
      replayAnimation($("deck-text"), direction > 0 ? "anim-next" : "anim-prev");
    }
  }
  $("deck-page-title").textContent = page.title;
  $("deck-page-body").replaceChildren(...page.lines.map(renderLineWithTodoMarks));
  $("deck-page-body").hidden = page.lines.length === 0;
  $("deck-count").textContent = `第 ${deckPage + 1} 页，共 ${deck.pages.length} 页`;
  $("deck-prev").disabled = deckPage === 0;
  $("deck-next").disabled = deckPage === deck.pages.length - 1;

  // Slide coaching panel
  const hasCoach = Boolean(page.conclusion || (page.cues && page.cues.length) || page.transition || (page.missing && page.missing.length));
  $("slide-coach").hidden = !hasCoach;
  if (hasCoach) {
    $("slide-conclusion-row").hidden = !page.conclusion;
    $("slide-conclusion").textContent = page.conclusion || "";

    const cues = page.cues || [];
    $("slide-cues-row").hidden = cues.length === 0;
    $("slide-cues").replaceChildren(...cues.map((cue) => {
      const li = document.createElement("li");
      li.textContent = cue;
      return li;
    }));

    $("slide-transition-row").hidden = !page.transition;
    $("slide-transition").textContent = page.transition || "";

    const missing = page.missing || [];
    $("slide-missing-row").hidden = missing.length === 0;
    $("slide-missing").textContent = missing.join("；");
  }
  syncOpeningPromptCopy();

  $("page-editor").open = false;
  if (canEditCurrentDeck()) {
    $("edit-title").value = page.title;
    $("edit-lines").value = page.lines.join("\n");
    $("edit-cues").value = (page.cues || []).join("\n");
    $("edit-transition").value = page.transition || "";
    $("slide-delete").disabled = deck.pages.length <= 1;
    $("slide-move-prev").disabled = deckPage === 0;
    $("slide-move-next").disabled = deckPage === deck.pages.length - 1;
  }
}

function loadDeck(material, kind, audience = "") {
  importRequest++;
  deck = material;
  deckKind = kind;
  document.body.dataset.hasDeck = "true";
  presentation = kind === "sample" ? presentationScenario : createMaterialScenario(material);
  if (audience || material.audience) {
    presentation.listener = `汇报对象 · ${audience || material.audience}`;
  }
  if (material.starter) {
    presentation.starter = material.starter;
  }
  const draftSourceLabel = material.source === "ai"
    ? `AI 深化稿（${material.model || "真实模型"}）`
    : "本地规则深化稿";
  const source = {
    sample: "示例 PPT · 模拟数据",
    draft: draftSourceLabel,
    pptx: "已导入 PPTX · 可编辑",
    outline: "已导入大纲 · 可编辑"
  };
  $("deck-source").textContent = source[kind];
  $("deck-download").hidden = kind !== "sample";
  $("draft-download").hidden = !canEditCurrentDeck();

  const showRationale = kind === "draft";
  $("draft-rationale").hidden = !showRationale;
  if (showRationale) {
    const missingInfo = material.missingInfo || [];
    $("rationale-summary").textContent = missingInfo.length
      ? `深化说明：${material.pages.length} 页结构 · ${missingInfo.length} 项待补充（展开查看）`
      : `深化说明：为什么这样排 ${material.pages.length} 页（展开查看）`;
    $("deck-rationale-text").textContent = material.rationale
      || "开头说明主题，中间集中讲支撑判断的几条信息，最后留给听众一个明确的下一步。";
    $("deck-missing-wrap").hidden = missingInfo.length === 0;
    $("deck-missing-list").replaceChildren(...missingInfo.map((info) => {
      const li = document.createElement("li");
      li.textContent = info;
      return li;
    }));
    // Collapsed by default so slides + cues + speaking controls stay compact and aligned!
    $("draft-rationale").open = false;
  }

  $("page-editor").hidden = !canEditCurrentDeck();
  $("material-setup").open = false;
  materialStatus("material-status", "");
  materialStatus("deck-status", "");
  displayDeckPage(0, 0);
  resetPractice(true);
}

function readBrief() {
  const topic = $("brief-topic").value.trim();
  const points = $("brief-points").value.trim();
  if (!topic || !points) {
    materialStatus("material-status", "请填写汇报主题和粗略要点。", true);
    $(!topic ? "brief-topic" : "brief-points").focus();
    return;
  }
  return { topic, points, audience: $("brief-audience").value.trim(), aim: $("brief-aim").value.trim() };
}

async function copyRefinementRequest() {
  const brief = readBrief();
  if (!brief) return;
  const request = createRefinementRequest(brief);
  const fallback = $("copy-fallback");
  fallback.hidden = true;
  try {
    await navigator.clipboard.writeText(request);
    materialStatus("material-status", "需求已复制。贴进当前聊天后，助手可继续深化。");
  } catch {
    fallback.hidden = false;
    fallback.value = request;
    fallback.focus();
    fallback.select();
    materialStatus("material-status", "请手动复制已选中的文字，再贴进当前聊天。");
  }
}

async function importFile() {
  const [file] = $("material-file").files;
  if (!file) return;
  $("material-file").value = "";
  const request = ++importRequest;
  materialStatus("material-status", "正在读取材料…");
  try {
    const material = await window.practiceMaterials.readFile(file);
    if (request === importRequest) {
      hideFallbackBanner();
      loadDeck(material, /\.pptx$/iu.test(file.name) ? "pptx" : "outline");
    }
  } catch (error) {
    if (request === importRequest) materialStatus("material-status", error.message, true);
  }
}

function syncAIStatus() {
  const status = window.kaikouAI?.getStatus() || { ready: false, verified: false, hasError: false, mode: "local", serverAvailable: false };
  const btn = $("ai-status-btn");
  const text = $("ai-status-text");

  if (status.ready && status.hasError) {
    btn.dataset.state = "error";
    text.textContent = `模型异常 · 已降级本地`;
  } else if (status.ready && status.verified) {
    btn.dataset.state = "verified";
    text.textContent = `AI 已连接 · ${status.model}`;
  } else if (status.ready) {
    btn.dataset.state = "unverified";
    text.textContent = `已保存（待验证）· ${status.model}`;
  } else {
    btn.dataset.state = "local";
    text.textContent = "本地规则 · 配置模型";
  }

  if (isPresentation) {
    const submitBtn = $("brief-submit");
    const modeNote = $("brief-mode-note");
    if (submitBtn && !submitBtn.disabled) {
      submitBtn.textContent = status.ready ? "AI 深化并生成 PPT" : "深化并生成 PPT（本地规则）";
    }
    if (modeNote) {
      modeNote.textContent = status.ready
        ? `已使用服务器保存的模型（${status.model}）深化 PPT 并生成追问与点评。`
        : "当前未配置真实模型：将先用本地规则深化成 3–5 页结构稿，点右上角配置模型后会自动保存到服务器。";
    }
    $("footnote").textContent = status.ready
      ? `已连接服务器保存的真实模型（${status.model}）；练习进度与记录自动保存在本机，刷新不丢失。`
      : "当前为本地规则模式；练习进度与记录自动保存在本机，刷新不丢失。";
  } else {
    $("footnote").textContent = status.ready
      ? `30 秒汇报已连接真实模型（${status.model}）；练习进度与记录自动保存在本机，刷新不丢失。`
      : "当前为本地规则模式；练习进度与记录自动保存在本机，刷新不丢失。";
  }
  syncPolishButtons();
}

function setupAISettingsDialog() {
  const dialog = $("ai-settings-dialog");
  const presetEl = $("ai-preset");
  const baseUrlEl = $("ai-base-url");
  const modelEl = $("ai-model");
  const apiKeyEl = $("ai-api-key");
  const serverHintEl = $("ai-server-hint");
  let lastTestedSignature = "";

  function configSignature(cfg) {
    return JSON.stringify([cfg.provider, cfg.baseUrl, cfg.model, cfg.apiKey]);
  }

  function applyPreset(presetKey) {
    const preset = window.kaikouAI.PRESETS[presetKey];
    if (!preset) return;
    if (preset.baseUrl) baseUrlEl.value = preset.baseUrl;
    if (preset.model) modelEl.value = preset.model;
    const saved = window.kaikouAI.getServerConfig();
    if (!preset.needsKey) {
      apiKeyEl.placeholder = "本地 Ollama 无需填写";
    } else if (saved.hasKey) {
      apiKeyEl.placeholder = `已保存到服务器（${saved.keyMasked}），留空沿用或输入新 Key 替换`;
    } else {
      apiKeyEl.placeholder = "填入你的 API Key（将保存到服务器）";
    }
  }

  async function openDialog() {
    await window.kaikouAI.init();
    const saved = window.kaikouAI.getServerConfig();
    const status = window.kaikouAI.getStatus();
    presetEl.value = saved.preset in window.kaikouAI.PRESETS ? saved.preset : "agnes";
    baseUrlEl.value = saved.baseUrl || window.kaikouAI.PRESETS.agnes.baseUrl;
    modelEl.value = saved.model || window.kaikouAI.PRESETS.agnes.model;
    apiKeyEl.value = "";
    lastTestedSignature = saved.verified ? configSignature({
      provider: saved.provider,
      baseUrl: baseUrlEl.value.trim(),
      model: modelEl.value.trim(),
      apiKey: ""
    }) : "";
    applyPreset(presetEl.value);

    if (!status.serverAvailable) {
      serverHintEl.textContent = "未检测到后端服务接口。请确认服务通过 server.py 运行。";
    } else if (saved.configured && saved.source === "server") {
      serverHintEl.textContent = `当前服务器已保存配置（${saved.model}，Key：${saved.keyMasked || "无需 Key"}），所有设备打开即用。`;
    } else if (saved.configured && saved.source === "env") {
      serverHintEl.textContent = `当前使用服务端环境变量（${saved.model}）。在下方保存后会覆盖为服务器配置文件。`;
    } else {
      serverHintEl.textContent = "保存后 API Key 会直接存到服务器，所有页面和设备共用，不用每次重复填写。";
    }
    materialStatus("ai-settings-status", "");
    dialog.showModal();
  }

  function readDialogConfig() {
    const presetKey = presetEl.value;
    const preset = window.kaikouAI.PRESETS[presetKey] || window.kaikouAI.PRESETS.custom;
    return {
      preset: presetKey,
      provider: preset.provider,
      baseUrl: baseUrlEl.value.trim().replace(/\/+$/u, ""),
      model: modelEl.value.trim(),
      apiKey: apiKeyEl.value.trim()
    };
  }

  $("ai-status-btn").addEventListener("click", openDialog);
  $("ai-dialog-close").addEventListener("click", () => dialog.close());
  presetEl.addEventListener("change", () => applyPreset(presetEl.value));

  $("ai-test-btn").addEventListener("click", async () => {
    const cfg = readDialogConfig();
    const err = window.kaikouAI.validateConfig(cfg, true);
    if (err) {
      materialStatus("ai-settings-status", err, true);
      return;
    }
    materialStatus("ai-settings-status", "正在测试连接…");
    $("ai-test-btn").disabled = true;
    try {
      const res = await window.kaikouAI.testConnection(cfg);
      lastTestedSignature = configSignature(cfg);
      materialStatus("ai-settings-status", `连接成功（${res.model}，耗时 ${res.latencyMs} ms）。点「保存并启用」写入服务器。`);
    } catch (error) {
      lastTestedSignature = "";
      materialStatus("ai-settings-status", error.message, true);
    } finally {
      $("ai-test-btn").disabled = false;
    }
  });

  $("ai-clear-btn").addEventListener("click", async () => {
    $("ai-clear-btn").disabled = true;
    try {
      await window.kaikouAI.clearConfig();
      apiKeyEl.value = "";
      lastTestedSignature = "";
      hideFallbackBanner();
      syncAIStatus();
      applyPreset(presetEl.value);
      materialStatus("ai-settings-status", "已清除服务器保存的配置，切回本地规则模式。");
    } finally {
      $("ai-clear-btn").disabled = false;
    }
  });

  $("ai-settings-form").addEventListener("submit", async (event) => {
    event.preventDefault();
    const cfg = readDialogConfig();
    const err = window.kaikouAI.validateConfig(cfg, true);
    if (err) {
      materialStatus("ai-settings-status", err, true);
      return;
    }
    const saveBtn = $("ai-save-btn");
    saveBtn.disabled = true;
    materialStatus("ai-settings-status", "正在保存到服务器…");
    try {
      const isVerified = lastTestedSignature === configSignature(cfg);
      await window.kaikouAI.saveConfig(cfg, isVerified);
      hideFallbackBanner();
      syncAIStatus();
      dialog.close();
    } catch (error) {
      materialStatus("ai-settings-status", error.message, true);
    } finally {
      saveBtn.disabled = false;
    }
  });
}

function initializePresentation() {
  document.title = "开口 · PPT 汇报陪练";
  $("page-title").textContent = "PPT 汇报陪练";
  $("page-description").textContent = "填主题和粗略要点，一键深化成 3–5 页结构稿，边看提词边开讲，再接两轮追问并复盘重说。";
  $("mode-quick").removeAttribute("aria-current");
  $("mode-ppt").setAttribute("aria-current", "page");
  $("scenario-nav").hidden = true;
  $("structure-tips").replaceChildren(...[
    ["结论", "希望听众记住什么？"],
    ["依据", "什么支持这个判断？"],
    ["行动", "希望谁做什么？"]
  ].map(([label, tip]) => {
    const item = document.createElement("li");
    const word = document.createElement("span");
    word.textContent = label;
    item.append(word, tip);
    return item;
  }));
  $("material-setup").hidden = false;
  $("material-setup").open = true;
  $("brief").hidden = true;
  $("practice-steps").hidden = true;
  $("attempt").hidden = true;
  $("toggle-notes").hidden = true;
  $("scene-notes").hidden = true;
  $("deck-panel").hidden = true;
  $("next").textContent = "换一份材料";
  input.maxLength = 2400;

  $("material-brief").addEventListener("submit", async (event) => {
    event.preventDefault();
    const brief = readBrief();
    if (!brief) return;
    hideFallbackBanner();

    const status = window.kaikouAI?.getStatus();
    const submitBtn = $("brief-submit");
    if (status?.ready) {
      submitBtn.disabled = true;
      submitBtn.textContent = "正在调用 AI 深化…";
      materialStatus("material-status", `正在用 ${status.model} 深化为 3–5 页结构稿…`);
      try {
        const res = await window.kaikouAI.refine(brief);
        $("deck-panel").hidden = false;
        loadDeck(res.deck, "draft", brief.audience);
        syncAIStatus();
        materialStatus("deck-status", `已由真实模型（${res.model}）深化成 ${res.deck.pages.length} 页结构稿。`);
        return;
      } catch (error) {
        syncAIStatus();
        const draft = createPresentationDraft(brief);
        $("deck-panel").hidden = false;
        loadDeck(draft, "draft", brief.audience);
        showFallbackBanner(`真实模型深化失败（${error.message}），已自动用本地规则生成 ${draft.pages.length} 页结构稿，你可以直接开练或点右上角检查模型配置。`);
        return;
      } finally {
        submitBtn.disabled = false;
        syncAIStatus();
      }
    }

    try {
      const draft = createPresentationDraft(brief);
      $("deck-panel").hidden = false;
      loadDeck(draft, "draft", brief.audience);
      materialStatus("deck-status", `已用本地规则整理成 ${draft.pages.length} 页结构稿（含提词与转场）。`);
    } catch (error) {
      materialStatus("material-status", error.message, true);
    }
  });

  $("brief-copy").addEventListener("click", copyRefinementRequest);
  $("material-file").addEventListener("change", () => {
    $("deck-panel").hidden = false;
    importFile();
  });
  $("material-apply").addEventListener("click", () => {
    try {
      hideFallbackBanner();
      $("deck-panel").hidden = false;
      loadDeck(window.practiceMaterials.parseOutline($("material-outline").value), "outline");
    } catch (error) {
      $("deck-panel").hidden = !deck;
      materialStatus("material-status", error.message, true);
    }
  });
  $("show-sample").addEventListener("click", () => {
    hideFallbackBanner();
    $("deck-panel").hidden = false;
    loadDeck(samplePresentation, "sample");
  });
  $("deck-prev").addEventListener("click", () => displayDeckPage(deckPage - 1, -1));
  $("deck-next").addEventListener("click", () => displayDeckPage(deckPage + 1, 1));
  $("deck-viewer").addEventListener("keydown", (event) => {
    if (event.target !== $("deck-viewer") || !["ArrowLeft", "ArrowRight"].includes(event.key)) return;
    event.preventDefault();
    const dir = event.key === "ArrowLeft" ? -1 : 1;
    displayDeckPage(deckPage + dir, dir);
  });
  $("toggle-cues").addEventListener("click", () => {
    const body = $("slide-coach-body");
    const nextVisible = body.hidden;
    body.hidden = !nextVisible;
    $("toggle-cues").textContent = nextVisible ? "隐藏提词" : "显示提词";
    $("toggle-cues").setAttribute("aria-expanded", String(nextVisible));
  });

  // Slide management: add, delete, move left/right
  $("slide-add").addEventListener("click", () => {
    if (!deck || !canEditCurrentDeck()) return;
    const newPage = {
      title: `新增第 ${deck.pages.length + 1} 页`,
      conclusion: "",
      lines: ["在这里补充本页核心要点"],
      cues: [],
      transition: "",
      missing: []
    };
    deck.pages.splice(deckPage + 1, 0, newPage);
    displayDeckPage(deckPage + 1, 1);
    $("page-editor").open = true;
    $("edit-title").focus();
    materialStatus("deck-status", `已新增第 ${deckPage + 1} 页（当前共 ${deck.pages.length} 页）。`);
  });

  $("slide-delete").addEventListener("click", () => {
    if (!deck || !canEditCurrentDeck() || deck.pages.length <= 1) return;
    deck.pages.splice(deckPage, 1);
    const nextIndex = Math.min(deckPage, deck.pages.length - 1);
    displayDeckPage(nextIndex, -1);
    materialStatus("deck-status", `已删除该页（当前共 ${deck.pages.length} 页）。`);
  });

  $("slide-move-prev").addEventListener("click", () => {
    if (!deck || !canEditCurrentDeck() || deckPage <= 0) return;
    const [moved] = deck.pages.splice(deckPage, 1);
    deck.pages.splice(deckPage - 1, 0, moved);
    displayDeckPage(deckPage - 1, -1);
    materialStatus("deck-status", `已前移至第 ${deckPage + 1} 页。`);
  });

  $("slide-move-next").addEventListener("click", () => {
    if (!deck || !canEditCurrentDeck() || deckPage >= deck.pages.length - 1) return;
    const [moved] = deck.pages.splice(deckPage, 1);
    deck.pages.splice(deckPage + 1, 0, moved);
    displayDeckPage(deckPage + 1, 1);
    materialStatus("deck-status", `已后移至第 ${deckPage + 1} 页。`);
  });

  $("edit-page").addEventListener("submit", (event) => {
    event.preventDefault();
    const title = $("edit-title").value.trim();
    if (!title) {
      materialStatus("deck-status", "请填写页标题。", true);
      $("edit-title").focus();
      return;
    }
    const lines = $("edit-lines").value.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
    const cues = $("edit-cues").value.split(/\r?\n/u).map((line) => line.trim()).filter(Boolean);
    const transition = $("edit-transition").value.trim();
    const prev = deck.pages[deckPage] || {};
    deck.pages[deckPage] = {
      ...prev,
      title,
      conclusion: title,
      lines,
      cues,
      transition
    };
    if (deckPage === 0) {
      deck.title = title;
      presentation.title = title;
      $("scene-title").textContent = title;
    }
    displayDeckPage(deckPage, 0);
    $("page-editor").querySelector("summary").focus();
    materialStatus("deck-status", "本页已更新。");
  });

  $("draft-download").addEventListener("click", async () => {
    try {
      await window.practiceDeckExport.download(deck);
      materialStatus("deck-status", "已发起 PPTX 下载。");
    } catch (error) {
      materialStatus("deck-status", error.message || "暂时无法下载 PPTX。", true);
    }
  });
}

function syncRecordingButtons(recording, pending = false) {
  recorder.toggleAttribute("data-recording", recording);
  $("record").setAttribute("aria-pressed", String(recording));
  $("record-label").textContent = recording ? "结束录音" : pending ? "请稍候" : "开始录音";
  $("record").disabled = !recordingAvailable || pending;
  $("speech").disabled = recording || pending;
  $("submit").disabled = recording || pending || requestBusy;
}

function freeTracks(session) {
  session.stream?.getTracks().forEach((track) => track.stop());
  clearInterval(session.clock);
}

function clearRecording() {
  const previous = capture;
  capture = undefined;
  if (previous) {
    if (previous.media?.state === "recording") previous.media.stop();
    previous.recognition?.abort();
    freeTracks(previous);
  }
  if (playbackUrl) {
    $("playback").pause();
    $("playback").removeAttribute("src");
    URL.revokeObjectURL(playbackUrl);
    playbackUrl = undefined;
  }
  $("playback").hidden = true;
  $("timer").textContent = "00:00";
  $("record-status").textContent = defaultRecordingStatus;
  syncRecordingButtons(false);
}

function currentContextHints() {
  if (isPresentation && deck?.pages?.length) {
    const parts = [`汇报主题：${deck.title}`];
    for (const [idx, page] of deck.pages.entries()) {
      parts.push(`第${idx + 1}页：${page.title}；${(page.lines || []).join("；")}`);
    }
    return parts.join("\n");
  }
  const scene = currentScene();
  if (!scene) return "";
  const ctx = scene.context || {};
  return [
    `汇报题目：${scene.title}`,
    ctx.who ? `角色：${ctx.who}` : "",
    ctx.background ? `背景：${ctx.background}` : "",
    scene.notes?.length ? `关键事实：${scene.notes.join("；")}` : ""
  ].filter(Boolean).join("\n");
}

function localPolishTranscript(text) {
  let out = String(text || "").trim().replace(/\s+/gu, "，");
  const replacements = [
    [/普朗特|普罗姆特/gu, "Prompt"],
    [/头肯|托肯/gu, "Token"],
    [/拉格/gu, "RAG"],
    [/艾真特|诶真特/gu, "Agent"],
    [/巴德凯斯/gu, "Bad Case"],
    [/皮皮踢|皮皮T/giu, "PPT"],
    [/佛莱什|弗莱什/gu, "Flash"],
    [/，{2,}/gu, "，"]
  ];
  for (const [pattern, rep] of replacements) out = out.replace(pattern, rep);
  if (out && !/[。！？!?]$/u.test(out)) out += "。";
  return out;
}

function syncPolishButtons() {
  const hasText = Boolean(input.value.trim());
  $("polish-btn").hidden = !hasText;
  $("polish-btn").textContent = window.kaikouAI?.getStatus().ready ? "AI 纠错补标点" : "补标点纠错";
  $("undo-polish").hidden = !rawBeforePolish;
}

async function polishCurrentTranscript({ auto = false } = {}) {
  const raw = input.value.trim();
  if (!raw || requestBusy) return;
  const status = window.kaikouAI?.getStatus();

  if (!status?.ready) {
    const fixed = localPolishTranscript(raw);
    if (fixed !== raw) {
      rawBeforePolish = raw;
      input.value = fixed.slice(0, input.maxLength);
      $("record-status").textContent = auto
        ? "已做基础断句与标点补全；配置 AI 模型后可自动纠正错别字。"
        : "已做基础标点与常见词纠错；右上角配置 AI 模型后纠错更准确。";
    } else if (!auto) {
      $("record-status").textContent = "未发现明显本地规则可改项；右上角配置 AI 模型可做深度纠错。";
    }
    syncPolishButtons();
    return;
  }

  const btn = $("polish-btn");
  btn.disabled = true;
  btn.textContent = "正在纠错…";
  setBusyState(true, "正在纠错补标点…");
  $("record-status").textContent = "正在结合当前场景词库用 AI 纠错并补全标点…";
  try {
    const res = await window.kaikouAI.polishTranscript({
      transcript: raw,
      contextHints: currentContextHints()
    });
    if (res.text) {
      rawBeforePolish = raw;
      input.value = res.text.slice(0, input.maxLength);
      $("record-status").textContent = `已完成 AI 纠错与标点补全（${res.model || status.model}），不满意可点「撤销纠错」。`;
    }
  } catch (error) {
    const fallback = localPolishTranscript(raw);
    if (fallback !== raw) {
      rawBeforePolish = raw;
      input.value = fallback.slice(0, input.maxLength);
    }
    $("record-status").textContent = `AI 纠错失败（${error.message}），已仅做基础标点整理。`;
  } finally {
    btn.disabled = false;
    setBusyState(false);
    const copy = stageCopy[stage];
    if (copy) {
      $("submit").textContent = isPresentation && stage === "question" && questions.length < questionLimit
        ? "提交回答并继续"
        : copy.button;
    }
    syncPolishButtons();
  }
}

function transcribe(session) {
  if (!speechRecognition || !$("speech").checked) return;
  try {
    const recognition = new speechRecognition();
    session.recognition = recognition;
    recognition.lang = "zh-CN";
    recognition.continuous = true;
    recognition.interimResults = false;
    recognition.onresult = (event) => {
      if (capture !== session) return;
      const spoken = Array.from(event.results).slice(event.resultIndex)
        .filter((result) => result.isFinal).map((result) => result[0].transcript).join("").trim();
      if (!spoken) return;
      session.transcribed = true;
      const prev = input.value.trimEnd();
      const sep = prev && !/[，。！？；、,.!?]$/u.test(prev) ? "，" : "";
      input.value = (prev + sep + spoken).slice(0, input.maxLength);
      $("error").hidden = true;
      input.removeAttribute("aria-invalid");
      syncPolishButtons();
      $("record-status").textContent = "正在实时转写，结束录音后会自动补标点并纠错。";
    };
    recognition.onerror = () => {
      if (capture !== session) return;
      session.speechFailed = true;
      $("record-status").textContent = "浏览器转写不可用，可以回听录音并手动输入。";
    };
    recognition.start();
  } catch {
    session.speechFailed = true;
    $("record-status").textContent = "浏览器转写不可用，可以回听录音并手动输入。";
  }
}

function stopRecording(session) {
  if (capture !== session || session.media?.state !== "recording") return;
  session.recognition?.stop();
  session.media.stop();
  freeTracks(session);
  syncRecordingButtons(false, true);
}

async function startRecording() {
  if (capture?.media?.state === "recording") {
    stopRecording(capture);
    return;
  }

  clearRecording();
  const session = { chunks: [] };
  capture = session;
  syncRecordingButtons(false, true);
  $("record-status").textContent = "等待浏览器授予麦克风权限。";
  try {
    session.stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    if (capture !== session) {
      freeTracks(session);
      return;
    }
    const media = new MediaRecorder(session.stream);
    session.media = media;
    media.ondataavailable = (event) => {
      if (event.data.size) session.chunks.push(event.data);
    };
    media.onstop = () => {
      freeTracks(session);
      if (capture !== session) return;
      if (session.chunks.length) {
        playbackUrl = URL.createObjectURL(new Blob(session.chunks, { type: media.mimeType }));
        $("playback").src = playbackUrl;
        $("playback").hidden = false;
      }
      if (!session.transcribed && !session.speechFailed) {
        $("record-status").textContent = session.recognition
          ? "可以回听录音。转写为空时，请手动输入。"
          : "录音已结束。请把口述内容填入文字框。";
      }
      syncRecordingButtons(false);
      if (session.transcribed && input.value.trim()) {
        polishCurrentTranscript({ auto: true });
      }
    };
    media.onerror = () => {
      if (capture !== session) return;
      clearRecording();
      $("record-status").textContent = "录音中断了，请重试或直接输入。";
    };
    media.start();
    const start = performance.now();
    session.clock = setInterval(() => {
      const seconds = Math.floor((performance.now() - start) / 1000);
      const clock = [Math.floor(seconds / 60), seconds % 60];
      $("timer").textContent = clock.map((part) => String(part).padStart(2, "0")).join(":");
      if (seconds >= (isPresentation ? 300 : 120)) stopRecording(session);
    }, 200);
    syncRecordingButtons(true);
    $("record-status").textContent = "正在录音，说完后点「结束录音」。";
    transcribe(session);
  } catch (error) {
    if (capture !== session) return;
    clearRecording();
    $("record-status").textContent = error.name === "NotAllowedError"
      ? "浏览器没有授予麦克风权限。你可以直接输入。"
      : "暂时无法录音。你可以直接输入，或检查麦克风后再试。";
  }
}

$("record").addEventListener("click", startRecording);
$("toggle-notes").addEventListener("click", () => setNotesVisible($("scene-notes").hidden));
$("attempt").addEventListener("submit", async (event) => {
  event.preventDefault();
  if ($("submit").disabled || requestBusy) return;
  const text = input.value.trim();
  if (!text) {
    $("error").textContent = "请先写下你刚才说的话，再提交。";
    $("error").hidden = false;
    input.setAttribute("aria-invalid", "true");
    input.focus();
    return;
  }
  if (stage === "opening") {
    first = text;
    await askQuestion();
  } else if (stage === "question") {
    answers.push(text);
    if (questions.length < questionLimit) await askQuestion();
    else await showFeedback();
  } else {
    await showResult(text);
  }
});
input.addEventListener("input", () => {
  rawBeforePolish = "";
  syncPolishButtons();
  saveActiveSession();
  if (input.value.trim()) {
    $("error").hidden = true;
    input.removeAttribute("aria-invalid");
  }
});
$("polish-btn").addEventListener("click", () => polishCurrentTranscript({ auto: false }));
$("undo-polish").addEventListener("click", () => {
  if (!rawBeforePolish) return;
  input.value = rawBeforePolish;
  rawBeforePolish = "";
  syncPolishButtons();
  saveActiveSession();
  $("record-status").textContent = "已恢复纠错前的原始文字。";
});
$("repeat").addEventListener("click", () => showStage("retry"));
$("shadow-repeat").addEventListener("click", () => {
  if (lastResult?.standardAnswer) {
    $("example-text").textContent = lastResult.standardAnswer;
  }
  showStage("retry");
});
$("next").addEventListener("click", () => {
  if (isPresentation) {
    $("material-setup").open = true;
    $("brief-topic").focus();
  } else {
    const indices = visibleScenarioIndices();
    const pos = indices.indexOf(sceneIndex);
    const nextIdx = indices[(pos + 1) % indices.length] ?? 0;
    showScene(nextIdx, true);
  }
});
window.addEventListener("pagehide", clearRecording);

setupAISettingsDialog();
setupHistoryDialog();
if (isPresentation) initializePresentation();
if (!restoreActiveSession() && !isPresentation) {
  showScene(0, false);
}
window.kaikouAI?.init().then(syncAIStatus);
