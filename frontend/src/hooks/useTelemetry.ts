import { useState, useEffect, useCallback, useRef } from 'react';
import { io } from 'socket.io-client';
import type { CommandResult, DetectorMetrics, DetectorState, DeviceMessage, FaultLog, HifMetrics, MetricData, PzemMetrics, TelemetryPoint } from '../types/dashboard';
import { parseTelemetryTimestamp } from '../utils/date';

const configuredApiUrl = import.meta.env.VITE_API_URL?.trim();
const apiUrl = configuredApiUrl ? configuredApiUrl.replace(/\/+$/, '') : window.location.origin;
const socket = io(apiUrl, { reconnection: true, transports: ['websocket', 'polling'] });

const fetchUncached = (path: 'faults' | 'health', options: RequestInit = {}) =>
  fetch(`${apiUrl}/api/${path}?_=${Date.now()}`, { ...options, cache: 'no-store' });

const metric = (label: string, unit = ''): MetricData => ({ label, value: 0, unit, history: [] });
const clearMetric = (data: MetricData): MetricData => ({ ...data, value: 0, history: [] });
const append = (old: MetricData, value: number | undefined, time: string, fresh: boolean): MetricData => {
  if (value === undefined || !fresh) return old;
  return {
    ...old,
    value,
    history: [...old.history, { val: value, time }].slice(-50)
  };
};
const readNumber = (...values: unknown[]): number | undefined => {
  for (const value of values) {
    if (value === undefined || value === null || value === '') continue;
    if (typeof value === 'number' && Number.isFinite(value)) return value;
    if (typeof value === 'string') {
      const parsed = Number(value);
      if (Number.isFinite(parsed)) return parsed;
    }
  }
  return undefined;
};
const normalizeState = (state: unknown): DetectorState => {
  const normalized = String(state ?? 'UNKNOWN').trim().toUpperCase().replaceAll('_', ' ');
  return (['NO LOAD', 'SETTLE', 'LEARN', 'ARMED', 'UNSTABLE'] as string[]).includes(normalized)
    ? normalized as DetectorState
    : 'UNKNOWN';
};
const mapFault = (log: any): FaultLog => ({
  id: Number(log.id) || Date.now(),
  timestamp: String(log.timestamp ?? new Date().toISOString()),
  type: log.fault_type ?? 'HIF',
  rmsCurrent: Number(log.rms_current_amps ?? log.peak_current_amps ?? log.current_amps ?? 0),
  crestFactor: Number(log.cf ?? log.crest_factor ?? 0),
  diDt: Number(log.edge ?? log.di_dt ?? 0),
  score: Number(log.score ?? 0),
  cusum: Number(log.cusum ?? 0),
  jitter: Number(log.jitter ?? 0),
  actionTaken: String(log.action_taken ?? '')
});

export function useTelemetry() {
  const [isConnected, setIsConnected] = useState(socket.connected);
  const [mqttConnected, setMqttConnected] = useState(false);
  const [databaseConnected, setDatabaseConnected] = useState(false);
  const [lastTelemetryAt, setLastTelemetryAt] = useState<number | null>(null);
  const [onlineSince, setOnlineSince] = useState<number | null>(null);
  const [now, setNow] = useState(() => Date.now());
  const [reportedDeviceOnline, setReportedDeviceOnline] = useState<boolean | null>(null);
  const [hasBeenOnline, setHasBeenOnline] = useState(false);
  const [telemetryStatusKnown, setTelemetryStatusKnown] = useState(false);
  const [hasReceivedTelemetry, setHasReceivedTelemetry] = useState(false);
  const [telemetryHistoryKnownEmpty, setTelemetryHistoryKnownEmpty] = useState(false);
  const [logsError, setLogsError] = useState('');
  const [logs, setLogs] = useState<FaultLog[]>([]);
  const [deviceMessages, setDeviceMessages] = useState<DeviceMessage[]>([]);
  const [commandResult, setCommandResult] = useState<CommandResult | null>(null);
  const previousDatabaseStatus = useRef(false);
  const previousDeviceOnline = useRef<boolean | null>(null);
  const [detectorState, setDetectorState] = useState<DetectorState>('UNKNOWN');
  const [tripReason, setTripReason] = useState('none');
  const [relayState, setRelayState] = useState(false);
  const [rmsHistory, setRmsHistory] = useState<TelemetryPoint[]>([]);
  const [pzemData, setPzemData] = useState<PzemMetrics>({
    voltage: metric('Voltage', 'V'), current: metric('Current', 'A'), realPower: metric('Real Power', 'W'),
    energy: metric('Energy', 'kWh'), frequency: metric('Frequency', 'Hz'), powerFactor: metric('Power Factor')
  });
  const [hifData, setHifData] = useState<HifMetrics>({
    crestFactor: metric('Crest Factor'), asymmetry: metric('Asymmetry'), width: metric('Width'), edge: metric('Edge / di-dt'),
    roughness: metric('Roughness'), shapeShift: metric('Shape Shift'), peakCv: metric('Peak CV'),
    widthCv: metric('Width CV'), jitter: metric('Jitter')
  });
  const [detectorData, setDetectorData] = useState<DetectorMetrics>({
    score: metric('Score'), cusum: metric('CUSUM'), hits: metric('Hits', '/ 24')
  });

  const refreshFaults = useCallback(async () => {
    try {
      const response = await fetchUncached('faults');
      if (response.status === 503) {
        setLogsError('MySQL is unavailable; fault events cannot be saved.');
        return;
      }
      if (!response.ok) throw new Error(`Fault API returned HTTP ${response.status}`);
      const data: unknown = await response.json();
      if (!Array.isArray(data)) throw new Error('Fault API returned an unexpected response');
      setLogs(data.map(mapFault));
      setLogsError('');
    } catch {
      setLogsError('Could not load saved fault logs from the bridge.');
    }
  }, []);

  const refreshHealth = useCallback(async () => {
    try {
      const response = await fetchUncached('health', { signal: AbortSignal.timeout(3000) });
      if (!response.ok) throw new Error(`Health API returned HTTP ${response.status}`);
      const data = await response.json();
      setMqttConnected(Boolean(data.mqtt));
      setDatabaseConnected(Boolean(data.database));
      const timestamps = [data.lastTelemetryAt, data.databaseLastTelemetryAt]
        .map(parseTelemetryTimestamp)
        .filter((timestamp): timestamp is number => timestamp !== null);
      const healthOnline = typeof data.isDeviceOnline === 'boolean'
        ? data.isDeviceOnline
        : typeof data.deviceOnline === 'boolean' ? data.deviceOnline : null;
      if (healthOnline !== null) {
        setReportedDeviceOnline(healthOnline);
        if (healthOnline) setHasBeenOnline(true);
        const onlineSinceTimestamp = parseTelemetryTimestamp(data.onlineSince);
        setOnlineSince(healthOnline ? onlineSinceTimestamp : null);
        setTelemetryStatusKnown(true);
      }
      if (timestamps.length > 0 || data.databaseTelemetryTimestampAvailable === true) {
        setTelemetryStatusKnown(true);
      }
      const hasTelemetry = Boolean(data.hasTelemetry) || timestamps.length > 0;
      if (hasTelemetry) {
        setHasReceivedTelemetry(true);
        setTelemetryHistoryKnownEmpty(false);
      } else {
        setTelemetryHistoryKnownEmpty(
          data.databaseTelemetryTimestampAvailable === true && data.hasTelemetry === false
        );
      }
      if (timestamps.length > 0) {
        const latestTimestamp = Math.min(Math.max(...timestamps), Date.now());
        setLastTelemetryAt(previous => previous === null ? latestTimestamp : Math.max(previous, latestTimestamp));
        setNow(Date.now());
      }
      if (data.database && !previousDatabaseStatus.current) void refreshFaults();
      previousDatabaseStatus.current = Boolean(data.database);
    } catch {
      setMqttConnected(false);
      setDatabaseConnected(false);
      previousDatabaseStatus.current = false;
    }
  }, [refreshFaults]);

  useEffect(() => {
    const recordTelemetryTime = (value: unknown, online?: boolean) => {
      const timestamp = parseTelemetryTimestamp(value);
      if (timestamp === null) return;
      const receivedAt = Math.min(timestamp, Date.now());
      setLastTelemetryAt(previous => previous === null ? receivedAt : Math.max(previous, receivedAt));
      setReportedDeviceOnline(online ?? Date.now() - receivedAt < 10_000);
      setTelemetryStatusKnown(true);
      setHasReceivedTelemetry(true);
      setTelemetryHistoryKnownEmpty(false);
      setNow(Date.now());
    };
    const handleConnect = () => {
      setIsConnected(true);
      void refreshFaults();
      void refreshHealth();
    };
    const handleDisconnect = () => setIsConnected(false);
    const handleTelemetry = (data: any) => {
      if (!data || typeof data !== 'object') return;
      const t = data.telemetry ?? data;
      if (!t || typeof t !== 'object') return;
      const packetReceivedAt = Date.now();
      const receivedAt = parseTelemetryTimestamp(data._receivedAt);
      const isFreshPacket = receivedAt === null ||
        (receivedAt <= packetReceivedAt && packetReceivedAt - receivedAt < 10_000);
      const timestamp = parseTelemetryTimestamp(t.timestamp ?? data.timestamp ?? data._receivedAt) ?? packetReceivedAt;
      const stamp = new Date(timestamp).toISOString();
      const voltage = readNumber(t.V, t.voltage);
      const current = readNumber(t.I, t.rms_current, t.current_rms, t.currentRms);
      const realPower = readNumber(t.P, t.real_power, t.realPower);
      const energy = readNumber(t.E, t.energy);
      const frequency = readNumber(t.F, t.frequency);
      const powerFactor = readNumber(t.PF, t.power_factor, t.powerFactor);
      if ([voltage, current, realPower, energy, frequency, powerFactor].some(value => value !== undefined)) {
        recordTelemetryTime(data._receivedAt ?? data.timestamp ?? packetReceivedAt);
        if (isFreshPacket) setHasBeenOnline(true);
      }
      const rawState = t.State ?? t.state;
      const rawTripReason = t.TripReason ?? t.trip_reason;
      setDetectorState(normalizeState(rawState));
      if (rawTripReason !== undefined && rawTripReason !== null) setTripReason(String(rawTripReason));
      setRelayState(Boolean(readNumber(t.Load, t.load, data.relay_state) ?? (t.Load === true)));
      if (current !== undefined && isFreshPacket) {
        setRmsHistory(prev => [...prev, { timestamp: stamp, rmsCurrent: current }].slice(-50));
      }
      setPzemData(prev => ({
        voltage: append(prev.voltage, voltage, stamp, isFreshPacket),
        current: append(prev.current, current, stamp, isFreshPacket),
        realPower: append(prev.realPower, realPower, stamp, isFreshPacket),
        energy: append(prev.energy, energy, stamp, isFreshPacket),
        frequency: append(prev.frequency, frequency, stamp, isFreshPacket),
        powerFactor: append(prev.powerFactor, powerFactor, stamp, isFreshPacket)
      }));
      setHifData(prev => ({
        crestFactor: append(prev.crestFactor, readNumber(t.CF, t.crest_factor, t.crestFactor), stamp, isFreshPacket),
        asymmetry: append(prev.asymmetry, readNumber(t.Asym, t.asymmetry), stamp, isFreshPacket),
        width: append(prev.width, readNumber(t.Wid, t.width), stamp, isFreshPacket),
        edge: append(prev.edge, readNumber(t.Edge, t.edge, t.di_dt, t.diDt), stamp, isFreshPacket),
        roughness: append(prev.roughness, readNumber(t.Rough, t.roughness), stamp, isFreshPacket),
        shapeShift: append(prev.shapeShift, readNumber(t.Shape, t.shape), stamp, isFreshPacket),
        peakCv: append(prev.peakCv, readNumber(t.PkCV, t.peak_cv), stamp, isFreshPacket),
        widthCv: append(prev.widthCv, readNumber(t.WdCV, t.width_cv), stamp, isFreshPacket),
        jitter: append(prev.jitter, readNumber(t.Jit, t.jitter), stamp, isFreshPacket)
      }));
      setDetectorData(prev => ({
        score: append(prev.score, readNumber(t.Score, t.score), stamp, isFreshPacket),
        cusum: append(prev.cusum, readNumber(t.Cusum, t.cusum), stamp, isFreshPacket),
        hits: append(prev.hits, readNumber(t.Hits, t.hits), stamp, isFreshPacket)
      }));
    };
    const handleFaultLogged = (row: any) => {
      const fault = mapFault(row);
      setLogs(prev => [fault, ...prev.filter(item => item.id !== fault.id)].slice(0, 100));
      setLogsError('');
    };
    const handleDeviceMessage = (event: DeviceMessage) => {
      setDeviceMessages(prev => [event, ...prev.filter(item => item.id !== event.id)].slice(0, 80));
    };
    const handleCommandResult = (result: CommandResult) => setCommandResult(result);
    const handleFaultLogError = (result: { error?: string }) => setLogsError(result.error || 'Fault log save failed.');
    const handleDeviceStatus = (status: { online?: boolean; onlineSince?: string | null; lastSeen?: string | number | null }) => {
      if (typeof status.online === 'boolean') {
        setReportedDeviceOnline(status.online);
        if (status.online) setHasBeenOnline(true);
        setOnlineSince(status.online ? parseTelemetryTimestamp(status.onlineSince) : null);
      }
      recordTelemetryTime(status.lastSeen, status.online);
    };

    socket.on('connect', handleConnect);
    socket.on('disconnect', handleDisconnect);
    socket.on('telemetry_update', handleTelemetry);
    socket.on('fault_logged', handleFaultLogged);
    socket.on('device_message', handleDeviceMessage);
    socket.on('command_result', handleCommandResult);
    socket.on('fault_log_error', handleFaultLogError);
    socket.on('device_status', handleDeviceStatus);
    if (socket.connected) handleConnect();
    void refreshFaults();
    void refreshHealth();
    const healthTimer = window.setInterval(() => void refreshHealth(), 5000);

    return () => {
      window.clearInterval(healthTimer);
      socket.off('connect', handleConnect);
      socket.off('disconnect', handleDisconnect);
      socket.off('telemetry_update', handleTelemetry);
      socket.off('fault_logged', handleFaultLogged);
      socket.off('device_message', handleDeviceMessage);
      socket.off('command_result', handleCommandResult);
      socket.off('fault_log_error', handleFaultLogError);
      socket.off('device_status', handleDeviceStatus);
    };
  }, [refreshFaults, refreshHealth]);

  useEffect(() => {
    const timer = window.setInterval(() => setNow(Date.now()), 1000);
    return () => window.clearInterval(timer);
  }, []);

  const telemetryExpired = lastTelemetryAt !== null && now - lastTelemetryAt >= 10_000;
  const deviceOnline = telemetryExpired
    ? false
    : reportedDeviceOnline ?? (lastTelemetryAt !== null ? true : telemetryStatusKnown ? false : null);
  const noTelemetryReceived = telemetryHistoryKnownEmpty && !hasReceivedTelemetry;
  const offlineAlertAt = hasBeenOnline && deviceOnline === false ? lastTelemetryAt : null;

  useEffect(() => {
    const wentOffline = previousDeviceOnline.current === true && deviceOnline === false;
    if (deviceOnline !== null) previousDeviceOnline.current = deviceOnline;
    if (!wentOffline) return;

    setRmsHistory([]);
    setPzemData(previous => ({
      voltage: clearMetric(previous.voltage),
      current: clearMetric(previous.current),
      realPower: clearMetric(previous.realPower),
      energy: clearMetric(previous.energy),
      frequency: clearMetric(previous.frequency),
      powerFactor: clearMetric(previous.powerFactor)
    }));
    setHifData(previous => ({
      crestFactor: clearMetric(previous.crestFactor),
      asymmetry: clearMetric(previous.asymmetry),
      width: clearMetric(previous.width),
      edge: clearMetric(previous.edge),
      roughness: clearMetric(previous.roughness),
      shapeShift: clearMetric(previous.shapeShift),
      peakCv: clearMetric(previous.peakCv),
      widthCv: clearMetric(previous.widthCv),
      jitter: clearMetric(previous.jitter)
    }));
    setDetectorData(previous => ({
      score: clearMetric(previous.score),
      cusum: clearMetric(previous.cusum),
      hits: clearMetric(previous.hits)
    }));
  }, [deviceOnline]);

  const sendCommand = useCallback((command: string) => {
    setCommandResult(null);
    socket.emit('device_command', { command });
  }, []);

  return {
    isConnected, mqttConnected, databaseConnected, logsError, logs, deviceMessages, commandResult,
    deviceOnline, onlineSince, lastTelemetryAt, offlineAlertAt, now, noTelemetryReceived,
    detectorState, tripReason, relayState, rmsHistory, pzemData, hifData, detectorData, sendCommand
  };
}
