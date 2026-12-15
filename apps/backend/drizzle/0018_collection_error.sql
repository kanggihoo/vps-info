CREATE TABLE "collection_error" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "collection_error_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"feed_id" text NOT NULL,
	"attempt_id" bigint,
	"entry_id" bigint,
	"domain" text,
	"message" text NOT NULL,
	"occurred_at" timestamp with time zone DEFAULT now() NOT NULL,
	"read_at" timestamp with time zone,
	CONSTRAINT "collection_error_attempt_id_unique" UNIQUE("attempt_id"),
	CONSTRAINT "collection_error_origin" CHECK (num_nonnulls("collection_error"."attempt_id", "collection_error"."entry_id") = 1)
);
--> statement-breakpoint
ALTER TABLE "collection_error" ADD CONSTRAINT "collection_error_feed_id_feed_id_fk" FOREIGN KEY ("feed_id") REFERENCES "public"."feed"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_error" ADD CONSTRAINT "collection_error_attempt_id_fetch_attempt_id_fk" FOREIGN KEY ("attempt_id") REFERENCES "public"."fetch_attempt"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "collection_error" ADD CONSTRAINT "collection_error_entry_id_entry_id_fk" FOREIGN KEY ("entry_id") REFERENCES "public"."entry"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "collection_error_feed_id_index" ON "collection_error" USING btree ("feed_id","id");--> statement-breakpoint
CREATE INDEX "collection_error_unread_index" ON "collection_error" USING btree ("feed_id","id") WHERE "collection_error"."read_at" is null;
--> statement-breakpoint
COMMENT ON TABLE collection_error IS 'Feed 수집과 원문 자동 저장 오류. 읽음 상태는 개인 서재 전체에서 공유한다';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.id IS '오류 발생 건별 식별자. 읽음 처리와 이전 기록 조회에 사용한다';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.feed_id IS '오류가 발생한 Feed';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.attempt_id IS '실패하거나 중단된 Fetch Attempt. 원문 오류이면 NULL';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.entry_id IS '원문 자동 저장을 시도한 Entry. Feed 수집 오류이면 NULL';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.domain IS '원문 요청이 실패한 호스트. 확인할 수 없으면 NULL';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.message IS '실패 당시의 오류 설명';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.occurred_at IS '실패가 기록된 시각';
--> statement-breakpoint
COMMENT ON COLUMN collection_error.read_at IS '관리자가 처음 확인한 시각. 아직 보지 않았으면 NULL';
--> statement-breakpoint
COMMENT ON COLUMN feed_navigation_order.stream_order IS 'Standard 구역의 줄 순서. kind와 id를 가진 배열이다.';
--> statement-breakpoint
-- 이미 복구된 과거 수집 시도까지 미확인으로 만들지 않는다. 원문은 마지막으로 남은 실패만 옮길 수 있다.
INSERT INTO collection_error (feed_id, attempt_id, entry_id, message, occurred_at)
SELECT feed_id, attempt_id, entry_id, message, occurred_at FROM (
  SELECT feed_id, id AS attempt_id, NULL::bigint AS entry_id, coalesce(error_message, '수집 실패') AS message,
         coalesce(finished_at, started_at) AS occurred_at
  FROM (SELECT DISTINCT ON (feed_id) feed_id, id, status, started_at, finished_at, error_message
        FROM fetch_attempt ORDER BY feed_id, id DESC) latest
  WHERE status = 'failed'
  UNION ALL
  SELECT e.feed_id, NULL, c.entry_id, c.error_message, c.fetched_at
  FROM entry_content c JOIN entry e ON e.id = c.entry_id
  WHERE c.status IN ('deferred', 'failed') AND c.error_message IS NOT NULL
) existing ORDER BY occurred_at;
