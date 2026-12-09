import { Discord, DiscordREST, Ix } from "dfx";
import { InteractionsRegistry, InteractionsRegistryLive } from "dfx/gateway";
import {
  Cause,
  type Context,
  Effect,
  Exit,
  Layer,
  Logger,
  Option,
} from "effect";
import {
  InvalidRegionError,
  RegionNotAllowedError,
} from "../subscriptions/Subscriptions.js";

import { withCommandTelemetry } from "../Telemetry.js";

const CALLBACK = Discord.InteractionCallbackTypes;
const MENTIONS = { parse: [] };
const afterAck = Symbol("afterAck");
const operationName = Symbol("operationName");

type CommandResponse = Discord.CreateInteractionResponseRequest & {
  [operationName]?: string;
  [afterAck]?: Effect.Effect<void, DeferredReplyError, never>;
};
class DeferredReplyError extends Error {}

type MessageUpdate = Discord.IncomingWebhookUpdateRequestPartial;

export const nameOperation = (
  name: string,
  response: CommandResponse,
): CommandResponse => ({
  ...response,
  [operationName]: name,
});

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
    const response: CommandResponse = {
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
        Effect.catchCause((cause) =>
          Effect.gen(function* () {
            if (Cause.hasInterruptsOnly(cause)) return yield* Effect.interrupt;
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
              .pipe(Effect.ignore);
            return yield* Effect.fail(new DeferredReplyError());
          }),
        ),
        Effect.provide(context),
      ),
    };
    return response;
  });

// dfx expects JSON for callbacks. Request it and run any deferred work only
// after Discord acknowledges the interaction.
type CallbackEffect = ReturnType<
  Context.Service.Shape<typeof DiscordREST>["createInteractionResponse"]
>;
type AwaitedCallback = Effect.Success<CallbackEffect>;
type CallbackError = Effect.Error<CallbackEffect>;

export const withInteractionCallbacks = (
  rest: Context.Service.Shape<typeof DiscordREST>,
) =>
  ({
    ...rest,
    createInteractionResponse: (id, token, options) =>
      Effect.gen(function* () {
        const interaction = yield* Effect.serviceOption(Ix.Interaction);
        const event = Option.getOrUndefined(interaction);
        const {
          [afterAck]: followUp,
          [operationName]: operation,
          ...payload
        } = options.payload as CommandResponse;
        const command =
          operation ??
          (event?.type === Discord.InteractionTypes.APPLICATION_COMMAND
            ? event.data.name
            : undefined);
        let outcome: Exit.Exit<AwaitedCallback, CallbackError> | undefined;
        const acknowledge = rest
          .createInteractionResponse(id, token, {
            ...options,
            params: { ...options.params, with_response: true },
            payload,
          })
          .pipe(
            Effect.exit,
            Effect.flatMap((exit) => {
              outcome = exit;
              if (Exit.isFailure(exit))
                return Effect.fail(new DeferredReplyError());
              return followUp ?? Effect.void;
            }),
          );
        yield* (
          command
            ? acknowledge.pipe(withCommandTelemetry(command))
            : acknowledge
        ).pipe(Effect.ignore);
        if (!outcome) return yield* Effect.interrupt;
        if (Exit.isFailure(outcome))
          return yield* Effect.failCause(outcome.cause);
        return outcome.value;
      }),
  }) satisfies Context.Service.Shape<typeof DiscordREST>;

const InteractionCallbacksLive = Layer.effect(
  DiscordREST,
  Effect.map(DiscordREST, withInteractionCallbacks),
);

// dfx logs Causes as message arguments. An unmatched event's cause embeds the
// full payload, including its callback token. Only the registry gets this logger.
const SafeRegistryLogs = Layer.effect(
  Logger.CurrentLoggers,
  Effect.map(
    Logger.CurrentLoggers,
    (loggers) =>
      new Set(
        Array.from(loggers, (logger) =>
          Logger.make((entry) => {
            const messages: readonly unknown[] = Array.isArray(entry.message)
              ? entry.message
              : [entry.message];
            if (
              messages.some((message) => {
                if (!Cause.isCause(message)) return false;
                const error: unknown = Option.getOrUndefined(
                  Cause.findErrorOption(message),
                );
                return (
                  typeof error === "object" &&
                  error !== null &&
                  "_tag" in error &&
                  error._tag === "DefinitionNotFound"
                );
              })
            )
              return;

            logger.log({
              ...entry,
              cause: Cause.empty,
              message: messages.filter((message) => !Cause.isCause(message)),
            });
          }),
        ),
      ),
  ),
);

export const CommandRegistryLive = InteractionsRegistryLive.pipe(
  Layer.provide([InteractionCallbacksLive, SafeRegistryLogs]),
);

export const registerInteractions = <E, TE>(
  interactions: Ix.InteractionBuilder<never, E, TE>,
) =>
  InteractionsRegistry.use((registry) =>
    registry.register(
      interactions.catchAllCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
        const error: unknown = Option.getOrUndefined(
          Cause.findErrorOption(cause),
        );
        return typeof error === "object" &&
          error !== null &&
          "_tag" in error &&
          error._tag === "UnsupportedInteraction"
          ? Effect.void
          : Effect.logError("Failed to process Discord interaction");
      }),
    ),
  );
