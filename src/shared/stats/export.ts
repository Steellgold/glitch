type Row = Record<string, string | number | null>;

// Quote a CSV cell when it contains a separator, a quote or a line break:
const csvCell = (value: string | number | null): string => {
  if (value === null) return "";

  const text = String(value);
  return /[",\n\r]/u.test(text) ? `"${text.replaceAll('"', '""')}"` : text;
};

/** Format rows as CSV, with the keys of the first row as header (empty string when there is no row) */
export const toCsv = (rows: Row[]): string => {
  const [first] = rows;

  if (first === undefined) return "";

  const columns = Object.keys(first);
  return `${[
    columns.join(","),
    ...rows.map((row) => columns.map((column) => csvCell(row[column] ?? null)).join(","))
  ].join("\n")}\n`;
};

/** Format rows as pretty JSON */
export const toJson = (rows: Row[]): string => `${JSON.stringify(rows, null, 2)}\n`;
