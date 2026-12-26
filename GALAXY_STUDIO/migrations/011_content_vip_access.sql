-- Safe additive access classification for content. Existing content remains public by default.
-- Run after migration 010 and back up the database first.
SET @gt_games_access_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='games' AND column_name='access_level');
SET @gt_games_access_sql := IF(@gt_games_access_col=0, "ALTER TABLE games ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_games_access_stmt FROM @gt_games_access_sql; EXECUTE gt_games_access_stmt; DEALLOCATE PREPARE gt_games_access_stmt;
SET @gt_packs_access_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='packs' AND column_name='access_level');
SET @gt_packs_access_sql := IF(@gt_packs_access_col=0, "ALTER TABLE packs ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_packs_access_stmt FROM @gt_packs_access_sql; EXECUTE gt_packs_access_stmt; DEALLOCATE PREPARE gt_packs_access_stmt;
SET @gt_news_access_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='news' AND column_name='access_level');
SET @gt_news_access_sql := IF(@gt_news_access_col=0, "ALTER TABLE news ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_news_access_stmt FROM @gt_news_access_sql; EXECUTE gt_news_access_stmt; DEALLOCATE PREPARE gt_news_access_stmt;
SET @gt_tutorials_access_col := (SELECT COUNT(*) FROM information_schema.columns WHERE table_schema=DATABASE() AND table_name='tutorials' AND column_name='access_level');
SET @gt_tutorials_access_sql := IF(@gt_tutorials_access_col=0, "ALTER TABLE tutorials ADD COLUMN access_level VARCHAR(20) NOT NULL DEFAULT 'public'", 'SELECT 1');
PREPARE gt_tutorials_access_stmt FROM @gt_tutorials_access_sql; EXECUTE gt_tutorials_access_stmt; DEALLOCATE PREPARE gt_tutorials_access_stmt;
