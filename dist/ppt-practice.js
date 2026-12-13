const samplePresentation = {
  title: "10 月电商售后复盘",
  pages: [
    {
      title: "10 月电商售后复盘",
      lines: ["售后率回升，申请开展配送异常处理试点。"],
      alt: "第 1 页，10 月电商售后复盘。售后率回升，申请开展配送异常处理试点。"
    },
    {
      title: "售后率较上月上升 1.2 个百分点",
      lines: ["9 月发货 8,000 单，售后 400 单，售后率 5.0%。", "10 月发货 10,000 单，售后 620 单，售后率 6.2%。", "多出的 220 单中，100 单来自发货量增长，120 单来自售后率变化。"],
      alt: "第 2 页，售后率上升 1.2 个百分点。9 月发货 8,000 单、售后 400 单，售后率 5.0%。10 月发货 10,000 单、售后 620 单，售后率 6.2%。新增的 220 单中，100 单来自单量增长，120 单来自售后率变化。"
    },
    {
      title: "配送延迟是售后率上升的主要来源",
      lines: ["配送延迟售后从 120 单增至 290 单。", "按 10 月单量折算，配送延迟贡献 +140 单，商品问题贡献 −20 单，退换咨询持平。", "两条高发线路出现 176 笔配送延迟售后，共发货 3,200 单。其余线路为 114 笔，共发货 6,800 单。"],
      alt: "第 3 页，配送延迟是主要来源，相关售后从 120 单升到 290 单。按 10 月单量折算，配送延迟增加 140 单，商品问题减少 20 单，退换咨询持平。两条高发线路的配送延迟售后率是 5.5%，其余线路约 1.7%。"
    },
    {
      title: "申请两周配送异常处理试点",
      lines: ["同线路内按订单随机分组，试点组物流停滞 24 小时后主动核实并通知。", "跟踪配送延迟售后率和承诺时效内签收率。售后率改善目标为 0.6 个百分点。", "请确认两条试点线路，并批准每日最多 2 小时客服工时。"],
      alt: "第 4 页，申请两周试点。两条线路按订单随机分组，物流停滞 24 小时后主动核实并通知。观察配送延迟售后率和承诺时效内签收率，售后率改善目标 0.6 个百分点。请批准两条试点线路以及每天最多 2 小时客服工时。"
    }
  ]
};

const presentationScenario = {
  title: samplePresentation.title,
  listener: "听你汇报的是电商运营负责人",
  intro: "翻看四页材料，用约 2 分钟讲清本月变化、主要原因和今天希望负责人批准的决定。",
  starter: "10 月售后率上升，我今天想申请一个两周试点。",
  example: "10 月售后率从 5% 升到 6.2%。售后多了 220 单，其中单量增长贡献 100 单，售后率变化贡献 120 单。按同一发货量比较，配送延迟多了 140 单，是主要原因。建议在两条高发线路做两周试点，物流停滞 24 小时就主动核实并通知。同线路按订单随机分组，同时看配送延迟售后率和承诺时效内签收率。今天请批准试点线路和每天最多 2 小时客服工时。",
  strongQuestion: "配送异常试点可能减少投诉。你会用什么指标判断配送时效也改善了？",
  additionalQuestions: ["如果两周结束时，末批订单和样本还没达到观察要求，你打算怎么汇报试点结果？"],
  criteria: [
    {
      label: "讲清关键变化",
      coaching: "把售后率的变化和单量增长分开说",
      question: "10 月多发了 2,000 单。按 9 月售后率计算，新增的 220 笔售后里有多少可以用单量增长解释？",
      hint: "先说售后率从 5.0% 升到 6.2%，再说明新增 220 单可以拆成单量增加 100 单、售后率变化 120 单。",
      anchors: [/售后率|百分点|发货|单量/],
      required: [/5(?:[.．]0)?\s*[%％]|百分之五|1[.．]2\s*个百分点|一点二个百分点/, /6[.．]2\s*[%％]|百分之六点二|1[.．]2\s*个百分点|一点二个百分点/, /100\s*单|一百\s*单/, /120\s*单|一百二十\s*单/]
    },
    {
      label: "说明主要原因",
      coaching: "用同一发货量下的差异解释为什么优先做配送",
      question: "商品问题的数量也增加了。按 10 月发货量折算，哪一类才是售后率上升的主要原因？",
      hint: "按 10 月发货量折算，配送延迟增加 140 单，商品问题减少 20 单，退换咨询持平。用这个对比解释优先级。",
      anchors: [/配送|商品|折算|原因/],
      required: [/配送|物流/, /140\s*单|一百四十\s*单/, /同一.{0,8}(发货量|单量)|相同.{0,8}(发货量|单量)|折算|校正|标准化|归一/]
    },
    {
      label: "提出明确请示",
      coaching: "把要批准的试点范围和工时说出来",
      question: "如果今天要定下来，你希望我批准什么？线路、周期和每天最多需要多少客服工时？",
      hint: "说清今天请批准两条高发线路开展两周试点，以及每天最多 2 小时客服工时。",
      anchors: [/试点|批准|工时|线路/],
      required: [/批准|同意|确认|拍板|决定|授权/, /(?:2|两|二)\s*条.{0,8}线路/, /(?:2|两|二)\s*(?:个星期|周)/, /(?:2|两|二)\s*小时/]
    }
  ]
};

function createMaterialScenario(material) {
  return {
    title: material.title,
    listener: "听你汇报的是需要了解进展并做决定的同事",
    intro: "用约 2 分钟讲完自己的材料。规则会提示可以补充的表达结构，材料中的事实由你核对。",
    starter: "我先说结论，然后解释依据和下一步。",
    example: "我的结论是【一句话说明现状或判断】。主要依据是【一个具体事实、数据或例子】。我建议【下一步行动】，请【相关人】在【时间】前确认【需要的决定】。",
    strongQuestion: "如果听众只记得一句话，你最希望对方记住哪一句？",
    additionalQuestions: ["这个建议目前还有什么不确定？你会怎样验证，什么时候再更新？"],
    criteria: [
      {
        label: "说出结论",
        coaching: "先用一句话说听众需要记住的结论",
        question: "先用一句话概括，这次汇报最重要的发现或建议是什么？",
        hint: "试着用「这次最重要的是……」接一句明确判断。",
        anchors: [/结论|重点|发现|建议|变化/],
        required: [/结论|重点|最重要|发现|建议|结果|总体|主要变化|总的来说/]
      },
      {
        label: "举出依据",
        coaching: "用一个具体事实说明为什么得出这个判断",
        question: "材料里哪一项事实或数字最能支持你的判断？",
        hint: "从自己的材料找一项数字、时间、事实或例子，并说明它如何支撑你的结论。",
        anchors: [/根据|依据|数据|例如|比如|\d/],
        required: [/依据|根据|数据|例如|比如|实际|\d+(?:\.\d+)?\s*[%％件单万元人天周份次]|百分之/]
      },
      {
        label: "说明下一步",
        coaching: "告诉听众下一步需要谁做什么",
        question: "听完之后，你期待谁在什么时候做什么？",
        hint: "说清谁负责行动、何时完成，以及是否需要听众确认。",
        anchors: [/下一步|确认|负责|请|同步/],
        required: [/下一步|确认|负责|请|更新|同步|完成|跟进/, /今天|明天|本周|下周|本月|月底|前|每|\d+\s*[月日号点天周]/]
      }
    ]
  };
}

function extractCue(text) {
  const cleaned = text
    .replace(/\[待补充[：:][^\]]*\]/gu, "")
    .replace(/^[•·\-*\d.、)\s]+/u, "")
    .trim();
  const clause = cleaned.split(/[，,。；;：:]/u).map((s) => s.trim()).find(Boolean) || cleaned;
  return clause.slice(0, 12);
}

function hasNumber(text) {
  return /\d+(?:\.\d+)?\s*[%％万千元天周月小时个条单家笔人次倍]?|百分之/u.test(text);
}

function hasTimeline(text) {
  return /今天|明天|本周|下周|本月|月底|季度|Q[1-4]|周五|周[一二三四五六日天]|\d+\s*[月日号点天周小时]/u.test(text);
}

function hasOwnerOrAsk(text) {
  return /批准|确认|拍板|支持|资源|预算|负责|牵头|配合|协同|评审|立项|推进|试点/u.test(text);
}

function createPresentationDraft({ topic, audience = "", aim = "", points }) {
  const items = points.split(/\r?\n/u)
    .map((line) => line.trim().replace(/^(?:[-*•](?:\s+|$)|\d+[.)、]\s*)/u, ""))
    .filter(Boolean);
  if (!items.length) throw new Error("请在粗略要点里填写要讲的信息。");

  const statusItems = [];
  const issueItems = [];
  const actionItems = [];

  for (const item of items) {
    if (/问题|风险|卡点|卡顿|很慢|太慢|耗时|延迟|下滑|下降|不足|瓶颈|障碍|痛点|超时|异常|缺口|待确认|还没|未完成|困难|原因|担心|怕影响|评估中|还在评估/u.test(item)) {
      issueItems.push(item);
    } else if (/建议|计划|方案|下一步|需要|申请|批准|确认|推进|试点|优化|排期|上线|负责|目标|灰度/u.test(item)) {
      actionItems.push(item);
    } else {
      statusItems.push(item);
    }
  }

  // Ensure balanced body grouping when all points fall into one bucket
  if (!statusItems.length && !issueItems.length && actionItems.length > 2) {
    const mid = Math.ceil(actionItems.length / 2);
    statusItems.push(...actionItems.splice(0, mid));
  } else if (!issueItems.length && !actionItems.length && statusItems.length > 3) {
    const mid = Math.ceil(statusItems.length / 2);
    issueItems.push(...statusItems.splice(mid));
  }

  const allText = [topic, aim, ...items].join(" ");
  const missingInfo = [];
  const addMissing = (entry) => {
    if (entry && !missingInfo.includes(entry)) missingInfo.push(entry);
  };
  if (!hasNumber(allText)) addMissing("量化数据或对比基准（如占比、人数、时长、成本等）");
  if (!hasTimeline(allText)) addMissing("关键时间节点或预计完成日期");

  const coverConclusion = aim
    ? `${topic}：核心目标是${aim}`
    : `${topic}：同步现状、核心卡点与下一步安排`;

  const pages = [];
  // Page 1: Cover / 核心结论
  const coverMissing = aim || hasOwnerOrAsk(allText) ? [] : ["希望听众拍板或确认的具体决定"];
  const coverLines = [
    aim ? `本次汇报目标：${aim}` : `汇报重点：同步当前进展，并确认下一步安排 [待补充：希望听众拍板的具体决定]`,
    audience ? `汇报对象：${audience}` : "核心结构：现状进展 → 关键卡点 → 下一步行动"
  ];
  pages.push({
    title: topic,
    conclusion: coverConclusion,
    lines: coverLines,
    cues: [extractCue(topic), aim ? extractCue(aim) : "先抛核心目的", "预告三段结构"],
    transition: "下面先看目前做到哪一步，以及手头的核心事实。",
    missing: coverMissing
  });

  // Page 2: 现状与核心进展
  if (statusItems.length) {
    const pageMissing = [];
    const lines = [...statusItems];
    if (!statusItems.some(hasNumber)) {
      lines.push("[待补充：用 1 个关键数字量化当前进展或规模]");
      pageMissing.push("量化当前进展或影响范围的数字");
    }
    const lead = extractCue(statusItems[0]);
    const title = statusItems.length === 1 ? "当前主要进展" : `当前进展：${lead}`;
    pages.push({
      title,
      conclusion: `目前已完成/推进的核心事实是：${statusItems[0]}`,
      lines,
      cues: statusItems.slice(0, 3).map(extractCue),
      transition: issueItems.length
        ? "交代完现状，接下来重点说目前卡在哪里、为什么值得关注。"
        : "基于这些现状，我们看下一步具体怎么推进。",
      missing: pageMissing
    });
  }

  // Page 3: 关键问题 / 风险 / 原因分析
  if (issueItems.length) {
    const pageMissing = [];
    const lines = [...issueItems];
    if (!issueItems.some(hasNumber)) {
      lines.push("[待补充：这个问题影响了多少用户/单量或延期几天]");
      pageMissing.push("问题或风险的具体影响范围");
    }
    const lead = extractCue(issueItems[0]);
    const title = issueItems.length === 1 ? "核心卡点与风险" : `核心卡点：${lead}`;
    pages.push({
      title,
      conclusion: `当前最需要解决的瓶颈是：${issueItems[0]}`,
      lines,
      cues: issueItems.slice(0, 3).map(extractCue),
      transition: "明确了卡点之后，最后看我建议的下一步方案和需要您确认的事。",
      missing: pageMissing
    });
  }

  // Page 4 (or 3): 下一步行动与请示
  const nextLines = [...actionItems];
  const nextMissing = [];
  if (aim && !nextLines.some((l) => l.includes(aim))) {
    nextLines.push(`需要确认：${aim}`);
  }
  if (!nextLines.length) {
    nextLines.push("明确下一步负责人与首个验证动作 [待补充：具体行动项]");
    nextMissing.push("下一步的具体行动项与负责人");
  }
  if (!nextLines.some(hasTimeline)) {
    nextLines.push("[待补充：预计完成时间与下次同步进展的日期]");
    nextMissing.push("明确的时间节点和下次同步时间");
  }
  const nextTitle = aim && aim.length <= 16 ? `下一步：${aim}` : "下一步行动与请示";
  pages.push({
    title: nextTitle,
    conclusion: aim ? `今天希望确认：${aim}` : "明确下一步行动、负责人与时间节点",
    lines: nextLines,
    cues: [
      actionItems[0] ? extractCue(actionItems[0]) : "明确下一步动作",
      aim ? extractCue(aim) : "讲清请示事项",
      "约定下次同步时间"
    ],
    transition: "收尾提示：讲完后直接停顿，明确问对方「您看这个方案和节奏可以确认吗？」。",
    missing: nextMissing
  });

  // Cap to 5 pages max and aggregate per-slide missing items into missingInfo
  const finalPages = pages.slice(0, 5);
  for (const page of finalPages) {
    for (const item of page.missing || []) {
      addMissing(item);
    }
  }
  const sectionNames = finalPages.map((p, i) => `第 ${i + 1} 页「${p.title}」`).join(" → ");
  const rationale = `按「结论先行 → 事实依据 → 卡点分析 → 行动请示」整理成 ${finalPages.length} 页（${sectionNames}），把你零散的 ${items.length} 条要点重新归类，避免平铺直叙。未提供的数字和时间已标为「待补充」，方便开讲前补齐。`;

  return {
    title: topic,
    audience,
    aim,
    source: "local",
    model: null,
    rationale,
    missingInfo,
    starter: aim ? `今天汇报「${topic}」，核心想请您确认：${aim.slice(0, 22)}。` : `今天汇报「${topic}」，我先说核心结论，再看依据和下一步。`,
    pages: finalPages
  };
}

function tokenizeKeywords(text) {
  const matches = text.match(/[\u4e00-\u9fa5]{2,4}|[A-Za-z0-9]+/gu) || [];
  const stop = new Set(["目前", "现在", "我们", "这个", "需要", "可以", "已经", "通过", "进行", "情况", "方面", "问题", "汇报", "下一步", "待补充", "当前", "进展", "核心", "卡点", "本次", "目标"]);
  return [...new Set(matches.filter((w) => !stop.has(w)))];
}

function pageCoveredInText(page, text) {
  const keys = tokenizeKeywords(`${page.title} ${page.conclusion || ""} ${(page.lines || []).join(" ")}`).slice(0, 6);
  if (!keys.length) return true;
  const hits = keys.filter((k) => text.includes(k)).length;
  return hits >= Math.min(2, keys.length);
}

function createLocalFollowup(deck, opening, history, round) {
  const combined = [opening, ...history.map((h) => h.answer)].join("。");
  const asked = new Set(history.map((h) => h.question));
  const candidates = [];

  // 1. Check uncovered middle/final slides
  for (const page of (deck.pages || []).slice(1)) {
    if (!pageCoveredInText(page, combined)) {
      candidates.push({
        question: `你刚才没怎么展开「${page.title}」，这一块最关键的事实或判断是什么？`,
        focus: "补齐遗漏页"
      });
    }
  }

  // 2. Check missingInfo / 待补充 items
  if ((deck.missingInfo || []).length && !hasNumber(combined)) {
    candidates.push({
      question: `目前听下来偏定性，支撑你这个判断最关键的数字或实证是什么？`,
      focus: "量化依据"
    });
  }

  // 3. Check decision ask & timeline
  if (!hasOwnerOrAsk(combined) || !hasTimeline(combined)) {
    const askHint = deck.aim ? `关于「${deck.aim.slice(0, 20)}」` : "听完这次汇报";
    candidates.push({
      question: `${askHint}，你具体希望谁在什么时候做什么，需要我今天拍板什么？`,
      focus: "明确请示"
    });
  }

  // 4. Risk / fallback question
  candidates.push(
    {
      question: "如果按你现在的计划推进，最可能卡住的风险点是什么？有备选方案吗？",
      focus: "风险预案"
    },
    {
      question: "如果我只记住这次汇报的一句话，你最希望我记住哪一句？",
      focus: "核心结论"
    }
  );

  const picked = candidates.find((c) => !asked.has(c.question)) || candidates[candidates.length - 1];
  return {
    source: "local",
    model: null,
    question: picked.question,
    focus: picked.focus
  };
}

function createLocalReview(deck, opening, history) {
  const combined = [opening, ...history.map((h) => h.answer)].join("。");
  const openingSentences = opening.split(/[。！？!?；;\n]+/u).map((s) => s.trim()).filter(Boolean);
  const firstSentence = (openingSentences[0] || opening).slice(0, 85);
  const answerSentences = history.flatMap((h) =>
    String(h.answer || "").split(/[。！？!?；;\n]+/u).map((s) => s.trim()).filter(Boolean)
  );
  const answerText = answerSentences.join("。");
  const askQuote = (answerSentences.find(hasOwnerOrAsk) || answerSentences[0] || answerText).slice(0, 85);
  const numberQuote = (answerSentences.find(hasNumber) || answerSentences[0] || answerText).slice(0, 85);

  const exampleParts = (deck.pages || []).slice(0, 4).map((p) => p.conclusion || p.title);
  const example = exampleParts.join("；") + "。";

  if (!hasOwnerOrAsk(opening) && hasOwnerOrAsk(answerText)) {
    return {
      source: "local",
      model: null,
      title: "把追问里才说出的请示提前到首轮",
      quote: askQuote,
      detail: "你在回答追问时说清了下一步和请示，但首轮汇报里没有直接点明。重说时，把这句话放到结尾（甚至开头），让听众一眼知道需要做什么决定。",
      example
    };
  }

  if (!hasNumber(opening) && hasNumber(answerText)) {
    return {
      source: "local",
      model: null,
      title: "把追问补上的数据放进首轮依据",
      quote: numberQuote,
      detail: "你刚才在追问环节补出了更具体的事实或数字。重说时把它直接嵌进首轮汇报里，能明显减少对方打断追问的概率。",
      example
    };
  }

  if (!hasOwnerOrAsk(combined) || !hasTimeline(combined)) {
    return {
      source: "local",
      model: null,
      title: "收尾补上明确的请示和时间节点",
      quote: openingSentences[openingSentences.length - 1]?.slice(0, 85) || firstSentence,
      detail: "你的汇报交代了情况，但听众听完还不确定「接下来谁在什么时候做什么、今天要不要拍板」。重说时最后加一句明确的行动、负责人和时间点。",
      example
    };
  }

  if (!hasNumber(combined)) {
    return {
      source: "local",
      model: null,
      title: "用一个具体事实或数字撑住结论",
      quote: firstSentence,
      detail: "这段开头方向清楚，但缺少具体数据或事实支撑。重说时挑材料里最硬的一组数字或案例紧跟在结论后面，说服力会强很多。",
      example
    };
  }

  return {
    source: "local",
    model: null,
    title: "开头第一句直接亮出主结论",
    quote: firstSentence,
    detail: "你覆盖了主要信息。重说时试着把第一句压缩成一句带判断的主结论（先说结果或建议，再展开原因和下一步），让听众前 10 秒就抓住重点。",
    example
  };
}

function createLocalCompare(deck, first, retry) {
  const checks = [
    {
      label: "结论清楚",
      first: first.length >= 18 && /结论|核心|重点|建议|目标|主要|申请|今天/u.test(first),
      passed: retry.length >= 18 && /结论|核心|重点|建议|目标|主要|申请|今天/u.test(retry)
    },
    {
      label: "依据具体",
      first: hasNumber(first) || /因为|原因|数据|目前|实际|发现/u.test(first),
      passed: hasNumber(retry) || /因为|原因|数据|目前|实际|发现/u.test(retry)
    },
    {
      label: "下一步/请示明确",
      first: hasOwnerOrAsk(first) && hasTimeline(first),
      passed: hasOwnerOrAsk(retry) && hasTimeline(retry)
    }
  ];
  const gains = checks.filter((c) => c.passed && !c.first).map((c) => c.label);
  const missed = checks.filter((c) => !c.passed).map((c) => c.label);
  const summary = gains.length
    ? `这次重说补上了「${gains.join("」「")}」，结构更扎实了。`
    : missed.length
      ? `重说版里还可以再补上「${missed.join("」「")}」，对照原话再试一遍会更清楚。`
      : "结论、依据和下一步都讲清楚了，可以换一份材料继续练。";
  return { source: "local", model: null, summary, checks };
}

function createRefinementRequest({ topic, audience, aim, points }) {
  return [
    "请把这份粗略需求深化为一份我可以自己上台讲的专业中文 PPT，准备约 2 分钟的讲述。",
    `主题：${topic}`,
    `听众：${audience || "待确定"}`,
    `希望听众知道或决定什么：${aim || "待确定"}`,
    `粗略要点：\n${points}`,
    "请给我 3–5 页可直接演讲的 PPT。每页聚焦一个主结论，必要时用图表展示我提供的数字。用两三句话解释结构上改了什么、为什么这样改，并给出逐页提词和转场提示，让我用自己的话讲。请标出需要我补充或确认的资料，准备两个连续追问，并提供可下载的 PPTX 或逐页大纲。大纲请按「第 1 页：标题」的格式标明每页。"
  ].join("\n\n");
}
