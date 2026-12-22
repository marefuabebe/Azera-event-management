const config = require('../config/env');
const { AppError } = require('../utils/response');
const logger = require('../utils/logger');
const { performance } = require('perf_hooks');

const API_BASE_URL = 'https://generativelanguage.googleapis.com/v1beta/models';
const DEFAULT_MAX_OUTPUT_TOKENS = 420;
let quotaCooldownUntil = 0;

const thinkingConfigFor = (model) => {
  if (/gemini-2\.5/i.test(model)) return { thinkingBudget: 0 };
  if (/flash-lite/i.test(model)) return { thinkingLevel: 'MINIMAL' };
  return { thinkingLevel: 'LOW' };
};

const extractText = (payload) =>
  (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => (part?.thought ? '' : part?.text || ''))
    .join('')
    .trim();

const mapGeminiError = (response, payload) => {
  if (response.status === 429 || /quota|resource_exhausted/i.test(String(payload?.error?.status || ''))) {
    return new AppError('AZRA Assistant has reached its current free-tier usage limit. Please try again later.', 429, null, 'AI_QUOTA_EXCEEDED');
  }
  if (response.status === 401 || response.status === 403) {
    return new AppError('AZRA Assistant is temporarily unavailable. Please contact support.', 503, null, 'ASSISTANT_UNAVAILABLE');
  }
  if (response.status === 404) {
    return new AppError('AZRA Assistant model is unavailable. Please contact support.', 503, null, 'ASSISTANT_MODEL_UNAVAILABLE');
  }
  return new AppError('AZRA Assistant could not respond. Please try again later.', 503, null, 'ASSISTANT_UNAVAILABLE');
};

const emptyReplyError = (payload) => {
  const candidate = payload?.candidates?.[0];
  if (payload?.promptFeedback?.blockReason) {
    return new AppError('AZRA Assistant could not answer that message. Please rephrase it and try again.', 400, null, 'ASSISTANT_PROMPT_BLOCKED');
  }
  if (candidate?.finishReason === 'MAX_TOKENS') {
    return new AppError('AZRA Assistant could not complete its reply. Try a shorter question.', 503, null, 'ASSISTANT_INCOMPLETE_RESPONSE');
  }
  return new AppError('AZRA Assistant returned no text. Please try again.', 503, null, 'ASSISTANT_EMPTY_RESPONSE');
};

const requireGeminiConfig = (fetchImpl, now) => {
  const apiKey = String(config.ai.geminiApiKey || '').trim();
  const model = String(config.ai.geminiModel || '').trim();
  if (!apiKey || !model) {
    throw new AppError('AZRA Assistant is not configured yet. Please contact support.', 503, null, 'ASSISTANT_UNAVAILABLE');
  }
  if (typeof fetchImpl !== 'function') {
    throw new AppError('AZRA Assistant is temporarily unavailable. Please try again later.', 503, null, 'ASSISTANT_UNAVAILABLE');
  }
  if (quotaCooldownUntil > now()) {
    throw new AppError('AZRA Assistant has reached its current free-tier usage limit. Please try again later.', 429, null, 'AI_QUOTA_EXCEEDED');
  }
  return { apiKey, model };
};

const functionCallsFrom = (payload) =>
  (payload?.candidates?.[0]?.content?.parts || [])
    .filter((part) => part?.functionCall?.name)
    .map((part) => ({
      name: part.functionCall.name,
      args: part.functionCall.args || {},
      ...(part.functionCall.id ? { id: part.functionCall.id } : {}),
      ...(part.thoughtSignature ? { thoughtSignature: part.thoughtSignature } : {})
    }));

const buildBody = ({
  systemInstruction,
  history,
  message,
  model,
  maxOutputTokens,
  tools,
  toolMode,
  functionTurn
}) => {
  const contents = [
    ...history.map((item) => ({
      role: item.role === 'assistant' ? 'model' : 'user',
      parts: [{ text: item.content }]
    })),
    { role: 'user', parts: [{ text: message }] }
  ];
  if (functionTurn?.calls?.length) {
    contents.push({
      role: 'model',
      parts: functionTurn.calls.map((call) => ({
        functionCall: {
          name: call.name,
          args: call.args || {},
          ...(call.id ? { id: call.id } : {})
        },
        ...(call.thoughtSignature ? { thoughtSignature: call.thoughtSignature } : {})
      }))
    });
    contents.push({
      role: 'user',
      parts: functionTurn.responses.map((item, index) => {
        const matchingCall = functionTurn.calls[index];
        return {
          functionResponse: {
            name: item.name,
            ...(matchingCall?.id ? { id: matchingCall.id } : {}),
            response: item.response && typeof item.response === 'object' ? item.response : { ok: false }
          }
        };
      })
    });
  }
  return {
    systemInstruction: { parts: [{ text: systemInstruction }] },
    contents,
    ...(tools?.length
      ? {
          tools: [{ functionDeclarations: tools }],
          toolConfig: { functionCallingConfig: { mode: toolMode || 'AUTO' } }
        }
      : {}),
    generationConfig: {
      temperature: 0.4,
      maxOutputTokens,
      thinkingConfig: thinkingConfigFor(model)
    }
  };
};

const parseJsonSafe = (raw) => {
  try {
    return raw ? JSON.parse(raw) : {};
  } catch {
    return {};
  }
};

const textFromPayload = (payload) =>
  (payload?.candidates?.[0]?.content?.parts || [])
    .map((part) => (part?.thought ? '' : part?.text || ''))
    .join('');

const consumeSseStream = async (body, onDelta) => {
  if (!body || typeof body.getReader !== 'function') {
    throw new AppError('AZRA Assistant is temporarily unavailable. Please try again later.', 503, null, 'ASSISTANT_UNAVAILABLE');
  }

  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let answer = '';
  let lastPayload = {};
  const functionCalls = [];

  const consumeFrames = (flush) => {
    if (flush) buffer += decoder.decode();
    const frames = buffer.split(/\r?\n\r?\n/);
    buffer = flush ? '' : (frames.pop() || '');
    for (const frame of frames) {
      const data = frame
        .split(/\r?\n/)
        .filter((line) => line.startsWith('data:'))
        .map((line) => line.slice(5).trim())
        .join('');
      if (!data || data === '[DONE]') continue;
      const payload = parseJsonSafe(data);
      lastPayload = payload;
      functionCalls.push(...functionCallsFrom(payload));
      const text = textFromPayload(payload);
      if (!text) continue;
      answer += text;
      if (typeof onDelta === 'function') onDelta(text);
    }
  };

  while (true) {
    const { done, value } = await reader.read();
    if (done) {
      consumeFrames(true);
      break;
    }
    if (value) buffer += decoder.decode(value, { stream: true });
    consumeFrames(false);
  }

  return { answer: answer.trim(), lastPayload, functionCalls };
};

const generateContent = async ({
  systemInstruction,
  history = [],
  message,
  onDelta = null,
  maxOutputTokens = DEFAULT_MAX_OUTPUT_TOKENS,
  tools = null,
  toolMode = 'AUTO',
  functionTurn = null,
  requestId = null,
  signal = null,
  fetchImpl = global.fetch,
  now = Date.now
}) => {
  const { apiKey, model } = requireGeminiConfig(fetchImpl, now);
  const startedAt = performance.now();
  const controller = new AbortController();
  const timeout = setTimeout(() => controller.abort(), config.ai.timeoutMs);
  const abortFromCaller = () => controller.abort(signal.reason);
  if (signal?.aborted) abortFromCaller();
  else signal?.addEventListener('abort', abortFromCaller, { once: true });
  const stream = typeof onDelta === 'function';
  const endpoint = stream
    ? `${API_BASE_URL}/${encodeURIComponent(model)}:streamGenerateContent?alt=sse`
    : `${API_BASE_URL}/${encodeURIComponent(model)}:generateContent`;
  let requestPreparationMs = null;
  let fetchToHeadersMs = null;
  let timeToFirstTokenMs = null;
  let responseStatus = null;
  let errorCode = null;

  try {
    const requestBody = JSON.stringify(buildBody({
      systemInstruction,
      history,
      message,
      model,
      maxOutputTokens,
      tools,
      toolMode,
      functionTurn
    }));
    requestPreparationMs = Math.round(performance.now() - startedAt);
    const fetchStartedAt = performance.now();
    const response = await fetchImpl(endpoint, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        'x-goog-api-key': apiKey
      },
      body: requestBody,
      signal: controller.signal
    });
    responseStatus = response.status;
    fetchToHeadersMs = Math.round(performance.now() - fetchStartedAt);

    if (stream) {
      if (!response.ok) {
        const payload = parseJsonSafe(await response.text());
        if (response.status === 429 || /quota|resource_exhausted/i.test(String(payload?.error?.status || ''))) {
          quotaCooldownUntil = now() + config.ai.quotaCooldownMs;
        }
        throw mapGeminiError(response, payload);
      }
      const { answer, lastPayload, functionCalls } = await consumeSseStream(response.body, (text) => {
        if (timeToFirstTokenMs === null) {
          timeToFirstTokenMs = Math.round(performance.now() - startedAt);
        }
        onDelta(text);
      });
      if (!answer && !functionCalls.length) throw emptyReplyError(lastPayload);
      return functionCalls.length ? { text: answer, functionCalls } : answer;
    }

    const raw = await response.text();
    const payload = parseJsonSafe(raw);
    if (!response.ok) {
      if (response.status === 429 || /quota|resource_exhausted/i.test(String(payload?.error?.status || ''))) {
        quotaCooldownUntil = now() + config.ai.quotaCooldownMs;
      }
      throw mapGeminiError(response, payload);
    }
    const answer = extractText(payload);
    const functionCalls = functionCallsFrom(payload);
    if (!answer && !functionCalls.length) throw emptyReplyError(payload);
    return functionCalls.length ? { text: answer, functionCalls } : answer;
  } catch (error) {
    if (signal?.aborted) throw error;
    if (error instanceof AppError) {
      errorCode = error.code || 'ASSISTANT_UNAVAILABLE';
      throw error;
    }
    if (error?.name === 'AbortError') {
      errorCode = 'ASSISTANT_TIMEOUT';
      throw new AppError('AZRA Assistant took too long to respond. Please try again.', 503, null, 'ASSISTANT_TIMEOUT');
    }
    errorCode = 'ASSISTANT_UNAVAILABLE';
    throw new AppError('AZRA Assistant is temporarily unavailable. Please try again later.', 503, null, 'ASSISTANT_UNAVAILABLE');
  } finally {
    clearTimeout(timeout);
    signal?.removeEventListener('abort', abortFromCaller);
    logger.info('Assistant Gemini request timing.', {
      requestId,
      requestPreparationMs,
      fetchToHeadersMs,
      timeToFirstTokenMs,
      totalMs: Math.round(performance.now() - startedAt),
      streamed: stream,
      responseStatus,
      errorCode: signal?.aborted ? 'CLIENT_DISCONNECTED' : errorCode
    });
  }
};

const resetQuotaCooldown = () => {
  quotaCooldownUntil = 0;
};

module.exports = { generateContent, resetQuotaCooldown, DEFAULT_MAX_OUTPUT_TOKENS };
