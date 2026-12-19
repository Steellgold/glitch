import type { GuildBasedChannel, GuildMember } from "discord.js";
import { PermissionFlagsBits, PermissionsBitField } from "discord.js";

export const getDiscordChannelPermissions = (member: GuildMember, channel: GuildBasedChannel) => {
  // Resolve effective permissions and apply communication restrictions:
  const effective = new PermissionsBitField(channel.permissionsFor(member.id)?.bitfield);
  const { ViewChannel, ReadMessageHistory, Connect, SetVoiceChannelStatus } = PermissionFlagsBits;
  if (member.isCommunicationDisabled()) effective.remove(effective.bitfield & ~(ViewChannel | ReadMessageHistory));

  // Restrict voice permissions when the member cannot connect:
  if (channel.isVoiceBased() && !effective.has(Connect)) {
    const retained = ViewChannel | (member.voice.channelId === channel.id ? SetVoiceChannelStatus : 0n);
    effective.remove(effective.bitfield & ~retained);
  }

  return effective;
};
