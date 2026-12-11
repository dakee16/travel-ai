import { DuffelProvider, MockProvider, TemplateWriter, createClaudeWriter } from "@tragent/agent";

/** Real flights/stays and Claude-written text when keys are set; sample data otherwise. */
export function servicesFromEnv() {
  const token = process.env.DUFFEL_ACCESS_TOKEN;
  return {
    provider: token ? new DuffelProvider(token) : new MockProvider(),
    writer: createClaudeWriter() ?? new TemplateWriter(),
  };
}
