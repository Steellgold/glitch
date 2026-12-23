import { createCanvas, loadImage } from "@napi-rs/canvas";
import { Effect, Schema } from "effect";
import { fileURLToPath } from "node:url";

export class TrashStickerError extends Schema.TaggedError<TrashStickerError>()("TrashStickerError", { cause: Schema.Defect() }) {
  public override get message() {
    return this.cause instanceof Error ? this.cause.message : String(this.cause);
  }
}

// Frame of the template (512x512) and the box of its empty head, where the avatar goes:
const FRAME_SIZE = 512;
const HEAD = {
  x: 189,
  y: 159,
  width: 121,
  height: 115
};
const AVATAR_TIMEOUT = "5 seconds";

/** Draw an avatar in the head of the trash can template: the avatar goes under the can, so the paws and the rim stay in front of it */
export const buildTrashSticker = Effect.fn("buildTrashSticker")(function* (avatarUrl: string) {
  // Download the avatar with a timeout:
  const avatarBytes = yield* Effect.tryPromise({
    try: async (signal) => {
      const response = await fetch(avatarUrl, { signal });

      if (!response.ok) throw new Error(`Avatar request failed with status ${String(response.status)}`);

      return Buffer.from(await response.arrayBuffer());
    },
    catch: (cause) => new TrashStickerError({ cause })
  }).pipe(
    Effect.timeoutOrElse({
      duration: AVATAR_TIMEOUT,
      orElse: () => Effect.fail(new TrashStickerError({ cause: new Error("Avatar download timed out") }))
    })
  );

  // Fit the avatar into the head, cut it with the head mask, then put the template over it:
  return yield* Effect.tryPromise({
    try: async () => {
      const [avatar, mask, template] = await Promise.all([
        loadImage(avatarBytes),
        loadImage(fileURLToPath(new URL("./trash-head-mask.png", import.meta.url))),
        loadImage(fileURLToPath(new URL("./trash-template.png", import.meta.url)))
      ]);

      const head = createCanvas(FRAME_SIZE, FRAME_SIZE);
      const headContext = head.getContext("2d");
      headContext.drawImage(avatar, HEAD.x, HEAD.y, HEAD.width, HEAD.height);
      headContext.globalCompositeOperation = "destination-in";
      headContext.drawImage(mask, 0, 0);

      const sticker = createCanvas(FRAME_SIZE, FRAME_SIZE);
      const stickerContext = sticker.getContext("2d");
      stickerContext.drawImage(head, 0, 0);
      stickerContext.drawImage(template, 0, 0);
      return sticker.toBuffer("image/png");
    },
    catch: (cause) => new TrashStickerError({ cause })
  });
});
