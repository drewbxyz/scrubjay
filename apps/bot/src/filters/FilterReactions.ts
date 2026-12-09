import { DiscordApplication } from "@scrubjay/discord/DiscordGateway";
import { type Discord, DiscordREST } from "dfx";
import { DiscordGateway } from "dfx/gateway";
import { and, eq } from "drizzle-orm";
import { Cause, Config, Effect, Layer, Schema } from "effect";
import { Database } from "../db/Database.js";
import { observations } from "../db/schema.js";
import { alertSpeciesCode } from "../dispatch/EBirdAlertFormatter.js";
import { addChannelFilter, isChannelFilterable } from "./Filters.js";
import { Taxonomy } from "./Taxonomy.js";

const isDownvote = (emoji: { name?: string | null; id?: string | null }) =>
  emoji.name === "👎" && !emoji.id;

const resolveLegacyAlertCode = Effect.fnUntraced(function* (
  subId: string,
  commonName: string,
) {
  const db = yield* Database;
  const matches = yield* db
    .select({ speciesCode: observations.speciesCode })
    .from(observations)
    .where(
      and(eq(observations.subId, subId), eq(observations.comName, commonName)),
    )
    .limit(2);
  if (matches.length > 0)
    return matches.length === 1 ? matches[0]?.speciesCode : undefined;

  const taxonomy = yield* Taxonomy;
  let code: string | undefined;
  for (const taxon of taxonomy.entries().values()) {
    if (taxon.commonName !== commonName) continue;
    if (code !== undefined) return undefined;
    code = taxon.speciesCode;
  }
  return code;
});

export const handleFilterReaction = (
  botId: string,
  threshold: number,
  reaction: Discord.GatewayMessageReactionAddDispatchData,
) =>
  Effect.gen(function* () {
    if (!isDownvote(reaction.emoji)) return;
    if (reaction.member?.user?.bot) return;
    if (!(yield* isChannelFilterable(reaction.channel_id))) return;

    const rest = yield* DiscordREST;
    if (!reaction.member?.user) {
      const user = yield* rest.getUser(reaction.user_id);
      if (user.bot) return;
    }

    const message = yield* rest.getMessage(
      reaction.channel_id,
      reaction.message_id,
    );
    if (message.author.id !== botId) return;
    const votes = message.reactions?.find(({ emoji }) => isDownvote(emoji));
    if ((votes?.count ?? 0) < threshold) {
      return yield* Effect.logDebug(
        "Filter vote added, but count is below threshold",
      );
    }
    const embed = message.embeds[0];
    const title = embed?.title;
    const subId = /^https:\/\/ebird\.org\/checklist\/(\w+)$/.exec(
      embed?.url ?? "",
    )?.[1];
    if (!title || !subId) return;

    const boundary = title.lastIndexOf(" - ");
    const commonName = boundary === -1 ? title : title.slice(0, boundary);
    if (!commonName) return;

    const speciesCode =
      alertSpeciesCode(embed.footer?.text) ??
      (yield* resolveLegacyAlertCode(subId, commonName));
    if (!speciesCode) return;

    const added = yield* addChannelFilter(reaction.channel_id, {
      commonName,
      speciesCode,
    });
    if (added) {
      yield* Effect.logInfo("Filter added", {
        channelId: reaction.channel_id,
        commonName,
      });
    }
  });

const thresholdConfig = Config.schema(
  Schema.Int.check(Schema.isGreaterThanOrEqualTo(1)),
  "FILTER_REACTION_THRESHOLD",
).pipe(Config.withDefault(3));

export const FilterReactionsLive = Layer.effectDiscard(
  Effect.gen(function* () {
    const threshold = yield* thresholdConfig;
    const gateway = yield* DiscordGateway;
    const application = yield* DiscordApplication;
    yield* Effect.forkScoped(
      gateway.handleDispatch("MESSAGE_REACTION_ADD", (event) =>
        handleFilterReaction(
          application.bot?.id ?? application.id,
          threshold,
          event,
        ).pipe(
          Effect.catchCause((cause) =>
            Cause.hasInterruptsOnly(cause)
              ? Effect.interrupt
              : Effect.logError("Failed to process filter reaction", cause),
          ),
        ),
      ),
      { startImmediately: true },
    );
  }),
);
