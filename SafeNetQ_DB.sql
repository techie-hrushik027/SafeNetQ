CREATE DATABASE IF NOT EXISTS safenetq_db;
USE safenetq_db;

CREATE TABLE IF NOT EXISTS fault_logs (
    id INT AUTO_INCREMENT PRIMARY KEY,
    timestamp DATETIME DEFAULT CURRENT_TIMESTAMP,
    fault_type VARCHAR(50) NOT NULL,
    peak_current_amps FLOAT NOT NULL DEFAULT 0,
    crest_factor FLOAT NOT NULL DEFAULT 0,
    di_dt FLOAT NOT NULL DEFAULT 0,
    action_taken VARCHAR(50) NOT NULL,
    rms_current_amps FLOAT NOT NULL DEFAULT 0,
    score FLOAT NOT NULL DEFAULT 0,
    cusum FLOAT NOT NULL DEFAULT 0,
    cf FLOAT NOT NULL DEFAULT 0,
    edge FLOAT NOT NULL DEFAULT 0,
    jitter FLOAT NOT NULL DEFAULT 0,
    asymmetry FLOAT NOT NULL DEFAULT 0,
    width FLOAT NOT NULL DEFAULT 0,
    roughness FLOAT NOT NULL DEFAULT 0,
    shape_shift FLOAT NOT NULL DEFAULT 0,
    peak_cv FLOAT NOT NULL DEFAULT 0,
    width_cv FLOAT NOT NULL DEFAULT 0,
    hit_count INT NOT NULL DEFAULT 0,
    detector_state VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    dc_offset_mv FLOAT NOT NULL DEFAULT 0,
    lobe_depth_mv FLOAT NOT NULL DEFAULT 0,
    win_rate_hz FLOAT NOT NULL DEFAULT 0,
    trip_reason VARCHAR(50) NOT NULL DEFAULT 'NONE'
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS pzem_inputs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    device_id VARCHAR(64) NOT NULL DEFAULT 'safenetq-esp32',
    received_at DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
    voltage_v FLOAT NULL,
    current_amps FLOAT NULL,
    real_power_w FLOAT NULL,
    energy_kwh FLOAT NULL,
    frequency_hz FLOAT NULL,
    power_factor FLOAT NULL,
    relay_state TINYINT NULL,
    INDEX idx_pzem_received_at (received_at),
    INDEX idx_pzem_device_received_at (device_id, received_at)
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS waveform_features (
    pzem_input_id BIGINT UNSIGNED PRIMARY KEY,
    crest_factor FLOAT NULL,
    asymmetry FLOAT NULL,
    width FLOAT NULL,
    edge FLOAT NULL,
    roughness FLOAT NULL,
    shape_shift FLOAT NULL,
    peak_cv FLOAT NULL,
    width_cv FLOAT NULL,
    jitter FLOAT NULL,
    dc_offset_mv FLOAT NULL,
    lobe_depth_mv FLOAT NULL,
    win_rate_hz FLOAT NULL,
    CONSTRAINT fk_waveform_pzem_input
        FOREIGN KEY (pzem_input_id) REFERENCES pzem_inputs (id)
        ON DELETE CASCADE
) ENGINE=InnoDB;

CREATE TABLE IF NOT EXISTS hif_detections (
    pzem_input_id BIGINT UNSIGNED PRIMARY KEY,
    detector_state VARCHAR(20) NOT NULL DEFAULT 'UNKNOWN',
    alarm TINYINT NULL,
    score FLOAT NULL,
    cusum FLOAT NULL,
    hit_count INT NULL,
    trip_reason VARCHAR(50) NOT NULL DEFAULT 'NONE',
    CONSTRAINT fk_hif_pzem_input
        FOREIGN KEY (pzem_input_id) REFERENCES pzem_inputs (id)
        ON DELETE CASCADE
) ENGINE=InnoDB;
