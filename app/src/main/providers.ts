import { app, safeStorage } from 'electron';
import * as fs from 'node:fs';
import * as path from 'node:path';

export type CloudProvider = 'local' | 'openrouter' | 'nvidia';
export interface ProviderConfig { provider: CloudProvider; model: string }
interface StoredConfig extends ProviderConfig { openrouterKey?: string; nvidiaKey?: string }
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
      provider: raw.provider === 'openrouter' || raw.provider === 'nvidia' ? raw.provider : 'local',
      model: typeof raw.model === 'string' ? raw.model.slice(0, 200) : '',
      openrouterKey: decrypt(raw.openrouterKey),
      nvidiaKey: decrypt(raw.nvidiaKey),
    };
  } catch { return { ...defaults }; }
}
function write(v: StoredConfig): void {
  if (!safeStorage.isEncryptionAvailable()) throw new Error('Secure credential storage is unavailable on this device.');
  const encrypt = (s?: string) => s ? safeStorage.encryptString(s).toString('base64') : '';
  fs.mkdirSync(path.dirname(file()), { recursive: true });
  fs.writeFileSync(file(), JSON.stringify({
    provider: v.provider, model: v.model,
    openrouterKey: encrypt(v.openrouterKey), nvidiaKey: encrypt(v.nvidiaKey),
  }, null, 2), { mode: 0o600 });
}
export function providerSettings(): ProviderConfig & { openrouterConfigured: boolean; nvidiaConfigured: boolean } {
  const v = read();
  return { provider: v.provider, model: v.model, openrouterConfigured: !!v.openrouterKey, nvidiaConfigured: !!v.nvidiaKey };
}
export function saveProviderSettings(input: unknown): ReturnType<typeof providerSettings> {
  if (!input || typeof input !== 'object') throw new Error('Invalid provider settings.');
  const x = input as Record<string, unknown>, v = read();
  if (x.provider === 'local' || x.provider === 'openrouter' || x.provider === 'nvidia') v.provider = x.provider;
  if (typeof x.model === 'string') v.model = x.model.trim().slice(0, 200);
  for (const p of ['openrouterKey', 'nvidiaKey'] as const) {
    if (typeof x[p] === 'string' && x[p].trim()) {
      if (x[p].length > 512) throw new Error('API key is too long.');
      v[p] = x[p].trim();
    }
  }
  write(v);
  return providerSettings();
}
const endpoint = (p: Exclude<CloudProvider, 'local'>) => p === 'openrouter' ? 'https://openrouter.ai/api/v1' : 'https://integrate.api.nvidia.com/v1';
function apiKey(p: Exclude<CloudProvider, 'local'>): string {
  const key = read()[p === 'openrouter' ? 'openrouterKey' : 'nvidiaKey'];
  if (!key) throw new Error(`Add your ${p === 'openrouter' ? 'OpenRouter' : 'NVIDIA'} API key in provider settings first.`);
  return key;
}
export async function listProviderModels(p: unknown): Promise<Array<{ id: string; name: string }>> {
  if (p !== 'openrouter' && p !== 'nvidia') throw new Error('Choose OpenRouter or NVIDIA.');
  const response = await fetch(`${endpoint(p)}/models`, { headers: { Authorization: `Bearer ${apiKey(p)}` }, signal: AbortSignal.timeout(20000) });
  if (!response.ok) throw new Error(`Model listing failed (${response.status}). Check the API key and provider access.`);
  const body = await response.json() as { data?: Array<{ id?: string; name?: string }> };
  return (body.data ?? []).filter((m) => typeof m.id === 'string').slice(0, 500).map((m) => ({ id: m.id!, name: m.name || m.id! }));
}
export async function testProvider(p: unknown): Promise<{ ok: true; models: number }> {
  const models = await listProviderModels(p);
  return { ok: true, models: models.length };
}
export async function cloudChat(input: unknown): Promise<{ content: string; model: string }> {
  const v = read();
  if (v.provider === 'local') throw new Error('The local engine is selected.');
  if (!v.model) throw new Error('Select a cloud model first.');
  if (!input || typeof input !== 'object') throw new Error('Invalid chat request.');
  const messages = (input as { messages?: unknown }).messages;
  if (!Array.isArray(messages) || messages.length > 200) throw new Error('Invalid message history.');
  const response = await fetch(`${endpoint(v.provider)}/chat/completions`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${apiKey(v.provider)}`, 'Content-Type': 'application/json',
      ...(v.provider === 'openrouter' ? { 'HTTP-Referer': 'https://github.com/Idontlikeurmom/ZTLLocal', 'X-Title': 'ZTLLocal' } : {}) },
    body: JSON.stringify({ model: v.model, messages, stream: false }),
    signal: AbortSignal.timeout(120000),
  });
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 1200);
    throw new Error(`${v.provider} request failed (${response.status}): ${detail}`);
  }
  const body = await response.json() as { choices?: Array<{ message?: { content?: unknown } }>; model?: string };
  const content = body.choices?.[0]?.message?.content;
  if (typeof content !== 'string') throw new Error('The selected model returned no text response.');
  return { content, model: body.model || v.model };
}
