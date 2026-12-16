CREATE TABLE web_visits (
  day TEXT NOT NULL,
  service TEXT NOT NULL,
  visits INTEGER NOT NULL DEFAULT 0,
  PRIMARY KEY (day, service)
) WITHOUT ROWID;
