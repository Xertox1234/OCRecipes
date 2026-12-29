/**
 * Whether a card's saved numbers need "As of the Coach's reply". Not on the
 * reply's own day, both "2026-12-28". Plan:
 * docs/superpowers/plans/2026-12-28-line-stage-4-the-cards.md, Task 2.
 */
export function sayAsOfReply(saidOn: string, today: string): boolean {
  return saidOn < today;
}
