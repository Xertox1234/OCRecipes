import { createContext } from "react";

/**
 * "Try again" for the one card a reply came with. `CoachHomeReply` fills it,
 * as it alone knows whether something from the reply was kept. Undefined
 * where the reply can't be asked again, or has another card to lose.
 */
export const ReplyRetryContext = createContext<(() => void) | undefined>(
  undefined,
);
