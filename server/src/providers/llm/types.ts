export type ChatMessage = { role: "system" | "user" | "assistant"; content: string };

export interface LLMProvider {
  name: string;
  stream(messages: ChatMessage[], opts?: { signal?: AbortSignal }): AsyncIterable<string>;
  /**
   * Optional: evaluate these messages now and throw the reply away, so the next stream() that starts
   * with the same text finds it cached. Only for providers where that costs nothing (a local server).
   */
  warm?(messages: ChatMessage[]): Promise<void>;
}
