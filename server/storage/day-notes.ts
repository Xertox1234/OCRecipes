import { eq } from "drizzle-orm";
import { chatDaySummaries } from "@shared/schema";
import { db } from "../db";

/**
 * Deletes the words of every day note, also of one being written now. The
 * rows stay, so those days aren't written again from the chat.
 */
export async function forgetDayNotes(
  userId: string,
  executor: Pick<typeof db, "update"> = db,
): Promise<void> {
  await executor
    .update(chatDaySummaries)
    .set({ state: "deleted", text: null, updatedAt: new Date() })
    .where(eq(chatDaySummaries.userId, userId));
}
