COMMENT ON COLUMN feed.read_cursor_entry_id IS 'Read Cursor. 마지막으로 지나간 Entry의 id이며 이보다 큰 id가 안 읽음이다. Standard Feed만 쓴다';
--> statement-breakpoint
COMMENT ON COLUMN feed.rank_limit IS 'Ranked Feed가 한 번에 가져올 순위 수. Standard Feed는 비어 있다';
