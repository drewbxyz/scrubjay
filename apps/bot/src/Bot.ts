import { EBirdClient } from "@scrubjay/ebird/EBirdClient";
import { Discord, type DiscordREST, Ix } from "dfx";
import { DiscordGateway } from "dfx/gateway";
import { handlers } from "dfx/Interactions/handlers";
import { Cause, Chunk, Effect, Layer, Option, Schedule } from "effect";
import { filterInteractions } from "./commands/FilterCommand.ts";
import { sendInteractionResponse } from "./commands/InteractionResponse.ts";
import { pingInteractions } from "./commands/PingCommand.ts";
import { subscriptionInteractions } from "./commands/SubscriptionCommand.ts";
import { supportInteractions } from "./commands/SupportCommand.ts";
import { AlertQueueLive } from "./dispatch/AlertQueue.ts";
import { AlertSenderLive } from "./dispatch/AlertSender.ts";
import { FilterReactionsLive } from "./filters/FilterReactions.ts";
import { TaxonomyLive } from "./filters/Taxonomy.ts";
import { HealthCheckLive } from "./health/HealthCheck.ts";
import { HealthHttpLive } from "./health/HealthHttp.ts";
import { HealthStateLive } from "./health/HealthState.ts";
import { withCommandTelemetry } from "./Telemetry.ts";
import { WorkersLive } from "./Workers.ts";

const commandSyncBackoff = Schedule.min([
  Schedule.exponential("1 second"),
  Schedule.spaced("30 seconds"),
]);

export const dispatchCommands = <R, E, TE>(
  interactions: Ix.InteractionBuilder<R, E, TE>,
) => {
  const dispatch = handlers<
    R | DiscordREST,
    E | Effect.Error<ReturnType<typeof sendInteractionResponse>>,
    TE,
    void,
    void
  >(interactions.definitions, sendInteractionResponse);
  const names = new Set(
    Chunk.toReadonlyArray(interactions.definitions).flatMap(([definition]) =>
      definition._tag === "GlobalApplicationCommand"
        ? [definition.command.name]
        : [],
    ),
  );

  return (interaction: Discord.APIInteraction) => {
    const kind = interaction.type;
    let command: string;
    switch (kind) {
      case Discord.InteractionTypes.APPLICATION_COMMAND:
      case Discord.InteractionTypes.APPLICATION_COMMAND_AUTOCOMPLETE:
        if (!names.has(interaction.data.name)) return Effect.void;
        if (
          kind === Discord.InteractionTypes.APPLICATION_COMMAND &&
          interaction.data.type !== Discord.ApplicationCommandType.CHAT
        )
          return Effect.void;
        command = interaction.data.name;
        break;
      case Discord.InteractionTypes.MESSAGE_COMPONENT:
        command = "component";
        break;
      default:
        return Effect.void;
    }

    return Effect.suspend(() => dispatch[kind](interaction)).pipe(
      Effect.provideService(Ix.Interaction, interaction),
      // Only a safe discriminator reaches telemetry; dfx errors can carry the event.
      Effect.catchCause((cause) => {
        if (Cause.hasInterruptsOnly(cause)) return Effect.interrupt;
        const error: unknown = Option.getOrUndefined(
          Cause.findErrorOption(cause),
        );
        if (
          typeof error === "object" &&
          error !== null &&
          "_tag" in error &&
          (error._tag === "DefinitionNotFound" ||
            error._tag === "UnsupportedInteraction")
        )
          return Effect.void;
        return Effect.fail(error === undefined ? "defect" : "failure");
      }),
      withCommandTelemetry(command),
      Effect.catch((kind) =>
        Effect.logError("Failed to process Discord interaction").pipe(
          Effect.annotateLogs({ command, kind }),
        ),
      ),
    );
  };
};

const CommandsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const gateway = yield* DiscordGateway;
    const subscriptions = yield* subscriptionInteractions;
    const filters = yield* filterInteractions;
    const support = yield* supportInteractions;
    const commands = pingInteractions
      .concat(subscriptions)
      .concat(filters)
      .concat(support);

    yield* Effect.forkScoped(
      gateway.handleDispatch("INTERACTION_CREATE", dispatchCommands(commands)),
      { startImmediately: true },
    );
    yield* Effect.forkScoped(
      commands.syncGlobal.pipe(
        Effect.tapError(() =>
          Effect.logWarning("Discord command sync failed; retrying"),
        ),
        Effect.retry(commandSyncBackoff),
        Effect.andThen(Effect.logInfo("Discord global commands synchronized")),
      ),
      { startImmediately: true },
    );
  }),
);

export const BotLive = Layer.merge(
  Layer.merge(CommandsLive, FilterReactionsLive).pipe(
    Layer.provide(TaxonomyLive),
  ),
  HealthHttpLive.pipe(Layer.provide(HealthCheckLive)),
).pipe(
  Layer.provide(WorkersLive.pipe(Layer.provide(AlertSenderLive))),
  Layer.provide([AlertQueueLive, HealthStateLive, EBirdClient.layer]),
);
