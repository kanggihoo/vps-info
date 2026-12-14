ALTER TABLE "entry_content" ALTER COLUMN "markdown" DROP NOT NULL;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "status" text DEFAULT 'ready' NOT NULL;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "title" text;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "site_name" text;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "byline" text;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "error_reason" text;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "error_message" text;--> statement-breakpoint
ALTER TABLE "entry_content" ADD CONSTRAINT "entry_content_status_check" CHECK ("entry_content"."status" in ('ready', 'failed'));--> statement-breakpoint
ALTER TABLE "entry_content" ADD CONSTRAINT "entry_content_ready_markdown_check" CHECK ("entry_content"."status" <> 'ready' or "entry_content"."markdown" is not null);--> statement-breakpoint
COMMENT ON TABLE entry_content IS 'Entry별 원문 저장본 또는 자동 수집 실패 기록';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.markdown IS 'ready일 때 필수인 원문 Markdown';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.status IS 'ready는 저장 성공, failed는 자동 수집 실패';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.title IS '원문 제목';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.site_name IS '원문 사이트 이름';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.byline IS '원문 작성자';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.error_reason IS '자동 수집 실패 유형';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.error_message IS '자동 수집 실패 설명';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.fetched_at IS '마지막으로 저장한 원문 또는 자동 수집 실패 시각';
