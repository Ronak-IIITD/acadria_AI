const MAX_TEXT = 100_000;

// Consume one field at a time so neither a wide row nor repeated headers can
// expand a small file into an unbounded array of strings.
export async function tableToText(file: File): Promise<string> {
  if (file.size > 400_000) throw new Error('Split the table into files of 400 KB or less.');
  const bytes = await file.arrayBuffer();
  let text: string;
  try {
    text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
  } catch {
    throw new Error('Export the table as UTF-8 and try again.');
  }
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f]/.test(text)) throw new Error('Remove binary data from this table.');
  text = text.replace(/\r\n?/g, '\n');
  const delimiter = /\.tsv$/i.test(file.name) ? '\t' : ',';
  const badQuotes = new Error('Check the quotes around table values.');
  let headers: string[] = [];
  let row: string[] = [];
  let field = '';
  let quoted = false;
  let closed = false;
  let record = 1;
  let output = '';
  for (let i = 0; i <= text.length; i++) {
    const char = text[i];
    if (quoted) {
      if (char === undefined) throw badQuotes;
      if (char === '"' && text[i + 1] === '"') {
        field += '"';
        i++;
      } else if (char === '"') quoted = false, closed = true;
      else field += char;
    } else if (char === delimiter || char === '\n' || char === undefined) {
      row.push(field);
      field = '';
      closed = false;
      if (row.length > 100) throw new Error('Split the table into groups of at most 100 columns.');
      if (char === delimiter) continue;
      if (row.length === 1 && !row[0].trim()) {
        row = [];
        continue;
      }
      if (!headers.length) {
        headers = row.map(value => value.trim());
        if (headers.length < 2 || headers.includes('') || new Set(headers).size !== headers.length) {
          throw new Error('Use at least two columns with distinct names in the first row.');
        }
      } else {
        if (row.length !== headers.length) throw new Error(`Check the number of columns in row ${record}.`);
        if (record > 5001) throw new Error('Split the table into files of at most 5,000 data rows.');
        const values = row.map((value, column) => `${headers[column]}: ${value}`).join('\n');
        output += `Row ${record}\n${values}\n\n`;
        if (output.length > MAX_TEXT) throw new Error('Split the table so converted text fits 100,000 characters.');
      }
      row = [];
      record++;
    } else if (closed) throw badQuotes;
    else if (char === '"') {
      if (field) throw badQuotes;
      quoted = true;
    } else field += char;
  }
  if (!output) throw new Error('Include a header and at least one data row.');
  return output;
}
