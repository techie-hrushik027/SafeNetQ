function isActive(value) {
    return value === true || value === 1 || ['TRUE', '1'].includes(String(value).trim().toUpperCase());
}

function faultFrom(payload, telemetry) {
    const explicit = String(payload.TripReason ?? telemetry.TripReason ?? payload.trip_reason ?? telemetry.trip_reason ?? payload.fault_type ?? payload.status ?? payload.Trip ?? payload.Fault ?? '').trim().toUpperCase().replaceAll(' ', '_');
    if (explicit.includes('OVERCURRENT')) return 'OVERCURRENT';
    if (explicit.includes('SHORT_CIRCUIT')) return 'SHORT_CIRCUIT';
    if (explicit.includes('MANUAL')) return 'MANUAL';
    if (explicit === 'HIF' || explicit.includes('HIF_TRIP')) return 'HIF';
    if (explicit.includes('PZEM_LOST')) return 'PZEM_LOST';
    if (isActive(telemetry.Alarm ?? telemetry.alarm)) return 'HIF';
    return null;
}

module.exports = { faultFrom };
