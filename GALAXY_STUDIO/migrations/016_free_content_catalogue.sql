-- Independent catalogue for genuinely free content. Does not alter paid packs/games.
CREATE TABLE IF NOT EXISTS free_content (
 id VARCHAR(191) PRIMARY KEY, title VARCHAR(300) NOT NULL, slug VARCHAR(191) NOT NULL UNIQUE,
 description TEXT, category VARCHAR(100), content TEXT, content_type VARCHAR(40) NOT NULL DEFAULT 'download',
 file_url VARCHAR(2000), thumbnail_url VARCHAR(1000), status VARCHAR(30) NOT NULL DEFAULT 'draft',
 sort_order INTEGER NOT NULL DEFAULT 0, created_by VARCHAR(191),
 created_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP, updated_at TIMESTAMP NOT NULL DEFAULT CURRENT_TIMESTAMP
);
CREATE INDEX idx_free_content_status_category ON free_content(status,category,sort_order,created_at);
