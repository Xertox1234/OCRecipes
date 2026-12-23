import { createContext } from "react";
import type { WeekShopping } from "@/hooks/useShopForWeek";

/**
 * "Shop for it" on the week card. The new Coach home provides it, as the card
 * sits deep in the timeline's rows; null where the card only shows the week.
 */
export const ShopWeekContext = createContext<WeekShopping | null>(null);
