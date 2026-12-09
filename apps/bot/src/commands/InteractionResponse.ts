import { Discord, DiscordREST, Ix } from "dfx";
import { Cause, type Context, Effect, Layer, Option } from "effect";
import {
  InvalidRegionError,
  RegionNotAllowedError,
} from "../subscriptions/Subscriptions.js";
import { withCommandTelemetry } from "../Telemetry.js";

const CALLBACK = Discord.InteractionCallbackTypes;
const MENTIONS = { parse: [] };
const afterAck = Symbol("afterAck");

type DeferredReply = Discord.CreateInteractionResponseRequest & {
  [afterAck]?: Effect.Effect<void, never, never>;
};
type MessageUpdate = Discord.IncomingWebhookUpdateRequestPartial;

export const reply = (content: string, ephemeral: boolean) =>
  Ix.response({
    data: {
      allowed_mentions: MENTIONS,
      content,
      ...(ephemeral ? { flags: Discord.MessageFlags.Ephemeral } : {}),
    },
    type: CALLBACK.CHANNEL_MESSAGE_WITH_SOURCE,
  });

export const autocompleteReply = (choices: { name: string; value: string }[]) =>
  Ix.response({
    data: { choices },
    type: CALLBACK.APPLICATION_COMMAND_AUTOCOMPLETE_RESULT,
  });

// Keep the normal Ix response, with app-only work to run after Discord acknowledges it.
export const deferredReply = <E, R>(
  name: string,
  render: Effect.Effect<MessageUpdate, E, R>,
  update = false,
) =>
  Effect.gen(function* () {
    const context = yield* Effect.context<R | DiscordREST>();
    const interaction = yield* Ix.Interaction;
    const payload = update
      ? Ix.response({ type: CALLBACK.DEFERRED_UPDATE_MESSAGE })
      : {
          data: { flags: Discord.MessageFlags.Ephemeral },
          type: CALLBACK.DEFERRED_CHANNEL_MESSAGE_WITH_SOURCE,
        };
    const response: DeferredReply = {
      ...payload,
      [afterAck]: Effect.gen(function* () {
        const rest = yield* DiscordREST;
        const edit = (message: MessageUpdate) =>
          rest.updateOriginalWebhookMessage(
            interaction.application_id,
            interaction.token,
            {
              payload: { allowed_mentions: MENTIONS, ...message },
            },
          );
        yield* render.pipe(Effect.provide(context), Effect.flatMap(edit));
      }).pipe(
        withCommandTelemetry(name),
        Effect.catchCause((cause) =>
          Effect.gen(function* () {
            if (Cause.hasInterruptsOnly(cause)) return yield* Effect.interrupt;
            yield* Effect.logError("Discord command failed", cause);
            const error = Option.getOrUndefined(Cause.findErrorOption(cause));
            const content =
              error instanceof InvalidRegionError ||
              error instanceof RegionNotAllowedError
                ? error.message
                : "Something went wrong running that command.";
            const rest = yield* DiscordREST;
            yield* rest
              .updateOriginalWebhookMessage(
                interaction.application_id,
                interaction.token,
                {
                  payload: {
                    allowed_mentions: MENTIONS,
                    components: [],
                    content,
                    embeds: [],
                  },
                },
              )
              .pipe(
                Effect.catch((failure) =>
                  Effect.logError(
                    "Failed to send command error reply",
                    failure,
                  ),
                ),
              );
          }),
        ),
        Effect.provide(context),
      ),
    };
    return response;
  });

// dfx expects JSON for callbacks. Request it and run any deferred work only
// after Discord acknowledges the interaction.
export const withInteractionCallbacks = (
  rest: Context.Service.Shape<typeof DiscordREST>,
) =>
  ({
    ...rest,
    createInteractionResponse: (id, token, options) =>
      Effect.gen(function* () {
        const { [afterAck]: followUp, ...payload } =
          options.payload as DeferredReply;
        const result = yield* rest.createInteractionResponse(id, token, {
          ...options,
          params: { ...options.params, with_response: true },
          payload,
        });
        if (followUp) yield* followUp;
        return result;
      }),
  }) satisfies Context.Service.Shape<typeof DiscordREST>;

export const InteractionCallbacksLive = Layer.effect(
  DiscordREST,
  Effect.map(DiscordREST, withInteractionCallbacks),
);
