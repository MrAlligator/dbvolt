import {
  AI_PROVIDER_DEFAULTS,
  extractSqlFromAiResponse,
  type AiAskRequest,
  type AiAskResponse,
  type AiSettingsConfig,
} from '../../shared/ai-assistant';

export async function callAiAssistant(args: {
  config: AiSettingsConfig;
  apiKey?: string;
  req: AiAskRequest;
}): Promise<AiAskResponse> {
  const { config, apiKey, req } = args;
  const providerMeta = AI_PROVIDER_DEFAULTS[config.provider];
  const baseUrl = (config.baseUrl || providerMeta.defaultBaseUrl).replace(/\/+$/, '');
  const model = config.model || providerMeta.defaultModel;

  if (providerMeta.requiresKey && !apiKey?.trim()) {
    throw new Error(
      `API key for ${providerMeta.label} is not configured. Open Settings -> AI Assistant to add one.`
    );
  }

  const sysParts: string[] = [
    `You are an expert SQL and database assistant inside DBVolt.`,
    `Target SQL dialect: ${(req.dialect ?? 'mssql').toUpperCase()}.`,
    `Return clear, accurate SQL wrapped in a \`\`\`sql code block when proposing queries, plus concise explanation.`,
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
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        systemInstruction: { parts: [{ text: systemPrompt }] },
        contents: req.messages.map((m) => ({
          role: m.role === 'assistant' ? 'model' : 'user',
          parts: [{ text: m.content }],
        })),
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
      },
      body: JSON.stringify({
        model,
        max_tokens: 2048,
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
  const headers: Record<string, string> = { 'Content-Type': 'application/json' };
  if (apiKey?.trim()) {
    headers['Authorization'] = `Bearer ${apiKey.trim()}`;
  }
  const res = await fetch(`${baseUrl}/chat/completions`, {
    method: 'POST',
    headers,
    body: JSON.stringify({
      model,
      messages: [
        { role: 'system', content: systemPrompt },
        ...req.messages.map((m) => ({ role: m.role, content: m.content })),
      ],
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
