export class OpenAICompatibleClient {
  constructor(config) {
    this.config = config;
  }

  async chat({ messages, tools }) {
    if (!this.config.apiKey) {
      throw new Error("Missing AI_API_KEY. Set it in .env before running npm run agent.");
    }

    const response = await fetch(buildEndpoint(this.config), {
      method: "POST",
      headers: this.#headers(),
      body: JSON.stringify({
        model: this.config.model,
        messages,
        tools,
        tool_choice: "auto"
      })
    });

    const text = await response.text();
    let json;
    try {
      json = JSON.parse(text);
    } catch {
      throw new Error(`AI provider returned non-JSON response (${response.status}): ${text.slice(0, 500)}`);
    }

    if (!response.ok) {
      const message = json.error?.message || json.message || text.slice(0, 500);
      throw new Error(`AI provider request failed (${response.status}): ${message}`);
    }

    const message = json.choices?.[0]?.message;
    if (!message) {
      throw new Error("AI provider response did not include choices[0].message.");
    }
    return message;
  }

  #headers() {
    const headers = {
      "content-type": "application/json",
      ...this.config.extraHeaders
    };

    if (this.config.authHeader) {
      headers[this.config.authHeader] = this.config.authScheme
        ? `${this.config.authScheme} ${this.config.apiKey}`
        : this.config.apiKey;
    }

    return headers;
  }
}

export function buildEndpoint(config) {
  const base = config.baseUrl.endsWith("/") ? config.baseUrl : `${config.baseUrl}/`;
  const path = config.chatCompletionsPath.replace(/^\//, "");
  return new URL(path, base).toString();
}
