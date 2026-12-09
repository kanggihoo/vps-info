ALTER TABLE "briefing" DROP CONSTRAINT "briefing_kind_check";--> statement-breakpoint
ALTER TABLE "briefing" ADD COLUMN "topic" text;--> statement-breakpoint
ALTER TABLE "briefing" ADD COLUMN "status" text DEFAULT 'ok' NOT NULL;--> statement-breakpoint
CREATE INDEX "briefing_kind_topic_generated_at_index" ON "briefing" USING btree ("kind","topic","generated_at");--> statement-breakpoint
ALTER TABLE "briefing" ADD CONSTRAINT "briefing_status_check" CHECK ("briefing"."status" in ('ok', 'partial', 'empty'));--> statement-breakpoint
ALTER TABLE "briefing" ADD CONSTRAINT "briefing_kind_check" CHECK (char_length(trim("briefing"."kind")) > 0);
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."topic" IS '토픽별 브리핑(예: ai-agents)일 때의 토픽 식별자';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."status" IS '브리핑 생성 상태(ok, partial, empty)';
