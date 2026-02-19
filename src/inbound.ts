// ============================================================================
// CLAWCHAT MOBILE PLUGIN — INBOUND MESSAGE HANDLER
//
// Routes inbound messages from the mobile app into OpenClaw core.
// Adapted directly from coo-webchat/inbound.ts — same core.channel.*
// calls, just different transport layer.
// ============================================================================

import {
  createReplyPrefixOptions,
  type OpenClawConfig,
  type RuntimeEnv,
} from "openclaw/plugin-sdk";
import { getPluginRuntime } from "./runtime.js";
import type { CoreConfig, MobileInboundMessage } from "./types.js";

const CHANNEL_ID = "clawchat-mobile" as const;

export async function handleMobileInbound(params: {
  message: MobileInboundMessage;
  config: CoreConfig;
  runtime: RuntimeEnv;
  accountId: string;
  deliver: (payload: { text?: string }) => Promise<void>;
  sendPartial?: (text: string) => void;
  sendStatus?: (activity: string, detail?: string) => void;
  sendToolCall?: (toolName: string) => void;
  statusSink?: (patch: { lastInboundAt?: number; lastOutboundAt?: number }) => void;
}): Promise<void> {
  const {
    message,
    config,
    runtime,
    accountId,
    deliver,
    sendPartial,
    sendStatus,
    sendToolCall,
    statusSink,
  } = params;
  const core = getPluginRuntime();

  const rawBody = message.text.trim();
  if (!rawBody) return;

  statusSink?.({ lastInboundAt: message.timestamp });

  core.channel.activity.record({
    channel: CHANNEL_ID,
    accountId,
    direction: "inbound",
    at: message.timestamp,
  });

  const route = core.channel.routing.resolveAgentRoute({
    cfg: config as OpenClawConfig,
    channel: CHANNEL_ID,
    accountId,
    peer: { kind: "direct", id: message.senderId },
  });

  const storePath = core.channel.session.resolveStorePath(
    (config as any).session?.store,
    { agentId: route.agentId },
  );
  const envelopeOptions = core.channel.reply.resolveEnvelopeFormatOptions(
    config as OpenClawConfig,
  );
  const previousTimestamp = core.channel.session.readSessionUpdatedAt({
    storePath,
    sessionKey: route.sessionKey,
  });
  const body = core.channel.reply.formatAgentEnvelope({
    channel: "ClawChat",
    from: message.senderName,
    timestamp: message.timestamp,
    previousTimestamp,
    envelope: envelopeOptions,
    body: rawBody,
  });

  const ctxPayload = core.channel.reply.finalizeInboundContext({
    Body: body,
    RawBody: rawBody,
    CommandBody: rawBody,
    From: `clawchat-mobile:${message.senderId}`,
    To: `clawchat-mobile:${message.senderId}`,
    SessionKey: route.sessionKey,
    AccountId: route.accountId,
    ChatType: "direct",
    ConversationLabel: message.senderName,
    SenderName: message.senderName,
    SenderId: message.senderId,
    Provider: CHANNEL_ID,
    Surface: CHANNEL_ID,
    MessageSid: message.messageId,
    Timestamp: message.timestamp,
    OriginatingChannel: CHANNEL_ID,
    OriginatingTo: `clawchat-mobile:${message.senderId}`,
    CommandAuthorized: true,
  });

  await core.channel.session.recordInboundSession({
    storePath,
    sessionKey: ctxPayload.SessionKey ?? route.sessionKey,
    ctx: ctxPayload,
    onRecordError: (err: unknown) => {
      runtime.error?.(`clawchat-mobile: session meta error: ${String(err)}`);
    },
  });

  const { onModelSelected, ...prefixOptions } = createReplyPrefixOptions({
    cfg: config as OpenClawConfig,
    agentId: route.agentId,
    channel: CHANNEL_ID,
    accountId,
  });

  let reasoningNotified = false;

  await core.channel.reply.dispatchReplyWithBufferedBlockDispatcher({
    ctx: ctxPayload,
    cfg: config as OpenClawConfig,
    dispatcherOptions: {
      ...prefixOptions,
      deliver: async (payload: unknown, info?: unknown) => {
        const p = payload as { text?: string };
        const kind = (info as any)?.kind;

        // Tool results handled by onToolStart — don't save as main response
        if (kind === "tool") {
          statusSink?.({ lastOutboundAt: Date.now() });
          core.channel.activity.record({
            channel: CHANNEL_ID,
            accountId,
            direction: "outbound",
          });
          return;
        }

        if (p.text) {
          await deliver(p);
          statusSink?.({ lastOutboundAt: Date.now() });
          core.channel.activity.record({
            channel: CHANNEL_ID,
            accountId,
            direction: "outbound",
          });
        }
      },
      onError: (err: unknown, info: { kind: string }) => {
        runtime.error?.(
          `clawchat-mobile ${info.kind} reply failed: ${String(err)}`,
        );
      },
    },
    replyOptions: {
      onModelSelected,
      onPartialReply: sendPartial
        ? (payload: { text?: string }) => {
            if (payload.text) sendPartial(payload.text);
          }
        : undefined,
      onToolStart:
        sendStatus || sendToolCall
          ? (payload: { name?: string; phase?: string }) => {
              const name = payload.name || payload.phase || "";
              if (sendToolCall) {
                sendToolCall(name);
              } else if (sendStatus) {
                sendStatus("tool", name);
              }
            }
          : undefined,
      onReasoningStream: sendStatus
        ? () => {
            if (!reasoningNotified) {
              reasoningNotified = true;
              sendStatus("reasoning");
            }
          }
        : undefined,
      onReasoningEnd: sendStatus
        ? () => {
            reasoningNotified = false;
          }
        : undefined,
      disableBlockStreaming: sendPartial ? true : undefined,
    },
  });
}
