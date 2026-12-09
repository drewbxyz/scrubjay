import { DiscordApplication } from "@scrubjay/discord/DiscordGateway";
import { DiscordREST } from "dfx";
import { DiscordGateway } from "dfx/gateway";
import { Cause, Config, Effect, Layer, Option, Schema } from "effect";
import { handleFilterReaction } from "../filters/FilterReactions.js";
import { makeInteractionHandler } from "./DiscordInteractions.js";
import { filterInteractions } from "./FilterCommand.js";
import { pingInteractions } from "./PingCommand.js";
import { subscriptionInteractions } from "./SubscriptionCommand.js";
import { supportInteractions } from "./SupportCommand.js";

const thresholdConfig = Config.schema(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  "FILTER_REACTION_THRESHOLD",
).pipe(Config.withDefault(3));

const safely = (message: string) =>
  Effect.catchCause((cause) =>
    Cause.hasInterruptsOnly(cause)
      ? Effect.interrupt
      : Effect.logError(message, cause),
  );

export const DiscordFeaturesLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const threshold = yield* thresholdConfig;
    const developmentGuild = yield* Config.option(
      Config.String("DEVELOPMENT_GUILD_ID"),
    );
    const support = yield* supportInteractions;
    const { commands, handleInteraction } = makeInteractionHandler(
      pingInteractions
        .concat(subscriptionInteractions)
        .concat(filterInteractions)
        .concat(support),
    );
    const gateway = yield* DiscordGateway;
    const rest = yield* DiscordREST;
    const application = yield* DiscordApplication;
    yield* Effect.forkScoped(
      gateway.handleDispatch("INTERACTION_CREATE", (event) =>
        Effect.suspend(() => handleInteraction(event)).pipe(
          safely("Failed to process Discord interaction"),
        ),
      ),
      { startImmediately: true },
    );
    yield* Effect.forkScoped(
      gateway.handleDispatch("MESSAGE_REACTION_ADD", (event) =>
        handleFilterReaction(
          application.bot?.id ?? application.id,
          threshold,
          event,
        ).pipe(safely("Failed to process filter reaction")),
      ),
      { startImmediately: true },
    );

    // Keep explicit registration: dfx’s automatic sync writes globally and
    // fans guild definitions out to every joined guild, not just the dev guild.
    const guildId = Option.getOrUndefined(developmentGuild);
    if (guildId) {
      yield* rest.bulkSetGuildApplicationCommands(
        application.id,
        guildId,
        commands,
      );
    } else {
      yield* rest.bulkSetApplicationCommands(application.id, commands);
    }
  }),
);
