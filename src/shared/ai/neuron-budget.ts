const DAY_MS = 24 * 60 * 60 * 1000;

/** Track the neurons spent per UTC day (Cloudflare resets its free allocation at 00:00 UTC) against a daily cap */
export const createNeuronBudget = (dailyCap: number, now = 0, alreadySpent = 0) => {
  // Start from what was already spent today (restored from the statistics after a restart):
  let currentDay = Math.floor(now / DAY_MS);
  let spent = alreadySpent;

  // Start a fresh count when the UTC day changes:
  const rollOver = (now: number) => {
    const today = Math.floor(now / DAY_MS);

    if (today === currentDay) return;

    currentDay = today;
    spent = 0;
  };

  return {
    /** Reserve neurons before a call, or refuse when they would push the day over the cap */
    reserve: (now: number, neurons: number): boolean => {
      rollOver(now);

      if (spent + neurons > dailyCap) return false;

      spent += neurons;
      return true;
    },
    /** Replace a reservation by the real cost once the call finished (or release it with a cost of 0) */
    settle: (now: number, reserved: number, actual: number) => {
      rollOver(now);
      spent = Math.max(0, spent - reserved + actual);
    },
    /** True while at least one neuron is left under the cap */
    hasRoom: (now: number): boolean => {
      rollOver(now);
      return spent < dailyCap;
    }
  };
};
