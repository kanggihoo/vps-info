CREATE TABLE "rank_view" (
	"feed_id" text PRIMARY KEY NOT NULL,
	"viewed_attempt_id" bigint NOT NULL,
	"viewed_at" timestamp with time zone NOT NULL,
	"baseline_attempt_id" bigint,
	"baseline_viewed_at" timestamp with time zone,
	CONSTRAINT "rank_view_baseline_check" CHECK (("rank_view"."baseline_attempt_id" is null) = ("rank_view"."baseline_viewed_at" is null)),
	CONSTRAINT "rank_view_baseline_older_check" CHECK ("rank_view"."baseline_attempt_id" < "rank_view"."viewed_attempt_id")
);
--> statement-breakpoint
ALTER TABLE "rank_view" ADD CONSTRAINT "rank_view_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_view" ADD CONSTRAINT "rank_view_viewed_attempt_id_fetch_attempt_id_fk" FOREIGN KEY ("viewed_attempt_id") REFERENCES "public"."fetch_attempt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "rank_view" ADD CONSTRAINT "rank_view_baseline_attempt_id_fetch_attempt_id_fk" FOREIGN KEY ("baseline_attempt_id") REFERENCES "public"."fetch_attempt"("id") ON DELETE cascade ON UPDATE no action;
--> statement-breakpoint
COMMENT ON TABLE "rank_view" IS 'Ranked Feed마다 사용자가 마지막으로 본 순위표와 비교 기준(ADR-0022)';
--> statement-breakpoint
COMMENT ON COLUMN "rank_view"."feed_id" IS 'Ranked Feed 식별자';
--> statement-breakpoint
COMMENT ON COLUMN "rank_view"."viewed_attempt_id" IS '마지막으로 본 Rank Snapshot(그것을 만든 fetch_attempt)';
--> statement-breakpoint
COMMENT ON COLUMN "rank_view"."viewed_at" IS '그 Snapshot을 마지막으로 본 시각';
--> statement-breakpoint
COMMENT ON COLUMN "rank_view"."baseline_attempt_id" IS '순위 변동을 비교하는 기준 Snapshot. 하나만 봤으면 비어 있다';
--> statement-breakpoint
COMMENT ON COLUMN "rank_view"."baseline_viewed_at" IS '기준 Snapshot을 마지막으로 본 시각';
