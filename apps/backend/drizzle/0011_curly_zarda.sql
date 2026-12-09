CREATE TABLE "briefing" (
	"id" bigint PRIMARY KEY GENERATED ALWAYS AS IDENTITY (sequence name "briefing_id_seq" INCREMENT BY 1 MINVALUE 1 MAXVALUE 9223372036854775807 START WITH 1 CACHE 1),
	"kind" text NOT NULL,
	"idempotency_key" text NOT NULL,
	"schema_version" integer DEFAULT 1 NOT NULL,
	"worker_id" text NOT NULL,
	"generated_at" timestamp with time zone NOT NULL,
	"received_at" timestamp with time zone DEFAULT now() NOT NULL,
	"title" text NOT NULL,
	"summary" text NOT NULL,
	"window_start" timestamp with time zone,
	"window_end" timestamp with time zone,
	"items" jsonb NOT NULL,
	"extra" jsonb,
	CONSTRAINT "briefing_idempotency_key_unique" UNIQUE("idempotency_key"),
	CONSTRAINT "briefing_kind_check" CHECK ("briefing"."kind" in ('briefing.daily', 'briefing.last30days')),
	CONSTRAINT "briefing_items_array_check" CHECK (jsonb_typeof("briefing"."items") = 'array')
);
--> statement-breakpoint
CREATE INDEX "briefing_kind_generated_at_index" ON "briefing" USING btree ("kind","generated_at");
--> statement-breakpoint
COMMENT ON TABLE "briefing" IS '외부 워커가 적재한 불변 브리핑 스냅샷';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."id" IS '브리핑 스냅샷 식별자';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."kind" IS '브리핑 종류(briefing.daily, briefing.last30days)';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."idempotency_key" IS '워커가 부여한 재전송 중복 방지 키';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."schema_version" IS 'ingest payload 스키마 버전';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."worker_id" IS '브리핑을 생성해 보낸 워커 식별자(minipc, mac 등)';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."generated_at" IS '워커가 브리핑을 생성한 시각';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."received_at" IS 'VPS 서버가 브리핑을 저장한 시각';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."title" IS '브리핑 제목';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."summary" IS '브리핑 전체 요약';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."window_start" IS '집계 대상 기간 시작 시각';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."window_end" IS '집계 대상 기간 종료 시각';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."items" IS '주제/트렌드 카드 목록(JSON 배열)';
--> statement-breakpoint
COMMENT ON COLUMN "briefing"."extra" IS '브리핑 추가 메타데이터';
