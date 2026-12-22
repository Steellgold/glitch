import { createNeuronBudget } from "./neuron-budget";
import { describe, expect, it } from "vitest";

const day = 24 * 60 * 60 * 1000;

describe("createNeuronBudget", () => {
  it("refuses a reservation that would exceed the daily cap", () => {
    const budget = createNeuronBudget(100);
    expect(budget.reserve(0, 60)).toBe(true);
    expect(budget.reserve(0, 41)).toBe(false);
    expect(budget.reserve(0, 40)).toBe(true);
    expect(budget.hasRoom(0)).toBe(false);
  });

  it("replaces a reservation by the real cost", () => {
    const budget = createNeuronBudget(100);
    budget.reserve(0, 80);
    budget.settle(0, 80, 10);
    expect(budget.reserve(0, 90)).toBe(true);
  });

  it("releases a reservation when the call failed", () => {
    const budget = createNeuronBudget(100);
    budget.reserve(0, 100);
    budget.settle(0, 100, 0);
    expect(budget.hasRoom(0)).toBe(true);
  });

  it("starts from what was already spent today", () => {
    const budget = createNeuronBudget(100, day + 5, 90);
    expect(budget.reserve(day + 5, 11)).toBe(false);
    expect(budget.reserve(day + 5, 10)).toBe(true);
    expect(budget.hasRoom(2 * day)).toBe(true);
  });

  it("starts from zero at the next UTC day", () => {
    const budget = createNeuronBudget(100);
    budget.reserve(day + 1, 100);
    expect(budget.hasRoom(day + 2)).toBe(false);
    expect(budget.hasRoom(2 * day)).toBe(true);
  });
});
