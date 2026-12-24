/**
 * Creates or replaces the classroom screen of one room and prints its link once (REQ-M1-05):
 *   pnpm --filter @campus/m1-seat screen-link LIB-301
 * The key is shown only here and stored hashed. Running it again for the same room makes the
 * old link and its codes stop working, which is how a leaked link is revoked.
 */
import { PrismaClient } from "../generated/prisma";
import { hashScreenKey, randomToken, screenPath } from "./check-in/check-in-code";

const prisma = new PrismaClient();

async function main(code: string | undefined): Promise<number> {
  if (!code) {
    console.error("usage: screen-link <room code>, for example: screen-link LIB-301");
    return 2;
  }
  const room = await prisma.room.findUnique({ where: { code } });
  if (!room) {
    console.error(`no room with code ${code}`);
    return 1;
  }
  const key = randomToken();
  const screen = { keyHash: hashScreenKey(key), secret: randomToken() };
  await prisma.roomScreen.upsert({
    where: { roomId: room.id },
    create: { roomId: room.id, ...screen },
    update: screen,
  });
  console.info(`${room.name}（${room.code}）的屏幕链接，只显示这一次，请直接在教室屏幕上打开：`);
  console.info(screenPath(room.id, key));
  return 0;
}

main(process.argv[2])
  .then((exitCode) => {
    process.exitCode = exitCode;
  })
  .catch((error: unknown) => {
    console.error("screen-link failed", error);
    process.exitCode = 1;
  })
  .finally(() => prisma.$disconnect());
