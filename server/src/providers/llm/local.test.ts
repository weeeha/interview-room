import { describe, expect, it } from "vitest";
import { createLocalLLM } from "./local.ts";

function sse(parts: string[]): Response {
  const body = parts.map((p) => `data: ${JSON.stringify({ choices: [{ delta: { content: p } }] })}\n\n`).join("") + "data: [DONE]\n\n";
  return new Response(body, { headers: { "content-type": "text/event-stream" } });
}

describe("local llm provider", () => {
  it("test_local_llm_asks_llama_server_to_reuse_its_prompt_cache", async () => {
    let sent: Record<string, unknown> = {};
    const llm = createLocalLLM({
      url: "http://127.0.0.1:1/v1",
      fetchFn: (async (_url: unknown, init?: RequestInit) => {
        sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return sse(["Hello", " there."]);
      }) as typeof fetch,
    });
    let out = "";
    for await (const piece of llm.stream([{ role: "user", content: "hi" }])) out += piece;
    expect(out).toBe("Hello there.");
    expect(sent.cache_prompt).toBe(true);
    expect(sent.stream).toBe(true);
    expect(sent.max_tokens).toBe(120);
  });

  it("test_warm_asks_for_one_token_with_the_prompt_cache_on", async () => {
    let sent: Record<string, unknown> = {};
    let url = "";
    const llm = createLocalLLM({
      url: "http://127.0.0.1:1/v1/",
      fetchFn: (async (u: unknown, init?: RequestInit) => {
        url = String(u);
        sent = JSON.parse(String(init?.body)) as Record<string, unknown>;
        return new Response(JSON.stringify({ choices: [{ message: { content: "Ok" } }] }));
      }) as typeof fetch,
    });
    const messages = [{ role: "system" as const, content: "persona" }, { role: "user" as const, content: "Conversation so far:" }];
    await llm.warm!(messages);
    expect(url).toBe("http://127.0.0.1:1/v1/chat/completions");
    expect(sent.messages).toEqual(messages);
    expect(sent.stream).toBe(false);
    expect(sent.max_tokens).toBe(1);
    expect(sent.cache_prompt).toBe(true);
  });

  it("test_warm_rejects_on_a_server_error", async () => {
    const llm = createLocalLLM({
      url: "http://127.0.0.1:1/v1",
      fetchFn: (async () => new Response("busy", { status: 503 })) as typeof fetch,
    });
    await expect(llm.warm!([{ role: "user", content: "x" }])).rejects.toThrow("503");
  });
});
