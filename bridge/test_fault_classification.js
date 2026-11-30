const assert = require('node:assert/strict');
const { faultFrom } = require('./fault_detection');

assert.equal(faultFrom({}, { State: 'UNSTABLE' }), null);
assert.equal(faultFrom({}, { State: 'UNSTABLE', Alarm: false }), null);
assert.equal(faultFrom({}, { State: 'ARMED', Alarm: true }), 'HIF');
assert.equal(faultFrom({}, { State: 'ARMED', alarm: '1' }), 'HIF');
assert.equal(faultFrom({ status: 'HIF' }, {}), 'HIF');
assert.equal(faultFrom({ TripReason: 'HIF' }, { State: 'UNSTABLE' }), 'HIF');
assert.equal(faultFrom({ status: 'OVERCURRENT' }, { Alarm: false }), 'OVERCURRENT');

console.log('Fault classification tests passed.');
