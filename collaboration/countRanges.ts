// Only the index of a range goes over the wire. Keep existing indices stable.
export const countRanges = [
  [0, 0],
  [1, 3],
  [4, 9],
  [10, 24],
  [25, 49],
  [50, null],
] as const;
