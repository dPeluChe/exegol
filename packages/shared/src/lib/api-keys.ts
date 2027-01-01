/** The provider keys a person can save in Settings, and the variable each one travels in */
export const API_KEY_PROVIDERS = [
  { id: "anthropic", label: "Anthropic", envVar: "ANTHROPIC_API_KEY" },
  { id: "openai", label: "OpenAI", envVar: "OPENAI_API_KEY" },
  { id: "google", label: "Google", envVar: "GOOGLE_API_KEY" },
] as const;

export type ApiKeyProvider = (typeof API_KEY_PROVIDERS)[number]["id"];

const EVERY_KEY: readonly ApiKeyProvider[] = API_KEY_PROVIDERS.map((p) => p.id);

/** Which saved keys a session of each built-in CLI gets. Every key: the model picked inside the CLI
 *  decides the provider. None: it signs in to its own account */
export const CLI_API_KEYS: Readonly<Record<string, readonly ApiKeyProvider[]>> = {
  "claude-code": ["anthropic"],
  codex: ["openai"],
  gemini: ["google"],
  agy: ["google"],
  aider: EVERY_KEY,
  goose: EVERY_KEY,
  opencode: EVERY_KEY,
  kilocode: EVERY_KEY,
  crush: EVERY_KEY,
  // Its own account, and models of the person whose key can name a variable
  "factory-droid": EVERY_KEY,
  devin: [],
  amp: [],
  kiro: [],
  grok: [],
  cursor: [],
  shell: [],
};

/** A CLI the person added gets every key: Exegol cannot know which one it uses */
export const apiKeysFor = (cliType: string): readonly ApiKeyProvider[] =>
  CLI_API_KEYS[cliType] ?? EVERY_KEY;
