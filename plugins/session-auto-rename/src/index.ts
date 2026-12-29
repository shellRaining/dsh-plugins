/**
 * Session-title provider that asks the model for the meaningful parts of a
 * title (an optional `type` and a plain-language `summary`) and assembles them
 * with the segments, separator and date format the user configured.
 *
 * When the model reply is unusable the call throws, and the session service
 * keeps whatever title it already has.
 */
import type { Context } from "@deepseek-ai/cordis";
import { AuxiliaryModel, type AuxiliarySlot } from "@deepseek-ai/dsh-auxiliary-model";
import type {
  ConfigureCall,
  GenerateOptions,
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

// The brand constructor is an identity function; a cast saves a runtime import.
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

const lowestEffort: ConfigureCall = (controls, model) => {
  const lowest = model.reasoning?.efforts[0];
  return lowest === undefined ? controls : { ...controls, reasoningEffort: lowest.id };
};

/**
 * Declare the "Session titles" model setting DSH shows on this bundle's page.
 * The official providers follow the shared auxiliary model by default, which
 * may send prompts to another provider; this one stays on the session's model
 * until the user picks something else.
 */
function bindTitleModel(ctx: Context): AuxiliarySlot {
  return AuxiliaryModel.bindSlot(ctx, {
    id: "session-title",
    defaultModel: "primary",
    defaultEffort: "lowest",
    notice: "sessionLog",
    label: { en: "Session titles", zh: "会话标题" },
  });
}

async function generate(
  ctx: Context,
  config: ResolvedConfig,
  slot: AuxiliarySlot | undefined,
  request: SessionTitleProviderRequest,
): Promise<SessionTitleProviderResult> {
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
  const model = await slot?.resolve(request.route, signal);
  const route = model?.route ?? config.route;
  if (route === undefined) throw new Error(`${name}: no model route`);
  const prepared = await ctx.llm.prepareCall(
    { ...route, maxTokens: config.maxOutputTokens, temperature: 0.2 },
    signal,
    model?.configure ?? lowestEffort,
  );

  const options: GenerateOptions = {
    ...prepared.config,
    messages: [input],
    system: buildSystemPrompt(config),
    sessionId: request.session.id,
    purpose: "session-title",
    signal,
  };

  const parts = parseModelOutput(await collectText(prepared.stream(options)), config);

  const dateInstant =
    config.dateSource === "now" ? Date.now() : request.session.header.createdAt;

  return {
    title: renderTitle(parts, formatDate(dateInstant, config.dateFormat), config),
    messageSeqs: selected.map((entry) => entry.message.seq),
    model: { provider: route.provider, model: route.model },
  };
}

export function apply(ctx: Context, rawConfig: Config = {}): void {
  const config = resolveConfig(rawConfig);
  // A route fixed in the plugin config wins, so do not offer a setting that would have no effect.
  const slot = config.route === undefined ? bindTitleModel(ctx) : undefined;

  ctx.sessionTitle.register({
    id: PROVIDER_ID,
    automatic: config.automatic,
    generate: (request) => generate(ctx, config, slot, request),
  });
}
