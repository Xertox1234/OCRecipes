import AsyncStorage from "@react-native-async-storage/async-storage";
import { deleteAsync } from "expo-file-system/legacy";

import { logger } from "@/lib/logger";

/*
 * The pictures of what is being read. What was read is only in memory, but the
 * pictures are files: their names are written down, so the next start deletes
 * those of an app that was closed in the middle.
 */

const LEFT_KEY = "@ocrecipes/photo_jobs";

const kept = new Set<string>();

/** They are needed until `deletePictures`. */
export function keepPictures(uris: readonly string[]): void {
  uris.forEach((uri) => kept.add(uri));
  writeDown();
}

export function deletePictures(uris: readonly string[]): void {
  uris.forEach((uri) => {
    kept.delete(uri);
    remove(uri);
  });
  writeDown();
}

function remove(uri: string): void {
  // Best effort: one already gone is fine.
  deleteAsync(uri, { idempotent: true }).catch(() => {});
}

/** One after the other, so an older list never lands on a newer one. */
let writing: Promise<void> = Promise.resolve();

function writeDown(): void {
  writing = writing.then(async () => {
    try {
      await AsyncStorage.setItem(LEFT_KEY, JSON.stringify([...kept]));
    } catch (err) {
      logger.warn("Could not write down the pictures being read", err);
    }
  });
}

/** At start: the pictures of an app that was closed in the middle. */
export async function deleteLeftPictures(): Promise<void> {
  writing = writing.then(async () => {
    try {
      const saved: unknown = JSON.parse(
        (await AsyncStorage.getItem(LEFT_KEY)) ?? "[]",
      );
      if (!Array.isArray(saved)) return;
      saved
        .filter((uri): uri is string => typeof uri === "string")
        .filter((uri) => !kept.has(uri))
        .forEach(remove);
    } catch (err) {
      logger.warn("Could not delete the pictures left behind", err);
    }
  });
  writeDown();
  await writing;
}
