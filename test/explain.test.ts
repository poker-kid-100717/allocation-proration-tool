import { describe, expect, it } from "vitest";
import { explainProration, prorate, type ProrationInput } from "../src/lib/prorate";

const sample: ProrationInput = {
  allocation_amount: 100,
  investor_amounts: [
    { name: "Investor A", requested_amount: 100, average_amount: 95 },
    { name: "Investor B", requested_amount: 2, average_amount: 1 },
    { name: "Investor C", requested_amount: 1, average_amount: 4 },
  ],
};

describe("explainProration", () => {
  it("records the capping rounds for the $100 sample", () => {
    const e = explainProration(sample);
    expect(e.fullyFunded).toBe(false);
    expect(e.rounds).toHaveLength(2);
    // Round 1: C's share (100 × 4/100 = 4) exceeds its request of 1, so C is capped at 1.
    const r1 = e.rounds[0];
    expect(r1.remaining).toBe(100);
    expect(r1.totalAverage).toBe(100);
    expect(r1.shares.find((s) => s.name === "Investor C")).toMatchObject({ share: 4, capped: true });
    expect(r1.shares.filter((s) => s.capped).map((s) => s.name)).toEqual(["Investor C"]);
    // Round 2: 99 left, split 95:1 between A and B; nobody exceeds their request.
    const r2 = e.rounds[1];
    expect(r2.remaining).toBe(99);
    expect(r2.totalAverage).toBe(96);
    expect(r2.shares.find((s) => s.name === "Investor A")?.share).toBeCloseTo(97.96875, 9);
    expect(r2.shares.find((s) => s.name === "Investor B")?.share).toBeCloseTo(1.03125, 9);
    expect(r2.shares.every((s) => !s.capped)).toBe(true);
  });

  it("always agrees with prorate", () => {
    const cases: ProrationInput[] = [
      sample,
      { allocation_amount: 200, investor_amounts: sample.investor_amounts },
      { allocation_amount: 100, investor_amounts: [{ name: "A", requested_amount: 100, average_amount: 100 }, { name: "B", requested_amount: 25, average_amount: 25 }] },
      { allocation_amount: 50, investor_amounts: [{ name: "A", requested_amount: 30, average_amount: 0 }, { name: "B", requested_amount: 30, average_amount: 0 }] },
      { allocation_amount: 0, investor_amounts: [{ name: "A", requested_amount: 10, average_amount: 1 }] },
    ];
    for (const c of cases) expect({ ...explainProration(c).result }).toEqual({ ...prorate(c) });
  });

  it("reports fully funded requests without rounds", () => {
    const e = explainProration({ allocation_amount: 200, investor_amounts: sample.investor_amounts });
    expect(e.fullyFunded).toBe(true);
    expect(e.rounds).toHaveLength(0);
  });
});
