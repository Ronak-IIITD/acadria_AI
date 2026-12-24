// RFC 5545: fold lines at 75 UTF-8 octets without splitting a code point.
function fold(line: string) {
  const encoder = new TextEncoder();
  let result = '';
  let bytes = 0;
  for (const char of line) {
    const size = encoder.encode(char).length;
    if (bytes + size > 75) {
      result += '\r\n ';
      bytes = 1;
    }
    result += char;
    bytes += size;
  }
  return result;
}

export function examCalendar(id: string, name: string, date: string) {
  if (!/^[\w-]{1,64}$/.test(id) || !/^\d{4}-\d\d-\d\d$/.test(date)) return '';
  const day = new Date(date);
  if (!Number.isFinite(day.getTime()) || !day.toISOString().startsWith(date)) return '';
  const title = name.replace(/[\\;,]/g, '\\$&').replace(/\r\n?|\n/g, '\\n').replace(/[\x00-\x1f\x7f]/g, '');
  const stamp = new Date().toISOString().replace(/[-:]/g, '').replace(/\.\d{3}Z$/, 'Z');
  return ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Acadira//Study spaces//EN',
    'BEGIN:VEVENT', `UID:${id}@acadira.invalid`, `DTSTAMP:${stamp}`,
    `DTSTART;VALUE=DATE:${date.replaceAll('-', '')}`, 'DURATION:P1D',
    fold(`SUMMARY:Exam: ${title}`), 'END:VEVENT', 'END:VCALENDAR', ''].join('\r\n');
}
