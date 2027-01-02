import {
  deleteAllInfosFromUserId,
  deleteAllOrphanTracks,
  deleteUser as dbDeleteUser,
} from "../database";
import { deleteUserData } from "../tunelore/deleteUserData";
import { longWriteDbLock } from "./lock";
import { logger } from "./logger";

export const deleteUser = async (userId: string) => {
  logger.info(`Deleting user ${userId}`);
  await longWriteDbLock.run(async () => {
    await deleteAllInfosFromUserId(userId);
    await deleteUserData(userId);
    await dbDeleteUser(userId);
    await deleteAllOrphanTracks();
  });
};
