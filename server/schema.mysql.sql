-- MySQL / MariaDB version of server/schema.sql, used for the "MySQL (phpMyAdmin)" export.
-- Same tables and column names as the SQLite database, so the exported data imports as-is.

CREATE TABLE `students` (
  `id`            INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `email`         VARCHAR(200) NOT NULL,
  `password_hash` VARCHAR(255) NOT NULL,
  `role`          ENUM('student','admin') NOT NULL,
  `name`          VARCHAR(100) NOT NULL,
  `created_at`    DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_students_email` (`email`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `sessions` (
  `token`      CHAR(64)     NOT NULL,
  `user_id`    INT UNSIGNED NOT NULL,
  `expires_at` BIGINT       NOT NULL,
  PRIMARY KEY (`token`),
  KEY `ix_sessions_user` (`user_id`),
  CONSTRAINT `fk_sessions_user` FOREIGN KEY (`user_id`) REFERENCES `students` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `majors` (
  `id`      INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  `code`    VARCHAR(20)     NOT NULL,
  `name`    VARCHAR(100)    NOT NULL,
  `faculty` VARCHAR(100)    NOT NULL,
  `quota`   INT UNSIGNED    NOT NULL,
  `fee`     BIGINT UNSIGNED NOT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_majors_code` (`code`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `lecturers` (
  `id`             INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `name`           VARCHAR(100) NOT NULL,
  `specialization` VARCHAR(100) NOT NULL DEFAULT '',
  `code`           VARCHAR(20)  DEFAULT NULL,
  `email`          VARCHAR(200) NOT NULL DEFAULT '',
  `phone`          VARCHAR(20)  NOT NULL DEFAULT '',
  `major_id`       INT UNSIGNED DEFAULT NULL,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_lecturers_code` (`code`),
  KEY `ix_lecturers_major` (`major_id`),
  CONSTRAINT `fk_lecturers_major` FOREIGN KEY (`major_id`) REFERENCES `majors` (`id`) ON DELETE SET NULL
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `schedules` (
  `id`          INT UNSIGNED     NOT NULL AUTO_INCREMENT,
  `course_code` VARCHAR(20)      NOT NULL DEFAULT '',
  `course`      VARCHAR(150)     NOT NULL,
  `credits`     TINYINT UNSIGNED NOT NULL DEFAULT 3,
  `lecturer_id` INT UNSIGNED     NOT NULL,
  `major_id`    INT UNSIGNED     NOT NULL,
  `day`         ENUM('Mon','Tue','Wed','Thu','Fri','Sat') NOT NULL,
  `start_time`  VARCHAR(5)       NOT NULL,
  `end_time`    VARCHAR(5)       NOT NULL DEFAULT '',
  `room`        VARCHAR(20)      NOT NULL,
  `quota`       INT UNSIGNED     NOT NULL,
  PRIMARY KEY (`id`),
  KEY `ix_schedules_major` (`major_id`),
  KEY `ix_schedules_day` (`day`, `start_time`),
  KEY `ix_schedules_lecturer` (`lecturer_id`),
  CONSTRAINT `fk_schedules_lecturer` FOREIGN KEY (`lecturer_id`) REFERENCES `lecturers` (`id`),
  CONSTRAINT `fk_schedules_major`    FOREIGN KEY (`major_id`)    REFERENCES `majors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `admissions` (
  `id`         INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`    INT UNSIGNED NOT NULL,
  `code`       VARCHAR(20)  DEFAULT NULL,
  `batch`      VARCHAR(10)  NOT NULL,
  `phone`      VARCHAR(20)  NOT NULL DEFAULT '',
  `address`    VARCHAR(300) NOT NULL DEFAULT '',
  `major_id`   INT UNSIGNED DEFAULT NULL,
  `status`     ENUM('draft','review','revision','valid') NOT NULL DEFAULT 'draft',
  `note`       VARCHAR(500) NOT NULL DEFAULT '',
  `id_card_file`        VARCHAR(100) DEFAULT NULL,
  `id_card_name`        VARCHAR(200) DEFAULT NULL,
  `id_card_size`        INT UNSIGNED DEFAULT NULL,
  `id_card_uploaded_at` DATETIME     DEFAULT NULL,
  `hs_certificate_file`        VARCHAR(100) DEFAULT NULL,
  `hs_certificate_name`        VARCHAR(200) DEFAULT NULL,
  `hs_certificate_size`        INT UNSIGNED DEFAULT NULL,
  `hs_certificate_uploaded_at` DATETIME     DEFAULT NULL,
  `report_card_file`        VARCHAR(100) DEFAULT NULL,
  `report_card_name`        VARCHAR(200) DEFAULT NULL,
  `report_card_size`        INT UNSIGNED DEFAULT NULL,
  `report_card_uploaded_at` DATETIME     DEFAULT NULL,
  `photo_file`        VARCHAR(100) DEFAULT NULL,
  `photo_name`        VARCHAR(200) DEFAULT NULL,
  `photo_size`        INT UNSIGNED DEFAULT NULL,
  `photo_uploaded_at` DATETIME     DEFAULT NULL,
  `created_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  `updated_at` DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_admissions_user` (`user_id`),
  UNIQUE KEY `ux_admissions_code` (`code`),
  KEY `ix_admissions_major` (`major_id`),
  KEY `ix_admissions_status` (`status`),
  CONSTRAINT `fk_admissions_user`  FOREIGN KEY (`user_id`)  REFERENCES `students` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_admissions_major` FOREIGN KEY (`major_id`) REFERENCES `majors` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

CREATE TABLE `payments` (
  `id`             INT UNSIGNED    NOT NULL AUTO_INCREMENT,
  `admission_id`   INT UNSIGNED    NOT NULL,
  `invoice_no`     VARCHAR(20)     DEFAULT NULL,
  `amount`         BIGINT UNSIGNED NOT NULL,
  `method`         VARCHAR(50)     NOT NULL DEFAULT '',
  `status`         ENUM('pending','paid','approved','rejected') NOT NULL DEFAULT 'pending',
  `paid_at`        DATE            DEFAULT NULL,
  `created_at`     DATETIME        NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  UNIQUE KEY `ux_payments_admission` (`admission_id`),
  UNIQUE KEY `ux_payments_invoice` (`invoice_no`),
  CONSTRAINT `fk_payments_admission` FOREIGN KEY (`admission_id`) REFERENCES `admissions` (`id`) ON DELETE CASCADE
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;

-- Note: "one active enrollment per student per class" is a partial unique index in SQLite;
-- MySQL has no partial indexes, so that rule is enforced by the application.
CREATE TABLE `enrollments` (
  `id`          INT UNSIGNED NOT NULL AUTO_INCREMENT,
  `user_id`     INT UNSIGNED NOT NULL,
  `schedule_id` INT UNSIGNED NOT NULL,
  `status`      ENUM('pending','confirmed','rejected') NOT NULL DEFAULT 'pending',
  `created_at`  DATETIME     NOT NULL DEFAULT CURRENT_TIMESTAMP,
  PRIMARY KEY (`id`),
  KEY `ix_enrollments_user` (`user_id`),
  KEY `ix_enrollments_sched` (`schedule_id`, `status`),
  CONSTRAINT `fk_enrollments_user`     FOREIGN KEY (`user_id`)     REFERENCES `students` (`id`) ON DELETE CASCADE,
  CONSTRAINT `fk_enrollments_schedule` FOREIGN KEY (`schedule_id`) REFERENCES `schedules` (`id`)
) ENGINE=InnoDB DEFAULT CHARSET=utf8mb4 COLLATE=utf8mb4_unicode_ci;
