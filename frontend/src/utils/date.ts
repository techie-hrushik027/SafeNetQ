const istFormatter = new Intl.DateTimeFormat('en-IN', {
  day: '2-digit',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: true,
  timeZone: 'Asia/Kolkata'
});

const istTimeFormatter = new Intl.DateTimeFormat('en-GB', {
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: 'Asia/Kolkata'
});

const istChartTooltipFormatter = new Intl.DateTimeFormat('en-GB', {
  day: '2-digit',
  month: 'short',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
  timeZone: 'Asia/Kolkata'
});

export function parseTelemetryTimestamp(value: unknown): number | null {
  if (value instanceof Date) {
    const time = value.getTime();
    return Number.isFinite(time) ? time : null;
  }
  if (typeof value === 'number') {
    if (!Number.isFinite(value)) return null;
    return value < 1_000_000_000_000 ? value * 1000 : value;
  }
  if (typeof value !== 'string' || value.trim() === '') return null;

  const timestamp = value.trim();
  if (/^\d+(?:\.\d+)?$/.test(timestamp)) {
    const numericValue = Number(timestamp);
    if (!Number.isFinite(numericValue)) return null;
    return numericValue < 1_000_000_000_000 ? numericValue * 1000 : numericValue;
  }

  const mysqlTimestamp = timestamp.match(
    /^(\d{4})-(\d{2})-(\d{2}) (\d{2}):(\d{2}):(\d{2})(?:\.(\d{1,3}))?$/
  );
  if (mysqlTimestamp) {
    const [, yearText, monthText, dayText, hourText, minuteText, secondText, fraction = '0'] = mysqlTimestamp;
    const parts = [yearText, monthText, dayText, hourText, minuteText, secondText].map(Number);
    const [year, month, day, hour, minute, second] = parts;
    const milliseconds = Number(fraction.padEnd(3, '0'));
    const time = Date.UTC(year, month - 1, day, hour, minute, second, milliseconds);
    const parsedDate = new Date(time);
    if (
      parsedDate.getUTCFullYear() !== year ||
      parsedDate.getUTCMonth() !== month - 1 ||
      parsedDate.getUTCDate() !== day ||
      parsedDate.getUTCHours() !== hour ||
      parsedDate.getUTCMinutes() !== minute ||
      parsedDate.getUTCSeconds() !== second
    ) return null;
    return time;
  }

  const parsed = Date.parse(timestamp);
  return Number.isFinite(parsed) ? parsed : null;
}

function formatElapsed(milliseconds: number): string {
  let seconds = Math.max(0, Math.floor(milliseconds / 1000));
  const days = Math.floor(seconds / 86_400);
  seconds %= 86_400;
  const hours = Math.floor(seconds / 3_600);
  seconds %= 3_600;
  const minutes = Math.floor(seconds / 60);
  seconds %= 60;

  if (days > 0) return `${days}d ${hours}h ${minutes}m`;
  if (hours > 0) return `${hours}h ${minutes}m ${seconds}s`;
  if (minutes > 0) return `${minutes}m ${seconds}s`;
  return `${seconds}s`;
}

export function formatOfflineSince(timestamp: number | null, now: number, knownEmpty = false): string {
  if (timestamp === null) {
    return knownEmpty ? 'No telemetry received' : 'Last telemetry timestamp unavailable';
  }
  if (!Number.isFinite(timestamp)) return 'Last telemetry timestamp unavailable';

  const dateText = istFormatter.format(new Date(timestamp))
    .replace(/\b(am|pm)\b/i, match => match.toUpperCase());
  return `Offline since ${dateText} IST • ${formatElapsed(now - timestamp)} ago`;
}

export function formatIstTimestamp(value: string | number | Date | null): string {
  if (value === null) return 'No telemetry received';
  const timestamp = parseTelemetryTimestamp(value);
  if (timestamp === null) return 'Timestamp unavailable';
  const dateText = istFormatter.format(new Date(timestamp))
    .replace(/\b(am|pm)\b/i, match => match.toUpperCase());
  return `${dateText} IST`;
}

export function formatIstTime(value: string | number | Date): string {
  const timestamp = parseTelemetryTimestamp(value);
  return timestamp === null ? '--:--:--' : istTimeFormatter.format(new Date(timestamp));
}

export function formatIstChartTimestamp(value: string | number | Date): string {
  const timestamp = parseTelemetryTimestamp(value);
  return timestamp === null
    ? 'Timestamp unavailable'
    : `${istChartTooltipFormatter.format(new Date(timestamp))} IST`;
}
