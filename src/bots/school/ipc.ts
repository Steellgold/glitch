import { Schema } from "effect";

/** Orders the supervisor sends to an NPC process (every order has an id, answered by a "reply" event) */
export const Order = Schema.Union([
  // Write a message (and attach image files) in a channel, taking one turn in each charter scope:
  Schema.Struct({
    type: Schema.Literal("say"),
    id: Schema.String,
    channelId: Schema.String,
    text: Schema.String,
    files: Schema.Array(Schema.String),
    scopeIds: Schema.Array(Schema.String)
  }),
  // Play an audio clip in the voice channel the NPC joined, taking one turn in a scope; the reply comes when the clip ends:
  Schema.Struct({
    type: Schema.Literal("play"),
    id: Schema.String,
    file: Schema.String,
    scopeId: Schema.String
  }),
  // Open the course thread in the course channel (the teacher only); the reply holds the thread ID:
  Schema.Struct({
    type: Schema.Literal("createThread"),
    id: Schema.String,
    name: Schema.String
  }),
  // Draw an existing voice room of the audio category where the bots fit, or check the room a human chose (the teacher only); the reply holds its ID, or "none":
  Schema.Struct({
    type: Schema.Literal("courseRoom"),
    id: Schema.String,
    botsNeeded: Schema.Number,
    forcedRoomId: Schema.optionalKey(Schema.String)
  }),
  // Read the messages humans wrote in a channel after the given message (the teacher only); the reply holds a JSON list of texts:
  Schema.Struct({
    type: Schema.Literal("readHumanMessages"),
    id: Schema.String,
    channelId: Schema.String,
    afterMessageId: Schema.optionalKey(Schema.String)
  }),
  // Set the status of a voice channel of an authorized category, or clear it with an empty text (the teacher only):
  Schema.Struct({
    type: Schema.Literal("setVoiceStatus"),
    id: Schema.String,
    channelId: Schema.String,
    status: Schema.String
  }),
  Schema.Struct({
    type: Schema.Literal("join"),
    id: Schema.String,
    channelId: Schema.String
  }),
  Schema.Struct({
    type: Schema.Literal("leave"),
    id: Schema.String
  })
]);

export type Order = typeof Order.Type;

/** Events an NPC process sends to the supervisor */
export const NpcEvent = Schema.Union([
  Schema.Struct({
    type: Schema.Literal("ready"),
    npcId: Schema.String
  }),
  Schema.Struct({
    type: Schema.Literal("reply"),
    id: Schema.String,
    ok: Schema.Boolean,
    data: Schema.optionalKey(Schema.String),
    error: Schema.optionalKey(Schema.String)
  }),
  // A human asked the teacher for a course now (the subject and the voice room are whatever the human asked for, if anything):
  Schema.Struct({
    type: Schema.Literal("requestCourse"),
    subject: Schema.optionalKey(Schema.String),
    roomId: Schema.optionalKey(Schema.String)
  })
]);

export type NpcEvent = typeof NpcEvent.Type;
