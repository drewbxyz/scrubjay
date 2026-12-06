import { Discord, DiscordREST } from "dfx";
import { Effect, Layer } from "effect";
import { ManagementDiscord } from "./Management.ts";

type GuildAccess = {
  readonly guildId: string;
  readonly ownerId: string;
  readonly botId: string;
  readonly roles: readonly Discord.GuildRoleResponse[];
  readonly member: Discord.GuildMemberResponse;
};

const postable = (channel: Discord.GuildChannelResponse, access: GuildAccess) => {
  if (channel.type !== Discord.ChannelTypes.GuildText) return false;
  if (access.ownerId === access.botId) return true;

  const memberRoles = new Set(access.member.roles);
  let permissions = 0n;
  for (const role of access.roles) {
    if (role.id === access.guildId || memberRoles.has(role.id)) {
      permissions |= BigInt(role.permissions);
    }
  }
  if ((permissions & Discord.Permissions.Administrator) !== 0n) return true;

  let everyoneDeny = 0n;
  let everyoneAllow = 0n;
  let rolesDeny = 0n;
  let rolesAllow = 0n;
  let memberDeny = 0n;
  let memberAllow = 0n;
  for (const overwrite of channel.permission_overwrites ?? []) {
    if (overwrite.type === 0 && overwrite.id === access.guildId) {
      everyoneDeny = BigInt(overwrite.deny);
      everyoneAllow = BigInt(overwrite.allow);
    } else if (overwrite.type === 0 && memberRoles.has(overwrite.id)) {
      rolesDeny |= BigInt(overwrite.deny);
      rolesAllow |= BigInt(overwrite.allow);
    } else if (overwrite.type === 1 && overwrite.id === access.botId) {
      memberDeny = BigInt(overwrite.deny);
      memberAllow = BigInt(overwrite.allow);
    }
  }
  permissions = (permissions & ~everyoneDeny) | everyoneAllow;
  permissions = (permissions & ~rolesDeny) | rolesAllow;
  permissions = (permissions & ~memberDeny) | memberAllow;
  const required = Discord.Permissions.ViewChannel | Discord.Permissions.SendMessages;
  return (permissions & required) === required;
};

export const ManagementDiscordLive = Layer.effect(
  ManagementDiscord,
  Effect.gen(function* () {
    const rest = yield* DiscordREST;
    const accessFor = (guildId: string, botId: string) =>
      Effect.all({
        guild: rest.getGuild(guildId),
        member: rest.getGuildMember(guildId, botId),
        roles: rest.listGuildRoles(guildId),
      }).pipe(
        Effect.map(({ guild, member, roles }): GuildAccess => ({
          botId,
          guildId,
          member,
          ownerId: guild.owner_id,
          roles: roles ?? [],
        })),
      );

    return {
      listGuilds: Effect.gen(function* () {
        const bot = yield* rest.getMyUser();
        const guilds: Discord.MyGuildResponse[] = [];
        let after: string | undefined;
        for (;;) {
          const batch = yield* rest.listMyGuilds({ after, limit: 200 });
          guilds.push(...(batch ?? []));
          after = batch?.at(-1)?.id;
          if (!after || (batch?.length ?? 0) < 200) break;
        }

        const result = yield* Effect.forEach(
          guilds,
          (guild) =>
            Effect.gen(function* () {
              const channels = yield* rest.listGuildChannels(guild.id);
              const access = yield* accessFor(guild.id, bot.id);
              return (channels ?? [])
                .flatMap((channel) =>
                  channel.type === Discord.ChannelTypes.GuildText &&
                  "guild_id" in channel &&
                  postable(channel, access)
                    ? [{ id: channel.id, name: channel.name }]
                    : [],
                )
                .sort((a, b) => a.name.localeCompare(b.name));
            }).pipe(
              Effect.catchTag("ErrorResponse", (error) =>
                Effect.logWarning("Could not read Discord guild channels", {
                  code: error.data.code,
                  guildId: guild.id,
                }).pipe(Effect.as([])),
              ),
              Effect.map((channels) => ({ channels, id: guild.id, name: guild.name })),
            ),
          { concurrency: 4 },
        );
        return { guilds: result.sort((a, b) => a.name.localeCompare(b.name)) };
      }),
      isPostableChannel: (channelId) =>
        Effect.gen(function* () {
          const channel = yield* rest.getChannel(channelId);
          if (channel.type !== Discord.ChannelTypes.GuildText || !("guild_id" in channel) || !channel.guild_id) {
            return false;
          }
          const bot = yield* rest.getMyUser();
          return postable(channel, yield* accessFor(channel.guild_id, bot.id));
        }).pipe(Effect.catchTag("ErrorResponse", () => Effect.succeed(false))),
    };
  }),
);
