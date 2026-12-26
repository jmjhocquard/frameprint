/** The fewest columns at which all pictures fit on the sheet, so that they are as large as can be. */
export function columnsFor(count: number, aspect: number, width: number, height: number): number {
  let columns = 1;
  while (Math.ceil(count / columns) * (width / columns / aspect) > height) columns++;
  return columns;
}
