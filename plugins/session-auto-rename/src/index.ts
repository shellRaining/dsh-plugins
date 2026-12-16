/**
 * Session-title provider that asks the model for the meaningful parts of a
 * title (an optional `type` and a plain-language `summary`) and assembles them
 * with the segments, separator and date format the user configured.
 *
 * When the model reply is unusable the call throws, and the session service
 * keeps whatever title it already has.
 */
import type { Context } from "@deepseek-ai/cordis";
import type {
  GenerateOptions,
  LlmCallConfig,
  RequestUserInput,
  StreamChunk,
} from "@deepseek-ai/dsh-llm";
import type {
  SessionTitleProviderId,
  SessionTitleProviderRequest,
  SessionTitleProviderResult,
} from "@deepseek-ai/dsh-session-title";
// Declares the "session-title" request purpose in LlmRequestPurposeMap; the
// import is type-only and leaves no runtime import in the built output.
import type {} from "@deepseek-ai/dsh-session-title-llm";
import {
  buildModelInput,
  buildSystemPrompt,
  formatDate,
  parseModelOutput,
  renderTitle,
  resolveConfig,
  selectMessages,
  type Config,
  type ResolvedConfig,
} from "./format.ts";

export type { Config } from "./format.ts";

export const name = "session-title-layout";

export const inject = ["sessionTitle", "llm"];

// The brand constructor is an identity function; a cast keeps the built output
// free of runtime imports from Harness packages.
const PROVIDER_ID = name as SessionTitleProviderId;

async function collectText(stream: AsyncIterable<StreamChunk>): Promise<string> {
  const parts: string[] = [];
  for await (const chunk of stream) {
    if (chunk.type === "text-delta") {
      parts.push(chunk.text);
    } else if (chunk.type === "finish") {
      const reason = chunk.reason;
      if (reason.kind === "error" || reason.kind === "aborted") {
        throw new Error(`${name}: title model call failed: ${reason.failure.message}`);
      }
      if (reason.kind === "max-tokens" && parts.join("").trim().length === 0) {
        throw new Error(
          `${name}: title model reached maxOutputTokens without producing any text (reasoning exhausted the output budget)`,
        );
      }
      if (reason.kind !== "stop" && reason.kind !== "max-tokens") {
        throw new Error(`${name}: unexpected finish reason "${reason.kind}"`);
      }
    }
  }
  return parts.join("");
}

function resolveRoute(
  config: ResolvedConfig,
  request: SessionTitleProviderRequest,
): { provider: string; model: string } {
  const route = config.route ?? request.route;
  if (route === undefined) {
    throw new Error(`${name}: no model route; set provider and model in the plugin config`);
  }
  return { provider: route.provider, model: route.model };
}

async function generate(
  ctx: Context,
  config: ResolvedConfig,
  request: SessionTitleProviderRequest,
): Promise<SessionTitleProviderResult> {
  const route = resolveRoute(config, request);
  const selected = selectMessages(request.messages, config.maxInputChars);
  if (selected.length === 0) {
    throw new Error(`${name}: no eligible messages`);
  }

  // Only titles this plugin wrote are worth keeping; the built-in fallback is
  // just a truncated first message.
  const current = request.currentTitle;
  const previousTitle =
    current?.source.kind === "provider" && current.source.provider === PROVIDER_ID
      ? current.title
      : undefined;

  const input: RequestUserInput = {
    role: "user",
    content: [{ type: "text", text: buildModelInput(selected, previousTitle) }],
  };

  const signal = AbortSignal.any([request.signal, AbortSignal.timeout(config.timeoutMs)]);
  const callConfig: LlmCallConfig = {
    provider: route.provider,
    model: route.model,
    maxTokens: config.maxOutputTokens,
    temperature: 0.2,
  };
  const prepared =
    typeof ctx.llm.prepareCall === "function"
      ? await ctx.llm.prepareCall(callConfig, signal, (controls, model) => ({
          ...controls,
          ...(model.reasoning?.efforts[0]?.id === undefined
            ? {}
            : { reasoningEffort: model.reasoning.efforts[0].id }),
        }))
      : undefined;

  const options: GenerateOptions = {
    ...(prepared?.config ?? callConfig),
    messages: [input],
    system: buildSystemPrompt(config),
    sessionId: request.session.id,
    purpose: "session-title",
    signal,
  };
  const stream =
    prepared !== undefined && typeof prepared.stream === "function"
      ? prepared.stream(options)
      : ctx.llm.stream(options);

  const parts = parseModelOutput(await collectText(stream), config);

  const dateInstant =
    config.dateSource === "now" ? Date.now() : request.session.header.createdAt;

  return {
    title: renderTitle(parts, formatDate(dateInstant, config.dateFormat), config),
    messageSeqs: selected.map((entry) => entry.message.seq),
    model: route,
  };
}

export function apply(ctx: Context, rawConfig: Config = {}): void {
  const config = resolveConfig(rawConfig);

  ctx.sessionTitle.register({
    id: PROVIDER_ID,
    automatic: config.automatic,
    generate: (request) => generate(ctx, config, request),
  });
}
