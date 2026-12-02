// web/ui-c/kit-number.ts -- the kit's one "is this run a number" test (story 3.5). The comma form wins: list money and shop
// amounts may carry thousands separators, while the sheets only count plain numbers. The two old copies in lists.ts and sheets.ts
// stay until their screens move (story Boundaries); kit-parts.ts imports this one helper and keeps no copy of its own.

/** Is the run a number: "123" and "1,234" are; "12 BIT", "" and "--" are not. */
export const isNum = (t: string | undefined): boolean => /^[0-9][0-9,]*$/.test(String(t ?? "").trim());
