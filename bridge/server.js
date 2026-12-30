require('dotenv').config();
const express = require('express');
const http = require('http');
const { Server } = require('socket.io');
const mqtt = require('mqtt');
const mysql = require('mysql2');
const cors = require('cors');
const fs = require('fs');
const path = require('path');
const { faultFrom } = require('./fault_detection');
const app = express();
app.set('etag', false);
app.use(cors());
app.use(express.json());
const server = http.createServer(app);
const io = new Server(server, { cors: { origin: '*' } });

let db = null;
let databaseConnected = false;
let databaseRetryTimer = null;
const parsedRetentionDays = Number.parseInt(process.env.TELEMETRY_RETENTION_DAYS || '30', 10);
const telemetryRetentionDays = Number.isSafeInteger(parsedRetentionDays) && parsedRetentionDays > 0
    ? parsedRetentionDays
    : 30;

function connectDatabase() {
    if (databaseRetryTimer) {
        clearTimeout(databaseRetryTimer);
        databaseRetryTimer = null;
    }
    const dbName = process.env.DB_NAME || 'safenetq_db';
    db = mysql.createConnection({
        host: process.env.DB_HOST || 'localhost',
        user: process.env.DB_USER || 'root',
        password: process.env.DB_PASS,
        database: dbName,
        multipleStatements: true
    });
    db.connect((err) => {
        if (err) {
            databaseConnected = false;
            console.error('MySQL unavailable; live telemetry will continue without database history:', err.message);
            databaseRetryTimer = setTimeout(connectDatabase, 5000);
            return;
        }
        console.log(`MySQL connected to ${dbName}`);

        const sqlPath = path.join(__dirname, '..', 'SafeNetQ_DB.sql');
        if (!fs.existsSync(sqlPath)) {
            console.error(`Schema file not found at ${sqlPath}; continuing without auto-init`);
            databaseConnected = true;
            cleanupOldTelemetry();
            return;
        }

        const schemaSql = fs.readFileSync(sqlPath, 'utf8');
        db.query(schemaSql, (schemaErr) => {
            if (schemaErr) {
                console.error('Failed to initialize SafeNetQ schema:', schemaErr.message);
                databaseConnected = false;
                databaseRetryTimer = setTimeout(connectDatabase, 5000);
                return;
            }
            console.log('MySQL schema verified from SafeNetQ_DB.sql');
            databaseConnected = true;
            cleanupOldTelemetry();
        });
    });
    db.on('error', (err) => {
        console.error('MySQL connection error:', err.message);
        if (err.fatal) {
            databaseConnected = false;
            if (!databaseRetryTimer) databaseRetryTimer = setTimeout(connectDatabase, 5000);
        }
    });
}
connectDatabase();
setInterval(cleanupOldTelemetry, 60 * 60 * 1000);

const TELEMETRY_TOPIC = process.env.MQTT_TOPIC || 'safenetq/telemetry/v1';
const COMMAND_TOPIC = process.env.MQTT_COMMAND_TOPIC || 'safenetq/command/v1';
const DEVICE_TIMEOUT_MS = 10000;
const mqttClient = mqtt.connect(process.env.MQTT_BROKER_URL || 'mqtt://broker.hivemq.com:1883');
let latestTelemetry = null;
let lastTelemetryAt = null;
let onlineSince = null;
let deviceOnline = false;
let activeFaultSignature = null;
let lastFaultAttemptSignature = null;
let lastFaultAttemptAt = 0;
let previousDetectorState = null;
let previousTripReason = 'NONE';
let previousRelayState = null;
let deviceMessageSequence = 0;

function numberFrom(...candidates) {
    for (const value of candidates) {
        if (value === null || value === undefined || value === '') continue;
        const parsed = Number(value);
        if (Number.isFinite(parsed)) return parsed;
    }
    return null;
}

function getTelemetry(payload) {
    return payload.telemetry && typeof payload.telemetry === 'object' ? payload.telemetry : payload;
}

function hasTelemetryReading(telemetry) {
    return [
        numberFrom(telemetry.V, telemetry.voltage),
        numberFrom(telemetry.I, telemetry.rms_current, telemetry.current_rms, telemetry.currentRms),
        numberFrom(telemetry.P, telemetry.real_power, telemetry.realPower),
        numberFrom(telemetry.E, telemetry.energy),
        numberFrom(telemetry.F, telemetry.frequency),
        numberFrom(telemetry.PF, telemetry.power_factor, telemetry.powerFactor),
        numberFrom(telemetry.CF, telemetry.crest_factor, telemetry.crestFactor),
        numberFrom(telemetry.Asym, telemetry.asymmetry),
        numberFrom(telemetry.Wid, telemetry.width),
        numberFrom(telemetry.Edge, telemetry.edge, telemetry.di_dt, telemetry.diDt),
        numberFrom(telemetry.Rough, telemetry.roughness),
        numberFrom(telemetry.Shape, telemetry.shape),
        numberFrom(telemetry.PkCV, telemetry.peak_cv),
        numberFrom(telemetry.WdCV, telemetry.width_cv),
        numberFrom(telemetry.Jit, telemetry.jitter),
        numberFrom(telemetry.Score, telemetry.score),
        numberFrom(telemetry.Cusum, telemetry.cusum),
        numberFrom(telemetry.Hits, telemetry.hits)
    ].some(value => value !== null);
}

function booleanFrom(...candidates) {
    for (const value of candidates) {
        if (value === null || value === undefined || value === '') continue;
        if (value === true || value === 1 || String(value).trim().toUpperCase() === 'TRUE' || String(value).trim() === '1') return 1;
        return 0;
    }
    return null;
}

function cleanupOldTelemetry() {
    if (!databaseConnected) return;
    db.query(
        'DELETE FROM pzem_inputs WHERE received_at < DATE_SUB(CURRENT_TIMESTAMP(3), INTERVAL ? DAY)',
        [telemetryRetentionDays],
        (err, result) => {
            if (err) {
                console.error('Telemetry retention cleanup failed:', err.message);
                return;
            }
            if (result.affectedRows > 0) {
                console.log(`Removed ${result.affectedRows} telemetry samples older than ${telemetryRetentionDays} days`);
            }
        }
    );
}

function persistTelemetry(payload, telemetry) {
    if (!databaseConnected) return;
    const relayValue = numberFrom(telemetry.Load, telemetry.load, payload.relay_state);
    const deviceId = String(payload.device_id ?? payload.deviceId ?? telemetry.device_id ?? telemetry.DeviceId ?? process.env.DEVICE_ID ?? 'safenetq-esp32');
    const pzemValues = [
        deviceId,
        numberFrom(telemetry.V, telemetry.voltage),
        numberFrom(telemetry.I, telemetry.rms_current, telemetry.current_rms, telemetry.currentRms),
        numberFrom(telemetry.P, telemetry.real_power, telemetry.realPower),
        numberFrom(telemetry.E, telemetry.energy),
        numberFrom(telemetry.F, telemetry.frequency),
        numberFrom(telemetry.PF, telemetry.power_factor, telemetry.powerFactor),
        relayValue === null && telemetry.Load === true ? 1 : relayValue
    ];

    db.query(
        `INSERT INTO pzem_inputs
            (device_id, voltage_v, current_amps, real_power_w, energy_kwh, frequency_hz, power_factor, relay_state)
         VALUES (?, ?, ?, ?, ?, ?, ?, ?)`,
        pzemValues,
        (err, result) => {
            if (err) {
                console.error('PZEM telemetry insert failed:', err.message);
                return;
            }

            const sampleId = result.insertId;
            const waveformValues = [
                sampleId,
                numberFrom(telemetry.CF, telemetry.crest_factor, telemetry.crestFactor),
                numberFrom(telemetry.Asym, telemetry.asymmetry),
                numberFrom(telemetry.Wid, telemetry.width),
                numberFrom(telemetry.Edge, telemetry.edge, telemetry.di_dt, telemetry.diDt),
                numberFrom(telemetry.Rough, telemetry.roughness),
                numberFrom(telemetry.Shape, telemetry.shape),
                numberFrom(telemetry.PkCV, telemetry.peak_cv),
                numberFrom(telemetry.WdCV, telemetry.width_cv),
                numberFrom(telemetry.Jit, telemetry.jitter),
                numberFrom(telemetry.DC, telemetry.dc),
                numberFrom(telemetry.Lobe, telemetry.lobe),
                numberFrom(telemetry.Win, telemetry.win)
            ];
            db.query(
                `INSERT INTO waveform_features
                    (pzem_input_id, crest_factor, asymmetry, width, edge, roughness, shape_shift,
                     peak_cv, width_cv, jitter, dc_offset_mv, lobe_depth_mv, win_rate_hz)
                 VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`,
                waveformValues,
                (waveformError) => {
                    if (waveformError) console.error('Waveform telemetry insert failed:', waveformError.message);
                }
            );

            const detectorState = String(telemetry.State ?? telemetry.state ?? 'UNKNOWN').trim().toUpperCase().replaceAll(' ', '_');
            const tripReason = String(payload.TripReason ?? telemetry.TripReason ?? payload.trip_reason ?? telemetry.trip_reason ?? 'NONE').trim().toUpperCase().replaceAll(' ', '_');
            const detectorValues = [
                sampleId,
                detectorState,
                booleanFrom(telemetry.Alarm, telemetry.alarm),
                numberFrom(telemetry.Score, telemetry.score),
                numberFrom(telemetry.Cusum, telemetry.cusum),
                numberFrom(telemetry.Hits, telemetry.hits),
                tripReason
            ];
            db.query(
                `INSERT INTO hif_detections
                    (pzem_input_id, detector_state, alarm, score, cusum, hit_count, trip_reason)
                 VALUES (?, ?, ?, ?, ?, ?, ?)`,
                detectorValues,
                (detectorError) => {
                    if (detectorError) console.error('HIF detector telemetry insert failed:', detectorError.message);
                }
            );
        }
    );
}

function emitDeviceMessage(message, level = 'info') {
    io.emit('device_message', {
        id: `${Date.now()}-${++deviceMessageSequence}`,
        timestamp: new Date().toISOString(),
        level,
        message,
        source: 'mqtt'
    });
}

function deviceStatus() {
    return {
        online: deviceOnline,
        onlineSince,
        lastSeen: lastTelemetryAt === null ? null : new Date(lastTelemetryAt).toISOString()
    };
}

function updateDeviceOnlineState() {
    const nextOnline = lastTelemetryAt !== null && Date.now() - lastTelemetryAt < DEVICE_TIMEOUT_MS;
    if (nextOnline === deviceOnline) return;
    deviceOnline = nextOnline;
    onlineSince = nextOnline && lastTelemetryAt !== null
        ? new Date(lastTelemetryAt).toISOString()
        : null;
    io.emit('device_status', deviceStatus());
}

setInterval(updateDeviceOnlineState, 1000);

io.on('connection', (socket) => {
    console.log(`Dashboard connected: ${socket.id}`);
    if (latestTelemetry) socket.emit('telemetry_update', latestTelemetry);
    socket.emit('device_status', deviceStatus());

    socket.on('device_command', (request) => {
        const command = String(typeof request === 'string' ? request : request?.command ?? '').trim().toLowerCase();
        if (!['reset', 'trip'].includes(command)) {
            socket.emit('command_result', { command, accepted: false, error: 'Unsupported command' });
            return;
        }
        if (!mqttClient.connected) {
            socket.emit('command_result', { command, accepted: false, error: 'MQTT broker is offline' });
            return;
        }
        mqttClient.publish(COMMAND_TOPIC, command, { qos: 1 }, (err) => {
            const result = err
                ? { command, accepted: false, error: err.message }
                : { command, accepted: true, topic: COMMAND_TOPIC };
            socket.emit('command_result', result);
            if (!err) console.log(`Dashboard command published: ${command}`);
        });
    });
});

mqttClient.on('connect', () => {
    console.log(`MQTT connected. Subscribing to ${TELEMETRY_TOPIC}`);
    mqttClient.subscribe(TELEMETRY_TOPIC, { qos: 1 }, (err) => {
        if (err) console.error('MQTT subscribe failed:', err.message);
    });
});
mqttClient.on('error', (err) => console.error('MQTT connection error:', err.message));
mqttClient.on('offline', () => console.warn('MQTT client is offline; waiting to reconnect'));

mqttClient.on('message', (_topic, message) => {
    try {
        const payload = JSON.parse(message.toString());
        if (!payload || typeof payload !== 'object' || Array.isArray(payload)) throw new Error('Payload must be a JSON object');
        const telemetry = getTelemetry(payload);
        const receivedAt = Date.now();
        const hasReading = hasTelemetryReading(telemetry);
        if (hasReading) {
            updateDeviceOnlineState();
            lastTelemetryAt = receivedAt;
            updateDeviceOnlineState();
        }
        latestTelemetry = { ...payload, ...(hasReading ? { _receivedAt: receivedAt } : {}) };
        io.emit('telemetry_update', latestTelemetry);

        persistTelemetry(payload, telemetry);
        const detectorState = String(telemetry.State ?? telemetry.state ?? '').trim().toUpperCase().replaceAll('_', ' ');
        const tripReason = String(payload.TripReason ?? telemetry.TripReason ?? payload.trip_reason ?? telemetry.trip_reason ?? 'none').trim().toUpperCase().replaceAll(' ', '_');
        const relayValue = numberFrom(telemetry.Load, telemetry.load, payload.relay_state);
        const relayState = relayValue === null ? null : relayValue !== 0;

        if (detectorState && detectorState !== previousDetectorState) {
            emitDeviceMessage(`Detector state changed to ${detectorState}`, detectorState === 'UNSTABLE' ? 'warning' : 'info');
            previousDetectorState = detectorState;
        }
        if (tripReason !== previousTripReason) {
            if (tripReason !== 'NONE') {
                emitDeviceMessage(`Device trip reported: ${tripReason.replaceAll('_', ' ')}`, 'critical');
            }
            previousTripReason = tripReason;
        }
        if (relayState !== null && relayState !== previousRelayState) {
            emitDeviceMessage(`Relay ${relayState ? 'closed (load on)' : 'open (load off)'}`,
                relayState ? 'info' : (tripReason !== 'NONE' ? 'critical' : 'warning'));
            previousRelayState = relayState;
        }

        const faultType = faultFrom(payload, telemetry);
        const isTestFault = payload.test_run === true && faultType !== null;
        const explicitReason = String(payload.TripReason ?? telemetry.TripReason ?? payload.trip_reason ?? telemetry.trip_reason ?? '').trim().toUpperCase();
        const signatureReason = explicitReason && explicitReason !== 'NONE' ? explicitReason : detectorState;
        const signature = faultType ? `${faultType}:${payload.trip_id ?? payload.test_id ?? signatureReason}` : null;
        if (!signature) {
            activeFaultSignature = null;
            lastFaultAttemptSignature = null;
            lastFaultAttemptAt = 0;
        }
        const now = Date.now();
        const shouldLogFault = faultType && signature !== activeFaultSignature &&
            (signature !== lastFaultAttemptSignature || now - lastFaultAttemptAt >= 5000 || isTestFault);
        if (shouldLogFault) {
            lastFaultAttemptSignature = signature;
            lastFaultAttemptAt = now;
            const current = numberFrom(telemetry.I, telemetry.rms_current, telemetry.current_rms, telemetry.currentRms, telemetry.peak_current) ?? 0;
            const crestFactor = numberFrom(telemetry.CF, telemetry.crest_factor, telemetry.crestFactor) ?? 0;
            const edge = numberFrom(telemetry.Edge, telemetry.edge, telemetry.di_dt, telemetry.diDt) ?? 0;
            const score = numberFrom(telemetry.Score, telemetry.score) ?? 0;
            const cusum = numberFrom(telemetry.Cusum, telemetry.cusum) ?? 0;
            const jitter = numberFrom(telemetry.Jit, telemetry.jitter) ?? 0;
            const asymmetry = numberFrom(telemetry.Asym, telemetry.asymmetry) ?? 0;
            const width = numberFrom(telemetry.Wid, telemetry.width) ?? 0;
            const roughness = numberFrom(telemetry.Rough, telemetry.roughness) ?? 0;
            const shapeShift = numberFrom(telemetry.Shape, telemetry.shape) ?? 0;
            const peakCv = numberFrom(telemetry.PkCV, telemetry.peak_cv) ?? 0;
            const widthCv = numberFrom(telemetry.WdCV, telemetry.width_cv) ?? 0;
            const hitCount = numberFrom(telemetry.Hits, telemetry.hits) ?? 0;
            const dcOffset = numberFrom(telemetry.DC, telemetry.dc) ?? 0;
            const lobeDepth = numberFrom(telemetry.Lobe, telemetry.lobe) ?? 0;
            const winRate = numberFrom(telemetry.Win, telemetry.win) ?? 0;
            const action = isTestFault ? 'SIMULATED_TEST' : (faultType === 'HIF' ? 'HIF_EVENT' : 'TRIP_REPORTED');
            if (!databaseConnected) {
                io.emit('fault_log_error', { faultType, error: 'MySQL is unavailable; event was not persisted' });
                return;
            }
            const query = `INSERT INTO fault_logs
                (fault_type, peak_current_amps, crest_factor, di_dt, action_taken, rms_current_amps, score, cusum, cf, edge, jitter,
                 asymmetry, width, roughness, shape_shift, peak_cv, width_cv, hit_count, detector_state, dc_offset_mv, lobe_depth_mv, win_rate_hz, trip_reason)
                VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)`;
            const values = [faultType, current, crestFactor, edge, action, current, score, cusum, crestFactor, edge, jitter,
                asymmetry, width, roughness, shapeShift, peakCv, widthCv, hitCount, detectorState || 'UNKNOWN', dcOffset, lobeDepth, winRate, tripReason];
            db.query(query, values, (err, result) => {
                if (err) {
                    console.error('Database event insert failed (run SafeNetQ_DB.sql if the event table is missing fields):', err.message);
                    io.emit('fault_log_error', { faultType, error: err.message });
                } else {
                    activeFaultSignature = signature;
                    const row = {
                        id: result.insertId,
                        timestamp: new Date().toISOString(),
                        fault_type: faultType,
                        rms_current_amps: current,
                        peak_current_amps: current,
                        cf: crestFactor,
                        crest_factor: crestFactor,
                        edge,
                        di_dt: edge,
                        score,
                        cusum,
                        jitter,
                        asymmetry,
                        width,
                        roughness,
                        shape_shift: shapeShift,
                        peak_cv: peakCv,
                        width_cv: widthCv,
                        hit_count: hitCount,
                        detector_state: detectorState || 'UNKNOWN',
                        dc_offset_mv: dcOffset,
                        lobe_depth_mv: lobeDepth,
                        win_rate_hz: winRate,
                        trip_reason: tripReason,
                        action_taken: action
                    };
                    io.emit('fault_logged', row);
                    console.log(`Fault logged: ${faultType} at ID ${result.insertId}`);
                }
            });
        }
    } catch (error) {
        console.error('Invalid MQTT JSON payload:', error.message);
    }
});

app.get('/api/health', (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    updateDeviceOnlineState();
    const isDeviceOnline = deviceOnline;
    const health = {
        bridge: 'ok',
        mqtt: mqttClient.connected,
        database: databaseConnected,
        topic: TELEMETRY_TOPIC,
        commandTopic: COMMAND_TOPIC,
        hasTelemetry: latestTelemetry !== null,
        deviceOnline: isDeviceOnline,
        isDeviceOnline,
        onlineSince,
        lastTelemetryAt: lastTelemetryAt === null ? null : new Date(lastTelemetryAt).toISOString(),
        databaseLastTelemetryAt: null,
        databaseTelemetryTimestampAvailable: false
    };
    if (!databaseConnected || !db) return res.json(health);
    db.query(
        'SELECT received_at FROM pzem_inputs ORDER BY received_at DESC LIMIT 1',
        (err, rows) => {
            if (err) {
                console.error('Could not read the latest telemetry timestamp:', err.message);
                return res.json(health);
            }
            health.databaseTelemetryTimestampAvailable = true;
            health.databaseLastTelemetryAt = rows.length > 0 ? rows[0].received_at : null;
            res.json(health);
        }
    );
});

app.get('/api/faults', (_req, res) => {
    res.set('Cache-Control', 'no-store, no-cache, must-revalidate');
    if (!databaseConnected) return res.status(503).json({ error: 'Database unavailable' });
    db.query('SELECT * FROM fault_logs ORDER BY timestamp DESC LIMIT 100', (err, results) => {
        if (err) {
            console.error('Error fetching faults:', err.message);
            return res.status(500).json({ error: 'Database read error' });
        }
        res.json(results);
    });
});

app.get('/api/stats', (_req, res) => {
    if (!databaseConnected) return res.status(503).json({ error: 'Database unavailable' });
    const query = `SELECT COUNT(*) as total_faults,
        SUM(CASE WHEN fault_type = 'SHORT_CIRCUIT' THEN 1 ELSE 0 END) as short_circuits,
        SUM(CASE WHEN fault_type = 'OVERCURRENT' THEN 1 ELSE 0 END) as overcurrents,
        SUM(CASE WHEN fault_type = 'HIF' THEN 1 ELSE 0 END) as hifs
        FROM fault_logs`;
    db.query(query, (err, results) => {
        if (err) {
            console.error('Error fetching stats:', err.message);
            return res.status(500).json({ error: 'Database read error' });
        }
        res.json(results[0]);
    });
});

const PORT = Number(process.env.PORT) || 4000;
server.listen(PORT, () => console.log(`SafeNetQ bridge running on port ${PORT}`));
