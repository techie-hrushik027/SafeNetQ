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

export function formatIstTimestamp(value: string | number | Date | null): string {
  if (value === null) return 'No telemetry received';
  const date = value instanceof Date ? value : new Date(value);
  if (Number.isNaN(date.getTime())) return 'Invalid timestamp';

  return `${istFormatter.format(date).replace(/([ap]m)$/i, match => match.toUpperCase())} IST`;
}
