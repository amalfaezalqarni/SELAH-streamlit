import { TransientError, UserFacingError } from "./errors";
import { logger } from "./logger";

/** Qwen3 behind an OpenAI-compatible server. See asr-server/README.md. */
function baseUrl() {
  const url = process.env.QWEN_URL;
  if (!url) {
    throw new UserFacingError(
      "Emotion analysis is not set up: QWEN_URL is missing.",
      503,
    );
  }
  return url.replace(/\/+$/, "");
}

// The longest silence allowed. Replies are streamed, so a slow computer may take
// longer than this in total. Below Node's own 300 s limit.
const TIMEOUT_MS = 280_000;

async function request(
  pathname: string,
  init: RequestInit = {},
): Promise<Response> {
  const headers: Record<string, string> = {
    "content-type": "application/json",
  };
  if (process.env.QWEN_API_KEY) {
    headers.authorization = `Bearer ${process.env.QWEN_API_KEY}`;
  }
  let response: Response;
  try {
    response = await fetch(`${baseUrl()}${pathname}`, {
      signal: AbortSignal.timeout(TIMEOUT_MS),
      ...init,
      headers,
    });
  } catch (err) {
    if (err instanceof UserFacingError) throw err;
    throw new TransientError("The Qwen3 server could not be reached.", {
      cause: err,
    });
  }
  if (response.ok) return response;
  const body = (await response.text()).slice(0, 500);
  logger.warn({ status: response.status, body }, "Qwen3 request failed");
  if (response.status >= 500 || response.status === 429) {
    throw new TransientError(
      `The Qwen3 server is busy or failing (${response.status}).`,
    );
  }
  throw new UserFacingError(
    `The Qwen3 server refused the request (${response.status}).`,
  );
}

/** The model the server really runs, so reports never name another one. */
export async function modelName(): Promise<string> {
  const response = await request("/v1/models");
  const { data } = (await response.json()) as { data: { id: string }[] };
  const id = data[0]?.id ?? "unknown";
  return id
    .split("/")
    .at(-1)!
    .replace(/\.gguf$/, "");
}

/** Joins the pieces of a streamed chat reply. */
async function readStream(
  body: AsyncIterable<Uint8Array>,
  onPiece: () => void,
): Promise<string> {
  const decoder = new TextDecoder();
  let rest = "";
  let text = "";
  for await (const bytes of body) {
    onPiece();
    const lines = (rest + decoder.decode(bytes, { stream: true })).split("\n");
    rest = lines.pop()!;
    for (const line of lines) {
      const data = line.replace(/^data:/, "").trim();
      if (!line.startsWith("data:") || data === "[DONE]") continue;
      const { choices } = JSON.parse(data) as {
        choices?: { delta?: { content?: string | null } }[];
      };
      text += choices?.[0]?.delta?.content ?? "";
    }
  }
  return text;
}

async function ask(
  system: string,
  user: string,
  schema: object,
  maxTokens: number,
  temperature: number,
): Promise<string> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), TIMEOUT_MS);
  try {
    const response = await request("/v1/chat/completions", {
      method: "POST",
      signal: abort.signal,
      body: JSON.stringify({
        model: process.env.QWEN_MODEL ?? "qwen3",
        messages: [
          { role: "system", content: system },
          { role: "user", content: user },
        ],
        temperature,
        max_tokens: maxTokens,
        stream: true,
        // Lets llama.cpp keep the conversation between sentences of one call.
        cache_prompt: true,
        chat_template_kwargs: { enable_thinking: false },
        response_format: {
          type: "json_schema",
          json_schema: { name: "reply", schema, strict: true },
        },
      }),
    });
    return await readStream(response.body!, () => timer.refresh());
  } catch (err) {
    if (err instanceof UserFacingError || err instanceof TransientError) {
      throw err;
    }
    throw new TransientError("The connection to Qwen3 broke off.", {
      cause: err,
    });
  } finally {
    clearTimeout(timer);
  }
}

/** Asks for JSON in the given shape. The caller still has to check it. */
export async function askJson(
  system: string,
  user: string,
  schema: object,
  maxTokens: number,
): Promise<Record<string, unknown>> {
  let cause: unknown;
  // Temperature 0 gives the same reply every time, so a reply that ran on until
  // it was cut off is asked for again with some variation.
  for (const temperature of [0, 0.5]) {
    const text = await ask(system, user, schema, maxTokens, temperature);
    try {
      return JSON.parse(text) as Record<string, unknown>;
    } catch (err) {
      cause = err;
    }
  }
  throw new TransientError("Qwen3 sent an incomplete reply.", { cause });
}
