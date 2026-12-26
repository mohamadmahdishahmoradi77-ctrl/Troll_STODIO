-- GALAXY STUDIO Stage259: align user-owned history pagination queries with composite indexes.
-- MySQL/MariaDB. Idempotent and avoids duplicate indexes when an equivalent leading-column
-- index already exists. Take a database backup before applying to an existing production DB.

SET @db = DATABASE();

-- Orders: WHERE user_id = ? ORDER BY created_at DESC
SELECT COUNT(*) INTO @c FROM (
  SELECT INDEX_NAME FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=@db AND TABLE_NAME='orders'
  GROUP BY INDEX_NAME
  HAVING SUM(CASE WHEN SEQ_IN_INDEX=1 AND COLUMN_NAME='user_id' THEN 1 ELSE 0 END)>0
     AND SUM(CASE WHEN SEQ_IN_INDEX=2 AND COLUMN_NAME='created_at' THEN 1 ELSE 0 END)>0
) gt_order_history_indexes;
SET @sql = IF(@c=0, 'CREATE INDEX idx_orders_user_created ON orders(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage259_stmt FROM @sql; EXECUTE gt_stage259_stmt; DEALLOCATE PREPARE gt_stage259_stmt;

-- Tickets: WHERE user_id = ? ORDER BY created_at DESC (the existing user_id,updated_at index is not equivalent).
SELECT COUNT(*) INTO @c FROM (
  SELECT INDEX_NAME FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=@db AND TABLE_NAME='tickets'
  GROUP BY INDEX_NAME
  HAVING SUM(CASE WHEN SEQ_IN_INDEX=1 AND COLUMN_NAME='user_id' THEN 1 ELSE 0 END)>0
     AND SUM(CASE WHEN SEQ_IN_INDEX=2 AND COLUMN_NAME='created_at' THEN 1 ELSE 0 END)>0
) gt_ticket_history_indexes;
SET @sql = IF(@c=0, 'CREATE INDEX idx_tickets_user_created ON tickets(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage259_stmt FROM @sql; EXECUTE gt_stage259_stmt; DEALLOCATE PREPARE gt_stage259_stmt;

-- Reviews: the runtime schema may already define idx_reviews_user(user_id,created_at).
SELECT COUNT(*) INTO @c FROM (
  SELECT INDEX_NAME FROM information_schema.STATISTICS
  WHERE TABLE_SCHEMA=@db AND TABLE_NAME='reviews'
  GROUP BY INDEX_NAME
  HAVING SUM(CASE WHEN SEQ_IN_INDEX=1 AND COLUMN_NAME='user_id' THEN 1 ELSE 0 END)>0
     AND SUM(CASE WHEN SEQ_IN_INDEX=2 AND COLUMN_NAME='created_at' THEN 1 ELSE 0 END)>0
) gt_review_history_indexes;
SET @sql = IF(@c=0, 'CREATE INDEX idx_reviews_user_created ON reviews(user_id,created_at)', 'SELECT 1');
PREPARE gt_stage259_stmt FROM @sql; EXECUTE gt_stage259_stmt; DEALLOCATE PREPARE gt_stage259_stmt;
