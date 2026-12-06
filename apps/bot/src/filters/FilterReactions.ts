import { type Discord, DiscordREST } from "dfx";
import { and, eq } from "drizzle-orm";
import { Effect } from "effect";
import { Database } from "../db/Database.js";
import { observations } from "../db/schema.js";
import { addChannelFilter, isChannelFilterable } from "./Filters.js";

export const handleFilterReaction = (
  botId: string,
  threshold: number,
  reaction: Discord.GatewayMessageReactionAddDispatchData,
) =>
  Effect.gen(function* () {
    if (reaction.emoji.name !== "👎" || reaction.emoji.id) return;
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
    const votes = message.reactions?.find(
      ({ emoji }) => emoji.name === "👎" && !emoji.id,
    );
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

    const db = yield* Database;
    const matches = yield* db
      .select({
        commonName: observations.comName,
        speciesCode: observations.speciesCode,
      })
      .from(observations)
      .where(
        and(
          eq(observations.subId, subId),
          eq(observations.comName, commonName),
        ),
      )
      .limit(2);
    const [species] = matches;
    if (!species || matches.length !== 1) return;

    const added = yield* addChannelFilter(reaction.channel_id, species);
    if (added) {
      yield* Effect.logInfo("Filter added", {
        channelId: reaction.channel_id,
        commonName,
      });
    }
  });
