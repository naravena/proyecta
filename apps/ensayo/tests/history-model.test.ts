import { expect, test } from "bun:test";
import { toHistoryReferenceDate } from "../../shared-web/history-model.js";

test('fecha civil de Madrid cerca de medianoche y del cambio de hora', () => {
  const previousZone = process.env.TZ;
  process.env.TZ = "Europe/Madrid";
  try {
    for (const [instant, expected] of [
      ["2025-12-31T22:59:59Z", "2025-12-31"],
      ["2025-12-31T23:00:00Z", "2026-01-01"],
      ["2026-03-29T00:59:59Z", "2026-03-29"],
      ["2026-03-29T01:00:00Z", "2026-03-29"],
      ["2026-03-31T21:59:59Z", "2026-03-31"],
      ["2026-03-31T22:00:00Z", "2026-04-01"],
      ["2026-10-25T00:59:59Z", "2026-10-25"],
      ["2026-10-25T01:00:00Z", "2026-10-25"],
      ["2026-10-25T22:30:00Z", "2026-10-25"],
    ]) {
      expect(toHistoryReferenceDate(new Date(instant))).toBe(expected);
    }
  } finally {
    if (previousZone === undefined) delete process.env.TZ;
    else process.env.TZ = previousZone;
  }
});
