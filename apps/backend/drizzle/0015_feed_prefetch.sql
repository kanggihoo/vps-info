ALTER TABLE "feed" ADD COLUMN "prefetch_content" boolean DEFAULT false NOT NULL;--> statement-breakpoint
COMMENT ON COLUMN feed.prefetch_content IS '최근 Entry의 원문 미리 수집 여부. 일시정지 중에는 수집하지 않는다';
--> statement-breakpoint
UPDATE feed SET prefetch_content = true
WHERE id IN ('geeknews', 'openai-news', 'claude-changelog', 'claude-dev-blog', 'higgsfield-blogs');
