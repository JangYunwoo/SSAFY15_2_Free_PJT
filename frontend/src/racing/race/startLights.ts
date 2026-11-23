/** Seconds between the loading screen and the green light. */
export const COUNTDOWN = 5;

/** Only the final 3, 2, 1 are shown during the preparation window. */
export function startLightNumber(remaining: number): string {
  const number = Math.ceil(remaining - 1);
  return number >= 1 && number <= 3 ? String(number) : '';
}
