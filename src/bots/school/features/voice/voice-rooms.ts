import { Effect, Random } from "effect";

/** What the school knows about an existing voice channel */
export type VoiceRoom = {
  readonly id: string;
  readonly categoryId: string | null;
  readonly isAfk: boolean;
  /** 0 means no limit */
  readonly userLimit: number;
  readonly members: number;
  readonly canView: boolean;
  readonly canConnect: boolean;
  readonly canSpeak: boolean;
};

// Seats kept free for humans who want to listen:
const HUMAN_SEATS = 2;

/** Existing voice channels where every participating bot fits, in an authorized category, never the AFK channel */
export const eligibleVoiceRooms = (
  rooms: readonly VoiceRoom[],
  options: {
    authorizedCategories: readonly string[];
    botsNeeded: number;
  }
) =>
  rooms.filter((room) => {
    if (room.isAfk || !room.canView || !room.canConnect || !room.canSpeak) return false;
    if (room.categoryId === null || !options.authorizedCategories.includes(room.categoryId)) return false;

    return room.userLimit === 0 || room.userLimit - room.members >= options.botsNeeded + HUMAN_SEATS;
  });

/** Draw one eligible room at random (undefined when none fits: the course is skipped, never a new channel) */
export const pickVoiceRoom = Effect.fn("pickVoiceRoom")(function* (
  rooms: readonly VoiceRoom[],
  options: {
    authorizedCategories: readonly string[];
    botsNeeded: number;
  }
) {
  const eligible = eligibleVoiceRooms(rooms, options);

  if (eligible.length === 0) return undefined;

  return eligible[yield* Random.nextIntBetween(0, eligible.length, { halfOpen: true })];
});
