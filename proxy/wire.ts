// Request and response shaping. The proxy never translates between protocols:
// both open pools serve every model over Messages, Responses, and Chat
// Completions, so a request leaves in the protocol it arrived in.

import { isSubscription, type Protocol, type Target } from './pools';

export type Json = Record<string, unknown>;

export function isObject(value: unknown): value is Json {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function objects(value: unknown): Json[] {
  return Array.isArray(value) ? value.filter(isObject) : [];
}

// ---------------------------------------------------------------------------
// Reasoning ownership
// ---------------------------------------------------------------------------
// Reasoning can only be replayed to the model that wrote it. Claude must not be
// sent another provider's thinking, while DeepSeek, GLM, and Kimi need theirs
// back during a tool loop. The proxy marks open-model thinking by prefixing its
// signature, which the client stores and returns, so no server state is needed.

const TAG = 'arc:';

function tagFor(target: Target): string {
  return `${TAG}${target.pool}:${target.model}|`;
}

/** The field that carries ownership for a thinking block. */
function signatureField(block: Json): 'signature' | 'data' | null {
  if (block.type === 'thinking') return 'signature';
  if (block.type === 'redacted_thinking') return 'data';
  return null;
}

/** Keep only reasoning `target` may read. Returns true when anything changed. */
export function cleanHistory(protocol: Protocol, body: Json, target: Target | 'claude' | 'codex'): boolean {
  const open = typeof target === 'object' && !isSubscription(target.pool) ? tagFor(target) : null;
  let changed = false;

  if (protocol === 'responses' && Array.isArray(body.input)) {
    // Open pools are asked not to return encrypted reasoning, so its presence
    // says an item came from OpenAI.
    const kept = body.input.filter(
      (item) => !isObject(item) || item.type !== 'reasoning' || Boolean(item.encrypted_content) === (open === null),
    );
    changed = kept.length !== body.input.length;
    if (changed) body.input = kept;
  }

  if (protocol === 'messages' && Array.isArray(body.messages)) {
    body.messages = body.messages.filter((message) => {
      if (!isObject(message) || message.role !== 'assistant' || !Array.isArray(message.content)) return true;
      const content = message.content.filter((block) => {
        const field = isObject(block) ? signatureField(block) : null;
        if (!field) return true;
        const value = String((block as Json)[field] ?? '');
        if (open === null) return !value.startsWith(TAG);
        if (!value.startsWith(open)) return false;
        (block as Json)[field] = value.slice(open.length);
        changed = true;
        return true;
      });
      if (content.length !== message.content.length) changed = true;
      message.content = content;
      return content.length > 0;
    });
  }
  return changed;
}

// ---------------------------------------------------------------------------
// Outbound requests
// ---------------------------------------------------------------------------

function setEffort(protocol: Protocol, body: Json, effort: Target['effort']): void {
  if (effort === 'none') {
    delete body.thinking;
    delete body.reasoning;
    delete body.reasoning_effort;
    if (isObject(body.output_config)) delete body.output_config.effort;
    return;
  }
  if (protocol === 'messages') {
    body.output_config = { ...(isObject(body.output_config) ? body.output_config : {}), effort };
  } else if (protocol === 'responses') {
    body.reasoning = { ...(isObject(body.reasoning) ? body.reasoning : {}), effort };
  } else {
    body.reasoning_effort = effort;
  }
}

// Allowlisted because everything else is Anthropic-specific or identifies the
// caller: `metadata` carries the device id and account uuid.
const OPEN_MESSAGE_FIELDS = new Set([
  'model', 'messages', 'system', 'tools', 'tool_choice', 'max_tokens', 'stream',
  'stop_sequences', 'temperature', 'top_p', 'top_k',
]);

function openMessagesBody(body: Json): Json {
  const out: Json = Object.fromEntries(Object.entries(body).filter(([key]) => OPEN_MESSAGE_FIELDS.has(key)));
  out.thinking = { type: 'adaptive' };
  if (isObject(body.output_config) && body.output_config.format) {
    out.output_config = { format: body.output_config.format };
  }
  if (Array.isArray(body.system)) {
    // Anthropic strips this block; other models would read it as instructions.
    out.system = objects(body.system).filter((block) => !String(block.text).startsWith('x-anthropic-billing-header'));
  }
  if (Array.isArray(body.tools)) {
    out.tools = objects(body.tools)
      .filter((tool) => !tool.defer_loading)
      .map(({ name, description, input_schema, cache_control }) => ({
        name, description, input_schema, ...(cache_control ? { cache_control } : {}),
      }));
  }
  // Mid-conversation system messages are Claude-only. Claude Code itself moves
  // them into the user turn when an upstream rejects them; do the same.
  const messages: Json[] = [];
  for (const message of objects(body.messages)) {
    if (message.role !== 'system') {
      messages.push(message);
      continue;
    }
    const text = contentBlocks(message.content);
    if (text.length === 0) continue;
    const previous = messages.at(-1);
    if (previous?.role === 'user') {
      messages[messages.length - 1] = { role: 'user', content: [...contentBlocks(previous.content), ...text] };
    } else {
      messages.push({ role: 'user', content: text });
    }
  }
  out.messages = messages;
  return out;
}

export function contentBlocks(content: unknown): Json[] {
  return typeof content === 'string' ? (content ? [{ type: 'text', text: content }] : []) : objects(content);
}

/** Build the body for one target. `source` is never mutated, so the next target starts clean. */
export function bodyFor(protocol: Protocol, source: Json, target: Target, keepEffort: boolean): Json {
  let body = structuredClone(source);
  cleanHistory(protocol, body, target);
  if (!isSubscription(target.pool)) {
    if (protocol === 'messages') body = openMessagesBody(body);
    if (protocol === 'responses') {
      delete body.client_metadata;
      body.include = [];
    }
    if (target.pool === 'token-pass') {
      // Without this, a standard gateway key silently bills AI Gateway credits
      // once the Token Pass allowance runs out, instead of returning a 429.
      body.providerOptions = { gateway: { only: ['token-pass'] } };
    }
  }
  body.model = target.model;
  if (!keepEffort) setEffort(protocol, body, target.effort);
  return body;
}

/** True when a Messages request uses something only Anthropic can execute. */
export function needsClaude(body: Json): boolean {
  if (objects(body.tools).some((tool) => tool.type != null && tool.type !== 'custom')) return true;
  const portable = new Set(['text', 'image', 'thinking', 'redacted_thinking', 'tool_use', 'tool_result']);
  return objects(body.messages).some((message) =>
    contentBlocks(message.content).some(
      (block) =>
        !portable.has(String(block.type)) ||
        (block.type === 'tool_result' &&
          contentBlocks(block.content).some((part) => part.type !== 'text' && part.type !== 'image')),
    ),
  );
}

/** Images anywhere in the request, including inside tool results. */
export function hasImage(value: unknown): boolean {
  if (Array.isArray(value)) return value.some(hasImage);
  if (!isObject(value)) return false;
  if (value.type === 'image' || value.type === 'image_url' || value.type === 'input_image') return true;
  return hasImage(value.content) || hasImage(value.output);
}

// ---------------------------------------------------------------------------
// Responses from open pools (Messages only)
// ---------------------------------------------------------------------------

/** Tag thinking in a complete JSON message. */
export function tagMessage(message: Json, target: Target): Json {
  for (const block of objects(message.content)) {
    const field = signatureField(block);
    if (field) block[field] = tagFor(target) + String(block[field] ?? '');
  }
  message.model = target.model;
  return message;
}

/** Tag thinking in a Messages event stream, forwarding every frame as it arrives. */
export function tagStream(target: Target): TransformStream<Uint8Array, Uint8Array> {
  const tag = tagFor(target);
  const decoder = new TextDecoder();
  const encoder = new TextEncoder();
  const unsigned = new Set<unknown>();
  let buffer = '';

  const frameFor = (event: Json) => `event: ${String(event.type)}\ndata: ${JSON.stringify(event)}\n\n`;

  function rewrite(frame: string): string {
    const data = frame.split(/\r?\n/).filter((line) => line.startsWith('data:')).map((line) => line.slice(5)).join('\n');
    let event: unknown;
    try {
      event = JSON.parse(data);
    } catch {
      return `${frame}\n\n`;
    }
    if (!isObject(event)) return `${frame}\n\n`;
    if (event.type === 'message_start' && isObject(event.message)) {
      event.message.model = target.model;
      return frameFor(event);
    }
    if (event.type === 'content_block_start' && isObject(event.content_block)) {
      if (event.content_block.type === 'thinking') unsigned.add(event.index);
      if (event.content_block.type === 'redacted_thinking') {
        event.content_block.data = tag + String(event.content_block.data ?? '');
        return frameFor(event);
      }
    }
    if (event.type === 'content_block_delta' && isObject(event.delta) && event.delta.type === 'signature_delta') {
      unsigned.delete(event.index);
      event.delta.signature = tag + String(event.delta.signature ?? '');
      return frameFor(event);
    }
    if (event.type === 'content_block_stop' && unsigned.delete(event.index)) {
      // Unsigned thinking still needs an owner, so give it a signature.
      const signature = { type: 'content_block_delta', index: event.index, delta: { type: 'signature_delta', signature: tag } };
      return frameFor(signature) + frameFor(event);
    }
    return `${frame}\n\n`;
  }

  return new TransformStream({
    transform(chunk, controller) {
      buffer += decoder.decode(chunk, { stream: true });
      const frames = buffer.split(/\r?\n\r?\n/);
      buffer = frames.pop() ?? '';
      const out = frames.map(rewrite).join('');
      if (out) controller.enqueue(encoder.encode(out));
    },
    flush(controller) {
      if (buffer.trim()) controller.enqueue(encoder.encode(rewrite(buffer)));
    },
  });
}
