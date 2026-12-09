import { DiscordApplication } from "@scrubjay/discord/DiscordGateway";
import { DiscordREST } from "dfx";
import { DiscordGateway } from "dfx/gateway";
import { Cause, Config, Effect, Layer, Option, Schema } from "effect";
import { handleFilterReaction } from "../filters/FilterReactions.js";
import { makeDiscordCommands, supportCommand } from "./DiscordCommands.js";

const thresholdConfig = Config.schema(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  "FILTER_REACTION_THRESHOLD",
).pipe(Config.withDefault(3));

const supportChannelConfig = Config.String("DISCORD_SUPPORT_CHANNEL_ID").pipe(
  Config.withDefault(""),
  Config.map((value) => {
    const id = value.trim();
    return /^[1-9]\d{16,19}$/.test(id) ? id : undefined;
  }),
);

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
    const supportChannelId = yield* supportChannelConfig;
    const { commands, handleInteraction } = makeDiscordCommands(
      supportChannelId ? [supportCommand(supportChannelId)] : [],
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

    // A development deployment registers only to its configured guild.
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
