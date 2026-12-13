(() => {
  "use strict";

  const PRESETS = {
    agnes: {
      label: "Agnes AI（国内站）",
      provider: "openai",
      baseUrl: "https://api.agnes-ai.cn/v1",
      model: "agnes-2.5-flash",
      needsKey: true
    },
    agnes_global: {
      label: "Agnes AI（国际站）",
      provider: "openai",
      baseUrl: "https://apihub.agnes-ai.com/v1",
      model: "agnes-2.5-flash",
      needsKey: true
    },
    deepseek: {
      label: "DeepSeek",
      provider: "openai",
      baseUrl: "https://api.deepseek.com/v1",
      model: "deepseek-chat",
      needsKey: true
    },
    dashscope: {
      label: "通义千问 (DashScope)",
      provider: "openai",
      baseUrl: "https://dashscope.aliyuncs.com/compatible-mode/v1",
      model: "qwen-plus",
      needsKey: true
    },
    openai: {
      label: "OpenAI",
      provider: "openai",
      baseUrl: "https://api.openai.com/v1",
      model: "gpt-4o-mini",
      needsKey: true
    },
    gemini: {
      label: "Google Gemini",
      provider: "gemini",
      baseUrl: "https://generativelanguage.googleapis.com/v1beta",
      model: "gemini-2.5-flash",
      needsKey: true
    },
    ollama: {
      label: "本地 Ollama",
      provider: "openai",
      baseUrl: "http://127.0.0.1:11434/v1",
      model: "qwen2.5:7b",
      needsKey: false
    },
    custom: {
      label: "自定义 OpenAI 兼容接口",
      provider: "openai",
      baseUrl: "",
      model: "",
      needsKey: true
    }
  };

  let serverAvailable = false;
  let serverConfig = {
    configured: false,
    source: "none",
    preset: "agnes",
    provider: "openai",
    baseUrl: PRESETS.agnes.baseUrl,
    model: PRESETS.agnes.model,
    hasKey: false,
    keyMasked: "",
    verified: false
  };
  let runtimeError = null;

  function applyServerConfig(data) {
    if (!data || typeof data !== "object") return;
    serverConfig = {
      configured: Boolean(data.configured),
      source: String(data.source || "none"),
      preset: String(data.preset || "agnes"),
      provider: String(data.provider || "openai"),
      baseUrl: String(data.baseUrl || PRESETS.agnes.baseUrl),
      model: String(data.model || PRESETS.agnes.model),
      hasKey: Boolean(data.hasKey),
      keyMasked: String(data.keyMasked || ""),
      verified: Boolean(data.verified)
    };
  }

  async function init() {
    try {
      const res = await fetch("/api/config", { cache: "no-store" });
      if (!res.ok) return getStatus();
      const data = await res.json();
      if (data && data.ok) {
        serverAvailable = true;
        applyServerConfig(data);
      }
    } catch {
      serverAvailable = false;
    }
    return getStatus();
  }

  function validateConfig(cfg, allowKeepSavedKey = false) {
    if (!cfg || !cfg.baseUrl || !cfg.model) {
      return "请填写完整的 API 地址和模型名称。";
    }
    if (!/^https?:\/\/\S+/iu.test(cfg.baseUrl)) {
      return "API 地址需要以 http:// 或 https:// 开头。";
    }
    const isLocal = cfg.preset === "ollama"
      || cfg.baseUrl.startsWith("http://127.0.0.1")
      || cfg.baseUrl.startsWith("http://localhost");
    const hasExistingKey = allowKeepSavedKey && serverConfig.hasKey;
    if (!cfg.apiKey && !isLocal && !hasExistingKey) {
      return "请填写 API Key（本地 Ollama 可留空）。";
    }
    return "";
  }

  function getServerConfig() {
    return { ...serverConfig };
  }

  function getStatus() {
    if (serverAvailable && serverConfig.configured) {
      return {
        ready: true,
        verified: Boolean(serverConfig.verified) && !runtimeError,
        hasError: Boolean(runtimeError),
        lastError: runtimeError,
        mode: "ai",
        source: serverConfig.source,
        model: serverConfig.model,
        provider: serverConfig.provider,
        keyMasked: serverConfig.keyMasked,
        serverAvailable: true,
        envConfigured: serverConfig.source === "env"
      };
    }
    return {
      ready: false,
      verified: false,
      hasError: false,
      lastError: null,
      mode: "local",
      source: "local",
      model: null,
      provider: null,
      keyMasked: "",
      serverAvailable,
      envConfigured: false
    };
  }

  async function saveConfig(cfg, verified = false) {
    if (!serverAvailable) {
      throw new Error("当前未连接到后端服务，无法保存到服务器。");
    }
    const res = await fetch("/api/config", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({
        preset: cfg.preset,
        provider: cfg.provider,
        baseUrl: cfg.baseUrl,
        model: cfg.model,
        apiKey: cfg.apiKey,
        verified: Boolean(verified)
      })
    });
    const data = await res.json();
    if (!res.ok || !data.ok) {
      throw new Error(data?.error || `保存失败（HTTP ${res.status}）`);
    }
    runtimeError = null;
    applyServerConfig(data);
    return getStatus();
  }

  async function clearConfig() {
    if (!serverAvailable) return getStatus();
    const res = await fetch("/api/config", { method: "DELETE" });
    const data = await res.json();
    if (res.ok && data.ok) {
      runtimeError = null;
      applyServerConfig(data);
    }
    return getStatus();
  }

  async function postJson(endpoint, body, overrideConfig = null) {
    if (!serverAvailable) {
      throw new Error("当前未连接到后端服务，请用 python3 server.py 启动。");
    }
    const payload = overrideConfig ? { ...body, llmConfig: overrideConfig } : { ...body };
    const res = await fetch(endpoint, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify(payload)
    });
    let data;
    try {
      data = await res.json();
    } catch {
      throw new Error(`接口返回异常（HTTP ${res.status}）`);
    }
    if (!res.ok || !data.ok) {
      const err = new Error(data?.error || `模型调用失败（HTTP ${res.status}）`);
      err.code = data?.code || "API_ERROR";
      if (!overrideConfig) {
        runtimeError = err.message;
      }
      throw err;
    }
    if (!overrideConfig) {
      runtimeError = null;
      serverConfig.verified = true;
    }
    return data;
  }

  window.kaikouAI = Object.freeze({
    PRESETS,
    init,
    getStatus,
    getServerConfig,
    saveConfig,
    clearConfig,
    validateConfig,
    testConnection: (cfg) => postJson("/api/test-connection", {}, cfg),
    refine: (brief) => postJson("/api/refine", brief),
    followup: (payload) => postJson("/api/followup", payload),
    review: (payload) => postJson("/api/review", payload),
    compare: (payload) => postJson("/api/compare", payload),
    polishTranscript: (payload) => postJson("/api/polish-transcript", payload)
  });
})();
