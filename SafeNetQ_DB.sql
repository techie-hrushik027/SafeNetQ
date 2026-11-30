CREATE DATABASE IF NOT EXISTS safenetq_db;
USE safenetq_db;

-- Preserve an existing event history by adopting the old table name.
SET @has_fault_logs = (
    SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = 'fault_logs'
);
SET @has_event_logs = (
    SELECT COUNT(*) FROM information_schema.tables
    WHERE table_schema = DATABASE() AND table_name = 'event_logs'
);
SET @rename_event_logs_sql = IF(
    @has_fault_logs > 0 AND @has_event_logs = 0,
    'RENAME TABLE `fault_logs` TO `event_logs`',
    'SELECT 1'
);
PREPARE rename_event_logs_stmt FROM @rename_event_logs_sql;
EXECUTE rename_event_logs_stmt;
DEALLOCATE PREPARE rename_event_logs_stmt;

CREATE TABLE IF NOT EXISTS event_logs (
    id BIGINT UNSIGNED AUTO_INCREMENT PRIMARY KEY,
    timestamp DATETIME(3) NOT NULL DEFAULT CURRENT_TIMESTAMP(3),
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
    trip_reason VARCHAR(50) NOT NULL DEFAULT 'NONE',
    INDEX idx_event_logs_timestamp (timestamp),
    INDEX idx_event_logs_type_timestamp (fault_type, timestamp)
) ENGINE=InnoDB;

-- Add detector fields to an older event table, if this script is run as an upgrade.
DROP PROCEDURE IF EXISTS ensure_event_log_column;
DELIMITER $$
CREATE PROCEDURE ensure_event_log_column(
    IN p_column_name VARCHAR(64),
    IN p_column_definition VARCHAR(255)
)
BEGIN
    IF NOT EXISTS (
        SELECT 1 FROM information_schema.columns
        WHERE table_schema = DATABASE()
          AND table_name = 'event_logs'
          AND column_name = p_column_name
    ) THEN
        SET @event_log_ddl = CONCAT(
            'ALTER TABLE `event_logs` ADD COLUMN `',
            p_column_name,
            '` ',
            p_column_definition
        );
        PREPARE event_log_stmt FROM @event_log_ddl;
        EXECUTE event_log_stmt;
        DEALLOCATE PREPARE event_log_stmt;
    END IF;
END$$
DELIMITER ;

CALL ensure_event_log_column('asymmetry', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('width', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('roughness', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('shape_shift', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('peak_cv', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('width_cv', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('hit_count', 'INT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('detector_state', 'VARCHAR(20) NOT NULL DEFAULT ''UNKNOWN''');
CALL ensure_event_log_column('dc_offset_mv', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('lobe_depth_mv', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('win_rate_hz', 'FLOAT NOT NULL DEFAULT 0');
CALL ensure_event_log_column('trip_reason', 'VARCHAR(50) NOT NULL DEFAULT ''NONE''');
DROP PROCEDURE ensure_event_log_column;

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
    alarm TINYINT(1) NULL,
    score FLOAT NULL,
    cusum FLOAT NULL,
    hit_count INT NULL,
    trip_reason VARCHAR(50) NOT NULL DEFAULT 'NONE',
    CONSTRAINT fk_hif_pzem_input
        FOREIGN KEY (pzem_input_id) REFERENCES pzem_inputs (id)
        ON DELETE CASCADE
) ENGINE=InnoDB;
