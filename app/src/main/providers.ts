import { app, safeStorage } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

export type CloudProvider = 'local' | 'openrouter' | 'nvidia' | 'custom';
export interface ProviderConfig { provider: CloudProvider; model: string }
interface StoredConfig extends ProviderConfig {
  openrouterKey?: string; nvidiaKey?: string; customKey?: string;
  customName?: string; customBaseUrl?: string;
}
const defaults: ProviderConfig = { provider: 'local', model: '' };
const file = () => path.join(app.getPath('userData'), 'providers.json');
function read(): StoredConfig {
  try {
    const raw = JSON.parse(fs.readFileSync(file(), 'utf8')) as Record<string, unknown>;
    const decrypt = (v: unknown): string => {
      if (typeof v !== 'string' || !v) return '';
      try { return safeStorage.isEncryptionAvailable() ? safeStorage.decryptString(Buffer.from(v, 'base64')) : ''; } catch { return ''; }
    };
    return {
      provider: raw.provider === 'openrouter' || raw.provider === 'nvidia' || raw.provider === 'custom' ? raw.provider : 'local',
      model: typeof raw.model === 'string' ? raw.model.slice(0, 200) : '',
      openrouterKey: decrypt(raw.openrouterKey), nvidiaKey: decrypt(raw.nvidiaKey), customKey: decrypt(raw.customKey),
      customName: typeof raw.customName === 'string' ? raw.customName.slice(0, 80) : '',
      customBaseUrl: typeof raw.customBaseUrl === 'string' ? raw.customBaseUrl.slice(0, 500) : '',
    };
  } catch { return { ...defaults }; }
}
function write(v: StoredConfig): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this device.');
  const encrypt = (s?: string) => s ? safeStorage.encryptString(s).toString('base64') : '';
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({
    provider: v.provider, model: v.model, openrouterKey: encrypt(v.openrouterKey), nvidiaKey: encrypt(v.nvidiaKey),
    customKey: encrypt(v.customKey), customName: v.customName ?? '', customBaseUrl: v.customBaseUrl ?? '',
  }, null, 2), { mode: 0o600 });
}
export function providerSettings(): ProviderConfig & { openrouterConfigured: boolean; nvidiaConfigured: boolean; customConfigured: boolean; customName: string; customBaseUrl: string } {
  const v = read();
  return { provider: v.provider, model: v.model, openrouterConfigured: !!v.openrouterKey, nvidiaConfigured: !!v.nvidiaKey,
    customConfigured: !!v.customKey, customName: v.customName ?? '', customBaseUrl: v.customBaseUrl ?? '' };
}
function validBaseUrl(value: unknown): string {
  if (typeof value !== 'string' || !value.trim() || value.length > 500) throw new Error('Enter a valid API base URL.');
  const raw = value.trim().replace(/\/+$/, '');
  let u: URL;
  try { u = new URL(raw); } catch { throw new Error('The API base URL is not a valid URL.'); }
  const local = ['localhost', '127.0.0.1', '::1', '[::1]'].includes(u.hostname);
  if (u.protocol !== 'https:' && !(u.protocol === 'http:' && local)) throw new Error('Use HTTPS, or HTTP only for localhost / 127.0.0.1 / ::1 (Ollama and LM Studio).');
  if (u.username || u.password) throw new Error('Do not put credentials in the API URL; use the API key field.');
  return raw;
}
export function saveProviderSettings(input: unknown): ReturnType<typeof providerSettings> {
  if (!input || typeof input !== 'object') throw new Error('Invalid provider settings.');
  const x = input as Record<string, unknown>, v = read();
  if (x.provider === 'local' || x.provider === 'openrouter' || x.provider === 'nvidia' || x.provider === 'custom') v.provider = x.provider;
  if (typeof x.model === 'string') v.model = x.model.trim().slice(0, 200);
  if (typeof x.customName === 'string') v.customName = x.customName.trim().slice(0, 80);
  if (typeof x.customBaseUrl === 'string') v.customBaseUrl = validBaseUrl(x.customBaseUrl);
  for (const p of ['openrouterKey', 'nvidiaKey', 'customKey'] as const) {
    if (typeof x[p] === 'string' && x[p].trim()) {
      if (x[p].length > 512) throw new Error('API key is too long.');
      v[p] = x[p].trim();
    }
  }
  write(v);
  return providerSettings();
}
const endpoint = (p: Exclude<CloudProvider, 'local'>, v = read()) =>
  p === 'openrouter' ? 'https://openrouter.ai/api/v1' : p === 'nvidia' ? 'https://integrate.api.nvidia.com/v1' : validBaseUrl(v.customBaseUrl);
function apiKey(p: Exclude<CloudProvider, 'local'>): string {
  const v = read(), key = v[p === 'openrouter' ? 'openrouterKey' : p === 'nvidia' ? 'nvidiaKey' : 'customKey'];
  if (!key && p !== 'custom') throw new Error(`Add your ${p === 'openrouter' ? 'OpenRouter' : 'NVIDIA'} API key in provider settings first.`);
  return key ?? '';
}
export interface ProviderModel { id: string; name: string; context_length: number | null; max_completion_tokens: number | null; tools: boolean | null; vision: boolean | null }
export async function listProviderModels(p: unknown): Promise<ProviderModel[]> {
  if (p !== 'openrouter' && p !== 'nvidia' && p !== 'custom') throw new Error('Choose a cloud provider first.');
  const v = read(), key = apiKey(p), response = await fetch(`${endpoint(p, v)}/models`, { headers: key ? { Authorization: `Bearer ${key}` } : {}, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Model listing failed (${response.status}). You can enter the model ID manually if this API does not expose /models.`);
  const body = await response.json() as { data?: Array<{ id?: string; name?: string; context_length?: number; context_window?: number; max_model_len?: number; top_provider?: { context_length?: number; max_completion_tokens?: number }; supported_parameters?: string[]; architecture?: { input_modalities?: string[] } }> };
  return (body.data ?? []).filter((m) => typeof m.id === 'string').slice(0, 2000).map((m) => ({
    id: m.id!, name: m.name || m.id!,
    context_length: [m.context_length, m.context_window, m.max_model_len, m.top_provider?.context_length].find((n) => typeof n === 'number' && n > 0) ?? null,
    max_completion_tokens: typeof m.top_provider?.max_completion_tokens === 'number' ? m.top_provider.max_completion_tokens : null,
    tools: Array.isArray(m.supported_parameters) ? m.supported_parameters.includes('tools') : null,
    vision: Array.isArray(m.architecture?.input_modalities) ? m.architecture!.input_modalities!.some((x) => /image|video/i.test(x)) : /vision|vl|multimodal/i.test(m.id!),
  }));
}
export async function testProvider(p: unknown): Promise<{ ok: true; models: number }> {
  try {
    const models = await listProviderModels(p);
    return { ok: true, models: models.length };
  } catch (error) {
    if (p !== 'custom' || !read().model) throw error;
    const v = read(), key = apiKey('custom');
    const response = await fetch(`${endpoint('custom', v)}/chat/completions`, { method: 'POST', headers: { 'Content-Type': 'application/json', ...(key ? { Authorization: `Bearer ${key}` } : {}) }, body: JSON.stringify({ model: v.model, messages: [{ role: 'user', content: 'Reply with OK.' }], max_tokens: 4, stream: false }), signal: AbortSignal.timeout(30000) });
    if (!response.ok) throw new Error(`Custom endpoint test failed (${response.status}): ${(await response.text()).slice(0, 800)}`);
    return { ok: true, models: 0 };
  }
}
export interface CloudToolCall { id: string; type: 'function'; function: { name: string; arguments: string } }
export async function cloudChat(input: unknown): Promise<{ content: string; model: string; tool_calls?: CloudToolCall[]; finish_reason?: string; prompt_tokens?: number; completion_tokens?: number }> {
  const v = read();
  if (v.provider === 'local') throw new Error('The local engine is selected.');
  if (!input || typeof input !== 'object') throw new Error('Invalid chat request.');
  const request = input as { model?: unknown; messages?: unknown; tools?: unknown; tool_choice?: unknown; parallel_tool_calls?: unknown };
  const requestedModel = request.model;
  const model = typeof requestedModel === 'string' && requestedModel.trim() ? requestedModel.trim().slice(0, 200) : v.model;
  if (!model) throw new Error('Enter or select a model ID first.');
  const messages = request.messages;
  if (!Array.isArray(messages) || messages.length > 200) throw new Error('Invalid message history.');
  if (request.tools !== undefined && (!Array.isArray(request.tools) || request.tools.length > 64)) throw new Error('Invalid tool definitions.');
  const payload: Record<string, unknown> = { model, messages, stream: false };
  if (Array.isArray(request.tools) && request.tools.length) {
    payload.tools = request.tools;
    payload.tool_choice = request.tool_choice ?? 'auto';
    payload.parallel_tool_calls = request.parallel_tool_calls ?? false;
  }
  const response = await fetch(`${endpoint(v.provider, v)}/chat/completions`, {
    method: 'POST',
    headers: { ...(apiKey(v.provider) ? { Authorization: `Bearer ${apiKey(v.provider)}` } : {}), 'Content-Type': 'application/json',
      ...(v.provider === 'openrouter' ? { 'HTTP-Referer': 'https://github.com/Idontlikeurmom/ZTLLocal', 'X-Title': 'ZTLLocal' } : {}) },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error(`${v.provider} request failed (${response.status}): ${detail}`);
  }
  const body = await response.json() as { choices?: Array<{ finish_reason?: string; message?: { content?: unknown; tool_calls?: CloudToolCall[] } }>; model?: string; usage?: { prompt_tokens?: number; completion_tokens?: number } };
  const message = body.choices?.[0]?.message;
  const content = typeof message?.content === 'string' ? message.content : '';
  const toolCalls = Array.isArray(message?.tool_calls) ? message.tool_calls.filter((c) => typeof c?.id === 'string' && c.type === 'function' && typeof c.function?.name === 'string' && typeof c.function?.arguments === 'string').slice(0, 16) : [];
  if (!content && !toolCalls.length) throw new Error('The selected model returned neither text nor tool calls.');
  return { content, tool_calls: toolCalls, finish_reason: body.choices?.[0]?.finish_reason, model: body.model || model, prompt_tokens: body.usage?.prompt_tokens, completion_tokens: body.usage?.completion_tokens };
}
