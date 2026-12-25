/**
 * The card eval's day: Wednesday 10 February 2027, half past three in Phoenix
 * (no clock changes). Not a date the Coach's prompt uses in its examples, so
 * one copied from there shows.
 */
export const EVAL_TZ = "America/Phoenix";
export const EVAL_NOW = new Date("2027-02-10T22:30:00Z");
export const EVAL_TODAY = "2027-02-10";

export { startClockAt } from "../../../shared/lib/moved-clock";
