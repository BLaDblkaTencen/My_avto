INSERT INTO vehicle_config (id, make, model, model_year, engine, market) VALUES
    ('mazda3-2024-us-25', 'Mazda', 'Mazda3', 2024, 'SKYACTIV-G 2.5', 'США'),
    ('cx30-2024-us-25', 'Mazda', 'CX-30', 2024, 'SKYACTIV-G 2.5', 'США'),
    ('cx5-2024-us-25t', 'Mazda', 'CX-5', 2024, 'SKYACTIV-G 2.5T', 'США');

INSERT INTO work_type (id, title) VALUES
    ('engine-oil', 'Замена моторного масла и фильтра'),
    ('spark-plugs', 'Замена свечей зажигания'),
    ('tire-rotation', 'Перестановка колёс'),
    ('cabin-filter', 'Замена салонного фильтра');

INSERT INTO model_work_interval
    (vehicle_config_id, work_type_id, interval_months, interval_km, source_url, applicability)
VALUES
    ('mazda3-2024-us-25', 'engine-oil', 12, 16000,
     'https://www.mazdausa.com/static/manuals/2024/mazda3/contents/69031000.html',
     'Обычные условия. Это предельный интервал, индикатор может запросить замену раньше.'),
    ('mazda3-2024-us-25', 'spark-plugs', NULL, 120000,
     'https://www.mazdausa.com/static/manuals/2024/mazda3/contents/69031000.html',
     'Двигатель SKYACTIV-G 2.5 без турбонаддува.'),
    ('mazda3-2024-us-25', 'tire-rotation', NULL, 16000,
     'https://www.mazdausa.com/static/manuals/2024/mazda3/contents/69031000.html',
     'Таблица обслуживания для обычных условий.'),
    ('mazda3-2024-us-25', 'cabin-filter', 24, 48000,
     'https://www.mazdausa.com/static/manuals/2024/mazda3/contents/69031000.html',
     'Таблица обслуживания для обычных условий.'),
    ('cx30-2024-us-25', 'engine-oil', 12, 16000,
     'https://www.mazdausa.com/static/manuals/2024/cx-30/contents/69031000.html',
     'Обычные условия. Это предельный интервал, индикатор может запросить замену раньше.'),
    ('cx30-2024-us-25', 'spark-plugs', NULL, 120000,
     'https://www.mazdausa.com/static/manuals/2024/cx-30/contents/69031000.html',
     'Двигатель SKYACTIV-G 2.5 без турбонаддува.'),
    ('cx30-2024-us-25', 'tire-rotation', NULL, 16000,
     'https://www.mazdausa.com/static/manuals/2024/cx-30/contents/69031000.html',
     'Таблица обслуживания для обычных условий.'),
    ('cx30-2024-us-25', 'cabin-filter', 24, 48000,
     'https://www.mazdausa.com/static/manuals/2024/cx-30/contents/69031000.html',
     'Таблица обслуживания для обычных условий.'),
    ('cx5-2024-us-25t', 'engine-oil', 12, 12000,
     'https://www.mazdausa.com/static/manuals/2024/cx-5/contents/07020301.html',
     'Schedule 1, гибкий интервал. Это предельный срок, индикатор может запросить замену раньше.'),
    ('cx5-2024-us-25t', 'spark-plugs', NULL, 64000,
     'https://www.mazdausa.com/static/manuals/2024/cx-5/contents/07020301.html',
     'Schedule 1, двигатель SKYACTIV-G 2.5T.'),
    ('cx5-2024-us-25t', 'tire-rotation', NULL, 12000,
     'https://www.mazdausa.com/static/manuals/2024/cx-5/contents/07020301.html',
     'Schedule 1, таблица для США и Пуэрто-Рико.');
