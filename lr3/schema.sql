DROP TABLE IF EXISTS reviews;
DROP TABLE IF EXISTS meetings;

CREATE TABLE meetings (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  book_title TEXT NOT NULL,
  author TEXT NOT NULL,
  meets_on TEXT NOT NULL,
  pages INTEGER NOT NULL,
  online INTEGER NOT NULL,
  seats INTEGER NOT NULL
);

CREATE TABLE reviews (
  id INTEGER PRIMARY KEY AUTOINCREMENT,
  meeting_id INTEGER NOT NULL REFERENCES meetings(id),
  score INTEGER NOT NULL,
  text TEXT NOT NULL,
  created_at TEXT NOT NULL
);

CREATE INDEX meetings_q1 ON meetings (online, meets_on);