#!/usr/bin/env python3
"""Local HTTP server for 「开口」: serves dist/ and proxies LLM API requests."""

from __future__ import annotations

import argparse
import http.server
import json
import os
import re
import socketserver
import sys
import time
import urllib.error
import urllib.parse
import urllib.request
from pathlib import Path
from typing import Any

ROOT_DIR = Path(__file__).resolve().parent
DIST_DIR = ROOT_DIR / "dist"
CONFIG_FILE = ROOT_DIR / "llm_config.json"
MAX_BODY_BYTES = 256 * 1024
LLM_TIMEOUT_SECONDS = 45

PROVIDER_DEFAULTS = {
    "agnes": {
        "provider": "openai",
        "baseUrl": "https://api.agnes-ai.cn/v1",
        "model": "agnes-2.5-flash",
    },
    "agnes_global": {
        "provider": "openai",
        "baseUrl": "https://apihub.agnes-ai.com/v1",
        "model": "agnes-2.5-flash",
    },
    "deepseek": {
        "provider": "openai",
        "baseUrl": "https://api.deepseek.com/v1",
        "model": "deepseek-chat",
    },
    "dashscope": {
        "provider": "openai",
        "baseUrl": "https://dashscope.aliyuncs.com/compatible-mode/v1",
        "model": "qwen-plus",
    },
    "openai": {
        "provider": "openai",
        "baseUrl": "https://api.openai.com/v1",
        "model": "gpt-4o-mini",
    },
    "gemini": {
        "provider": "gemini",
        "baseUrl": "https://generativelanguage.googleapis.com/v1beta",
        "model": "gemini-2.5-flash",
    },
    "ollama": {
        "provider": "openai",
        "baseUrl": "http://127.0.0.1:11434/v1",
        "model": "qwen2.5:7b",
    },
}


def detect_env_config() -> dict[str, str] | None:
    """Detect LLM configuration from environment variables."""
    if os.environ.get("LLM_API_KEY") or os.environ.get("LLM_BASE_URL"):
        provider = (os.environ.get("LLM_PROVIDER") or "openai").strip().lower()
        return {
            "provider": provider,
            "apiKey": os.environ.get("LLM_API_KEY", "").strip(),
            "baseUrl": os.environ.get("LLM_BASE_URL", "https://api.openai.com/v1").strip().rstrip("/"),
            "model": os.environ.get("LLM_MODEL", "gpt-4o-mini").strip(),
        }
    if os.environ.get("AGNES_API_KEY"):
        return {
            "provider": "openai",
            "apiKey": os.environ["AGNES_API_KEY"].strip(),
            "baseUrl": os.environ.get("AGNES_BASE_URL", PROVIDER_DEFAULTS["agnes"]["baseUrl"]).strip().rstrip("/"),
            "model": os.environ.get("AGNES_MODEL", PROVIDER_DEFAULTS["agnes"]["model"]).strip(),
        }
    if os.environ.get("DEEPSEEK_API_KEY"):
        return {
            "provider": "openai",
            "apiKey": os.environ["DEEPSEEK_API_KEY"].strip(),
            "baseUrl": os.environ.get("DEEPSEEK_BASE_URL", PROVIDER_DEFAULTS["deepseek"]["baseUrl"]).strip().rstrip("/"),
            "model": os.environ.get("DEEPSEEK_MODEL", PROVIDER_DEFAULTS["deepseek"]["model"]).strip(),
        }
    if os.environ.get("DASHSCOPE_API_KEY"):
        return {
            "provider": "openai",
            "apiKey": os.environ["DASHSCOPE_API_KEY"].strip(),
            "baseUrl": os.environ.get("DASHSCOPE_BASE_URL", PROVIDER_DEFAULTS["dashscope"]["baseUrl"]).strip().rstrip("/"),
            "model": os.environ.get("DASHSCOPE_MODEL", PROVIDER_DEFAULTS["dashscope"]["model"]).strip(),
        }
    if os.environ.get("GEMINI_API_KEY"):
        return {
            "provider": "gemini",
            "apiKey": os.environ["GEMINI_API_KEY"].strip(),
            "baseUrl": os.environ.get("GEMINI_BASE_URL", PROVIDER_DEFAULTS["gemini"]["baseUrl"]).strip().rstrip("/"),
            "model": os.environ.get("GEMINI_MODEL", PROVIDER_DEFAULTS["gemini"]["model"]).strip(),
        }
    if os.environ.get("OPENAI_API_KEY"):
        return {
            "provider": "openai",
            "apiKey": os.environ["OPENAI_API_KEY"].strip(),
            "baseUrl": os.environ.get("OPENAI_BASE_URL", PROVIDER_DEFAULTS["openai"]["baseUrl"]).strip().rstrip("/"),
            "model": os.environ.get("OPENAI_MODEL", PROVIDER_DEFAULTS["openai"]["model"]).strip(),
        }
    return None


def mask_key(key: str) -> str:
    if not key:
        return ""
    if len(key) <= 8:
        return "*" * len(key)
    return f"{key[:4]}****{key[-4:]}"


def load_saved_config() -> dict[str, Any] | None:
    if not CONFIG_FILE.exists():
        return None
    try:
        data = json.loads(CONFIG_FILE.read_text(encoding="utf-8"))
        if not isinstance(data, dict):
            return None
        base_url = str(data.get("baseUrl") or "").strip().rstrip("/")
        model = str(data.get("model") or "").strip()
        api_key = str(data.get("apiKey") or "").strip()
        preset = str(data.get("preset") or "agnes").strip().lower()
        provider = str(data.get("provider") or "openai").strip().lower()
        is_local = preset == "ollama" or base_url.startswith("http://127.0.0.1") or base_url.startswith("http://localhost")
        if base_url and model and (api_key or is_local):
            return {
                "preset": preset,
                "provider": provider,
                "baseUrl": base_url,
                "model": model,
                "apiKey": api_key,
                "verified": bool(data.get("verified")),
            }
    except Exception:
        return None
    return None


def save_server_config(raw: dict[str, Any]) -> dict[str, Any]:
    existing = load_saved_config() or {}
    preset = str(raw.get("preset") or existing.get("preset") or "agnes").strip().lower()
    defaults = PROVIDER_DEFAULTS.get(preset, {})
    provider = str(raw.get("provider") or defaults.get("provider") or existing.get("provider") or "openai").strip().lower()
    base_url = str(raw.get("baseUrl") or defaults.get("baseUrl") or existing.get("baseUrl") or "").strip().rstrip("/")
    model = str(raw.get("model") or defaults.get("model") or existing.get("model") or "").strip()
    incoming_key = str(raw.get("apiKey") or "").strip()
    api_key = incoming_key if incoming_key else str(existing.get("apiKey") or "").strip()
    is_local = preset == "ollama" or base_url.startswith("http://127.0.0.1") or base_url.startswith("http://localhost")

    validate_url(base_url)
    if not model:
        raise ValueError("请填写模型名称。")
    if not api_key and not is_local:
        raise ValueError("请填写 API Key（本地 Ollama 可留空）。")

    saved = {
        "preset": preset,
        "provider": provider,
        "baseUrl": base_url,
        "model": model,
        "apiKey": api_key,
        "verified": bool(raw.get("verified")),
    }
    CONFIG_FILE.write_text(json.dumps(saved, ensure_ascii=False, indent=2), encoding="utf-8")
    try:
        os.chmod(CONFIG_FILE, 0o600)
    except OSError:
        pass
    return saved


def delete_server_config() -> None:
    try:
        if CONFIG_FILE.exists():
            CONFIG_FILE.unlink()
    except OSError:
        pass


def public_config_view() -> dict[str, Any]:
    saved = load_saved_config()
    if saved:
        return {
            "configured": True,
            "source": "server",
            "preset": saved["preset"],
            "provider": saved["provider"],
            "baseUrl": saved["baseUrl"],
            "model": saved["model"],
            "hasKey": bool(saved["apiKey"]),
            "keyMasked": mask_key(saved["apiKey"]),
            "verified": bool(saved.get("verified")),
        }
    env_cfg = detect_env_config()
    if env_cfg:
        return {
            "configured": True,
            "source": "env",
            "preset": "custom",
            "provider": env_cfg["provider"],
            "baseUrl": env_cfg["baseUrl"],
            "model": env_cfg["model"],
            "hasKey": bool(env_cfg["apiKey"]),
            "keyMasked": mask_key(env_cfg["apiKey"]),
            "verified": True,
        }
    return {
        "configured": False,
        "source": "none",
        "preset": "agnes",
        "provider": "openai",
        "baseUrl": PROVIDER_DEFAULTS["agnes"]["baseUrl"],
        "model": PROVIDER_DEFAULTS["agnes"]["model"],
        "hasKey": False,
        "keyMasked": "",
        "verified": False,
    }


def resolve_llm_config(request_config: dict[str, Any] | None) -> dict[str, str] | None:
    """Resolve effective LLM config: explicit request override -> server saved file -> env vars."""
    if isinstance(request_config, dict):
        existing = load_saved_config() or {}
        preset = str(request_config.get("preset") or "").strip().lower()
        defaults = PROVIDER_DEFAULTS.get(preset, {})
        provider = str(request_config.get("provider") or defaults.get("provider") or "openai").strip().lower()
        base_url = str(request_config.get("baseUrl") or defaults.get("baseUrl") or "").strip().rstrip("/")
        model = str(request_config.get("model") or defaults.get("model") or "").strip()
        api_key = str(request_config.get("apiKey") or "").strip() or str(existing.get("apiKey") or "").strip()
        is_local_ollama = preset == "ollama" or base_url.startswith("http://127.0.0.1") or base_url.startswith("http://localhost")
        if base_url and model and (api_key or is_local_ollama):
            return {
                "provider": provider,
                "apiKey": api_key,
                "baseUrl": base_url,
                "model": model,
            }
    saved = load_saved_config()
    if saved:
        return saved
    return detect_env_config()


def validate_url(url: str) -> None:
    parsed = urllib.parse.urlparse(url)
    if parsed.scheme not in ("http", "https") or not parsed.netloc:
        raise ValueError("API 地址格式无效，需要以 http:// 或 https:// 开头。")


def extract_json_object(text: str) -> dict[str, Any]:
    """Parse JSON from model output, tolerating markdown code fences."""
    cleaned = text.strip()
    fence = re.search(r"```(?:json)?\s*(\{.*\})\s*```", cleaned, re.DOTALL | re.IGNORECASE)
    if fence:
        cleaned = fence.group(1).strip()
    else:
        start = cleaned.find("{")
        end = cleaned.rfind("}")
        if start != -1 and end != -1 and end > start:
            cleaned = cleaned[start : end + 1]
    data = json.loads(cleaned)
    if not isinstance(data, dict):
        raise ValueError("模型返回格式不是 JSON 对象。")
    return data


def call_llm_json(config: dict[str, str], system_prompt: str, user_prompt: str, temperature: float = 0.4) -> dict[str, Any]:
    """Call OpenAI-compatible or Gemini API and return parsed JSON object."""
    validate_url(config["baseUrl"])
    provider = config["provider"]
    model = config["model"]
    api_key = config["apiKey"]

    if provider == "gemini":
        endpoint = f"{config['baseUrl']}/models/{urllib.parse.quote(model, safe='')}:generateContent?key={urllib.parse.quote(api_key, safe='')}"
        payload = {
            "systemInstruction": {"parts": [{"text": system_prompt}]},
            "contents": [{"role": "user", "parts": [{"text": user_prompt}]}],
            "generationConfig": {
                "temperature": temperature,
                "responseMimeType": "application/json",
            },
        }
        headers = {"Content-Type": "application/json"}
    else:
        base = config["baseUrl"]
        endpoint = base if base.endswith("/chat/completions") else f"{base}/chat/completions"
        payload = {
            "model": model,
            "temperature": temperature,
            "messages": [
                {"role": "system", "content": system_prompt},
                {"role": "user", "content": user_prompt},
            ],
        }
        headers = {"Content-Type": "application/json"}
        if api_key:
            headers["Authorization"] = f"Bearer {api_key}"

    req = urllib.request.Request(
        endpoint,
        data=json.dumps(payload, ensure_ascii=False).encode("utf-8"),
        headers=headers,
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=LLM_TIMEOUT_SECONDS) as resp:
            raw = resp.read().decode("utf-8", errors="replace")
    except urllib.error.HTTPError as exc:
        detail = exc.read().decode("utf-8", errors="replace")[:300]
        raise RuntimeError(f"模型接口返回错误（HTTP {exc.code}）：{detail}") from exc
    except urllib.error.URLError as exc:
        raise RuntimeError(f"无法连接模型接口：{exc.reason}") from exc
    except TimeoutError as exc:
        raise RuntimeError("模型响应超时，请稍后重试。") from exc

    body = json.loads(raw)
    if provider == "gemini":
        candidates = body.get("candidates") or []
        parts = (((candidates[0] if candidates else {}).get("content") or {}).get("parts")) or []
        content = "".join(str(p.get("text") or "") for p in parts)
    else:
        choices = body.get("choices") or []
        message = (choices[0] if choices else {}).get("message") or {}
        content = str(message.get("content") or "")

    if not content.strip():
        raise RuntimeError("模型返回了空内容。")
    return extract_json_object(content)


def normalize_str_list(value: Any, limit: int = 8) -> list[str]:
    if not isinstance(value, list):
        return []
    result: list[str] = []
    for item in value:
        text = str(item).strip()
        if text:
            result.append(text)
        if len(result) >= limit:
            break
    return result


def normalize_deck(raw: dict[str, Any], topic: str, audience: str, aim: str, model: str) -> dict[str, Any]:
    raw_pages = raw.get("pages")
    if not isinstance(raw_pages, list) or not raw_pages:
        raise ValueError("模型未返回有效的页面列表。")
    pages = []
    for idx, page in enumerate(raw_pages[:5]):
        if not isinstance(page, dict):
            continue
        title = str(page.get("title") or f"第 {idx + 1} 页").strip()[:100]
        conclusion = str(page.get("conclusion") or title).strip()[:160]
        lines = normalize_str_list(page.get("lines"), limit=6)
        cues = normalize_str_list(page.get("cues"), limit=4)
        transition = str(page.get("transition") or "").strip()[:160]
        missing = normalize_str_list(page.get("missing"), limit=4)
        pages.append({
            "title": title,
            "conclusion": conclusion,
            "lines": lines,
            "cues": cues,
            "transition": transition,
            "missing": missing,
        })
    if len(pages) < 3:
        raise ValueError("深化结果少于 3 页，请重试。")
    rationale = str(raw.get("rationale") or "").strip()[:400]
    missing_info = normalize_str_list(raw.get("missingInfo"), limit=6)
    starter = str(raw.get("starter") or f"我先说核心结论：{pages[0]['conclusion']}").strip()[:120]
    return {
        "title": str(raw.get("title") or topic).strip()[:100],
        "audience": audience,
        "aim": aim,
        "source": "ai",
        "model": model,
        "rationale": rationale,
        "missingInfo": missing_info,
        "starter": starter,
        "pages": pages,
    }


def handle_refine(data: dict[str, Any], config: dict[str, str]) -> dict[str, Any]:
    topic = str(data.get("topic") or "").strip()
    points = str(data.get("points") or "").strip()
    audience = str(data.get("audience") or "").strip()
    aim = str(data.get("aim") or "").strip()
    if not topic or not points:
        raise ValueError("请填写汇报主题和粗略要点。")

    system_prompt = (
        "你是一位中文职场汇报教练与 PPT 结构顾问。"
        "用户会给你一个汇报主题和几条粗略要点，你需要将其深化为一份 3–5 页、适合约 2 分钟口头汇报的专业 PPT 结构稿。"
        "核心要求：\n"
        "1. 严格输出合法 JSON 对象，不要输出任何额外解释。\n"
        "2. 共 3 到 5 页（优先 4 页）。每页必须有一个清晰的主结论（不要用空泛的“背景”“要点 1”做标题，除非封面页副标题明确结论）。\n"
        "3. 不要捏造用户没提供的数字、时间或人名！遇到缺少的关键事实或数字，必须在要点中用「待补充：……」明确标出，并汇总到 missingInfo。\n"
        "4. 每页给出 2–4 个简短提词（cues，每条 3–10 字关键词，帮助用户自己组织语言，不要写成逐字稿）和 1 句自然转场提示（transition，末页写收尾请示提示）。\n"
        "5. rationale 用 2–3 句简洁中文说明为什么这样排页序、改了什么。\n"
        "JSON 字段格式：\n"
        "{\n"
        '  "title": "汇报标题",\n'
        '  "rationale": "为什么这样排（2-3句）",\n'
        '  "missingInfo": ["还缺的关键信息 1", "还缺的关键信息 2"],\n'
        '  "starter": "适合开场的第一句话（25字内）",\n'
        '  "pages": [\n'
        "    {\n"
        '      "title": "本页主结论标题",\n'
        '      "conclusion": "本页希望听众记住的一句话结论",\n'
        '      "lines": ["要点1", "要点2（如缺数据写[待补充：xxx]）"],\n'
        '      "cues": ["提词1", "提词2", "提词3"],\n'
        '      "transition": "讲完这页后如何引出下一页",\n'
        '      "missing": ["本页待补充的事实或数字（没有则空数组）"]\n'
        "    }\n"
        "  ]\n"
        "}"
    )
    user_prompt = (
        f"汇报主题：{topic}\n"
        f"听众：{audience or '需要了解进展并做决定的负责人/同事'}\n"
        f"希望听众知道或决定什么：{aim or '待明确'}\n"
        f"粗略要点：\n{points}"
    )
    raw = call_llm_json(config, system_prompt, user_prompt, temperature=0.35)
    deck = normalize_deck(raw, topic, audience, aim, config["model"])
    return {"source": "ai", "model": config["model"], "deck": deck}


def summarize_deck_for_prompt(deck: dict[str, Any]) -> str:
    lines = [f"标题：{deck.get('title', '')}"]
    for i, page in enumerate(deck.get("pages") or [], 1):
        lines.append(f"第 {i} 页：{page.get('title', '')}")
        if page.get("conclusion") and page.get("conclusion") != page.get("title"):
            lines.append(f"  主结论：{page.get('conclusion')}")
        for item in page.get("lines") or []:
            lines.append(f"  - {item}")
    if deck.get("missingInfo"):
        lines.append("待补充信息：" + "；".join(deck["missingInfo"]))
    return "\n".join(lines)


def summarize_context_for_prompt(data: dict[str, Any]) -> str:
    deck = data.get("deck")
    if isinstance(deck, dict) and deck.get("pages"):
        return f"【PPT 材料】\n{summarize_deck_for_prompt(deck)}"
    scene = data.get("scene") or {}
    lines = [f"【30 秒汇报场景】{scene.get('title', '')}"]
    ctx = scene.get("context") or {}
    if ctx.get("who"):
        lines.append(f"汇报人角色：{ctx['who']}")
    if ctx.get("where"):
        lines.append(f"场合：{ctx['where']}")
    if ctx.get("background"):
        lines.append(f"前情背景：{ctx['background']}")
    if ctx.get("focus"):
        lines.append(f"听众最关心：{ctx['focus']}")
    if scene.get("notes"):
        lines.append("手头已知信息：\n" + "\n".join(f"- {n}" for n in scene["notes"]))
    return "\n".join(lines)


def handle_followup(data: dict[str, Any], config: dict[str, str]) -> dict[str, Any]:
    deck = data.get("deck") or {}
    scene = data.get("scene") or {}
    opening = str(data.get("opening") or "").strip()
    history = data.get("history") or []
    round_num = int(data.get("round") or 1)
    audience = str(data.get("audience") or deck.get("audience") or scene.get("listener") or "负责人").strip()
    if not opening:
        raise ValueError("缺少用户的首轮汇报内容。")

    history_text = ""
    for idx, item in enumerate(history, 1):
        history_text += f"\n第 {idx} 轮追问：{item.get('question', '')}\n用户回答：{item.get('answer', '')}\n"

    system_prompt = (
        f"你正在扮演听取工作汇报的「{audience}」。"
        "请根据背景材料以及用户【实际讲过的内容】，提出 1 个真实、尖锐但建设性的工作追问。\n"
        "要求：\n"
        "1. 必须紧扣用户刚说过的话（或漏掉的关键结论/依据/请示/待补充项），不要问空泛套话。\n"
        "2. 如果是第 2 轮追问，请承接第 1 轮问答继续深挖，或切入另一个关键缺口，不要重复已问过的问题。\n"
        "3. 问题简短口语化，像真实会议里的追问，45 字以内。\n"
        '4. 严格输出 JSON：{"question": "你的追问内容", "focus": "追问考察的核心点（6字内）"}'
    )
    user_prompt = (
        f"{summarize_context_for_prompt(data)}\n\n"
        f"【用户首轮汇报原话】\n{opening}\n"
        f"{history_text}\n"
        f"现在请提出第 {round_num} 轮追问。"
    )
    raw = call_llm_json(config, system_prompt, user_prompt, temperature=0.45)
    question = str(raw.get("question") or "").strip()
    if not question:
        raise ValueError("模型未生成有效追问。")
    return {
        "source": "ai",
        "model": config["model"],
        "question": question[:140],
        "focus": str(raw.get("focus") or "追问要点").strip()[:20],
    }


def handle_review(data: dict[str, Any], config: dict[str, str]) -> dict[str, Any]:
    deck = data.get("deck") or {}
    scene = data.get("scene") or {}
    opening = str(data.get("opening") or "").strip()
    history = data.get("history") or []
    audience = str(data.get("audience") or deck.get("audience") or scene.get("listener") or "负责人").strip()
    if not opening:
        raise ValueError("缺少用户的汇报内容。")

    history_text = ""
    for idx, item in enumerate(history, 1):
        history_text += f"\n第 {idx} 轮追问：{item.get('question', '')}\n用户回答：{item.get('answer', '')}\n"

    system_prompt = (
        f"你是一位犀利、务实、懂职场沟通的中文工作汇报教练。听众角色是「{audience}」。"
        "请阅读背景材料、用户的首轮汇报原话和追问回答，给出结构化点评：\n"
        "1. title：一句直指核心改进点的短标题（18字内）。\n"
        "2. quote：逐字摘自用户说过的原话中最能暴露问题的一小句（15-80字），不要改写。\n"
        "3. issues：数组（2-3条），明确指出这次汇报【不好的点 / 具体缺口】，每条简短犀利、结合用户原话或漏掉的关键事实。\n"
        "4. detail：1-2 句总结重说时最应该先改好哪一点。\n"
        "5. example：给出一版【建议的完整口头回复示范】（自然口语、直接能照着说、严格基于材料和用户已有事实、不编造数据，150字内）。\n"
        "6. tips：数组（2-3条），提炼这个场景可直接复用的【汇报沟通技巧】（例如「结论先行+风险兜底」「80/20拆解成本」等，每条 35 字内）。\n"
        '严格输出 JSON：{"title": "...", "quote": "...", "issues": ["...", "..."], "detail": "...", "example": "...", "tips": ["...", "..."]}'
    )
    user_prompt = (
        f"{summarize_context_for_prompt(data)}\n\n"
        f"【用户首轮汇报原话】\n{opening}\n"
        f"{history_text}\n"
        "请给出包含不好的点、建议回复与汇报技巧的结构化点评。"
    )
    raw = call_llm_json(config, system_prompt, user_prompt, temperature=0.35)
    title = str(raw.get("title") or "").strip()
    quote = str(raw.get("quote") or "").strip()
    issues = normalize_str_list(raw.get("issues"), limit=4)
    detail = str(raw.get("detail") or "").strip()
    example = str(raw.get("example") or "").strip()
    tips = normalize_str_list(raw.get("tips"), limit=4)
    if not title or (not detail and not issues):
        raise ValueError("模型未生成完整的复盘点评。")
    return {
        "source": "ai",
        "model": config["model"],
        "title": title[:60],
        "quote": (quote or opening[:60])[:100],
        "issues": issues,
        "detail": (detail or (issues[0] if issues else ""))[:260],
        "example": example[:360],
        "tips": tips,
    }


def handle_polish_transcript(data: dict[str, Any], config: dict[str, str]) -> dict[str, Any]:
    transcript = str(data.get("transcript") or "").strip()
    context_hints = str(data.get("contextHints") or "").strip()[:1800]
    if not transcript:
        raise ValueError("没有可整理的转写文字。")

    system_prompt = (
        "你是中文语音转写（ASR）后处理纠错助手。用户刚用浏览器语音识别录了一段工作汇报口述，识别结果缺少标点且有不少同音/音译错别字。\n"
        "请严格遵守以下规则：\n"
        "1. 补全自然、准确的中文标点符号（逗号、句号、问号、顿号等），合理断句。\n"
        "2. 结合【当前场景参考词与背景】，修正明显的语音同音错别字和英文术语音译错误（如把「拉格/头肯/普朗特/巴德凯斯/佛莱什」还原为 RAG/Token/Prompt/Bad Case/Flash，把明显听错的数字/人名/业务词纠正回来）。\n"
        "3. 【极其重要】严禁改写用户原意、严禁替用户润色扩写、严禁补充用户根本没说过的信息！这是汇报训练工具，必须忠实保留用户原本的表达结构和缺失点。\n"
        '4. 严格输出 JSON：{"text": "纠错并补全标点后的文字"}'
    )
    user_prompt = (
        f"【当前场景参考词与背景】\n{context_hints or '普通中文工作汇报'}\n\n"
        f"【浏览器原始转写文字】\n{transcript}\n\n"
        "请只做错别字纠正与标点补全，输出 JSON。"
    )
    raw = call_llm_json(config, system_prompt, user_prompt, temperature=0.1)
    cleaned = str(raw.get("text") or "").strip()
    if not cleaned:
        raise ValueError("模型未返回纠错结果。")
    return {
        "source": "ai",
        "model": config["model"],
        "text": cleaned[:2400],
        "changed": cleaned != transcript,
    }


def handle_compare(data: dict[str, Any], config: dict[str, str]) -> dict[str, Any]:
    deck = data.get("deck") or {}
    scene = data.get("scene") or {}
    topic_title = deck.get("title") or scene.get("title") or "工作汇报"
    first = str(data.get("first") or "").strip()
    retry = str(data.get("retry") or "").strip()
    review_title = str(data.get("reviewTitle") or "").strip()
    if not first or not retry:
        raise ValueError("缺少前后两次汇报内容。")

    system_prompt = (
        "你是一位中文工作汇报教练。请对比用户的【首次汇报】和【重说版本】，给出简短、真实的进步反馈，"
        "并结合背景材料给出一版【高分标准示范】（自然口语、结论先行、有依据有请示，150字以内，方便用户直接照着再练一遍，不编造材料外的数据）。\n"
        "严格输出 JSON：\n"
        "{\n"
        '  "summary": "2句话以内点评重说版改好了什么，或还差什么",\n'
        '  "checks": [\n'
        '    {"label": "结论清楚", "passed": true},\n'
        '    {"label": "依据具体", "passed": true},\n'
        '    {"label": "请示/下一步明确", "passed": false}\n'
        "  ],\n"
        '  "standardAnswer": "一版可直接开口照读的高分标准汇报示范"\n'
        "}"
    )
    user_prompt = (
        f"{summarize_context_for_prompt(data)}\n\n"
        f"【汇报主题】{topic_title}\n"
        f"【刚才指出的改进点】{review_title}\n"
        f"【首次汇报】\n{first}\n\n"
        f"【这次重说】\n{retry}"
    )
    raw = call_llm_json(config, system_prompt, user_prompt, temperature=0.3)
    summary = str(raw.get("summary") or "").strip()
    standard_answer = str(raw.get("standardAnswer") or "").strip()
    checks = []
    for item in (raw.get("checks") or [])[:4]:
        if isinstance(item, dict) and item.get("label"):
            checks.append({"label": str(item["label"]).strip()[:16], "passed": bool(item.get("passed"))})
    if not summary:
        raise ValueError("模型未生成对比总结。")
    return {
        "source": "ai",
        "model": config["model"],
        "summary": summary[:220],
        "checks": checks,
        "standardAnswer": standard_answer[:360],
    }


class KaikouHandler(http.server.SimpleHTTPRequestHandler):
    def __init__(self, *args: Any, **kwargs: Any) -> None:
        super().__init__(*args, directory=str(DIST_DIR), **kwargs)

    def log_message(self, format: str, *args: Any) -> None:
        sys.stderr.write(f"[开口] {self.address_string()} - {format % args}\n")

    def end_headers(self) -> None:
        if "Cache-Control" not in self._headers_buffer_str():
            self.send_header("Cache-Control", "no-store")
        super().end_headers()

    def _headers_buffer_str(self) -> str:
        return "".join(
            h.decode("latin-1", errors="ignore") if isinstance(h, (bytes, bytearray)) else str(h)
            for h in getattr(self, "_headers_buffer", [])
        )

    def send_json(self, status: int, payload: dict[str, Any]) -> None:
        body = json.dumps(payload, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(body)))
        self.send_header("Cache-Control", "no-store")
        self.end_headers()
        self.wfile.write(body)

    def read_json_body(self) -> dict[str, Any]:
        length = int(self.headers.get("Content-Length") or "0")
        if length <= 0 or length > MAX_BODY_BYTES:
            raise ValueError("请求体为空或超过大小限制。")
        raw = self.rfile.read(length)
        data = json.loads(raw.decode("utf-8"))
        if not isinstance(data, dict):
            raise ValueError("请求体必须是 JSON 对象。")
        return data

    def do_GET(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/health":
            cfg = public_config_view()
            self.send_json(
                200,
                {
                    "ok": True,
                    "server": "kaikou-python",
                    "envConfigured": cfg["source"] == "env",
                    "configured": cfg["configured"],
                    "source": cfg["source"],
                    "provider": cfg["provider"] if cfg["configured"] else None,
                    "model": cfg["model"] if cfg["configured"] else None,
                    "verified": cfg["verified"],
                },
            )
            return
        if parsed.path == "/api/config":
            self.send_json(200, {"ok": True, **public_config_view()})
            return
        super().do_GET()

    def do_DELETE(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if parsed.path == "/api/config":
            delete_server_config()
            self.send_json(200, {"ok": True, **public_config_view()})
            return
        self.send_json(404, {"ok": False, "error": "未知接口。"})

    def do_POST(self) -> None:
        parsed = urllib.parse.urlparse(self.path)
        if not parsed.path.startswith("/api/"):
            self.send_json(404, {"ok": False, "error": "未找到接口。"})
            return

        try:
            data = self.read_json_body()
        except Exception as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})
            return

        if parsed.path == "/api/config":
            try:
                save_server_config(data)
                self.send_json(200, {"ok": True, **public_config_view()})
            except ValueError as exc:
                self.send_json(400, {"ok": False, "error": str(exc)})
            except Exception as exc:
                self.send_json(500, {"ok": False, "error": str(exc)})
            return

        config = resolve_llm_config(data.get("llmConfig"))
        if not config:
            self.send_json(
                503,
                {
                    "ok": False,
                    "code": "NO_MODEL_CONFIG",
                    "error": "尚未配置真实模型（可在右上角「配置模型」填入 API Key 并保存到服务器）。",
                },
            )
            return

        try:
            if parsed.path == "/api/test-connection":
                t0 = time.monotonic()
                res = call_llm_json(
                    config,
                    '你是连接测试助手。严格返回 JSON：{"ok": true}',
                    "请回复 ok",
                    temperature=0.0,
                )
                latency_ms = int((time.monotonic() - t0) * 1000)
                self.send_json(200, {"ok": bool(res.get("ok", True)), "model": config["model"], "latencyMs": latency_ms})
            elif parsed.path == "/api/refine":
                self.send_json(200, {"ok": True, **handle_refine(data, config)})
            elif parsed.path == "/api/followup":
                self.send_json(200, {"ok": True, **handle_followup(data, config)})
            elif parsed.path == "/api/review":
                self.send_json(200, {"ok": True, **handle_review(data, config)})
            elif parsed.path == "/api/compare":
                self.send_json(200, {"ok": True, **handle_compare(data, config)})
            elif parsed.path == "/api/polish-transcript":
                self.send_json(200, {"ok": True, **handle_polish_transcript(data, config)})
            else:
                self.send_json(404, {"ok": False, "error": "未知接口。"})
        except ValueError as exc:
            self.send_json(400, {"ok": False, "error": str(exc)})
        except Exception as exc:
            self.send_json(502, {"ok": False, "error": str(exc)})


class ReusableTCPServer(socketserver.ThreadingMixIn, socketserver.TCPServer):
    allow_reuse_address = True
    daemon_threads = True


def main() -> None:
    parser = argparse.ArgumentParser(description="Run 「开口」 local web server with AI API proxy.")
    parser.add_argument("--host", default="127.0.0.1", help="Bind host (default: 127.0.0.1)")
    parser.add_argument("--port", type=int, default=4317, help="Bind port (default: 4317)")
    args = parser.parse_args()

    env_cfg = detect_env_config()
    mode_desc = f"AI 环境变量已就绪 ({env_cfg['provider']} / {env_cfg['model']})" if env_cfg else "未检测到环境变量 Key（可在页面「模型设置」配置，或使用本地规则模式）"
    with ReusableTCPServer((args.host, args.port), KaikouHandler) as httpd:
        print(f"开口服务已启动：http://{args.host}:{args.port}/  |  PPT 陪练：http://{args.host}:{args.port}/?mode=ppt")
        print(f"模型状态：{mode_desc}")
        try:
            httpd.serve_forever()
        except KeyboardInterrupt:
            print("\n服务已停止。")


if __name__ == "__main__":
    main()
