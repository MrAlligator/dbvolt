import {
  AI_PROVIDER_DEFAULTS,
  buildAiSkillInstruction,
  extractSqlFromAiResponse,
  normalizeAiBaseUrl,
  type AiAskRequest,
  type AiAskResponse,
  type AiModelOption,
  type AiSettingsConfig,
} from '../../shared/ai-assistant';

export async function callAiAssistant(args: {
  config: AiSettingsConfig;
  apiKey?: string;
  req: AiAskRequest;
}): Promise<AiAskResponse> {
  const { config, apiKey, req } = args;
  const providerMeta = AI_PROVIDER_DEFAULTS[config.provider];
  const baseUrl = normalizeAiBaseUrl(config.provider, config.baseUrl);
  const model = (config.model || providerMeta.defaultModel).trim();
  const extraHeaders: Record<string, string> = {};
  for (const h of config.customHeaders ?? []) {
    if (h.key?.trim()) {
      extraHeaders[h.key.trim()] = h.value ?? '';
    }
  }
  const maxTokens =
    config.maxOutputTokens && config.maxOutputTokens >= 256
      ? Math.min(1_000_000, Math.round(config.maxOutputTokens))
      : undefined;

  if (providerMeta.requiresKey && !apiKey?.trim()) {
    throw new Error(
      `API key for ${providerMeta.label} is not configured. Open Settings -> AI Assistant to add one.`
    );
  }

  const sysParts: string[] = [
    `You are an expert SQL and database assistant inside DBVolt.`,
    `Target SQL dialect: ${(req.dialect ?? 'mssql').toUpperCase()}.`,
    buildAiSkillInstruction(req.skill),
  ];

  if (config.includeSchemaContext && req.schemaContext?.trim()) {
    sysParts.push(`Schema metadata (columns & keys only, no row data):\n${req.schemaContext.trim()}`);
  }
  if (req.currentSql?.trim()) {
    sysParts.push(`Current SQL in editor:\n\`\`\`sql\n${req.currentSql.trim()}\n\`\`\``);
  }
  if (req.errorMessage?.trim()) {
    sysParts.push(`Reported database error:\n${req.errorMessage.trim()}`);
  }

  const systemPrompt = sysParts.join('\n\n');

  if (config.provider === 'gemini') {
    const url = `${baseUrl}/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(apiKey ?? '')}`;
    const res = await fetch(url, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', ...extraHeaders },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: req.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
        ...(maxTokens ? { generationConfig: { maxOutputTokens: maxTokens } } : {}),
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini API error (${res.status}): ${errText.slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      candidates?: Array<{ content?: { parts?: Array<{ text?: string }> } }>;
    };
    const reply =
      json.candidates?.[0]?.content?.parts?.map((p) => p.text ?? '').join('') || '';
    return { reply, extractedSql: extractSqlFromAiResponse(reply), model };
  }

  if (config.provider === 'anthropic') {
    const res = await fetch(`${baseUrl}/messages`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-api-key': apiKey ?? '',
        'anthropic-version': '2023-06-01',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(45_000),
      body: JSON.stringify({
        model,
        max_tokens: maxTokens ?? 2048,
        system: systemPrompt,
        messages: req.messages.map((m) => ({ role: m.role, content: m.content })),
      }),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic API error (${res.status}): ${errText.slice(0, 300)}`);
    }
    const json = (await res.json()) as {
      content?: Array<{ type?: string; text?: string }>;
    };
    const reply =
      json.content?.filter((c) => c.type === 'text').map((c) => c.text ?? '').join('') || '';
    return { reply, extractedSql: extractSqlFromAiResponse(reply), model };
  }

  // OpenAI & Ollama (OpenAI-compatible /v1/chat/completions)
  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    ...extraHeaders,
  };
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }
  const chatUrl = /\/chat\/completions$/i.test(baseUrl)
    ? baseUrl
    : `${baseUrl}/chat/completions`;
  const res = await fetch(chatUrl, {
    method: 'POST',
    headers,
    signal: AbortSignal.timeout(45_000),
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...req.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
      ...(maxTokens ? { max_tokens: maxTokens } : {}),
      temperature: 0.2,
    }),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`AI API error (${res.status}): ${errText.slice(0, 300)}`);
  }
  const json = (await res.json()) as {
    choices?: Array<{ message?: { content?: string } }>;
  };
  const reply = json.choices?.[0]?.message?.content ?? '';
  return { reply, extractedSql: extractSqlFromAiResponse(reply), model };
}

export async function listAvailableAiModels(args: {
  config: AiSettingsConfig;
  apiKey?: string;
}): Promise<AiModelOption[]> {
  const { config, apiKey } = args;
  const providerMeta = AI_PROVIDER_DEFAULTS[config.provider];
  const baseUrl = normalizeAiBaseUrl(config.provider, config.baseUrl);
  const extraHeaders: Record<string, string> = {};
  for (const h of config.customHeaders ?? []) {
    if (h.key?.trim()) {
      extraHeaders[h.key.trim()] = h.value ?? '';
    }
  }

  if (providerMeta.requiresKey && !apiKey?.trim()) {
    throw new Error(`API key for ${providerMeta.label} is required to list models.`);
  }

  if (config.provider === 'gemini') {
    const url = `${baseUrl}/models?key=${encodeURIComponent(apiKey ?? '')}`;
    const res = await fetch(url, {
      method: 'GET',
      headers: { ...extraHeaders },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Gemini models error (${res.status}): ${errText.slice(0, 260)}`);
    }
    const json = (await res.json()) as {
      models?: Array<{
        name?: string;
        displayName?: string;
        supportedGenerationMethods?: string[];
      }>;
    };
    return (json.models ?? [])
      .filter(
        (m) =>
          m.name &&
          (!m.supportedGenerationMethods ||
            m.supportedGenerationMethods.includes('generateContent'))
      )
      .map((m) => {
        const id = (m.name ?? '').replace(/^models\//, '');
        return { id, label: m.displayName ? `${m.displayName} (${id})` : id };
      });
  }

  if (config.provider === 'anthropic') {
    const res = await fetch(`${baseUrl}/models`, {
      method: 'GET',
      headers: {
        'x-api-key': apiKey ?? '',
        'anthropic-version': '2023-06-01',
        ...extraHeaders,
      },
      signal: AbortSignal.timeout(15_000),
    });
    if (!res.ok) {
      const errText = await res.text().catch(() => res.statusText);
      throw new Error(`Anthropic models error (${res.status}): ${errText.slice(0, 260)}`);
    }
    const json = (await res.json()) as {
      data?: Array<{ id?: string; display_name?: string }>;
    };
    return (json.data ?? [])
      .filter((m) => Boolean(m.id))
      .map((m) => ({
        id: m.id!,
        label: m.display_name ? `${m.display_name} (${m.id})` : m.id!,
      }));
  }

  // OpenAI / Compatible / Ollama (/v1/models)
  const headers: Record<string, string> = { ...extraHeaders };
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }
  const modelsUrl = `${baseUrl.replace(/\/chat\/completions$/i, '')}/models`;
  const res = await fetch(modelsUrl, {
    method: 'GET',
    headers,
    signal: AbortSignal.timeout(15_000),
  });
  if (!res.ok) {
    const errText = await res.text().catch(() => res.statusText);
    throw new Error(`AI models error (${res.status}): ${errText.slice(0, 260)}`);
  }
  const json = (await res.json()) as { data?: Array<{ id?: string }> };
  return (json.data ?? [])
    .filter((m) => Boolean(m.id))
    .map((m) => ({ id: m.id!, label: m.id! }))
    .sort((a, b) => a.id.localeCompare(b.id));
}
