ALTER TABLE "entry_content" DROP CONSTRAINT "entry_content_status_check";--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "attempt_count" integer DEFAULT 0 NOT NULL;--> statement-breakpoint
ALTER TABLE "entry_content" ADD COLUMN "next_retry_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "entry_content" ADD CONSTRAINT "entry_content_retry_check" CHECK (("entry_content"."status" = 'deferred') = ("entry_content"."next_retry_at" is not null));--> statement-breakpoint
ALTER TABLE "entry_content" ADD CONSTRAINT "entry_content_attempt_check" CHECK ("entry_content"."attempt_count" between 0 and 3);--> statement-breakpoint
ALTER TABLE "entry_content" ADD CONSTRAINT "entry_content_status_check" CHECK ("entry_content"."status" in ('ready', 'failed', 'deferred'));--> statement-breakpoint
COMMENT ON COLUMN entry_content.status IS 'ready는 본문 저장 성공, deferred는 자동 수집 보류, failed는 최종 실패';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.attempt_count IS '최초 시도를 포함한 본문 자동 수집 횟수. 전송 제한으로 대기한 경우는 제외';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.next_retry_at IS '보류 중인 본문의 다음 자동 수집 가능 시각. 호스트 대기도 끝나야 수집한다';
--> statement-breakpoint
COMMENT ON COLUMN entry_content.fetched_at IS '본문 저장 또는 마지막 자동 수집 결과를 기록한 시각';
