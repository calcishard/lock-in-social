PRAGMA foreign_keys=ON;
PRAGMA journal_mode=WAL;
CREATE TABLE IF NOT EXISTS users(
 handle TEXT PRIMARY KEY, salt TEXT NOT NULL, password TEXT NOT NULL,
 bio TEXT NOT NULL DEFAULT '', share INTEGER NOT NULL DEFAULT 0,
 ranked INTEGER NOT NULL DEFAULT 0, live INTEGER NOT NULL DEFAULT 0,
 activity TEXT NOT NULL DEFAULT '{}', api_key TEXT UNIQUE
);
CREATE TABLE IF NOT EXISTS sessions(
 digest TEXT PRIMARY KEY, handle TEXT NOT NULL REFERENCES users(handle), expires INTEGER NOT NULL
);
CREATE TABLE IF NOT EXISTS plans(
 handle TEXT PRIMARY KEY REFERENCES users(handle), revision INTEGER NOT NULL, payload TEXT NOT NULL
);
CREATE TABLE IF NOT EXISTS private_state(id TEXT PRIMARY KEY, value TEXT NOT NULL);
CREATE TABLE IF NOT EXISTS photos(id TEXT PRIMARY KEY, bytes BLOB NOT NULL);
CREATE TABLE IF NOT EXISTS connections(
 a TEXT NOT NULL REFERENCES users(handle), b TEXT NOT NULL REFERENCES users(handle),
 sender TEXT NOT NULL, accepted INTEGER NOT NULL DEFAULT 0, PRIMARY KEY(a,b),
 CHECK(a<b AND sender IN (a,b)), CHECK(accepted IN (0,1))
);
CREATE INDEX IF NOT EXISTS recipient ON connections(b);
CREATE TABLE IF NOT EXISTS blocks(
 owner TEXT NOT NULL REFERENCES users(handle), blocked TEXT NOT NULL REFERENCES users(handle),
 PRIMARY KEY(owner,blocked), CHECK(owner<>blocked)
);
CREATE TRIGGER IF NOT EXISTS sever_connection AFTER INSERT ON blocks BEGIN
 DELETE FROM connections
 WHERE a=min(NEW.owner,NEW.blocked) AND b=max(NEW.owner,NEW.blocked);
END;
