-- Schema exported from an empty Trading Notes database created by 08d64ca.
CREATE TABLE users(id INTEGER PRIMARY KEY, username TEXT UNIQUE COLLATE NOCASE, pass TEXT, is_admin INTEGER DEFAULT 0, created INTEGER);
CREATE TABLE sessions(token TEXT PRIMARY KEY, user_id INTEGER REFERENCES users(id) ON DELETE CASCADE, expires INTEGER);
CREATE TABLE sites(id TEXT PRIMARY KEY, owner_id INTEGER REFERENCES users(id) ON DELETE CASCADE, title TEXT, icon TEXT, description TEXT DEFAULT '', visibility TEXT DEFAULT 'members', created INTEGER, updated INTEGER, status TEXT DEFAULT 'idea', stats TEXT DEFAULT '{}');
CREATE TABLE pages(id TEXT PRIMARY KEY, site_id TEXT REFERENCES sites(id) ON DELETE CASCADE, title TEXT, icon TEXT, blocks TEXT DEFAULT '[]', pos INTEGER DEFAULT 0, updated INTEGER);
CREATE TABLE files(id TEXT PRIMARY KEY, site_id TEXT REFERENCES sites(id) ON DELETE CASCADE, name TEXT, mime TEXT, size INTEGER, created INTEGER);
