CREATE TABLE users (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    email text NOT NULL UNIQUE,
    password_hash text NOT NULL,
    is_demo boolean NOT NULL DEFAULT false,
    created_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE sessions (
    token_hash bytea PRIMARY KEY,
    user_id bigint NOT NULL REFERENCES users(id) ON DELETE CASCADE,
    expires_at timestamptz NOT NULL
);
CREATE INDEX sessions_user_idx ON sessions(user_id);
CREATE INDEX sessions_expires_idx ON sessions(expires_at);

CREATE TABLE login_attempts (
    email_hash bytea PRIMARY KEY,
    window_start timestamptz NOT NULL DEFAULT now(),
    attempts integer NOT NULL CHECK (attempts > 0)
);

CREATE TABLE vehicle_config (
    id text PRIMARY KEY,
    make text NOT NULL,
    model text NOT NULL,
    model_year integer NOT NULL,
    engine text NOT NULL,
    market text NOT NULL
);

CREATE TABLE car (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    user_id bigint NOT NULL UNIQUE REFERENCES users(id) ON DELETE CASCADE,
    vehicle_config_id text REFERENCES vehicle_config(id),
    make text NOT NULL,
    model text NOT NULL,
    model_year integer NOT NULL CHECK (model_year BETWEEN 1886 AND 2200),
    engine text,
    mileage integer NOT NULL CHECK (mileage >= 0),
    monthly_mileage integer NOT NULL CHECK (monthly_mileage > 0),
    mileage_updated_at timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE work_type (
    id text PRIMARY KEY,
    title text NOT NULL
);

CREATE TABLE model_work_interval (
    vehicle_config_id text NOT NULL REFERENCES vehicle_config(id),
    work_type_id text NOT NULL REFERENCES work_type(id),
    interval_months integer CHECK (interval_months > 0),
    interval_km integer CHECK (interval_km > 0),
    source_url text NOT NULL,
    applicability text NOT NULL,
    PRIMARY KEY (vehicle_config_id, work_type_id),
    CHECK (interval_months IS NOT NULL OR interval_km IS NOT NULL)
);

CREATE TABLE maintenance (
    id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
    car_id bigint NOT NULL REFERENCES car(id) ON DELETE CASCADE,
    work_type_id text REFERENCES work_type(id),
    title text NOT NULL,
    track_date boolean NOT NULL,
    track_mileage boolean NOT NULL,
    interval_months integer CHECK (interval_months > 0),
    interval_km integer CHECK (interval_km > 0),
    planned_date date,
    planned_mileage bigint CHECK (planned_mileage >= 0),
    last_date date,
    last_mileage integer CHECK (last_mileage >= 0),
    awaiting_deadline boolean NOT NULL DEFAULT false,
    CHECK (track_date OR track_mileage),
    CHECK (track_date OR planned_date IS NULL),
    CHECK (track_mileage OR planned_mileage IS NULL),
    CHECK (awaiting_deadline = (planned_date IS NULL AND planned_mileage IS NULL)),
    CHECK (NOT awaiting_deadline OR last_date IS NOT NULL)
);
CREATE INDEX maintenance_car_idx ON maintenance(car_id);

CREATE VIEW maintenance_due AS
WITH remaining AS (
    SELECT m.id,
           m.planned_date - (now() AT TIME ZONE 'Europe/Moscow')::date AS days_left,
           m.planned_mileage - c.mileage AS km_left,
           c.monthly_mileage
    FROM maintenance m
    JOIN car c ON c.id = m.car_id
    WHERE NOT m.awaiting_deadline
)
SELECT id, days_left, km_left,
       LEAST(days_left::numeric, km_left::numeric * 30 / monthly_mileage) AS forecast_days,
       CASE
           WHEN days_left < 0 OR km_left <= 0 THEN 'overdue'
           WHEN days_left <= 30 OR km_left <= 1000 THEN 'soon'
           ELSE 'planned'
       END AS status
FROM remaining;
